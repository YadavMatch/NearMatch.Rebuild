/**
 * Who we have liked, passed, blocked and reported.
 *
 * Persisted to AsyncStorage so the deck does not reset on every reload. This
 * is device-local by design: the authoritative copy belongs on a server,
 * which is also the only place a block can actually be enforced.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';

import { getLivePremiumStatus } from '@/lib/purchases';
import {
  blockUser,
  fetchEntitlement,
  fetchMyDecisionsSnapshot,
  registerLike,
  registerPass,
  registerSuperLike,
  resetConversations,
  rewindSwipe,
  submitReport,
} from '@/services';
import { useAppConfig } from '@/store/app-config';
import { useAuth } from '@/store/auth';
import {
  FREE_DAILY_LIKES,
  type Decision,
  type DecisionRecord,
  type Report,
  type ReportContext,
  type ReportReason,
} from '@/types';

const STORAGE_KEY = 'decisions.v2';

type State = {
  liked: string[];
  passed: string[];
  blocked: string[];
  reports: Report[];
  /** Most recent decision last. Drives the rewind button. */
  history: DecisionRecord[];
  /** False until the welcome screen has been dismissed once. */
  seenWelcome: boolean;
  /**
   * When the person confirmed they are 18 or over, ISO 8601.
   *
   * Stored as a timestamp rather than a boolean so there is a record of
   * when the confirmation was given, which is what an age declaration is
   * worth anything for.
   */
  ageConfirmedAt: string | null;
  /** Date of birth they entered, ISO date. Kept to recheck the declaration. */
  dateOfBirth: string | null;
  /** Set when someone declared an age under 18. A hard stop. */
  underageBlockedAt: string | null;
  /**
   * Whether this account has Premium.
   *
   * There is no billing yet, so nothing can set this except the developer
   * toggle in Settings. It is modelled now so the cap and the paywall are
   * one mechanism rather than two, which is how the backend enforces it.
   */
  premium: boolean;
  /** False until AsyncStorage has been read, so the deck does not flash stale cards. */
  hydrated: boolean;
};

const initialState: State = {
  liked: [],
  passed: [],
  blocked: [],
  reports: [],
  history: [],
  seenWelcome: false,
  ageConfirmedAt: null,
  dateOfBirth: null,
  underageBlockedAt: null,
  premium: false,
  hydrated: false,
};

type Action =
  | { type: 'hydrated'; state: Omit<State, 'hydrated'> }
  | { type: 'decided'; profileId: string; decision: Decision }
  | { type: 'revertDecision'; profileId: string }
  | { type: 'undone' }
  | { type: 'blocked'; profileId: string }
  | { type: 'reported'; report: Report }
  | { type: 'seenWelcome' }
  | { type: 'showWelcome' }
  | { type: 'ageConfirmed'; dateOfBirth: string }
  | { type: 'underage' }
  | { type: 'setPremium'; premium: boolean }
  | {
      type: 'syncedFromServer';
      liked: string[];
      passed: string[];
      blocked: string[];
      history: DecisionRecord[];
    }
  | { type: 'reset'; clearConsent?: boolean };

/** Adds an id to a list without duplicating it. */
function add(list: string[], id: string): string[] {
  return list.includes(id) ? list : [...list, id];
}

