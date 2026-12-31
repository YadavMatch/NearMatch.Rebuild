/**
 * The Supabase implementation of the data layer.
 *
 * Reads go through `discover_feed`, which is the only thing that can compute
 * a proximity label: the coordinates it is derived from live on the
 * owner-only table and no client can read them.
 *
 * Several shapes differ from the seed implementation and are reconciled here
 * rather than in the screens:
 *   - a "conversation" is a match plus its messages
 *   - a message's text is `body`, and its sender is a uuid, not 'me'
 *   - whether a like produced a match is decided by a database trigger, so
 *     it is read back after the insert rather than predicted
 */

import { supabase } from '@/lib/supabase';
import type { DataService, LikeResult, ReportContext } from '@/services/types';
import type {
  Conversation,
  CurrentUser,
  Decision,
  DecisionRecord,
  DiscoveryPreferences,
  Gender,
  IncomingLike,
  InterestedIn,
  Message,
  Profile,
  Prompt,
} from '@/types';

/**
 * The signed-in uid, mirrored here so the synchronous getters can work.
 *
 * Screens need "is this message mine?" during render, which cannot await.
 * AuthProvider owns the subscription and pushes changes in; this module
 * deliberately starts no subscription of its own, because module-level
 * Supabase auth work runs during the web server render, where there is no
 * window and AsyncStorage throws.
 */
let currentUserIdValue: string | null = null;

/** Called by AuthProvider whenever the session changes. */
export function setCurrentUserId(id: string | null): void {
  if (id !== currentUserIdValue) {
    // Drop cached profiles and current-user data whenever the active account
    // changes or signs out, so one session never sees another's data.
    profileCache.clear();
    currentUserCache = UNKNOWN_USER;
  }
  currentUserIdValue = id;
}

/** The signed-in uid, or null. */
export function currentUserId(): string | null {
  return currentUserIdValue;
}

/** Whether a Supabase session is active, for choosing the implementation. */
export function hasSupabaseSession(): boolean {
  return currentUserIdValue !== null;
}

function requireUser(): string {
  if (!currentUserIdValue) {
    throw new Error('Not signed in.');
  }
  return currentUserIdValue;
}

/**
 * Writes the 18+ declaration the age gate collected to the owner-only table.
 *
 * The gate runs before sign-in, so the date sits in local storage until there
 * is an account to attach it to. Keeping it only on the device would make the
 * declaration unverifiable, which is the one thing it exists to be.
 */
