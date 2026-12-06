import React, {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  CircleHelp,
  CloudDownload,
  CloudUpload,
  Download,
  Flame,
  Flower2,
  Heart,
  LayoutDashboard,
  Leaf,
  ListTodo,
  Menu,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Sprout,
  Sun,
  Target,
  Timer,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  X,
  NotebookPen,
  Landmark,
} from 'lucide-react';
import {
  STORAGE_KEY,
  createState,
  dateKey,
  dayRange,
  uid,
  finance,
  parseBackup,
  habitStreak,
} from './model.mjs';
import type { State, Page, Task, Note } from './types';
import { App as NativeApp } from '@capacitor/app';
import {
  basePath,
  checkServer,
  downloadSnapshot,
  isAndroid,
  loadServerConfig,
  NativeBackup,
  saveBackup,
  saveServerConfig,
  uploadSnapshot,
} from './platform';
import { hideDecorativeIcons } from './a11y';
import './style.css';

type AssetPreset = { name: string; stable: boolean };
const ASSET_PRESETS: AssetPreset[] = [
  { name: '微信零钱', stable: true },
  { name: '零钱通', stable: true },
  { name: '小金罐', stable: true },
  { name: '银行卡', stable: true },
  { name: '支付宝余额', stable: true },
  { name: '亲属卡', stable: false },
  { name: '零花钱', stable: false },
];

