-- โปรไฟล์ส่วนตัวที่ตามบัญชีไปทุกเครื่อง: ชื่อเล่น คำอธิบาย สี (หน้าโปรไฟล์) และอัลบั้มเพลงของฉัน
-- owner = ตัวระบุเดียวกับ profiles.student_id (เลขประจำตัวนักเรียน หรือ 'T:'+รหัสครู)
-- เจ้าของเท่านั้นที่อ่านได้ ผ่าน edge function avatar (service role) ไม่แสดงให้คนอื่นเห็น
create table if not exists public.user_prefs (
  owner      text primary key,
  name       text not null default '' check (char_length(name) <= 20),
  bio        text not null default '' check (char_length(bio) <= 80),
  color      text not null default '' check (color = '' or color ~ '^#[0-9a-f]{6}$'),
  prefs_at   timestamptz,
  albums     jsonb not null default '[]'::jsonb check (pg_column_size(albums) <= 65536),
  albums_at  timestamptz
);
alter table public.user_prefs enable row level security;
revoke all on public.user_prefs from anon, authenticated;
