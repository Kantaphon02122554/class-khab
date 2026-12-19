import { createHmac } from 'node:crypto';
import WebSocket from 'ws';
const S = process.env.CHAT_SECRET, URL = process.env.URL || 'ws://127.0.0.1:8787/chat', ORIGIN = 'https://classkhab.com';
const b64 = (s) => Buffer.from(s).toString('base64url');
export const tk = (p, secs = 120) => { const body = b64(JSON.stringify({ ...p, e: Math.floor(Date.now() / 1000) + secs })); return body + '.' + createHmac('sha256', S).update(body).digest('base64url'); };
export function client(p) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(URL, { origin: ORIGIN });
    const c = { ws, q: 0, wait: new Map(), push: [], hello: null };
    c.req = (m) => new Promise((r) => { const q = ++c.q; c.wait.set(q, r); ws.send(JSON.stringify({ ...m, q })); });
    ws.on('message', (raw) => { const d = JSON.parse(raw); if (d.t === 'hello') { c.hello = d; res(c); } else if (d.t === 'r') { c.wait.get(d.q)?.(d); c.wait.delete(d.q); } else c.push.push(d); });
    ws.on('open', () => ws.send(JSON.stringify({ t: 'auth', ticket: tk(p) })));
    ws.on('close', (code, why) => rej(new Error('closed ' + code + ' ' + why)));
    ws.on('error', rej);
  });
}
