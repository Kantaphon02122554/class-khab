// กติกาคลังชีทกลาง (ฟังก์ชันล้วน ทดสอบด้วย node --test)
export const SUBJECTS = ['ภาษาไทย', 'คณิตศาสตร์', 'ฟิสิกส์', 'เคมี', 'ชีววิทยา', 'วิทยาศาสตร์', 'สังคมศึกษา', 'ประวัติศาสตร์', 'ภาษาอังกฤษ', 'ภาษาต่างประเทศอื่น', 'เทคโนโลยี/คอมพิวเตอร์', 'สุขศึกษา/พลศึกษา', 'ศิลปะ', 'การงานอาชีพ', 'เตรียมสอบเข้ามหาวิทยาลัย', 'อื่นๆ'];
// เว็บฝากไฟล์/บทเรียนที่อนุญาต (ชุดเดียวกับคลังชีทรายห้อง) ลิงก์อย่างเดียว ไม่เก็บไฟล์ในระบบ
export const LINK_HOSTS = ['drive.google.com', 'docs.google.com', 'sites.google.com', 'youtube.com', 'youtu.be', 'canva.com', 'notion.so', 'notion.site', 'quizlet.com', 'wordwall.net', 'niets.or.th', 'mytcas.com'];

export function okLink(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 300) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    return LINK_HOSTS.some((x) => h === x || h.endsWith('.' + x)) && u.href.length <= 300 ? u.href : null;
  } catch {
    return null;
  }
}
