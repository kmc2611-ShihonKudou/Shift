const { webkit } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const dir = 'build/balance/';
const phase = process.argv[2] || 'after';
fs.mkdirSync(dir, { recursive: true });
(async () => {
  const b = await webkit.launch();
  try {
    for (const [width, height] of [
      [402, 874],
      [320, 693],
      [320, 641],
      [375, 667],
      [375, 812],
      [390, 844],
      [393, 852],
      [430, 932],
    ]) {
      const p = await b.newPage({
        viewport: { width, height },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 3,
      });
      await p.goto('http://127.0.0.1:5173/');
      await p.evaluate(() => document.fonts.ready);
      const target = dir + phase + width + 'x' + height;
      const measured = await p.evaluate(() => {
        const result = {};
        for (const selector of [
          'header',
          '.bar',
          '.brand',
          '.brand img',
          '.home',
          '.call',
          '.shifts',
          '.notices',
          '.requests',
          '.requests .heading',
          '.requests h2',
          '.heading button',
          '.requests .divider',
          '.requests .time',
          '.requests .time img',
          '.requests .job',
          '.state',
          '.read-message',
          '.answers',
          '.answers .no',
          '.answers .yes',
        ]) {
          const e = document.querySelector(selector),
            r = e.getBoundingClientRect(),
            s = getComputedStyle(e);
          result[selector] = {
            x: r.x,
            y: r.y,
            w: r.width,
            h: r.height,
            ...Object.fromEntries(
              [
                'padding',
                'gap',
                'fontSize',
                'fontWeight',
                'lineHeight',
                'borderRadius',
                'borderWidth',
                'boxShadow',
              ].map((k) => [k, s[k]]),
            ),
          };
        }
        return result;
      });
      fs.writeFileSync(target + '.json', JSON.stringify(measured, null, 2));
      await p.screenshot({ path: target + '.png', scale: 'css', fullPage: true });
      console.log(
        width,
        height,
        ...['header', '.shifts', '.notices', '.requests'].map((s) => measured[s].h),
        measured['.answers'].y + measured['.answers'].h,
      );
      if (width === 402) {
        await p.evaluate(() =>
          document.querySelectorAll('.home .time').forEach((e, i) => {
            e.classList.remove('extended');
            e.lastElementChild.textContent = ['12/3 10:00–17:00', '12/5 13:00–17:00', '12/4 10:00–13:00'][i];
          }),
        );
        await p.screenshot({ path: dir + phase + '-fixture.png', scale: 'css' });
      }
      if (phase === 'after') {
        const u = Math.min(width / 402, 1);
        for (const [s, key, n] of [
          ['.requests', 'w', 360],
          ['.requests', 'gap', 12],
          ['.answers', 'gap', 12],
          ['.home', 'gap', 16],
        ]) {
          assert(Math.abs(parseFloat(measured[s][key]) - n * u) < 0.5, s + ' ' + key);
        }
        if (width === 402)
          for (const [s, y, h] of [
            ['header', 0, 99],
            ['.call', 115, 48],
            ['.shifts', 179, 158],
            ['.notices', 353, 206],
            ['.requests', 575, 274],
            ['.answers', 789, 48],
          ]) {
            assert(Math.abs(measured[s].y - y) < 0.5 && Math.abs(measured[s].h - h) < 0.5, s);
          }
      }
      await p.context().close();
    }
  } finally {
    await b.close();
  }
})();
