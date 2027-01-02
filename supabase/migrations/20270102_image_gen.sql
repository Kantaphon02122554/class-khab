-- Khabind สร้างรูป: สวิตช์ โควตารายคนต่อวัน และเพดานเงินต่อเดือน แยกจากโควตาตอบคำถามและงบน้องคาบทั้งหมด
-- สวิตช์ปิดทั้งสองฝั่งจนกว่าแอดมินจะเปิด · ต้องรันก่อน deploy ฟังก์ชัน image-gen
create table if not exists public.image_settings (
  id integer primary key default 1 check (id = 1),
  student_on boolean not null default false,
  teacher_on boolean not null default false,
  student_quality text not null default 'low' check (student_quality in ('low', 'medium')),
  student_per_day integer not null default 3 check (student_per_day between 0 and 20),
  teacher_per_day integer not null default 10 check (teacher_per_day between 0 and 50),
  cap_usd numeric not null default 5 check (cap_usd between 0 and 100)
);
insert into public.image_settings (id) values (1) on conflict (id) do nothing;

-- หนึ่งแถวต่อหนึ่งคำสั่งสร้างรูป ใช้นับโควตาและยอดเงิน · ไม่เก็บข้อความคำสั่ง เว้นแต่ผู้ใช้กดรายงาน
-- who = เลขประจำตัวนักเรียน หรือ 'T:'+รหัสครู · req_id มาจากเครื่องผู้ใช้ กันส่งซ้ำแล้วจ่ายสองครั้ง
create table if not exists public.image_jobs (
  who text not null,
  req_id uuid not null,
  role text not null check (role in ('student', 'teacher', 'admin')),   -- admin = ทดลองสร้างจากหน้าแอดมิน
  day date not null,
  created_at timestamptz not null default now(),
  status text not null default 'held' check (status in ('held', 'done', 'blocked', 'failed')),
  model text not null default '',
  micro_usd bigint not null default 0,
  path text,                       -- ไฟล์ใน bucket ai-images (null = ลบแล้ว)
  expires_at timestamptz,
  reported_at timestamptz,
  report_text text,                -- คำสั่งที่ผู้ใช้พิมพ์ เก็บเฉพาะตอนรายงาน
  report_reason text,
  report_done boolean not null default false,
  primary key (who, req_id)
);
create index if not exists image_jobs_day on public.image_jobs (day, who);
create index if not exists image_jobs_files on public.image_jobs (expires_at) where path is not null;

alter table public.image_settings enable row level security;
alter table public.image_jobs enable row level security;
revoke all on public.image_settings, public.image_jobs from anon, authenticated;
grant all on public.image_settings, public.image_jobs to service_role;

-- จองสิทธิ์และเงินก่อนเรียก AI ในคำสั่งเดียว (ล็อกแถวตั้งค่า คำขอที่มาพร้อมกันจึงต่อคิว ใช้เกินไม่ได้)
-- off = ปิดสวิตช์ · dup = รหัสคำขอนี้ใช้แล้ว · limit = ครบจำนวนรูปของวัน · rate = ลองบ่อยเกินแม้ไม่ได้รูป · budget = ถึงเพดานเงินของเดือน
create or replace function public.image_hold(p_who text, p_req uuid, p_role text, p_day date, p_micro bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare s public.image_settings; per int; used int; tries int; spent bigint; first_day date := date_trunc('month', p_day)::date;
begin
  select * into s from public.image_settings where id = 1 for update;
  if not found or p_role not in ('student', 'teacher', 'admin') then return 'off'; end if;
  -- admin ไม่ดูสวิตช์ (ใช้ลองของจริงก่อนเปิด) จำกัด 20 รูปต่อวัน และติดเพดานเงินเดียวกัน
  if (p_role = 'student' and not s.student_on) or (p_role = 'teacher' and not s.teacher_on) then return 'off'; end if;
  if exists (select 1 from public.image_jobs where who = p_who and req_id = p_req) then return 'dup'; end if;
  per := case p_role when 'student' then s.student_per_day when 'teacher' then s.teacher_per_day else 20 end;
  select count(*) filter (where status <> 'failed'), count(*) into used, tries from public.image_jobs where day = p_day and who = p_who;
  if used >= per then return 'limit'; end if;
  if tries >= per * 3 then return 'rate'; end if;
  select coalesce(sum(micro_usd), 0) into spent from public.image_jobs
   where day >= first_day and day < (first_day + interval '1 month')::date;
  if spent + p_micro > floor(s.cap_usd * 1000000) then return 'budget'; end if;
  insert into public.image_jobs (who, req_id, role, day, micro_usd) values (p_who, p_req, p_role, p_day, p_micro);
  return 'ok';
end $$;

-- ยอดรวมของเดือนและวันนี้แยกบทบาท (ไม่ติดเพดาน 1,000 แถวของ REST)
create or replace function public.image_totals(p_day date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
    select role,
      count(*) filter (where day = p_day and status = 'done') as day_images,
      coalesce(sum(micro_usd) filter (where day = p_day), 0) as day_micro,
      count(*) filter (where status = 'done') as images,
      count(*) filter (where status = 'blocked') as blocked,
      coalesce(sum(micro_usd), 0) as micro
    from public.image_jobs
    where day >= date_trunc('month', p_day)::date and day < (date_trunc('month', p_day) + interval '1 month')::date
    group by role
  ) x
$$;

revoke all on function public.image_hold(text, uuid, text, date, bigint) from public, anon, authenticated;
revoke all on function public.image_totals(date) from public, anon, authenticated;
grant execute on function public.image_hold(text, uuid, text, date, bigint) to service_role;
grant execute on function public.image_totals(date) to service_role;

-- ที่เก็บรูปชั่วคราว ปิดสาธารณะ ฟังก์ชันลบเองเมื่อหมดอายุ
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-images', 'ai-images', false, 3000000, array['image/jpeg'])
on conflict (id) do nothing;
