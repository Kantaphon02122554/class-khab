import test from 'node:test';
import assert from 'node:assert/strict';
import { load, tables } from '../_shared/testkit.ts';
import { signToken } from '../_shared/token.ts';

const call = await load(new URL('./index.ts', import.meta.url));
const nextWeekday = () => { const d = new Date(Date.now() + 7 * 3_600_000 + 86_400_000); while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

test('ขอสอนแทนได้เฉพาะห้องที่มีสอน (รวมห้องแยกกลุ่ม) · ครูที่ยังไม่มีตารางไม่ถูกตรวจ', async () => {
  tables.teachers = [
    { code_id: 'AB12', name: 'ครูทดสอบ', schedule: [{ day: 1, period: 1, class: 'ม.4/2(JAP)' }] },
    { code_id: 'CD34', name: 'ครูใหม่', schedule: [] },
  ];
  tables.classes = [{ id: 'ม.4/2' }, { id: 'ม.1/1' }];
  const day = nextWeekday();
  const make = async (tid: string, room: string, period: number) => call({ action: 'create', ttoken: await signToken('T:' + tid), day, period, room });
  assert.equal((await make('AB12', 'ม.1/1', 8)).error, 'not_your_room');
  assert.equal((await make('AB12', 'ม.4/2', 9)).ok, true);
  assert.equal((await make('CD34', 'ม.1/1', 10)).ok, true);
});
