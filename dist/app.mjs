(() => {
'use strict';
const {busy, canRequest, end, request, respond, start, status, MESSAGE_LIMIT} = shiftRelayModel;

const stage = document.querySelector('.figma-stage');
const canvas = stage.querySelector('.figma-canvas');
function fitCanvas() {
  const scale = Math.min(stage.clientWidth / canvas.offsetWidth, 1);
  document.documentElement.style.setProperty('--figma-scale', scale);
  // Transforms leave the original layout height in place.
  stage.style.height = canvas.getBoundingClientRect().height + 'px';
}
const layoutObserver = new ResizeObserver(fitCanvas);
layoutObserver.observe(canvas);
layoutObserver.observe(stage);
window.addEventListener('resize', fitCanvas);
fitCanvas();

// Native modal dialogs are painted in the top layer, outside the canvas transform.
const viewport = window.visualViewport;
function updateVisibleHeight() {
  if (viewport.scale !== 1) return; // Preserve pinch zoom.
  document.documentElement.style.setProperty('--visible-height', viewport.height + 'px');
  document.documentElement.style.setProperty('--visible-top', viewport.offsetTop + 'px');
}
if (viewport) {
  updateVisibleHeight();
  viewport.addEventListener('resize', updateVisibleHeight);
  viewport.addEventListener('scroll', updateVisibleHeight);
  window.addEventListener('pageshow', updateVisibleHeight);
}

const app = document.querySelector('#app');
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
let list = '';
let index = 0;
let choiceIndex = 0;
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
function nextStaffId(people) {
  const used = new Set(people.map(person => person.id));
  let number = 1;
  while (true) {
    const id = 'S' + String(number++).padStart(3, '0');
    if (!used.has(id)) return id;
  }
}

const staffLabel = person => db.people.some(other => other.id !== person.id && other.name === person.name)
  ? person.name + '（' + person.id + '）' : person.name;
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
    shift.start + '-' + (shift.end < shift.start ? '翌日 ' : '') + shift.end;
}

const row = (asset, label, style = '') => '<span class="row ' + style + '">' + icon(asset) + '<span>' + label + '</span></span>';
const timeRow = shift => row('clock', esc(dateLabel(shift)), 'time');
const jobRow = shift => shift.job ? row('work', esc(shift.job), 'job') : '';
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
  const answers = {yes:'代わります', no:'難しいです', declined:'難しいです', closed:'受付終了', pending:state === 'searching' ? '未回答' : '受付終了'};
  const list = Object.entries(item.candidates).map(([id, answer]) =>
    '<li>' + name(id) + 'さん · ' + answers[answer] + '</li>').join('');
  return card('お休み連絡', 'send',
    (admin ? '<p>申請者 ' + name(item.absent) + 'さん</p>' : '') + row(asset, admin && state === 'unresolved' ? '未解決' : label, 'state ' + state) +
    details(shift) + (!admin && item.replacement ? '<p>代役：' + name(item.replacement) + 'さん</p>' : '') +
    (admin ? requestMessage(item) + (item.replacement ? '<p>代役：' + name(item.replacement) + 'さん</p>' : '') +
      '<h3>交代依頼を送ったスタッフ</h3>' + (list ? '<ul>' + list + '</ul>' : empty('候補者がいません')) : ''), 'absence-card');
}

function drawAdmin(now) {
  const staffOptions = db.people.map(person => '<option value="' + esc(person.id) + '">' + esc(staffLabel(person)) + '</option>').join('');
  app.innerHTML = '<h1 tabindex="-1">シフト管理</h1><div class="admin-grid"><div class="stack">' +
    (db.requests.map(item => absenceCard(item, now, true)).join('') || empty('お休み連絡はありません')) +
    card('登録済みシフト', 'calendar', sorted().map(shift =>
      '<div class="stack admin-shift">' + details(shift) + '<p>担当：' + name(shift.staff) + 'さん</p></div>').join('') || empty('シフトはありません')) +
    '</div><div class="stack">' +
    card('シフト登録','calendar','<form id="shift-form" class="fields"><label class="full">日付<input required type="date" name="date" value="' + date +
      '"></label><label>開始時間<input required type="time" name="start"></label><label>終了時間<input required type="time" name="end"></label>' +
      '<label class="full">担当スタッフ<select name="staff" required>' + staffOptions + '</select></label>' +
      '<label class="full">担当業務（任意）<input name="job" maxlength="80"></label><button class="full">シフトを登録</button></form>') +
    card('スタッフ登録','work','<form id="staff-form" class="fields"><label class="full">名前<input name="name" maxlength="50" required></label>' +
      '<button class="full">スタッフを登録</button></form>') +
    '</div></div>';
}

