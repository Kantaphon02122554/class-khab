-- ตาราง open_nick_log ใช้ผ่าน service role เท่านั้น · รันซ้ำได้
revoke all on table public.open_nick_log from anon, authenticated;
