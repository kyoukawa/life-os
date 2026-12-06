// Builds the browser bundle for server hosting under a sub-path.
// The public URL is read from server/config.json when available so that the
// deployed build can prefill it without committing a personal hostname.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configPath = path.join(root, 'server/config.json');
const config = existsSync(configPath)
  ? JSON.parse(readFileSync(configPath, 'utf8'))
  : {};
const trimmed = String(config.basePath || '/life-os/').replace(
  /^\/+|\/+$/g,
  '',
);
const env = { ...process.env, VITE_BASE: trimmed ? `/${trimmed}/` : '/' };
if (config.publicUrl) env.VITE_SERVER_URL = config.publicUrl;

const run = (args) => {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env,
    stdio: 'inherit',
  });
  if (result.status !== 0) process.exit(result.status || 1);
};
run([path.join(root, 'node_modules/typescript/bin/tsc'), '-b']);
run([
  path.join(root, 'node_modules/vite/bin/vite.js'),
  'build',
  '--outDir',
  'dist-web',
  '--emptyOutDir',
]);
