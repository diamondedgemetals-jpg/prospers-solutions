import assert from 'node:assert/strict';
import { DICTS, LANGUAGES } from '../src/lib/i18n.ts';

const codes = LANGUAGES.map((l) => l.code).sort();
assert.deepEqual(codes, ['en', 'es', 'fr', 'hi'], 'all 4 languages must be registered');

const baseKeys = Object.keys(DICTS.en).sort();
assert.ok(baseKeys.length > 50, 'expected substantial translation dictionary');

for (const lang of ['en', 'fr', 'es', 'hi'] as const) {
  const dict = DICTS[lang];
  const keys = Object.keys(dict).sort();
  const missing = baseKeys.filter((k) => !(k in dict));
  const extra = keys.filter((k) => !(k in DICTS.en));
  assert.deepEqual(missing, [], `${lang} is missing keys: ${missing.join(', ')}`);
  assert.deepEqual(extra, [], `${lang} has extra keys: ${extra.join(', ')}`);
  for (const [k, v] of Object.entries(dict)) {
    assert.equal(typeof v, 'string', `${lang}.${k} must be a string`);
    assert.ok(v.trim().length > 0, `${lang}.${k} must not be empty`);
  }
}

console.log(`I18N TESTS PASSED (${baseKeys.length} keys x 4 languages)`);
