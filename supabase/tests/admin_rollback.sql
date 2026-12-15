begin;
do $$
declare a uuid; b uuid; ticket uuid; cfg public.app_config; changed public.app_config;
begin
 select id into a from profiles where deleted_at is null order by id limit 1;
 select id into b from profiles where deleted_at is null and id<>a order by id limit 1;
 insert into reports(reporter_id,reported_id,context,reason) values(a,b,'profile','Rollback QA') returning id into ticket;
 perform claim_report(ticket,a);
 if not exists(select 1 from reports where id=ticket and status='reviewing') then raise exception 'claim'; end if;
 perform resolve_report(ticket,'dismissed',a);
 if not exists(select 1 from reports where id=ticket and status='dismissed') or (select count(*) from admin_actions where subject=ticket)<>2 then raise exception 'resolution'; end if;
 select * into cfg from app_config where id=1;
 select * into changed from admin_publish_config(to_jsonb(cfg),'Rollback QA','test',cfg.updated_at);
 if not exists(select 1 from app_config_history where change_summary='Rollback QA') then raise exception 'publish'; end if;
 if cardinality(admin_push_targets('all'))<>cardinality(admin_push_targets('free'))+cardinality(admin_push_targets('premium')) then raise exception 'segments'; end if;
 if cardinality(admin_push_targets('invalid'))<>0 then raise exception 'unknown audience';end if;
 insert into subscription_events(user_id,event_type,plan_id,amount_inr,started_at,store,provider_event_id)
 values(a,'started','qa',999,now(),'apple','qa-test'),(a,'refunded','qa',999,now(),'apple','qa-refund');
 begin
 insert into subscription_events(user_id,event_type,plan_id,amount_inr,started_at,store,provider_event_id) values(a,'started','qa',999,now(),'apple','qa-test');
 raise exception 'duplicate accepted';
 exception when unique_violation then null; end;
end $$;
select 'rollback assertions passed' outcome;
rollback;
