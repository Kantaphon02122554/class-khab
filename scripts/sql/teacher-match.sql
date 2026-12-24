-- จับคู่ชื่อครูในตารางเรียนที่ Smart School ไม่รู้จัก กับครูที่มีรหัส โดยดูว่าสอนห้อง/วัน/คาบเดียวกันกี่คาบ
-- อ่านอย่างเดียว รันใน Supabase → SQL Editor · ผลมีชื่อครู อย่าเอาไปโพสต์ที่สาธารณะ
-- ตรวจเมื่อ 24 ธ.ค. 2569: 43 ชื่อ คาบตรงกันน้อยมาก (ไม่มีชื่อไหนถึง 80%) ใช้คอลัมน์ชื่อต้น/วิชา/ห้อง ถามฝ่ายวิชาการ
-- "คาบที่ตรงกัน" ใกล้เท่า "คาบทั้งหมด" = น่าจะคนเดียวกัน · ว่าง = ไม่มีครูคนไหนมีคาบตรง ต้องถามฝ่ายวิชาการ
with u as (
  select distinct x #>> '{}' as name
  from (select summary from public.smartschool_sync_log where kind = 'timetable' and not dry_run order by id desc limit 1) l,
       jsonb_array_elements(l.summary -> 'unknown_teachers') x
),
slots as (
  select u.name, s.class_id, s.day::text as day, s.period::text as period, s.subject
  from u join public.schedule_items s on s.teacher = u.name
),
t as (
  select tc.code_id, tc.name, e ->> 'class' as class_id, e ->> 'day' as day, e ->> 'period' as period
  from public.teachers tc, jsonb_array_elements(tc.schedule) e
),
hit as (
  select s.name as unknown, t.code_id, t.name as candidate, count(distinct (s.class_id, s.day, s.period)) as same_slots
  from slots s join t on t.class_id = s.class_id and t.day = s.day and t.period = s.period
  group by 1, 2, 3
),
ranked as (select *, row_number() over (partition by unknown order by same_slots desc, candidate) as r from hit)
select u.name as "ชื่อในตารางเรียน",
       (select count(*) from slots s where s.name = u.name) as "คาบทั้งหมด",
       (select string_agg(distinct s.subject, ', ') from slots s where s.name = u.name) as "วิชา",
       (select string_agg(distinct s.class_id, ', ') from slots s where s.name = u.name) as "ห้อง",
       (select string_agg(tc.name || ' (' || tc.code_id || ')', ', ') from public.teachers tc
          where length(split_part(regexp_replace(u.name, '^(ครู|นางสาว|นาย|นาง)\s*', ''), ' ', 1)) >= 2
            and position(split_part(regexp_replace(u.name, '^(ครู|นางสาว|นาย|นาง)\s*', ''), ' ', 1) in tc.name) > 0) as "ชื่อต้นตรงกัน",
       r.candidate as "ครูที่น่าจะใช่",
       r.code_id as "รหัสครู",
       r.same_slots as "คาบที่ตรงกัน"
from u left join ranked r on r.unknown = u.name and r.r <= 3
order by u.name, r.r;
