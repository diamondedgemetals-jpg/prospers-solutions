// Android app only: work on a REAL folder on the phone (Camera, Pictures, Documents...).
// The user picks the folder once with Android's own folder picker; after that the app can sort the
// files right where they are. The native side is android/.../PhoneFoldersPlugin.java.

import { Capacitor, registerPlugin } from '@capacitor/core';
import type { MoveDriver } from './moveInPlace';

export interface PhoneFolder {
  /** Android's address for the folder (kept so Undo works after the app is closed) */
  tree: string;
  name: string;
  canWrite: boolean;
}

export interface PhoneFile {
  /** Path inside the picked folder, e.g. "2024/IMG_4021.jpg" */
  path: string;
  name: string;
  size: number;
  /** Last changed, in milliseconds */
  modified: number;
  mime: string;
}

interface PhoneFoldersPlugin {
  pickFolder(o: { startIn?: string }): Promise<{ cancelled?: boolean; tree?: string; name?: string; canWrite?: boolean }>;
  list(o: { tree: string; max: number }): Promise<{ files: PhoneFile[]; hitLimit: boolean; tooDeep: number }>;
  hash(o: { tree: string; path: string }): Promise<{ hash?: string }>;
  cameraDate(o: { tree: string; path: string }): Promise<{ date?: string }>;
  thumbnail(o: { tree: string; path: string; size: number }): Promise<{ data?: string }>;
  readText(o: { tree: string; path: string; bytes: number }): Promise<{ text: string }>;
  readFile(o: { tree: string; path: string }): Promise<{ data: string }>;
  writeText(o: { tree: string; path: string; text: string }): Promise<void>;
  move(o: { tree: string; from: string; toFolder: string; toName: string }): Promise<{ path: string; newFolders?: string[] }>;
  removeEmptyFolders(o: { tree: string; paths: string[] }): Promise<{ removed: number }>;
}

const PhoneFolders = registerPlugin<PhoneFoldersPlugin>('PhoneFolders');

/** True in the Android app (version 1.7 and up), where folders can be sorted in place */
export function canUsePhoneFolders(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android' &&
      Capacitor.isPluginAvailable('PhoneFolders')
    );
  } catch {
    return false;
  }
}

function base64ToBlob(data: string, type: string): Blob {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** "2024:03:12 14:32:05" → "2024-03-12T14:32:05" (null if it isn't a believable date) */
export function cameraStamp(raw: string | null | undefined): string | null {
  const m = raw?.trim().match(/^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1990 || year > new Date().getFullYear() + 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
}

export const phoneFolders = {
  /** Opens Android's folder picker. Returns null if the user backed out. */
  async pick(startIn?: string): Promise<PhoneFolder | null> {
    const r = await PhoneFolders.pickFolder({ startIn });
    if (r.cancelled || !r.tree) return null;
    return { tree: r.tree, name: r.name || 'Your folder', canWrite: r.canWrite !== false };
  },

  list: (tree: string, max: number) => PhoneFolders.list({ tree, max }),

  hash: (tree: string, path: string): Promise<string | null> =>
    PhoneFolders.hash({ tree, path })
      .then((r) => r.hash ?? null)
      .catch(() => null),

  cameraDate: (tree: string, path: string): Promise<string | null> =>
    PhoneFolders.cameraDate({ tree, path })
      .then((r) => cameraStamp(r.date))
      .catch(() => null),

  /** A small JPEG of a photo (base64, no "data:" prefix), or null */
  thumbnail: (tree: string, path: string, size: number): Promise<string | null> =>
    PhoneFolders.thumbnail({ tree, path, size })
      .then((r) => r.data ?? null)
      .catch(() => null),

  async picture(tree: string, path: string, size: number): Promise<Blob | null> {
    const data = await phoneFolders.thumbnail(tree, path, size);
    return data ? base64ToBlob(data, 'image/jpeg') : null;
  },

  readText: (tree: string, path: string, bytes: number): Promise<string | null> =>
    PhoneFolders.readText({ tree, path, bytes })
      .then((r) => r.text)
      .catch(() => null),

  /** The whole file (only used for "save sorted copies instead") */
  async file(tree: string, path: string, name: string, modified?: number): Promise<File> {
    const { data } = await PhoneFolders.readFile({ tree, path });
    return new File([base64ToBlob(data, 'application/octet-stream')], name, { lastModified: modified ?? Date.now() });
  },

  writeText: (tree: string, path: string, text: string) => PhoneFolders.writeText({ tree, path, text }),

  removeEmptyFolders: (tree: string, paths: string[]) =>
    PhoneFolders.removeEmptyFolders({ tree, paths })
      .then((r) => r.removed)
      .catch(() => 0),

  /** The move step used by moveInPlace.ts */
  driver(tree: string): MoveDriver {
    return {
      async move(from, toFolder, toName) {
        const r = await PhoneFolders.move({ tree, from, toFolder, toName });
        return { path: r.path, newFolders: r.newFolders ?? [] };
      },
    };
  },
};
