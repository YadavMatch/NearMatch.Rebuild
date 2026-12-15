begin;
do $$
declare batch uuid;
begin
 insert into push_deliveries(title,body,recipients_count,delivered_count,failed_count) values('Rollback test','Test',2,0,0) returning id into batch;
 insert into admin_push_batches(request_id,delivery,size,created_at)values(-1,batch,2,now()-interval '23 minutes');
 perform reconcile_push_tickets();
 if not exists(select 1 from push_deliveries where id=batch and failed_count=2 and delivered_count=0) then raise exception 'missing tickets'; end if;
 if not exists(select 1 from system_events where title='Push tickets missing or rejected') then raise exception 'no alert'; end if;
end $$;
select 'Push reconciliation passed' result;
rollback;
