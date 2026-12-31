-- ---------------------------------------------------------------------------
-- 0030_v13_core_fixes.sql
--
-- 1. Server-backed Rewind (`public.rewind_swipe(uuid)`): lets a signed-in
--    member undo a `pass` anytime (before matching) or undo their most recent
--    unmatched `like`/`superlike` (within 5 minutes for free tier, anytime
--    unmatched for Premium) without opening a daily-like-cap bypass.
-- 2. Background "It's a Match!" push notifications (`public.notify_on_match()`
--    trigger on `public.matches`): notifies the waiting member via `pg_net`
--    when a reciprocal like creates a match, routing to `/chat/<match_id>`.
-- 3. Read Receipts (`messages.read_at` column-level UPDATE grant + RLS policy
--    `messages_mark_read`): lets a match participant mark only incoming unread
--    messages as read while keeping `body`, `sender_id`, and `match_id`
--    immutable.
-- 4. Unmatch (`matches_unmatch` RLS DELETE policy): lets either participant
--    end a match (cascading its messages) without having to block the person.
-- 5. Hides the 6 `demo.*` App Review seed profiles from public discovery while
--    no Apple Review submission is in flight.
--
-- 100% backward compatible with live v1.2.0 App Store clients.
-- ---------------------------------------------------------------------------

begin;

-- --------------------------------------------------- 1. Server-backed Rewind

create or replace function public.rewind_swipe(p_target uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_me          uuid := auth.uid();
  v_swipe_id    uuid;
  v_decision    public.swipe_decision;
  v_created_at  timestamptz;
  v_latest_id   uuid;
  v_has_premium boolean;
begin
  if v_me is null or p_target is null then
    return false;
  end if;

  -- Never rewind once a mutual match exists; ending a match is Unmatch/Block.
  if exists (
    select 1
    from public.matches m
    where m.user_a = least(v_me, p_target)
      and m.user_b = greatest(v_me, p_target)
  ) then
    return false;
  end if;

  select s.id, s.decision, s.created_at
    into v_swipe_id, v_decision, v_created_at
    from public.swipes s
   where s.actor_id = v_me
     and s.target_id = p_target;

  if v_swipe_id is null then
    return false;
  end if;

  if v_decision <> 'pass' then
    select exists (
      select 1
      from public.entitlements e
      where e.user_id = v_me
        and e.tier = 'premium'
        and (e.expires_at is null or e.expires_at > now())
    ) into v_has_premium;

    if not v_has_premium then
      -- Free tier may only rewind their single latest swipe within 5 minutes,
      -- preventing bulk deletion of older non-matching likes to bypass the cap.
      select s2.id
        into v_latest_id
        from public.swipes s2
       where s2.actor_id = v_me
       order by s2.created_at desc
       limit 1;

      if v_latest_id is distinct from v_swipe_id
         or v_created_at < (now() - interval '5 minutes') then
        return false;
      end if;
    end if;
  end if;

  delete from public.swipes
   where id = v_swipe_id
     and actor_id = v_me;

  return found;
end;
$$;

revoke all on function public.rewind_swipe(uuid) from public, anon;
grant execute on function public.rewind_swipe(uuid) to authenticated;

-- ------------------------------------ 2. "It's a Match!" Push Notifications

create or replace function public.notify_on_match()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_actor      uuid := auth.uid();
  v_recipient  uuid;
  v_other      uuid;
  v_other_name text;
  v_payload    jsonb;
begin
  -- Notify the member who liked earlier and is not the active foreground swiper.
  -- If created outside a user session (`auth.uid()` is null), notify both sides.
  for v_recipient, v_other in
    select u.recipient_id, u.other_id
    from (
      values
        (new.user_a, new.user_b),
        (new.user_b, new.user_a)
    ) as u(recipient_id, other_id)
    where v_actor is null or u.recipient_id <> v_actor
  loop
    if not public.is_blocked(v_recipient, v_other) then
      select p.name into v_other_name
      from public.profiles p
      where p.id = v_other;

      select jsonb_agg(
               jsonb_build_object(
                 'to', t.token,
                 'title', 'It’s a Match! 💛',
                 'body', coalesce(v_other_name, 'Someone nearby') || ' liked you back. Say hello!',
                 'sound', 'default',
                 'data', jsonb_build_object('url', '/chat/' || new.id)
               )
             )
        into v_payload
        from public.push_tokens t
       where t.user_id = v_recipient;

      if v_payload is not null then
        perform net.http_post(
          url     := 'https://exp.host/--/api/v2/push/send',
          body    := v_payload,
          headers := jsonb_build_object(
                       'Content-Type', 'application/json',
                       'Accept', 'application/json'
                     )
        );
      end if;
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.notify_on_match() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_trigger where tgname = 'matches_notify'
  ) then
    create trigger matches_notify
      after insert on public.matches
      for each row execute function public.notify_on_match();
  end if;
end $$;

-- --------------------------------- 3. Read Receipts (Immutable message body)

revoke update on public.messages from authenticated;
grant update (read_at) on public.messages to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'messages'
      and policyname = 'messages_mark_read'
  ) then
    create policy messages_mark_read on public.messages
      for update to authenticated
      using (
        sender_id <> (select auth.uid())
        and read_at is null
        and exists (
          select 1
          from public.matches m
          where m.id = messages.match_id
            and (m.user_a = (select auth.uid()) or m.user_b = (select auth.uid()))
            and not public.is_blocked(m.user_a, m.user_b)
        )
      )
      with check (
        sender_id <> (select auth.uid())
        and read_at is not null
      );
  end if;
end $$;

-- ---------------------------------------------------------- 4. Unmatch Policy

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'matches'
      and policyname = 'matches_unmatch'
  ) then
    create policy matches_unmatch on public.matches
      for delete to authenticated
      using (
        user_a = (select auth.uid())
        or user_b = (select auth.uid())
      );
  end if;
end $$;

-- --------------------- 5. Hide App Review Demo Seed Profiles Post-Approval

update public.profiles
   set is_discoverable = false
 where id in (
   select u.id
   from auth.users u
   where u.email like 'demo.%@gmail.com'
 );

commit;
