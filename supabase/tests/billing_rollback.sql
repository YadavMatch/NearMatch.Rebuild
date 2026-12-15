begin;
do $$
declare m uuid; payload jsonb;
begin
 select id into strict m from profiles where deleted_at is null order by id limit 1;
 payload=jsonb_build_object('user_id',m,'provider_event_id','qa-start','event_type','started','operation','grant','started_at',now(),'event_time',now(),'expires_at',now()+interval '7 days','currency','INR','amount_inr',499,'original_amount',499,'store','apple','plan_id','test');
 if apply_billing_event(payload)<>'applied' then raise exception 'grant failed'; end if;
 if apply_billing_event(payload)<>'duplicate' then raise exception 'duplicate'; end if;
 if apply_billing_event(payload||jsonb_build_object('provider_event_id','qa-refund','operation','revoke','event_type','refunded','event_time',now()+interval '1 day'))<>'applied' then raise exception 'refund failed'; end if;
 if apply_billing_event(payload||jsonb_build_object('provider_event_id','qa-old','event_type',null))<>'ledger_only' then raise exception 'replay'; end if;
 if (select tier from entitlements where user_id=m)<>'free' then raise exception 'incorrect tier'; end if;
 if (select sum(case when event_type='refunded' then -amount_inr else amount_inr end) from subscription_events where provider_event_id in ('qa-start','qa-refund'))<>0 then raise exception 'balance'; end if;
end $$;
select 'Billing assertions passed' result;
rollback;
