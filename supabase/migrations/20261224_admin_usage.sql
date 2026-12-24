-- หน้าแอดมิน: พื้นที่ที่ใช้เทียบโควตา Supabase แพ็กฟรี และจำนวนการใช้แต่ละฟีเจอร์ (วันนี้ / 7 วัน)
-- นับเป็นตัวเลขรวมเท่านั้น ไม่มีชื่อ เลขประจำตัว หรือเนื้อหา · เรียกได้เฉพาะ service role (admin-status)
create or replace function public.admin_usage()
returns jsonb language sql stable security definer set search_path = '' as $$
  with t as (
    select (date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok') as d0, now() - interval '7 days' as w
  ), f(k, at, n) as (
    select 'announce', created_at, 1 from public.announcements union all
    select 'submit', submitted_at, 1 from public.homework_submissions union all
    select 'market', created_at, 1 from public.market_orders union all
    select 'food', created_at, 1 from public.food_orders union all
    select 'photo', min(created_at), 1 from public.social_photos group by kudos_id union all   -- นับเป็นโพสต์ ไม่ใช่รูป
    select 'clip', created_at, 1 from public.social_clips union all
    select 'comment', created_at, 1 from public.social_comments union all
    select 'kudos', created_at, 1 from public.social_kudos union all
    select 'appt', created_at, 1 from public.appointments union all
    select 'sub', created_at, 1 from public.substitutes union all
    select 'lost', created_at, 1 from public.lost_items union all
    select 'study', created_at, 1 from public.study_posts union all
    select 'song', created_at, 1 from public.song_queue_items union all
    select 'gradefix', created_at, 1 from public.grade_fix_petitions union all
    select 'transcript', created_at, 1 from public.transcript_requests union all
    select 'tutor', (day::timestamp at time zone 'Asia/Bangkok'), n from public.tutor_usage
  )
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'storage_bytes', (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects),
    'features', coalesce((
      select jsonb_agg(jsonb_build_object('k', x.k, 'today', x.today, 'week', x.week) order by x.week desc, x.k)
      from (select f.k, coalesce(sum(f.n) filter (where f.at >= t.d0), 0) as today, sum(f.n) as week
            from f, t where f.at >= t.w group by f.k) x), '[]'::jsonb)
  );
$$;
revoke all on function public.admin_usage() from public, anon, authenticated;
grant execute on function public.admin_usage() to service_role;
