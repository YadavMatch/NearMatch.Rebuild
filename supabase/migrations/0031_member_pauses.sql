create table public.member_pauses(
 member uuid primary key references public.profiles(id) on delete cascade,
 hidden boolean not null default false,
 frozen_at timestamptz,
 benefit_end timestamptz,
 paid_through timestamptz
);
alter table public.member_pauses enable row level security;
revoke all on public.member_pauses from public,anon,authenticated;
grant select on public.member_pauses to authenticated;
create policy own_pause on public.member_pauses for select to authenticated using(member=(select auth.uid()));

-- Store dates remain authoritative for billing. Only access checks use this view.
create view public.benefit_access with (security_invoker=true) as
select e.user_id,case when m.frozen_at is not null then 'free'::public.billing_tier
 when m.benefit_end>now() then 'premium'::public.billing_tier else e.tier end tier,
 case when e.tier='premium' and e.expires_at is null then null
 else greatest(e.expires_at,m.benefit_end) end expires_at
from public.entitlements e left join public.member_pauses m on m.member=e.user_id;
revoke all on public.benefit_access from public,anon,authenticated;
grant select on public.benefit_access to authenticated;

create function public.roll_benefit_time() returns trigger language plpgsql security definer set search_path='' as $$
declare m public.member_pauses; anchor timestamptz; extra interval; term_start timestamptz;
begin
 select * into m from public.member_pauses where member=new.user_id for update;
 if not found or m.benefit_end is null then return new; end if;
 anchor:=coalesce(m.frozen_at,now());
 if new.tier='premium' and new.expires_at is not null then
  -- A delayed webhook must not consume frozen days. Count only the new paid interval.
  select started_at into term_start from public.subscription_events
   where user_id=new.user_id and expires_at=new.expires_at and event_type in ('started','renewed')
   order by created_at desc limit 1;
  extra:=greatest(interval '0',new.expires_at-greatest(m.paid_through,
   case when m.frozen_at is not null then coalesce(term_start,now()) else now() end));
  update public.member_pauses set benefit_end=greatest(anchor,m.benefit_end)+extra,
   paid_through=greatest(m.paid_through,new.expires_at) where member=new.user_id;
 elsif new.tier='free' and old.tier='premium' and old.expires_at>now() then
  -- Early revocation removes the revoked remainder, retaining prior saved time.
  update public.member_pauses set benefit_end=greatest(anchor,m.benefit_end-(old.expires_at-now())),
   frozen_at=case when m.benefit_end-anchor>old.expires_at-now() then m.frozen_at end,
   paid_through=now() where member=new.user_id;
 end if;
 return new;
end $$;
revoke all on function public.roll_benefit_time() from public,anon,authenticated;
create trigger preserve_benefit_time after update of tier,expires_at on public.entitlements
 for each row execute function public.roll_benefit_time();

create function public.my_membership(action text default 'status') returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); m public.member_pauses; e public.entitlements; finish timestamptz; active boolean;
begin
 if uid is null or not exists(select from public.profiles where id=uid and deleted_at is null) then raise exception 'Sign in required'; end if;
 if action not in ('status','hide','show','pause','resume') then raise exception 'Invalid action'; end if;
 if action<>'status' then
  select * into strict e from public.entitlements where user_id=uid for update;
  insert into public.member_pauses(member) values(uid) on conflict do nothing;
  select * into strict m from public.member_pauses where member=uid for update;
  if action in ('hide','show') then
   update public.member_pauses set hidden=(action='hide') where member=uid;
  elsif action='pause' and m.frozen_at is null then
   select expires_at into finish from public.benefit_access where user_id=uid and tier='premium';
   if finish is null or finish<=now() then raise exception 'No timed Premium access'; end if;
   update public.member_pauses set frozen_at=now(),benefit_end=finish,
    paid_through=greatest(m.paid_through,e.expires_at) where member=uid;
  elsif action='resume' and m.frozen_at is not null then
   update public.member_pauses set benefit_end=now()+(m.benefit_end-m.frozen_at),frozen_at=null where member=uid;
  end if;
 end if;
 select * into m from public.member_pauses where member=uid;
 select tier='premium' and (expires_at is null or expires_at>now()),expires_at into active,finish from public.benefit_access where user_id=uid;
 return jsonb_build_object('member',uid,'hidden',coalesce(m.hidden,false),'paused',m.frozen_at is not null,
 'active',coalesce(active,false),'until',finish,'saved',coalesce(extract(epoch from (m.benefit_end-m.frozen_at)),0));
end $$;
revoke all on function public.my_membership(text) from public,anon;
grant execute on function public.my_membership(text) to authenticated;

-- Keep the current feed and swipe logic, changing only access and visibility predicates.
do $$
declare f regprocedure; body text; changed text;
begin
 foreach f in array array['public.discover_feed(integer,integer)'::regprocedure,
 'public.discover_feed_legacy_0004(integer,integer)'::regprocedure,
 'public.incoming_likes(integer)'::regprocedure,'public.enforce_swipe_limit()'::regprocedure,
 'public.rewind_swipe(uuid)'::regprocedure] loop
  body:=pg_get_functiondef(f);
  changed:=replace(replace(body,'public.entitlements ','public.benefit_access '),'join entitlements ','join public.benefit_access ');
  if changed=body then raise exception 'Access predicate changed in %',f; end if;
  if body like '%p.is_discoverable%' then
   changed:=replace(changed,'p.is_discoverable','p.is_discoverable and not exists(select from public.member_pauses mp where mp.member=p.id and mp.hidden)');
  end if;
  execute changed;
 end loop;
end $$;
notify pgrst,'reload schema';
