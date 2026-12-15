-- ---------------------------------------------------------------------------
-- 0019_v12_connected_features.sql
--
-- Connects NearMatch v1.2 mobile features cleanly to Supabase & NearMatch-Admin:
--   1. Gender & discovery preferences (interested_in, min_age, max_age)
--   2. Real Priority Likes + gender/age filtering inside `discover_feed()`
--   3. Real "See Who Liked You" RPC (`incoming_likes`) with server-side
--      Premium entitlement check & composite partial index on `swipes`
--   4. Authenticated mobile error telemetry RPC (`log_mobile_event`) writing
--      safely into `public.system_events` for NearMatch-Admin's Errors Console
--   5. Unified `discovery_preferences()` RPC (gender, interested_in, age range,
--      and marketing push opt-in)
--
-- Idempotent and 100% backward compatible with v1.0 / v1.1 clients.
-- ---------------------------------------------------------------------------

begin;

-- ------------------------------------------ 1. Gender & discovery preferences

alter table public.profiles
  add column if not exists gender text
    check (gender in ('woman', 'man', 'nonbinary'));

-- 0001 revoked table-wide UPDATE on profiles and granted it column by column,
-- so authenticated members need explicit column-level UPDATE on `gender`.
grant update (gender) on public.profiles to authenticated;

alter table public.profiles_private
  add column if not exists interested_in text not null default 'everyone'
    check (interested_in in ('everyone', 'women', 'men', 'nonbinary'));

alter table public.profiles_private
  add column if not exists min_age int not null default 18
    check (min_age between 18 and 99);

alter table public.profiles_private
  add column if not exists max_age int not null default 60
    check (max_age between 18 and 99);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_private_age_range_check'
  ) then
    alter table public.profiles_private
      add constraint profiles_private_age_range_check
      check (max_age >= min_age);
  end if;
end $$;

-- Partial index accelerating incoming likes ("See Who Liked You") lookups.
create index if not exists swipes_target_likes_idx
  on public.swipes (target_id, created_at desc)
  where decision in ('like', 'superlike');

-- Index supporting active Premium priority ordering in `discover_feed()`.
create index if not exists entitlements_active_premium_idx
  on public.entitlements (user_id)
  where tier = 'premium';

-- ----------------------------------- 2. Unified discovery_preferences() RPC

create or replace function public.discovery_preferences()
returns table (
  gender                 text,
  interested_in          text,
  min_age                int,
  max_age                int,
  push_marketing_opt_in  boolean
)
language sql stable security definer
set search_path = public
as $$
  select
    p.gender,
    coalesce(pr.interested_in, 'everyone') as interested_in,
    coalesce(pr.min_age, 18) as min_age,
    coalesce(pr.max_age, 60) as max_age,
    coalesce(pr.push_marketing_opt_in, true) as push_marketing_opt_in
  from public.profiles p
  left join public.profiles_private pr on pr.id = p.id
  where p.id = auth.uid();
$$;

revoke execute on function public.discovery_preferences() from public, anon;
grant  execute on function public.discovery_preferences() to authenticated;

-- ---------------------- 3. Priority Likes + Gender/Age Filters in discover_feed

-- Return type is unchanged from 0011 so v1.0/v1.1 clients stay compatible.
create or replace function public.discover_feed(lim int default 30, page_offset int default 0)
returns table (
  id              uuid,
  name            text,
  age             int,
  job_title       text,
  location_label  text,
  bio             text,
  interests       text[],
  emoji           text,
  photo_path      text,
  verified        boolean,
  last_active_at  timestamptz,
  proximity       text
)
language sql stable security definer
set search_path = public, extensions
as $$
  with me as (
    select
      pr.geo,
      pr.discovery_radius_m as radius_m,
      coalesce(pr.interested_in, 'everyone') as interested_in,
      coalesce(pr.min_age, 18) as min_age,
      coalesce(pr.max_age, 60) as max_age
    from public.profiles_private pr
    where pr.id = auth.uid()
  ),
  eligible as (
    select
      p.id, p.name, p.age, p.job_title, p.location_label, p.bio, p.interests,
      p.emoji, p.photo_path, p.verified, p.last_active_at,
      -- Active Premium members receive priority placement within nearby bands.
      (ent.user_id is not null) as is_priority,
      case
        when extensions.st_distance(pp.geo, me.geo) <  5000 then 0
        when extensions.st_distance(pp.geo, me.geo) < 15000 then 1
        when extensions.st_distance(pp.geo, me.geo) < 35000 then 2
        when extensions.st_distance(pp.geo, me.geo) < 75000 then 3
        else 4
      end as band
    from public.profiles p
    join public.profiles_private pp on pp.id = p.id
    left join public.entitlements ent
      on ent.user_id = p.id
     and ent.tier = 'premium'
     and (ent.expires_at is null or ent.expires_at > now())
    cross join me
    where auth.uid() is not null
      and me.geo is not null
      and me.radius_m is not null
      and pp.geo is not null
      and pp.discovery_radius_m is not null
      and extensions.st_dwithin(
            pp.geo, me.geo, least(me.radius_m, pp.discovery_radius_m)
          )
      and p.id <> auth.uid()
      and p.deleted_at is null
      and p.is_discoverable
      -- Age range filter
      and p.age between me.min_age and me.max_age
      -- Gender preference filter ('everyone' includes profiles without gender set)
      and (
        me.interested_in = 'everyone'
        or (me.interested_in = 'women' and p.gender = 'woman')
        or (me.interested_in = 'men' and p.gender = 'man')
        or (me.interested_in = 'nonbinary' and p.gender = 'nonbinary')
      )
      and not exists (
        select 1 from public.swipes s where s.actor_id = auth.uid() and s.target_id = p.id
      )
      and not public.is_blocked(auth.uid(), p.id)
  )
  select
    e.id, e.name, e.age, e.job_title, e.location_label, e.bio, e.interests,
    e.emoji, e.photo_path, e.verified, e.last_active_at,
    case
      when e.band = 0 then 'Nearby'
      else coalesce(nullif(btrim(e.location_label), ''), 'Further away')
    end::text as proximity
  from eligible e
  order by e.band, e.is_priority desc, e.last_active_at desc, e.id
  offset greatest(coalesce(page_offset, 0), 0)
  limit  least(greatest(coalesce(lim, 30), 1), 50);