/** Removes every occurrence of an id. */
function remove(list: string[], id: string): string[] {
  return list.filter((entry) => entry !== id);
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'hydrated':
      return { ...action.state, hydrated: true };
    case 'decided': {
      const history = [
        ...state.history,
        { profileId: action.profileId, decision: action.decision, at: new Date().toISOString() },
      ];
      return action.decision === 'pass'
        ? { ...state, passed: add(state.passed, action.profileId), history }
        : { ...state, liked: add(state.liked, action.profileId), history };
    }
    case 'revertDecision': {
      // Targeted rollback for an optimistic swipe whose network request failed,
      // so concurrent swipes on other profiles are left untouched.
      const idx = state.history.findLastIndex((entry) => entry.profileId === action.profileId);
      const nextHistory =
        idx === -1
          ? state.history
          : [...state.history.slice(0, idx), ...state.history.slice(idx + 1)];
      return {
        ...state,
        liked: remove(state.liked, action.profileId),
        passed: remove(state.passed, action.profileId),
        history: nextHistory,
      };
    }
    case 'undone': {
      const last = state.history.at(-1);
      if (!last) {
        return state;
      }
      // A blocked person is deliberately not restored by rewind — undoing a
      // block should be a separate, explicit act, not a side effect of
      // tapping back once.
      if (state.blocked.includes(last.profileId)) {
        return { ...state, history: state.history.slice(0, -1) };
      }
      return {
        ...state,
        liked: remove(state.liked, last.profileId),
        passed: remove(state.passed, last.profileId),
        history: state.history.slice(0, -1),
      };
    }
    case 'ageConfirmed':
      return {
        ...state,
        ageConfirmedAt: new Date().toISOString(),
        dateOfBirth: action.dateOfBirth,
        underageBlockedAt: null,
      };
    case 'underage':
      return { ...state, underageBlockedAt: new Date().toISOString(), ageConfirmedAt: null };
    case 'setPremium':
      return { ...state, premium: action.premium };
    case 'syncedFromServer':
      return {
        ...state,
        liked: action.liked,
        passed: action.passed,
        blocked: action.blocked,
        history: action.history,
      };
    case 'seenWelcome':
      return { ...state, seenWelcome: true };
    case 'showWelcome':
      return { ...state, seenWelcome: false };
    case 'blocked':
      // A blocked person is also removed from the deck, hence `passed` too.
      return {
        ...state,
        blocked: add(state.blocked, action.profileId),
        passed: add(state.passed, action.profileId),
      };
    case 'reported':
      return { ...state, reports: [...state.reports, action.report] };
    case 'reset':
      // Keeps `seenWelcome` and age-gate fields on normal sign-out/sample reset,
      // unless `clearConsent` is explicitly requested (e.g., Withdraw consent or
      // Delete account). `underageBlockedAt` is always preserved as a hard stop.
      return {
        ...initialState,
        seenWelcome: action.clearConsent ? false : state.seenWelcome,
        ageConfirmedAt: action.clearConsent ? null : state.ageConfirmedAt,
        dateOfBirth: action.clearConsent ? null : state.dateOfBirth,
        underageBlockedAt: state.underageBlockedAt,
        premium: false,
        hydrated: true,
      };
    default:
      return state;
  }
}

type DecisionsValue = {
  state: State;
  /** Ids to exclude from the deck: everyone already seen or blocked. */
  excludedIds: string[];
  isBlocked: (profileId: string) => boolean;
  /** True when there is a decision the rewind button can take back. */
  canUndo: boolean;
  /** Resolves to the conversation id when the like produced a match. */
  like: (profileId: string) => Promise<string | undefined>;
  /** A super like always matches, and always opens a conversation. */
  superLike: (profileId: string) => Promise<string | undefined>;
  pass: (profileId: string) => Promise<void>;
  /** Takes back the last like or pass and returns the profile id undone. */
  undo: () => string | undefined;
  completeWelcome: () => Promise<void>;
  showWelcomeAgain: () => Promise<void>;
  /** Likes sent today. Passes do not count. */
  likesUsedToday: number;
  /** Likes left today, or null when there is no cap. */
  likesRemaining: number | null;
  /** False once a free account has used its daily likes. */
  canLike: boolean;
  setPremium: (premium: boolean) => Promise<void>;
  /** Re-syncs Premium status from Supabase and StoreKit. */
  refreshEntitlement: () => Promise<boolean>;
  /** Records an 18+ declaration against the date of birth given. */
  confirmAge: (dateOfBirth: Date) => Promise<void>;
  /** Records that someone declared an age under 18. */
  blockUnderage: () => Promise<void>;
  block: (profileId: string) => Promise<void>;
  report: (
    profileId: string,
    reason: ReportReason,
    context?: ReportContext,
    conversationId?: string,
  ) => Promise<void>;
  reset: (options?: { clearConsent?: boolean }) => Promise<void>;
};

const DecisionsContext = createContext<DecisionsValue | undefined>(undefined);

