// Drag-and-click folder view: the small rules behind moving files between folders.
// Kept apart from the screen code so they can be tested on their own.
import { cleanFolderPath } from './organizerSafety';

export interface BoardOp {
  fileId: string;
  targetFolder: string;
  approved: boolean;
  reason: string;
  tag?: 'normal' | 'duplicate' | 'archive' | 'similar';
}

/** The "Left Out" tray: files dropped here are not saved. */
export const LEFT_OUT = '__left_out__';

/** Move files into a folder (or the Left Out tray). `maxApproved` caps how many can be included. */
export function moveFiles<T extends BoardOp>(
  ops: T[],
  fileIds: string[],
  destination: string,
  maxApproved = Infinity,
): { ops: T[]; blocked: number } {
  const ids = new Set(fileIds);
  if (destination === LEFT_OUT) {
    return { ops: ops.map((o) => (ids.has(o.fileId) ? { ...o, approved: false } : o)), blocked: 0 };
  }
  const folder = cleanFolderPath(destination);
  let room = maxApproved - ops.filter((o) => o.approved && !ids.has(o.fileId)).length;
  let blocked = 0;
  const next = ops.map((o) => {
    if (!ids.has(o.fileId)) return o;
    if (room <= 0) {
      blocked++;
      return o;
    }
    room--;
    const moved = o.targetFolder !== folder;
    return {
      ...o,
      approved: true,
      targetFolder: folder,
      ...(moved ? { reason: 'You moved this here', tag: 'normal' as const } : {}),
    };
  });
  return { ops: next, blocked };
}

/** Rename a folder (and any folders inside it) for every file in it. */
export function renameFolder<T extends BoardOp>(ops: T[], from: string, to: string): T[] {
  const dest = cleanFolderPath(to);
  if (!to.trim() || dest === from) return ops;
  return ops.map((o) => {
    if (o.targetFolder === from) return { ...o, targetFolder: dest };
    if (o.targetFolder.startsWith(from + '/')) {
      return { ...o, targetFolder: dest + o.targetFolder.slice(from.length) };
    }
    return o;
  });
}

/** Folders to show, in a steady order, each with its files. Empty new folders are included. */
export function boardFolders<T extends BoardOp>(ops: T[], extraFolders: string[] = []) {
  const map = new Map<string, T[]>();
  for (const f of extraFolders) map.set(cleanFolderPath(f), []);
  for (const o of ops) {
    if (!o.approved) continue;
    if (!map.has(o.targetFolder)) map.set(o.targetFolder, []);
    map.get(o.targetFolder)!.push(o);
  }
  const reviewLast = (name: string) => (/^review /i.test(name) ? 1 : 0);
  return Array.from(map.entries())
    .sort(
      ([a], [b]) =>
        reviewLast(a) - reviewLast(b) || a.localeCompare(b, undefined, { numeric: true }),
    )
    .map(([folder, files]) => ({ folder, files }));
}
