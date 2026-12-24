#!/usr/bin/env bash
# สำรองฐานข้อมูล Supabase ของ ClassKhab: pg_dump | age → ไฟล์เข้ารหัส (ไม่มีข้อมูลดิบลงดิสก์เลย)
# เครื่องที่รันสคริปต์ถือแค่กุญแจสาธารณะ เครื่องโดนเจาะก็เปิดไฟล์สำรองไม่ได้ กุญแจลับอยู่กับปัน
# ตั้งค่าใน /etc/classkhab-backup.env (ดู backup.env.example) · วิธีติดตั้ง/กู้คืนดู README.md
set -euo pipefail
umask 077

CONF=${CONF:-/etc/classkhab-backup.env}
[ -r "$CONF" ] || { echo "ไม่พบไฟล์ตั้งค่า $CONF" >&2; exit 1; }
# shellcheck disable=SC1090
. "$CONF"
: "${PGHOST:?}" "${PGUSER:?}" "${PGPASSWORD:?}" "${AGE_RECIPIENT:?}"
export PGHOST PGUSER PGPASSWORD PGPORT="${PGPORT:-5432}" PGDATABASE="${PGDATABASE:-postgres}" PGSSLMODE="${PGSSLMODE:-require}"

DIR=${BACKUP_DIR:-/var/backups/classkhab}
KEEP_DAYS=${KEEP_DAYS:-14}
KEEP_MONTHS=${KEEP_MONTHS:-6}
MIN_FREE_KB=${MIN_FREE_KB:-512000}
mkdir -p "$DIR/daily" "$DIR/monthly"

free=$(df -Pk "$DIR" | awk 'NR==2 {print $4}')
[ "$free" -ge "$MIN_FREE_KB" ] || { echo "พื้นที่ดิสก์เหลือน้อย (${free} KB)" >&2; exit 1; }

stamp=$(TZ=Asia/Bangkok date +%Y%m%d-%H%M)
work=$(mktemp -d "$DIR/.work.XXXXXX")
trap 'rm -rf "$work"; rm -f "$DIR"/daily/*.part "$DIR"/monthly/*.part' EXIT

# เข้ารหัสทุกอย่างผ่านท่อ: ถ้า pg_dump/psql ล้ม pipefail จะหยุดก่อนย้ายไฟล์เข้าที่
enc() { age -r "$AGE_RECIPIENT" -o "$work/$1"; }

# 1) ตารางทั้งหมดของแอป (โครงสร้าง + ข้อมูล + สิทธิ์ + RLS)
pg_dump --format=custom --no-owner --schema=public | enc public.dump.age

# 2) ส่วนที่อยู่นอก public: รายการงานตั้งเวลา ประวัติ migration รายชื่อไฟล์ใน storage
psql -X -v ON_ERROR_STOP=1 -c "copy (select jobname, schedule, active, command from cron.job order by jobname) to stdout with (format csv, header)" | enc cron-jobs.csv.age
psql -X -v ON_ERROR_STOP=1 -c "copy (select * from storage.buckets) to stdout with (format csv, header)" | enc storage-buckets.csv.age
psql -X -v ON_ERROR_STOP=1 -c "copy (select bucket_id, name, created_at, metadata from storage.objects order by 1, 2) to stdout with (format csv, header)" | enc storage-objects.csv.age
psql -X -v ON_ERROR_STOP=1 -c "copy (select version, name from supabase_migrations.schema_migrations order by version) to stdout with (format csv, header)" | enc migrations.csv.age

# ไฟล์เล็กผิดปกติ = dump ว่าง อย่านับว่าสำเร็จ
size=$(wc -c < "$work/public.dump.age")
[ "$size" -ge 20000 ] || { echo "ไฟล์สำรองเล็กผิดปกติ (${size} ไบต์)" >&2; exit 1; }

out="$DIR/daily/db-$stamp.tar"
tar -C "$work" -cf "$out.part" .
mv "$out.part" "$out"

# เก็บรายวัน KEEP_DAYS วัน และชุดแรกของแต่ละเดือนไว้ KEEP_MONTHS เดือน
month=${stamp:0:6}
if [ ! -e "$DIR/monthly/db-$month.tar" ]; then
  cp "$out" "$DIR/monthly/db-$month.tar.part"
  mv "$DIR/monthly/db-$month.tar.part" "$DIR/monthly/db-$month.tar"
fi
find "$DIR/daily" -name 'db-*.tar' -type f -mtime +"$KEEP_DAYS" -delete
ls -1 "$DIR/monthly"/db-*.tar 2>/dev/null | sort -r | tail -n +$((KEEP_MONTHS + 1)) | xargs -r rm -f

echo "สำรองสำเร็จ: $out ($(wc -c < "$out") ไบต์)"
# แจ้งตัวเฝ้าระวังภายนอกว่ารันสำเร็จ (ถ้าตั้งไว้) ไม่สำเร็จไม่ถือว่าสำรองล้ม
if [ -n "${PING_URL:-}" ]; then curl -fsS -m 10 "$PING_URL" >/dev/null || echo "ping ไม่สำเร็จ" >&2; fi
