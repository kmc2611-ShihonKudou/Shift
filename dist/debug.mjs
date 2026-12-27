(() => {
  'use strict';

  if (new URLSearchParams(window.location.search).get('debug') !== '1') return;

  const panel = document.createElement('section');
  panel.setAttribute('aria-label', '実機表示診断');
  panel.style.cssText = [
    'position:fixed',
    'z-index:2147483647',
    'inset:calc(env(safe-area-inset-top) + 8px) 8px auto auto',
    'width:min(360px, calc(100vw - 16px))',
    'max-height:calc(72vh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 16px)',
    'overflow:auto',
    'overscroll-behavior:contain',
    'padding:12px',
    'border:1px solid #94a3b8',
    'border-radius:12px',
    'background:#fff',
    'color:#1e293b',
    'box-shadow:0 4px 16px #0f172a40',
    'font:14px/1.4 -apple-system, BlinkMacSystemFont, sans-serif',
    'text-align:left'
  ].join(';');

  const title = document.createElement('strong');
  title.textContent = '実機表示診断';
  title.style.cssText = 'display:block;margin-bottom:8px;font-size:16px';

  const output = document.createElement('pre');
  output.style.cssText = [
    'margin:0 0 10px',
    'white-space:pre-wrap',
    'overflow-wrap:anywhere',
    'font:12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace',
    'color:#1e293b'
  ].join(';');

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = '計測結果をコピー';
  copy.style.cssText = [
    'width:100%',
    'min-height:44px',
    'padding:8px 12px',
    'border:1px solid #2469a6',
    'border-radius:999px',
    'background:#2475be',
    'color:#fff',
    'font:600 14px/1.3 -apple-system, BlinkMacSystemFont, sans-serif'
  ].join(';');

  panel.append(title, output, copy);

  const rect = (element) => {
    if (!element) return null;
    const { x, y, width, height, top, right, bottom, left } = element.getBoundingClientRect();
    return { x, y, width, height, top, right, bottom, left };
  };

  const measure = () => {
    const probe = document.createElement('div');
    probe.style.cssText = [
      'position:fixed',
      'top:0',
      'left:0',
      'visibility:hidden',
      'pointer-events:none',
      'padding-top:env(safe-area-inset-top)',
      'padding-bottom:env(safe-area-inset-bottom)'
    ].join(';');
    document.documentElement.append(probe);
    const safeAreaTop = getComputedStyle(probe).paddingTop;
    const safeAreaBottom = getComputedStyle(probe).paddingBottom;
    probe.remove();

    const header = document.querySelector('header');
    const headerBar = document.querySelector('header .bar');
    const brand = document.querySelector('.brand');
    const logo = brand?.querySelector('img');
    const headerStyle = header ? getComputedStyle(header) : null;
    const headerBarStyle = headerBar ? getComputedStyle(headerBar) : null;
    const bodyStyle = getComputedStyle(document.body);
    const visual = window.visualViewport;

    return {
      capturedAt: new Date().toISOString(),
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        documentClientWidth: document.documentElement.clientWidth,
        documentClientHeight: document.documentElement.clientHeight
      },
      visualViewport: visual
        ? {
            width: visual.width,
            height: visual.height,
            scale: visual.scale,
            offsetTop: visual.offsetTop
          }
        : null,
      devicePixelRatio: window.devicePixelRatio,
      safeArea: { top: safeAreaTop, bottom: safeAreaBottom },
      header: {
        rect: rect(header),
        padding: headerStyle?.padding,
        margin: headerStyle?.margin,
        bar: {
          rect: rect(headerBar),
          padding: headerBarStyle?.padding,
          margin: headerBarStyle?.margin
        }
      },
      logo: {
        rect: rect(logo),
        brandRect: rect(brand)
      },
      body: {
        rect: rect(document.body),
        padding: bodyStyle.padding,
        margin: bodyStyle.margin
      },
      standalone: {
        navigatorStandalone: navigator.standalone ?? null,
        displayModeStandalone: window.matchMedia('(display-mode: standalone)').matches
      },
      cssUrls: Array.from(document.styleSheets, (sheet) => sheet.href || '[inline style]')
    };
  };

  const update = () => {
    const data = measure();
    output.textContent = JSON.stringify(data, null, 2);
    return data;
  };

  copy.addEventListener('click', async () => {
    const value = output.textContent;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const field = document.createElement('textarea');
      field.value = value;
      field.setAttribute('readonly', '');
      field.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.append(field);
      field.select();
      document.execCommand('copy');
      field.remove();
    }
    copy.textContent = 'コピーしました';
    window.setTimeout(() => {
      copy.textContent = '計測結果をコピー';
    }, 1600);
  });

  document.body.append(panel);
  update();
  window.addEventListener('resize', update, { passive: true });
  window.addEventListener('pageshow', update, { passive: true });
  window.visualViewport?.addEventListener('resize', update, { passive: true });
  window.visualViewport?.addEventListener('scroll', update, { passive: true });
})();