$$;

revoke execute on function public.discover_feed(int, int) from public, anon;
grant  execute on function public.discover_feed(int, int) to authenticated;

-- ------------------------------------------- 4. Real "See Who Liked You" RPC

create or replace function public.incoming_likes(lim int default 50)
returns table (
  id              uuid,
  name            text,
  age             int,
  job_title       text,
  location_label  text,
  bio             text,
  interests       text[],
  emoji           text,
  photo_path      text,
  verified        boolean,
  liked_at        timestamptz,
  is_superlike    boolean,
  is_unlocked     boolean
)
language sql stable security definer
set search_path = public
as $$
  with caller_entitlement as (
    select exists (
      select 1
      from public.entitlements e
      where e.user_id = auth.uid()
        and e.tier = 'premium'
        and (e.expires_at is null or e.expires_at > now())
    ) as has_premium
  )
  select
    p.id,
    case when ce.has_premium then p.name else 'Someone nearby' end as name,
    p.age,
    case when ce.has_premium then p.job_title else '' end as job_title,
    case when ce.has_premium then p.location_label else 'Nearby' end as location_label,
    case when ce.has_premium then p.bio else '' end as bio,
    case when ce.has_premium then p.interests else '{}'::text[] end as interests,
    p.emoji,
    p.photo_path,
    p.verified,
    s.created_at as liked_at,
    (s.decision = 'superlike') as is_superlike,
    ce.has_premium as is_unlocked
  from public.swipes s
  join public.profiles p on p.id = s.actor_id
  cross join caller_entitlement ce
  where auth.uid() is not null
    and s.target_id = auth.uid()
    and s.decision in ('like', 'superlike')
    and p.deleted_at is null
    and p.is_discoverable
    and not exists (
      select 1
      from public.swipes mine
      where mine.actor_id = auth.uid()
        and mine.target_id = p.id
    )
    and not public.is_blocked(auth.uid(), p.id)
  order by (s.decision = 'superlike') desc, s.created_at desc
  limit least(greatest(coalesce(lim, 50), 1), 100);
$$;

revoke execute on function public.incoming_likes(int) from public, anon;
grant  execute on function public.incoming_likes(int) to authenticated;

-- ----------------------------------- 5. Mobile error telemetry -> system_events

create or replace function public.log_mobile_event(
  p_severity text,
  p_title    text,
  p_details  text default ''
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_severity text;
  v_title    text;
  v_details  text;
  v_recent   int;
begin
  -- Validate & clamp inputs so clients cannot flood or abuse the table.
  v_severity := case when p_severity = 'warning' then 'warning' else 'error' end;
  v_title := left(coalesce(nullif(btrim(p_title), ''), 'Mobile runtime error'), 160);
  v_details := left(coalesce(p_details, ''), 1200);

  -- Basic global flood guard: cap mobile telemetry inserts to 60 per 10 minutes.
  select count(*) into v_recent
  from public.system_events
  where source = 'mobile'
    and created_at > now() - interval '10 minutes';

  if v_recent >= 60 then
    return;
  end if;

  insert into public.system_events (severity, source, title, details)
  values (v_severity, 'mobile', v_title, v_details);
end;
$$;

revoke execute on function public.log_mobile_event(text, text, text) from public, anon;
grant  execute on function public.log_mobile_event(text, text, text) to authenticated;

-- Covering indexes for push_deliveries FKs & duplicate matches index cleanup.
create index if not exists push_deliveries_campaign_id_idx
  on public.push_deliveries (campaign_id);

create index if not exists push_deliveries_template_id_idx
  on public.push_deliveries (template_id);

drop index if exists public.idx_matches_user_b_fk;

commit;
