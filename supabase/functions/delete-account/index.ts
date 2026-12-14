/**
 * Hard-deletes the authenticated user's NearMatch account.
 *
 * 1. Verifies the caller's Supabase JWT using the anon/user client.
 * 2. Soft-deletes the profile immediately via `delete_my_profile()` so the
 *    member leaves every feed and match right away.
 * 3. Removes any uploaded files under `<uid>/` in the `profile-photos` bucket.
 * 4. Deletes the user from `auth.users` via the service-role Admin API so the
 *    same email can re-register cleanly (Apple Guideline 5.1.1(v) & India DPDP).
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS });
  }
  if (req.method !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json(503, { error: 'Account deletion service is not configured.' });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return json(401, { error: 'Missing bearer token.' });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();

  if (authError || !user) {
    return json(401, { error: 'Invalid or expired session.' });
  }

  // Step 1: Soft-delete profile immediately under caller identity.
  await userClient.rpc('delete_my_profile');

  // Step 2: Admin client cleans up private storage photos and auth.users row.
  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: files } = await adminClient.storage.from('profile-photos').list(user.id);
  if (files && files.length > 0) {
    const paths = files.map((f) => `${user.id}/${f.name}`);
    await adminClient.storage.from('profile-photos').remove(paths);
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(user.id);
  if (deleteError) {
    return json(500, { error: deleteError.message });
  }

  return json(200, { deleted: true });
});
