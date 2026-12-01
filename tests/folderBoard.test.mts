import assert from 'node:assert/strict';
import { LEFT_OUT, boardFolders, moveFiles, renameFolder } from '../src/lib/folderBoard.ts';

const op = (fileId: string, targetFolder: string, approved = true, tag: 'normal' | 'duplicate' = 'normal') =>
  ({ fileId, targetFolder, approved, reason: 'AI reason', tag, newFileName: `${fileId}.pdf` });

const start = [op('a', 'Bills'), op('b', 'Bills'), op('c', 'Photos/2024/03 - March'), op('d', 'Review Duplicates', true, 'duplicate')];

// Move one file: folder, reason and label change; nothing else does
let r = moveFiles(start, ['a'], 'Receipts');
assert.equal(r.ops[0].targetFolder, 'Receipts');
assert.equal(r.ops[0].reason, 'You moved this here');
assert.equal(r.ops[1], start[1]);
assert.equal(r.blocked, 0);

// Moving a copy out of Review Duplicates drops the "Copy" label
r = moveFiles(start, ['d'], 'Bills');
assert.equal(r.ops[3].tag, 'normal');

// Dropping on its own folder changes nothing visible
r = moveFiles(start, ['a'], 'Bills');
assert.equal(r.ops[0].reason, 'AI reason');

// Move several at once
r = moveFiles(start, ['a', 'b'], 'Tax');
assert.deepEqual(r.ops.filter((o) => o.targetFolder === 'Tax').map((o) => o.fileId), ['a', 'b']);

// Folder names are cleaned (no slashes-up, no bad characters)
r = moveFiles(start, ['a'], '../Bad:Name');
assert.equal(r.ops[0].targetFolder, 'Bad-Name');

// Left Out tray and putting back
r = moveFiles(start, ['b'], LEFT_OUT);
assert.equal(r.ops[1].approved, false);
assert.equal(r.ops[1].targetFolder, 'Bills');
r = moveFiles(r.ops, ['b'], 'Bills');
assert.equal(r.ops[1].approved, true);

// Photo limit: can't put back past the cap
const capped = [op('a', 'X'), op('b', 'X', false), op('c', 'X', false)];
r = moveFiles(capped, ['b', 'c'], 'X', 2);
assert.equal(r.ops.filter((o) => o.approved).length, 2);
assert.equal(r.blocked, 1);

// Rename a folder, including folders inside it
const renamed = renameFolder(start, 'Photos', 'Family Photos');
assert.equal(renamed[2].targetFolder, 'Family Photos/2024/03 - March');
assert.equal(renameFolder(start, 'Bills', '   '), start);
assert.equal(renameFolder(start, 'Bill', 'Nope')[0].targetFolder, 'Bills');

// Board: left-out files hidden, empty new folder shown, Review folders last
const board = boardFolders(moveFiles(start, ['b'], LEFT_OUT).ops, ['New Folder']);
assert.deepEqual(board.map((f) => f.folder), ['Bills', 'New Folder', 'Photos/2024/03 - March', 'Review Duplicates']);
assert.equal(board[0].files.length, 1);

console.log('folder board tests passed');

// ---------- Software projects stay together ----------
import { findProjectRoots, projectFolder, projectFor } from '../src/lib/projects.ts';
const paths = ['my-app/package.json', 'my-app/src/index.ts', 'my-app/web/package.json', 'notes.txt', 'package.json',
  'games/Racer/Racer.sln', 'games/Racer/src/main.cs', 'ios/App/App.xcodeproj/project.pbxproj', 'ios/App/App/AppDelegate.swift', 'docs/readme.md'];
const roots = findProjectRoots(paths);
assert.deepEqual(roots.sort(), ['games/Racer', 'ios/App', 'my-app']);         // inner project folded in, picked folder ignored
assert.equal(projectFor('my-app/web/package.json', roots), 'my-app');
assert.equal(projectFor('docs/readme.md', roots), null);
assert.equal(projectFolder('my-app/src/index.ts', 'my-app'), 'Projects/my-app/src');
assert.equal(projectFolder('games/Racer/Racer.sln', 'games/Racer'), 'Projects/Racer');
console.log('project tests passed');

// ---------- Prospers never renames on its own: names are only ideas ----------
import { asNameIdea } from '../src/lib/organizerSafety.ts';
const idea = asNameIdea({ newFileName: 'Photo 2026-11-30 (20261130_110447).jpg', wasRenamed: true }, '20261130_110447.jpg');
assert.equal(idea.newFileName, '20261130_110447.jpg');                 // keeps its own name
assert.equal(idea.suggestedName, 'Photo 2026-11-30 (20261130_110447).jpg'); // the idea is kept for "Use"
assert.equal(idea.wasRenamed, false);
assert.equal(asNameIdea({ newFileName: 'Report.pdf', wasRenamed: false }, 'Report.pdf').suggestedName, undefined); // no idea needed
assert.equal(asNameIdea({ newFileName: 'Q1 report- draft-.txt', wasRenamed: true }, 'Q1 report: draft?.txt').newFileName, 'Q1 report- draft-.txt'); // only made safe
console.log('name idea tests passed');