export function DecisionsProvider({ children }: { children: ReactNode }) {
  const { config } = useAppConfig();
  const { user, ready: authReady } = useAuth();
  const dailyLikeCap = config.dailyLikeCap || FREE_DAILY_LIKES;
  const [state, dispatch] = useReducer(reducer, initialState);
  const previousUserIdRef = useRef<string | null>(null);

  // Read persisted state once on mount. A corrupt or absent value is not an
  // error worth surfacing — we just start fresh.
  useEffect(() => {
    let cancelled = false;

    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (cancelled) {
          return;
        }
        const parsed = raw ? (JSON.parse(raw) as Partial<State>) : {};
        dispatch({
          type: 'hydrated',
          state: {
            liked: parsed.liked ?? [],
            passed: parsed.passed ?? [],
            blocked: parsed.blocked ?? [],
            reports: parsed.reports ?? [],
            history: parsed.history ?? [],
            seenWelcome: parsed.seenWelcome ?? false,
            ageConfirmedAt: parsed.ageConfirmedAt ?? null,
            dateOfBirth: parsed.dateOfBirth ?? null,
            underageBlockedAt: parsed.underageBlockedAt ?? null,
            premium: parsed.premium ?? false,
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          dispatch({
            type: 'hydrated',
            state: {
              liked: [],
              passed: [],
              blocked: [],
              reports: [],
              history: [],
              seenWelcome: false,
              ageConfirmedAt: null,
              dateOfBirth: null,
              underageBlockedAt: null,
              premium: false,
            },
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Mirror every change back to storage. Only after hydration, or the first
  // write would overwrite saved state with the empty initial value.
  useEffect(() => {
    if (!state.hydrated) {
      return;
    }
    const {
      liked,
      passed,
      blocked,
      reports,
      history,
      seenWelcome,
      ageConfirmedAt,
      dateOfBirth,
      underageBlockedAt,
      premium,
    } = state;
    AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        liked,
        passed,
        blocked,
        reports,
        history,
        seenWelcome,
        ageConfirmedAt,
        dateOfBirth,
        underageBlockedAt,
        premium,
      }),
    ).catch(
      () => {
        // Persistence is a convenience here; failing to write must not break the app.
      },
    );
  }, [state]);

  // Both of these record the decision before the server has accepted it, so
  // the deck advances with the swipe rather than after a round trip. If the
  // server then refuses — the daily cap is enforced by a trigger — the local
  // record has to come back off, or the profile is excluded from the deck
  // forever despite never having been swiped on.
  const like = useCallback(async (profileId: string) => {
    dispatch({ type: 'decided', profileId, decision: 'like' });
    try {
      const result = await registerLike(profileId);
      return result.matched ? result.conversationId : undefined;
    } catch (e) {
      dispatch({ type: 'revertDecision', profileId });
      throw e;
    }
  }, []);

  const superLike = useCallback(async (profileId: string) => {
    dispatch({ type: 'decided', profileId, decision: 'superlike' });
    try {
      const result = await registerSuperLike(profileId);
      return result.matched ? result.conversationId : undefined;
    } catch (e) {
      dispatch({ type: 'revertDecision', profileId });
      throw e;
    }
  }, []);

  const pass = useCallback(async (profileId: string) => {
    dispatch({ type: 'decided', profileId, decision: 'pass' });
    await registerPass(profileId);
  }, []);

  const block = useCallback(async (profileId: string) => {
    await blockUser(profileId);
    dispatch({ type: 'blocked', profileId });
  }, []);

  const report = useCallback(
    async (
      profileId: string,
      reason: ReportReason,
      context: ReportContext = 'profile',
      conversationId?: string,
    ) => {
      await submitReport(profileId, reason, context, conversationId);
      dispatch({
        type: 'reported',
        report: {
          profileId,
          reason,
          context,
          conversationId,
          reportedAt: new Date().toISOString(),
        },
      });
      // Reporting someone also blocks them — nobody reports a person and then
      // wants to keep seeing them or hearing from them.
      dispatch({ type: 'blocked', profileId });
    },
    [],
  );

  const setPremium = useCallback(async (premium: boolean) => {
    dispatch({ type: 'setPremium', premium });
  }, []);

  const refreshEntitlement = useCallback(async (): Promise<boolean> => {
    if (!user) {
      return false;
    }
    const [serverPremium, storePremium] = await Promise.all([
      fetchEntitlement().catch(() => null),
      getLivePremiumStatus(user.id).catch(() => null),
    ]);
    const active = Boolean(serverPremium || storePremium);
    if (serverPremium !== null || storePremium !== null) {
      dispatch({ type: 'setPremium', premium: active });
    }
    return active;
  }, [user]);

  // Clear per-account decisions and entitlement when signing out or switching
  // accounts so one account never inherits another's swipes, blocks, or tier.
  useEffect(() => {
    if (!authReady) {
      return;
    }
    const nextUserId = user?.id ?? null;
    const prevUserId = previousUserIdRef.current;
    previousUserIdRef.current = nextUserId;

    if (prevUserId !== null && prevUserId !== nextUserId) {
      dispatch({ type: 'reset' });
    }
  }, [authReady, user?.id]);

  // With an account, Premium is whatever the server / StoreKit says — the same
  // value the like-limit trigger reads.
  useEffect(() => {
    if (!user) {
      return;
    }
    let cancelled = false;
    Promise.all([
      fetchEntitlement().catch(() => null),
      getLivePremiumStatus(user.id).catch(() => null),
      fetchMyDecisionsSnapshot().catch(() => null),
    ]).then(([serverPremium, storePremium, serverDecisions]) => {
      if (cancelled) {
        return;
      }
      if (serverPremium !== null || storePremium !== null) {
        dispatch({ type: 'setPremium', premium: Boolean(serverPremium || storePremium) });
      }
      if (serverDecisions) {
        dispatch({
          type: 'syncedFromServer',
          liked: serverDecisions.liked,
          passed: serverDecisions.passed,
          blocked: serverDecisions.blocked,
          history: serverDecisions.history,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const confirmAge = useCallback(async (dateOfBirth: Date) => {
    const year = String(dateOfBirth.getFullYear()).padStart(4, '0');
    const month = String(dateOfBirth.getMonth() + 1).padStart(2, '0');
    const day = String(dateOfBirth.getDate()).padStart(2, '0');
    dispatch({ type: 'ageConfirmed', dateOfBirth: `${year}-${month}-${day}` });
  }, []);

  const blockUnderage = useCallback(async () => {
    dispatch({ type: 'underage' });
  }, []);

  const completeWelcome = useCallback(async () => {
    dispatch({ type: 'seenWelcome' });
  }, []);

  const showWelcomeAgain = useCallback(async () => {
    dispatch({ type: 'showWelcome' });
  }, []);

  const reset = useCallback(async (options?: { clearConsent?: boolean }) => {
    dispatch({ type: 'reset', clearConsent: options?.clearConsent });
    // Conversations are reset too. Clearing the swipes while leaving matches
    // behind would leave conversations with people who are back in the deck.
    await Promise.all([
      AsyncStorage.removeItem(STORAGE_KEY).catch(() => {}),
      resetConversations().catch(() => {}),
    ]);
  }, []);

  const value = useMemo<DecisionsValue>(() => {
    const excludedIds = [...new Set([...state.liked, ...state.passed, ...state.blocked])];
    const last = state.history.at(-1);
    const canUndo = Boolean(
      last &&
        !state.blocked.includes(last.profileId) &&
        (last.decision === 'pass' ||
          state.premium ||
          Date.now() - new Date(last.at).getTime() < 5 * 60_000),
    );

    // Counted from the start of the UTC day, matching Postgres `date_trunc('day', now())`.
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const likesUsedToday = state.history.filter(
      (entry) => entry.decision !== 'pass' && new Date(entry.at).getTime() >= startOfDay.getTime(),
    ).length;

    return {
      state,
      excludedIds,
      isBlocked: (profileId: string) => state.blocked.includes(profileId),
      canUndo,
      likesUsedToday,
      likesRemaining: state.premium ? null : Math.max(0, dailyLikeCap - likesUsedToday),
      canLike: state.premium || likesUsedToday < dailyLikeCap,
      setPremium,
      refreshEntitlement,
      like,
      superLike,
      pass,
      undo: () => {
        if (!last || !canUndo) {
          return undefined;
        }
        const targetId = last.profileId;
        dispatch({ type: 'undone' });
        rewindSwipe(targetId)
          .then((ok) => {
            if (!ok) {
              return fetchMyDecisionsSnapshot().then((snap) => {
                if (snap) {
                  dispatch({
                    type: 'syncedFromServer',
                    liked: snap.liked,
                    passed: snap.passed,
                    blocked: snap.blocked,
                    history: snap.history,
                  });
                }
              });
            }
          })
          .catch(() => {});
        return targetId;
      },
      completeWelcome,
      showWelcomeAgain,
      confirmAge,
      blockUnderage,
      block,
      report,
      reset,
    };
  }, [
    state,
    like,
    superLike,
    pass,
    block,
    report,
    reset,
    completeWelcome,
    showWelcomeAgain,
    confirmAge,
    blockUnderage,
    setPremium,
    refreshEntitlement,
    dailyLikeCap,
  ]);

  return <DecisionsContext.Provider value={value}>{children}</DecisionsContext.Provider>;
}

export function useDecisions(): DecisionsValue {
  const value = useContext(DecisionsContext);
  if (!value) {
    throw new Error('useDecisions must be used inside a DecisionsProvider');
  }
  return value;
}
