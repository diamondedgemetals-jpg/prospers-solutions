// Sort a folder IN PLACE: move each file into its new folder, keep a list of every move,
// and use that list to put everything back (Undo). The list is also saved inside the folder,
// so Undo still works after the app is closed. Plain functions, so they're tested in Node.

export interface PlannedMove {
  fileId: string;
  /** Where the file is now (path inside the picked folder) */
  from: string;
  toFolder: string;
  toName: string;
}

export interface DoneMove {
  fileId: string;
  from: string;
  /** Where it ended up (may have "(2)" added if the name was taken) */
  to: string;
}

export interface MoveRun {
  /** When it happened, ISO time */
  at: string;
  moves: DoneMove[];
  /** Folders this run made, so Undo can tidy them away again if they end up empty */
  newFolders: string[];
}

export interface MoveLog {
  version: 1;
  runs: MoveRun[];
}

/** One move. Must never replace a file; returns where the file ended up. */
export interface MoveDriver {
  move(from: string, toFolder: string, toName: string): Promise<{ path: string; newFolders: string[] }>;
}

/** Hidden, so the scanner and the phone's gallery both leave it alone */
export const UNDO_LOG_PATH = '.prospers/undo-list.json';

export const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export interface MoveResult {
  done: DoneMove[];
  /** Already in the right place with the right name */
  unchanged: number;
  failed: Array<{ move: PlannedMove; reason: string }>;
  newFolders: string[];
}

/** Move files one at a time. A file that can't be moved is left exactly where it was. */
export async function moveAll(
  plan: PlannedMove[],
  driver: MoveDriver,
  onProgress?: (handled: number, total: number) => void,
): Promise<MoveResult> {
  const result: MoveResult = { done: [], unchanged: 0, failed: [], newFolders: [] };
  let handled = 0;
  for (const m of plan) {
    try {
      const { path, newFolders } = await driver.move(m.from, m.toFolder, m.toName);
      result.newFolders.push(...newFolders);
      if (path === m.from) result.unchanged++;
      else result.done.push({ fileId: m.fileId, from: m.from, to: path });
    } catch (err) {
      result.failed.push({ move: m, reason: err instanceof Error ? err.message : String(err) });
    }
    handled++;
    onProgress?.(handled, plan.length);
  }
  return result;
}

export interface UndoResult {
  /** Files put back with their old name in their old folder */
  back: number;
  /** Put back, but their old name was taken by something new, so "(2)" was added */
  backRenamed: number;
  /** Moved, renamed or deleted since, so they were left where they are */
  failed: number;
  /** For each file put back: where it is now (fileId → path) */
  restored: Map<string, string>;
  /** Folders the runs made (deepest first), to remove if empty */
  foldersToTidy: string[];
}

/** Put files back, newest run first and last move first, so earlier spots are free again. */
export async function undoRuns(
  runs: MoveRun[],
  driver: MoveDriver,
  onProgress?: (handled: number, total: number) => void,
): Promise<UndoResult> {
  const result: UndoResult = { back: 0, backRenamed: 0, failed: 0, restored: new Map(), foldersToTidy: [] };
  const steps = [...runs].reverse().flatMap((run) => [...run.moves].reverse());
  let handled = 0;
  for (const m of steps) {
    try {
      const { path } = await driver.move(m.to, parentOf(m.from), nameOf(m.from));
      if (path === m.from) result.back++;
      else result.backRenamed++;
      result.restored.set(m.fileId, path);
    } catch {
      result.failed++;
    }
    handled++;
    onProgress?.(handled, steps.length);
  }
  const folders = new Set(runs.flatMap((r) => r.newFolders));
  result.foldersToTidy = [...folders].sort((a, b) => b.split('/').length - a.split('/').length || a.localeCompare(b));
  return result;
}

export function addRun(log: MoveLog | null, run: MoveRun): MoveLog {
  return { version: 1, runs: [...(log?.runs ?? []), run] };
}

export function movedCount(log: MoveLog | null): number {
  return (log?.runs ?? []).reduce((n, r) => n + r.moves.length, 0);
}

/** Read a saved undo list. Anything broken or unknown counts as "nothing to undo". */
export function parseLog(text: string | null | undefined): MoveLog | null {
  if (!text) return null;
  try {
    const data = JSON.parse(text) as Partial<MoveLog>;
    if (data?.version !== 1 || !Array.isArray(data.runs)) return null;
    const runs = data.runs
      .filter((r): r is MoveRun => !!r && Array.isArray(r.moves))
      .map((r) => ({
        at: String(r.at ?? ''),
        newFolders: Array.isArray(r.newFolders) ? r.newFolders.filter((f) => typeof f === 'string') : [],
        moves: r.moves.filter(
          (m): m is DoneMove => !!m && typeof m.from === 'string' && typeof m.to === 'string' && m.from !== m.to,
        ),
      }))
      .filter((r) => r.moves.length > 0);
    return runs.length > 0 ? { version: 1, runs } : null;
  } catch {
    return null;
  }
}