export async function recordAgeConfirmation(
  dateOfBirth: string,
  ageConfirmedAt: string,
): Promise<void> {
  const me = requireUser();
  const { error } = await supabase()
    .from('profiles_private')
    .upsert({ id: me, date_of_birth: dateOfBirth, age_confirmed_at: ageConfirmedAt });
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Stores the signed-in person's coordinates.
 *
 * profiles_private is inserted when the row does not exist yet. It no longer
 * carries a date of birth: it used to write 1900-01-01, because the column was
 * `not null` and a location-only insert had to put something there. 0010 then
 * started reading `date_of_birth is not null` as "this person declared their
 * age", so that placeholder quietly satisfied the gate keeping undeclared
 * profiles out of the deck — and the profile appeared claiming to be 18.
 *
 * 0016 made the column nullable and added a check constraint that rejects the
 * sentinel, so there is nothing to invent and nowhere to hide it. A location
 * can be saved before the age gate has run; the profile simply stays out of
 * the deck until a real declaration arrives.
 */
export async function saveLocation(latitude: number, longitude: number): Promise<void> {
  const me = requireUser();
  const client = supabase();

  const { data: existing, error: selectError } = await client
    .from('profiles_private')
    .select('id')
    .eq('id', me)
    .maybeSingle();
  if (selectError) {
    throw new Error(selectError.message);
  }

  const point = `POINT(${longitude} ${latitude})`;
  const { error } = existing
    ? await client.from('profiles_private').update({ geo: point }).eq('id', me)
    : await client.from('profiles_private').insert({
        id: me,
        // No date of birth. Only the age gate may write one — see 0016.
        age_confirmed_at: new Date().toISOString(),
        geo: point,
      });
  if (error) {
    throw new Error(error.message);
  }
}

/** Whether a location is already stored, for deciding whether to prompt. */
export async function hasStoredLocation(): Promise<boolean> {
  const me = requireUser();
  const { data, error } = await supabase()
    .from('profiles_private')
    .select('geo')
    .eq('id', me)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return Boolean(data?.geo);
}

/**
 * The name the signup trigger gives a new account.
 *
 * Shared with the client so "has this person set their profile up yet?" is a
 * comparison against one constant rather than a guess. Setup refuses to save
 * this as a name, which is what stops anyone looping back into it forever.
 */
export const PLACEHOLDER_NAME = 'New member';

export type ProfileEdit = {
  name: string;
  age: number;
  jobTitle: string;
  location: string;
  bio: string;
  interests: string[];
  emoji: string;
};

/** Writes the editable half of a profile. The rest is not the client's to set. */
export async function updateMyProfile(edit: ProfileEdit): Promise<void> {
  const me = requireUser();
  const { error } = await supabase()
    .from('profiles')
    .update({
      name: edit.name,
      age: edit.age,
      job_title: edit.jobTitle,
      location_label: edit.location,
      bio: edit.bio,
      interests: edit.interests,
      emoji: edit.emoji,
      last_active_at: new Date().toISOString(),
      // Saving a profile is the moment it is ready to be seen. Migration 0010
      // defaults `is_discoverable` to false so a half-finished signup stays
      // out of the deck, and clamps this back to false if the profile still
      // has the placeholder name or no recorded date of birth — so this asks
      // to be discoverable and the database decides whether that holds.
      is_discoverable: true,
    })
    .eq('id', me);
  if (error) {
    throw new Error(error.message);
  }
  profileCache.delete(me);
  currentUserCache = UNKNOWN_USER;
}

/**
 * Whether this member can be shown a proximity feed, and how far they chose
 * to look.
 *
 * Deliberately two booleans and a number rather than the row itself: the
 * client needs to know whether to prompt for a location, prompt for a radius
 * or show the deck, and none of those questions need coordinates to answer.
 *
 * `radiusM` is null for a member who has never chosen. That is not the same
 * as a default — rows that predate 0011 are left unset on purpose, so nobody
 * is handed a range they did not pick.
 */
export async function fetchDiscoveryStatus(): Promise<{
  hasLocation: boolean;
  radiusM: number | null;
}> {
  const { data, error } = await supabase().rpc('discovery_status');
  if (error) {
    throw new Error(error.message);
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    | { has_location: boolean; radius_m: number | null }
    | undefined;
  return { hasLocation: row?.has_location ?? false, radiusM: row?.radius_m ?? null };
}

/** Saves the chosen range. */
export async function saveDiscoveryRadius(radiusM: number): Promise<void> {
  const me = requireUser();
  const { error } = await supabase()
    .from('profiles_private')
    .update({ discovery_radius_m: radiusM })
    .eq('id', me);
  if (error) {
    throw new Error(error.message);
  }
}

const DEFAULT_PREFERENCES: DiscoveryPreferences = {
  gender: null,
  interestedIn: 'everyone',
  minAge: 18,
  maxAge: 60,
  pushMarketingOptIn: true,
};

/** Loads gender, interested-in, age range, and fun push opt-in from Postgres. */
export async function fetchDiscoveryPreferences(): Promise<DiscoveryPreferences> {
  const { data, error } = await supabase().rpc('discovery_preferences');
  if (error) {
    // Pre-0019 database fallback: return safe defaults instead of breaking Settings.
    return DEFAULT_PREFERENCES;
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    | {
        gender: Gender | null;
        interested_in: InterestedIn | null;
        min_age: number | null;
        max_age: number | null;
        push_marketing_opt_in: boolean | null;
      }
    | undefined;
  if (!row) {
    return DEFAULT_PREFERENCES;
  }
  return {
    gender: row.gender ?? null,
    interestedIn: row.interested_in ?? 'everyone',
    minAge: row.min_age ?? 18,
    maxAge: row.max_age ?? 60,
    pushMarketingOptIn: row.push_marketing_opt_in ?? true,
  };
}

/** Saves the member's own gender (`profiles.gender`) and matching preferences (`profiles_private`). */
export async function saveDiscoveryPreferences(patch: {
  gender?: Gender | null;
  interestedIn?: InterestedIn;
  minAge?: number;
  maxAge?: number;
}): Promise<void> {
  const me = requireUser();
  const client = supabase();

  if (patch.gender !== undefined) {
    const { error } = await client
      .from('profiles')
      .update({ gender: patch.gender })
      .eq('id', me);
    if (error) {
      throw new Error(error.message);
    }
  }

  const privatePatch: Record<string, unknown> = {};
  if (patch.interestedIn !== undefined) {
    privatePatch.interested_in = patch.interestedIn;
  }
  if (patch.minAge !== undefined) {
    privatePatch.min_age = patch.minAge;
  }
  if (patch.maxAge !== undefined) {
    privatePatch.max_age = patch.maxAge;
  }

  if (Object.keys(privatePatch).length > 0) {
    const { error } = await client
      .from('profiles_private')
      .update(privatePatch)
      .eq('id', me);
    if (error) {
      throw new Error(error.message);
    }
  }
}

/** Updates the Apple Guideline 4.5.4 promotional / fun nudges opt-in flag. */
export async function savePushMarketingOptIn(optIn: boolean): Promise<void> {
  const me = requireUser();
  const { error } = await supabase()
    .from('profiles_private')
    .update({ push_marketing_opt_in: optIn })
    .eq('id', me);
  if (error) {
    throw new Error(error.message);
  }
}

type IncomingLikeRow = {
  id: string;
  name: string;
  age: number;
  job_title: string;
  location_label: string;
  bio: string;
  interests: string[] | null;
  emoji: string;
  photo_path: string | null;
  verified: boolean;
  liked_at: string;
  is_superlike: boolean;
  is_unlocked: boolean;
};

/** Loads people who liked the signed-in member ("See Who Liked You"). */
export async function fetchIncomingLikes(): Promise<IncomingLike[]> {
  const { data, error } = await supabase().rpc('incoming_likes', { lim: 50 });
  if (error || !data) {
    return [];
  }
  const rows = data as IncomingLikeRow[];
  const signedPhotos = await signPhotos(rows.map((r) => r.photo_path ?? ''));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    age: row.age,
    jobTitle: row.job_title ?? '',
    location: row.location_label || 'Nearby',
    bio: row.bio ?? '',
    interests: row.interests ?? [],
    emoji: row.emoji || '✨',
    photoUrl: row.photo_path ? (signedPhotos.get(row.photo_path) ?? null) : null,
    verified: Boolean(row.verified),
    likedAt: row.liked_at,
    isSuperLike: Boolean(row.is_superlike),
    isUnlocked: Boolean(row.is_unlocked),
  }));
}

