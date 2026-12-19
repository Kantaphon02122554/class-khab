export const STRIKE_LIMIT = 3;
export const STRIKE_WINDOW_MS = 30 * 60_000;
export const banHoursFor = (prevBans) => Math.min(168, 24 * 2 ** Math.max(0, prevBans));
export function nextStrike(row, now) {
  const bans = row?.bans ?? 0;
  const inWindow = !!row && now - new Date(row.first_at).getTime() <= STRIKE_WINDOW_MS && row.hits > 0;
  const hits = inWindow ? row.hits + 1 : 1;
  const first_at = inWindow ? row.first_at : new Date(now).toISOString();
  if (hits >= STRIKE_LIMIT) {
    return { hits: 0, first_at: new Date(now).toISOString(), bans: bans + 1, ban: true, hours: banHoursFor(bans), left: 0 };
  }
  return { hits, first_at, bans, ban: false, hours: 0, left: STRIKE_LIMIT - hits };
}
export async function recordStrike(db, classId, poster) {
  const { data: row } = await db.from('chat_strikes').select('hits, first_at, bans').eq('class_id', classId).eq('poster', poster).maybeSingle();
  const now = Date.now();
  const r = nextStrike(row ?? null, now);
  await db.from('chat_strikes').upsert({ class_id: classId, poster, hits: r.hits, first_at: r.first_at, bans: r.bans, updated_at: new Date(now).toISOString() }, { onConflict: 'class_id,poster' });
  if (r.ban) {
    await db.from('chat_bans').upsert({ class_id: classId, poster, until: new Date(now + r.hours * 3_600_000).toISOString() }, { onConflict: 'class_id,poster' });
  }
  return { ban: r.ban, hours: r.hours, left: r.left };
}
