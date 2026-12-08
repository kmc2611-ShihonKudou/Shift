(() => {
'use strict';
const {busy, canRequest, end, request, respond, start, status, MESSAGE_LIMIT} = shiftRelayModel;

const app = document.querySelector('#app');
const identity = document.querySelector('#identity');
const switchButton = document.querySelector('#switch');
const message = document.querySelector('#message');
const key = 'shift-relay-v1';
const tomorrow = new Date();
tomorrow.setDate(tomorrow.getDate() + 1);
const dateKey = day => [day.getFullYear(), day.getMonth() + 1, day.getDate()]
  .map(part => String(part).padStart(2, '0')).join('-');
const date = dateKey(tomorrow);
const followingDay = new Date(tomorrow);
followingDay.setDate(followingDay.getDate() + 1);
const demo = {
  people:[
    {id:'S001',name:'佐藤 葵'}, {id:'S002',name:'鈴木 蓮'},
    {id:'S003',name:'田中 美咲'}, {id:'S004',name:'工藤 栞帆'}
  ],
  shifts:[
    {id:'demo-1',date,start:'10:00',end:'17:00',staff:'S004',job:'展示監視'},
    {id:'demo-2',date,start:'13:00',end:'18:00',staff:'S003',job:'受付'},
    {id:'demo-3',date,start:'17:00',end:'20:00',staff:'S001',job:'展示監視'},
    {id:'demo-4',date:dateKey(followingDay),start:'10:00',end:'17:00',staff:'S004',job:'展示監視'}
  ],
  requests:[]
};
let db = read();
let user = null;
let page = 'home';
let selected = '';
let draft = '';
let resultShift;
let returnFocus;
const positions = new Map();
let noticeTimer;
let displayedState;

function read() {
  return JSON.parse(localStorage.getItem(key)) ?? structuredClone(demo);
}

async function save(change) {
  if (!navigator.locks) throw Error('このブラウザーでは保存できません。localhost を対応ブラウザーで開いてください。');
  await navigator.locks.request(key, () => {
    const next = read();
    change(next);
    localStorage.setItem(key, JSON.stringify(next));
    db = next;
  });
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[char]);
}

const staffName = id => db.people.find(person => person.id === id)?.name ?? id;
const name = id => esc(staffName(id));
const icon = id => '<img class="icon" src="assets/' + id + '.svg" alt="">';
const button = (action, label, value = '', style = 'quiet') =>
  '<button type="button" class="' + style + '" data-action="' + action + '" data-value="' + esc(value) + '">' + label + '</button>';
const shiftOf = request => db.shifts.find(shift => shift.id === request.shift);
const sorted = () => db.shifts.slice().sort((a, b) => start(a) - start(b));
const empty = label => '<p class="muted">' + label + '</p>';

function dateLabel(shift) {
  const [year, month, day] = shift.date.split('-').map(Number);
  return (year === new Date().getFullYear() ? '' : year + '/') + month + '/' + day + ' ' +
    shift.start + '–' + (shift.end < shift.start ? '翌日 ' : '') + shift.end;
}

const row = (asset, label, style = '') => '<span class="row ' + style + '">' + icon(asset) + '<span>' + label + '</span></span>';
const timeRow = shift => row('clock', esc(dateLabel(shift)), 'time');
const jobRow = shift => shift.job ? row('work', esc(shift.job)) : '';
const details = shift => timeRow(shift) + jobRow(shift);

function card(title, asset, content, style = '') {
  return '<section class="card ' + style + '"><h2 class="row">' + icon(asset) + title + '</h2>' +
    '<div class="divider" aria-hidden="true"></div>' + content + '</section>';
}

const headings = {
  searching:['search', '代わりを探しています'],
  found:['check', '代わりが見つかりました'],
  unresolved:['search', 'まだ代わりを探しています']
};

function requestMessage(item) {
  if (!item.message) return '';
  return '<div class="request-note"><p class="note-sender">' + name(item.absent) +
    'さんから</p><p class="note-text">' + esc(item.message) + '</p></div>';
}

function absenceCard(item, now, admin = false) {
  const shift = shiftOf(item);
  const state = status(item, shift, now);
  const [asset, label] = headings[state];
  const answers = {yes:'代わります', no:'難しいです', closed:'受付終了', pending:state === 'searching' ? '未回答' : '受付終了'};
  const list = Object.entries(item.candidates).map(([id, answer]) =>
    '<li>' + name(id) + 'さん · ' + answers[answer] + '</li>').join('');
  return card('お休み連絡', 'send',
    (admin ? '<p>申請者 ' + name(item.absent) + 'さん</p>' : '') + row(asset, admin && state === 'unresolved' ? '未解決' : label, 'state ' + state) +
    details(shift) + (!admin && item.replacement ? '<p>代役：' + name(item.replacement) + 'さん</p>' : '') +
    (admin ? requestMessage(item) + (item.replacement ? '<p>代役：' + name(item.replacement) + 'さん</p>' : '') +
      '<h3>交代依頼を送ったスタッフ</h3>' + (list ? '<ul>' + list + '</ul>' : empty('候補者がいません')) : ''), 'absence-card');
}

function drawAdmin(now) {
  const staffOptions = db.people.map(person => '<option value="' + esc(person.id) + '">' + esc(person.name) + '</option>').join('');
  app.innerHTML = '<h1 tabindex="-1">シフト管理</h1><div class="admin-grid"><div class="stack">' +
    (db.requests.map(item => absenceCard(item, now, true)).join('') || empty('お休み連絡はありません')) +
    card('登録済みシフト', 'calendar', sorted().map(shift =>
      '<div class="stack admin-shift">' + details(shift) + '<p>担当：' + name(shift.staff) + 'さん</p></div>').join('') || empty('シフトはありません')) +
    '</div><div class="stack">' +
    card('シフト登録','calendar','<form id="shift-form" class="fields"><label class="full">日付<input required type="date" name="date" value="' + date +
      '"></label><label>開始時間<input required type="time" name="start"></label><label>終了時間<input required type="time" name="end"></label>' +
      '<label class="full">担当スタッフ<select name="staff" required>' + staffOptions + '</select></label>' +
      '<label class="full">担当業務（任意）<input name="job" maxlength="80"></label><button class="full">シフトを登録</button></form>') +
    card('スタッフ登録','work','<form id="staff-form" class="fields"><label>名前<input name="name" maxlength="50" required></label>' +
      '<label>ID<input name="id" maxlength="40" required></label><button class="full">スタッフを登録</button></form>') +
    '</div></div>';
}

function shiftCard(shift, action = '') {
  return '<section class="card compact-card">' + timeRow(shift) +
    '<div class="shift-footer">' + jobRow(shift) + action + '</div></section>';
}

function overlay(title, content, closeLabel = '閉じる', back = 'home', asset = '') {
  return '<dialog aria-labelledby="dialog-title"><div class="dialog-body">' +
    '<h2 id="dialog-title" tabindex="-1">' + (asset ? icon(asset) : '') + title + '</h2>' + content +
    button(back, closeLabel, '', 'quiet pill dialog-close') + '</div></dialog>';
}

function dialogContent(shifts, eligible, pending) {
  switch (page) {
    case 'choose':
      return overlay('どのシフトを休みますか？', '<div class="stack">' +
        (eligible.map(shift => shiftCard(shift, button('choose', '休む', shift.id, 'pill'))).join('') ||
          empty('休みを連絡できるシフトはありません。')) + '</div>', '戻る');
    case 'confirm': {
      const shift = eligible.find(item => item.id === selected);
      if (!shift) {
        page = 'choose';
        return dialogContent(shifts, eligible, pending);
      }
      return overlay('代わりを依頼しますか？',
        '<form id="absence-form" class="absence-form stack">' +
        shiftCard(shift, '<button type="submit" class="pill">依頼</button>') +
        '<label for="request-message">ひとこと添える（任意）</label>' +
        '<textarea id="request-message" name="message" rows="2" maxlength="' + MESSAGE_LIMIT +
        '" aria-describedby="message-help">' + esc(draft) + '</textarea>' +
        '<small id="message-help" class="muted">入力しなくても送信できます</small></form>', '戻る', 'absence');
    }
    case 'details':
      return overlay('今後のシフト', '<div class="stack">' +
        (shifts.map(shift => shiftCard(shift)).join('') || empty('今後のシフトはありません。')) + '</div>');
    case 'read': {
      const item = pending.find(item => item.id === selected);
      if (!item?.message) {
        page = 'home';
        return '';
      }
      return overlay('依頼者からのメッセージ',
        '<section class="card compact-card"><p class="note-text">' + esc(item.message) + '</p></section>',
        '閉じる', 'home', 'mail');
    }
    case 'sent':
      return overlay('お休みを連絡しました', shiftCard(resultShift, icon('done-sent')), '閉じる', 'home', 'calendar');
    case 'accepted':
      return overlay('いつもありがとうございます', shiftCard(resultShift, icon('done-yes')));
    case 'declined':
      return overlay('お返事ありがとうございます', shiftCard(resultShift,
        '<span class="declined-icon">' + icon('done-no-base') + '<span class="declined-mark">' +
        icon('done-no-mark') + '</span></span>'));
    default:
      return '';
  }
}

function carousel(group, label, cards) {
  if (cards.length < 2) return cards.join('');
  return '<section class="carousel" aria-label="' + label + '">' +
    '<div class="carousel-track" tabindex="0" data-carousel="' + group + '">' + cards.join('') + '</div>' +
    '<div class="carousel-controls">' + button('previous', '‹<span class="sr-only">前のカード</span>', group) +
    '<span class="carousel-count"></span>' + button('next', '›<span class="sr-only">次のカード</span>', group) +
    '</div></section>';
}

function updateCarousel(track) {
  const left = track.scrollLeft;
  const first = track.firstElementChild.offsetLeft;
  const index = Array.from(track.children).reduce((closest, child, current) =>
    Math.abs(child.offsetLeft - first - left) < Math.abs(track.children[closest].offsetLeft - first - left) ? current : closest, 0);
  const controls = track.nextElementSibling;
  controls.querySelector('.carousel-count').textContent = (index + 1) + ' / ' + track.children.length;
  controls.querySelector('[data-action="previous"]').disabled = index === 0;
  controls.querySelector('[data-action="next"]').disabled = index === track.children.length - 1;
  positions.set(track.dataset.carousel, index);
}

function restoreCarousels() {
  for (const track of app.querySelectorAll('.carousel-track')) {
    const index = Math.min(positions.get(track.dataset.carousel) ?? 0, track.children.length - 1);
    track.scrollLeft = track.children[index].offsetLeft - track.firstElementChild.offsetLeft;
    updateCarousel(track);
  }
}

function replacementCard(item) {
  const shift = shiftOf(item);
  const conflict = busy(db, user.id, shift);
  return card('代わりのお願い', 'relay', details(shift) +
    (conflict ? empty('同じ時間帯に別のシフトがあります。') : '') +
    '<div class="answers">' + (conflict ? '' : button('yes', '代わります', item.id, 'yes')) +
    button('no', '難しいです', item.id, 'no') + '</div>' +
    (item.message ? '<div class="message-footer">' + row('mail', 'メッセージがあります') +
      button('read', '読む', item.id, 'quiet pill') + '</div>' : ''), 'replacement-card');
}

function draw() {
  const now = Date.now();
  displayedState = timeState(now);
  switchButton.hidden = !user;
  identity.textContent = user?.type === 'person' ? staffName(user.id) : 'シフトリレー';
  if (!user) {
    app.innerHTML = '<div class="flow"><h1 tabindex="-1">誰として使いますか？</h1><div class="stack">' +
      db.people.map(person => button('person', icon('work') + esc(person.name), person.id, 'quiet choice')).join('') +
      button('admin', '管理者') + '</div></div>';
    return;
  }
  if (user.type === 'admin') {
    drawAdmin(now);
    return;
  }

  const shifts = sorted().filter(shift => shift.staff === user.id && end(shift) > now);
  const eligible = shifts.filter(shift => canRequest(db, user.id, shift, now));
  const next = shifts[0];
  const sent = db.requests.filter(item => item.absent === user.id);
  const pending = db.requests.filter(item => item.candidates[user.id] === 'pending' &&
    status(item, shiftOf(item), now) === 'searching');
  app.innerHTML = '<h1 class="sr-only" tabindex="-1">' + name(user.id) + 'のホーム</h1><div class="home-cta">' +
    button('absence', icon('paper') + '休みを連絡する', '', 'primary call') + '</div><div class="home-grid">' +
    card('次のシフト', 'calendar', next ? timeRow(next) + '<div class="shift-footer">' + jobRow(next) +
      button('details', '一覧を開く', '', 'quiet pill') + '</div>' :
      empty('今後のシフトはありません。'), 'next-card') +
    carousel('sent', 'お休み連絡', sent.map(item => absenceCard(item, now))) +
    carousel('pending', '代わりのお願い', pending.map(replacementCard)) + '</div>' +
    dialogContent(shifts, eligible, pending);
  restoreCarousels();
  const dialog = app.querySelector('dialog');
  dialog?.showModal();
  dialog?.querySelector('h2').focus({preventScroll:true});

}

function flash(text) {
  clearTimeout(noticeTimer);
  message.textContent = text;
  if (text) noticeTimer = setTimeout(() => { message.textContent = ''; }, 5000);
}

function navigate() {
  draw();
  if (app.querySelector('dialog')) return;
  if (returnFocus) {
    const trigger = Array.from(app.querySelectorAll('button[data-action]')).find(button =>
      button.dataset.action === returnFocus.action && button.dataset.value === returnFocus.value);
    returnFocus = null;
    if (trigger) {
      trigger.focus({preventScroll:true});
      return;
    }
  }
  window.scrollTo(0, 0);
  app.querySelector('h1').focus({preventScroll:true});
}

switchButton.addEventListener('click', () => {
  user = null;
  returnFocus = null;
  positions.clear();
  draft = '';
  page = 'home';
  selected = '';
  flash('');
  navigate();
});

app.addEventListener('click', async event => {
  const clicked = event.target.closest('button[data-action]');
  if (!clicked) return;
  const {action, value} = clicked.dataset;
  if (action === 'next' || action === 'previous') {
    const track = clicked.closest('.carousel').querySelector('.carousel-track');
    const index = positions.get(value) + (action === 'next' ? 1 : -1);
    const card = track.children[index];
    if (card) {
      track.scrollLeft = card.offsetLeft - track.firstElementChild.offsetLeft;
      updateCarousel(track);
    }
    return;
  }
  if (action === 'yes' || action === 'no') {
    const who = user.id;
    for (const button of clicked.closest('.answers').querySelectorAll('button')) button.disabled = true;
    try {
      await save(data => respond(data, who, value, action));
      if (user?.id !== who) return;
      resultShift = shiftOf(db.requests.find(item => item.id === value));
      page = action === 'yes' ? 'accepted' : 'declined';
      navigate();
    } catch (error) {
      db = read();
      navigate();
      flash(error.message);
    }
    return;
  }
  if (page === 'home' && ['absence', 'details', 'read'].includes(action)) returnFocus = {action, value};
  if (action === 'home' || (action === 'absence' && page === 'home')) draft = '';
  if (action === 'person' || action === 'admin') user = {type:action,id:value};
  page = ({absence:'choose', choose:'confirm', details:'details', read:'read'})[action] ?? 'home';
  selected = value;
  flash('');
  navigate();
});

app.addEventListener('cancel', event => {
  if (!(event.target instanceof HTMLDialogElement)) return;
  event.preventDefault();
  event.target.querySelector('.dialog-close').click();
}, true);

app.addEventListener('scroll', event => {
  if (event.target.matches?.('.carousel-track')) updateCarousel(event.target);
}, true);

app.addEventListener('input', event => {
  if (event.target.id === 'request-message') draft = event.target.value;
});

app.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  const submit = form.querySelector('button');
  submit.disabled = true;
  try {
    if (form.id === 'absence-form') {
      const {id: who} = user;
      const shift = selected;
      await save(db => request(db, who, shift, {message: data.message}));
      if (user?.id === who && selected === shift && ['confirm', 'choose'].includes(page)) {
        page = 'sent';
        resultShift = db.shifts.find(item => item.id === shift);
        selected = '';
        draft = '';
        navigate();
      }
    } else if (form.id === 'staff-form') {
      const id = data.id.trim();
      const name = data.name.trim();
      if (!id || !name) throw Error('名前とIDを入力してください。');
      if (['__proto__','constructor','prototype'].includes(id)) throw Error('別のスタッフIDを入力してください。');
      await save(db => {
        if (db.people.some(person => person.id === id)) throw Error('このIDはすでに登録されています。');
        db.people.push({id,name});
      });
      draw();
      flash('スタッフを登録しました。');
    } else if (form.id === 'shift-form') {
      const shift = {...data,job:data.job.trim(),id:crypto.randomUUID()};
      if (shift.start === shift.end) throw Error('開始時間と終了時間を変えてください。');
      await save(db => {
        if (busy(db, shift.staff, shift)) throw Error('このスタッフは同じ時間帯に別のシフトがあります。');
        db.shifts.push(shift);
      });
      draw();
      flash('シフトを登録しました。');
    }
  } catch (error) {
    flash(error.message);
  } finally {
    submit.disabled = false;
  }
});

function refresh() {
  const drafts = [...app.querySelectorAll('.fields')].map(form => [form.id, [...new FormData(form)]]);
  const active = document.activeElement;
  const editingMessage = active?.id === 'request-message';
  const selection = editingMessage ? [active.selectionStart, active.selectionEnd] : null;
  draw();
  if (editingMessage) {
    const replacement = document.getElementById(active.id);
    replacement?.focus({preventScroll: true});
    if (selection) replacement?.setSelectionRange(...selection);
  }
  for (const [id, fields] of drafts) {
    const form = document.getElementById(id);
    if (!form) continue;
    for (const [field, value] of fields) form.elements.namedItem(field).value = value;
  }
}

function timeState(now) {
  return JSON.stringify([
    db.shifts.map(shift => [start(shift) > now, end(shift) > now]),
    db.requests.map(item => status(item, shiftOf(item), now))
  ]);
}

window.addEventListener('storage', event => {
  if (event.key === key || event.key === null) {
    db = read();
    refresh();
  }
});
setInterval(() => {
  if (user && displayedState !== timeState(Date.now())) refresh();
}, 5000);
draw();
})();
