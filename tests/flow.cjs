const { chromium } = require('playwright');
const assert = require('node:assert/strict');
async function test() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 402, height: 874 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.setDefaultTimeout(2500);
    const url = 'http://127.0.0.1:5173/';
    const click = async (s) => p.locator(s).first().click();
    const action = (a) => click('[data-action="' + a + '"]');
    const close = () => click('.dialog-close');
    const shot = (name) => p.screenshot({ path: 'build/' + name + '.png' });
    await p.goto(url);
    await p.evaluate(() => document.fonts.ready);
    await shot('home');
    await action('absence');
    await shot('choose');
    await action('choose');
    await action('compose');
    await shot('compose');
    await close();
    await close();
    await close();
    const list = (k) => click('[data-value="' + k + '"]');
    const check = async (label) => {
      const issues = await p.evaluate(() =>
        [
          ...document.querySelectorAll(
            'body,main,.card,.time,button,dialog[open],.summary,.heading,.actions,.answers,.pager',
          ),
        ]
          .filter(
            (el) =>
              el.clientWidth &&
              (el.scrollWidth > el.clientWidth + 1 ||
                el.getBoundingClientRect().right > innerWidth + 1 ||
                el.getBoundingClientRect().left < -1 ||
                (el.matches('button') &&
                  el.offsetHeight < 44 &&
                  !(parseFloat(getComputedStyle(el, '::after').height) >= 44))),
          )
          .map((el) => el.className + ' ' + el.textContent.slice(0, 24)),
      );
      assert.deepEqual(issues, [], label + ' ' + JSON.stringify(issues));
    };
    for (const width of [320, 375, 390, 402, 430, 768, 1440]) {
      await p.setViewportSize({ width, height: width === 320 ? 568 : 874 });
      await check(width + ' home');
      for (const key of ['shifts', 'notices', 'requests']) {
        await list(key);
        await check(width + key);
        assert(
          await p.evaluate(
            () =>
              document.querySelector('.cards').getBoundingClientRect().bottom <=
              document.querySelector('.pager').getBoundingClientRect().top + 1,
          ),
        );
        if (width === 402) await shot(key);
        assert(await p.locator('.pager button').nth(1).isDisabled());
        assert.equal(await p.locator('.pager button').last().isDisabled(), key === 'notices');
        if (key !== 'notices') {
          await p.locator('.pager button').last().click();
          assert(await p.locator('.pager button').last().isDisabled());
          await check(width + ' next');
          if (key === 'requests') assert.equal(await p.locator('.read-message').count(), 0);
          await p.locator('.pager button').nth(1).click();
        }
        if (key === 'requests') {
          for (const a of ['read', 'yes', 'no']) {
            await action(a);
            await check(width + a);
            if (width === 402) await shot(a);
            await p.keyboard.press('Escape');
            assert.equal(await p.locator('dialog').count(), 0);
          }
        }
        await action('home');
      }
      for (const a of ['absence', 'choose', 'compose']) {
        await action(a);
        await check(width + a);
      }
      await close();
      await close();
      await close();
      console.log(width, 'OK');
    }
    const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('shift-relay-v1')));
    const login = async (id) => {
      await p.goto(url + '?test');
      await list(id);
    };
    const send = async (note) => {
      await action('absence');
      await action('choose');
      const time = await p.locator('dialog .time').innerText();
      await action('compose');
      await p.fill('textarea', note);
      await close();
      await action('compose');
      assert.equal(await p.inputValue('textarea'), note);
      await click('[type=submit]');
      assert.equal(await p.locator('.sent .time').innerText(), time);
      await close();
    };
    const note = 'お願いします。\n' + 'A'.repeat(100);
    await action('absence');
    await action('choose');
    await action('compose');
    await p.evaluate(() => {
      window.originalSet = Storage.prototype.setItem;
      Storage.prototype.setItem = () => {
        throw new DOMException('quota');
      };
    });
    await click('[type=submit]');
    await p.locator('[role=alert]').waitFor();
    await p.evaluate(() => {
      Storage.prototype.setItem = window.originalSet;
    });
    await close();
    await close();
    await close();
    await send(note);
    await p.reload();
    assert.match(await p.locator('.state').innerText(), /探しています/);
    await login('S002');
    await action('read');
    assert.equal(await p.locator('.note-text').textContent(), note);
    await close();
    await action('no');
    await action('respond');
    await check('declined');
    await click('.declined .dialog-close');
    assert.equal(await p.locator('[data-value="' + (await state()).requests[0].id + '"]').count(), 0);
    assert.equal((await state()).requests[0].candidates.S001, 'pending');
    await login('S001');
    await action('yes');
    await action('respond');
    await check('accepted');
    await click('.accepted .dialog-close');
    assert.equal((await state()).shifts[0].staff, 'S001');
    assert.equal(await p.locator('[data-value="' + (await state()).requests[0].id + '"]').count(), 0);
    await p.goto(url);
    assert.match(await p.locator('.state').innerText(), /見つかりました/);
    await send('');
    await list('notices');
    await p.locator('.pager button').last().click();
    assert(await p.locator('.pager button').last().isDisabled());
    await action('home');
    await login('S002');
    assert.equal(await p.locator('.read-message').count(), 0);
    await p.evaluate(() => {
      let db = JSON.parse(localStorage.getItem('shift-relay-v1'));
      db.shifts = [];
      db.requests = [];
      localStorage.setItem('shift-relay-v1', JSON.stringify(db));
    });
    await p.goto(url);
    assert.equal(await p.locator('.muted').count(), 3);
    for (const key of ['shifts', 'notices', 'requests']) {
      await list(key);
      assert.equal(await p.locator('.pager button:disabled').count(), 2);
      await action('home');
    }
    await action('absence');
    assert.equal(await p.locator('.pick').count(), 0);
    assert.deepEqual(errors, []);
    console.log('flows OK');
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
