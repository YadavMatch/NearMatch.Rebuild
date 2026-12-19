-- ---------------------------------------------------------------------------
-- 0028_renewal_reminders.sql
--
-- Sends a proactive transactional push notification ~24 hours (12–36h window)
-- before a NearMatch Premium auto-renewal so members always have a clear
-- reminder that their subscription will auto-renew unless cancelled by choice.
--
-- - Excludes deleted accounts and subscriptions whose latest lifecycle event
--   in `public.subscription_events` is 'cancelled', 'expired', or 'refunded'.
-- - Deduplicates strictly per `(user_id, expires_at, channel)` so each billing
--   cycle sends at most one reminder.
-- - Scheduled hourly via `pg_cron` (`nearmatch_renewal_reminders_hourly`).
-- ---------------------------------------------------------------------------

begin;

create table if not exists public.subscription_renewal_reminders (
  user_id    uuid        not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  channel    text        not null default 'push' check (channel in ('push', 'email')),
  sent_at    timestamptz not null default now(),
  primary key (user_id, expires_at, channel)
);

alter table public.subscription_renewal_reminders enable row level security;
revoke all on public.subscription_renewal_reminders from public, anon, authenticated;

create index if not exists idx_entitlements_premium_expiring
  on public.entitlements (expires_at)
  where tier = 'premium' and expires_at is not null;

create or replace function public.dispatch_renewal_reminders()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_rec           record;
  v_tokens        text[];
  v_payload       jsonb;
  v_reminded      int := 0;
  v_tokens_sent   int := 0;
  v_plan_label    text;
begin
  for v_rec in
    with latest_event as (
      select distinct on (se.user_id)
        se.user_id,
        se.event_type,
        se.plan_id,
        se.created_at
      from public.subscription_events se
      where se.event_type in ('started', 'renewed', 'cancelled', 'expired', 'refunded')
      order by se.user_id, se.created_at desc
    )
    select
      e.user_id,
      e.expires_at,
      le.plan_id
    from public.entitlements e
    join public.profiles p on p.id = e.user_id
    left join latest_event le on le.user_id = e.user_id
    where e.tier = 'premium'
      and p.deleted_at is null
      and e.expires_at is not null
      and e.expires_at > now() + interval '12 hours'
      and e.expires_at <= now() + interval '36 hours'
      and not (
        le.event_type in ('cancelled', 'expired', 'refunded')
        and le.created_at >= e.updated_at - interval '1 minute'
      )
      and not exists (
        select 1
        from public.subscription_renewal_reminders r
        where r.user_id = e.user_id
          and r.expires_at = e.expires_at
          and r.channel = 'push'
      )
  loop
    select coalesce(array_agg(distinct t.token), '{}'::text[])
      into v_tokens
      from public.push_tokens t
     where t.user_id = v_rec.user_id
       and (t.token like 'ExponentPushToken[%' or t.token like 'ExpoPushToken[%');

    if coalesce(array_length(v_tokens, 1), 0) = 0 then
      continue;
    end if;

    v_plan_label := case v_rec.plan_id
      when 'nearmatch.premium.weekly'    then '1-Week'
      when 'nearmatch.premium.monthly'   then '1-Month'
      when 'nearmatch.premium.quarterly' then '3-Month'
      else 'Premium'
    end;

    select jsonb_agg(
             jsonb_build_object(
               'to', tok,
               'sound', 'default',
               'title', 'NearMatch Premium renews soon',
               'body', 'Your ' || v_plan_label || ' NearMatch Premium plan will auto-renew in about 24 hours. Manage or cancel anytime in Settings → Subscriptions.',
               'data', jsonb_build_object('type', 'renewal_reminder', 'route', '/(tabs)/premium')
             )
           )
      into v_payload
      from unnest(v_tokens) as tok;

    if v_payload is not null then
      perform net.http_post(
        url     := 'https://exp.host/--/api/v2/push/send',
        body    := v_payload,
        headers := jsonb_build_object(
                     'Content-Type', 'application/json',
                     'Accept', 'application/json'
                   )
      );

      insert into public.subscription_renewal_reminders (user_id, expires_at, channel)
      values (v_rec.user_id, v_rec.expires_at, 'push')
      on conflict do nothing;

      v_reminded := v_reminded + 1;
      v_tokens_sent := v_tokens_sent + array_length(v_tokens, 1);
    end if;
  end loop;

  if v_reminded > 0 then
    insert into public.system_events (severity, source, title, details)
    values (
      'info',
      'mobile',
      'Dispatched ' || v_reminded || ' pre-renewal reminder(s)',
      'Sent ' || v_tokens_sent || ' push notification(s) ahead of upcoming NearMatch Premium auto-renewals.'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'reminded_users', v_reminded,
    'tokens_dispatched', v_tokens_sent
  );
end;
$$;

revoke all on function public.dispatch_renewal_reminders() from public, anon, authenticated;
grant execute on function public.dispatch_renewal_reminders() to service_role;

do $$
declare
  v_existing_jobid bigint;
begin
  select jobid into v_existing_jobid
    from cron.job
   where jobname = 'nearmatch_renewal_reminders_hourly'
   limit 1;

  if v_existing_jobid is not null then
    perform cron.unschedule(v_existing_jobid);
  end if;

  perform cron.schedule(
    'nearmatch_renewal_reminders_hourly',
    '15 * * * *',
    'select public.dispatch_renewal_reminders();'
  );
end $$;

commit;
