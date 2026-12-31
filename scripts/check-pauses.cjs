const { PGlite } = require('@electric-sql/pglite'),
  fs = require('fs'),
  assert = require('node:assert/strict');
(async () => {
  const db = new PGlite();
  const exec = (q) => db.exec(q);
  await exec(`create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create type billing_tier as enum('premium','free');
create table profiles(id uuid primary key,deleted_at timestamptz);
insert into profiles values(auth.uid(),null);
create table subscription_events(user_id uuid,expires_at timestamptz,event_type text,started_at timestamptz,created_at timestamptz);create table entitlements(user_id uuid primary key,tier billing_tier,expires_at timestamptz);
insert into entitlements values(auth.uid(),'premium',now()+interval '5 days');`);
  await exec(
    fs
      .readFileSync('supabase/migrations/0031_member_pauses.sql', 'utf8')
      .split('-- Keep the current')[0],
  );
  const action = async (a) =>
    (await db.query('select my_membership($1) as result', [a])).rows[0].result;
  assert((await action('hide')).active);
  const first = await action('pause');
  assert(first.hidden && !first.active && first.saved > 431995);
  assert.equal((await action('pause')).saved, first.saved);
  assert(!(await action('show')).hidden);
  await exec(
    "update entitlements set expires_at=expires_at+interval '7 days';update entitlements set expires_at=expires_at",
  );
  assert.equal(
    Math.round((await action('status')).saved * 1e6),
    Math.round(first.saved * 1e6) + 604800000000,
  );
  await exec(
    "update entitlements set expires_at=now()-interval '1 day';update entitlements set tier='free',expires_at=null",
  );
  const resume = await action('resume');
  assert(resume.active && !resume.paused);
  assert.equal((await action('resume')).until, resume.until);
  assert((await action('pause')).saved > 1036790);
  console.log(
    'PASS independent discovery, freeze, repeat actions, renewal, duplicate, expiry, resume and re-pause',
  );
  await db.close();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
