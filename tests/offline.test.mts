import assert from 'node:assert/strict';
import { choicesFromAnswers, dateInName, isCryptic, kindOf, offlineAssessment, offlinePlan, tidyStem, OFFLINE_QUESTIONS } from '../src/lib/offlinePlanner.ts';

const f = (id: string, name: string, lastModified = '2024-03-12T10:00:00Z', extra = {}) => {
  const dot = name.lastIndexOf('.');
  return { id, name, relativePath: name, extension: dot > 0 ? name.slice(dot + 1).toLowerCase() : '', sizeBytes: 10, lastModified, ...extra };
};

// kinds
assert.equal(kindOf(f('1', 'Screenshot 2024-03-12 at 9.41.22 AM.png')).folder, 'Screenshots');
assert.equal(kindOf(f('1', 'Scan_003.pdf')).folder, 'Scans');
assert.equal(kindOf(f('1', 'setup.EXE')).folder, 'Installers');
assert.equal(kindOf(f('1', 'weird.xyz')).folder, 'Other Files');
assert.equal(kindOf(f('1', 'noext')).folder, 'Other Files');

// names
for (const n of ['IMG_4021.jpg', 'IMG_20240312_101500.jpg', 'PXL_20240312_101500123.jpg', 'DSC_0012.JPG', 'Scan_003.pdf', 'Untitled.txt', 'Document (1).pdf', 'Screenshot_2024-03-12-09-41-22.png', 'WhatsApp Image 2024-03-12 at 10.15.00.jpeg', 'image.png', 'Screenshot 2024-03-12 at 9.41.22 AM.png'])
  assert.ok(isCryptic(n), `should be unclear: ${n}`);
for (const n of ['Hydro Bill March.pdf', 'Resume Paul.docx', 'Invoice 2024-03.pdf', 'Tax Return 2023.pdf'])
  assert.ok(!isCryptic(n), `should be clear: ${n}`);
assert.equal(dateInName('IMG_20240312_101500'), '2024-03-12');
assert.equal(dateInName('IMG_4021'), null);
assert.equal(tidyStem('Report_final (1)'), 'Report final');
assert.equal(tidyStem('Copy of Budget - Copy (2)'), 'Budget');
assert.equal(tidyStem('Invoice (3)'), 'Invoice');
assert.equal(tidyStem('Clean Name'), 'Clean Name');

// answers: buttons and typed words
assert.deepEqual(choicesFromAnswers(OFFLINE_QUESTIONS.map((q) => q.suggestedOptions[0])), { groupBy: 'kind', tidyNames: true, datePrefix: false, oldFilesAside: true, installersAside: true, subfolderMode: 'regroup' });
assert.deepEqual(choicesFromAnswers(OFFLINE_QUESTIONS.map((q) => q.suggestedOptions.at(-1))), { groupBy: 'kindYearMonth', tidyNames: false, datePrefix: true, oldFilesAside: false, installersAside: false, subfolderMode: 'regroup' });
assert.equal(choicesFromAnswers(['by year please']).groupBy, 'year');
assert.equal(choicesFromAnswers([undefined, "don't rename anything"]).tidyNames, false);

// plan
const files = [
  f('a', 'IMG_20240312_101500.JPG'),
  f('b', 'IMG_4021 (1).jpg', '2025-06-01T00:00:00Z'),
  f('c', 'Report_final (1).docx'),
  f('d', 'ZoomInstaller.exe'),
  f('e', 'Old Taxes.pdf', '2019-01-01T00:00:00Z', { isOld: true }),
  f('g', 'Hydro Bill March.pdf'),
];
const plan = offlinePlan(files);
const byId = Object.fromEntries(plan.operations.map((o) => [o.fileId, o]));
assert.equal(byId.a.targetFolder, 'Photos'); assert.equal(byId.a.newFileName, 'Photo 2024-03-12 (IMG_20240312_101500).JPG');
assert.equal(byId.b.newFileName, 'Photo 2025-06-01 (IMG_4021).jpg');
assert.equal(byId.c.newFileName, 'Report final.docx'); assert.equal(byId.c.targetFolder, 'Documents');
assert.equal(byId.d.targetFolder, 'Installers');
assert.equal(byId.e.targetFolder, 'Old Files/Documents');
assert.equal(byId.g.newFileName, 'Hydro Bill March.pdf'); assert.equal(byId.g.wasRenamed, false);
assert.equal(plan.operations.length, files.length);

const p2 = offlinePlan(files, { groupBy: 'kindThenYear', tidyNames: false, datePrefix: true, oldFilesAside: false, installersAside: false });
const b2 = Object.fromEntries(p2.operations.map((o) => [o.fileId, o]));
assert.equal(b2.g.newFileName, '2024-03-12 - Hydro Bill March.pdf');
assert.equal(b2.g.targetFolder, 'Documents/2024');
assert.equal(b2.d.targetFolder, 'Installers/2024');
assert.equal(b2.e.targetFolder, 'Documents/2019');

