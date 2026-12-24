-- เพดานอีเมลรวม (กุญแจ 'oall') นับตามวันไทย รีเซ็ตเที่ยงคืน
--  เดิมเป็นช่วง 24 ชม. นับจากฉบับแรกของรอบ ทำให้เวลารีเซ็ตเลื่อนไปเรื่อยๆ และข้อความ "ลองใหม่พรุ่งนี้" ไม่ตรง
--  กุญแจอื่นทั้งหมดนับแบบช่วงเวลาเหมือนเดิม
--  ไม่ต้อง deploy ฟังก์ชันใหม่: otp_gate (otp-request, ndlp-link) เรียก auth_blocked/auth_fail อยู่แล้ว
--  สิทธิ์ของ auth_blocked/auth_fail เดิม (service_role เท่านั้น) คงอยู่ เพราะใช้ create or replace

create or replace function public.auth_window_from(p_key text, p_window_secs integer)
returns timestamptz language sql stable set search_path = public as $$
  select case when p_key = 'oall'
    then date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok'
    else now() - make_interval(secs => p_window_secs) end;
$$;
revoke all on function public.auth_window_from(text, integer) from public, anon, authenticated;
grant execute on function public.auth_window_from(text, integer) to service_role;

create or replace function public.auth_blocked(p_key text, p_max integer, p_window_secs integer)
returns boolean language sql security definer set search_path to 'public' as $$
  select coalesce(
    (select fails >= p_max and window_start > auth_window_from(p_key, p_window_secs)
       from auth_attempts where key = p_key),
    false);
$$;

create or replace function public.auth_fail(p_key text, p_window_secs integer)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  since timestamptz := auth_window_from(p_key, p_window_secs);
begin
  insert into auth_attempts (key, fails, window_start) values (p_key, 1, now())
  on conflict (key) do update set
    fails = case when auth_attempts.window_start > since then auth_attempts.fails + 1 else 1 end,
    window_start = case when auth_attempts.window_start > since then auth_attempts.window_start else now() end;
end;
$$;
