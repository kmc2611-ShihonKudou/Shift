(() => {
  'use strict';
  const { busy, canRequest, end, request, respond, start, status, MESSAGE_LIMIT } = shiftRelayModel;

  // Some embedded browsers expose a smaller visible area than 100dvh.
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
  const profileTrigger = document.querySelector('#profile-trigger');
  const profileOverlay = document.querySelector('#profile-overlay');
  const profileClose = document.querySelector('#profile-close');
  const staffNav = document.querySelector('#staff-nav');
  const message = document.querySelector('#message');
  const key = 'shift-relay-v1';
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dateKey = (day) =>
    [day.getFullYear(), day.getMonth() + 1, day.getDate()]
      .map((part) => String(part).padStart(2, '0'))
      .join('-');
  const date = dateKey(tomorrow);
  const followingDay = new Date(tomorrow);
  followingDay.setDate(followingDay.getDate() + 1);
  const demo = {
    people: [
      { id: 'S001', name: '佐藤 葵' },
      { id: 'S002', name: '鈴木 蓮' },
      { id: 'S003', name: '田中 美咲' },
      { id: 'S004', name: '工藤 栞帆' },
    ],
    shifts: [
      { id: 'demo-1', date, start: '10:00', end: '17:00', staff: 'S004', job: '展示監視' },
      { id: 'demo-2', date, start: '13:00', end: '18:00', staff: 'S003', job: '受付' },
      { id: 'demo-3', date, start: '17:00', end: '20:00', staff: 'S001', job: '展示監視' },
      {
        id: 'demo-4',
        date: dateKey(followingDay),
        start: '10:00',
        end: '17:00',
        staff: 'S004',
        job: '展示監視',
      },
    ],
    requests: [],
  };
  // Relative dates keep the first visit useful throughout the year.
  for (let i = 0; i < 11; i++) {
    const day = new Date(tomorrow);
    day.setDate(day.getDate() + i + 2);
    demo.shifts.push({
      id: 'sample-' + i,
      date: dateKey(day),
      start: '10:00',
      end: '13:00',
      job: '展示監視',
      staff: i < 3 ? 'S002' : 'S004',
    });
  }
  for (const i of [2, 1, 0, 4, 3]) {
    const owner = i < 3 ? 'S002' : 'S004';
    request(demo, owner, 'sample-' + i, {
      message: i === 2 ? '' : '急でごめんなさい。\nもし都合が合えばお願いします。',
    });
  }
  respond(demo, 'S003', demo.requests[0].id, 'yes');
  const testing = new URLSearchParams(location.search).has('test');
  let db;
  try {
    db = read();
  } catch {
    app.textContent = '保存データを読み込めません。ブラウザの保存設定を確認して再読み込みしてください。';
    return;
  }
  let user = testing ? null : { type: 'person', id: 'S004' };
  let saving = false;
  let page = 'home';
  let selected = '';
  let draft = '';
  let resultShift;
  let returnFocus;
  let list = '';
  let index = 0;

  let noticeTimer;
  let displayedState;

  function read() {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
    localStorage.setItem(key, JSON.stringify(demo));
    return structuredClone(demo);
  }

  async function save(change) {
    if (!navigator.locks)
      throw Error('このブラウザーでは保存できません。localhost を対応ブラウザーで開いてください。');
    await navigator.locks.request(key, () => {
      const next = read();
      change(next);
      localStorage.setItem(key, JSON.stringify(next));
      db = next;
    });
  }

  function esc(value) {
    return String(value ?? '').replace(
      /[&<>"']/g,
      (char) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[char],
    );
  }

  const staffName = (id) => db.people.find((person) => person.id === id)?.name ?? id;
  function nextStaffId(people) {
    const used = new Set(people.map((person) => person.id));
    let number = 1;
    while (true) {
      const id = 'S' + String(number++).padStart(3, '0');
      if (!used.has(id)) return id;
    }
  }

  const staffLabel = (person) =>
    db.people.some((other) => other.id !== person.id && other.name === person.name)
      ? person.name + '（' + person.id + '）'
      : person.name;
  const name = (id) => esc(staffName(id));
  function syncStaffChrome() {
    const isStaff = user?.type === 'person';
    profileTrigger.hidden = !isStaff;
    staffNav.hidden = !isStaff;
    if (!isStaff) {
      profileOverlay.hidden = true;
      profileTrigger.setAttribute('aria-expanded', 'false');
      return;
    }
    const currentName = staffName(user.id);
    const initial = currentName.trim().split(/[\s\u3000]+/)[0]?.slice(0, 1) ?? '';
    document.querySelector('#profile-initial').textContent = initial;
    document.querySelector('#profile-dialog-initial').textContent = initial;
    document.querySelector('#profile-name').textContent = currentName;
    document.querySelector('#profile-role').textContent = 'スタッフ';
    document.querySelector('#profile-email').textContent = '未登録';
    profileTrigger.setAttribute('aria-label', 'プロフィールを開く：' + currentName);
    const activeView = list || 'home';
    staffNav.querySelectorAll('[data-staff-view]').forEach((tab) => {
      if (tab.dataset.staffView === activeView) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
  }
  const icon = (id) => '<img class="icon" src="assets/ui/' + id + '.svg" alt="">';
  const button = (action, label, value = '', style = 'quiet') =>
    '<button type="button" class="' +
    style +
    '" data-action="' +
    action +
    '" data-value="' +
    esc(value) +
    '">' +
    label +
    '</button>';
  const shiftOf = (request) => db.shifts.find((shift) => shift.id === request.shift);
  const sorted = () => db.shifts.slice().sort((a, b) => start(a) - start(b));
  const empty = (label) => '<p class="muted">' + label + '</p>';

  function dateLabel(shift, includeYear = true) {
    const [year, month, day] = shift.date.split('-').map(Number);
    return (
      (includeYear && year !== new Date().getFullYear() ? year + '/' : '') +
      month +
      '/' +
      day +
      ' ' +
      shift.start +
      '–' +
      (shift.end < shift.start ? '翌日 ' : '') +
      shift.end
    );
  }

  const row = (asset, label, style = '') =>
    '<span class="row ' + style + '">' + icon(asset) + '<span>' + label + '</span></span>';
  const timeRow = (shift, includeYear = true) =>
    row('clock', esc(dateLabel(shift, includeYear)).replace('–', '&#8288;–&#8288;'), 'time');

  // Measure each label in its actual font. Preserve the row height and
  // allow wrapping if a long overnight shift still exceeds the available space.
  function fitDates() {
    const labels = [...app.querySelectorAll('.time > span')];
    for (const label of labels) {
      label.style.removeProperty('font-size');
      label.style.whiteSpace = 'nowrap';
    }
    const text = document.createRange();
    const sizes = labels.map((label) => {
      text.selectNodeContents(label);
      const available = label.getBoundingClientRect().width;
      const required = text.getBoundingClientRect().width;
      if (!available || required <= available) return '';
      const base = parseFloat(getComputedStyle(label).fontSize);
      return Math.max(16, Math.floor(((base * (available - 1)) / required) * 10) / 10) + 'px';
    });
    labels.forEach((label, i) => {
      label.style.removeProperty('white-space');
      label.style.fontSize = sizes[i];
    });
  }
  window.addEventListener('resize', fitDates);
  window.addEventListener('load', () => requestAnimationFrame(fitDates));
  document.fonts.addEventListener('loadingdone', fitDates);

  const jobRow = (shift) => (shift.job ? row('work', esc(shift.job), 'job') : '');
  const details = (shift, includeYear = true) => timeRow(shift, includeYear) + jobRow(shift);

  function card(title, asset, content, style = '') {
    return (
      '<section class="card ' +
      style +
      '"><h2 class="row">' +
      icon(asset) +
      title +
      '</h2>' +
      '<div class="divider" aria-hidden="true"></div>' +
      content +
      '</section>'
    );
  }

  const headings = {
    searching: ['search', '代わりを探しています'],
    found: ['check', '代わりが見つかりました'],
    unresolved: ['search', '代わりが見つかりませんでした'],
  };

  function requestMessage(item) {
    if (!item.message) return '';
    return (
      '<div class="request-note"><p class="note-sender">' +
      name(item.absent) +
      'さんから</p><p class="note-text">' +
      esc(item.message) +
      '</p></div>'
    );
  }

  function absenceCard(item, now, admin = false) {
    const shift = shiftOf(item);
    const state = status(item, shift, now);
    const [asset, label] = headings[state];
    const answers = {
      yes: '代わります',
      no: '難しいです',
      declined: '難しいです',
      closed: '受付終了',
      pending: state === 'searching' ? '未回答' : '受付終了',
    };
    const list = Object.entries(item.candidates)
      .map(([id, answer]) => '<li>' + name(id) + 'さん · ' + answers[answer] + '</li>')
      .join('');
    return card(
      'お休み連絡',
      'send',
      (admin ? '<p>申請者 ' + name(item.absent) + 'さん</p>' : '') +
        row(asset, admin && state === 'unresolved' ? '未解決' : label, 'state ' + state) +
        details(shift) +
        (!admin && item.replacement ? '<p>代役：' + name(item.replacement) + 'さん</p>' : '') +
        (admin
          ? requestMessage(item) +
            (item.replacement ? '<p>代役：' + name(item.replacement) + 'さん</p>' : '') +
            '<h3>交代依頼を送ったスタッフ</h3>' +
            (list ? '<ul>' + list + '</ul>' : empty('候補者がいません'))
          : ''),
      'absence-card',
    );
  }

  function drawAdmin(now) {
    const staffOptions = db.people
      .map((person) => '<option value="' + esc(person.id) + '">' + esc(staffLabel(person)) + '</option>')
      .join('');
    app.innerHTML =
      '<h1 tabindex="-1">シフト管理</h1><div class="admin-grid"><div class="stack">' +
      (db.requests.map((item) => absenceCard(item, now, true)).join('') || empty('お休み連絡はありません')) +
      card(
        '登録済みシフト',
        'calendar',
        sorted()
          .map(
            (shift) =>
              '<div class="stack admin-shift">' +
              details(shift) +
              '<p>担当：' +
              name(shift.staff) +
              'さん</p></div>',
          )
          .join('') || empty('シフトはありません'),
      ) +
      '</div><div class="stack">' +
      card(
        'シフト登録',
        'calendar',
        '<form id="shift-form" class="fields"><label class="full">日付<input required type="date" name="date" value="' +
          date +
          '"></label><label>開始時間<input required type="time" name="start"></label><label>終了時間<input required type="time" name="end"></label>' +
          '<label class="full">担当スタッフ<select name="staff" required>' +
          staffOptions +
          '</select></label>' +
          '<label class="full">担当業務（任意）<input name="job" maxlength="80"></label><button class="full">シフトを登録</button></form>',
      ) +
      card(
        'スタッフ登録',
        'work',
        '<form id="staff-form" class="fields"><label class="full">名前<input name="name" maxlength="50" required></label>' +
          '<button class="full">スタッフを登録</button></form>',
      ) +
      '</div></div>';
  }

  function overlay(title, shift, content = '', actions = '') {
    const summary = shift ? '<div class="summary">' + details(shift) + '</div>' : '';
    const footer = actions || button('home', icon('exit') + '閉じる', '', 'quiet dialog-close');
    return (
      '<dialog class="' +
      page +
      '" aria-labelledby="dialog-title"><div class="dialog-body">' +
      '<h2 id="dialog-title" tabindex="-1">' +
      title +
      '</h2>' +
      summary +
      content +
      '<div class="actions">' +
      footer +
      '</div><p role="alert" hidden></p></div></dialog>'
    );
  }

  function dialogContent(eligible, pending) {
    const cancel = button('home', 'キャンセル', '', 'cancel dialog-close');
    const back = (action) => button(action, icon('back') + '戻る', '', 'quiet dialog-close');
    const hint = (text) => '<p class="hint">' + text + '</p>';
    const shift = eligible.find((item) => item.id === selected);
    const item = pending.find((item) => item.id === selected);
    switch (page) {
      case 'choose':
        return overlay(
          'どのシフトを休みますか？',
          null,
          '<div class="choices">' +
            (eligible
              .map((s) => button('choose', '<span>' + details(s, false) + '</span>' + icon('arrow'), s.id, 'pick'))
              .join('') || empty('休みを連絡できるシフトはありません。')) +
            '</div>',
          cancel,
        );
      case 'confirm':
      case 'compose':
        if (!shift) {
          page = 'choose';
          return dialogContent(eligible, pending);
        }
        if (page === 'confirm')
          return overlay(
            '代役を依頼しますか？',
            shift,
            '',
            back('absence') + button('compose', 'メッセージへ', '', 'primary'),
          );
        return overlay(
          'メッセージ（任意）',
          shift,
          '<form id="absence-form"><textarea id="request-message" name="message" maxlength="' +
            MESSAGE_LIMIT +
            '" aria-labelledby="dialog-title" placeholder="ここにメッセージを記入…">' +
            esc(draft) +
            '</textarea></form>' +
            hint('空欄のままでも送信できます。'),
          back('confirm') + '<button form="absence-form" type="submit">依頼を送信</button>',
        );
      case 'read':
      case 'yes':
      case 'no': {
        if (!item) {
          page = 'home';
          return '';
        }
        if (page === 'read')
          return overlay(
            '依頼者からのメッセージ',
            shiftOf(item),
            '<p class="note-text">' + esc(item.message) + '</p>',
          );
        const yes = page === 'yes';
        return overlay(
          yes ? 'シフトを引き受けますか？' : 'この依頼を辞退しますか？',
          shiftOf(item),
          '',
          cancel + button('respond', yes ? '引き受ける' : '辞退する', item.id, yes ? 'yes' : 'decline'),
        );
      }
      case 'sent':
        return overlay('お休みを連絡しました', resultShift);
      case 'accepted':
        return overlay('シフトを引き受けました', resultShift, hint('いつもありがとうございます。'));
      case 'declined':
        return overlay('辞退を伝えました', resultShift, hint('お返事ありがとうございます。'));
      default:
        return '';
    }
  }

  function pager(current, last) {
    function step(delta) {
      const target = current + delta;
      const disabled = target < 0 || target > last;
      const label =
        delta < 0
          ? icon(disabled ? 'prev-disabled' : 'back') + '前へ'
          : '次へ' + icon(disabled ? 'next-disabled' : 'arrow');
      return (
        '<button class="quiet" data-action="list-page" data-value="' +
        target +
        '"' +
        (disabled ? ' disabled' : '') +
        '>' +
        label +
        '</button>'
      );
    }
    return (
      '<nav class="pager"><p aria-live="polite">' +
      (current + 1) +
      ' / ' +
      (last + 1) +
      ' ページ</p>' +
      button('home', icon('close') + '閉じる') +
      step(-1) +
      step(1) +
      '</nav>'
    );
  }

  function replacementContent(item, includeYear = true) {
    const shift = shiftOf(item);
    return (
      details(shift, includeYear) +
      (item.message
        ? button('read', icon('mail') + 'メッセージを読む' + icon('arrow'), item.id, 'read-message')
        : '') +
      '<div class="answers">' +
      button('no', icon('cross') + '難しいです', item.id, 'no') +
      (busy(db, user.id, shift)
        ? empty('同じ時間に勤務予定です。')
        : button('yes', icon('tick') + '代わります', item.id, 'yes')) +
      '</div>'
    );
  }

  function dashboard(groups) {
    if (list) {
      const { title, asset, items, size, render } = groups[list];
      const last = Math.max(0, Math.ceil(items.length / size) - 1);
      index = Math.min(index, last);
      const cards = items
        .slice(index * size, (index + 1) * size)
        .map((item) => '<section class="card">' + render(item, true) + '</section>')
        .join('');
      return (
        '<div class="list ' +
        list +
        '"><h1 class="row" tabindex="-1">' +
        icon(asset === 'send' ? asset : asset + '-list') +
        title +
        '一覧</h1>' +
        '<div class="cards">' +
        (cards || empty(title + 'はありません。')) +
        '</div>' +
        pager(index, last) +
        '</div>'
      );
    }
    return (
      '<h1 class="sr-only" tabindex="-1">' +
      name(user.id) +
      'のホーム</h1>' +
      button('absence', icon('paper') + '休みを連絡する', '', 'call') +
      Object.entries(groups)
        .map(([key, group]) => homeCard(key, group))
        .join('')
    );
  }

  function homeCard(key, { title, asset, items, render }) {
    const heading = key === 'shifts' ? '次のシフト' : title;
    const emptyLabels = { shifts: 'シフトはありません', notices: 'お休み連絡はありません', requests: '代わりのお願いはありません' };
    const content = items.length ? render(items[0], false) : '<div class="home-empty">' + empty(emptyLabels[key]) + '</div>';
    const emptyClass = items.length ? '' : ' home-empty-card';
    return (
      '<section class="card ' +
      key + emptyClass +
      '"><div class="heading"><h2 class="row">' +
      icon(asset) +
      heading +
      '</h2>' +
      button('list', '一覧を見る' + icon('arrow'), key, 'quiet pill') +
      '</div><div class="divider"></div><div class="home-content">' + content + '</div></section>'
    );
  }

  function draw() {
    const now = Date.now();
    displayedState = timeState(now);
    syncStaffChrome();
    switchButton.hidden = !testing || !user;
    document.body.classList.toggle('staff', user?.type === 'person');
    switchButton.title = user ? staffName(user.id) + ' ／ 利用者を切り替え' : '';
    if (!user) {
      app.innerHTML =
        '<div class="flow"><h1 tabindex="-1">誰として使いますか？</h1><div class="stack">' +
        db.people
          .map((person) =>
            button('person', icon('work') + esc(staffLabel(person)), person.id, 'quiet choice'),
          )
          .join('') +
        button('admin', '管理者') +
        '</div></div>';
      return;
    }
    if (user.type === 'admin') {
      drawAdmin(now);
      fitDates();
      return;
    }

    const shifts = sorted().filter((shift) => shift.staff === user.id && end(shift) > now);
    const eligible = shifts.filter((shift) => canRequest(db, user.id, shift, now));

    const sent = db.requests.filter((item) => item.absent === user.id);
    const pending = db.requests.filter(
      (item) => item.candidates[user.id] === 'pending' && status(item, shiftOf(item), now) === 'searching',
    );
    const groups = {
      shifts: {
        title: '今後のシフト',
        asset: 'calendar',
        items: shifts,
        size: 5,
        render: (shift, includeYear = true) => details(shift, includeYear),
      },
      notices: {
        title: 'お休み連絡',
        asset: 'send',
        items: sent,
        size: 3,
        render(item, includeYear = true) {
          const shift = shiftOf(item);
          const state = status(item, shift, now);
          const [asset, label] = headings[state];
          return row(asset, label, 'state ' + state) + details(shift, includeYear);
        },
      },
      requests: {
        title: '代わりのお願い',
        asset: 'relay',
        items: pending,
        size: 2,
        render: (item, includeYear = true) => replacementContent(item, includeYear),
      },
    };
    app.className = list ? 'listing' : 'home';
    app.innerHTML = dashboard(groups) + dialogContent(eligible, pending);
    const dialog = app.querySelector('dialog');
    dialog?.showModal();
    fitDates();
    requestAnimationFrame(fitDates);
    dialog?.querySelector('h2').focus({ preventScroll: true });
    if (page === 'choose' && selected) {
      const previous = [...dialog.querySelectorAll('.pick')].find((el) => el.dataset.value === selected);
      previous?.focus();
    }
  }

  function flash(text) {
    clearTimeout(noticeTimer);
    message.textContent = text;
    if (text)
      noticeTimer = setTimeout(() => {
        message.textContent = '';
      }, 5000);
  }

  function navigate() {
    draw();
    if (app.querySelector('dialog')) return;
    if (returnFocus) {
      const trigger = Array.from(app.querySelectorAll('button[data-action]')).find(
        (button) =>
          button.dataset.action === returnFocus.action && button.dataset.value === returnFocus.value,
      );
      returnFocus = null;
      if (trigger) {
        trigger.focus({ preventScroll: true });
        trigger.scrollIntoView({ block: 'nearest' });
        return;
      }
    }
    window.scrollTo(0, 0);
    app.querySelector('h1').focus({ preventScroll: true });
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

  profileTrigger.addEventListener('click', () => {
    if (profileTrigger.hidden) return;
    profileOverlay.hidden = false;
    profileTrigger.setAttribute('aria-expanded', 'true');
    profileClose.focus();
  });

  function closeProfile() {
    if (profileOverlay.hidden) return;
    profileOverlay.hidden = true;
    profileTrigger.setAttribute('aria-expanded', 'false');
    profileTrigger.focus({ preventScroll: true });
  }
  profileClose.addEventListener('click', closeProfile);
  profileOverlay.addEventListener('click', (event) => {
    if (event.target === profileOverlay) closeProfile();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeProfile();
  });

  staffNav.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-staff-view]');
    if (!tab || user?.type !== 'person') return;
    const view = tab.dataset.staffView;
    list = view === 'home' ? '' : view;
    index = 0;
    page = 'home';
    selected = '';
    draft = '';
    returnFocus = null;
    flash('');
    navigate();
  });

  app.addEventListener('click', async (event) => {
    const clicked = event.target.closest('button[data-action]');
    if (!clicked || saving) return;
    const { action, value } = clicked.dataset;
    if (action === 'list-page') {
      index = Number(value);

      navigate();
      return;
    }
    if (action === 'list') {
      list = value;
      index = 0;
    }
    if (action === 'home' && page === 'home') {
      returnFocus = { action: 'list', value: list };
      list = '';
    }
    if (action === 'respond') {
      const answer = page;
      await commit(
        clicked,
        (data) => respond(data, user.id, value, answer),
        () => {
          resultShift = shiftOf(db.requests.find((item) => item.id === value));
          page = answer === 'yes' ? 'accepted' : 'declined';
          navigate();
        },
      );
      return;
    }
    if (page === 'home' && ['absence', 'read', 'yes', 'no'].includes(action)) returnFocus = { action, value };
    if (action === 'home' || (action === 'absence' && page === 'home')) draft = '';
    if (action === 'person' || action === 'admin') user = { type: action, id: value };
    if (action === 'choose' && selected !== value) draft = '';
    if (['choose', 'read', 'yes', 'no'].includes(action)) selected = value;
    if (action === 'home') selected = '';
    page =
      {
        yes: 'yes',
        no: 'no',
        absence: 'choose',
        choose: 'confirm',
        confirm: 'confirm',
        compose: 'compose',
        read: 'read',
      }[action] ?? 'home';
    flash('');
    navigate();
  });

  app.addEventListener(
    'cancel',
    (event) => {
      if (!(event.target instanceof HTMLDialogElement)) return;
      event.preventDefault();
      event.target.querySelector('.dialog-close').click();
    },
    true,
  );

  app.addEventListener('input', (event) => {
    if (event.target.id !== 'request-message') return;
    draft = event.target.value;
  });

  async function commit(control, change, done) {
    if (saving) return;
    saving = true;
    const dialog = control.closest('dialog');
    const label = control.textContent;
    control.textContent = '送信中…';
    dialog.setAttribute('aria-busy', 'true');
    for (const el of dialog.querySelectorAll('button,textarea')) el.disabled = true;
    try {
      await save(change);
      done();
    } catch (error) {
      const alert = dialog.querySelector('[role=alert]');
      alert.hidden = false;
      alert.textContent =
        error instanceof DOMException
          ? '保存できません。ブラウザの空き容量と保存設定をご確認ください。'
          : error.message;
      control.textContent = label;
      dialog.removeAttribute('aria-busy');
      for (const el of dialog.querySelectorAll('button,textarea')) el.disabled = false;
      control.focus();
    } finally {
      saving = false;
    }
  }

  app.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    const form = event.target;
    const data = Object.fromEntries(new FormData(form));
    const submit = event.submitter || form.querySelector('button');
    if (form.id === 'absence-form') {
      const shift = selected;
      await commit(
        submit,
        (db) => request(db, user.id, shift, { message: data.message }),
        () => {
          page = 'sent';
          resultShift = db.shifts.find((item) => item.id === shift);
          selected = draft = '';
          navigate();
        },
      );
      return;
    }
    submit.disabled = true;
    try {
      if (form.id === 'staff-form') {
        const name = data.name.trim();
        if (!name) throw Error('名前を入力してください。');
        await save((db) => {
          db.people.push({ id: nextStaffId(db.people), name });
        });
        draw();
        flash(name + 'さんを登録しました。');
      } else if (form.id === 'shift-form') {
        const shift = { ...data, job: data.job.trim(), id: crypto.randomUUID() };
        if (shift.start === shift.end) throw Error('開始時間と終了時間を変えてください。');
        await save((db) => {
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
    if (saving) return;
    const drafts = [...app.querySelectorAll('.fields')].map((form) => [form.id, [...new FormData(form)]]);
    const active = document.activeElement;
    const editingMessage = active?.id === 'request-message';
    const selection = editingMessage ? [active.selectionStart, active.selectionEnd] : null;
    draw();
    if (editingMessage) {
      const replacement = document.getElementById(active.id);
      replacement?.focus({ preventScroll: true });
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
      db.shifts.map((shift) => [start(shift) > now, end(shift) > now]),
      db.requests.map((item) => status(item, shiftOf(item), now)),
    ]);
  }

  window.addEventListener('storage', (event) => {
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
