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
assert.ok(
  existsSync(path.join(root, 'dist/index.html')),
  '需要现有 dist 构建，请先运行 npm run build',
);
const reservation = createServer();
reservation.listen(5182, '127.0.0.1');
await once(reservation, 'listening');
await new Promise((resolve) => reservation.close(resolve));
const origin = 'http://127.0.0.1:5182';
const server = spawn(
  process.execPath,
  [
    path.join(root, 'node_modules/vite/bin/vite.js'),
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    '5182',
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
let audited = 0;
const errors = [];
const issues = {
  graphics: [],
  controls: [],
  fields: [],
  ids: [],
  headings: [],
};
const pass = (name) => {
  passed++;
  console.log(`PASS ${name}`);
};
function verify(name, problems, known = () => false) {
  assert.deepEqual(
    problems.filter((problem) => !known(problem)),
    [],
    `${name} 出现未豁免的问题`,
  );
  if (problems.length) {
    skipped++;
    console.log(
      `SKIP ${name}：${problems.length} 处已知问题（见 docs/findings-a.md）；未豁免部分已断言`,
    );
  } else pass(name);
}
const seed = createState();
seed.settings.name = '测试朋友-A';
seed.tasks = [
  {
    id: 'a11y-task',
    title: '测试任务-A',
    area: '学习',
    priority: '普通',
    due: dateKey(),
    done: false,
  },
];
seed.habits = [{ id: 'a11y-habit', name: '测试习惯-A', days: [] }];
seed.expenses = [
  {
    id: 'a11y-expense',
    title: '测试支出-A',
    amount: 20,
    category: '餐饮',
    date: dateKey(),
    days: 1,
  },
];
seed.assets = [
  { id: 'a11y-asset', name: '测试账户-A', amount: 1000, stable: true },
];
seed.notes = [
  {
    id: 'a11y-note',
    title: '测试笔记-A',
    body: '测试正文-A',
    kind: '想法',
    updated: new Date().toISOString(),
  },
];
seed.sessions = [
  { id: 'a11y-session', date: dateKey(), seconds: 300, taskId: '' },
];

async function audit(page, state) {
  audited++;
  assert.equal(
    await page.locator('html').getAttribute('lang'),
    'zh-CN',
    `${state} lang`,
  );
  assert.ok((await page.title()).trim(), `${state} 文档标题非空`);
  // Playwright 1.65 removed page.accessibility.snapshot(); ariaSnapshot/getByRole
  // use the browser accessibility tree, rather than treating textContent as a name.
  for (const control of await page
    .locator(
      'button:visible, a[href]:visible, [role=button]:visible, [role=link]:visible',
    )
    .all()) {
    const snapshot = await control.ariaSnapshot();
    if (!/^- (?:button|link) "[^"\n]*\S[^"\n]*"/u.test(snapshot)) {
      issues.controls.push({
        state,
        html: await control.evaluate((el) => el.outerHTML.slice(0, 300)),
        snapshot,
      });
    }
  }
  const result = await page.evaluate(() => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      return (
        s.display !== 'none' &&
        s.visibility !== 'hidden' &&
        el.getClientRects().length > 0
      );
    };
    const labelled = (el) =>
      (el.getAttribute('aria-label') || '').trim() ||
      (el.getAttribute('aria-labelledby') || '')
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent || '')
        .join(' ')
        .trim();
    const graphics = [...document.querySelectorAll('img,svg')]
      .filter(
        (el) =>
          !el.closest('[aria-hidden="true"]') &&
          !labelled(el) &&
          !(el.tagName === 'IMG'
            ? (el.getAttribute('alt') || '').trim()
            : el.querySelector('title')?.textContent.trim()),
      )
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        class: el.getAttribute('class') || '',
      }));
    // Hidden file picker is intentionally absent from the accessibility tree;
    // its visible '导入备份' trigger is checked as a button above.
    const fields = [
      ...document.querySelectorAll('input:not([type=hidden]),select,textarea'),
    ]
      .filter(visible)
      .filter(
        (el) =>
          !labelled(el) &&
          ![...(el.labels || [])].some((label) => label.textContent.trim()),
      )
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        placeholder: el.getAttribute('placeholder'),
        parent: el.parentElement.className,
      }));
    const counts = new Map();
    for (const el of document.querySelectorAll('[id]'))
      counts.set(el.id, (counts.get(el.id) || 0) + 1);
    const ids = [...counts]
      .filter(([id, count]) => id && count > 1)
      .map(([id, count]) => ({ id, count }));
    const headings = [];
    let previous = 0;
    for (const el of [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(
      visible,
    )) {
      const level = Number(el.tagName.slice(1));
      if ((!previous && level !== 1) || (previous && level > previous + 1))
        headings.push({
          from: previous,
          to: level,
          text: el.textContent.trim(),
        });
      previous = level;
    }
    return { graphics, fields, ids, headings };
  });
  for (const key of Object.keys(result))
    issues[key].push(...result[key].map((item) => ({ state, ...item })));
}

