-- เพลงในโซเชียล (ปันขอ 19 ธ.ค. 2569): นักเรียนแชร์ลิงก์ YouTube แล้วเพื่อนเปิดฟังผ่านตัวเล่นของ YouTube
-- ไม่เก็บไฟล์เสียง เก็บแค่รหัสคลิป YouTube 11 ตัว ในตาราง social_clips เดิม แยกด้วยคอลัมน์ kind
-- ใช้ตารางเดิมเพื่อให้ระบบรายงาน (social_clip_reports) และหน้าแอดมิน (ซ่อน/ลบคลิป) ใช้กับเพลงได้ทันที
alter table public.social_clips add column if not exists kind text not null default 'clip';
alter table public.social_clips add constraint social_clips_kind_check check (kind in ('clip', 'song'));
alter table public.social_clips add constraint social_clips_song_yt_check check (kind <> 'song' or src = 'yt');
-- อารมณ์เพลง (ไม่บังคับ) ใช้กรองแบบชิปในหน้าเพลง: ชิล อ่านหนังสือ เศร้า สนุก ออกกำลัง รัก
alter table public.social_clips add column if not exists mood text;
alter table public.social_clips add constraint social_clips_mood_check check (mood is null or (kind = 'song' and mood in ('chill', 'focus', 'sad', 'party', 'workout', 'love')));

-- เพลงเดียวกันแชร์เป็นทั้ง Reels และเพลงได้ (แต่ไม่ซ้ำในหมวดเดียวกัน)
drop index if exists public.social_clips_room_src_vid_uq;
create unique index if not exists social_clips_room_kind_src_vid_uq on public.social_clips (class_id, kind, src, yt_id);

-- หน้า Reels และหน้าเพลงดึงรายการล่าสุดของแต่ละหมวด
create index if not exists social_clips_kind_feed_idx on public.social_clips (kind, id desc) where hidden = false;
