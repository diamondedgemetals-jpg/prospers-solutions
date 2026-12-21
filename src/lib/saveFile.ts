// Save a file the user asked for (organized photos, ZIP, undo files, research report). ONE TAP:
// - In a browser: a normal download, no questions asked.
// - In the Android app: saved straight into the phone's Documents/Prospers folder. Only if the
//   phone refuses (older Android), we fall back to the Share menu so the user can still save it.

import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/** Folder inside the phone's Documents where the app saves things */
export const PHONE_SAVE_FOLDER = 'Prospers';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(blob);
  });
}

export function isPhoneApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Phones and tablets have far less memory than computers for building a ZIP */
export function isSmallDevice(): boolean {
  if (isPhoneApp()) return true;
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPad pretending to be a Mac
}

/** Phone app only: prompt for storage permission on Android 9-10 (never fails on Android 11+ scoped storage). */
export async function ensurePhoneStoragePermission(): Promise<void> {
  if (!isPhoneApp()) return;
  try {
    const status = await Filesystem.checkPermissions();
    if (status.publicStorage !== 'granted') {
      await Filesystem.requestPermissions();
    }
  } catch {
    // Android 11+ writes to Documents without legacy storage permission; keep going
  }
}

/** Phone app only: write one file into Documents/Prospers/<path>. Throws if the phone refuses. */
export async function writeToPhone(path: string, blob: Blob): Promise<void> {
  await Filesystem.writeFile({
    path: `${PHONE_SAVE_FOLDER}/${path}`,
    data: await blobToBase64(blob),
    directory: Directory.Documents,
    recursive: true,
  });
}

/** Phone app only: find an unused folder name inside Documents/Prospers ("Name", "Name (2)", ...). */
export async function freePhoneRunFolder(wanted: string): Promise<string> {
  let name = wanted;
  for (let n = 2; n < 500; n++) {
    try {
      await Filesystem.stat({
        path: `${PHONE_SAVE_FOLDER}/${name}`,
        directory: Directory.Documents,
      });
      name = `${wanted} (${n})`;
    } catch {
      return name;
    }
  }
  return `${wanted} (${Date.now()})`;
}

/** Phone app only: remove one saved run folder inside Documents/Prospers (Undo Everything). */
export async function deletePhoneRunFolder(runFolder: string): Promise<void> {
  await Filesystem.rmdir({
    path: `${PHONE_SAVE_FOLDER}/${runFolder}`,
    directory: Directory.Documents,
    recursive: true,
  });
}

/** Phone app only: remove specific files written by the latest batch when undoing a reused folder. */
export async function deletePhoneFiles(paths: string[]): Promise<number> {
  let problems = 0;
  for (const rel of paths) {
    try {
      await Filesystem.deleteFile({
        path: `${PHONE_SAVE_FOLDER}/${rel}`,
        directory: Directory.Documents,
      });
    } catch {
      problems++;
    }
  }
  return problems;
}

/**
 * Save one file. Returns a plain-English note of where it went on the phone app
 * (e.g. "Documents › Prospers"), or "" for a normal browser download.
 */
export async function saveFile(blob: Blob, fileName: string): Promise<string> {
  if (isPhoneApp()) {
    await ensurePhoneStoragePermission();
    try {
      await writeToPhone(fileName, blob);
      return `Documents › ${PHONE_SAVE_FOLDER}`;
    } catch {
      // Older phones: fall back to the Share menu (Files / Drive / Gmail...)
    }
    const written = await Filesystem.writeFile({
      path: fileName,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
    });
    try {
      await Share.share({ title: fileName, files: [written.uri], dialogTitle: `Save ${fileName}` });
    } catch (err) {
      // Closing the Share sheet without picking anything is not an error
      const msg = err instanceof Error ? err.message : String(err);
      if (!/cancel/i.test(msg)) throw new Error(`Could not open the Save menu: ${msg}`);
    }
    return '';
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return '';
}
