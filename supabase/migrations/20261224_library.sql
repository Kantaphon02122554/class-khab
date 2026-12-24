-- คลังชีทกลางตามวิชา (ลิงก์อย่างเดียว แอดมินตรวจก่อนขึ้น) · เปิด RLS ไม่มี policy = เข้าได้เฉพาะ edge function
create table if not exists public.library_sheets (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  subject text not null check (char_length(subject) <= 40),
  level smallint not null check (level between 0 and 6),           -- 0 = ทุกชั้น
  title text not null check (char_length(title) between 3 and 80),
  link_url text not null check (char_length(link_url) <= 300 and link_url like 'https://%'),
  by_role text not null check (by_role in ('teacher', 'student')),
  by_name text not null check (char_length(by_name) <= 60),
  owner text not null check (char_length(owner) <= 12),            -- 'T:<รหัสครู>' หรือ 'S:<เลขประจำตัว>' ไม่ส่งให้ผู้ใช้
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_at timestamptz
);
create index if not exists library_sheets_status on public.library_sheets (status, id);
create index if not exists library_sheets_owner on public.library_sheets (owner, created_at);
alter table public.library_sheets enable row level security;
revoke all on public.library_sheets from anon, authenticated;
grant all on public.library_sheets to service_role;
