# สำรองฐานข้อมูลทุกคืนไป droplet (เข้ารหัส)

สถานะ: **เขียนไว้ ยังไม่ติดตั้ง** (24 ธ.ค. 2569)

## ได้อะไร ไม่ได้อะไร

| สำรอง | ไม่สำรอง |
|---|---|
| ตารางทั้งหมดใน `public` (โครงสร้าง ข้อมูล สิทธิ์ RLS) | ตัวไฟล์รูป/เอกสารใน Storage (เก็บแค่รายชื่อไฟล์) |
| รายการงาน cron, ประวัติ migration, รายการ bucket | secrets ของ edge functions และ Vault (จดเก็บเอง) |
| | โค้ด edge functions (อยู่ใน git) · ฐานข้อมูลแชตบน droplet (SQLite) |

ขนาดตอนนี้: ฐานข้อมูลราว 32 MB ดึงคืนละครั้ง นับเป็น egress ของ Supabase ราว 0.2 GB/เดือน หรือน้อยกว่า

## ติดตั้ง (ทำบน droplet ด้วยตัวเอง)

1. **สร้างกุญแจบนเครื่องตัวเอง ไม่ใช่บน droplet**
   ```
   age-keygen -o classkhab-backup-key.txt
   ```
   บรรทัด `# public key: age1...` คือค่า `AGE_RECIPIENT` · ไฟล์ key เก็บไว้สองที่ (เช่น แฟลชไดรฟ์ + ตัวจัดการรหัสผ่าน) **หายแล้วเปิดไฟล์สำรองไม่ได้อีกเลย**
2. บน droplet ลง `age` และ `postgresql-client-17` (ต้องรุ่น 17 ขึ้นไป ให้ตรงกับเซิร์ฟเวอร์ ใช้ repo ของ PostgreSQL: https://www.postgresql.org/download/linux/ubuntu/)
3. วางไฟล์
   ```
   install -m 750 backup.sh /usr/local/bin/classkhab-backup
   install -m 600 backup.env.example /etc/classkhab-backup.env    # แล้วแก้ค่าในไฟล์
   install -m 644 classkhab-backup.service classkhab-backup.timer /etc/systemd/system/
   ```
4. ค่าเชื่อมต่อ: หน้า Supabase → Connect → **Session pooler** (พอร์ต 5432) เพราะการต่อตรงใช้ IPv6
5. ลองรันหนึ่งครั้งแล้วเปิดตั้งเวลา
   ```
   systemctl daemon-reload
   systemctl start classkhab-backup && journalctl -u classkhab-backup -n 20
   systemctl enable --now classkhab-backup.timer
   ```

**ตั้ง `PING_URL` ด้วย** ไม่งั้นถ้าการสำรองพัง (เช่น เปลี่ยนรหัสฐานข้อมูลแล้วลืมแก้) จะไม่มีใครรู้

## กู้คืน

```
tar -xf db-YYYYMMDD-HHMM.tar
age -d -i classkhab-backup-key.txt -o public.dump public.dump.age   # ใช้ -o อย่าใช้ > (PowerShell ทำไฟล์เสีย)
pg_restore --list public.dump                             # ดูว่าไฟล์ดี
pg_restore --no-owner --clean --if-exists -d "<connection string ของฐานข้อมูลใหม่>" public.dump
rm public.dump                                            # ลบข้อมูลดิบทิ้ง
```

ก่อนและหลังกู้ (ไฟล์ dump มีแค่ตารางใน `public`):

- ปลายทางที่เป็น Postgres ในเครื่อง ต้องสร้าง role `anon`, `authenticated`, `service_role` ก่อน ไม่งั้นคำสั่งสิทธิ์และ RLS จะ error (โปรเจกต์ Supabase ใหม่มีอยู่แล้ว)
- โปรเจกต์ใหม่: เปิด extension `pg_cron`, `pg_net` · สร้าง bucket ตาม `storage-buckets.csv` · ใส่ secrets ของ edge functions และ Vault เอง · deploy ฟังก์ชันจาก git
- ตั้งงานตั้งเวลาคืนจาก `cron-jobs.csv` ด้วย `cron.schedule(jobname, schedule, command)` (แก้ URL โปรเจกต์ในคำสั่งให้ตรง) ไม่งั้นไม่มีแจ้งเตือนและไม่มีการลบข้อมูลเก่า
- อ่านข้อความ error ของ `pg_restore` ด้วย มันทำต่อแม้บางคำสั่งพัง

`--clean` ลบของเดิมก่อนใส่ใหม่ **ห้ามชี้ไปฐานข้อมูลจริงถ้าไม่ได้ตั้งใจกู้ทับ** ให้ลองกับโปรเจกต์ใหม่หรือ Postgres ในเครื่องก่อน

ควรลองกู้จริงเดือนละครั้ง ไฟล์สำรองที่ไม่เคยลองกู้ ยังไม่นับว่าใช้ได้
