#!/usr/bin/env bash
# ติดตั้งแชทบนเครื่อง play.classkhab.com (รันด้วย root บนเครื่อง)
#   bash deploy.sh <commit>
# - สำรองไฟล์เดิมไว้ที่ /root/chat-backup-<เวลา>
# - เพิ่มผู้ใช้ระบบ classkhab, โฟลเดอร์ข้อมูล /srv/classkhab-chat (แยกจากเกม)
# - ติดตั้ง better-sqlite3, วางไฟล์ chat/ + server.mjs ใหม่, เพิ่ม drop-in systemd, เพิ่ม /chat-img ใน Caddy
# ย้อนกลับ: bash deploy.sh --rollback /root/chat-backup-<เวลา>
set -euo pipefail
APP=/opt/classkhab-play
DATA=/srv/classkhab-chat
UNIT=classkhab-play.service
DROPIN=/etc/systemd/system/$UNIT.d/chat.conf

if [[ "${1:-}" == "--rollback" ]]; then
  B=$2
  # สำรองรุ่นเก่าไม่มีโฟลเดอร์แชท ย้อนไปชุดนั้นแชทจะหาย จึงไม่ทำ
  if [[ ! -d "$B/chat" ]] && grep -q 'chat/index.mjs' "$B/server.mjs"; then
    echo "$B ไม่มีโฟลเดอร์ chat/ ไม่ย้อน (ไม่ได้แก้อะไร) · ให้ติดตั้งรุ่นเดิมด้วย deploy.sh ของรุ่นนั้นแทน"; exit 1
  fi
  cp "$B/server.mjs" $APP/server.mjs
  rm -rf $APP/chat $APP/attend.mjs
  [[ -d "$B/chat" ]] && cp -a "$B/chat" $APP/chat
  [[ -f "$B/attend.mjs" ]] && cp -a "$B/attend.mjs" $APP/attend.mjs
  if [[ -f "$B/chat.conf" ]]; then mkdir -p "$(dirname $DROPIN)"; cp -a "$B/chat.conf" $DROPIN; else rm -f $DROPIN; fi
  cp "$B/Caddyfile" /etc/caddy/Caddyfile
  [[ -f "$B/env" ]] && cp -a "$B/env" /etc/classkhab-play.env
  cp "$B/package.json" $APP/package.json
  systemctl daemon-reload && systemctl restart $UNIT && systemctl reload caddy
  echo "rolled back from $B"; exit 0
fi

REF=${1:?commit}
RAW=https://raw.githubusercontent.com/Kantaphon02122554/class-khab/$REF/chat-server
B=/root/chat-backup-$(date +%Y%m%d-%H%M%S)
mkdir -p "$B"
cp -a $APP/server.mjs $APP/package.json "$B/"
[[ -f $APP/package-lock.json ]] && cp -a $APP/package-lock.json "$B/"
cp -a /etc/caddy/Caddyfile "$B/"
cp -a /etc/classkhab-play.env "$B/env"
systemctl cat $UNIT > "$B/unit.txt"
# ของแชท (มีเมื่อเคย deploy แล้ว) เก็บไว้ให้ย้อนกลับได้โดยแชทไม่หาย
[[ -d $APP/chat ]] && cp -a $APP/chat "$B/chat"
[[ -f $APP/attend.mjs ]] && cp -a $APP/attend.mjs "$B/attend.mjs"
[[ -f $DROPIN ]] && cp -a $DROPIN "$B/chat.conf"
echo "backup: $B"
# ตั้งหลังสำรองครบ: ถ้าพังก่อนหน้านี้ยังไม่ได้แก้อะไร ไม่ต้องย้อน
trap 'echo "FAILED at line $LINENO - run: bash $0 --rollback $B"' ERR

id classkhab >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin classkhab
install -d -o classkhab -g classkhab -m 755 $DATA
install -d -o classkhab -g classkhab -m 700 $DATA/db $DATA/files
install -d -o classkhab -g classkhab -m 755 $DATA/img

# โค้ด
TMP=$(mktemp -d)
for f in server.mjs attend.mjs chat/index.mjs chat/db.mjs chat/bridge.mjs chat/secret.mjs chat/filter.mjs chat/files.mjs chat/push.mjs chat/migrate.mjs chat/khabind.mjs test/t1.mjs test/run1.mjs test/run2.mjs test/cleanup.mjs; do
  mkdir -p "$TMP/$(dirname $f)"
  curl -fsSL "$RAW/$f" -o "$TMP/$f"
