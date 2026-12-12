const shiftRelayModel = (() => {
'use strict';
const MESSAGE_LIMIT = 120;
const start = shift => new Date(shift.date + 'T' + shift.start).getTime();

function end(shift) {
  const date = new Date(shift.date + 'T' + shift.end);
  if (shift.end < shift.start) date.setDate(date.getDate() + 1);
  return date.getTime();
}

const overlaps = (a, b) => start(a) < end(b) && start(b) < end(a);

function busy(db, person, shift) {
  return db.shifts.some(other => other.id !== shift.id && other.staff === person && overlaps(other, shift));
}

function canRequest(db, who, shift, now = Date.now()) {
  return shift?.staff === who && start(shift) > now &&
    !db.requests.some(request => request.shift === shift.id && !request.replacement);
}

function request(db, who, shiftId, {message = '', now = Date.now()} = {}) {
  const shift = db.shifts.find(item => item.id === shiftId);
  if (!canRequest(db, who, shift, now)) throw Error('このシフトの休み連絡は送信できません。');

  const note = message.trim();
  if (note.length > MESSAGE_LIMIT) throw Error('ひとことは120文字以内で入力してください。');

  const candidates = Object.fromEntries(db.people
    .filter(person => person.id !== who && !busy(db, person.id, shift))
    .map(person => [person.id, 'pending']));
  db.requests.unshift({id:crypto.randomUUID(), shift:shiftId, absent:who, candidates, created:now, replacement:null, ...(note ? {message:note} : {})});
}

function status(request, shift, now = Date.now()) {
  if (request.replacement) return 'found';
  if (now >= end(shift) || !Object.values(request.candidates).includes('pending')) return 'unresolved';
  return 'searching';
}

function respond(db, who, id, answer, now = Date.now()) {
  if (answer !== 'yes' && answer !== 'no') throw Error('回答を選択してください。');
  const request = db.requests.find(item => item.id === id);
  const shift = db.shifts.find(item => item.id === request?.shift);
  if (!request || !shift || status(request, shift, now) !== 'searching' ||
      request.candidates[who] !== 'pending') {
    throw Error('この交代依頼の受付は終了しました。');
  }
  if (answer === 'yes' && busy(db, who, shift)) throw Error('同じ時間帯に別のシフトがあります。');

  request.candidates[who] = answer === 'no' ? 'declined' : answer;
  if (answer === 'yes') {
    request.replacement = who;
    shift.staff = who;
    for (const id of Object.keys(request.candidates)) {
      if (request.candidates[id] === 'pending') request.candidates[id] = 'closed';
    }
  }
}

return {busy, canRequest, end, request, respond, start, status, MESSAGE_LIMIT};
})();
