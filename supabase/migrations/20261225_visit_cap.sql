-- ตัวนับผู้เข้าใช้รายวัน: ใส่เพดานแถวต่อวันในตัวฟังก์ชันจริง (private.log_visit) · รันซ้ำได้
-- ต้องรันหลัง 20261224_advisor_log_visit.sql (สร้าง schema private) · public.log_visit ไม่ต้องแก้
create or replace function private.log_visit(p_device text, p_class text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Bangkok')::date;
  room text := left(coalesce(p_class, ''), 20);
begin
  if p_device is null or length(p_device) < 8 or length(p_device) > 64 then return; end if;
  if (select count(*) from public.daily_visits where day = today) >= 5000 then return; end if;
  if (select count(*) from public.daily_visits where day = today and class_id = room) >= 1500 then return; end if;
  insert into public.daily_visits (day, device, class_id)
  values (today, left(encode(sha256(convert_to(p_device, 'utf8')), 'hex'), 16), room)
  on conflict (day, device) do nothing;
end $$;
