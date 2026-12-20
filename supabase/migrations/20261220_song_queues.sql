-- คิวเพลงรวม (ปันขอ 20 ธ.ค. 2569): อัลบั้มพิเศษแบบเปิดเพลงในรถทัวร์ · เจ้าของสร้างคิวแล้วแชร์รหัส 6 ตัว
-- คนที่มีรหัสเข้ามาใส่เพลงต่อท้ายคิวได้ · เครื่องเจ้าของเปิดเพลงตามคิว เล่นจบแล้วเพลงนั้นถูกลบออกจากคิว
-- owner/by_owner = ตัวระบุเดียวกับ user_prefs.owner (เลขประจำตัวนักเรียน หรือ 'T:'+รหัสครู) ไม่ส่งออกไปให้คนอื่นเห็น
-- เข้าได้ผ่าน edge function songq (service role) เท่านั้น · คิวที่ไม่มีใครเปิดเกิน 3 วันถูกลบเอง (ตอนมีคนสร้างคิวใหม่)
create table if not exists public.song_queues (
  code       text primary key check (code ~ '^[A-Z2-9]{6}$'),
  name       text not null check (char_length(name) between 1 and 40),
  host       text not null,
  created_at timestamptz not null default now(),
  touched_at timestamptz not null default now()
);
create index if not exists song_queues_host_idx on public.song_queues (host);
create index if not exists song_queues_touched_idx on public.song_queues (touched_at);

create table if not exists public.song_queue_items (
  id         bigint generated always as identity primary key,
  code       text not null references public.song_queues (code) on delete cascade,
  src        text not null check (char_length(src) <= 40),   -- รหัสเพลงฝั่งเว็บ: เลข social_clips.id หรือ 'h'+รหัสคลิปของเพลงฮิต
  yt         text not null check (yt ~ '^[A-Za-z0-9_-]{11}$'),
  title      text not null check (char_length(title) <= 120),
  artist     text not null default '' check (char_length(artist) <= 60),
  by_owner   text not null,
  by_nick    text not null check (char_length(by_nick) <= 24),
  created_at timestamptz not null default now()
);
create index if not exists song_queue_items_code_idx on public.song_queue_items (code, id);
create index if not exists song_queue_items_by_idx on public.song_queue_items (code, by_owner);

alter table public.song_queues enable row level security;
alter table public.song_queue_items enable row level security;
revoke all on public.song_queues from anon, authenticated;
revoke all on public.song_queue_items from anon, authenticated;
