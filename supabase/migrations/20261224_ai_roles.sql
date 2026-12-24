-- น้องคาบ: งบ AI แยกตามบทบาท นับคำถามที่ถูกปฏิเสธ/กรอง และรายงานคำตอบ
-- ไม่แตะ primary key ของ ai_budget เดิม (ฟังก์ชันรุ่นเก่าอ่านแบบแถวเดียวต่อเดือน)
create table if not exists public.ai_budget_role (
  month text not null,
  role text not null check (role in ('student', 'teacher', 'admin', 'moderation', 'game')),
  micro_usd bigint not null default 0,
  primary key (month, role)
);
alter table public.ai_budget_role enable row level security;
revoke all on public.ai_budget_role from anon, authenticated;
grant all on public.ai_budget_role to service_role;

-- บันทึกค่าใช้จ่ายตามบทบาท แล้วบวกเข้ายอดรวมเดิมด้วย ยกเว้นเกม (มีเพดานของตัวเอง จะได้ไม่กินยอดรวมที่ฟังก์ชันรุ่นเก่าเช็กอยู่)
create or replace function public.ai_charge_role(p_month text, p_micro bigint, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ai_budget_role (month, role, micro_usd) values (p_month, p_role, greatest(0, p_micro))
  on conflict (month, role) do update set micro_usd = public.ai_budget_role.micro_usd + greatest(0, p_micro);
  if p_role <> 'game' then perform public.ai_charge(p_month, p_micro); end if;
end $$;
revoke all on function public.ai_charge_role(text, bigint, text) from public, anon, authenticated;
grant execute on function public.ai_charge_role(text, bigint, text) to service_role;

-- นับรวมรายวันว่า AI ปฏิเสธ/ข้อความโดนกรองกี่ครั้ง (ไม่เก็บว่าใคร) คอลัมน์ใหม่ ไม่กระทบเพดานรายวันใน n
alter table public.ai_daily add column if not exists refused integer not null default 0;
alter table public.ai_daily add column if not exists filtered integer not null default 0;
create or replace function public.ai_flag(p_day text, p_kind text)
returns void language sql security definer set search_path = '' as $$
  insert into public.ai_daily (day, refused, filtered)
  values (p_day, (p_kind = 'refused')::int, (p_kind = 'filtered')::int)
  on conflict (day) do update set refused = public.ai_daily.refused + excluded.refused, filtered = public.ai_daily.filtered + excluded.filtered;
$$;
revoke all on function public.ai_flag(text, text) from public, anon, authenticated;
grant execute on function public.ai_flag(text, text) to service_role;

-- "รายงานคำตอบนี้": ไม่เก็บตัวผู้ใช้ ลบเมื่อเกิน 90 วัน (ฟังก์ชันลบตอนมีรายงานใหม่)
create table if not exists public.ai_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  role text not null check (role in ('student', 'teacher', 'admin')),
  question text not null default '' check (char_length(question) <= 600),
  answer text not null check (char_length(answer) <= 1500),
  reason text not null default '' check (char_length(reason) <= 200),
  status text not null default 'open' check (status in ('open', 'done'))
);
alter table public.ai_reports enable row level security;
revoke all on public.ai_reports from anon, authenticated;
grant all on public.ai_reports to service_role;

-- เพดานคำถามทั้งระบบต่อวันแยกกลุ่ม: นักเรียน / ครู ('T:') / แอดมิน ('A:') ไม่กินโควตากัน
-- ลายเซ็นและสิทธิ์เดิม (create or replace ไม่เปลี่ยน ACL)
create or replace function public.tutor_reserve(p_student text, p_day date, p_per integer, p_daily integer, p_budget bigint)
returns text language plpgsql security definer set search_path to 'public' as $$
declare spent bigint; tot int; mine int; grp text := case when p_student like 'T:%' then 'T' when p_student like 'A:%' then 'A' else 'S' end;
begin
  if not coalesce((select enabled from tutor_switch where id = 1), true) then return 'off'; end if;
  select micro_usd into spent from ai_budget where month = to_char(p_day, 'YYYY-MM');
  if coalesce(spent, 0) >= p_budget then return 'budget'; end if;
  select coalesce(sum(n), 0) into tot from tutor_usage
   where day = p_day and (case when student_id like 'T:%' then 'T' when student_id like 'A:%' then 'A' else 'S' end) = grp;
  if tot >= p_daily then return 'busy'; end if;
  insert into tutor_usage (day, student_id, n) values (p_day, p_student, 1)
  on conflict (day, student_id) do update set n = tutor_usage.n + 1 where tutor_usage.n < p_per
  returning n into mine;
  if mine is null then return 'limit'; end if;
  return 'ok';
end $$;
revoke all on function public.tutor_reserve(text, date, integer, integer, bigint) from public, anon, authenticated;
grant execute on function public.tutor_reserve(text, date, integer, integer, bigint) to service_role;

-- สรุปคนยังไม่ส่งงานของครูหนึ่งคน (งาน 30 ชุดล่าสุดใน 60 วัน) คืนเป็นก้อนเดียว จึงไม่ติดเพดาน 1,000 แถวของ REST
create or replace function public.teacher_missing(p_tid text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with hw as (
    select a.id, a.class_id, a.title, a.due_at, coalesce(a.hw_group, a.id) as g
    from public.announcements a
    where a.teacher_id = p_tid and a.kind = 'homework' and a.grading <> 'none'
      and a.created_at > now() - interval '60 days' and (a.start_at is null or a.start_at <= now())
  ), latest as (
    select g from hw group by g order by g desc limit 30
  ), per as (
    select r.id, r.class_id, r.title, r.due_at, count(s.student_id) as total,
      coalesce(jsonb_agg(s.student_id order by s.student_id) filter (where
        not exists (select 1 from public.homework_submissions x where x.announcement_id = r.id and x.student_id = s.student_id)
        and not exists (select 1 from public.homework_sub_files f where f.announcement_id = r.id and f.student_id = s.student_id)
        and not exists (select 1 from public.homework_marks m where m.announcement_id = r.id and m.student_id = s.student_id
                        and (m.status is distinct from 'missing' or m.score is not null))
      ), '[]'::jsonb) as missing
    from hw r join latest l on l.g = r.g join public.students s on s.class_id = r.class_id
    group by r.id, r.class_id, r.title, r.due_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'class_id', class_id, 'due_at', due_at,
    'total', total, 'missing', missing) order by id desc), '[]'::jsonb) from per
$$;
revoke all on function public.teacher_missing(text) from public, anon, authenticated;
grant execute on function public.teacher_missing(text) to service_role;
