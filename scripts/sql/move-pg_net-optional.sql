-- ไม่บังคับ: Supabase advisor 0014 "pg_net อยู่ใน schema public" (คำเตือน ไม่ใช่ช่องโหว่ที่ใช้โจมตีได้โดยตรง)
-- จงใจไม่ใส่ใน supabase/migrations เพราะต้องลบ extension แล้วลงใหม่ และมีงานตั้งเวลา 13 งานเรียก net.http_post
--
-- ก่อนรัน:
--   * คิวคำขอ HTTP ที่ค้างและประวัติ net._http_response จะหาย
--   * รันช่วงที่ไม่มีการแจ้งเตือน (หลัง 22:00 น.) และเลี่ยงนาทีที่ลงท้ายด้วย 0
--   * ฟังก์ชันใน schema net อยู่ที่เดิม (ชื่อ net.http_post ไม่เปลี่ยน) จึงไม่ต้องแก้งาน cron
-- ย้อนกลับ: สลับ "with schema extensions" เป็น "with schema public" แล้วรันบล็อกเดียวกันอีกครั้ง

begin;
drop extension pg_net;
create extension pg_net with schema extensions;
commit;

select net.worker_restart();

-- ตรวจหลังรัน: ต้องได้ schema = extensions และมีคำตอบ HTTP ใหม่เข้ามาภายใน 10 นาที
select n.nspname as schema from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_net';
select id, status_code, created from net._http_response order by created desc limit 5;
