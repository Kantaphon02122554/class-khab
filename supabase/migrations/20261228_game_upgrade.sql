-- ปุ่ม "ย้อนการแก้ล่าสุด" ของช่างเกม (เกมบนหน้าจอ)
alter table public.games add column if not exists prev_code text;

-- บันทึกโค้ดใหม่: เก็บรุ่นก่อนไว้ย้อนได้ 1 ขั้น (อย่างอื่นเหมือนเดิม)
create or replace function public.game_set_code(p_id uuid, p_code text, p_last_in int)
returns boolean language plpgsql security definer set search_path = public as $$
declare was text;
begin
  select status into was from games where id = p_id for update;
  update games set prev_code = nullif(code, ''), code = p_code, code_rev = code_rev + 1, last_in_tokens = p_last_in, updated_at = now(),
    status = case when status = 'published' then 'draft' else status end
  where id = p_id;
  return was = 'published';
end $$;

-- ย้อน 1 ขั้น: คืน null ถ้าไม่มีรุ่นก่อน
create or replace function public.game_undo(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g record;
begin
  select status, prev_code into g from games where id = p_id for update;
  if g.prev_code is null then return null; end if;
  update games set code = g.prev_code, prev_code = null, code_rev = code_rev + 1, updated_at = now(),
    status = case when status = 'published' then 'draft' else status end
  where id = p_id;
  return jsonb_build_object('code', g.prev_code, 'unpublished', g.status = 'published');
end $$;

revoke all on function public.game_set_code(uuid, text, int) from public, anon, authenticated;
revoke all on function public.game_undo(uuid) from public, anon, authenticated;
grant execute on function public.game_set_code(uuid, text, int) to service_role;
grant execute on function public.game_undo(uuid) to service_role;
