begin;
create table if not exists public.admin_sales_days(
 day date primary key, first_units int not null, repeat_units int not null, countries jsonb not null,
 synced_at timestamptz default now() not null
);
create table if not exists public.admin_actions(
 id uuid primary key default gen_random_uuid(), action text not null, subject uuid not null,
 actor text not null, reason text not null, created_at timestamptz not null default now()
);
alter table public.admin_sales_days enable row level security;
alter table public.admin_actions enable row level security;
revoke all on public.admin_actions,public.admin_sales_days from public,anon,authenticated;
grant select,insert on public.admin_actions to service_role;
grant select,insert,update on public.admin_sales_days to service_role;
-- Keep anonymous aggregate INR totals when a member exercises account deletion.
create table if not exists public.archived_sales(day date primary key,net_inr numeric not null);
alter table public.archived_sales enable row level security;
revoke all on public.archived_sales from public,anon,authenticated;
grant select on public.archived_sales to service_role;
create or replace function public.archive_deleted_sales() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.archived_sales(day,net_inr)
 select (created_at at time zone 'Asia/Kolkata')::date,
 sum(case when event_type='refunded' then -amount_inr when event_type in ('started','renewed') then amount_inr else 0 end)
 from public.subscription_events where user_id=old.id and environment is distinct from 'SANDBOX' group by 1
 on conflict(day) do update set net_inr=public.archived_sales.net_inr+excluded.net_inr;
 return old;
end $$;
revoke all on function public.archive_deleted_sales() from public,anon,authenticated;
drop trigger if exists archive_member_sales on public.profiles;
create trigger archive_member_sales before delete on public.profiles for each row execute function public.archive_deleted_sales();
create or replace function public.log_report_action() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status is distinct from old.status then
 insert into public.admin_actions(action,subject,actor,reason) values ('Complaint '||new.status::text,new.id,coalesce(new.reviewed_by::text,'system'),old.status::text||' → '||new.status::text);
 end if;
 return new;
end $$;
revoke all on function public.log_report_action() from public,anon,authenticated;
drop trigger if exists log_report_action on public.reports;
create trigger log_report_action after update of status on public.reports for each row execute function public.log_report_action();
-- Alert only once per unresolved incident. Only auto-resolve these generated checks.
create or replace function public.monitor_admin_health() returns void language plpgsql security definer set search_path='' as $$
declare item record;
begin
 for item in select * from (values
 ('Configuration unavailable',not exists(select 1 from public.app_config where id=1)),
 ('Push scheduler inactive',not exists(select 1 from cron.job where jobname='nearmatch_push_4x_daily_ist' and active)),
 ('Scheduled push execution failed',coalesce((select status='failed' from cron.job_run_details j join cron.job c using(jobid) where c.jobname='nearmatch_push_4x_daily_ist' order by start_time desc limit 1),false)),
 ('Security scan overdue',not exists(select 1 from public.security_audits where created_at>now()-interval '48 hours')),
 ('Missing dashboard table access',exists(select 1 from unnest(array['profiles','messages','matches','app_config','entitlements','security_audits','subscription_events','push_templates','push_campaigns']) n where not has_table_privilege('service_role','public.'||n,'SELECT')))
 ) as checks(label,bad) loop
 if item.bad then
 insert into public.system_events(severity,source,title,details)
 select 'warning','admin',item.label,'Automated database check' where not exists(select 1 from public.system_events where title=item.label and details='Automated database check' and not resolved);
 else
 update public.system_events set resolved=true,resolved_at=now(),resolved_by='monitor' where title=item.label and details='Automated database check' and not resolved;
 end if;
 end loop;
end $$;
revoke all on function public.monitor_admin_health() from public,anon,authenticated;
select cron.schedule('nearmatch_admin_monitor','*/15 * * * *','select public.monitor_admin_health();');
notify pgrst,'reload schema';
commit;
