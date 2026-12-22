-- หน้าครูที่ปรึกษา (22 ธ.ค. 2569): ครูที่ปรึกษารายห้อง + ข้อความทางเดียวถึงนักเรียนพร้อมปุ่มรับทราบ
-- ทุกตารางเปิด RLS และไม่มี policy: เข้าถึงได้เฉพาะ Edge Function advisor (service role)

-- class_id = ห้องตามทะเบียน (ม.4/9 ไม่แยกกลุ่มภาษา) · term = '2569/2' · source: ss = ซิงก์จาก Smart School, admin = แอดมินตั้งเอง (ซิงก์ห้ามทับ)
create table if not exists public.homeroom_teachers (
  class_id   text not null,
  code_id    text not null references public.teachers(code_id) on delete cascade,
  term       text not null check (term ~ '^25[0-9]{2}/[1-3]$'),
  source     text not null default 'admin' check (source in ('ss', 'admin')),
  updated_at timestamptz not null default now(),
  primary key (class_id, code_id, term)
);
create index if not exists homeroom_teachers_code_idx on public.homeroom_teachers (code_id);
alter table public.homeroom_teachers enable row level security;

-- student_id ว่าง = ถึงทั้งห้อง · ครูลบเองไม่ได้ แอดมินซ่อนได้
create table if not exists public.advisor_messages (
  id         bigint generated always as identity primary key,
  class_id   text not null,
  code_id    text not null,
  student_id text check (student_id is null or student_id ~ '^[0-9]{4,8}$'),
  body       text not null check (char_length(body) between 1 and 500),
  hidden     boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists advisor_messages_class_idx on public.advisor_messages (class_id, id desc);
create index if not exists advisor_messages_student_idx on public.advisor_messages (student_id, id desc) where student_id is not null;
create index if not exists advisor_messages_code_idx on public.advisor_messages (code_id, created_at desc);
alter table public.advisor_messages enable row level security;

create table if not exists public.advisor_message_acks (
  message_id bigint not null references public.advisor_messages(id) on delete cascade,
  student_id text not null,
  acked_at   timestamptz not null default now(),
  primary key (message_id, student_id)
);
alter table public.advisor_message_acks enable row level security;

revoke all on public.homeroom_teachers, public.advisor_messages, public.advisor_message_acks from anon, authenticated;
