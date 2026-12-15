begin;
grant select on public.profiles,public.messages,public.matches,public.entitlements,public.reports to service_role;
grant select,insert,update on public.app_config,public.system_events,public.push_templates to service_role;
grant select,update on public.push_campaigns to service_role;
grant select,insert on public.app_config_history,public.subscription_events,public.security_audits,public.push_deliveries to service_role;
grant select(welcome_headline,welcome_tagline,announcement_banner,announcement_active,daily_like_cap,maintenance_mode,maintenance_message,min_supported_version,updated_at,id) on public.app_config to anon,authenticated;
alter table public.subscription_events add column if not exists provider_event_id text unique, add column if not exists environment text, add column if not exists currency text, add column if not exists original_amount numeric;
create or replace function public.admin_push_targets(segment text)
returns text[] language sql stable security definer set search_path = '' as $$
 select coalesce(array_agg(distinct t.token), '{}'::text[])
 from public.push_tokens t join public.profiles p on p.id=t.user_id
 join public.profiles_private pr on pr.id=p.id
 left join public.entitlements e on e.user_id=p.id
 where p.deleted_at is null and pr.push_marketing_opt_in is true
 and (t.token like 'ExponentPushToken[%' or t.token like 'ExpoPushToken[%')
 and case segment
 when 'all' then true
 when 'premium' then e.tier='premium' and (e.expires_at is null or e.expires_at>now())
 when 'free' then not coalesce(e.tier='premium' and (e.expires_at is null or e.expires_at>now()),false)
 when 'inactive_3d' then coalesce(p.last_active_at,p.created_at)<=now()-interval '3 days'
 else false end
$$;
revoke all on function public.admin_push_targets(text) from public,anon,authenticated;
grant execute on function public.admin_push_targets(text) to service_role;

create or replace function public.admin_publish_config(payload jsonb, summary text, actor text, expected timestamptz)
returns public.app_config language plpgsql set search_path='' as $$
declare prev public.app_config; updated public.app_config;
begin
 select * into strict prev from public.app_config where id=1 for update;
 if prev.updated_at is distinct from expected then raise exception 'Config has changed. Refresh first.'; end if;
 update public.app_config set welcome_headline=payload->>'welcome_headline', welcome_tagline=payload->>'welcome_tagline',
 announcement_banner=payload->>'announcement_banner',announcement_active=(payload->>'announcement_active')::boolean,
 daily_like_cap=(payload->>'daily_like_cap')::int, maintenance_mode=(payload->>'maintenance_mode')::boolean,
 maintenance_message=payload->>'maintenance_message',min_supported_version=payload->>'min_supported_version',
 updated_by=actor,updated_at=now() where id=1 returning * into updated;
 insert into public.app_config_history(change_summary,previous_config,next_config,published_by)
 values(summary,to_jsonb(prev),to_jsonb(updated),actor);
 return updated;
end $$;
revoke all on function public.admin_publish_config(jsonb,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.admin_publish_config(jsonb,text,text,timestamptz) to service_role;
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
  select id, rotate_index, total_sent, cadence, audience, schedule_slots_ist, last_sent_at
    into v_campaign
    from public.push_campaigns
   where active = true
   order by created_at asc
   limit 1 for update skip locked;

  if not found then
    return jsonb_build_object('skipped', true, 'reason', 'no_active_campaigns');
  end if;

  if v_campaign.cadence = 'one_time'
     or not (to_char(v_ist_now,'HH24:MI') = any(v_campaign.schedule_slots_ist))
     or (v_campaign.cadence='3x_weekly' and v_ist_dow not in (0,2,4))
     or v_campaign.last_sent_at >= date_trunc('minute',now()) then
    return jsonb_build_object('skipped',true,'reason','outside_schedule');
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

  v_tokens := public.admin_push_targets(v_campaign.audience);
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
    v_total_tokens, 0, 0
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
    '0,30 4-16 * * *',
    'select public.dispatch_scheduled_push_campaign();'
  );
end $$;

commit;
