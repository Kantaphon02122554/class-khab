import { verifyStudentToken } from './token.ts';
export async function studentOf(db, sidToken, classId) {
  const id = await verifyStudentToken(sidToken);
  if (!id) return null;
  const { data } = await db.from('students').select('class_id').eq('student_id', id).maybeSingle();
  return data && data.class_id === classId ? id : null;
}
