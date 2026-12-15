begin;
alter table public.reports alter column reporter_id drop not null;
do $$
begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='app_config') then
 alter publication supabase_realtime add table public.app_config (id,welcome_headline,welcome_tagline,announcement_active,announcement_banner,daily_like_cap,maintenance_mode,maintenance_message,min_supported_version,updated_at);
 end if;
end $$;
commit;
