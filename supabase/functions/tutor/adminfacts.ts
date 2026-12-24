// ผลจาก RPC หน้าแอดมินก่อนส่งให้ AI: สร้างวัตถุใหม่ทีละช่อง เอาเฉพาะตัวเลขรวม
// ห้ามมีรหัสห้อง ชื่อ เลขประจำตัว ข้อความ error หรือข้อความอิสระใดๆ หลุดไป (ไม่พึ่ง Deno ทดสอบด้วย node ได้)

// deno-lint-ignore no-explicit-any
type J = any;
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const len = (v: unknown) => (Array.isArray(v) ? v.length : null);
const list = (v: unknown): J[] => (Array.isArray(v) ? v : []);
const sum = (v: unknown, k: string) => list(v).reduce((a, x) => a + (num(x?.[k]) ?? 0), 0);
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const byDay = (v: unknown, keys: string[]) => list(v).slice(-30).map((x) => ({ day: day(x?.day), ...Object.fromEntries(keys.map((k) => [k, num(x?.[k])])) }));
const minutesAgo = (v: unknown, now: number) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Math.max(0, Math.round((now - Date.parse(v)) / 60_000)) : null);

export function healthFacts(h: J, now = Date.now()) {
  const c = h?.cron ?? {}, nf = h?.notify ?? {}, ct = h?.content ?? {};
  return {
    notify_job_active: c.job?.active === true,
    notify_job_minutes_since_run: minutesAgo(c.last_run?.start, now),
    notify_job_last_run_ok: c.last_run ? c.last_run.status === 'succeeded' : null,
    notify_job_runs_60m: num(c.runs_60m), notify_job_failed_24h: num(c.failed_24h),
    http_ok_60m: num(h?.http?.ok_60m), http_bad_60m: num(h?.http?.bad_60m),
    minutes_since_last_notification: minutesAgo(nf.last_sent, now),
    notifications_24h: num(nf.sent_24h), notification_devices_24h: num(nf.devices_24h), notifications_by_day: byDay(nf.by_day, ['n']),
    push_devices_total: num(h?.push?.total), push_devices_new_24h: num(h?.push?.new_24h), line_users: num(h?.line_users),
    classes: num(ct.classes), schedule_items: num(ct.items),
    classes_without_schedule: len(ct.classes_no_schedule), classes_without_password: len(ct.classes_no_password),
    announcements_7d: num(ct.announcements_7d), events_upcoming: num(ct.events_upcoming), holidays_upcoming: num(ct.holidays_upcoming),
  };
}

export function statsFacts(s: J) {
  const l = s?.logins ?? {};
  return {
    visitors_by_day: byDay(s?.visits, ['n', 'teachers']),
    visitors_today_with_a_class: sum(s?.today_by_class, 'n'),
    new_push_devices_by_day: byDay(s?.push_new, ['n']),
    push_devices_total: num(s?.push_total),
    logins: Object.fromEntries(['students', 'teachers', 'new_today', 'new_7', 'seeded', 'students_all', 'teachers_all'].map((k) => [k, num(l[k])])),
  };
}

export function gapFacts(g: J) {
  const u = g?.unlinked_ndlp ?? {};
  return {
    ...Object.fromEntries(['total', 'logged_in', 'never', 'never_with_ndlp', 'never_no_ndlp', 'stuck_otp', 'link_requests_pending'].map((k) => [k, num(g?.[k])])),
    unlinked_ndlp_hits: { total: num(u.total), last24h: num(u.last24h), last7d: num(u.last7d) },
  };
}

export function roomFacts(rows: J, now = Date.now()) {
  const r = list(rows), count = (f: (x: J) => boolean) => r.filter(f).length;
  return {
    rooms: r.length, push_devices: sum(r, 'push'), line_users: sum(r, 'line'), announcements_7d: sum(r, 'ann_7d'),
    rooms_without_push_device: count((x) => !num(x?.push)),
    rooms_without_schedule: count((x) => !num(x?.items)),
    rooms_without_password: count((x) => x?.has_pw !== true),
    rooms_not_notified_7d: count((x) => !(Date.parse(x?.last_notified ?? '') > now - 7 * 86_400_000)),
  };
}

const ROLES = ['student', 'teacher', 'admin', 'moderation', 'game'];
export function budgetFacts(month: string, total: unknown, rows: J, cap: (role: string) => number) {
  return {
    month, total_usd: (num(total) ?? 0) / 1e6,
    roles: ROLES.map((role) => {
      const used = num(list(rows).find((x) => x?.role === role)?.micro_usd) ?? 0, c = role === 'game' ? 0 : cap(role);
      return { role, used_usd: used / 1e6, cap_usd: role === 'game' ? null : c / 1e6, used_pct: c > 0 ? Math.round(used / c * 100) : null };
    }),
  };
}
