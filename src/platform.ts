import { Capacitor, registerPlugin } from '@capacitor/core';

export const isAndroid = Capacitor.getPlatform() === 'android';

// Vite injects this so the deployed build works at a sub-path such as /life-os/.
export const basePath =
  typeof __LIFE_OS_BASE__ === 'string' ? __LIFE_OS_BASE__ : '/';
export const defaultServerUrl =
  typeof __LIFE_OS_SERVER__ === 'string' ? __LIFE_OS_SERVER__ : '';

interface BackupPlugin {
  save(options: {
    filename: string;
    text: string;
  }): Promise<{ cancelled: boolean }>;
  open(): Promise<{ cancelled: boolean; text?: string }>;
}

export const NativeBackup = registerPlugin<BackupPlugin>('Backup');

export async function saveBackup(
  text: string,
  filename: string,
): Promise<boolean> {
  if (isAndroid)
    return !(await NativeBackup.save({ filename, text })).cancelled;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}

// ---- Optional server snapshots -------------------------------------------------
// The public app shell is static; personal data only ever leaves the device when
// the user explicitly uploads it with a token. Nothing syncs in the background.

export interface ServerConfig {
  url: string;
  token: string;
}

const SERVER_KEY = 'life-os:server';
const MAX_SNAPSHOT_BYTES = 20_000_000;

export function loadServerConfig(): ServerConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(SERVER_KEY) || '{}');
    return {
      url: typeof raw.url === 'string' ? raw.url : defaultServerUrl,
      token: typeof raw.token === 'string' ? raw.token : '',
    };
  } catch {
    return { url: defaultServerUrl, token: '' };
  }
}

export function saveServerConfig(config: ServerConfig) {
  localStorage.setItem(
    SERVER_KEY,
    JSON.stringify({ url: config.url.trim(), token: config.token.trim() }),
  );
}

function describeFetchError(error: unknown): string {
  if (error instanceof TypeError)
    return '无法连接服务器，请检查地址、网络或浏览器权限';
  return error instanceof Error ? error.message : '网络请求失败';
}

function normalizeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed))
    throw Error('服务器地址需以 https:// 开头');
  const url = new URL(trimmed);
  const base = basePath.replace(/\/+$/, '');
  // Accept both a bare origin and the full app URL (…/life-os/).
  const prefix = url.pathname.replace(/\/+$/, '');
  const root =
    prefix && base.endsWith(prefix) ? prefix.slice(0, -base.length) : prefix;
  return `${url.origin}${root}`;
}

function apiUrl(config: ServerConfig, endpoint: string): string {
  const base = basePath.replace(/\/+$/, '');
  return `${normalizeUrl(config.url)}${base}/api/${endpoint}`;
}

async function request(
  config: ServerConfig,
  endpoint: string,
  init: RequestInit = {},
): Promise<Response> {
  if (!config.token.trim()) throw Error('请先填写访问令牌');
  let response: Response;
  try {
    response = await fetch(apiUrl(config, endpoint), {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${config.token.trim()}`,
      },
      cache: 'no-store',
      credentials: 'omit',
    });
  } catch (error) {
    throw Error(describeFetchError(error));
  }
  return response;
}

async function readError(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body?.error === 'string') return body.error;
  } catch {}
  return `服务器返回 ${response.status}`;
}

export async function checkServer(
  config: ServerConfig,
): Promise<{ ok: boolean; saves: boolean }> {
  const base = basePath.replace(/\/+$/, '');
  let response: Response;
  try {
    response = await fetch(`${normalizeUrl(config.url)}${base}/api/health`, {
      cache: 'no-store',
      credentials: 'omit',
    });
  } catch (error) {
    throw Error(describeFetchError(error));
  }
  if (!response.ok) throw Error(await readError(response));
  const body = await response.json();
  return { ok: body?.ok === true, saves: body?.saves === true };
}

export async function uploadSnapshot(
  config: ServerConfig,
  text: string,
): Promise<{ savedAt: string }> {
  if (new TextEncoder().encode(text).length > MAX_SNAPSHOT_BYTES)
    throw Error('快照超过 20 MB，服务器拒绝接收');
  const response = await request(config, 'snapshot', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: text,
  });
  if (!response.ok) throw Error(await readError(response));
  const body = await response.json();
  return { savedAt: typeof body?.savedAt === 'string' ? body.savedAt : '' };
}

export async function downloadSnapshot(config: ServerConfig): Promise<string> {
  const response = await request(config, 'snapshot');
  if (!response.ok) throw Error(await readError(response));
  const text = await response.text();
  if (new TextEncoder().encode(text).length > MAX_SNAPSHOT_BYTES)
    throw Error('服务器快照超过 20 MB，已拒绝载入');
  return text;
}
