import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const executablePath =
  process.env.BROWSER_PATH ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].find(existsSync);
if (!executablePath)
  throw Error('请通过 BROWSER_PATH 指定 Chromium / Chrome / Edge 可执行文件');
// The preview server exists only for this test run, and is terminated in finally.
const server = spawn(
  process.execPath,
  [
    path.join(root, 'node_modules/vite/bin/vite.js'),
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    '5178',
    '--strictPort',
  ],
  { cwd: root, stdio: 'pipe' },
);
let browser;
const errors = [];
const key = 'life-os:v1';
try {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch('http://127.0.0.1:5178');
      if (r.ok) break;
    } catch {}
    if (i === 99) throw Error('测试服务启动失败');
    await delay(100);
  }
  browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const nav = async (name) =>
    page
      .locator('.sidebar nav')
      .getByRole('button', { name, exact: true })
      .click();
  const settings = async () =>
    page
      .locator('.sidebar-bottom')
      .getByRole('button', { name: '设置与备份' })
      .click();
  const data = () =>
    page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  await page.goto('http://127.0.0.1:5178');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  mkdirSync(path.join(root, 'screenshots'), { recursive: true });
  await page.screenshot({
    path: path.join(root, 'screenshots/desktop.png'),
    fullPage: true,
  });
  assert.equal((await data()).tasks.length, 3);
  console.log('PASS 初次访问演示数据');
  await settings();
  await page.getByRole('button', { name: '清空全部数据', exact: true }).click();
  assert.equal((await data()).tasks.length, 0);
  await page.getByRole('button', { name: '载入演示数据', exact: true }).click();
  assert.equal((await data()).tasks.length, 3);
  await page.getByRole('button', { name: '清空全部数据', exact: true }).click();
  await nav('任务与计划');
  await page.getByRole('button', { name: '添加任务', exact: true }).click();
  await page.getByLabel('名称', { exact: true }).fill('端到端测试任务');
  await page.getByLabel('领域', { exact: true }).selectOption('学习');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page
    .getByRole('button', { name: '完成 端到端测试任务', exact: true })
    .click();
  assert.equal((await data()).tasks[0].done, true);
  await page.reload();
  await nav('任务与计划');
  await page
    .getByRole('button', { name: '取消完成 端到端测试任务', exact: true })
    .click();
  assert.equal((await data()).tasks[0].done, false);
  await page
    .getByRole('button', { name: '端到端测试任务', exact: true })
    .click();
  await page.getByLabel('名称', { exact: true }).fill('编辑后的测试任务');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  assert.equal((await data()).tasks[0].title, '编辑后的测试任务');
  console.log('PASS 任务新增、完成、编辑、刷新恢复');
  await nav('习惯养成');
  await page.getByRole('button', { name: '新的习惯', exact: true }).click();
  await page.getByLabel('习惯名称').fill('测试阅读');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page
    .getByRole('button', { name: '打卡 测试阅读', exact: true })
    .click();
  assert.equal((await data()).habits[0].days.length, 1);
  await page
    .getByRole('button', { name: '取消打卡 测试阅读', exact: true })
    .click();
  assert.equal((await data()).habits[0].days.length, 0);
  console.log('PASS 习惯打卡与取消');
  await nav('日常账本');
  await page.getByRole('button', { name: '记一笔', exact: true }).click();
  await page.getByLabel('这笔钱花在了哪里').fill('测试电脑');
  await page.getByLabel('金额（元）', { exact: true }).fill('3650');
  await page.getByLabel('成本分摊天数').fill('365');
  await page.getByLabel('分类', { exact: true }).selectOption('购物');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  assert.equal((await data()).expenses[0].days, 365);
  await page.getByText('每天 ¥10.00', { exact: false }).waitFor();
  console.log('PASS 支出与大件摊销');
  await nav('我的资产');
  await page.getByRole('button', { name: '添加资产', exact: true }).click();
  await page.getByLabel('账户名称').fill('测试银行');
  await page.getByLabel('人民币余额（负债填负数）').fill('12000');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('button', { name: '调整余额', exact: true }).click();
  await page.getByLabel('人民币余额（负债填负数）').fill('15000');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  assert.equal((await data()).assets[0].amount, 15000);
  console.log('PASS 资产与余额编辑');
  // 常用账户模板：点一下预填名称与稳定性，金额仍由使用者填。
  await page.getByRole('button', { name: '微信零钱', exact: true }).click();
  assert.equal(await page.getByLabel('账户名称').inputValue(), '微信零钱');
  assert.equal(
    await page.getByRole('checkbox', { name: /计入稳定资产/ }).isChecked(),
    true,
  );
  await page.getByLabel('人民币余额（负债填负数）').fill('13.20');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page
    .locator('.asset-row')
    .filter({ hasText: '微信零钱' })
    .getByText('¥ 13.20')
    .waitFor();
  await page.getByRole('button', { name: '亲属卡', exact: true }).click();
  assert.equal(
    await page.getByRole('checkbox', { name: /计入稳定资产/ }).isChecked(),
    false,
  );
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await page
    .getByRole('button', { name: '删除 微信零钱', exact: true })
    .click();
  assert.equal(
    (await data()).assets.some((a) => a.name === '微信零钱'),
    false,
  );
  console.log('PASS 常用账户模板（预填名称、稳定性与金额录入）');
  await nav('自由指南针');
  await page.getByLabel('计划支出（元）').fill('3000');
  await page.locator('.sim-result strong').waitFor();
  assert.ok(
    (await page.locator('.sim-result strong').textContent()).includes('天自由'),
  );
  console.log('PASS 自由试算');
  await nav('随手记录');
  await page.getByRole('button', { name: '写点什么', exact: true }).click();
  await page.getByLabel('标题', { exact: true }).fill('测试笔记');
  await page
    .getByLabel('正文（纯文本）')
    .fill('<script>window.XSS=true</script>\n一条不丢失的想法');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  assert.equal(await page.evaluate(() => window.XSS), undefined);
  await page.locator('.note-link').filter({ hasText: '测试笔记' }).click();
  await page.getByLabel('标题', { exact: true }).fill('修改后的笔记');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  assert.equal((await data()).notes[0].title, '修改后的笔记');
  console.log('PASS 笔记编辑与 XSS 安全');
  await nav('专注时光');
  await page.getByRole('button', { name: '开始专注', exact: true }).click();
  assert.ok((await data()).timer.endAt > Date.now());
  await delay(1200);
  await page.getByRole('button', { name: '暂停一下', exact: true }).click();
  assert.ok((await data()).timer.remaining < 1500);
  await page
    .getByRole('button', { name: '提前结束并保存', exact: true })
    .click();
  assert.ok((await data()).sessions[0].seconds > 0);
  console.log('PASS 专注开始、暂停、保存');
  // Simulate returning after a completed session. This uses the same persisted format as a real timer.
  await page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    s.timer.endAt = Date.now() - 1000;
    s.timer.remaining = 1500;
    localStorage.setItem(k, JSON.stringify(s));
  }, key);
  await page.reload();
  await delay(1300);
  assert.equal((await data()).sessions.length, 2);
  await page.reload();
  await delay(1300);
  assert.equal((await data()).sessions.length, 2);
  console.log('PASS 关闭 / 刷新后专注结算且不重复计入');
  await settings();
  await page.getByLabel('怎么称呼你').fill('测试朋友');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 JSON 备份' }).click();
  const download = await downloadPromise;
  const backup = JSON.parse(readFileSync(await download.path(), 'utf8'));
  assert.equal(backup.data.settings.name, '测试朋友');
  await page.getByRole('button', { name: '清空全部数据', exact: true }).click();
  assert.equal((await data()).notes.length, 0);
  await page.locator('input[type=file]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page.getByRole('status').filter({ hasText: '导入成功' }).waitFor();
  assert.equal((await data()).notes[0].title, '修改后的笔记');
  await page.locator('input[type=file]').setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"version":1}'),
  });
  await page.getByRole('status').filter({ hasText: '导入失败' }).waitFor();
  assert.equal((await data()).settings.name, '测试朋友');
  console.log('PASS 设置、导出、清空、导入、拒绝损坏备份');
  const tab = await context.newPage();
  await tab.goto('http://127.0.0.1:5178');
  await tab.getByRole('heading', { level: 1 }).waitFor();
  await page.getByLabel('怎么称呼你').fill('多标签测试');
  await tab.waitForFunction(
    (k) =>
      document
        .querySelector('h1')
        ?.textContent.includes(
          JSON.parse(localStorage.getItem(k)).settings.name,
        ),
    key,
  );
  await tab.close();
  console.log('PASS 同浏览器标签页更新');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  try {
    await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 10000 });
  } catch (e) {
    console.log(
      'OFFLINE DEBUG',
      errors,
      await page.content(),
      await page.evaluate(async () => {
        const c = await caches.open('life-os-shell-v1');
        return (await c.keys()).map((r) => r.url);
      }),
    );
    throw e;
  }
  await context.setOffline(false);
  console.log('PASS 构建版离线重载');
  assert.ok(
    await page.evaluate(() => localStorage.getItem('life-os:before-import')),
  );
  await settings();
  await page.getByRole('button', { name: '清空全部数据', exact: true }).click();
  assert.equal(
    await page.evaluate(() => localStorage.getItem('life-os:before-import')),
    null,
  );
  assert.equal((await data()).tasks.length, 0);
  console.log('PASS 清空同时移除导入前快照');
  // Corrupted local storage must never be silently replaced by demo or blank state.
  const isolated = await browser.newContext();
  const damaged = await isolated.newPage();
  await damaged.goto('http://127.0.0.1:5178');
  await damaged.evaluate(
    (k) => localStorage.setItem(k, 'corrupted-original'),
    key,
  );
  await damaged.reload();
  await damaged.getByRole('alert').waitFor();
  assert.equal(
    await damaged.evaluate((k) => localStorage.getItem(k), key),
    'corrupted-original',
  );
  await isolated.close();
  console.log('PASS 损坏本地数据不被覆盖');
  const mobile = await browser.newContext({
    viewport: { width: 347, height: 715 },
    isMobile: true,
    deviceScaleFactor: 1,
  });
  const phone = await mobile.newPage();
  phone.on('pageerror', (e) => errors.push(e.message));
  await phone.goto('http://127.0.0.1:5178');
  await phone.getByRole('heading', { level: 1 }).waitFor();
  await phone.screenshot({
    path: path.join(root, 'screenshots/mobile.png'),
    fullPage: true,
  });
  assert.equal(
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  for (const name of [
    '任务与计划',
    '专注时光',
    '习惯养成',
    '日常账本',
    '我的资产',
    '自由指南针',
    '随手记录',
    '设置与备份',
  ]) {
    await phone.getByRole('button', { name: '打开导航' }).click();
    await phone
      .locator('.sidebar')
      .getByRole('button', { name, exact: true })
      .click();
    await phone.getByRole('heading', { name, level: 1 }).waitFor();
    assert.equal(
      await phone.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      `${name} 手机横向溢出`,
    );
  }
  console.log('PASS 手机导航与所有模块横向布局');
  assert.deepEqual(errors, []);
  console.log('PASS 无浏览器运行时异常');
  console.log(
    '全部 E2E 测试通过。截图：screenshots/desktop.png、screenshots/mobile.png',
  );
} finally {
  if (browser) await browser.close();
  server.kill();
}
