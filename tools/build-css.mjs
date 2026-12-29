// สร้าง tailwind-index.css จากคลาสที่ใช้ใน index.html และ chatws.js · รันใหม่ทุกครั้งที่เพิ่มคลาส Tailwind:
//   node tools/build-css.mjs
// ใช้ Chrome ในเครื่องรันคอมไพเลอร์ Tailwind รุ่นเดียวกับที่เว็บเคยใช้ (3.4.17) ไม่ต้องติดตั้งอะไรเพิ่ม
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const config = { theme: { extend: { fontFamily: { sans: ['Sarabun', 'Inter', 'sans-serif'] } } } };
const source = ['index.html', 'chatws.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n')
  .replace(/<link href="tailwind-index\.css[^>]*>/, '');
// ตัดข้อความเป็นชิ้นสองแบบแล้วรวมกัน ชิ้นที่ไม่ใช่ชื่อคลาส Tailwind จะข้ามเอง
const tokens = [...new Set([...source.split(/[\s"'`<>]+/), ...source.split(/[\s"'`<>=;,{}]+/)])].filter((t) => t && t.length < 90);

const page = `<!DOCTYPE html><html><head><script src="https://cdn.tailwindcss.com/3.4.17"></script><script>tailwind.config=${JSON.stringify(config)}</script></head><body><div id="all"></div></body></html>`;
const srv = http.createServer((q, s) => { s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); s.end(page); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const profile = fs.mkdtempSync(path.join(process.env.CK_TMP ?? os.tmpdir(), 'ck-css-'));
const chrome = spawn(CHROME, ['--headless=new', '--user-data-dir=' + profile, '--remote-debugging-port=0', 'about:blank']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stop = async () => { chrome.kill(); srv.close(); await sleep(800); try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome ยังถือไฟล์อยู่ */ } };
try {
  let port;
  for (let i = 0; i < 80 && !port; i++) { await sleep(250); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* ยังไม่พร้อม */ } }
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = {};
  ws.onmessage = (e) => { const m = JSON.parse(e.data); wait[m.id]?.(m.result); };
  const cmd = (method, params = {}) => new Promise((r) => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => (await cmd('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  await cmd('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/` });
  await sleep(4000);
  await js(`document.getElementById('all').className = ${JSON.stringify(tokens.join(' '))}; 1`);
  let css = '';
  for (let i = 0, same = 0; i < 40 && same < 4; i++) {
    await sleep(500);
    const now = await js(`[...document.querySelectorAll('style')].map((s) => s.textContent).filter((t) => t.includes('--tw-')).join('\\n')`);
    same = now && now === css ? same + 1 : 0; css = now;
  }
  if (!css.includes('.flex') || css.length < 10_000) throw new Error('คอมไพล์ไม่สำเร็จ (ต่ออินเทอร์เน็ตอยู่ไหม)');
  const out = '/* สร้างโดย tools/build-css.mjs ห้ามแก้มือ */\n' + css.replace(/\n\s+/g, '\n').replace(/\n+/g, '\n') + '\n';
  fs.writeFileSync(path.join(ROOT, 'tailwind-index.css'), out);
  const v = createHash('sha256').update(out).digest('hex').slice(0, 8);
  const html = path.join(ROOT, 'index.html');
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace(/tailwind-index\.css(\?v=[0-9a-f]*)?"/, `tailwind-index.css?v=${v}"`));
  console.log('tailwind-index.css', Math.round(out.length / 1024), 'KB · v', v, '· ชิ้นคำที่ตรวจ', tokens.length);
} finally { await stop(); }
