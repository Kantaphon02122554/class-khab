-- น้องคาบเอเจนต์: โควตานักเรียนนับเป็นโทเค็นต่อคนต่อวัน และความจำเรื่องการเรียน
-- เพิ่มอย่างเดียว ไม่แตะ tutor_reserve เดิม (ครู แอดมิน และฟังก์ชันรุ่นเก่ายังใช้ได้) ต้องรันก่อน deploy ฟังก์ชัน tutor รุ่นใหม่
alter table public.tutor_usage add column if not exists tokens integer not null default 0;

-- จองก่อนเรียก AI: ยังใช้ไม่ครบจึงถามได้ (ข้อสุดท้ายเกินได้ไม่เกินหนึ่งข้อ) ยอดจองกันยิงพร้อมกันหลายคำขอ
create or replace function public.tutor_hold(p_student text, p_day date, p_hold integer, p_cap integer, p_daily integer)
returns text language plpgsql security definer set search_path = '' as $$
declare tot int; mine int;
begin
  if not coalesce((select enabled from public.tutor_switch where id = 1), true) then return 'off'; end if;
  select coalesce(sum(n), 0) into tot from public.tutor_usage
   where day = p_day and student_id not like 'T:%' and student_id not like 'A:%';
  if tot >= p_daily then return 'busy'; end if;
  insert into public.tutor_usage as u (day, student_id, n, tokens) values (p_day, p_student, 1, p_hold)
  on conflict (day, student_id) do update set n = u.n + 1, tokens = u.tokens + p_hold where u.tokens < p_cap
  returning u.n into mine;
  if mine is null then return 'limit'; end if;
  return 'ok';
end $$;
revoke all on function public.tutor_hold(text, date, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.tutor_hold(text, date, integer, integer, integer) to service_role;

-- คิดตามจริงหลังเรียก: p_used = 0 คือไม่ได้คำตอบ คืนยอดจองและไม่นับคำถาม
create or replace function public.tutor_settle(p_student text, p_day date, p_hold integer, p_used integer)
returns void language sql security definer set search_path = '' as $$
  update public.tutor_usage set
    tokens = greatest(0, tokens - p_hold + greatest(0, p_used)),
    n = case when p_used > 0 then n else greatest(0, n - 1) end
  where day = p_day and student_id = p_student;
$$;
revoke all on function public.tutor_settle(text, date, integer, integer) from public, anon, authenticated;
grant execute on function public.tutor_settle(text, date, integer, integer) to service_role;

-- ความจำของน้องคาบ: หมวดตายตัว ลบตามบัญชีนักเรียน เข้าถึงได้เฉพาะฝั่งเซิร์ฟเวอร์
create table if not exists public.tutor_memory (
  id bigint generated always as identity primary key,
  student_id text not null references public.students(student_id) on delete cascade on update cascade,
  kind text not null check (kind in ('style', 'weak', 'strong', 'goal')),
  value text not null check (char_length(value) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (student_id, kind, value)
);
alter table public.tutor_memory enable row level security;
revoke all on public.tutor_memory from anon, authenticated;
grant all on public.tutor_memory to service_role;

create table if not exists public.tutor_memory_pref (
  student_id text primary key references public.students(student_id) on delete cascade on update cascade,
  enabled boolean not null default true,
  noticed boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.tutor_memory_pref enable row level security;
revoke all on public.tutor_memory_pref from anon, authenticated;
grant all on public.tutor_memory_pref to service_role;

-- เตือนที่นักเรียนตั้งเอง (สั่งผ่านแชท) · ตัวส่ง tutor-remind จองแถวด้วย sent_at
create table if not exists public.tutor_reminders (
  id bigint generated always as identity primary key,
  student_id text not null references public.students(student_id) on delete cascade on update cascade,
  title text not null check (char_length(title) between 1 and 80),
  at timestamptz not null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (student_id, at, title)
);
create index if not exists tutor_reminders_due on public.tutor_reminders (at) where sent_at is null;

-- เวลารับสรุปเช้าที่นักเรียนเปลี่ยนเอง (ไม่มีแถว = เปิด 06:30)
create table if not exists public.tutor_summary_pref (
  student_id text primary key references public.students(student_id) on delete cascade on update cascade,
  enabled boolean not null default true,
  send_at text not null default '06:30' check (send_at ~ '^0[5-8]:[0-5][05]$'),
  updated_at timestamptz not null default now()
);

-- ข้อความสรุปของห้องต่อวัน และรอบเวลาที่ส่งไปแล้ว (กันส่งซ้ำ) ลบเองเมื่อเกิน 7 วัน
create table if not exists public.tutor_summary (
  class_id text not null,
  day date not null,
  body text not null default '' check (char_length(body) <= 160),
  primary key (class_id, day)
);
create table if not exists public.tutor_summary_sent (
  class_id text not null,
  day date not null,
  slot text not null,
  primary key (class_id, day, slot)
);

alter table public.tutor_reminders enable row level security;
alter table public.tutor_summary_pref enable row level security;
alter table public.tutor_summary enable row level security;
alter table public.tutor_summary_sent enable row level security;
revoke all on public.tutor_reminders, public.tutor_summary_pref, public.tutor_summary, public.tutor_summary_sent from anon, authenticated;
grant all on public.tutor_reminders, public.tutor_summary_pref, public.tutor_summary, public.tutor_summary_sent to service_role;

-- cron เรียก tutor-remind ทุก 5 นาทีไม่ได้อยู่ในไฟล์นี้ (คำสั่งมีคีย์) ตั้งตอน deploy