function shiftCard(shift, action = '') {
  return '<section class="card">' + timeRow(shift) +
    '<div class="shift-footer">' + jobRow(shift) + action + '</div></section>';
}

function modalFooter(back, label, lastChoice) {
  const close = button(back, label, '', 'quiet pill dialog-close');
  if (!lastChoice) return close;
  const step = (target, name, arrow) =>
    '<button type="button" class="choice-step" data-action="choice-page" data-value="' + target +
    '" aria-label="' + name + '"' + (target < 0 || target > lastChoice ? ' disabled' : '') +
    '>' + arrow + '</button>';
  return '<nav class="choice-steps" aria-label="シフトの選択">' +
    step(choiceIndex - 1, '前のシフト', '‹') + close + step(choiceIndex + 1, '次のシフト', '›') + '</nav>';
}

function overlay(title, content, closeLabel = '閉じる', back = 'home', asset = '', lastChoice = 0) {
  return '<dialog class="' + page + '" aria-labelledby="dialog-title"><div class="dialog-body">' +
    '<h2 id="dialog-title" tabindex="-1">' + (asset ? icon(asset) : '') + title + '</h2>' + content +
    modalFooter(back, closeLabel, lastChoice) + '</div></dialog>';
}

function dialogContent(shifts, eligible, pending) {
  switch (page) {
    case 'choose': {
      const last = Math.max(0, eligible.length - 1);
      choiceIndex = Math.min(choiceIndex, last);
      const shift = eligible[choiceIndex];
      const content = shift ? shiftCard(shift, button('choose', '休む', shift.id, 'pill')) :
        '<div class="card empty-choice">' + empty('休みを連絡できるシフトはありません。') + '</div>';
      return overlay('どのシフトを休みますか？', content, '戻る', 'home', '', last);
    }
    case 'confirm':
    case 'compose': {
      const shift = eligible.find(item => item.id === selected);
      if (!shift) {
        page = 'choose';
        return dialogContent(shifts, eligible, pending);
      }
      if (page === 'confirm') {
        return overlay('代わりを依頼しますか？',
          shiftCard(shift, button('compose', '依頼', '', 'pill')), '戻る', 'absence');
      }
      return overlay('メッセージを書きます（任意）',
        '<form id="absence-form" class="card absence-form">' +
        '<label class="row" for="request-message">' + icon('edit') +
        '<textarea id="request-message" name="message" rows="2" maxlength="' + MESSAGE_LIMIT +
        '" aria-labelledby="dialog-title" placeholder="ここにメッセージを記入...">' + esc(draft) +
        '</textarea></label><button type="submit" class="pill">送信</button></form>', '戻る', 'confirm');
    }
    case 'read': {
      const item = pending.find(item => item.id === selected);
      if (!item?.message) {
        page = 'home';
        return '';
      }
      return overlay('依頼者からのメッセージ',
        '<section class="card"><p class="note-text">' + esc(item.message) + '</p></section>',
        '閉じる', 'home', 'mail');
    }
    case 'sent':
      return overlay('お休みを連絡しました', shiftCard(resultShift, icon('done-sent')), '閉じる', 'home', 'calendar-small');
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

function pager(current, last) {
  const control = (label, target, disabled) =>
    '<button class="quiet pill" data-action="list-page" data-value="' + target + '"' +
    (disabled ? ' disabled' : '') + '>' + label + '</button>';
  return '<nav class="pager">' + button('home', '閉じる', '', 'quiet pill') +
    control('戻る', current - 1, current === 0) + control('次へ', current + 1, current === last) + '</nav>';
}

function replacementContent(item) {
  const shift = shiftOf(item);
  const conflict = busy(db, user.id, shift);
  return details(shift) +
    '<div class="message-footer">' + (item.message ? row('mail', 'メッセージがあります') +
      button('read', '読む', item.id, 'quiet pill') : '') + '</div>' +
    '<div class="answers">' + button('no', '難しいです', item.id, 'no') +
    (conflict ? empty('同じ時間に勤務予定です。') : button('yes', '代わります', item.id, 'yes')) + '</div>';
}

function dashboard(groups) {
  if (list) {
    const {title, asset, items, size, render} = groups[list];
    const last = Math.max(0, Math.ceil(items.length / size) - 1);
    index = Math.min(index, last);
    const cards = items.slice(index * size, (index + 1) * size)
      .map(item => '<section class="card">' + render(item) + '</section>').join('');
    return '<div class="list ' + list + '"><h1 class="row" tabindex="-1">' + icon(asset) + title +
      '一覧</h1><div class="cards">' + (cards || empty(title + 'はありません。')) +
      '</div>' + pager(index, last) + '</div>';
  }
  return '<h1 class="sr-only" tabindex="-1">' + name(user.id) + 'のホーム</h1>' +
    button('absence', icon('paper') + '休みを連絡する', '', 'call') +
    Object.entries(groups).map(([key, group]) => homeCard(key, group)).join('');
}

function homeCard(key, {title, asset, items, render}) {
  const heading = key === 'shifts' ? '次のシフト' : title;
  const content = items.length ? render(items[0]) : empty(title + 'はありません。');
  return '<section class="card ' + key + '"><div class="heading"><h2 class="row">' +
    icon(asset) + heading + '</h2>' + button('list', '一覧を開く', key, 'quiet pill') +
    '</div><div class="divider"></div>' + content + '</section>';
}

function draw() {
  const now = Date.now();
  displayedState = timeState(now);
  switchButton.hidden = !user;
  document.body.classList.toggle('staff', user?.type === 'person');
  switchButton.title = user ? staffName(user.id) + ' ／ 利用者を切り替え' : '';
  if (!user) {
    app.innerHTML = '<div class="flow"><h1 tabindex="-1">誰として使いますか？</h1><div class="stack">' +
      db.people.map(person => button('person', icon('work') + esc(staffLabel(person)), person.id, 'quiet choice')).join('') +
      button('admin', '管理者') + '</div></div>';
    return;
  }
  if (user.type === 'admin') {
    drawAdmin(now);
    return;
  }

  const shifts = sorted().filter(shift => shift.staff === user.id && end(shift) > now);
  const eligible = shifts.filter(shift => canRequest(db, user.id, shift, now));

  const sent = db.requests.filter(item => item.absent === user.id);
  const pending = db.requests.filter(item => item.candidates[user.id] === 'pending' &&
    status(item, shiftOf(item), now) === 'searching');
  const groups = {
    shifts: {title:'今後のシフト', asset:'calendar', items:shifts, size:5, render:details},
    notices: {title:'お休み連絡', asset:'send', items:sent, size:4, render(item) {
      const shift = shiftOf(item);
      const state = status(item, shift, now);
      const [asset, label] = headings[state];
      return row(asset, label, 'state ' + state) + details(shift);
    }},
    requests: {title:'代わりのお願い', asset:'relay', items:pending, size:2, render:replacementContent}
  };
  app.className = list ? 'listing' : 'home';
  app.innerHTML = dashboard(groups) + dialogContent(shifts, eligible, pending);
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
      trigger.scrollIntoView({block:'nearest'});
      return;
    }
  }
  window.scrollTo(0, 0);
  app.querySelector('h1').focus({preventScroll:true});
}

