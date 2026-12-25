-- เตือนที่ครูตั้งเอง (สั่งผ่านน้องคาบครู) · ตัวส่ง tutor-remind จองแถวด้วย sent_at
-- ต้องรันไฟล์นี้ก่อน deploy tutor และ tutor-remind รุ่นที่ใช้ตารางนี้
create table if not exists public.teacher_reminders (
  id bigint generated always as identity primary key,
  teacher_id text not null references public.teachers(code_id) on delete cascade on update cascade,
  title text not null check (char_length(title) between 1 and 80),
  at timestamptz not null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (teacher_id, at, title)
);
create index if not exists teacher_reminders_due on public.teacher_reminders (at) where sent_at is null;

alter table public.teacher_reminders enable row level security;
revoke all on public.teacher_reminders from anon, authenticated;
grant all on public.teacher_reminders to service_role;
