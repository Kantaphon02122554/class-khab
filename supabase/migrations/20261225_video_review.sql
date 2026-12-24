-- วิดีโอโซเชียลรอทีมงานอนุมัติก่อนแสดง: เพิ่มสถานะ 'review' และไม่ให้ตัวกวาดไฟล์ลบคลิปที่ยังรออยู่
-- รันก่อน deploy ฟังก์ชัน social รุ่นใหม่ (รันซ้ำได้)
alter table public.social_videos drop constraint if exists social_videos_status_check;
alter table public.social_videos add constraint social_videos_status_check
  check (status in ('pending', 'checking', 'review', 'ok', 'dead'));

create or replace function public.social_media_orphans(lim integer default 200)
returns table(kind text, id bigint, path text)
language sql stable security definer set search_path to 'public'
as $$
  (select 'photo'::text, p.id, p.path from social_photos p
    where p.created_at < now() - interval '1 hour'
      and not exists (select 1 from social_kudos k where k.id = p.kudos_id)
    order by p.id limit lim)
  union all
  (select 'video'::text, v.id, v.path from social_videos v
    where (v.status in ('ok', 'review') and v.kudos_id is not null and v.created_at < now() - interval '1 hour'
            and not exists (select 1 from social_kudos k where k.id = v.kudos_id))
       or ((v.status not in ('ok', 'review') or v.kudos_id is null) and v.created_at < now() - interval '2 hours')
    order by v.id limit lim)
$$;
