-- ClassKhab AI Passport: นักเรียนออกคีย์ของ ClassKhab เอง เรียก AI ผ่านฟังก์ชัน passport
-- ตารางและงบแยกจากน้องคาบทั้งหมด (ไม่แตะ ai_budget / tutor_usage) · ปิดสวิตช์ไว้จนกว่าแอดมินจะเปิด
create table if not exists public.passport_settings (
  id integer primary key default 1 check (id = 1),
  enabled boolean not null default false,
  daily_tokens integer not null default 10000 check (daily_tokens between 0 and 200000),
  cap_thb numeric not null default 50 check (cap_thb between 0 and 2000),
  usd_thb numeric not null default 33 check (usd_thb between 20 and 60)
);
insert into public.passport_settings (id) values (1) on conflict (id) do nothing;

-- นักเรียนทุกคนที่ล็อกอินบัญชีตัวเองขอคีย์ได้ ยกเว้นคนที่อยู่ในตารางนี้
create table if not exists public.passport_block (
  student_id text primary key,
  blocked_at timestamptz not null default now()
);

create table if not exists public.passport_keys (
  id bigint generated always as identity primary key,
  student_id text not null,
  key_hash text not null unique,
  prefix text not null,
  ver integer not null default 0,   -- เลขรุ่นบัญชีตอนออกคีย์ (token_cuts) ตัดบัญชีแล้วคีย์ใช้ไม่ได้
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create unique index if not exists passport_keys_one_active on public.passport_keys (student_id) where revoked_at is null;

create table if not exists public.passport_usage (
  day date not null,
  student_id text not null,
  tokens integer not null default 0,
  calls integer not null default 0,
  micro_usd bigint not null default 0,
  primary key (day, student_id)
);

alter table public.passport_settings enable row level security;
alter table public.passport_block enable row level security;
alter table public.passport_keys enable row level security;
alter table public.passport_usage enable row level security;
revoke all on public.passport_settings, public.passport_block, public.passport_keys, public.passport_usage from anon, authenticated;
grant all on public.passport_settings, public.passport_block, public.passport_keys, public.passport_usage to service_role;

-- จองโทเค็นและเงินก่อนเรียก AI ในคำสั่งเดียว (ล็อกแถวตั้งค่า คำขอที่มาพร้อมกันจึงต่อคิว ใช้เกินไม่ได้)
create or replace function public.passport_hold(p_student text, p_day date, p_tokens integer, p_micro bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare s public.passport_settings; used bigint; spent bigint; first_day date := date_trunc('month', p_day)::date;
begin
  select * into s from public.passport_settings where id = 1 for update;
  if not found or not s.enabled then return 'off'; end if;
  select coalesce(sum(tokens), 0) into used from public.passport_usage where day = p_day and student_id = p_student;
  if used + p_tokens > s.daily_tokens then return 'limit'; end if;
  select coalesce(sum(micro_usd), 0) into spent from public.passport_usage
   where day >= first_day and day < (first_day + interval '1 month')::date;
  if spent + p_micro > floor(s.cap_thb / s.usd_thb * 1000000) then return 'budget'; end if;
  insert into public.passport_usage (day, student_id, tokens, calls, micro_usd) values (p_day, p_student, p_tokens, 1, p_micro)
  on conflict (day, student_id) do update set tokens = public.passport_usage.tokens + p_tokens,
    calls = public.passport_usage.calls + 1, micro_usd = public.passport_usage.micro_usd + p_micro;
  return 'ok';
end $$;

-- ปรับยอดจองเป็นยอดจริง (ค่าติดลบ = คืน)
create or replace function public.passport_settle(p_student text, p_day date, p_tokens integer, p_micro bigint)
returns void language sql security definer set search_path = '' as $$
  update public.passport_usage set tokens = greatest(0, tokens + p_tokens), micro_usd = greatest(0, micro_usd + p_micro)
   where day = p_day and student_id = p_student;
$$;

-- ยอดของเดือนและของวันนี้รายคน คืนเป็นก้อนเดียว (ไม่ติดเพดาน 1,000 แถวของ REST)
create or replace function public.passport_totals(p_day date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
    select student_id,
      coalesce(sum(tokens) filter (where day = p_day), 0) as day_tokens,
      coalesce(sum(calls) filter (where day = p_day), 0) as day_calls,
      coalesce(sum(micro_usd) filter (where day = p_day), 0) as day_micro,
      sum(tokens) as tokens, sum(calls) as calls, sum(micro_usd) as micro
    from public.passport_usage
    where day >= date_trunc('month', p_day)::date and day < (date_trunc('month', p_day) + interval '1 month')::date
    group by student_id
  ) x
$$;
revoke all on function public.passport_totals(date) from public, anon, authenticated;
grant execute on function public.passport_totals(date) to service_role;

revoke all on function public.passport_hold(text, date, integer, bigint) from public, anon, authenticated;
revoke all on function public.passport_settle(text, date, integer, bigint) from public, anon, authenticated;
grant execute on function public.passport_hold(text, date, integer, bigint) to service_role;
grant execute on function public.passport_settle(text, date, integer, bigint) to service_role;
