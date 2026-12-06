// Checks an already-deployed instance (for example behind Tailscale Funnel).
// Read-only unless DEPLOY_TOKEN is set: that only enables the snapshot
// upload/restore round trip, which writes a fictional snapshot to that server.
//   DEPLOY_URL=https://host/life-os/ [DEPLOY_TOKEN=...] node tests/deployed.mjs
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const base = process.env.DEPLOY_URL;
if (!base) {
  console.log('SKIP 未设置 DEPLOY_URL');
  process.exit(0);
}
const url = base.endsWith('/') ? base : `${base}/`;
const token = process.env.DEPLOY_TOKEN || '';
const executablePath =
  process.env.BROWSER_PATH ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].find(existsSync);
if (!executablePath) throw Error('请通过 BROWSER_PATH 指定 Chrome / Chromium');

const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 1000 },
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', (dialog) => dialog.accept());
const basePath = new URL(url).pathname;

try {
  const response = await page.goto(url, { waitUntil: 'load' });
  assert.equal(response.status(), 200);
  await page.getByRole('heading', { level: 1 }).waitFor();
  assert.equal(await page.evaluate(() => location.pathname), basePath);
  assert.match(await page.locator('html').getAttribute('lang'), /^zh-CN/);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  assert.ok(overflow <= 1, `横向溢出 ${overflow}px`);
  console.log('PASS 部署地址可访问、语言与布局正常');

  await page.evaluate(() => navigator.serviceWorker.ready);
  const scope = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).scope,
  );
  assert.equal(scope, new URL(url).href);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const scriptUrl = await page.evaluate(
    () => navigator.serviceWorker.controller.scriptURL,
  );
  assert.ok(scriptUrl.endsWith(`${basePath}sw.js`));
  console.log('PASS 离线缓存注册在部署子路径内');

  await context.setOffline(true);
  await page.reload();
  await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 });
  await context.setOffline(false);
  await page.reload();
  await page.getByRole('heading', { level: 1 }).waitFor();
  console.log('PASS 断网后仍可重载');

  await page
    .locator('.sidebar-bottom')
    .getByRole('button', { name: '设置与备份' })
    .click();
  await page.getByRole('heading', { name: /服务器快照/ }).waitFor();
  const health = await page.evaluate(async (target) => {
    const r = await fetch(`${target}api/health`, { cache: 'no-store' });
    return { status: r.status, body: await r.json() };
  }, url);
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);
  console.log('PASS 设置页包含服务器快照，健康检查可访问');

  if (token) {
    await page.getByLabel('服务器地址').fill(url);
    await page.getByLabel('访问令牌').fill(token);
    await page.getByRole('button', { name: '测试连接' }).click();
    await page.getByRole('status').filter({ hasText: '服务器可用' }).waitFor();
    await page.getByLabel('怎么称呼你').fill('部署测试');
    await page.getByRole('button', { name: '上传到服务器' }).click();
    await page
      .getByRole('status')
      .filter({ hasText: '已上传云端快照' })
      .waitFor();
    const remote = await page.evaluate(async (target) => {
      const config = JSON.parse(localStorage.getItem('life-os:server'));
      const r = await fetch(`${target}api/snapshot`, {
        headers: { Authorization: `Bearer ${config.token}` },
      });
      return (await r.json()).data.settings.name;
    }, url);
    assert.equal(remote, '部署测试');
    await page.getByLabel('怎么称呼你').fill('本地改动');
    await page.getByRole('button', { name: '从服务器恢复' }).click();
    await page.getByRole('status').filter({ hasText: '导入成功' }).waitFor();
    assert.equal(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem('life-os:v1')).settings.name,
      ),
      '部署测试',
    );
    console.log('PASS 快照上传、取回与导入前快照');
  } else {
    console.log('SKIP 未设置 DEPLOY_TOKEN，跳过快照写入往返');
  }

  assert.deepEqual(errors, []);
  console.log('PASS 无浏览器运行时异常');
  console.log('部署验证完成。');
} finally {
  await browser.close();
}
