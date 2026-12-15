begin;
create table if not exists public.admin_push_batches(
 request_id bigint primary key, delivery uuid not null references public.push_deliveries(id) on delete cascade,
 size integer not null,created_at timestamptz not null default now()
);
alter table public.admin_push_batches enable row level security;
revoke all on public.admin_push_batches from public,anon,authenticated;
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
  delivery_id uuid;
  ticket_request bigint;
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

  insert into public.push_deliveries (
    campaign_id, template_id, title, body,
    recipients_count, delivered_count, failed_count
  )
  values (
    v_campaign.id, v_template.id, v_template.title, v_template.body,
    v_total_tokens, 0, 0
  ) returning id into delivery_id;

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
      ticket_request := net.http_post(
        url     := 'https://exp.host/--/api/v2/push/send',
        body    := v_payload,
        headers := jsonb_build_object(
                     'Content-Type', 'application/json',
                     'Accept', 'application/json'
                   )
      );
      insert into public.admin_push_batches(request_id,delivery,size)
        values(ticket_request,delivery_id,cardinality(v_chunk));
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

  return jsonb_build_object(
    'ok', true,
    'vibe', v_vibe,
    'title', v_template.title,
    'recipients', v_total_tokens
  );
end;
$$;

create or replace function public.reconcile_push_tickets() returns void
language plpgsql security definer set search_path='' as $$
declare rec record; accepted int; rejected int;
begin
 for rec in
 select b.*,r.status_code,r.content from public.admin_push_batches b
 left join net._http_response r on r.id=b.request_id
 where r.id is not null or b.created_at<now()-interval '20 minutes'
 for update of b skip locked
 loop
 accepted:=0;
 if rec.status_code=200 then
 begin
 select count(*) into accepted from jsonb_array_elements(rec.content::jsonb->'data') t where t->>'status'='ok';
 exception when others then accepted:=0;
 end;
 end if;
 accepted:=least(accepted,rec.size);
 rejected:=rec.size-accepted;
 update public.push_deliveries set delivered_count=delivered_count+accepted,failed_count=failed_count+rejected,
 error_summary=case when rejected>0 then 'Missing or rejected Expo tickets' else error_summary end where id=rec.delivery;
 if rejected>0 then
 insert into public.system_events(severity,source,title,details) values ('warning','mobile','Push tickets missing or rejected',rejected||' of '||rec.size||' in batch '||rec.request_id);
 end if;
 delete from public.admin_push_batches where request_id=rec.request_id;
 end loop;
end $$;
revoke all on function public.reconcile_push_tickets() from public,anon,authenticated;
select cron.schedule('nearmatch_push_tickets','*/5 * * * *','select public.reconcile_push_tickets();');
commit;
