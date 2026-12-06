// Snapshot storage shared by the HTTP server and the MCP server.
// Zero dependencies: only node:fs / node:crypto. One writer at a time so that
// history rotation and the state replace never interleave (see tests/server-hardening).
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { validateState } from '../src/model.mjs';

export const MAX_BODY = 20_000_000;
export const HISTORY_KEEP = 10;

export function createStore({ dataDir }) {
  const dir = path.resolve(dataDir);
  const historyDir = path.join(dir, 'history');
  const stateFile = path.join(dir, 'state.json');

  async function writeAtomic(file, text) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Unique per write: concurrent writes must never share a temp path.
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    try {
      await fs.writeFile(tmp, text, { mode: 0o600 });
      await fs.rename(tmp, file);
    } catch (e) {
      await fs.unlink(tmp).catch(() => {});
      throw e;
    }
  }

  let writeChain = Promise.resolve();
  function serialize(task) {
    const run = writeChain.then(task, task);
    writeChain = run.catch(() => {});
    return run;
  }

  async function rotateHistory() {
    await fs.mkdir(historyDir, { recursive: true });
    if (existsSync(stateFile)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      await fs.copyFile(
        stateFile,
        path.join(historyDir, `state-${stamp}.json`),
      );
    }
    const files = (await fs.readdir(historyDir))
      .filter((f) => /^state-.*\.json$/.test(f))
      .sort();
    for (const file of files.slice(0, Math.max(0, files.length - HISTORY_KEEP)))
      await fs.unlink(path.join(historyDir, file)).catch(() => {});
  }

  function hasState() {
    return existsSync(stateFile);
  }

  async function readEnvelope() {
    if (!hasState()) return null;
    const text = await fs.readFile(stateFile, 'utf8');
    const parsed = JSON.parse(text);
    const data = parsed?.data ?? parsed;
    validateState(data);
    return { envelope: parsed, data, text };
  }

  async function readState() {
    return (await readEnvelope())?.data ?? null;
  }

  // Returns { savedAt, bytes }; throws on invalid state so callers can map to 422.
  async function writeState(data, { source = 'http' } = {}) {
    validateState(data);
    const savedAt = new Date().toISOString();
    const envelope = {
      app: 'life-os',
      exportedAt: savedAt,
      serverVersion: 1,
      source,
      data,
    };
    const text = JSON.stringify(envelope, null, 2);
    await serialize(async () => {
      await rotateHistory();
      await writeAtomic(stateFile, text);
    });
    return { savedAt, bytes: Buffer.byteLength(text) };
  }

  async function listHistory() {
    if (!existsSync(historyDir)) return [];
    const files = await fs.readdir(historyDir);
    return files
      .filter((f) => /^state-.*\.json$/.test(f))
      .sort()
      .reverse();
  }

  async function restoreHistory(name) {
    if (!/^state-[0-9TZ.-]+\.json$/.test(name))
      throw new Error('历史快照名称无效');
    const file = path.join(historyDir, name);
    if (!existsSync(file)) throw new Error('找不到该历史快照');
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    const data = parsed?.data ?? parsed;
    const result = await writeState(data, { source: 'mcp-restore' });
    return { ...result, restoredFrom: name };
  }

  return {
    dir,
    historyDir,
    stateFile,
    hasState,
    readEnvelope,
    readState,
    writeState,
    listHistory,
    restoreHistory,
  };
}
