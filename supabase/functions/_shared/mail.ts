// ส่งอีเมลผ่าน Brevo (ฟรี 300 ฉบับ/วัน) ตั้ง secrets: BREVO_API_KEY และ MAIL_FROM (อีเมลผู้ส่งที่ยืนยันใน Brevo แล้ว)
// เปลี่ยนผู้ให้บริการได้โดยแก้ไฟล์นี้ไฟล์เดียว
export async function sendMail(to: string, subject: string, text: string, html: string): Promise<boolean> {
  const key = Deno.env.get('BREVO_API_KEY'), from = Deno.env.get('MAIL_FROM');
  if (!key || !from) { console.error('mail: missing BREVO_API_KEY/MAIL_FROM'); return false; }
  // Brevo ตอบ 5xx ชั่วคราวได้บ่อย (503/520) จึงลองซ้ำสูงสุด 3 ครั้ง (รอ 0.7 วิ แล้ว 1.5 วิ) · 4xx = คำขอผิด/โควตา ไม่ลองซ้ำ
  const body = JSON.stringify({ sender: { name: 'ClassKhab', email: from }, to: [{ email: to }], subject, textContent: text, htmlContent: html });
  const waits = [700, 1500];
  for (let i = 0; i <= waits.length; i++) {
    let retry = true;
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
        body,
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return true;
      console.error('mail failed', res.status, 'try', i + 1, (await res.text()).slice(0, 200));
      retry = res.status >= 500 || res.status === 429;
    } catch (e) {
      console.error('mail error', 'try', i + 1, String(e).slice(0, 150));
    }
    if (!retry || i === waits.length) return false;
    await new Promise((r) => setTimeout(r, waits[i]));
  }
  return false;
}