const nav = [
  {
    group: '我的一天',
    items: [
      { id: 'today', name: '今日工作台', icon: LayoutDashboard },
      { id: 'tasks', name: '任务与计划', icon: ListTodo },
      { id: 'focus', name: '专注时光', icon: Timer },
      { id: 'habits', name: '习惯养成', icon: Sprout },
    ],
  },
  {
    group: '钱与自由',
    items: [
      { id: 'expenses', name: '日常账本', icon: Wallet },
      { id: 'assets', name: '我的资产', icon: Landmark },
      { id: 'freedom', name: '自由指南针', icon: TrendingUp },
    ],
  },
  {
    group: '长期生长',
    items: [{ id: 'notes', name: '随手记录', icon: NotebookPen }],
  },
];
const titles: Record<Page, string> = {
  today: '今日工作台',
  tasks: '任务与计划',
  focus: '专注时光',
  habits: '习惯养成',
  expenses: '日常账本',
  assets: '我的资产',
  freedom: '自由指南针',
  notes: '随手记录',
  settings: '设置与备份',
};
const money = (n: number) =>
  new Intl.NumberFormat('zh-CN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }).format(n);
const fmtTime = (n: number) =>
  `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const todayLabel = (date: string) =>
  new Date(date + 'T00:00:00').toLocaleDateString('zh-CN', {
    month: 'long',
    day: 'numeric',
  });
const daysAway = (date: string) =>
  Math.round(
    (new Date(date + 'T00:00:00').getTime() -
      new Date(dateKey() + 'T00:00:00').getTime()) /
      86400000,
  );
const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="field">
    <span>{label}</span>
    {React.isValidElement(children)
      ? React.cloneElement(
          children as React.ReactElement<{ 'aria-label': string }>,
          { 'aria-label': label },
        )
      : children}
  </label>
);
function Empty({
  icon: Icon = Leaf,
  title,
  detail,
}: {
  icon?: typeof Leaf;
  title: string;
  detail?: string;
}) {
  return (
    <div className="empty">
      <Icon size={30} />
      <b>{title}</b>
      <span>{detail || '从一件小事开始，慢慢积累。'}</span>
    </div>
  );
}
function App() {
  const loadError = useRef('');
  const [state, setState] = useState<State>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? parseBackup(raw) : (createState(true) as State);
    } catch {
      loadError.current =
        '本机数据读取失败。为避免覆盖原数据，已暂停自动保存；请先导出原始数据或导入有效备份。';
      return createState(false) as State;
    }
  });
  const [storageBlocked, setStorageBlocked] = useState(!!loadError.current);
  const [server, setServer] = useState(loadServerConfig);
  const [serverBusy, setServerBusy] = useState('');
  const [page, setPage] = useState<Page>('today');
  const [mobile, setMobile] = useState(false);
  const [modal, setModal] = useState<
    null | 'task' | 'habit' | 'expense' | 'asset' | 'note' | 'event'
  >(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [assetPreset, setAssetPreset] = useState<AssetPreset | null>(null);
  const [toast, setToast] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('全部');
  const [clock, setClock] = useState(Date.now());
  const [noteDraft, setNoteDraft] = useState<Note | null>(null);
  const [simCost, setSimCost] = useState('');
  const importRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const today = dateKey(new Date(clock));
  const stats = finance(state, new Date(clock));
  const notify = (message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 4000);
  };
  useEffect(() => {
    if (storageBlocked) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      setStorageBlocked(true);
      notify('无法保存：浏览器空间不足或存储被禁用，请立即导出备份。');
    }
  }, [state, storageBlocked]);
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );
  useEffect(() => {
    const listener = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const incoming = parseBackup(e.newValue);
          setState(incoming);
          notify('已载入另一标签页的更新');
        } catch {
          setStorageBlocked(true);
        }
      }
    };
    window.addEventListener('storage', listener);
    return () => window.removeEventListener('storage', listener);
  }, []);
  useEffect(() => {
    if (state.timer.endAt !== null && clock >= state.timer.endAt) {
      const ended = state.timer.endAt;
      setState((s) =>
        s.timer.endAt === ended
          ? {
              ...s,
              sessions: [
                ...s.sessions,
                {
                  id: uid(),
                  date: dateKey(new Date(ended)),
                  seconds: s.timer.duration,
                  taskId: s.timer.taskId,
                },
              ],
              timer: { ...s.timer, endAt: null, remaining: s.timer.duration },
            }
          : s,
      );
      notify('专注完成！给自己一个小小的奖励。');
    }
  }, [clock, state.timer.endAt]);
  const go = (p: Page) => {
    setPage(p);
    setFilter('全部');
    setQuery('');
    setMobile(false);
  };
  useEffect(() => {
    if (!isAndroid) return;
    const back = NativeApp.addListener('backButton', () => {
      if (modal) {
        if (modal !== 'note' || confirm('放弃未保存的文字？')) setModal(null);
      } else if (mobile) setMobile(false);
      else if (page !== 'today') go('today');
      else if (confirm('退出生活 OS？你的记录已自动保存。'))
        void NativeApp.exitApp();
    });
    return () => {
      void back.then((listener) => listener.remove());
    };
  }, [modal, mobile, page]);
  useEffect(() => {
    if (!isAndroid) return;
    const resume = NativeApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) setClock(Date.now());
    });
    const restored = NativeApp.addListener('appRestoredResult', (event) => {
      if (event.pluginId !== 'Backup') return;
      if (!event.success) {
        notify(`备份操作失败：${event.error?.message || '请重试'}`);
      } else if (!event.data?.cancelled) {
        if (
          event.methodName === 'open' &&
          typeof event.data?.text === 'string'
        ) {
          applyBackup(event.data.text);
        } else if (event.methodName === 'save') notify('备份文件已保存');
      }
    });
    return () => {
      void resume.then((listener) => listener.remove());
      void restored.then((listener) => listener.remove());
    };
  }, []);
  const open = (kind: NonNullable<typeof modal>, id: string | null = null) => {
    setEditId(id);
    setAssetPreset(null);
    setModal(kind);
    if (kind === 'note')
      setNoteDraft(
        id
          ? state.notes.find((n) => n.id === id)!
          : {
              id: uid(),
              title: '',
              body: '',
              kind: '想法',
              updated: new Date().toISOString(),
            },
      );
  };
  // 常用账户模板：只预填名称与是否计入稳定资产，金额由使用者自己填。
  const openAssetPreset = (preset: AssetPreset) => {
    setEditId(null);
    setAssetPreset(preset);
    setModal('asset');
  };
  const remove = (
    key: 'tasks' | 'habits' | 'expenses' | 'assets' | 'notes' | 'events',
    id: string,
  ) => {
    if (confirm('确定删除这条记录？此操作无法撤销。')) {
      setState((s) => ({ ...s, [key]: s[key].filter((x) => x.id !== id) }));
      notify('记录已删除');
    }
  };
  const toggleTask = (id: string) =>
    setState((s) => ({
      ...s,
      tasks: s.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    }));
  const toggleHabit = (id: string) =>
    setState((s) => ({
      ...s,
      habits: s.habits.map((h) =>
        h.id === id
          ? {
              ...h,
              days: h.days.includes(today)
                ? h.days.filter((d) => d !== today)
                : [...h.days, today],
            }
          : h,
      ),
    }));
  const pending = state.tasks.filter((t) => !t.done && t.due <= today);
  const dayTasks = state.tasks.filter(
    (t) => (t.due <= today && !t.done) || t.due === today,
  );
  const doneToday = state.tasks.filter((t) => t.done && t.due === today).length;
  const habitsDone = state.habits.filter((h) => h.days.includes(today)).length;
  const focusSeconds = state.sessions
    .filter((f) => f.date === today)
    .reduce((s, f) => s + f.seconds, 0);
  const remaining = state.timer.endAt
    ? Math.max(0, Math.ceil((state.timer.endAt - clock) / 1000))
    : state.timer.remaining;
  function timerAction() {
    setState((s) => ({
      ...s,
      timer: s.timer.endAt
        ? {
            ...s.timer,
            endAt: null,
            remaining: Math.max(
              0,
              Math.ceil((s.timer.endAt - Date.now()) / 1000),
            ),
          }
        : { ...s.timer, endAt: Date.now() + s.timer.remaining * 1000 },
    }));
  }
  function resetTimer(save = false) {
    setState((s) => {
      const left = s.timer.endAt
        ? Math.max(0, Math.ceil((s.timer.endAt - Date.now()) / 1000))
        : s.timer.remaining;
      const elapsed = s.timer.duration - left;
      return {
        ...s,
        sessions:
          save && elapsed > 0
            ? [
                ...s.sessions,
                {
                  id: uid(),
                  date: dateKey(),
                  seconds: elapsed,
                  taskId: s.timer.taskId,
                },
              ]
            : s.sessions,
        timer: { ...s.timer, endAt: null, remaining: s.timer.duration },
      };
    });
    if (save) notify('已保存本次专注时长');
  }
  function backupText() {
    return JSON.stringify(
      { app: 'life-os', exportedAt: new Date().toISOString(), data: state },
      null,
      2,
    );
  }
  function updateServer(patch: Partial<ReturnType<typeof loadServerConfig>>) {
    const next = { ...server, ...patch };
    setServer(next);
    saveServerConfig(next);
  }
  async function testServerConnection() {
    setServerBusy('test');
    try {
      const health = await checkServer(server);
      notify(
        health.saves
          ? '服务器可用，已存在云端快照'
          : '服务器可用，还没有云端快照',
      );
    } catch (e) {
      notify(`连接失败：${e instanceof Error ? e.message : '未知错误'}`);
    } finally {
      setServerBusy('');
    }
  }
  async function uploadToServer() {
    if (
      !confirm(
        '上传会把当前全部记录发送到该服务器，并覆盖服务器上一次的快照。确定继续吗？',
      )
    )
      return;
    setServerBusy('upload');
    try {
      const result = await uploadSnapshot(server, backupText());
      notify(
        result.savedAt
          ? `已上传云端快照 · ${new Date(result.savedAt).toLocaleString()}`
          : '已上传云端快照',
      );
    } catch (e) {
      notify(`上传失败：${e instanceof Error ? e.message : '未知错误'}`);
    } finally {
      setServerBusy('');
    }
  }
  async function restoreFromServer() {
    setServerBusy('restore');
    try {
      applyBackup(await downloadSnapshot(server));
    } catch (e) {
      notify(`读取失败：${e instanceof Error ? e.message : '未知错误'}`);
    } finally {
      setServerBusy('');
    }
  }
  async function exportData(raw = false) {
    const text = raw ? localStorage.getItem(STORAGE_KEY) || '{}' : backupText();
    try {
      const saved = await saveBackup(
        text,
        `life-os-${raw ? 'raw-' : ''}${today}.json`,
      );
      if (saved) notify('已导出，请妥善保存备份文件');
    } catch (e) {
      notify(`导出失败：${e instanceof Error ? e.message : '无法保存文件'}`);
    }
  }
  async function importData(file?: File) {
    try {
      let text: string;
      if (isAndroid && !file) {
        const result = await NativeBackup.open();
        if (result.cancelled) return;
        text = result.text || '';
      } else {
        if (!file) return;
        if (file.size > 20_000_000) throw Error('文件不能超过 20 MB');
        text = await file.text();
      }
      applyBackup(text);
    } catch (e) {
      notify(`导入失败：${e instanceof Error ? e.message : '文件不可读'}`);
    }
  }
  function applyBackup(text: string) {
    try {
      const imported = parseBackup(text) as State;
      if (!confirm('导入会替换当前全部数据。建议先导出备份，确定继续？'))
        return;
      // Back up current bytes before replacing, including unreadable original data.
      const previous = localStorage.getItem(STORAGE_KEY);
      if (previous) localStorage.setItem('life-os:before-import', previous);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(imported));
      setStorageBlocked(false);
      setState(imported);
      notify('导入成功，已在本机保留导入前快照');
    } catch (e) {
      notify(`导入失败：${e instanceof Error ? e.message : '文件不可读'}`);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const val = (k: string) => String(f.get(k) || '').trim();
    const id = editId || uid();
    if (modal === 'task') {
      const t: Task = {
        id,
        title: val('title'),
        area: val('area'),
        priority: val('priority') as Task['priority'],
        due: val('date'),
        done: state.tasks.find((t) => t.id === id)?.done || false,
      };
      if (!t.title) return;
      setState((s) => ({
        ...s,
        tasks: editId
          ? s.tasks.map((x) => (x.id === id ? t : x))
          : [...s.tasks, t],
      }));
    }
    if (modal === 'habit') {
      if (!val('title')) return;
      setState((s) => ({
        ...s,
        habits: [...s.habits, { id, name: val('title'), days: [] }],
      }));
    }
    if (modal === 'expense') {
      const amount = Number(val('amount')),
        days = Number(val('days'));
      if (
        !val('title') ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        amount > 1e12 ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > 36500
      )
        return;
      setState((s) => ({
        ...s,
        expenses: [
          ...s.expenses,
          {
            id,
            title: val('title'),
            amount,
            category: val('category'),
            date: val('date'),
            days,
          },
        ],
      }));
    }
    if (modal === 'asset') {
      const amount = Number(val('amount'));
      if (!val('title') || !Number.isFinite(amount) || Math.abs(amount) > 1e12)
        return;
      const a = {
        id,
        name: val('title'),
        amount,
        stable: f.get('stable') === 'on',
      };
      setState((s) => ({
        ...s,
        assets: editId
          ? s.assets.map((x) => (x.id === id ? a : x))
          : [...s.assets, a],
      }));
    }
    if (modal === 'event') {
      if (!val('title')) return;
      setState((s) => ({
        ...s,
        events: [...s.events, { id, title: val('title'), date: val('date') }],
      }));
    }
    if (modal === 'note' && noteDraft) {
      if (!noteDraft.title.trim()) return;
      const n = {
        ...noteDraft,
        title: noteDraft.title.trim(),
        updated: new Date().toISOString(),
      };
      setState((s) => ({
        ...s,
        notes: editId
          ? s.notes.map((x) => (x.id === n.id ? n : x))
          : [n, ...s.notes],
      }));
    }
    setModal(null);
    notify(editId ? '修改已保存' : '已添加，慢慢来就很好');
  }
  const taskRows = (tasks: Task[], compact = false) =>
    tasks.length ? (
      <div className="task-list">
        {tasks.map((t) => (
          <div className={`task-row ${t.done ? 'completed' : ''}`} key={t.id}>
            <button
              className={`check ${t.done ? 'checked' : ''}`}
              aria-label={`${t.done ? '取消完成' : '完成'} ${t.title}`}
              onClick={() => toggleTask(t.id)}
            >
              {t.done && <Check size={13} />}
            </button>
            <div className="task-copy">
              <button
                className="text-button task-title"
                onClick={() => open('task', t.id)}
              >
                {t.title}
              </button>
              <div className="task-meta">
                <span className={`tag tag-${t.area}`}>{t.area}</span>
                <span className={t.due < today && !t.done ? 'overdue' : ''}>
                  {t.due < today && !t.done ? '已逾期 · ' : ''}
                  {t.due === today ? '今天' : todayLabel(t.due)}
                </span>
              </div>
            </div>
            {t.priority === '重要' && (
              <span className="priority-dot" title="重要" />
            )}
            {!compact && (
              <>
                <button
                  className="icon-button"
                  title="为此任务专注"
                  onClick={() => {
                    if (
                      state.timer.endAt ||
                      state.timer.remaining !== state.timer.duration
                    ) {
                      notify('请先结束或重置当前专注');
                      return;
                    }
                    setState((s) => ({
                      ...s,
                      timer: { ...s.timer, taskId: t.id },
                    }));
                    go('focus');
                  }}
                >
                  <Play size={15} />
                </button>
                <button
                  className="icon-button danger"
                  aria-label={`删除 ${t.title}`}
                  onClick={() => remove('tasks', t.id)}
                >
                  <Trash2 size={15} />
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    ) : (
      <Empty
        title="清单很轻，心也很轻"
        detail="添加一个今天想推进的小目标吧。"
      />
    );
  const habitRows = (compact = false) => (
    <div className="habit-list">
      {state.habits.length ? (
        state.habits.map((h, i) => (
          <div className="habit-row" key={h.id}>
            <div className={`habit-icon color-${i % 4}`}>
              {i % 3 === 0 ? (
                <BookOpen size={19} />
              ) : i % 3 === 1 ? (
                <Flame size={19} />
              ) : (
                <Heart size={19} />
              )}
            </div>
            <div className="habit-copy">
              <b>{h.name}</b>
              <span>
                已连续 {habitStreak(h, new Date(clock))} 天
                {!compact && ` · 累计 ${h.days.length} 天`}
              </span>
            </div>
            {!compact && (
              <div className="habit-week">
                {dayRange(7, new Date(clock)).map((d) => (
                  <span
                    title={d}
                    className={h.days.includes(d) ? 'hit' : ''}
                    key={d}
                  >
                    {h.days.includes(d) ? (
                      <Check size={12} />
                    ) : (
                      new Date(d + 'T00:00:00').getDate()
                    )}
                  </span>
                ))}
              </div>
            )}
            <button
              className={`habit-check ${h.days.includes(today) ? 'is-done' : ''}`}
              onClick={() => toggleHabit(h.id)}
              aria-label={`${h.days.includes(today) ? '取消打卡' : '打卡'} ${h.name}`}
            >
              {h.days.includes(today) ? (
                <Check size={17} />
              ) : (
                <Plus size={17} />
              )}
            </button>
            {!compact && (
              <button
                className="icon-button danger"
                aria-label={`删除 ${h.name}`}
                onClick={() => remove('habits', h.id)}
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        ))
      ) : (
        <Empty icon={Sprout} title="种下你的第一个习惯" />
      )}
    </div>
  );
  const focusCard = (full = false) => (
    <section className={`card focus-card ${full ? 'focus-full' : ''}`}>
      <div className="card-head">
        <h2>
          <Timer size={17} />
          专注当下
        </h2>
        <span className="tiny-tag">
          {Math.round(state.timer.duration / 60)} 分钟
        </span>
      </div>
      <div
        className="timer-dial"
        style={
          {
            '--progress': `${(1 - remaining / state.timer.duration) * 360}deg`,
          } as React.CSSProperties
        }
      >
        <div>
          <span className="timer-caption">
            {state.timer.endAt ? '正在专注' : '留一点时间给重要的事'}
          </span>
          <strong>{fmtTime(remaining)}</strong>
          <span className="timer-task">
            {state.tasks.find((t) => t.id === state.timer.taskId)?.title ||
              '一件事，一次只做一件事'}
          </span>
        </div>
      </div>
      {full && (
        <div className="focus-options">
          <label>
            关联任务
            <select
              aria-label="关联任务"
              value={state.timer.taskId}
              disabled={
                state.timer.endAt !== null || remaining !== state.timer.duration
              }
              onChange={(e) =>
                setState((s) => ({
                  ...s,
                  timer: { ...s.timer, taskId: e.target.value },
                }))
              }
            >
              <option value="">自由专注</option>
              {state.tasks
                .filter((t) => !t.done)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
            </select>
          </label>
          <div className="segmented">
            {[15, 25, 45, 60].map((m) => (
              <button
                key={m}
                disabled={
                  state.timer.endAt !== null ||
                  remaining !== state.timer.duration
                }
                className={state.timer.duration === m * 60 ? 'active' : ''}
                onClick={() =>
                  setState((s) => ({
                    ...s,
                    timer: { ...s.timer, duration: m * 60, remaining: m * 60 },
                  }))
                }
              >
                {m} 分钟
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="timer-actions">
        <button className="primary" onClick={timerAction}>
          {state.timer.endAt ? <Pause size={15} /> : <Play size={15} />}{' '}
          {state.timer.endAt
            ? '暂停一下'
            : remaining < state.timer.duration
              ? '继续专注'
              : '开始专注'}
        </button>
        <button
          className="icon-button reset"
          title="废弃并重置"
          onClick={() => {
            if (
              remaining === state.timer.duration ||
              confirm('废弃本次计时？本次时长不会记录。')
            )
              resetTimer();
          }}
        >
          <RotateCcw size={17} />
        </button>
      </div>
      {remaining < state.timer.duration && (
        <button
          className="text-button muted end-focus"
          onClick={() => resetTimer(true)}
        >
          提前结束并保存
        </button>
      )}
      <p className="focus-foot">让注意力回到此刻，让进步悄悄发生。</p>
    </section>
  );

  return (
    <div className="app-shell">
      {mobile && (
        <button
          className="sidebar-scrim"
          aria-label="关闭导航"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={`sidebar ${mobile ? 'open' : ''}`}>
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            go('today');
          }}
        >
          <div className="brand-icon">
            <Sprout size={25} />
          </div>
          <div>
            <strong>
              生活 OS<span> /</span>
            </strong>
            <small>YOUR LIFE, IN BALANCE</small>
          </div>
        </a>
        <div className="workspace">
          <div className="avatar">C</div>
          <div>
            <b>我的生活空间</b>
            <span>个人工作台</span>
          </div>
          <span className="workspace-dot" />
        </div>
        <nav>
          {nav.map((g) => (
            <div className="nav-group" key={g.group}>
              <p>{g.group}</p>
              {g.items.map((item) => (
                <button
                  key={item.id}
                  aria-label={item.name}
                  aria-current={page === item.id ? 'page' : undefined}
                  className={`nav-item ${page === item.id ? 'active' : ''}`}
                  onClick={() => go(item.id as Page)}
                >
                  <item.icon size={18} />
                  <span>{item.name}</span>
                  {item.id === 'tasks' && pending.length > 0 && (
                    <small>{pending.length}</small>
                  )}
                  {item.id === 'freedom' && (
                    <span className="nav-spark">✦</span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-quote">
            <Flower2 size={24} />
            <p>
              不是把生活填满，
              <br />
              而是让重要的事有位置。
            </p>
          </div>
          <button
            className={`nav-item ${page === 'settings' ? 'active' : ''}`}
            onClick={() => go('settings')}
          >
            <Settings size={18} />
            <span>设置与备份</span>
          </button>
          <div className="local-status">
            <i />
            {storageBlocked
              ? '存储已暂停，请备份'
              : '本地存储 · 你的数据只属于你'}
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              onClick={() => setMobile(true)}
              aria-label="打开导航"
            >
              <Menu size={20} />
            </button>
            <span>我的空间</span>
            <ChevronRight size={14} />
            <b>{titles[page]}</b>
          </div>
          <div className="topbar-right">
            <span className="desktop-date">
              {new Date(clock).toLocaleDateString('zh-CN', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                weekday: 'long',
              })}
            </span>
            <span className="header-divider" />
            <button
              className="icon-button"
              title="本地优先说明"
              onClick={() => {
                go('settings');
              }}
            >
              <CircleHelp size={18} />
            </button>
            <div className="top-avatar">C</div>
          </div>
        </header>
        <main>
          {storageBlocked && (
            <div className="storage-warning" role="alert">
              {loadError.current || '自动保存已暂停，请导出数据以避免丢失。'}{' '}
              <button onClick={() => exportData(!!loadError.current)}>
                导出{loadError.current ? '原始数据' : '当前数据'}
              </button>
            </div>
          )}
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {page === 'today' ? (
                  <>
                    <Sun size={15} /> A LITTLE BETTER, EVERY DAY
                  </>
                ) : (
                  <>MY PERSONAL SPACE / {page.toUpperCase()}</>
                )}
              </div>
              <h1>
                {page === 'today'
                  ? `${new Date(clock).getHours() < 12 ? '上午好' : new Date(clock).getHours() < 18 ? '下午好' : '晚上好'}，${state.settings.name}`
                  : titles[page]}
                {page === 'today' && (
                  <span className="greeting-leaf">
                    <Leaf size={29} />
                  </span>
                )}
              </h1>
              <p>
                {
                  (
                    {
                      today: '把目光放回今天，照顾好每一个小小的日常。',
                      tasks: '把心里的大事，变成手边可以开始的小事。',
                      focus: '留一段完整的时间，与重要的事认真相处。',
                      habits: '不必一次做到完美，只需要比昨天多坚持一点。',
                      expenses: '看见每一笔花销，也看见生活真正的成本。',
                      assets: '让积累看得见，让未来更有底气。',
                      freedom: '金钱的意义，是多一点选择生活的自由。',
                      notes: '接住一闪而过的灵感，留下值得记住的日常。',
                      settings: '照顾好你的数据，就像照顾好生活里的小事。',
                    } as Record<Page, string>
                  )[page]
                }
              </p>
            </div>
            <div className="heading-actions">
              {page === 'today' ? (
                <>
                  <span className="today-pill">
                    <span />
                    今天，也慢慢来
                  </span>
                  <button className="primary" onClick={() => open('task')}>
                    <Plus size={17} />
                    添加任务
                  </button>
                </>
              ) : page !== 'settings' &&
                page !== 'focus' &&
                page !== 'freedom' ? (
                <button
                  className="primary"
                  onClick={() =>
                    open(
                      (
                        {
                          tasks: 'task',
                          habits: 'habit',
                          expenses: 'expense',
                          assets: 'asset',
                          notes: 'note',
                        } as const
                      )[
                        page as
                          'tasks' | 'habits' | 'expenses' | 'assets' | 'notes'
                      ],
                    )
                  }
                >
                  <Plus size={17} />
                  {
                    (
                      {
                        tasks: '添加任务',
                        habits: '新的习惯',
                        expenses: '记一笔',
                        assets: '添加资产',
                        notes: '写点什么',
                      } as Record<string, string>
                    )[page]
                  }
                </button>
              ) : null}
            </div>
          </div>
          {page === 'today' && (
            <>
              <div className="stat-grid">
                <Stat
                  icon={<ListTodo size={19} />}
                  label="今日待办"
                  value={String(pending.length).padStart(2, '0')}
                  unit="件"
                  detail={`已完成 ${doneToday} 件，继续按自己的节奏`}
                  tone="green"
                />
                <Stat
                  icon={<Timer size={19} />}
                  label="今日专注"
                  value={String(Math.floor(focusSeconds / 60)).padStart(2, '0')}
                  unit="分钟"
                  detail="每一份投入，都算数"
                  tone="orange"
                />
                <Stat
                  icon={<Sprout size={19} />}
                  label="习惯打卡"
                  value={`${habitsDone}`}
                  unit={`/ ${state.habits.length}`}
                  detail={
                    habitsDone === state.habits.length && state.habits.length
                      ? '今天的习惯全部完成啦'
                      : '为长期的自己，做一点小事'
                  }
                  tone="purple"
                />
                <Stat
                  icon={<Wallet size={19} />}
                  label="今日生活成本"
                  value={money(stats.todayCost)}
                  unit="元"
                  detail="含大件摊销，认真对待每一笔"
                  tone="blue"
                />
              </div>
              <div className="dashboard-grid">
                <div className="dashboard-left">
                  <section className="card today-tasks">
                    <div className="card-head">
                      <h2>
                        <span className="section-line" />
                        今天想完成的事 <small>{pending.length}</small>
                      </h2>
                      <button
                        className="text-button muted"
                        onClick={() => go('tasks')}
                      >
                        全部任务 <ArrowRight size={14} />
                      </button>
                    </div>
                    {taskRows(dayTasks.slice(0, 5), true)}
                    <button className="add-inline" onClick={() => open('task')}>
                      <Plus size={16} /> 给今天加一件小事
                    </button>
                  </section>
                  <section className="card">
                    <div className="card-head">
                      <h2>
                        <span className="section-line lavender" />
                        习惯，是日子的复利
                      </h2>
                      <button
                        className="text-button muted"
                        onClick={() => go('habits')}
                      >
                        管理习惯 <ArrowRight size={14} />
                      </button>
                    </div>
                    {habitRows(true)}
                  </section>
                  <section className="card rhythm-card">
                    <div className="card-head">
                      <h2>生活的节奏</h2>
                      <span className="muted small">近 84 天的专注足迹</span>
                    </div>
                    <Heatmap sessions={state.sessions} clock={clock} />
                  </section>
                </div>
                <div className="dashboard-right">
                  {focusCard()}
                  <section className="freedom-preview">
                    <div className="card-head">
                      <h2>
                        <Sparkles size={16} />
                        我的自由储备
                      </h2>
                      <ArrowUpRight size={17} />
                    </div>
                    <div className="freedom-number">
                      {stats.freedom === null
                        ? '—'
                        : stats.freedom.toLocaleString()}
                      <span>天</span>
                    </div>
                    <p>
                      {stats.freedom === null
                        ? '记下花销，开始丈量你的自由。'
                        : '如果暂时停下来，也可以从容生活。'}
                    </p>
                    <div className="freedom-track">
                      <i
                        style={{
                          width: `${Math.min(100, ((stats.freedom || 0) / 365) * 100)}%`,
                        }}
                      />
                    </div>
                    <div className="freedom-preview-bottom">
                      <span>以本月至今日均成本估算</span>
                      <button
                        className="text-button"
                        onClick={() => go('freedom')}
                      >
                        看看自由 <ArrowRight size={13} />
                      </button>
                    </div>
                  </section>
                  <section className="card dates-card">
                    <div className="card-head">
                      <h2>值得期待</h2>
                      <button
                        className="icon-button"
                        title="添加重要日子"
                        onClick={() => open('event')}
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                    {state.events.length ? (
                      state.events
                        .slice()
                        .sort((a, b) => a.date.localeCompare(b.date))
                        .slice(0, 3)
                        .map((ev) => (
                          <div className="event-row" key={ev.id}>
                            <div>
                              <b>{ev.title}</b>
                              <span>{ev.date}</span>
                            </div>
                            <strong>
                              {Math.abs(daysAway(ev.date))}
                              <small>
                                {daysAway(ev.date) < 0 ? '天前' : '天后'}
                              </small>
                            </strong>
                            <button
                              className="icon-button danger"
                              title="删除日子"
                              onClick={() => remove('events', ev.id)}
                            >
                              <X size={13} />
                            </button>
                          </div>
                        ))
                    ) : (
                      <button
                        className="add-inline"
                        onClick={() => open('event')}
                      >
                        <Heart size={15} />
                        记下一个特别的日子
                      </button>
                    )}
                  </section>
                </div>
              </div>
              <div className="bottom-quote">
                <span>“</span>生活不是一场竞赛，是一场值得认真体验的旅程。
                <Leaf size={15} />
              </div>
            </>
          )}
          {page === 'tasks' && (
            <section className="card">
              <div className="list-toolbar">
                <div className="tabs">
                  {['全部', '今天', '待完成', '已完成'].map((f) => (
                    <button
                      className={filter === f ? 'selected' : ''}
                      key={f}
                      onClick={() => setFilter(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <label className="search">
                  <Search size={16} />
                  <input
                    aria-label="搜索任务"
                    placeholder="搜索任务…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              {taskRows(
                state.tasks
                  .filter(
                    (t) =>
                      t.title.includes(query) &&
                      (filter === '全部' ||
                        (filter === '今天' && t.due === today) ||
                        (filter === '待完成' && !t.done) ||
                        (filter === '已完成' && t.done)),
                  )
                  .sort(
                    (a, b) =>
                      Number(a.done) - Number(b.done) ||
                      a.due.localeCompare(b.due),
                  ),
              )}
            </section>
          )}
          {page === 'habits' && (
            <>
              <div className="banner">
                <Sprout size={28} />
                <div>
                  <h2>每一次打卡，都是在给未来的自己投票。</h2>
                  <p>
                    今天已完成 {habitsDone} / {state.habits.length} 个习惯 ·
                    最近 7 天的足迹就在右侧。
                  </p>
                </div>
              </div>
              <section className="card">{habitRows()}</section>
            </>
          )}
          {page === 'focus' && (
            <>
              <div className="focus-layout">
                {focusCard(true)}
                <section className="card">
                  <div className="card-head">
                    <h2>每一段时间，都有回响</h2>
                  </div>
                  <div className="focus-totals">
                    <div>
                      <strong>{Math.floor(focusSeconds / 60)}</strong>
                      <span>今日专注 / 分钟</span>
                    </div>
                    <div>
                      <strong>
                        {Math.floor(
                          state.sessions.reduce((s, f) => s + f.seconds, 0) /
                            60,
                        )}
                      </strong>
                      <span>累计专注 / 分钟</span>
                    </div>
                  </div>
                  <Heatmap sessions={state.sessions} clock={clock} />
                  <h3>最近的专注</h3>
                  {state.sessions.length ? (
                    state.sessions
                      .slice(-6)
                      .reverse()
                      .map((s) => (
                        <div className="session-row" key={s.id}>
                          <div className="session-dot" />
                          <div>
                            <b>
                              {state.tasks.find((t) => t.id === s.taskId)
                                ?.title || '自由专注'}
                            </b>
                            <span>{s.date}</span>
                          </div>
                          <strong>
                            {Math.floor(s.seconds / 60)} 分{' '}
                            {Math.round(s.seconds % 60)} 秒
                          </strong>
                        </div>
                      ))
                  ) : (
                    <Empty icon={Timer} title="给今天留一段专注时光" />
                  )}
                </section>
              </div>
            </>
          )}
          {page === 'expenses' && (
            <>
              <div className="stat-grid three">
                <Stat
                  label="本月现金支出"
                  value={money(stats.monthCash)}
                  unit="元"
                  detail="按付款日期统计，含大件全额"
                  icon={<Wallet size={19} />}
                  tone="green"
                />
                <Stat
                  label="本月至今日均成本"
                  value={money(stats.average)}
                  unit="元 / 天"
                  detail="包含大件分摊，未记录日期按 0 计算"
                  icon={<TrendingUp size={19} />}
                  tone="orange"
                />
                <Stat
                  label="本月预算剩余"
                  value={money(state.settings.monthlyBudget - stats.monthCash)}
                  unit="元"
                  detail={`预算 ¥${money(state.settings.monthlyBudget)} · 可在设置修改`}
                  icon={<Target size={19} />}
                  tone="purple"
                />
              </div>
              <div className="expenses-layout">
                <section className="card">
                  <div className="list-toolbar">
                    <h2>
                      收支明细 <small>支出 {state.expenses.length} 笔</small>
                    </h2>
                    <label className="search">
                      <Search size={16} />
                      <input
                        aria-label="搜索账单"
                        placeholder="搜索账单…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                  </div>
                  {state.expenses.length ? (
                    state.expenses
                      .filter(
                        (e) =>
                          e.title.includes(query) || e.category.includes(query),
                      )
                      .slice()
                      .sort((a, b) => b.date.localeCompare(a.date))
                      .map((e) => (
                        <div className="expense-row" key={e.id}>
                          <div className="expense-icon">
                            <ArrowUpRight size={18} />
                          </div>
                          <div className="expense-copy">
                            <b>{e.title}</b>
                            <span>
                              {e.date} · {e.category}
                              {e.days > 1
                                ? ` · 分摊 ${e.days} 天，每天 ¥${money(e.amount / e.days)}`
                                : ''}
                            </span>
                          </div>
                          <strong>− {money(e.amount)}</strong>
                          <button
                            className="icon-button danger"
                            aria-label={`删除 ${e.title}`}
                            onClick={() => remove('expenses', e.id)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ))
                  ) : (
                    <Empty icon={Wallet} title="记下第一笔花销" />
                  )}
                </section>
                <section className="card">
                  <h2>本月支出分布</h2>
                  <div className="category-bars">
                    {[
                      '餐饮',
                      '交通',
                      '购物',
                      '居住',
                      '学习',
                      '娱乐',
                      '其他',
                    ].map((cat, i) => {
                      const amount = state.expenses
                        .filter(
                          (e) =>
                            e.category === cat &&
                            e.date.startsWith(today.slice(0, 7)),
                        )
                        .reduce((s, e) => s + e.amount, 0);
                      return (
                        <div className="category-row" key={cat}>
                          <div>
                            <span>
                              <i className={`cat-dot cat-${i}`} />
                              {cat}
                            </span>
                            <b>¥{money(amount)}</b>
                          </div>
                          <div className="bar">
                            <i
                              className={`cat-${i}`}
                              style={{
                                width: `${stats.monthCash ? (amount / stats.monthCash) * 100 : 0}%`,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            </>
          )}
          {page === 'assets' && (
            <>
              <div className="stat-grid three">
                <Stat
                  label="总净资产"
                  value={money(stats.total)}
                  unit="元"
                  detail="资产与负债净额，手动维护人民币金额"
                  icon={<Landmark size={19} />}
                  tone="green"
                />
                <Stat
                  label="稳定资产净额"
                  value={money(stats.stable)}
                  unit="元"
                  detail="用于计算自由天数，负债请录入负数"
                  icon={<ShieldCheck size={19} />}
                  tone="blue"
                />
                <Stat
                  label="其他资产净额"
                  value={money(stats.total - stats.stable)}
                  unit="元"
                  detail="非稳定资产不计入自由储备"
                  icon={<TrendingUp size={19} />}
                  tone="orange"
                />
              </div>
              <section className="card">
                <div className="card-head">
                  <h2>我的账户</h2>
                  <span className="small muted">不连接银行 · 无实时行情</span>
                </div>
                <div className="asset-presets">
                  {ASSET_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      className="preset-chip"
                      onClick={() => openAssetPreset(preset)}
                    >
                      <Plus size={12} />
                      {preset.name}
                    </button>
                  ))}
                </div>
                {state.assets.length ? (
                  state.assets.map((a) => (
                    <div className="asset-row" key={a.id}>
                      <div className="asset-icon">
                        <Landmark size={21} />
                      </div>
                      <div className="expense-copy">
                        <button
                          className="text-button"
                          onClick={() => open('asset', a.id)}
                        >
                          <b>{a.name}</b>
                        </button>
                        <span>
                          {a.stable
                            ? '稳定资产 / 负债 · 计入自由储备'
                            : '其他资产 · 不计入自由储备'}
                        </span>
                      </div>
                      <strong>¥ {money(a.amount)}</strong>
                      <button
                        className="text-button muted"
                        onClick={() => open('asset', a.id)}
                      >
                        调整余额
                      </button>
                      <button
                        className="icon-button danger"
                        aria-label={`删除 ${a.name}`}
                        onClick={() => remove('assets', a.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))
                ) : (
                  <Empty
                    icon={Landmark}
                    title="添加一个资产账户"
                    detail="可以是储蓄、现金，或一笔需要归还的负债。"
                  />
                )}
              </section>
            </>
          )}
          {page === 'freedom' && (
            <>
              <section className="freedom-hero">
                <div>
                  <span className="eyebrow">
                    <Sparkles size={16} /> THE FREEDOM TO CHOOSE
                  </span>
                  <h2>
                    你已经为自己，
                    <br />
                    买下了{' '}
                    <em>
                      {stats.freedom === null
                        ? '—'
                        : stats.freedom.toLocaleString()}
                    </em>{' '}
                    天自由。
                  </h2>
                  <p>不必急着去远方，有选择的底气，本身就是自由。</p>
                </div>
                <div className="freedom-orbit">
                  <Leaf size={48} />
                  <span>慢慢积累，自由生长</span>
                </div>
              </section>
              <div className="freedom-layout">
                <section className="card">
                  <div className="card-head">
                    <h2>一年自由方格</h2>
                    <span className="muted small">每一格代表 1 天</span>
                  </div>
                  <div className="freedom-pixels">
                    {Array.from({ length: 365 }, (_, i) => (
                      <span
                        className={i < (stats.freedom || 0) ? 'filled' : ''}
                        title={`第 ${i + 1} 天`}
                        key={i}
                      />
                    ))}
                  </div>
                  <p className="small muted">
                    已填满 {Math.min(365, stats.freedom || 0)} / 365 天
                    {(stats.freedom || 0) > 365
                      ? `，另有 ${(stats.freedom || 0) - 365} 天储备`
                      : ''}
                  </p>
                </section>
                <section className="card">
                  <h2>做一个小小的试算</h2>
                  <p className="muted small">
                    如果计划买一件东西，会用掉多少自由？
                  </p>
                  <Field label="计划支出（元）">
                    <input
                      type="number"
                      min="0"
                      max="1000000000000"
                      placeholder="例如 3000"
                      value={simCost}
                      onChange={(e) => setSimCost(e.target.value)}
                    />
                  </Field>
                  <div className="sim-result">
                    {stats.average > 0 ? (
                      <>
                        <span>大约换走</span>
                        <strong>
                          {money(
                            Math.max(0, Number(simCost) || 0) / stats.average,
                          )}{' '}
                          <small>天自由</small>
                        </strong>
                        <span>
                          支出后的储备：
                          {Math.floor(
                            Math.max(
                              0,
                              stats.stable - Math.max(0, Number(simCost) || 0),
                            ) / stats.average,
                          )}{' '}
                          天
                        </span>
                      </>
                    ) : (
                      <p>先记下花销，再来做试算。</p>
                    )}
                  </div>
                  <div className="formula">
                    稳定资产净额 <b>¥{money(stats.stable)}</b>
                    <br />÷ 本月至今日均成本 <b>¥{money(stats.average)}</b>
                  </div>
                </section>
              </div>
              <div className="info-note">
                <CircleHelp size={17} />
                <span>
                  仅为个人预算估算，不构成投资建议。日均成本取本月 1
                  日至今天（最多近 30 天），未记账日期按 0
                  计算；记录不完整会高估自由天数。不计未来收入、通胀与资产波动。
                </span>
              </div>
            </>
          )}
          {page === 'notes' && (
            <>
              <div className="notes-toolbar">
                <div className="tabs">
                  {['全部', '想法', '日记', '阅读'].map((f) => (
                    <button
                      key={f}
                      className={filter === f ? 'selected' : ''}
                      onClick={() => setFilter(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <label className="search">
                  <Search size={16} />
                  <input
                    aria-label="搜索记录标题或正文"
                    placeholder="搜索标题或正文…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              <div className="notes-grid">
                {state.notes
                  .filter(
                    (n) =>
                      (filter === '全部' || n.kind === filter) &&
                      (n.title.includes(query) || n.body.includes(query)),
                  )
                  .map((n) => (
                    <article className="card note-card" key={n.id}>
                      <div className="note-top">
                        <span className="tag">{n.kind}</span>
                        <button
                          className="icon-button danger"
                          aria-label={`删除 ${n.title}`}
                          onClick={() => remove('notes', n.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <button
                        className="note-link"
                        onClick={() => open('note', n.id)}
                      >
                        <h2>{n.title}</h2>
                        <p>{n.body || '还没有正文，点击继续书写…'}</p>
                      </button>
                      <span className="note-date">
                        {new Date(n.updated).toLocaleDateString('zh-CN')}
                      </span>
                    </article>
                  ))}
                <button className="new-note" onClick={() => open('note')}>
                  <Plus size={25} />
                  <span>接住一个新想法</span>
                </button>
              </div>
            </>
          )}
          {page === 'settings' && (
            <div className="settings-layout">
              <section className="card">
                <h2>让这里更像你</h2>
                <Field label="怎么称呼你">
                  <input
                    maxLength={60}
                    value={state.settings.name}
                    onChange={(e) =>
                      setState((s) => ({
                        ...s,
                        settings: { ...s.settings, name: e.target.value },
                      }))
                    }
                  />
                </Field>
                <Field label="每月支出预算（元）">
                  <input
                    type="number"
                    min="0"
                    max="1000000000000"
                    value={state.settings.monthlyBudget}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n >= 0 && n <= 1e12)
                        setState((s) => ({
                          ...s,
                          settings: { ...s.settings, monthlyBudget: n },
                        }));
                    }}
                  />
                </Field>
                <p className="small muted">
                  {storageBlocked
                    ? '自动保存已暂停，请处理存储问题。'
                    : isAndroid
                      ? '修改会自动保存在当前应用。'
                      : '修改会自动保存在当前浏览器。'}
                </p>
              </section>
              <section className="card">
                <h2>
                  <ShieldCheck size={18} />
                  你的数据，由你保管
                </h2>
                <p className="settings-copy">
                  {isAndroid
                    ? '所有记录默认只存储在当前 Android 应用的本地数据中。卸载或清除应用数据会丢失记录，请定期导出到应用之外。只有你主动使用下方的服务器快照时，数据才会发送到你自己的服务器。'
                    : '所有记录默认只存储在这个浏览器的 localStorage 中。清理浏览器、使用隐私模式或更换设备可能导致数据丢失，请定期导出。只有你主动使用下方的服务器快照时，数据才会发送到你自己的服务器。'}
                </p>
                <div className="backup-actions">
                  <button className="primary" onClick={() => exportData()}>
                    <Download size={16} />
                    导出 JSON 备份
                  </button>
                  <button
                    className="secondary"
                    onClick={() =>
                      isAndroid ? void importData() : importRef.current?.click()
                    }
                  >
                    <Upload size={16} />
                    导入备份
                  </button>
                </div>
                <input
                  ref={importRef}
                  type="file"
                  accept=".json,application/json"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void importData(file);
                    e.target.value = '';
                  }}
                />
                <div className="info-note">
                  <CircleHelp size={16} />
                  <span>
                    备份包含私人记录，未加密。请放在你信任的位置。导入仅接受生活
                    OS v1 格式，不兼容 SELF OS 备份。
                  </span>
                </div>
              </section>
              <section className="card">
                <h2>
                  <Server size={18} />
                  服务器快照（可选）
                </h2>
                <p className="settings-copy">
                  将当前记录手动上传到你自己的服务器，或在另一台设备上取回。不会自动同步，也不会在后台联网；恢复前会先确认并保留本机快照。
                </p>
                <p className="settings-copy muted">
                  本地 AI 客户端可通过 MCP 读写这些快照（启动命令 npm run
                  mcp，说明见仓库 docs/mcp.md）。AI
                  改动后需在这里点「从服务器恢复」才能看到。
                </p>
                <Field label="服务器地址">
                  <input
                    type="url"
                    inputMode="url"
                    placeholder="https://example.ts.net:10000/life-os/"
                    value={server.url}
                    onChange={(e) => updateServer({ url: e.target.value })}
                  />
                </Field>
                <Field label="访问令牌">
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder="服务器生成的令牌"
                    value={server.token}
                    onChange={(e) => updateServer({ token: e.target.value })}
                  />
                </Field>
                <div className="backup-actions">
                  <button
                    className="secondary"
                    disabled={!!serverBusy}
                    onClick={() => void testServerConnection()}
                  >
                    <Server size={16} />
                    {serverBusy === 'test' ? '检测中…' : '测试连接'}
                  </button>
                  <button
                    className="primary"
                    disabled={!!serverBusy}
                    onClick={() => void uploadToServer()}
                  >
                    <CloudUpload size={16} />
                    {serverBusy === 'upload' ? '上传中…' : '上传到服务器'}
                  </button>
                  <button
                    className="secondary"
                    disabled={!!serverBusy}
                    onClick={() => void restoreFromServer()}
                  >
                    <CloudDownload size={16} />
                    {serverBusy === 'restore' ? '读取中…' : '从服务器恢复'}
                  </button>
                </div>
                <div className="info-note">
                  <CircleHelp size={16} />
                  <span>
                    令牌只保存在本机，不包含在 JSON
                    备份中。服务器地址和令牌请只告知自己；上传的是未加密的完整记录。
                  </span>
                </div>
              </section>
              <section className="card">
                <h2>一个轻量、诚实的开始</h2>
                <p className="settings-copy">
                  生活 OS v0.2.0 · 本地优先 Web / Android 应用。灵感来自
                  YouMingKaMi 的 SELF
                  OS，独立实现，并非官方版本。当前提供任务、专注、习惯、支出与大件分摊、资产、自由试算和文字笔记。
                </p>
                <p className="settings-copy">
                  {isAndroid
                    ? 'Android 版资源随安装包内置，首次启动也可离线使用，不依赖电脑服务。'
                    : 'Web 构建版首次访问缓存后支持离线打开；另有 Android 安装包。'}
                  当前没有自动跨设备同步、账号、后台通知、银行连接或 Markdown
                  渲染。退出后计时会在下次打开时结算，不会后台响铃。
                </p>
                <a
                  className="source-link"
                  href="https://github.com/YouMingKaMi/SELF_OS_public"
                  target="_blank"
                  rel="noreferrer"
                >
                  看看灵感来源 <ArrowUpRight size={14} />
                </a>
              </section>
              <section className="card danger-zone">
                <h2>重新开始</h2>
                <p className="muted small">
                  清除当前全部记录，或重新载入演示数据。操作前请先导出备份。
                </p>
                <div className="backup-actions">
                  <button
                    className="secondary"
                    onClick={() => {
                      if (confirm('将替换全部数据为演示内容，确定吗？')) {
                        setState(createState(true) as State);
                        notify('已载入演示数据');
                      }
                    }}
                  >
                    载入演示数据
                  </button>
                  <button
                    className="danger-button"
                    onClick={() => {
                      if (
                        confirm(
                          '确定清空全部任务、账本、笔记和设置？无法撤销，请先备份。',
                        )
                      ) {
                        try {
                          const empty = createState(false) as State;
                          localStorage.removeItem('life-os:before-import');
                          localStorage.setItem(
                            STORAGE_KEY,
                            JSON.stringify(empty),
                          );
                          setStorageBlocked(false);
                          setState(empty);
                          notify('已清空，准备开始自己的生活记录');
                        } catch {
                          notify('清空失败：请检查本机存储权限');
                        }
                      }
                    }}
                  >
                    <Trash2 size={15} />
                    清空全部数据
                  </button>
                </div>
              </section>
            </div>
          )}
          <footer>
            <span>
              <Sprout size={13} />
              生活 OS
            </span>
            <span>
              把日子过成自己喜欢的样子。
              <i />
              本地优先 · v0.2.0
            </span>
          </footer>
        </main>
      </div>
      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              if (modal !== 'note' || confirm('关闭编辑？未保存的文字会丢失。'))
                setModal(null);
            }
          }}
        >
          <div
            className={`modal ${modal === 'note' ? 'note-modal' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                if (modal !== 'note' || confirm('放弃未保存的文字？'))
                  setModal(null);
              }
              if (e.key === 'Tab') {
                const nodes = e.currentTarget.querySelectorAll<HTMLElement>(
                  'button:not(:disabled), input, select, textarea',
                );
                const first = nodes[0],
                  last = nodes[nodes.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                  e.preventDefault();
                  last?.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                  e.preventDefault();
                  first?.focus();
                }
              }
            }}
          >
            <div className="modal-header">
              <div>
                <span className="eyebrow">A SMALL STEP FOR YOURSELF</span>
                <h2 id="dialog-title">
                  {editId ? '编辑' : '添加'}
                  {
                    {
                      task: '任务',
                      habit: '习惯',
                      expense: '一笔支出',
                      asset: '资产账户',
                      note: '随手记录',
                      event: '重要日子',
                    }[modal]
                  }
                </h2>
              </div>
              <button
                className="icon-button"
                aria-label="关闭弹窗"
                onClick={() => {
                  if (modal !== 'note' || confirm('放弃未保存的文字？'))
                    setModal(null);
                }}
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={submit}>
              {modal === 'note' && noteDraft ? (
                <>
                  <Field label="标题">
                    <input
                      autoFocus
                      required
                      maxLength={500}
                      placeholder="给这段记录起个名字"
                      value={noteDraft.title}
                      onChange={(e) =>
                        setNoteDraft({ ...noteDraft, title: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="分类">
                    <select
                      value={noteDraft.kind}
                      onChange={(e) =>
                        setNoteDraft({
                          ...noteDraft,
                          kind: e.target.value as Note['kind'],
                        })
                      }
                    >
                      {['想法', '日记', '阅读'].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="正文（纯文本）">
                    <textarea
                      maxLength={200000}
                      rows={12}
                      placeholder="此刻，你在想什么？"
                      value={noteDraft.body}
                      onChange={(e) =>
                        setNoteDraft({ ...noteDraft, body: e.target.value })
                      }
                    />
                  </Field>
                </>
              ) : (
                <>
                  <Field
                    label={
                      modal === 'asset'
                        ? '账户名称'
                        : modal === 'habit'
                          ? '习惯名称'
                          : modal === 'expense'
                            ? '这笔钱花在了哪里'
                            : '名称'
                    }
                  >
                    <input
                      autoFocus
                      name="title"
                      maxLength={
                        modal === 'task' || modal === 'expense' ? 500 : 200
                      }
                      required
                      placeholder={
                        modal === 'task'
                          ? '一件具体、可以开始的小事'
                          : modal === 'habit'
                            ? '例如：每天阅读 20 分钟'
                            : modal === 'asset'
                              ? '例如：储蓄卡'
                              : '写在这里…'
                      }
                      defaultValue={
                        editId
                          ? modal === 'task'
                            ? state.tasks.find((t) => t.id === editId)?.title
                            : state.assets.find((a) => a.id === editId)?.name
                          : modal === 'asset' && assetPreset
                            ? assetPreset.name
                            : ''
                      }
                    />
                  </Field>
                  {(modal === 'task' ||
                    modal === 'expense' ||
                    modal === 'event') && (
                    <Field label={modal === 'event' ? '公历日期' : '日期'}>
                      <input
                        type="date"
                        name="date"
                        min="1900-01-01"
                        max="2200-12-31"
                        required
                        defaultValue={
                          modal === 'task' && editId
                            ? state.tasks.find((t) => t.id === editId)?.due
                            : today
                        }
                      />
                    </Field>
                  )}
                  {modal === 'task' && (
                    <div className="form-two">
                      <Field label="领域">
                        <select
                          name="area"
                          defaultValue={
                            editId
                              ? state.tasks.find((t) => t.id === editId)?.area
                              : '生活'
                          }
                        >
                          {['生活', '学习', '工作', '成长', '健康'].map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label="优先级">
                        <select
                          name="priority"
                          defaultValue={
                            editId
                              ? state.tasks.find((t) => t.id === editId)
                                  ?.priority
                              : '普通'
                          }
                        >
                          <option>普通</option>
                          <option>重要</option>
                        </select>
                      </Field>
                    </div>
                  )}
                  {(modal === 'expense' || modal === 'asset') && (
                    <Field
                      label={
                        modal === 'asset'
                          ? '人民币余额（负债填负数）'
                          : '金额（元）'
                      }
                    >
                      <input
                        type="number"
                        name="amount"
                        step="0.01"
                        min={modal === 'expense' ? '0.01' : '-1000000000000'}
                        max="1000000000000"
                        required
                        defaultValue={
                          modal === 'asset' && editId
                            ? state.assets.find((a) => a.id === editId)?.amount
                            : undefined
                        }
                        placeholder="0.00"
                      />
                    </Field>
                  )}
                  {modal === 'expense' && (
                    <>
                      <div className="form-two">
                        <Field label="分类">
                          <select name="category">
                            {[
                              '餐饮',
                              '交通',
                              '购物',
                              '居住',
                              '学习',
                              '娱乐',
                              '其他',
                            ].map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                        </Field>
                        <Field label="成本分摊天数">
                          <input
                            type="number"
                            name="days"
                            min="1"
                            max="36500"
                            step="1"
                            required
                            defaultValue={1}
                          />
                        </Field>
                      </div>
                      <p className="small muted">
                        日常消费填
                        1；大件可填预计使用天数。现金支出记全额，生活成本从付款日起按天分摊。
                      </p>
                    </>
                  )}
                  {modal === 'asset' && (
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        name="stable"
                        defaultChecked={
                          editId
                            ? state.assets.find((a) => a.id === editId)?.stable
                            : modal === 'asset' && assetPreset
                              ? assetPreset.stable
                              : true
                        }
                      />
                      计入稳定资产（负债也应计入）
                    </label>
                  )}
                  {modal === 'habit' && (
                    <p className="small muted">
                      先从每天容易做到的小目标开始。可以随时取消当日打卡。
                    </p>
                  )}
                </>
              )}
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    if (modal !== 'note' || confirm('放弃未保存的文字？'))
                      setModal(null);
                  }}
                >
                  取消
                </button>
                <button className="primary" type="submit">
                  <Check size={16} />
                  保存
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}
function Stat({
  icon,
  label,
  value,
  unit,
  detail,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  unit: string;
  detail: string;
  tone: string;
}) {
  return (
    <section className="stat-card">
      <div className="stat-top">
        <span>{label}</span>
        <div className={`stat-icon ${tone}`}>{icon}</div>
      </div>
      <div className="stat-value">
        {value}
        <small>{unit}</small>
      </div>
      <p>{detail}</p>
    </section>
  );
}
function Heatmap({
  sessions,
  clock,
}: {
  sessions: State['sessions'];
  clock: number;
}) {
  const days = dayRange(84, new Date(clock));
  return (
    <div className="heatmap-wrap">
      <div className="heatmap-labels">
        <span>12 周前</span>
        <span>每一格，都是认真生活的证明</span>
        <span>今天</span>
      </div>
      <div className="heatmap">
        {days.map((d) => {
          const mins = sessions
            .filter((s) => s.date === d)
            .reduce((s, f) => s + f.seconds / 60, 0);
          return (
            <span
              key={d}
              title={`${d} · 专注 ${Math.floor(mins)} 分钟`}
              className={
                mins >= 90
                  ? 'level-3'
                  : mins >= 45
                    ? 'level-2'
                    : mins > 0
                      ? 'level-1'
                      : ''
              }
            />
          );
        })}
      </div>
      <div className="heatmap-legend">
        少 <i />
        <i className="level-1" />
        <i className="level-2" />
        <i className="level-3" /> 多
      </div>
    </div>
  );
}
hideDecorativeIcons();
createRoot(document.getElementById('root')!).render(<App />);
if (!isAndroid && import.meta.env.PROD && 'serviceWorker' in navigator)
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${basePath}sw.js`, { scope: basePath })
      .catch(console.warn);
  });
