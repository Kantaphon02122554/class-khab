-- Supabase advisor 0028/0029: log_visit เป็น SECURITY DEFINER ที่เรียกได้จาก REST
-- เว็บ (index.html) ยังต้องเรียกแบบไม่ล็อกอิน จึงไม่ถอนสิทธิ์ anon เฉยๆ (ยอดคนเข้าจะหาย)
-- วิธี: ย้ายตัวที่มีสิทธิ์สูงไป schema private (REST เรียกไม่ได้) แล้วให้ public.log_visit เป็นตัวส่งต่อแบบ SECURITY INVOKER
-- ชื่อ พารามิเตอร์ และพฤติกรรมเหมือนเดิม ไม่ต้องแก้หน้าเว็บ
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, service_role;

create or replace function private.log_visit(p_device text, p_class text default '')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_device is null or length(p_device) < 8 or length(p_device) > 64 then return; end if;
  insert into public.daily_visits (day, device, class_id)
  values ((now() at time zone 'Asia/Bangkok')::date,
          left(encode(sha256(convert_to(p_device, 'utf8')), 'hex'), 16),
          left(coalesce(p_class, ''), 20))
  on conflict (day, device) do nothing;
end $$;
revoke all on function private.log_visit(text, text) from public;
grant execute on function private.log_visit(text, text) to anon, service_role;

create or replace function public.log_visit(p_device text, p_class text default '')
returns void language sql security invoker set search_path = '' as $$
  select private.log_visit(p_device, p_class);
$$;
-- ไม่มีผู้ใช้ role authenticated (แอปใช้โทเคนของตัวเอง)
revoke execute on function public.log_visit(text, text) from public, authenticated;
grant execute on function public.log_visit(text, text) to anon, service_role;
