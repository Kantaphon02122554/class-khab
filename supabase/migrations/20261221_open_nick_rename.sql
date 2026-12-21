-- โอเพ่นแชท: เปลี่ยนชื่อเล่นได้ (เว้นระยะ 7 วันต่อครั้ง) · เก็บประวัติชื่อเดิมไว้ให้แอดมินตามตัวได้ ถ้ามีคนเปลี่ยนชื่อหนีหลังทำผิด
alter table public.open_members add column if not exists nick_changed_at timestamptz;
create table if not exists public.open_nick_log (
  id bigserial primary key,
  student_id text not null,
  old_nick text not null,
  new_nick text not null,
  changed_at timestamptz not null default now()
);
create index if not exists open_nick_log_student on public.open_nick_log (student_id, changed_at desc);
alter table public.open_nick_log enable row level security;   -- ไม่มี policy: อ่าน/เขียนได้เฉพาะ service role (ฟังก์ชัน openchat)
