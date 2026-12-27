const { webkit, chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const phase = process.argv[2] || 'after';
const sizes = [
  [320, 693],
  [375, 667],
  [375, 812],
  [390, 844],
  [393, 852],
  [402, 874],
  [430, 932],
  [320, 641],
];
async function run(engine) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
  try {
    for (const [width, height] of sizes) {
      const dir = 'build/layout/' + phase + '/' + engine.name() + '/' + width + 'x' + height;
      fs.mkdirSync(dir, { recursive: true });
      const p = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      });
      p.setDefaultTimeout(4000);
      await p.goto('http://127.0.0.1:5173/');
      await p.evaluate(() => document.fonts.ready);
      const metrics = await p.evaluate(() => {
        const rect = (s) => {
          const e = document.querySelector(s),
            r = e.getBoundingClientRect(),
            c = getComputedStyle(e);
          return [r.width, r.height, r.top, r.bottom, c.fontSize, c.lineHeight, c.boxSizing];
        };
        const root = getComputedStyle(document.documentElement);
        return {
          inner: [innerWidth, innerHeight],
          visual: [visualViewport.width, visualViewport.height, visualViewport.scale],
          dpr: devicePixelRatio,
          root: root.fontSize,
          adjust: root.webkitTextSizeAdjust,
          margin: getComputedStyle(document.body).margin,
          scroll: document.documentElement.scrollHeight,
          ...Object.fromEntries(
            [
              'header',
              '.brand img',
              '.call',
              '.shifts',
              '.notices',
              '.requests',
              '.time',
              '.time img',
              '.job',
              '.state',
              '.read-message',
              '.answers button',
            ].map((s) => [s, rect(s)]),
          ),
        };
      });
      fs.writeFileSync(dir + '/metrics.json', JSON.stringify(metrics, null, 2));
      console.log(
        engine.name(),
        width,
        height,
        metrics.scroll,
        ...['header', '.shifts', '.notices', '.requests'].map((s) => metrics[s][1]),
        metrics['.answers button'][3],
      );
      const shot = async (name) => {
        await p.screenshot({ path: dir + '/' + name + '.png', scale: 'css' });
        if (phase === 'after') {
          const issues = await p.evaluate(() =>
            [...document.querySelectorAll('button,dialog[open],.card,.time,.pager,.answers')]
              .filter(
                (e) =>
                  e.clientWidth &&
                  (e.scrollWidth > e.clientWidth + 1 ||
                    e.getBoundingClientRect().right > innerWidth + 1 ||
                    (e.matches('button') &&
                      e.offsetHeight < 44 &&
                      !(parseFloat(getComputedStyle(e, '::after').height) >= 44))),
              )
              .map((e) => e.className),
          );
          assert.deepEqual(issues, [], name);
        }
      };
      await shot('home');
      if (phase === 'after') {
        if (width >= 390 && height >= 844) assert(metrics.scroll <= height);
        await p.locator('.answers button').last().scrollIntoViewIfNeeded();
        assert(
          await p.evaluate(
            () => document.querySelector('.answers').getBoundingClientRect().bottom <= innerHeight + 1,
          ),
        );
        await p.evaluate(() => window.scrollTo(0, 0));
      }
      if (engine === webkit) {
        const action = (a) =>
          p
            .locator('[data-action="' + a + '"]')
            .first()
            .click();
        const close = () => p.locator('.dialog-close').click();
        for (const list of ['shifts', 'notices', 'requests']) {
          await p.locator('[data-value="' + list + '"]').click();
          await shot(list);
          await action('home');
        }
        await action('read');
        await shot('read');
        await close();
        for (const a of ['no', 'yes']) {
          await action(a);
          await shot(a);
          await action('respond');
          await p.locator('.' + (a === 'yes' ? 'accepted' : 'declined')).waitFor();
          await shot(a + '-done');
          await close();
        }
        for (const a of ['absence', 'choose', 'compose']) {
          await action(a);
          await shot(a);
        }
        await p.locator('[type=submit]').click();
        await p.locator('.sent').waitFor();
        await shot('sent');
        await close();
      }
      await p.context().close();
    }
    if (engine === chromium && phase === 'after') {
      for (const [width, height, top, bottom] of [
        [320, 693, 49, 34],
        [402, 874, 54, 34],
        [320, 568, 0, 0],
        [320, 693, 0, 0],
      ]) {
        const p = await browser.newPage({
          viewport: { width, height },
          isMobile: true,
          deviceScaleFactor: top ? 3 : 2,
        });
        const cdp = await p.context().newCDPSession(p);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom } });
        await p.goto('http://127.0.0.1:5173/');
        await p.evaluate(() => document.fonts.ready);
        const m = await p.evaluate(() => ({
          top: getComputedStyle(document.querySelector('.bar')).paddingTop,
          answer: document.querySelector('.answers').getBoundingClientRect().bottom,
          scroll: document.documentElement.scrollHeight,
          adjust: getComputedStyle(document.documentElement).webkitTextSizeAdjust,
        }));
        console.log('safe', width, height, top, bottom, m);
        assert(parseFloat(m.top) >= top);
        if (m.answer > height - bottom) {
          assert(m.scroll >= m.answer + bottom - 1);
          await p.locator('.answers button').last().click();
          assert(await p.locator('dialog').isVisible());
        }
        await p.context().close();
      }
    }
  } finally {
    await browser.close();
  }
}
Promise.all([run(chromium), run(webkit)]).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