const a = offlineAssessment(files as any);
assert.equal(a.questions.length, 5);
assert.ok(a.detectedPatterns.some((p) => /(doesn't say what it is|don't say what they are)/.test(p)));
console.log('OFFLINE TESTS PASSED');

// version numbers keep their dots
import { tidyStem as tidy2 } from '../src/lib/offlinePlanner.ts';
assert.equal(tidy2('v1.2.3.release.notes'), 'v1.2.3 release notes');
assert.equal(tidy2('report.final.draft'), 'report final draft');
console.log('VERSION NAME TESTS PASSED');

// Samsung and Android number-only photo names
import { isCryptic as cryptic2, offlinePlan as plan2 } from '../src/lib/offlinePlanner.ts';
import { dateTimeInName, toLocalStamp } from '../src/lib/photoTools.ts';
for (const n of ['20261130_110447.jpg', '1795805751915.jpg', '727.jpg', '2026-06-13_-_727.jpg', 'FB_IMG_1795805751915.jpg', '20240101_120000.mp4'])
  assert.ok(cryptic2(n), `photo name says nothing: ${n}`);
for (const n of ['10045.pdf', '2024.xlsx', '1099.pdf', 'Beach 2024.jpg'])
  assert.ok(!cryptic2(n), `keep this name: ${n}`);
assert.equal(dateTimeInName('1795805751915.jpg'), toLocalStamp(new Date(1795805751915)));
assert.equal(dateTimeInName('FB_IMG_1795805751915.jpg'), toLocalStamp(new Date(1795805751915)));
assert.equal(dateTimeInName('1600000000.jpg'), toLocalStamp(new Date(1600000000 * 1000)));
assert.equal(dateTimeInName('9999999999999.jpg'), null);                 // far future: not a date
assert.equal(dateTimeInName('20261130_110447.jpg'), '2026-11-30T11:04:47');
const sam = plan2([{ id: '1', name: '20261130_110447.jpg', relativePath: '20261130_110447.jpg', extension: 'jpg', sizeBytes: 1,
  lastModified: '2026-11-30T21:00:00', takenDate: '2026-11-30T11:04:47' }], { groupBy: 'kind', tidyNames: true, datePrefix: true, oldFilesAside: true, installersAside: true });
assert.equal(sam.operations[0].newFileName, 'Photo 2026-11-30 (20261130_110447).jpg');
console.log('SAMSUNG/ANDROID NAME TESTS PASSED');

// v1.7: subfolder preservation, localized questions, and Unicode clear names
const subAssessEn = offlineAssessment(files as any, 'en', true);
assert.equal(subAssessEn.questions.length, 5);
assert.match(subAssessEn.questions[4].question, /subfolders/i);
assert.ok(subAssessEn.questions[4].suggestedOptions.some((o) => /re-?group/i.test(o)));
assert.ok(subAssessEn.questions[4].suggestedOptions.some((o) => /keep my existing subfolders/i.test(o)));

const subAssessFr = offlineAssessment(files as any, 'fr', false);
assert.equal(subAssessFr.questions.length, 5);
assert.match(subAssessFr.questions[0].question, /regrouper/i);
assert.match(subAssessFr.overviewSummary, /fichiers/i);

const insideChoices = choicesFromAnswers([undefined, undefined, undefined, undefined, 'Keep my existing subfolders and tidy inside each one']);
assert.equal(insideChoices.subfolderMode, 'inside');
const nestedFiles = [
  f('n1', 'Receipt.pdf', '2025-05-10T10:00:00Z', { relativePath: 'Work/Receipt.pdf' }),
  f('n2', 'IMG_9001.jpg', '2025-05-11T10:00:00Z', { relativePath: 'Vacation/IMG_9001.jpg' }),
  f('n3', 'setup.exe', '2025-05-11T10:00:00Z', { relativePath: 'Work/setup.exe' }),
];
const pathMap = new Map(nestedFiles.map((nf) => [nf.id, nf.relativePath]));
const insidePlan = offlinePlan(nestedFiles, { ...insideChoices, groupBy: 'kind', oldFilesAside: false, installersAside: true }, pathMap);
const insideById = Object.fromEntries(insidePlan.operations.map((o) => [o.fileId, o]));
assert.equal(insideById.n1.targetFolder, 'Work/Documents');
assert.equal(insideById.n2.targetFolder, 'Vacation/Photos');
assert.equal(insideById.n3.targetFolder, 'Work/Installers');

for (const n of ['Café menu – été.pdf', 'Facture électricité.pdf', 'रिपोर्ट 2026.pdf', 'Recibo luz marzo.pdf']) {
  assert.ok(!isCryptic(n), `Unicode clear name should not be cryptic: ${n}`);
}
console.log('V1.7 SUBFOLDER/I18N/UNICODE OFFLINE TESTS PASSED');

