// ไฟล์เอกสารในแชท (ช่วงที่ 2) · ช่วงที่ 1 ยังปิดไว้
import { join } from 'node:path';
import { FILE_DIR } from './db.mjs';

export const present = (m) => ({ name: m.name, bytes: m.bytes, gone: !!m.gone });
export const pathOf = (m) => join(FILE_DIR, m.id);
const off = (res) => { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"ok":false,"error":"off"}'); };
export async function upload(req, res) { off(res); }
export async function ticket(req, res) { off(res); }
export async function download(req, res) { off(res); }
export async function storage() { return {}; }
