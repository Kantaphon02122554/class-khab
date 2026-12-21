-- ndlp (21 ธ.ค. 2569): นับอีเมล ndlp ที่ยังไม่ได้ผูก + ทางสำรองให้นักเรียนผูกอีเมลเอง
-- ทุกตารางเปิด RLS และไม่มี policy: เข้าถึงได้เฉพาะ Edge Function (service role)

-- อีเมล @ndlp.go.th ที่ขอรหัสแต่ไม่อยู่ใน student_emails (เก็บแค่แฮช sha256('classkhab-ndlp|'+อีเมล) ไม่เก็บอีเมลจริง)
create table if not exists public.ndlp_unlinked_hits (
  email_hash text primary key,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  hits       integer not null default 1
);
alter table public.ndlp_unlinked_hits enable row level security;

create or replace function public.ndlp_hit(p_hash text)
returns void language sql security definer set search_path = public as $$
  insert into ndlp_unlinked_hits (email_hash) values (p_hash)
  on conflict (email_hash) do update set last_seen = now(), hits = ndlp_unlinked_hits.hits + 1;
$$;
revoke all on function public.ndlp_hit(text) from public, anon, authenticated;

-- (ก) ผูกเองหลังล็อกอินด้วยอีเมลโรงเรียน: รหัสยืนยันที่ส่งไปอีเมล ndlp (แถวหนึ่งต่อนักเรียน ลบเมื่อใช้แล้ว)
create table if not exists public.ndlp_link_otp (
  student_id text primary key,
  email      text not null,
  code_hash  text not null,
  expires_at timestamptz not null,
  attempts   integer not null default 0,
  sent_at    timestamptz not null default now()
);
alter table public.ndlp_link_otp enable row level security;

-- (ข) คำขอผูกจากเซสชันรหัสห้อง: รอแอดมินอนุมัติ
create table if not exists public.ndlp_link_requests (
  id          bigint generated always as identity primary key,
  class_id    text not null,
  student_id  text not null,
  name_given  text not null,
  email       text not null,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note        text,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);
create index if not exists ndlp_link_requests_status_idx on public.ndlp_link_requests (status, created_at);
create index if not exists ndlp_link_requests_class_idx on public.ndlp_link_requests (class_id, created_at);
alter table public.ndlp_link_requests enable row level security;

revoke all on public.ndlp_unlinked_hits, public.ndlp_link_otp, public.ndlp_link_requests from anon, authenticated;