switchButton.addEventListener('click', () => {
  user = null;
  returnFocus = null;
  list = '';
  app.className = '';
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
  if (action === 'list-page' || action === 'choice-page') {
    if (action === 'list-page') index = Number(value);
    else choiceIndex = Number(value);
    navigate();
    return;
  }
  if (action === 'list') {
    list = value;
    index = 0;
  }
  if (action === 'home' && page === 'home') {
    returnFocus = {action:'list', value:list};
    list = '';
  }
  if (action === 'absence' && page === 'home') choiceIndex = 0;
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
  if (page === 'home' && ['absence', 'read'].includes(action)) returnFocus = {action, value};
  if (action === 'home' || (action === 'absence' && page === 'home')) draft = '';
  if (action === 'person' || action === 'admin') user = {type:action,id:value};
  if (action === 'choose' && selected !== value) draft = '';
  if (action === 'choose' || action === 'read') selected = value;
  if (action === 'home') selected = '';
  page = ({absence:'choose', choose:'confirm', confirm:'confirm', compose:'compose', read:'read'})[action] ?? 'home';
  flash('');
  navigate();
});

app.addEventListener('cancel', event => {
  if (!(event.target instanceof HTMLDialogElement)) return;
  event.preventDefault();
  event.target.querySelector('.dialog-close').click();
}, true);

app.addEventListener('input', event => {
  if (event.target.id !== 'request-message') return;
  draft = event.target.value;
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
      if (user?.id === who && selected === shift && page === 'compose') {
        page = 'sent';
        resultShift = db.shifts.find(item => item.id === shift);
        selected = '';
        draft = '';
        navigate();
      }
    } else if (form.id === 'staff-form') {
      const name = data.name.trim();
      if (!name) throw Error('名前を入力してください。');
      await save(db => {
        db.people.push({id:nextStaffId(db.people), name});
      });
      draw();
      flash(name + 'さんを登録しました。');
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