/** The questions someone can answer, from the catalogue the schema seeds. */
export async function fetchPromptCatalogue(): Promise<{ id: number; question: string }[]> {
  const { data, error } = await supabase()
    .from('prompts')
    .select('id, question')
    .eq('active', true)
    .order('id');
  if (error) {
    throw new Error(error.message);
  }
  return data ?? [];
}

/** Replaces the signed-in person's prompt answers. */
export async function saveMyPrompts(
  answers: { promptId: number; answer: string }[],
): Promise<void> {
  const me = requireUser();
  const client = supabase();

  // Answers are replaced wholesale rather than merged, so clearing one
  // actually removes it instead of leaving the old text behind.
  const keep = answers.filter((a) => a.answer.trim().length > 0);
  const { error: deleteError } = await client
    .from('profile_prompts')
    .delete()
    .eq('profile_id', me);
  if (deleteError) {
    throw new Error(deleteError.message);
  }
  if (keep.length === 0) {
    return;
  }
  const { error } = await client.from('profile_prompts').insert(
    keep.map((a, i) => ({
      profile_id: me,
      prompt_id: a.promptId,
      answer: a.answer.trim(),
      position: i,
    })),
  );
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Permanently deletes the signed-in member's account.
 *
 * Calls the `delete-account` Edge Function first (which cleans up private
 * photos and removes the `auth.users` row so the email can re-register).
 * Falls back to migration 0009's `delete_my_profile()` RPC if the Edge
 * Function is not yet deployed.
 */
export async function deleteMyProfile(): Promise<void> {
  try {
    const fnResult = await supabase().functions.invoke('delete-account', { method: 'POST' });
    if (!fnResult.error) {
      return;
    }
  } catch {
    // Fall back to soft-delete RPC if the Edge Function is unreachable or not deployed yet.
  }
  const { error } = await supabase().rpc('delete_my_profile');
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Withdraws matching consent by hiding the member's profile from discovery
 * (`is_discoverable = false`) on the backend.
 */
export async function withdrawConsent(): Promise<void> {
  const me = requireUser();
  const { error } = await supabase()
    .from('profiles')
    .update({ is_discoverable: false })
    .eq('id', me);
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Live messages for one conversation.
 *
 * Postgres publishes the insert, and row-level security still applies to the
 * stream — a channel only delivers rows the subscriber could have selected —
 * so this does not widen what anyone can read. The filter narrows it to one
 * match so a busy account is not woken by every conversation it has.
 *
 * Returns the unsubscribe, because a channel left open after the screen is
 * gone is a socket and a listener that nothing will ever close.
 */
export function subscribeToConversation(
  conversationId: string,
  onMessage: (message: Message) => void,
): () => void {
  const client = supabase();
  const channel = client
    .channel(`messages:${conversationId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `match_id=eq.${conversationId}`,
      },
      (payload) => {
        onMessage(toMessage(payload.new as MessageRow));
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `match_id=eq.${conversationId}`,
      },
      (payload) => {
        onMessage(toMessage(payload.new as MessageRow));
      },
    )
    .subscribe();

  return () => {
    client.removeChannel(channel).catch(() => {});
  };
}

/**
 * Every message this account is allowed to see, as it arrives.
 *
 * No match filter: row-level security already limits the stream to matches
 * the subscriber is in, which the test suite asserts rather than assumes.
 * Used by the matches list, which only needs to know that something changed.
 */
export function subscribeToMyMessages(onChange: () => void): () => void {
  const client = supabase();
  const channel = client
    .channel('messages:mine')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => {
      onChange();
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, () => {
      onChange();
    })
    .subscribe();

  return () => {
    client.removeChannel(channel).catch(() => {});
  };
}

/**
 * Records this device so the server can reach it.
 *
 * Keyed on (user, token), so reinstalling or signing in on a second device
 * adds a row rather than replacing the first — a person with a phone and a
 * tablet should hear about a message on both.
 */
export async function savePushToken(token: string, platform: string): Promise<void> {
  const me = requireUser();
  const { error } = await supabase()
    .from('push_tokens')
    .upsert({ user_id: me, token, platform }, { onConflict: 'user_id,token' });
  if (error) {
    throw new Error(error.message);
  }
}

/** Forgets this device, so signing out stops the notifications. */
export async function forgetPushToken(token: string): Promise<void> {
  const me = requireUser();
  const { error } = await supabase()
    .from('push_tokens')
    .delete()
    .eq('user_id', me)
    .eq('token', token);
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Whether this account is actually on Premium, according to the server.
 *
 * The client cannot write this column — 0001 revoked update on entitlements
 * — so it is the same value the daily-like trigger reads when it decides
 * whether to refuse a like.
 */
export async function fetchEntitlement(): Promise<boolean> {
  const me = requireUser();
  const { data } = await supabase()
    .from('entitlements')
    .select('tier, expires_at')
    .eq('user_id', me)
    .maybeSingle();
  if (!data || data.tier !== 'premium') {
    return false;
  }
  return data.expires_at === null || new Date(data.expires_at) > new Date();
}

/** Profiles already seen, so rows that hold only an id can render without a fetch. */
const profileCache = new Map<string, Profile>();

type PromptRow = { prompt_id: number; answer: string; prompts: { question: string } | null };

/** Prompt answers for several profiles at once, to avoid a query per card. */
async function promptsFor(ids: string[]): Promise<Map<string, Prompt[]>> {
  const byProfile = new Map<string, Prompt[]>();
  if (ids.length === 0) {
    return byProfile;
  }
  const { data, error } = await supabase()
    .from('profile_prompts')
    .select('profile_id, prompt_id, answer, prompts(question)')
    .in('profile_id', ids)
    .order('position');
  if (error || !data) {
    return byProfile;
  }
  for (const row of data as unknown as (PromptRow & { profile_id: string })[]) {
    const list = byProfile.get(row.profile_id) ?? [];
    list.push({
      id: String(row.prompt_id),
      question: row.prompts?.question ?? '',
      answer: row.answer,
    });
    byProfile.set(row.profile_id, list);
  }
  return byProfile;
}

type ProfileRow = {
  id: string;
  name: string;
  age: number;
  job_title: string | null;
  location_label: string | null;
  bio: string | null;
  interests: string[] | null;
  emoji: string | null;
  verified: boolean;
  photo_path?: string | null;
  photo_paths?: string[] | null;
};

function toProfile(
  row: ProfileRow,
  proximity: string,
  prompts: Prompt[],
  photoUrl: string | null = null,
  photoUrls: string[] = [],
): Profile {
  const orderedUrls = photoUrls.length > 0 ? photoUrls : photoUrl ? [photoUrl] : [];
  return {
    id: row.id,
    name: row.name,
    age: row.age,
    jobTitle: row.job_title ?? '',
    location: row.location_label ?? '',
    proximity,
    emoji: row.emoji ?? '👋',
    photoUrl: orderedUrls[0] ?? null,
    photoUrls: orderedUrls,
    verified: row.verified,
    bio: row.bio ?? '',
    interests: row.interests ?? [],
    prompts,
  };
}

function toCurrentUser(
  row: ProfileRow,
  prompts: Prompt[],
  photoUrl: string | null = null,
  photoUrls: string[] = [],
): CurrentUser {
  const { proximity: _ignored, ...rest } = toProfile(row, '', prompts, photoUrl, photoUrls);
  return rest;
}

const PROFILE_COLUMNS =
  'id, name, age, job_title, location_label, bio, interests, emoji, verified, photo_path, photo_paths';

const MAX_PROFILE_PHOTOS = 6;

/** Batch-fetches `photo_paths` for deck profiles without changing `discover_feed()`'s return signature. */
async function galleryPathsFor(ids: string[]): Promise<Map<string, string[]>> {
  const byProfile = new Map<string, string[]>();
  if (ids.length === 0) {
    return byProfile;
  }
  const { data, error } = await supabase()
    .from('profiles')
    .select('id, photo_path, photo_paths')
    .in('id', ids);
  if (error || !data) {
    return byProfile;
  }
  for (const row of data as { id: string; photo_path: string | null; photo_paths: string[] | null }[]) {
    const raw = (row.photo_paths ?? []).filter(Boolean);
    const paths = raw.length > 0 ? raw : row.photo_path ? [row.photo_path] : [];
    byProfile.set(row.id, paths.slice(0, MAX_PROFILE_PHOTOS));
  }
  return byProfile;
}

const PHOTO_BUCKET = 'profile-photos';
/** Long enough to browse a deck, short enough that a copied link dies quickly. */
const PHOTO_URL_TTL_SECONDS = 60 * 60;

/**
 * Signed URLs for a set of stored photos, in one request.
 *
 * The bucket is private, so every photo needs signing. Doing it per card
 * would be one round trip per profile in the deck.
 */
async function signPhotos(paths: string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) {
    return urls;
  }
  const { data, error } = await supabase()
    .storage.from(PHOTO_BUCKET)
    .createSignedUrls(unique, PHOTO_URL_TTL_SECONDS);
  if (error || !data) {
    // A card without its photo still shows the emoji, which is better than
    // failing the whole deck because one signature could not be produced.
    return urls;
  }
  for (const row of data) {
    if (row.signedUrl && row.path) {
      urls.set(row.path, row.signedUrl);
    }
  }
  return urls;
}

/**
 * Decodes base64 without pulling in a dependency.
 *
 * The picker hands back base64 because reading the file:// uri into a blob
 * is unreliable on native; Supabase storage wants bytes.
 */
function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s/g, '');
  const binary = globalThis.atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Stores a profile photo and points the profile at it.
 *
 * The path is `<uid>/avatar.<ext>`, which is what the storage policy checks:
 * writes are confined to a folder named after the uploader. Upserting one
 * fixed name per person means changing a photo replaces it rather than
 * leaving the old one behind in the bucket.
 */
export async function uploadProfilePhoto(base64: string, mimeType: string): Promise<string> {
  const me = requireUser();
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const path = `${me}/avatar.${extension}`;

  const { error: uploadError } = await supabase()
    .storage.from(PHOTO_BUCKET)
    .upload(path, base64ToBytes(base64), { contentType: mimeType, upsert: true });
  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const existing = await readMyPhotoPaths();
  const rest = existing.filter((p) => p !== path);
  const signedUrls = await persistMyPhotoPaths([path, ...rest]);
  return signedUrls[0] ?? '';
}

/** Removes the stored photo, falling back to the emoji. */
export async function removeProfilePhoto(): Promise<void> {
  await removeProfilePhotoAt(0);
}

/** Reads the signed-in member's current ordered photo paths from Postgres. */
async function readMyPhotoPaths(): Promise<string[]> {
  const me = requireUser();
  const { data } = await supabase()
    .from('profiles')
    .select('photo_path, photo_paths')
    .eq('id', me)
    .maybeSingle();
  const raw = ((data?.photo_paths as string[] | null) ?? []).filter(Boolean);
  if (raw.length > 0) {
    return raw.slice(0, MAX_PROFILE_PHOTOS);
  }
  return data?.photo_path ? [data.photo_path as string] : [];
}

/** Saves ordered `photo_paths` and keeps legacy `photo_path` synced as primary cover photo. */
async function persistMyPhotoPaths(paths: string[]): Promise<string[]> {
  const me = requireUser();
  const clean = paths.filter(Boolean).slice(0, MAX_PROFILE_PHOTOS);
  const { error } = await supabase()
    .from('profiles')
    .update({
      photo_paths: clean,
      photo_path: clean[0] ?? null,
    })
    .eq('id', me);
  if (error) {
    throw new Error(error.message);
  }
  profileCache.delete(me);
  currentUserCache = UNKNOWN_USER;
  const signed = await signPhotos(clean);
  return clean.map((p) => signed.get(p) ?? '').filter(Boolean);
}

/** Uploads an additional photo (up to 6 total) to the member's private gallery. */
export async function addProfilePhoto(base64: string, mimeType: string): Promise<string[]> {
  const me = requireUser();
  const existing = await readMyPhotoPaths();
  if (existing.length >= MAX_PROFILE_PHOTOS) {
    throw new Error(`You can add up to ${MAX_PROFILE_PHOTOS} photos.`);
  }
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const path = `${me}/gallery_${Date.now()}.${extension}`;

  const { error: uploadError } = await supabase()
    .storage.from(PHOTO_BUCKET)
    .upload(path, base64ToBytes(base64), { contentType: mimeType, upsert: true });
  if (uploadError) {
    throw new Error(uploadError.message);
  }

  return persistMyPhotoPaths([...existing, path]);
}

/** Removes one photo from the member's gallery and deletes its storage object. */
export async function removeProfilePhotoAt(index: number): Promise<string[]> {
  const existing = await readMyPhotoPaths();
  if (index < 0 || index >= existing.length) {
    const signed = await signPhotos(existing);
    return existing.map((p) => signed.get(p) ?? '').filter(Boolean);
  }
  const removedPath = existing[index];
  const next = existing.filter((_, i) => i !== index);
  if (removedPath) {
    await supabase().storage.from(PHOTO_BUCKET).remove([removedPath]).catch(() => {});
  }
  return persistMyPhotoPaths(next);
}

/** Promotes the photo at `index` to be the member's primary cover photo (index 0). */
export async function setPrimaryProfilePhoto(index: number): Promise<string[]> {
  const existing = await readMyPhotoPaths();
  if (index <= 0 || index >= existing.length) {
    const signed = await signPhotos(existing);
    return existing.map((p) => signed.get(p) ?? '').filter(Boolean);
  }
  const chosen = existing[index];
  const next = [chosen, ...existing.filter((_, i) => i !== index)];
  return persistMyPhotoPaths(next);
}

/** A placeholder so a screen rendering before the first fetch has a shape to use. */
const UNKNOWN_USER: CurrentUser = {
  id: '',
  name: '',
  age: 18,
  jobTitle: '',
  location: '',
  emoji: '👋',
  verified: false,
  bio: '',
  interests: [],
  prompts: [],
};
let currentUserCache: CurrentUser = UNKNOWN_USER;

type MatchRow = { id: string; user_a: string; user_b: string; created_at: string };
type MessageRow = {
  id: string;
  match_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at?: string | null;
};

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    conversationId: row.match_id,
    senderId: row.sender_id,
    text: row.body,
    sentAt: row.created_at,
    readAt: row.read_at ?? null,
  };
}

/** Matches, with their messages, as the conversations the screens expect. */
async function loadConversations(): Promise<Conversation[]> {
  const me = requireUser();
  const client = supabase();

  const { data: matches, error } = await client
    .from('matches')
    .select('id, user_a, user_b, created_at');
  if (error || !matches || matches.length === 0) {
    return [];
  }

  const ids = (matches as MatchRow[]).map((m) => m.id);
  const { data: messages } = await client
    .from('messages')
    .select('id, match_id, sender_id, body, created_at, read_at')
    .in('match_id', ids)
    .order('created_at');

  const byMatch = new Map<string, Message[]>();
  for (const row of (messages ?? []) as MessageRow[]) {
    const list = byMatch.get(row.match_id) ?? [];
    list.push(toMessage(row));
    byMatch.set(row.match_id, list);
  }

  // Warm the cache so the matches list can render names without a fetch.
  const others = (matches as MatchRow[]).map((m) => (m.user_a === me ? m.user_b : m.user_a));
  await hydrateProfiles(others);

  return (matches as MatchRow[]).map((m) => ({
    id: m.id,
    profileId: m.user_a === me ? m.user_b : m.user_a,
    matchedAt: m.created_at,
    messages: byMatch.get(m.id) ?? [],
  }));
}

/** Fetches any of these profiles that are not cached yet. */
async function hydrateProfiles(ids: string[]): Promise<void> {
  const missing = [...new Set(ids)].filter((id) => !profileCache.has(id));
  if (missing.length === 0) {
    return;
  }
  const { data } = await supabase().from('profiles').select(PROFILE_COLUMNS).in('id', missing);
  const rows = (data ?? []) as ProfileRow[];
  const allPaths = rows.flatMap((r) => {
    const gallery = (r.photo_paths ?? []).filter(Boolean);
    return gallery.length > 0 ? gallery : r.photo_path ? [r.photo_path] : [];
  });
  const [prompts, photos] = await Promise.all([
    promptsFor(missing),
    signPhotos(allPaths),
  ]);
  for (const row of rows) {
    const gallery = (row.photo_paths ?? []).filter(Boolean);
    const orderedPaths = gallery.length > 0 ? gallery : row.photo_path ? [row.photo_path] : [];
    const signedUrls = orderedPaths.map((p) => photos.get(p) ?? '').filter(Boolean);
    profileCache.set(
      row.id,
      toProfile(
        row,
        'Distance unknown',
        prompts.get(row.id) ?? [],
        signedUrls[0] ?? null,
        signedUrls,
      ),
    );
  }
}

async function recordSwipe(
  profileId: string,
  decision: 'like' | 'pass' | 'superlike',
): Promise<LikeResult> {
  const me = requireUser();
  const client = supabase();

  const { error } = await client
    .from('swipes')
    .insert({ actor_id: me, target_id: profileId, decision });
  if (error) {
    // The daily cap is a trigger, so this is the server refusing rather than
    // the client having miscounted.
    if (/daily_like_limit_reached/.test(error.message)) {
      throw new Error('daily_like_limit_reached');
    }
    throw new Error(error.message);
  }

  if (decision === 'pass') {
    return { matched: false };
  }

  // Whether that produced a match is the trigger's decision, read back.
  const [lo, hi] = [me, profileId].sort();
  const { data } = await client
    .from('matches')
    .select('id')
    .eq('user_a', lo)
    .eq('user_b', hi)
    .maybeSingle();

  return data ? { matched: true, conversationId: data.id } : { matched: false };
}

/**
 * Undoes a swipe on the server via `rewind_swipe(uuid)` (migration 0030) so
 * re-swiping the restored card never collides with `(actor_id, target_id)`.
 */
export async function rewindSwipe(profileId: string): Promise<boolean> {
  const { data, error } = await supabase().rpc('rewind_swipe', { p_target: profileId });
  if (error) {
    return false;
  }
  return Boolean(data);
}

/**
 * Hydrates the signed-in member's own swipes (`You Liked`, passes, and today's
 * daily like quota history) plus blocks from Postgres so signing out or
 * switching devices never wipes `You Liked` or desyncs `likesRemaining`.
 */
export async function fetchMyDecisionsSnapshot(): Promise<{
  liked: string[];
  passed: string[];
  blocked: string[];
  history: DecisionRecord[];
}> {
  const me = requireUser();
  const client = supabase();

  const [swipesRes, blocksRes] = await Promise.all([
    client
      .from('swipes')
      .select('target_id, decision, created_at')
      .eq('actor_id', me)
      .order('created_at', { ascending: true })
      .limit(300),
    client.from('blocks').select('blocked_id').eq('blocker_id', me),
  ]);

  const liked: string[] = [];
  const passed: string[] = [];
  const history: DecisionRecord[] = [];

  for (const row of (swipesRes.data ?? []) as {
    target_id: string;
    decision: Decision;
    created_at: string;
  }[]) {
    if (row.decision === 'pass') {
      if (!passed.includes(row.target_id)) passed.push(row.target_id);
    } else if (!liked.includes(row.target_id)) {
      liked.push(row.target_id);
    }
    history.push({
      profileId: row.target_id,
      decision: row.decision,
      at: row.created_at,
    });
  }

  const blocked = ((blocksRes.data ?? []) as { blocked_id: string }[]).map((b) => b.blocked_id);
  for (const blockedId of blocked) {
    if (!passed.includes(blockedId)) {
      passed.push(blockedId);
    }
  }

  return { liked, passed, blocked, history };
}

/**
 * Inserts a row into `blocks`, ignoring duplicate-key errors so blocking an
 * already-blocked member is idempotent.
 */
export async function blockUser(profileId: string): Promise<void> {
  const me = requireUser();
  const { error } = await supabase()
    .from('blocks')
    .insert({ blocker_id: me, blocked_id: profileId });
  if (error && error.code !== '23505') {
    throw new Error(error.message);
  }
}

export const supabaseService: DataService = {
  async fetchDeck(_excludedIds: string[]): Promise<Profile[]> {
    // The exclusions are server-side: discover_feed already drops anyone
    // swiped on or blocked. Filtering again on the client would only let the
    // two disagree.
    // No radius argument any more. 0011 moved it onto the member's row,
    // because a caller-supplied distance is a locating oracle: vary it, watch
    // who appears, and you can binary-search how far away somebody is.
    const { data, error } = await supabase().rpc('discover_feed', { lim: 30 });
    if (error) {
      throw new Error(error.message);
    }
    const rows = (data ?? []) as (ProfileRow & { proximity: string })[];
    const ids = rows.map((r) => r.id);
    const [prompts, galleryMap] = await Promise.all([
      promptsFor(ids),
      galleryPathsFor(ids),
    ]);
    const allPaths = rows.flatMap((r) => {
      const g = galleryMap.get(r.id) ?? [];
      return g.length > 0 ? g : r.photo_path ? [r.photo_path] : [];
    });
    const photos = await signPhotos(allPaths);
    const deck = rows.map((r) => {
      const g = galleryMap.get(r.id) ?? [];
      const orderedPaths = g.length > 0 ? g : r.photo_path ? [r.photo_path] : [];
      const signedUrls = orderedPaths.map((p) => photos.get(p) ?? '').filter(Boolean);
      return toProfile(
        r,
        r.proximity,
        prompts.get(r.id) ?? [],
        signedUrls[0] ?? null,
        signedUrls,
      );
    });
    deck.forEach((p) => profileCache.set(p.id, p));
    return deck;
  },

  async fetchProfile(id: string): Promise<Profile | undefined> {
    await hydrateProfiles([id]);
    return profileCache.get(id);
  },

  getProfileSync(id: string): Profile | undefined {
    return profileCache.get(id);
  },

  async fetchCurrentUser(): Promise<CurrentUser> {
    const me = requireUser();
    const { data, error } = await supabase()
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', me)
      .single();
    if (error || !data) {
      throw new Error(error?.message ?? 'Could not load your profile.');
    }
    const row = data as ProfileRow;
    const gallery = (row.photo_paths ?? []).filter(Boolean);
    const orderedPaths = gallery.length > 0 ? gallery : row.photo_path ? [row.photo_path] : [];
    const [prompts, photos] = await Promise.all([
      promptsFor([me]),
      signPhotos(orderedPaths),
    ]);
    const signedUrls = orderedPaths.map((p) => photos.get(p) ?? '').filter(Boolean);
    currentUserCache = toCurrentUser(
      row,
      prompts.get(me) ?? [],
      signedUrls[0] ?? null,
      signedUrls,
    );
    return currentUserCache;
  },

  getCurrentUserSync(): CurrentUser {
    return currentUserCache;
  },

  async fetchConversations(blockedIds: string[]): Promise<Conversation[]> {
    const blocked = new Set(blockedIds);
    const all = await loadConversations();
    return all
      .filter((c) => !blocked.has(c.profileId))
      .sort((a, b) => {
        const at = a.messages.at(-1)?.sentAt ?? a.matchedAt;
        const bt = b.messages.at(-1)?.sentAt ?? b.matchedAt;
        return bt.localeCompare(at);
      });
  },

  async fetchConversation(id: string): Promise<Conversation | undefined> {
    const all = await loadConversations();
    return all.find((c) => c.id === id);
  },

  async sendMessage(conversationId: string, text: string): Promise<Message> {
    const me = requireUser();
    const { data, error } = await supabase()
      .from('messages')
      .insert({ match_id: conversationId, sender_id: me, body: text })
      .select('id, match_id, sender_id, body, created_at, read_at')
      .single();
    if (error || !data) {
      // 0014 caps sending in the database, so this is the server refusing
      // rather than the client having miscounted — the same shape as the
      // daily like cap. Turned into a sentence here because, unlike the like
      // cap, nothing downstream maps the bare code to copy.
      if (error && /message_rate_limit_reached/.test(error.message)) {
        throw new Error('You are sending messages too quickly. Try again in a minute.');
      }
      throw new Error(error?.message ?? 'Message failed to send.');
    }
    return toMessage(data as MessageRow);
  },

  async markConversationRead(conversationId: string): Promise<void> {
    const me = requireUser();
    await supabase()
      .from('messages')
      .update({ read_at: new Date().toISOString() })
      .eq('match_id', conversationId)
      .neq('sender_id', me)
      .is('read_at', null);
  },

  async unmatchConversation(conversationId: string): Promise<void> {
    requireUser();
    const { error } = await supabase().from('matches').delete().eq('id', conversationId);
    if (error) {
      throw new Error(error.message);
    }
  },

  async createConversation(profileId: string): Promise<Conversation | undefined> {
    // Matches are created by the reciprocal-like trigger, never by a client —
    // that is what stops someone conjuring a match with a stranger. So this
    // looks one up rather than making one.
    const all = await loadConversations();
    return all.find((c) => c.profileId === profileId);
  },

  async resetConversations(): Promise<void> {
    // Deliberately not implemented. On the seed backend this wipes local
    // state; here it would mean deleting real matches and messages, which is
    // not what a "reset swipes" button in Settings should quietly do.
    throw new Error('Resetting conversations is not available on a real account.');
  },

  registerLike(profileId: string): Promise<LikeResult> {
    return recordSwipe(profileId, 'like');
  },

  registerSuperLike(profileId: string): Promise<LikeResult> {
    return recordSwipe(profileId, 'superlike');
  },

  async registerPass(profileId: string): Promise<void> {
    await recordSwipe(profileId, 'pass');
  },

  async submitReport(
    profileId: string,
    reason: string,
    context: ReportContext,
    conversationId?: string,
  ): Promise<void> {
    const me = requireUser();
    const { error } = await supabase().from('reports').insert({
      reporter_id: me,
      reported_id: profileId,
      context,
      reason,
      match_id: conversationId || null,
    });
    if (error) {
      throw new Error(error.message);
    }
    // Reporting also blocks, because a report that leaves the other person
    // able to message you is not much use.
    await blockUser(profileId);
  },
};
