-- ---------------------------------------------------------------------------
-- 0029_multi_photo_storage_policy.sql
--
-- 1. Updates `profile_photos_read` on `storage.objects` (from 0012) so signed
--    URLs also work for secondary gallery photos (`objects.name = any(p.photo_paths)`,
--    added in 0022) across discoverable and matched non-blocked profiles, while
--    keeping unreferenced, hidden, deleted, or blocked objects unreadable.
-- 2. Adds missing covering index on `public.admin_push_batches(delivery)`
--    flagged by Supabase Performance Advisors (`unindexed_foreign_keys`).
-- ---------------------------------------------------------------------------

begin;

alter policy profile_photos_read on storage.objects
  using (
    bucket_id = 'profile-photos'
    and (
      -- 1. Your own folder.
      (storage.foldername(name))[1] = (select auth.uid())::text

      -- 2. A discoverable, non-deleted, non-blocked profile pointing at this photo.
      or exists (
        select 1
        from public.profiles p
        where p.id::text = (storage.foldername(objects.name))[1]
          and (p.photo_path = objects.name or objects.name = any(p.photo_paths))
          and p.deleted_at is null
          and p.is_discoverable
          and not public.is_blocked((select auth.uid()), p.id)
      )

      -- 3. Someone you matched with (not deleted and not blocked).
      or exists (
        select 1
        from public.profiles p
        join public.matches m
          on (m.user_a = p.id and m.user_b = (select auth.uid()))
          or (m.user_b = p.id and m.user_a = (select auth.uid()))
        where p.id::text = (storage.foldername(objects.name))[1]
          and (p.photo_path = objects.name or objects.name = any(p.photo_paths))
          and p.deleted_at is null
          and not public.is_blocked((select auth.uid()), p.id)
      )
    )
  );

create index if not exists admin_push_batches_delivery_idx
  on public.admin_push_batches (delivery);

commit;
