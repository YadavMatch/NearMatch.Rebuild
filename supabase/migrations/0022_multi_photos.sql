-- ---------------------------------------------------------------------------
-- 0022_multi_photos.sql
--
-- Enables up to 6 private profile photos per member (`profiles.photo_paths`)
-- while keeping `profiles.photo_path` synced as the primary cover photo so
-- v1.0 / v1.1 clients remain 100% backward compatible.
-- ---------------------------------------------------------------------------

begin;

alter table public.profiles
  add column if not exists photo_paths text[] not null default '{}';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_photo_paths_max_six'
  ) then
    alter table public.profiles
      add constraint profiles_photo_paths_max_six
      check (cardinality(photo_paths) <= 6);
  end if;
end $$;

-- Backfill existing single cover photos into photo_paths cleanly.
update public.profiles
   set photo_paths = array[photo_path]
 where photo_path is not null
   and cardinality(photo_paths) = 0;

-- 0001 grants UPDATE on profiles column-by-column; explicitly grant photo_paths.
grant update (photo_paths) on public.profiles to authenticated;

commit;
