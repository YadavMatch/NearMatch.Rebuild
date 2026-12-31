import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';
import { getLivePremiumStatus } from '@/lib/purchases';

type Action = 'pause' | 'resume' | 'hide' | 'show' | 'status';
type Membership = {
  member: string;
  hidden: boolean;
  paused: boolean;
  saved: number;
  active: boolean;
  until: string | null;
};

export function useMembership(id: string | undefined, apply: (active: boolean) => void) {
  const [record, setRecord] = useState<Membership | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const seq = useRef(0);
  const update = useCallback(
    async (action: Action = 'status') => {
      if (!id || pending.current) return false;
      const version = ++seq.current;
      const editing = action !== 'status';
      if (editing) {
        pending.current = true;
        setBusy(true);
      }
      try {
        const { data, error } = await supabase().rpc('my_membership', { action });
        if (error || data?.member !== id) throw new Error('Unable to verify membership');
        const value = data as Membership;
        const active =
          !value.paused &&
          (value.active || Boolean(await getLivePremiumStatus(id).catch(() => false)));
        if (version !== seq.current) return false;
        setRecord(value);
        apply(active);
        return active;
      } finally {
        if (editing) {
          pending.current = false;
          setBusy(false);
        }
      }
    },
    [id, apply],
  );
  const refresh = useCallback(() => update().catch(() => false), [update]);
  useEffect(() => {
    const invalidate = () => { seq.current++; };
    if (!id) return;
    const initial = setTimeout(refresh, 0);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refresh();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, 60000);
    return () => {
      clearTimeout(initial);
      invalidate();
      sub.remove();
      clearInterval(timer);
    };
  }, [id, refresh]);
  return {
    membership: record?.member === id ? record : null,
    updateMembership: update,
    membershipBusy: busy,
    refreshEntitlement: refresh,
  };
}
