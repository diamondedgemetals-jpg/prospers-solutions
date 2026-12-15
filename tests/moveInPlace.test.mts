import assert from 'node:assert/strict';
import {
  UNDO_LOG_PATH,
  addRun,
  moveAll,
  movedCount,
  parseLog,
  undoRuns,
  type MoveDriver,
  type PlannedMove,
} from '../src/lib/moveInPlace.ts';

// A pretend phone folder that follows the same rules as the Android side:
// names ignore upper/lower case, nothing is ever replaced ("(2)" is added), folders are made as needed.
function fakeFolder(paths: string[]) {
  const files = new Map<string, string>(); // lower-case path -> real path
  const folders = new Set<string>(['']);
  const addFolders = (path: string, made: string[]) => {
    const parts = path.split('/').slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const f = parts.slice(0, i).join('/');
      if (!folders.has(f.toLowerCase())) {
        folders.add(f.toLowerCase());
        made.push(f);
      }
    }
  };
  for (const p of paths) {
    files.set(p.toLowerCase(), p);
    addFolders(p, []);
  }
  const broken = new Set<string>();
  const driver: MoveDriver = {
    async move(from, toFolder, toName) {
      if (broken.has(from)) throw new Error(`${from} is locked`);
      if (!files.has(from.toLowerCase())) throw new Error(`${from} is not there any more.`);
      const made: string[] = [];
      const join = (n: string) => (toFolder ? `${toFolder}/${n}` : n);
      if (join(toName).toLowerCase() === from.toLowerCase() && join(toName) === from) return { path: from, newFolders: [] };
      const dot = toName.lastIndexOf('.');
      const stem = dot > 0 ? toName.slice(0, dot) : toName;
      const ext = dot > 0 ? toName.slice(dot) : '';
      let name = toName;
      for (let n = 2; files.has(join(name).toLowerCase()) && join(name).toLowerCase() !== from.toLowerCase(); n++) {
        name = `${stem} (${n})${ext}`;
      }
      if (toFolder) addFolders(`${toFolder}/x`, made);
      files.delete(from.toLowerCase());
      files.set(join(name).toLowerCase(), join(name));
      return { path: join(name), newFolders: made };
    },
  };
  return { driver, files, folders, broken, all: () => [...files.values()].sort() };
}

const plan = (fileId: string, from: string, toFolder: string, toName: string): PlannedMove => ({ fileId, from, toFolder, toName });

// 1) Photos move into their month folders; nothing is lost and nothing is replaced
const phone = fakeFolder([
  'IMG_0001.jpg',
  'IMG_0002.jpg',
  'Old/IMG_0001.jpg', // same name as the first one, from another folder
  'Photos/2024/03 - March/IMG_0003.jpg', // already sorted
  'Photos/2024/03 - March/Holiday.jpg', // already there, in the way of a new name
]);
const result = await moveAll(
  [
    plan('a', 'IMG_0001.jpg', 'Photos/2024/03 - March', 'IMG_0001.jpg'),
    plan('b', 'Old/IMG_0001.jpg', 'Photos/2024/03 - March', 'IMG_0001.jpg'),
    plan('c', 'IMG_0002.jpg', 'Photos/2024/03 - March', 'holiday.jpg'),
    plan('d', 'Photos/2024/03 - March/IMG_0003.jpg', 'Photos/2024/03 - March', 'IMG_0003.jpg'),
    plan('e', 'Missing.jpg', 'Other Files', 'Missing.jpg'),
  ],
  phone.driver,
);
assert.deepEqual(result.done.map((d) => d.to), [
  'Photos/2024/03 - March/IMG_0001.jpg',
  'Photos/2024/03 - March/IMG_0001 (2).jpg', // never replaced the first one
  'Photos/2024/03 - March/holiday (2).jpg', // "Holiday.jpg" was taken (upper/lower case doesn't matter on phones)
]);
assert.equal(result.unchanged, 1);
assert.equal(result.failed.length, 1);
assert.match(result.failed[0].reason, /not there/);
assert.equal(phone.files.size, 5, 'same number of files before and after');
assert.deepEqual(result.newFolders, []); // Photos/2024/03 - March already existed

