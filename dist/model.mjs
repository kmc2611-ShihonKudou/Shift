export const WAIT_MS = 5 * 60 * 1000;
export const start = s => new Date(s.date + 'T' + s.start).getTime();
export const end = s => new Date(s.date + 'T' + s.end).getTime() + (s.end < s.start ? 86400000 : 0);
export const overlaps = (a,b) => start(a) < end(b) && start(b) < end(a);
export function busy(db, person, shift) {
  return db.shifts.some(s => s.id !== shift.id && s.staff === person && overlaps(s,shift));
}
export function request(db, who, shiftId, now = Date.now()) {
  const shift = db.shifts.find(s => s.id === shiftId);
  if (!shift || shift.staff !== who || end(shift) <= now || db.requests.some(r => r.shift === shiftId && !r.replacement)) {
    throw Error('このシフトの欠勤申請は送信できません。');
  }
  const candidates = {};
  for (const person of db.people) {
    if (person.id !== who && !busy(db, person.id, shift)) candidates[person.id] = 'pending';
  }
  db.requests.unshift({id:crypto.randomUUID(), shift:shiftId, absent:who, candidates, created:now, replacement:null});
}
export function respond(db, who, id, answer, now = Date.now()) {
  const r = db.requests.find(r => r.id === id);
  const shift = db.shifts.find(s => s.id === r?.shift);
  if (!r || r.replacement || r.candidates[who] !== 'pending' || now >= end(shift)) {
    throw Error('この交代依頼の受付は終了しました。');
  }
  if (answer === 'yes' && busy(db, who, shift)) throw Error('同じ時間帯に別のシフトがあります。');
  r.candidates[who] = answer;
  if (answer === 'yes') {
    r.replacement = who;
    shift.staff = who;
  }
}
export function status(r, shift, now = Date.now()) {
  if (r.replacement) return 'filled';
  if (now >= end(shift) || now - r.created >= WAIT_MS || !Object.values(r.candidates).includes('pending')) return 'unfilled';
  return 'searching';
}
