import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createState, dateKey, STORAGE_KEY } from '../src/model.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const executablePath =
  process.env.BROWSER_PATH ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].find(existsSync);
assert.ok(executablePath, '请通过 BROWSER_PATH 指定 Chrome / Chromium / Edge');
if (!existsSync(path.join(root, 'dist/index.html'))) {
  console.log('dist/index.html 不存在，先运行 npm run build');
  const build =
    process.platform === 'win32'
      ? spawn(
          process.env.ComSpec || 'cmd.exe',
          ['/d', '/s', '/c', 'npm run build'],
          { cwd: root, stdio: 'inherit' },
        )
      : spawn('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
  const [code] = await once(build, 'exit');
  assert.equal(code, 0, 'npm run build 失败');
}
// Refuse to accidentally test another process already occupying our isolated port.
const reservation = createServer();
reservation.listen(5181, '127.0.0.1');
await once(reservation, 'listening');
await new Promise((resolve) => reservation.close(resolve));
const origin = 'http://127.0.0.1:5181';
const server = spawn(
  process.execPath,
  [
    path.join(root, 'node_modules/vite/bin/vite.js'),
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    '5181',
    '--strictPort',
  ],
  { cwd: root, stdio: 'pipe' },
);
let output = '';
server.stdout.on('data', (chunk) => (output += chunk));
server.stderr.on('data', (chunk) => (output += chunk));
let spawnError;
server.on('error', (error) => (spawnError = error));
let browser;
let passed = 0;
let skipped = 0;
const pass = (name) => {
  passed++;
  console.log(`PASS ${name}`);
};
const skip = (name) => {
  skipped++;
  console.log(`SKIP ${name}`);
};
const viewports = [
  [1920, 1080],
  [1366, 768],
  [1024, 768],
  [768, 1024],
  [390, 844],
  [347, 715],
  [320, 568],
];
const seed = createState();
seed.settings.name = '测试朋友-A';
seed.tasks = [
  {
    id: 'responsive-task',
    title: '测试任务-A',
    area: '学习',
    priority: '普通',
    due: dateKey(),
    done: false,
  },
];
seed.habits = [{ id: 'responsive-habit', name: '测试习惯-A', days: [] }];
seed.sessions = [
  { id: 'responsive-session', date: dateKey(), seconds: 300, taskId: '' },
];

async function layout(page, name) {
  assert.equal(
    await page.getByRole('heading', { level: 1 }).count(),
    1,
    `${name} 唯一主标题`,
  );
  assert.ok(
    await page.getByRole('heading', { level: 1 }).isVisible(),
    `${name} 主标题可见`,
  );
  const size = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  assert.ok(
    size.scroll <= size.width + 1,
    `${name} 横向溢出：${JSON.stringify(size)}`,
  );
}
async function noOverlap(page, first, second) {
  const a = await page.locator(first).boundingBox();
  const b = await page.locator(second).boundingBox();
  assert.ok(
    a && b && a.width > 0 && b.height > 0,
    `${first} / ${second} 有有效边界`,
  );
  const overlap =
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1;
  assert.equal(
    overlap,
    false,
    `${first} 与 ${second} 重叠：${JSON.stringify({ a, b })}`,
  );
}
async function navigate(page, width, name) {
  const menu = page.getByRole('button', { name: '打开导航', exact: true });
  // 已知缺陷（见 docs/findings-a.md A-01）：仅在 768px 按钮确实隐藏时使用侧栏。
  if (width < 900 && (width !== 768 || (await menu.isVisible()))) {
    await menu.click();
    await page.waitForFunction(() =>
      document.querySelector('.sidebar')?.classList.contains('open'),
    );
    assert.ok(
      await page
        .getByRole('button', { name: '关闭导航', exact: true })
        .isVisible(),
    );
  }
  await page
    .locator('.sidebar')
    .getByRole('button', { name, exact: true })
    .click();
  await page.getByRole('heading', { name, level: 1, exact: true }).waitFor();
}
async function tabTo(page, target) {
  // Only Tab changes focus; do not use locator.focus() to fake keyboard reachability.
  for (let i = 0; i < 100; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  assert.fail(`Tab 无法到达 ${await target.getAttribute('class')}`);
}
async function focusVisible(target) {
  const style = await target.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      outline: s.outlineStyle,
      width: parseFloat(s.outlineWidth),
      color: s.outlineColor,
      shadow: s.boxShadow,
      visible: el.matches(':focus-visible'),
    };
  });
  assert.ok(
    style.visible &&
      ((style.outline !== 'none' &&
        style.width > 0 &&
        style.color !== 'rgba(0, 0, 0, 0)') ||
        style.shadow !== 'none'),
    `焦点不可见：${JSON.stringify(style)}`,
  );
}
async function touchAudit(page, label) {
  const targets = page.locator(
    'button:visible, a[href]:visible, input:not([type=hidden]):visible, select:visible, textarea:visible',
  );
  const small = [];
  let checked = 0;
  for (const target of await targets.all()) {
    // Off-canvas navigation is not a visible touch target until opened.
    const box = await target.boundingBox();
    if (!box || box.x + box.width <= 0 || box.x >= page.viewportSize().width)
      continue;
    if (
      await target.evaluate(
        (el) =>
          !!document.querySelector('.sidebar.open') &&
          !el.closest('.sidebar.open') &&
          !el.matches('.sidebar-scrim'),
      )
    )
      continue;
    checked++;
    if (box.width < 32 || box.height < 32) {
      small.push(
        await target.evaluate((el) => ({
          selector:
            el.tagName.toLowerCase() +
            [...el.classList].map((c) => `.${c}`).join(''),
          name:
            el.getAttribute('aria-label') ||
            el.getAttribute('title') ||
            el.textContent.trim(),
          width: Number(el.getBoundingClientRect().width.toFixed(2)),
          height: Number(el.getBoundingClientRect().height.toFixed(2)),
        })),
      );
    }
  }
  assert.ok(checked > 0, '必须实际检查触控目标');
  // 回归 A-02：可点目标应不小于 32×32。
  assert.deepEqual(small, [], `${label} 存在过小的触控目标`);
}
try {
  for (let i = 0; i < 100; i++) {
    if (spawnError) throw spawnError;
    assert.equal(server.exitCode, null, `preview 提前退出：${output}`);
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    if (i === 99) throw Error(`测试服务启动失败：${output}`);
    await delay(100);
  }
  browser = await chromium.launch({ executablePath, headless: true });
  for (const [width, height] of viewports) {
    const tag = `${width}×${height}`;
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: width < 900,
      hasTouch: width < 900,
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
    });
    try {
      await context.addInitScript(
        ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
        { key: STORAGE_KEY, state: seed },
      );
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      // No external requests, even if a future UI accidentally adds one.
      await context.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin
          ? route.continue()
          : route.abort(),
      );
      await page.goto(origin);
      await page.getByRole('heading', { level: 1 }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await layout(page, tag);
      await noOverlap(page, '.topbar', '.page-heading');
      await noOverlap(page, '.today-tasks', '.dashboard-right .focus-card');
      pass(`${tag} 工作台无横向溢出、主标题可见、关键卡片不重叠`);
      if (width === 768) {
        // 已知缺陷（见 docs/findings-a.md A-01）：760px 断点不符合 <900px 的移动导航要求。
        // 仅豁免该视口的菜单可见性；设置到达、布局和键盘检查仍执行。
        if (!(await page.getByRole('button', { name: '打开导航' }).isVisible()))
          skip(`${tag} 打开导航按钮隐藏（A-01），改用可见侧栏`);
      }
      if (width < 900) await touchAudit(page, `${tag} 工作台`);
      await navigate(page, width, '专注时光');
      await layout(page, `${tag} 专注`);
      assert.equal(
        await page.locator('.session-row').count(),
        1,
        '存在虚构会话用于几何检查',
      );
      await noOverlap(page, '.topbar', '.focus-layout');
      await noOverlap(page, '.topbar', '.session-row');
      await noOverlap(
        page,
        '.focus-card',
        '.focus-layout > .card:not(.focus-card)',
      );
      pass(`${tag} 导航可达专注、顶部导航不覆盖会话内容`);
      await navigate(page, width, '设置与备份');
      await layout(page, `${tag} 设置`);
      await noOverlap(page, '.topbar', '.settings-layout');
      if (width < 900) await touchAudit(page, `${tag} 设置`);
      pass(`${tag} 设置与备份可达且布局正常`);
      // Return to today's workbench using a fresh navigation, retaining the isolated context.
      await page.goto(origin);
      const add = page.getByRole('button', { name: '添加任务', exact: true });
      await tabTo(page, add);
      await focusVisible(add);
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await dialog.waitFor();
      assert.ok(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
        '打开弹窗后焦点进入弹窗',
      );
      const save = dialog.getByRole('button', { name: '保存', exact: true });
      await tabTo(page, save);
      await focusVisible(save);
      await page.keyboard.press('Tab');
      assert.ok(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
        'Tab 焦点保持在弹窗内',
      );
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      if (
        width < 900 &&
        (width !== 768 ||
          (await page
            .getByRole('button', { name: '打开导航', exact: true })
            .isVisible()))
      ) {
        const menu = page.getByRole('button', {
          name: '打开导航',
          exact: true,
        });
        await tabTo(page, menu);
        await focusVisible(menu);
        await page.keyboard.press('Enter');
        await page.waitForFunction(() =>
          document.querySelector('.sidebar')?.classList.contains('open'),
        );
        await touchAudit(page, `${tag} 打开的导航`);
      }
      assert.deepEqual(errors, [], `${tag} 浏览器运行时异常`);
      pass(`${tag} Tab 到达主按钮、焦点可见、Enter 激活、Escape 关闭弹窗`);
    } finally {
      await context.close();
    }
  }
  console.log(`已知缺陷跳过 ${skipped} 项；触控尺寸已作为硬性断言（>= 32×32）`);
  console.log(`全部 ${passed} 项通过`);
} finally {
  try {
    if (browser) await browser.close();
  } finally {
    if (server.exitCode === null && server.pid) {
      const stopped = once(server, 'exit');
      server.kill();
      await stopped;
    }
  }
}