// Alpha-composite computed backgrounds from the root down, then apply the WCAG
// sRGB transfer function. Gradients/images are rejected, never treated as white.
async function contrast(page, selector) {
  const sample = await page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const parse = (value) => {
        const parts = value.match(/[\d.]+/g)?.map(Number);
        if (!parts || parts.length < 3) throw Error(`不支持颜色 ${value}`);
        return [parts[0], parts[1], parts[2], parts[3] ?? 1];
      };
      const over = (front, back) =>
        front
          .slice(0, 3)
          .map((c, i) => c * front[3] + back[i] * (1 - front[3]));
      const chain = [];
      for (let node = el; node; node = node.parentElement) chain.unshift(node);
      let background = [255, 255, 255];
      for (const node of chain) {
        const style = getComputedStyle(node);
        if (style.backgroundImage !== 'none' || Number(style.opacity) !== 1)
          throw Error('抽检不支持渐变、图片或元素透明度');
        background = over(parse(style.backgroundColor), background);
      }
      const foreground = over(parse(getComputedStyle(el).color), background);
      return { text: el.textContent.trim(), foreground, background };
    });
  const luminance = (rgb) =>
    rgb
      .map((c) => c / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const a = luminance(sample.foreground),
    b = luminance(sample.background);
  return {
    selector,
    ...sample,
    ratio: Number(
      ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(3),
    ),
  };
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
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    serviceWorkers: 'block',
  });
  try {
    await context.addInitScript(
      ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
      { key: STORAGE_KEY, state: seed },
    );
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(origin);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await audit(page, '今日工作台');
    const samples = [
      await contrast(page, '.page-heading p'),
      await contrast(page, '.task-title'),
    ];
    const modalCases = [
      ['今日工作台', '添加任务'],
      ['今日工作台', '记下一个特别的日子'],
      ['习惯养成', '新的习惯'],
      ['日常账本', '记一笔'],
      ['我的资产', '添加资产'],
      ['随手记录', '写点什么'],
    ];
    const nav = async (name) => {
      await page
        .locator('.sidebar')
        .getByRole('button', { name, exact: true })
        .click();
      if (name !== '今日工作台')
        await page
          .getByRole('heading', { name, level: 1, exact: true })
          .waitFor();
    };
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
      await nav(name);
      await audit(page, name);
    }
    for (const selector of [
      '.settings-copy',
      '.settings-layout p.small.muted',
      '.info-note span',
    ])
      samples.push(await contrast(page, selector));
    for (const [name, button] of modalCases) {
      await nav(name);
      await page.getByRole('button', { name: button, exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor();
      assert.equal(await dialog.getAttribute('aria-modal'), 'true');
      assert.match(
        await dialog.ariaSnapshot(),
        /^- dialog "[^"\n]+"/u,
        '弹窗有可访问名称',
      );
      assert.ok(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
        '弹窗初始焦点位于内部',
      );
      await audit(page, `${name}/${button}弹窗`);
      if (button === '添加任务') {
        await page.getByLabel('名称', { exact: true }).fill('测试任务-Toast-A');
        await dialog.getByRole('button', { name: '保存', exact: true }).click();
        const toast = page.locator('.toast');
        await toast.waitFor();
        assert.ok((await toast.textContent()).trim(), 'toast 有文本');
        assert.ok(
          await toast.evaluate(
            (el) =>
              el.getAttribute('role') === 'status' ||
              ['polite', 'assertive'].includes(el.getAttribute('aria-live')),
          ),
          'toast 使用 role=status 或有效 aria-live',
        );
        assert.ok(
          (await page.getByRole('status').count()) > 0,
          'ARIA 查询能发现 toast',
        );
        await audit(page, '保存任务后的toast');
        pass('toast 有内容且通过 role=status 向辅助技术播报');
      } else
        await dialog
          .getByRole('button', { name: '关闭弹窗', exact: true })
          .click();
    }
    console.log(`INFO 已审计 ${audited} 个页面/弹窗/toast 状态`);
    console.log(`INFO 对比度抽检 ${JSON.stringify(samples)}`);
    console.log(`INFO 标签问题 ${JSON.stringify(issues.fields)}`);
    pass(`${audited} 个状态的 lang 均为 zh-CN`);
    pass(`${audited} 个状态的文档标题非空`);
    verify('所有按钮/链接有可读 accessible name（ARIA 树）', issues.controls);
    verify('页面无重复 id', issues.ids);
    pass('六种弹窗均有 dialog 名称、aria-modal 和正确初始焦点');
    // 已知缺陷（见 docs/findings-a.md A-03）：仅豁免 lucide 装饰 SVG；新增 img 或其他 SVG 仍失败。
    verify(
      '每个 img/svg 有名称或 aria-hidden',
      issues.graphics,
      (p) => p.tag === 'svg' && p.class.split(/\s+/).includes('lucide'),
    );
    // 已知缺陷（见 docs/findings-a.md A-04）：只允许已复现的 h1→h3 跳级，其他层级错误照常失败。
    verify(
      '标题层级从 h1 开始且不跳级',
      issues.headings,
      (p) => p.from === 1 && p.to === 3,
    );
    // 已知缺陷（见 docs/findings-a.md A-05）：搜索框只有 placeholder，没有有效 label。
    verify(
      '所有可见表单控件有 label 或 aria-label',
      issues.fields,
      (p) =>
        p.tag === 'input' &&
        p.parent === 'search' &&
        ['搜索任务…', '搜索账单…', '搜索标题或正文…'].includes(p.placeholder),
    );
    // 已知缺陷（见 docs/findings-a.md A-06）：只豁免已记录的低对比正文选择器。
    verify(
      '正文与背景对比度 >= 4.5',
      samples.filter((s) => s.ratio < 4.5),
      (s) =>
        [
          '.page-heading p',
          '.settings-copy',
          '.settings-layout p.small.muted',
          '.info-note span',
        ].includes(s.selector),
    );
    assert.deepEqual(errors, [], '浏览器运行时异常');
    pass('所有审计状态无浏览器运行时异常');
  } finally {
    await context.close();
  }
  console.log(`已知缺陷规则跳过 ${skipped} 项（不计入通过）`);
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
