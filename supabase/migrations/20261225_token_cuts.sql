-- ตัดการเข้าสู่ระบบรายบัญชี: เลขรุ่นต่อบัญชี (บัญชีที่ไม่มีแถว = รุ่น 0) · ของใหม่อย่างเดียว รันซ้ำได้
create table if not exists public.token_cuts (
  account text primary key check (account ~ '^(S:[0-9]{4,8}|T:[A-Z0-9]{4})$'),
  ver integer not null default 1,
  cut_at timestamptz not null default now()
);
alter table public.token_cuts enable row level security;
revoke all on table public.token_cuts from anon, authenticated;
grant select, insert, update, delete on table public.token_cuts to service_role;
