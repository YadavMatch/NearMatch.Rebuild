-- ---------------------------------------------------------------------------
-- 0020_push_cron_schedule.sql
--
-- Automates NearMatch's Zomato-style 4x/day witty push campaigns (09:30,
-- 13:30, 18:30, 21:30 IST = 04:00, 08:00, 13:00, 16:00 UTC) directly inside
-- Postgres via `pg_cron` + `pg_net` — zero external secrets required.
--
-- Honors IST quiet hours (22:30–09:00 IST), excludes deleted profiles and
-- members who toggled off `push_marketing_opt_in` (Apple Guideline 4.5.4),
-- rotates through the 24 witty templates by IST time-of-day vibe, batches to
-- Expo Push API in chunks of 100, and logs every run in `push_deliveries`.
-- ---------------------------------------------------------------------------

begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net  with schema extensions;

create or replace function public.dispatch_scheduled_push_campaign()
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_ist_now       timestamp := (now() at time zone 'Asia/Kolkata');
  v_ist_hour      int       := extract(hour from v_ist_now)::int;
  v_ist_min       int       := extract(minute from v_ist_now)::int;
  v_ist_dow       int       := extract(dow from v_ist_now)::int;
  v_mins          int       := v_ist_hour * 60 + v_ist_min;
  v_vibe          text;
  v_campaign      record;
  v_template      record;
  v_tokens        text[];
  v_total_tokens  int       := 0;
  v_offset        int       := 1;
  v_chunk         text[];
  v_payload       jsonb;
begin
  -- Honor IST quiet hours (22:30 to 09:00 IST).
  if v_mins < 540 or v_mins >= 1350 then
    return jsonb_build_object('skipped', true, 'reason', 'quiet_hours_ist');
  end if;

  -- Pick the primary active campaign.
  select id, rotate_index, total_sent
    into v_campaign
    from public.push_campaigns
   where active = true
   order by created_at asc
   limit 1;

  if not found then
    return jsonb_build_object('skipped', true, 'reason', 'no_active_campaigns');
  end if;

  -- Match IST time-of-day vibe.
  if v_ist_dow in (0, 6) then
    v_vibe := 'weekend';
  elsif v_ist_hour < 12 then
    v_vibe := 'morning';
  elsif v_ist_hour < 17 then
    v_vibe := 'afternoon';
  elsif v_ist_hour < 20 then
    v_vibe := 'evening';
  else
    v_vibe := 'night';
  end if;

  -- Rotate cleanly across matching active templates (falling back to any active template).
  with matching as (
    select id, title, body, times_sent,
           row_number() over (order by created_at asc) - 1 as rn,
           count(*) over () as cnt
      from public.push_templates
     where active = true
       and slot_vibe in (v_vibe, 'any')
  )
  select id, title, body, times_sent
    into v_template
    from matching
   where rn = (coalesce(v_campaign.rotate_index, 0) % greatest(cnt, 1))
   limit 1;

  if not found then
    with fallback as (
      select id, title, body, times_sent,
             row_number() over (order by created_at asc) - 1 as rn,
             count(*) over () as cnt
        from public.push_templates
       where active = true
    )
    select id, title, body, times_sent
      into v_template
      from fallback
     where rn = (coalesce(v_campaign.rotate_index, 0) % greatest(cnt, 1))
     limit 1;
  end if;

  if not found then
    return jsonb_build_object('skipped', true, 'reason', 'no_active_templates');
  end if;

  -- Collect distinct Expo push tokens for active, opted-in members only.
  select coalesce(array_agg(distinct t.token), '{}'::text[])
    into v_tokens
    from public.push_tokens t
    join public.profiles p on p.id = t.user_id
    left join public.profiles_private pr on pr.id = t.user_id
   where p.deleted_at is null
     and coalesce(pr.push_marketing_opt_in, true) = true
     and (t.token like 'ExponentPushToken[%' or t.token like 'ExpoPushToken[%');

  v_total_tokens := coalesce(array_length(v_tokens, 1), 0);

  -- Dispatch in Expo-recommended batches of 100 via pg_net.
  while v_offset <= v_total_tokens loop
    v_chunk := v_tokens[v_offset : least(v_offset + 99, v_total_tokens)];
    select jsonb_agg(
             jsonb_build_object(
               'to', tok,
               'sound', 'default',
               'title', v_template.title,
               'body', v_template.body,
               'data', jsonb_build_object('type', 'campaign', 'route', '/(tabs)')
             )
           )
      into v_payload
      from unnest(v_chunk) as tok;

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

    v_offset := v_offset + 100;
  end loop;

  update public.push_campaigns
     set rotate_index = coalesce(rotate_index, 0) + 1,
         last_sent_at = now(),
         total_sent   = coalesce(total_sent, 0) + v_total_tokens
   where id = v_campaign.id;

  update public.push_templates
     set times_sent = coalesce(times_sent, 0) + 1
   where id = v_template.id;

  insert into public.push_deliveries (
    campaign_id, template_id, title, body,
    recipients_count, delivered_count, failed_count
  )
  values (
    v_campaign.id, v_template.id, v_template.title, v_template.body,
    v_total_tokens, v_total_tokens, 0
  );

  return jsonb_build_object(
    'ok', true,
    'vibe', v_vibe,
    'title', v_template.title,
    'recipients', v_total_tokens
  );
end;
$$;

revoke execute on function public.dispatch_scheduled_push_campaign() from public, anon, authenticated;
grant  execute on function public.dispatch_scheduled_push_campaign() to service_role;

-- Idempotently schedule 4x daily IST: 09:30, 13:30, 18:30, 21:30 IST
-- (= 04:00, 08:00, 13:00, 16:00 UTC).
do $$
declare
  v_existing_jobid bigint;
begin
  select jobid into v_existing_jobid
    from cron.job
   where jobname = 'nearmatch_push_4x_daily_ist'
   limit 1;

  if v_existing_jobid is not null then
    perform cron.unschedule(v_existing_jobid);
  end if;

  perform cron.schedule(
    'nearmatch_push_4x_daily_ist',
    '0 4,8,13,16 * * *',
    'select public.dispatch_scheduled_push_campaign();'
  );
end $$;

commit;
