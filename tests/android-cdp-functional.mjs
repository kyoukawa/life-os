// Functional check of an installed debug build over ADB + WebView devtools.
// Works while the phone screen is locked, so it verifies DOM/JS behaviour only:
// layout, painting, gestures, SAF pickers and the system back button are NOT
// covered here. Run tests/android-smoke.mjs with the screen unlocked for those.
//   adb forward tcp:9223 localabstract:webview_devtools_remote_<pid>
//   node tests/android-cdp-functional.mjs
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const browser = await chromium.connectOverCDP(
  process.env.ANDROID_CDP_URL || 'http://127.0.0.1:9223',
);
try {
  const page = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url() === 'https://localhost/');
  assert.ok(page, '先启动 Life OS 调试版并转发 WebView devtools 端口');
  page.setDefaultTimeout(20000);

  const runtime = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    sw: 'serviceWorker' in navigator,
    registrations: navigator.serviceWorker
      ? navigator.serviceWorker.getRegistrations().then((r) => r.length)
      : Promise.resolve(0),
    storage: typeof localStorage.getItem('life-os:v1'),
    protocol: location.protocol,
  }));
  assert.equal(runtime.protocol, 'https:');
  assert.equal(await runtime.registrations, 0);
  assert.equal(runtime.storage, 'string');
  console.log('PASS 打包版从 https://localhost 加载，未注册 Service Worker');

  const clickText = (text) =>
    page.evaluate((label) => {
      const target = [...document.querySelectorAll('button, a')].find(
        (el) => el.textContent.trim() === label,
      );
      if (!target) return false;
      target.click();
      return true;
    }, text);

  const pages = [
    ['任务与计划', '任务'],
    ['专注时光', '专注'],
    ['习惯养成', '习惯'],
    ['日常账本', '账本'],
    ['我的资产', '资产'],
    ['自由指南针', '自由'],
    ['随手记录', '记录'],
    ['设置与备份', '设置'],
  ];
  for (const [label] of pages) {
    assert.ok(await clickText(label), `找不到导航按钮 ${label}`);
    await page.waitForTimeout(120);
    const heading = await page.evaluate(
      () => document.querySelector('main h1')?.textContent?.trim() || '',
    );
    assert.ok(heading.length > 0, `${label} 页面没有主标题`);
  }
  console.log(`PASS ${pages.length} 个模块可用 DOM 点击切换且都有主标题`);

  const settings = await page.evaluate(() => ({
    serverCard: document.body.innerText.includes('服务器快照'),
    exportButton: document.body.innerText.includes('导出 JSON 备份'),
    importButton: document.body.innerText.includes('导入备份'),
  }));
  assert.deepEqual(settings, {
    serverCard: true,
    exportButton: true,
    importButton: true,
  });
  console.log('PASS 设置页包含备份与服务端快照入口');

  const before = await page.evaluate(
    () => JSON.parse(localStorage.getItem('life-os:v1')).settings.name,
  );
  await page.reload();
  await page.waitForFunction(() => !!document.querySelector('main h1'));
  const after = await page.evaluate(
    () => JSON.parse(localStorage.getItem('life-os:v1')).settings.name,
  );
  assert.equal(after, before);
  console.log('PASS 刷新后本地数据保持');

  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForTimeout(300);
  assert.deepEqual(errors, []);
  console.log('PASS 无 JS 运行时异常');
  console.log(
    '说明：本次为锁屏状态下的 DOM 功能检查，未覆盖布局、手势、原生文件选择器与返回键。',
  );
} finally {
  await browser.close();
}
