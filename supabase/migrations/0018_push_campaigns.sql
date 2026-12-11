-- NearMatch — Zomato-Style Automated Push Campaigns & Rotating Witty Templates (0018)
-- Idempotent: safe to run multiple times in Supabase SQL Editor.

begin;

-- 1. Marketing / fun nudges opt-out flag on profiles_private (Apple Guideline 4.5.4)
alter table public.profiles_private
  add column if not exists push_marketing_opt_in boolean not null default true;

-- 2. Push campaigns schedule table (service_role only)
create table if not exists public.push_campaigns (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null unique,
  cadence            text not null check (cadence in ('4x_daily', '3x_daily', '2x_daily', '1x_daily', '3x_weekly', 'one_time')),
  schedule_slots_ist text[] not null default array['09:30', '13:30', '18:30', '21:30'],
  audience           text not null default 'all' check (audience in ('all', 'free', 'premium', 'inactive_3d')),
  active             boolean not null default true,
  rotate_index       int not null default 0,
  scheduled_for      timestamptz,
  last_sent_at       timestamptz,
  total_sent         int not null default 0,
  created_at         timestamptz not null default now()
);

alter table public.push_campaigns enable row level security;

-- 3. Rotating witty/jokey template bank (service_role only)
create table if not exists public.push_templates (
  id          uuid primary key default gen_random_uuid(),
  slot_vibe   text not null default 'any' check (slot_vibe in ('morning', 'afternoon', 'evening', 'night', 'weekend', 'any')),
  title       text not null unique,
  body        text not null,
  active      boolean not null default true,
  times_sent  int not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.push_templates enable row level security;

-- 4. Delivery audit log (service_role only)
create table if not exists public.push_deliveries (
  id               uuid primary key default gen_random_uuid(),
  campaign_id      uuid references public.push_campaigns(id) on delete set null,
  template_id      uuid references public.push_templates(id) on delete set null,
  title            text not null,
  body             text not null,
  recipients_count int not null default 0,
  delivered_count  int not null default 0,
  failed_count     int not null default 0,
  error_summary    text,
  dispatched_at    timestamptz not null default now()
);

create index if not exists push_deliveries_dispatched_idx
  on public.push_deliveries (dispatched_at desc);

alter table public.push_deliveries enable row level security;

-- 5. Default 4x/day Automated Witty Campaign (09:30, 13:30, 18:30, 21:30 IST)
insert into public.push_campaigns (name, cadence, schedule_slots_ist, audience, active)
values (
  'Daily Witty Nudges (4× IST)',
  '4x_daily',
  array['09:30', '13:30', '18:30', '21:30'],
  'all',
  true
)
on conflict (name) do nothing;

-- 6. Seed 24 warm, jokey, Zomato-style NearMatch dating notifications
insert into public.push_templates (slot_vibe, title, body) values
  ('morning',   'Good morning! Chai ya match? ☕💛', 'Your 6 daily likes just refreshed. Start the day with someone better than your alarm clock.'),
  ('morning',   'Uth gaye ya snooze chal raha hai? ⏰😄', 'Someone nearby is already awake and looking for a coffee date. Check Discover!'),
  ('morning',   'Breaking news: You look great today ✨', 'Scientifically unproven, emotionally 100% true. Go use your daily likes on NearMatch!'),
  ('morning',   'Morning commute boring lag raha hai? 🚇👀', 'Swipe through real people nearby — way better than staring at traffic.'),
  ('afternoon', 'Lunch break pe akela? 🍛😉', 'Someone 2 km away is also pretending to check emails right now. Say hi on NearMatch!'),
  ('afternoon', 'Meeting could have been an email? 💻😂', 'Reward yourself with a 2-minute break — fresh profiles just landed in your Discover feed.'),
  ('afternoon', 'Chai + samosa > overthinking ☕🥟', 'Only thing better? Someone nearby who agrees. Open NearMatch and find your vibe.'),
  ('afternoon', 'Salary aayi ya sirf bills? 😂💸', 'Either way, sparking a genuine conversation on NearMatch is 100% free today 💛'),
  ('afternoon', '3 PM slump hitting hard? 😴⚡', 'A new match wakes you up faster than iced coffee. See who is active nearby!'),
  ('evening',   'Office khatam, ab kya plan hai? 🌆✨', 'Before you scroll Reels for 2 hours, check out real people nearby on NearMatch.'),
  ('evening',   'Traffic mein phanse ho? 🚗😅', 'At least your dating life doesn''t have to stay stuck. Fresh profiles are waiting!'),
  ('evening',   'Chai date > texting for 3 weeks ☕💬', 'Real people, real intentions, right around your neighbourhood. Tap in now!'),
  ('evening',   'Sunset check + vibe check 🌅💛', 'Evening hours are peak time on NearMatch — jump in while people nearby are online.'),
  ('evening',   'Dinner plan abhi tak blank hai? 🍝👀', 'Maybe your favourite plus-one is just a couple of kilometres away. Open Discover!'),
  ('night',     'Overthinking at 9 PM again? 🌙😅', 'Close the 14 open tabs in your head and see who''s saying hi on NearMatch.'),
  ('night',     'Netflix: "Are you still watching?" 📺😂', 'NearMatch: "Are you still single?" Come say hello to someone real tonight ✨'),
  ('night',     'Before your daily likes expire... ⏳💛', 'You still have likes waiting in your pocket. One tap could make tomorrow interesting!'),
  ('night',     'Plot twist before bedtime 🎬✨', 'A genuinely nice conversation beats doomscrolling every single night. Open NearMatch!'),
  ('weekend',   'Friday night & still scrolling? 👀🔥', 'Someone nearby actually wants to grab coffee or dinner this weekend. Go find them!'),
  ('weekend',   'Weekend mood: ON 🎉💛', 'Fresh profiles just popped up in your radius. Don''t let a great match slip past!'),
  ('weekend',   'Sunday brunch partner still pending? 🥞😄', 'NearMatch has real people nearby with real intentions. Check your Discover deck!'),
  ('any',       'Your phone buzzed for a good reason 💌✨', 'Not a spam loan call — just a friendly nudge that new people joined NearMatch nearby!'),
  ('any',       'Algorithm says: aaj luck achha hai 🍀😉', 'Okay, we made that up — but your next favourite conversation might actually be 1 swipe away.'),
  ('any',       'Friendly reminder from NearMatch 💛', 'Real connections start with one brave like. Open Discover and see who''s around!')
on conflict (title) do nothing;

commit;
