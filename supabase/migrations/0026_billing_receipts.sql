begin;
create table if not exists public.billing_receipts(
 provider_id text primary key,
 member uuid not null references public.profiles(id) on delete cascade,
 event_time timestamptz not null, environment text not null, applied boolean not null default false
);
create index if not exists member_receipts on public.billing_receipts(member,event_time desc);
alter table public.billing_receipts enable row level security;
revoke all on public.billing_receipts from public,anon,authenticated;
create or replace function public.apply_billing_event(payload jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
 member_id uuid:=(payload->>'user_id')::uuid;
 event_id text:=payload->>'provider_event_id';
 kind text:=payload->>'event_type';
 scope text:=upper(coalesce(payload->>'environment','PRODUCTION'));
 event_at timestamptz:=coalesce((payload->>'event_time')::timestamptz,now());
 expiry timestamptz:=(payload->>'expires_at')::timestamptz;
begin
 if nullif(event_id,'') is null then raise exception 'Missing event id'; end if;
 perform 1 from public.profiles where id=member_id and deleted_at is null for update;
 if not found then return 'missing_profile'; end if;
 insert into public.billing_receipts(provider_id,member,event_time,environment)
 values(event_id,member_id,event_at,scope) on conflict do nothing;
 if not found then return 'duplicate'; end if;
 if kind is not null then
 insert into public.subscription_events(user_id,event_type,plan_id,amount_inr,started_at,expires_at,store,transaction_id,provider_event_id,environment,currency,original_amount,created_at)
 values(member_id,kind,payload->>'plan_id',(payload->>'amount_inr')::numeric,(payload->>'started_at')::timestamptz,expiry,payload->>'store',payload->>'transaction_id',event_id,scope,payload->>'currency',(payload->>'original_amount')::numeric,event_at)
 on conflict(provider_event_id) do nothing;
 if not found then return 'duplicate'; end if;
 end if;
 if exists(select 1 from public.billing_receipts where member=member_id and applied and
 ((environment=scope and event_time>event_at) or (scope='SANDBOX' and environment='PRODUCTION'))) then
 return 'ledger_only';
 end if;
 if payload->>'operation'='grant' then
 perform public.grant_premium(member_id,expiry,payload->>'store',payload->>'transaction_id');
 elsif payload->>'operation'='revoke' then
 perform public.revoke_premium(member_id);
 else return 'logged';
 end if;
 update public.billing_receipts set applied=true where provider_id=event_id;
 return 'applied';
end $$;
revoke all on function public.apply_billing_event(jsonb) from public,anon,authenticated;
grant execute on function public.apply_billing_event(jsonb) to service_role;
notify pgrst,'reload schema';
commit;
