// Opt-in smoke test for an already-running debug app via an ADB-forwarded CDP port.
// Adds one uniquely named task and removes only that task; never resets app storage.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const browser = await chromium.connectOverCDP(
  process.env.ANDROID_CDP_URL || 'http://127.0.0.1:9223',
);
try {
  const page = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url() === 'https://localhost/');
  assert.ok(
    page,
    'Open the Life OS debug app and forward its WebView devtools socket first.',
  );
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (dialog) => dialog.accept());
  assert.equal(
    await page.evaluate(() => window.Capacitor?.getPlatform()),
    'android',
  );
  assert.equal(
    await page.evaluate(() => !!navigator.serviceWorker?.controller),
    false,
  );
  const nav = async (name) => {
    await page.getByRole('button', { name: '打开导航', exact: true }).click();
    await page
      .locator('.sidebar')
      .getByRole('button', { name, exact: true })
      .click();
  };
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  assert.equal(await overflow(), false);
  console.log(
    'PASS Android native runtime, no service worker, no horizontal overflow',
  );
  const title = `ADB 测试任务 ${Date.now()}`;
  await nav('任务与计划');
  await page.getByRole('button', { name: '添加任务', exact: true }).click();
  await page.getByLabel('名称', { exact: true }).fill(title);
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page
    .getByRole('button', { name: `完成 ${title}`, exact: true })
    .click();
  await page.waitForFunction(
    (title) =>
      JSON.parse(localStorage.getItem('life-os:v1')).tasks.some(
        (t) => t.title === title && t.done,
      ),
    title,
  );
  await page.reload();
  await page.getByRole('heading', { level: 1 }).waitFor();
  await nav('任务与计划');
  await page
    .getByRole('button', { name: `取消完成 ${title}`, exact: true })
    .waitFor();
  console.log('PASS Task creation/completion and WebView reload persistence');
  await page
    .getByRole('button', { name: `删除 ${title}`, exact: true })
    .click();
  await page.waitForFunction(
    (title) =>
      !JSON.parse(localStorage.getItem('life-os:v1')).tasks.some(
        (t) => t.title === title,
      ),
    title,
  );
  console.log('PASS Removed only the generated test task');
  for (const name of [
    '习惯养成',
    '日常账本',
    '我的资产',
    '自由指南针',
    '随手记录',
    '设置与备份',
    '今日工作台',
  ]) {
    await nav(name);
    assert.equal(await overflow(), false, name);
  }
  mkdirSync('screenshots', { recursive: true });
  await page.screenshot({
    path: 'screenshots/android-webview.png',
    fullPage: true,
  });
  assert.deepEqual(errors, []);
  console.log('PASS All module navigation/layout and no WebView JS exceptions');
} finally {
  await browser.close();
}
