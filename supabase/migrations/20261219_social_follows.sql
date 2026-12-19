-- ระบบกดติดตามในโซเชียล (ไม่มีแชทส่วนตัว)
-- id ของผู้ติดตาม/ผู้ถูกติดตาม = social_profiles.poster (แฮชไม่ระบุตัวตนแบบเดียวกับทุกตาราง social)
-- poster เป็นแฮชของ "ห้อง|เลขนักเรียน" จึงไม่ซ้ำกันอยู่แล้ว ใส่ unique ไว้เพื่อให้ FK อ้างได้
create unique index if not exists social_profiles_poster_uq on public.social_profiles (poster);

create table public.social_follows (
  follower_id  text not null references public.social_profiles (poster) on delete cascade,
  following_id text not null references public.social_profiles (poster) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (follower_id, following_id),
  constraint social_follows_not_self check (follower_id <> following_id)
);
-- นับผู้ติดตาม + รายชื่อผู้ติดตามเรียงล่าสุด (ฝั่ง "กำลังติดตาม" ใช้ primary key)
create index social_follows_following_idx on public.social_follows (following_id, created_at desc);

-- เข้าได้ผ่าน edge function (service role) เท่านั้น เหมือนตาราง social อื่น
alter table public.social_follows enable row level security;
revoke all on public.social_follows from anon, authenticated;

-- แท็บ "กำลังติดตาม" ในฟีด: ดึงโพสต์ของคนที่ติดตามด้วย index (ไม่ seq scan)
create index if not exists social_kudos_poster_feed_idx on public.social_kudos (poster, id desc) where hidden = false and story = false;

-- จำกัดความถี่ follow/unfollow ต่อคน (หน้าต่างเวลาแบบคงที่)
create table public.social_follow_rate (
  poster   text primary key,
  win      timestamptz not null default now(),
  n        integer not null default 0
);
alter table public.social_follow_rate enable row level security;
revoke all on public.social_follow_rate from anon, authenticated;

create or replace function public.social_follow_hit(p_poster text, p_max integer, p_secs integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare cnt integer;
begin
  insert into social_follow_rate (poster, win, n) values (p_poster, now(), 1)
  on conflict (poster) do update set
    win = case when social_follow_rate.win < now() - make_interval(secs => p_secs) then now() else social_follow_rate.win end,
    n   = case when social_follow_rate.win < now() - make_interval(secs => p_secs) then 1 else social_follow_rate.n + 1 end
  returning n into cnt;
  return cnt <= p_max;
end $$;
revoke all on function public.social_follow_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.social_follow_hit(text, integer, integer) to service_role;
