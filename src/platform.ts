import { Capacitor, registerPlugin } from '@capacitor/core';
export const isAndroid = Capacitor.getPlatform() === 'android';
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