done
node --check "$TMP/server.mjs"; node --check "$TMP/attend.mjs"; for f in "$TMP"/chat/*.mjs; do node --check "$f"; done
(cd $APP && npm i --omit=dev --no-audit --no-fund better-sqlite3@11)
node -e "require('$APP/node_modules/better-sqlite3')(':memory:').prepare('select 1').get()" && echo "sqlite ok"
mkdir -p $APP/chat
cp "$TMP"/chat/*.mjs $APP/chat/
mkdir -p $APP/test && cp "$TMP"/test/*.mjs $APP/test/
cp "$TMP/attend.mjs" $APP/attend.mjs
cp "$TMP/server.mjs" $APP/server.mjs
rm -rf "$TMP"

# คีย์ anon ของ Supabase (คีย์สาธารณะ ใช้เรียก chat-gate)
if ! grep -q '^SUPABASE_ANON=' /etc/classkhab-play.env; then
  ANON=$(curl -fsSL https://raw.githubusercontent.com/Kantaphon02122554/class-khab/$REF/chatws.js | grep -oE 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+' | head -1 || true)
  echo "$ANON" | cut -d. -f2 | base64 -d 2>/dev/null | grep -q '"role":"anon"' || ANON=''
  [[ -z "$ANON" ]] && ANON=$(curl -fsSL https://raw.githubusercontent.com/Kantaphon02122554/class-khab/$REF/index.html | grep -oE 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+' | head -1)
  echo "SUPABASE_ANON=$ANON" >> /etc/classkhab-play.env
fi

# systemd: ผู้ใช้คงที่ (ไฟล์แชทต้องอยู่ข้ามการรีสตาร์ต) + เขียนได้เฉพาะโฟลเดอร์แชท
mkdir -p "$(dirname $DROPIN)"
cat > $DROPIN <<EOF
[Service]
DynamicUser=no
User=classkhab
Group=classkhab
ReadWritePaths=$DATA
Environment=CHAT_DATA=$DATA
Environment=CHAT_MAP_ALL=1
EOF

# Caddy: รูปแชทเสิร์ฟตรงจากดิสก์ ไม่มีรายการไฟล์ ชื่อไฟล์สุ่มเดาไม่ได้
# แก้เฉพาะบล็อก play.classkhab.com (ย้ายไปไฟล์แยกแล้ว import) โดเมนอื่นใน Caddyfile อยู่เหมือนเดิม
CADDY=/etc/caddy/Caddyfile
SNIP=/etc/caddy/classkhab-play.caddy
cat > $SNIP <<'EOF'
play.classkhab.com {
	handle_path /chat-img/* {
		root * /srv/classkhab-chat/img
		header X-Content-Type-Options nosniff
		header Cache-Control "public, max-age=31536000, immutable"
		header Content-Security-Policy "default-src 'none'"
		@bad not path_regexp ^/[a-f0-9]{32}\.jpg$
		respond @bad 404
		file_server
	}
	handle {
		reverse_proxy 127.0.0.1:8787
	}
}
EOF
if ! grep -q "import $SNIP" $CADDY && ! grep -q 'chat-img' $CADDY; then
  NEW=$(mktemp)
  awk '
    !skip && /^[[:space:]]*(https?:\/\/)?play\.classkhab\.com(:443)?[[:space:]]*\{[[:space:]]*(#.*)?$/ { skip = 1; depth = 0 }
    skip { depth += gsub(/\{/, "{"); depth -= gsub(/\}/, "}"); if (depth <= 0) skip = 0; next }
    { print }
  ' $CADDY > "$NEW"
  if grep -vE '^[[:space:]]*#' "$NEW" | grep -q 'play\.classkhab\.com'; then
    echo "play.classkhab.com อยู่ร่วมบล็อกกับที่อื่นใน $CADDY ให้แก้ด้วยมือ แล้วเพิ่มบรรทัด: import $SNIP"; rm -f "$NEW"; false
  fi
  printf '\nimport %s\n' "$SNIP" >> "$NEW"
  caddy validate --config "$NEW" --adapter caddyfile
  cat "$NEW" > $CADDY && rm -f "$NEW"
fi
caddy validate --config $CADDY --adapter caddyfile

systemctl daemon-reload
systemctl restart $UNIT
systemctl reload caddy
sleep 2
systemctl is-active $UNIT
curl -fsS http://127.0.0.1:8787/health; echo
echo "deployed $REF"
