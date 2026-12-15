-- ---------------------------------------------------------------------------
-- 0021_dynamic_like_cap.sql
--
-- Syncs Postgres `enforce_swipe_limit()` with `public.app_config.daily_like_cap`
-- (migration 0017) so changing the daily free like limit in NearMatch-Admin's
-- 1-Click Live Updates updates BOTH the mobile UI and the server-side trigger
-- atomically (falling back safely to 6).
-- ---------------------------------------------------------------------------

begin;

create or replace function public.enforce_swipe_limit()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
declare
  used     int;
  free_cap int;
  cap      int;
begin
  if new.decision = 'pass' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('nearmatch:swipe:' || new.actor_id::text, 0));

  select coalesce(daily_like_cap, 6)
    into free_cap
    from public.app_config
   where id = 1;
  free_cap := coalesce(free_cap, 6);

  select case when e.tier = 'premium' and (e.expires_at is null or e.expires_at > now())
              then 2147483647 else free_cap end
    into cap
    from public.entitlements e
   where e.user_id = new.actor_id;

  cap := coalesce(cap, free_cap);

  select count(*) into used
  from public.swipes
  where actor_id = new.actor_id
    and decision <> 'pass'
    and created_at >= date_trunc('day', now());

  if used >= cap then
    raise exception 'daily_like_limit_reached' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

commit;
