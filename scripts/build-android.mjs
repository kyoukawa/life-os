import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env };
if (process.platform === 'win32' && (!env.JAVA_HOME || !env.ANDROID_HOME)) {
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      '@{ JAVA_HOME=[Environment]::GetEnvironmentVariable("JAVA_HOME","User"); ANDROID_HOME=[Environment]::GetEnvironmentVariable("ANDROID_HOME","User") } | ConvertTo-Json -Compress',
    ],
    { encoding: 'utf8' },
  );
  if (result.status === 0) {
    const userEnv = JSON.parse(result.stdout);
    for (const key of ['JAVA_HOME', 'ANDROID_HOME'])
      if (!env[key] && userEnv[key]) env[key] = userEnv[key];
  }
}
const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
if (sdk)
  writeFileSync(
    path.join(root, 'android/local.properties'),
    `sdk.dir=${sdk.replaceAll('\\', '/')}\n`,
  );
if (!sdk && !existsSync(path.join(root, 'android/local.properties'))) {
  throw new Error(
    'Set ANDROID_HOME to your Android SDK, or configure android/local.properties.',
  );
}
if (env.JAVA_HOME)
  env.PATH = path.join(env.JAVA_HOME, 'bin') + path.delimiter + env.PATH;
const windows = process.platform === 'win32';
const command = windows ? 'cmd.exe' : 'sh';
const args = windows
  ? [
      '/d',
      '/c',
      'gradlew.bat',
      'assembleDebug',
      '--no-daemon',
      ...process.argv.slice(2),
    ]
  : ['./gradlew', 'assembleDebug', '--no-daemon', ...process.argv.slice(2)];
const built = spawnSync(command, args, {
  cwd: path.join(root, 'android'),
  env,
  stdio: 'inherit',
});
if (built.status !== 0) process.exit(built.status || 1);
mkdirSync(path.join(root, 'artifacts'), { recursive: true });
copyFileSync(
  path.join(root, 'android/app/build/outputs/apk/debug/app-debug.apk'),
  path.join(root, 'artifacts/life-os-debug.apk'),
);
console.log(
  'APK: artifacts/life-os-debug.apk (debug-signed; not a store release)',
);
