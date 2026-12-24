-- ตัวนับแบบจองสิทธิ์ก่อนใช้ (atomic) และคืนสิทธิ์ · ใช้ตารางเดิม auth_attempts · เพิ่มของใหม่อย่างเดียว รันซ้ำได้
create or replace function public.auth_take(p_key text, p_max integer, p_window_secs integer)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare
  since timestamptz := now() - make_interval(secs => p_window_secs);
  n integer;
begin
  insert into auth_attempts (key, fails, window_start) values (p_key, 1, now())
  on conflict (key) do update set
    fails = case when auth_attempts.window_start > since then auth_attempts.fails + 1 else 1 end,
    window_start = case when auth_attempts.window_start > since then auth_attempts.window_start else now() end
  returning fails into n;
  return n <= p_max;
end;
$$;

create or replace function public.auth_give(p_key text)
returns void language sql security definer set search_path to 'public' as $$
  update auth_attempts set fails = greatest(fails - 1, 0) where key = p_key;
$$;

revoke all on function public.auth_take(text, integer, integer) from public, anon, authenticated;
revoke all on function public.auth_give(text) from public, anon, authenticated;
grant execute on function public.auth_take(text, integer, integer) to service_role;
grant execute on function public.auth_give(text) to service_role;
