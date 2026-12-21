-- หน้าแอดมิน: สรุปนักเรียนที่ยังเข้าระบบด้วยอีเมลไม่ได้ (นับเป็นตัวเลขเท่านั้น ไม่ส่งชื่อ อีเมล หรือเลขประจำตัวออกไป)
--  ยังไม่เคยเข้า = ไม่มีใน login_accounts (kind 'S')
--  ขอรหัสแล้วเข้าไม่สำเร็จ = ยังไม่เคยเข้า แต่มีแถวค้างใน otp_codes (ขอรหัสแล้วไม่ได้กรอก หรือกรอกผิดจนหมดเวลา)
--  ไม่มีอีเมล ndlp = ยังไม่มีแถวใน student_emails (เข้าได้ทางอีเมลโรงเรียนทางเดียว)
create or replace function public.admin_login_gaps()
returns jsonb language sql security definer set search_path = public as $$
  with s as (
    select st.student_id, st.class_id,
      exists (select 1 from login_accounts l where l.kind = 'S' and l.account = st.student_id) as in_,
      exists (select 1 from student_emails e where e.student_id = st.student_id) as nd,
      exists (select 1 from otp_codes o where o.student_id = st.student_id) as tried
    from students st
  ), c as (
    select class_id, count(*) as total,
      count(*) filter (where in_) as logged_in,
      count(*) filter (where not in_) as never,
      count(*) filter (where not in_ and not nd) as never_no_ndlp,
      count(*) filter (where not in_ and tried) as stuck_otp
    from s group by class_id
  )
  select jsonb_build_object(
    'total', (select count(*) from s),
    'logged_in', (select count(*) from s where in_),
    'never', (select count(*) from s where not in_),
    'never_with_ndlp', (select count(*) from s where not in_ and nd),
    'never_no_ndlp', (select count(*) from s where not in_ and not nd),
    'stuck_otp', (select count(*) from s where not in_ and tried),
    'unlinked_ndlp', jsonb_build_object(
      'total', (select count(*) from ndlp_unlinked_hits),
      'last24h', (select count(*) from ndlp_unlinked_hits where last_seen > now() - interval '24 hours'),
      'last7d', (select count(*) from ndlp_unlinked_hits where last_seen > now() - interval '7 days')),
    'link_requests_pending', (select count(*) from ndlp_link_requests where status = 'pending'),
    'by_class', coalesce((select jsonb_agg(jsonb_build_object('class', class_id, 'all', total, 'in', logged_in, 'never', never,
        'no_ndlp', never_no_ndlp, 'stuck', stuck_otp) order by class_id) from c), '[]'::jsonb)
  );
$$;
revoke all on function public.admin_login_gaps() from public, anon, authenticated;
grant execute on function public.admin_login_gaps() to service_role;

-- ส่งไปกับ admin_stats (ฟังก์ชัน admin-status เรียกอยู่แล้ว จึงไม่ต้องขึ้นฟังก์ชันใหม่)
create or replace function public.admin_stats(p_days integer default 30)
returns jsonb language sql security definer set search_path = public as $function$
  with d as (
    select ((now() at time zone 'Asia/Bangkok')::date - g) as day
    from generate_series(0, greatest(least(p_days, 120), 1) - 1) g
  )
  select jsonb_build_object(
    'visits', coalesce((
      select jsonb_agg(jsonb_build_object('day', x.day, 'n', x.n, 'teachers', x.t) order by x.day)
      from (select d.day, count(v.device) as n, count(v.device) filter (where v.class_id = 'ครู') as t
            from d left join daily_visits v on v.day = d.day group by d.day) x), '[]'::jsonb),
    'today_by_class', coalesce((
      select jsonb_agg(jsonb_build_object('class', c.class_id, 'n', c.n) order by c.n desc, c.class_id)
      from (select class_id, count(*) as n from daily_visits
            where day = (now() at time zone 'Asia/Bangkok')::date and class_id <> '' group by class_id) c), '[]'::jsonb),
    'push_new', coalesce((
      select jsonb_agg(jsonb_build_object('day', x.day, 'n', x.n) order by x.day)
      from (select (created_at at time zone 'Asia/Bangkok')::date as day, count(*) as n
            from push_subscriptions
            where (created_at at time zone 'Asia/Bangkok')::date >= (select min(day) from d) group by 1) x), '[]'::jsonb),
    'push_total', (select count(*) from push_subscriptions),
    'first_visit_day', (select min(day) from daily_visits),
    'login_gaps', public.admin_login_gaps(),
    'logins', (
      with t as (select (now() at time zone 'Asia/Bangkok')::date as today), l as (
        select a.*, (a.first_at at time zone 'Asia/Bangkok')::date as d1 from login_accounts a)
      select jsonb_build_object(
        'students', count(*) filter (where l.kind = 'S'), 'teachers', count(*) filter (where l.kind = 'T'),
        'new_today', count(*) filter (where not l.seeded and l.d1 = t.today),
        'new_7', count(*) filter (where not l.seeded and l.d1 > t.today - 7),
        'seeded', count(*) filter (where l.seeded),
        'students_all', (select count(*) from students), 'teachers_all', (select count(*) from teacher_emails),
        'by_class', coalesce((select jsonb_agg(jsonb_build_object('class', c.class_id, 'n', c.n, 'all', c.a) order by c.class_id)
          from (select s.class_id, count(la.account) as n, count(*) as a from students s
                left join login_accounts la on la.kind = 'S' and la.account = s.student_id group by s.class_id) c), '[]'::jsonb))
      from t left join l on true group by t.today)
  );
$function$;