// 2) The undo list survives being saved and read back
const log = addRun(null, { at: '2026-12-14T17:00:00.000Z', moves: result.done, newFolders: result.newFolders });
assert.equal(movedCount(log), 3);
const reread = parseLog(JSON.stringify(log));
assert.deepEqual(reread, log);
assert.equal(parseLog('not json'), null);
assert.equal(parseLog('{"version":2,"runs":[]}'), null);
assert.equal(parseLog(JSON.stringify({ version: 1, runs: [{ at: 'x', moves: [{ fileId: 'a', from: 'a', to: 'a' }], newFolders: [] }] })), null);
assert.ok(UNDO_LOG_PATH.startsWith('.'), 'undo list is hidden from the scanner and the gallery');

// 3) Undo puts every file back exactly where it was
const undo = await undoRuns(reread!.runs, phone.driver);
assert.equal(undo.back, 3);
assert.equal(undo.failed, 0);
assert.deepEqual(phone.all(), [
  'IMG_0001.jpg',
  'IMG_0002.jpg',
  'Old/IMG_0001.jpg',
  'Photos/2024/03 - March/Holiday.jpg',
  'Photos/2024/03 - March/IMG_0003.jpg',
]);
assert.equal(undo.restored.get('b'), 'Old/IMG_0001.jpg');

// 4) New folders are reported (so Undo can tidy them away), and two runs undo newest-first
const p2 = fakeFolder(['a.pdf', 'b.pdf', 'c.jpg']);
const run1 = await moveAll([plan('1', 'a.pdf', 'Documents/Bills', 'a.pdf')], p2.driver);
assert.deepEqual(run1.newFolders, ['Documents', 'Documents/Bills']);
// run 2 moves the same file again, plus another
const run2 = await moveAll(
  [plan('1', 'Documents/Bills/a.pdf', 'Documents/Old Bills', 'a.pdf'), plan('2', 'b.pdf', 'Documents/Bills', 'b.pdf')],
  p2.driver,
);
assert.deepEqual(run2.newFolders, ['Documents/Old Bills']);
let both = addRun(null, { at: '1', moves: run1.done, newFolders: run1.newFolders });
both = addRun(both, { at: '2', moves: run2.done, newFolders: run2.newFolders });
const undo2 = await undoRuns(both.runs, p2.driver);
assert.equal(undo2.back, 3);
assert.deepEqual(p2.all(), ['a.pdf', 'b.pdf', 'c.jpg']);
assert.deepEqual(undo2.foldersToTidy, ['Documents/Bills', 'Documents/Old Bills', 'Documents']); // deepest first

// 5) Something new took a file's old spot: it comes back with "(2)" instead of replacing it
const p3 = fakeFolder(['note.txt']);
const r3 = await moveAll([plan('n', 'note.txt', 'Notes', 'note.txt')], p3.driver);
p3.files.set('note.txt', 'note.txt'); // the user made a new note.txt meanwhile
const u3 = await undoRuns([{ at: '', moves: r3.done, newFolders: r3.newFolders }], p3.driver);
assert.equal(u3.backRenamed, 1);
assert.deepEqual(p3.all(), ['note (2).txt', 'note.txt']);

// 6) A file that can't be moved (locked, deleted since) is counted, never guessed
const p4 = fakeFolder(['x.jpg', 'y.jpg']);
const r4 = await moveAll([plan('x', 'x.jpg', 'P', 'x.jpg'), plan('y', 'y.jpg', 'P', 'y.jpg')], p4.driver);
p4.files.delete('p/x.jpg'); // user deleted it after sorting
const u4 = await undoRuns([{ at: '', moves: r4.done, newFolders: r4.newFolders }], p4.driver);
assert.equal(u4.back, 1);
assert.equal(u4.failed, 1);

// 7) Progress is reported for every file, including ones that fail
const ticks: number[] = [];
const p5 = fakeFolder(['k.jpg']);
p5.broken.add('k.jpg');
const r5 = await moveAll([plan('k', 'k.jpg', 'P', 'k.jpg'), plan('z', 'gone.jpg', 'P', 'gone.jpg')], p5.driver, (n) => ticks.push(n));
assert.deepEqual(ticks, [1, 2]);
assert.equal(r5.failed.length, 2);
assert.deepEqual(p5.all(), ['k.jpg']);

console.log('move in place tests passed');
