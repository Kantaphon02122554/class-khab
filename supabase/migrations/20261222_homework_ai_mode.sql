-- การบ้านแต่ละงาน: ครูเลือกว่าเพื่อนติว (AI) ช่วยได้แค่ไหน
--  hint = ใบ้เท่านั้น (ค่าเริ่มต้น) · explain = อธิบายได้ · off = ไม่มีปุ่มถาม AI ในงานนี้
-- งานเดิมทุกงานได้ค่า hint · ตารางนี้เปิด RLS อยู่แล้ว อ่านเขียนผ่าน edge function เท่านั้น
alter table public.announcements
  add column if not exists ai_mode text not null default 'hint' check (ai_mode in ('hint', 'explain', 'off'));
