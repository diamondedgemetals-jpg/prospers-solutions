"""Android app, Pick a Folder / Sort My Photos IN PLACE (real browser, pretend phone folder).

The app runs as if inside the Android app: a stand-in for the native PhoneFolders plugin keeps a
pretend "Camera" folder in the page (same rules as the Java side: names ignore case, nothing is ever
replaced, hidden files and the Android folder are never listed). Checks:
  A) files end up exactly where the review screen showed, nothing lost, hidden files untouched
  B) Undo Everything puts every file back and removes the folders Prospers made
  C) after "closing the app" (page reload), picking the folder again offers Put Them All Back,
     and that restores everything too

    npm run build && npx vite preview --port 4173 &
    python3 tests/e2e/make_data.py
    python3 tests/e2e/phone_folder.py
"""
import base64, json, os, re, sys
import piexif
from playwright.sync_api import sync_playwright

APP = 'http://localhost:4173'
SRC = '/tmp/pt/data/u3-Photos'
PROBLEMS = []


def seed():
    files, dates = {}, {}
    for name in sorted(os.listdir(SRC)):
        p = f'{SRC}/{name}'
        data = open(p, 'rb').read()
        files[name] = {'b64': base64.b64encode(data).decode(), 'size': len(data), 'modified': int(os.path.getmtime(p) * 1000)}
        try:
            d = piexif.load(p)['Exif'].get(piexif.ExifIFD.DateTimeOriginal)
            if d:
                dates[name] = d.decode()
        except Exception:
            pass
    dup = files['IMG_4402.jpg']
    files['Old phone/IMG_4402.jpg'] = dict(dup)  # exact copy in a subfolder
    dates['Old phone/IMG_4402.jpg'] = dates.get('IMG_4402.jpg')
    files['.nomedia'] = {'b64': '', 'size': 0, 'modified': 1700000000000}
    files['.thumbnails/t1.jpg'] = dict(dup)
    files['Android/data/some.app/cache.bin'] = {'b64': base64.b64encode(b'app data').decode(), 'size': 8, 'modified': 1700000000000}
    return {'files': files, 'dates': {k: v for k, v in dates.items() if v}}


FAKE = r'''
(() => {
  const SEED = __SEED__;
  const KEY = 'fakePhoneFolder';
  const low = (p) => p.toLowerCase();
  const parentOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
  let st = JSON.parse(sessionStorage.getItem(KEY) || 'null');
  const save = () => sessionStorage.setItem(KEY, JSON.stringify(st));
  const addFolders = (path, made) => {
    const parts = path.split('/').slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const f = parts.slice(0, i).join('/');
      if (!st.folders[low(f)]) { st.folders[low(f)] = f; made && made.push(f); }
    }
  };
  if (!st) {
    st = { files: {}, folders: { '': '' }, texts: {} };
    for (const [p, f] of Object.entries(SEED.files)) {
      st.files[low(p)] = { path: p, id: p, size: f.size, modified: f.modified };
      addFolders(p);
    }
    save();
  }
  const hidden = (p) => p.split('/').some((s, i, a) => s.startsWith('.') || (i < a.length - 1 && low(s) === 'android'));
  const bytes = (id) => Uint8Array.from(atob(SEED.files[id].b64), (c) => c.charCodeAt(0));
  const get = (path) => { const f = st.files[low(path)]; if (!f) throw new Error(`"${path}" is not there any more.`); return f; };
  const impl = {
    async pickFolder() { return { tree: 'content://fake/tree/primary%3ADCIM%2FCamera', name: 'Camera', canWrite: true }; },
    async list() {
      const files = Object.values(st.files).filter((f) => !hidden(f.path)).sort((a, b) => a.path.localeCompare(b.path))
        .map((f) => ({ path: f.path, name: f.path.split('/').pop(), size: f.size, modified: f.modified, mime: '' }));
      return { files, hitLimit: false, tooDeep: 0 };
    },
    async hash({ path }) {
      const d = await crypto.subtle.digest('SHA-256', bytes(get(path).id));
      return { hash: [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('') };
    },
    async cameraDate({ path }) { return { date: SEED.dates[get(path).id] }; },
    async thumbnail() { return {}; },
    async readText({ path, bytes: n }) {
      if (st.texts[low(path)] !== undefined) return { text: st.texts[low(path)].slice(0, n) };
      return { text: new TextDecoder().decode(bytes(get(path).id).slice(0, n)) };
    },
    async readFile({ path }) { return { data: SEED.files[get(path).id].b64 }; },
    async writeText({ path, text }) { addFolders(path); st.texts[low(path)] = text; save(); },
    async move({ from, toFolder, toName }) {
      const f = get(from);
      const join = (n) => (toFolder ? `${toFolder}/${n}` : n);
      if (join(toName) === from) return { path: from, newFolders: [] };
      const dot = toName.lastIndexOf('.');
      const stem = dot > 0 ? toName.slice(0, dot) : toName, ext = dot > 0 ? toName.slice(dot) : '';
      let name = toName;
      for (let n = 2; st.files[low(join(name))] && low(join(name)) !== low(from); n++) name = `${stem} (${n})${ext}`;
      const made = [];
      if (toFolder) addFolders(`${toFolder}/x`, made);
      delete st.files[low(from)];
      st.files[low(join(name))] = { ...f, path: join(name) };
      save();
      return { path: join(name), newFolders: made };
    },
    async removeEmptyFolders({ paths }) {
      let removed = 0;
      for (const p of [...paths].sort((a, b) => b.split('/').length - a.split('/').length)) {
        const k = low(p);
        if (!st.folders[k]) continue;
        const busy = Object.keys(st.files).some((f) => f.startsWith(k + '/')) || Object.keys(st.folders).some((f) => f.startsWith(k + '/'));
        if (!busy) { delete st.folders[k]; removed++; }
      }
      save();
      return { removed };
    },
  };
  window.__fake = () => st;
  window.androidBridge = { postMessage() {} };
  window.Capacitor = {
    PluginHeaders: [{ name: 'PhoneFolders', methods: Object.keys(impl).map((name) => ({ name, rtype: 'promise' })) }],
    nativePromise: (plugin, method, options) =>
      plugin === 'PhoneFolders' ? impl[method](options) : Promise.reject(new Error(`${plugin}.${method} not in this test`)),
  };
})();
'''


def check(label, ok, detail=''):
    print(f'  {"OK " if ok else "BAD"} {label}' + (f' -- {detail}' if detail and not ok else ''))
    if not ok:
        PROBLEMS.append(label)


def where(pg):
    st = pg.evaluate('window.__fake()')
    return {f['id']: f['path'] for f in st['files'].values()}, st


def board(pg):
    out = []
    for s in pg.locator('section:has(> header h3)').all():
        folder = s.locator('h3').get_attribute('title') or s.locator('h3').inner_text()
        if folder.startswith('Left Out'):
            continue
        for li in s.locator('li').all():
            names = li.locator('span.font-mono').all_inner_texts()
            if names:
                out.append((names[0], folder))  # the file's own name (a name idea may show next to it)
    return sorted(out)


def go_organizer(pg):
    pg.goto(APP)
    pg.locator('button:visible').filter(has_text=re.compile(r'^(Device File Organizer|Organizer)$')).first.click()
    pg.wait_for_timeout(400)


def main():
    script = FAKE.replace('__SEED__', json.dumps(seed()))
    with sync_playwright() as p:
        b = p.chromium.launch(channel='chrome')
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
                            user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36')
        ctx.add_init_script(script)
        pg = ctx.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        go_organizer(pg)
        original, st0 = where(pg)
        folders0 = sorted(st0['folders'].keys())

        print('\n[A] Sort My Photos in the phone folder, then Organize Now')
        check('"Pick a Folder" button shows in the app', pg.get_by_role('button', name='Pick a Folder').is_visible())
        pg.get_by_role('button', name='Sort My Photos').click()
        pg.get_by_role('button', name='Organize Now').wait_for(timeout=30000)
        shown = board(pg)
        check('save bar says the files move inside "Camera"', pg.get_by_text(re.compile('Moves them into folders inside "Camera"')).count() == 1)
        pg.screenshot(path='/tmp/pt/phone-review.png', full_page=True)
        pg.get_by_role('button', name='Organize Now').click()
        pg.get_by_role('button', name='Yes, move them').wait_for(timeout=5000)
        pg.screenshot(path='/tmp/pt/phone-confirm.png')
        pg.get_by_role('button', name='Yes, move them').click()
        pg.get_by_text('Where are my files?').wait_for(timeout=30000)
        print('   finished screen:', pg.locator('h2').first.inner_text(), '|', pg.locator('section p').first.inner_text()[:160])
        pg.screenshot(path='/tmp/pt/phone-done.png', full_page=True)
        after, st1 = where(pg)
        check('same number of files', len(after) == len(original), f'{len(original)} -> {len(after)}')
        check('every file still there (same contents)', sorted(after) == sorted(original))
        for h in ['.nomedia', '.thumbnails/t1.jpg', 'Android/data/some.app/cache.bin']:
            check(f'hidden/app file untouched: {h}', after.get(h) == h, after.get(h))
        moved_view = sorted((path.split('/')[-1], path.rsplit('/', 1)[0] if '/' in path else '')
                            for fid, path in after.items() if not any(s.startswith('.') for s in path.split('/')) and not path.startswith('Android/'))
        check('files are exactly where the review screen showed', moved_view == shown, f'\n     screen: {shown}\n     disk:   {moved_view}')
        check('some files really moved', sum(1 for k in original if original[k] != after[k]) >= 9)
        log = json.loads(st1['texts'].get('.prospers/undo-list.json', '{}'))
        check('undo list saved inside the folder (hidden)', len(log.get('runs', [])) == 1 and len(log['runs'][0]['moves']) >= 9)
        for fid in sorted(original):
            if original[fid] != after[fid]:
                print(f'     {original[fid]:38} -> {after[fid]}')

        print('\n[B] Undo Everything')
        pg.get_by_role('button', name='Undo Everything').click()
        pg.get_by_text(re.compile('^(Undone|Mostly undone)')).wait_for(timeout=30000)
        print('   ', pg.get_by_text(re.compile('^(Undone|Mostly undone)')).inner_text())
        back, st2 = where(pg)
        check('every file back exactly where it was', back == original)
        check('folders Prospers made are gone again (only the hidden undo list stays)',
              sorted(k for k in st2['folders'] if k != '.prospers') == folders0, str(sorted(set(st2['folders']) - set(folders0))))
        log = json.loads(st2['texts'].get('.prospers/undo-list.json', '{}'))
        check('undo list emptied', log.get('runs') == [])

        print('\n[C] Organize again, close the app, come back, Put Them All Back')
        pg.get_by_role('button', name='Back to File List').click()
        pg.get_by_role('button', name='Organize Now').click()
        pg.get_by_role('button', name='Yes, move them').click()
        pg.get_by_text('Where are my files?').wait_for(timeout=30000)
        moved_again, _ = where(pg)
        check('moved again', moved_again == after)
        go_organizer(pg)  # page reload = app closed and opened again
        pg.get_by_role('button', name='Sort My Photos').click()
        pg.get_by_role('button', name='Put Them All Back').wait_for(timeout=30000)
        print('   banner:', pg.get_by_text(re.compile('Prospers sorted .* before')).inner_text())
        pg.screenshot(path='/tmp/pt/phone-putback-banner.png', full_page=True)
        pg.get_by_role('button', name='Put Them All Back').click()
        pg.get_by_role('heading', name='Undo finished').wait_for(timeout=30000)
        print('   ', pg.locator('section p').first.inner_text())
        back2, st3 = where(pg)
        check('every file back exactly where it was (after reopening)', back2 == original)
        check('folders Prospers made are gone (after reopening)', sorted(k for k in st3['folders'] if k != '.prospers') == folders0)
        check('no Back to File List on a stale list', pg.get_by_role('button', name='Back to File List').count() == 0)
        width = pg.evaluate('document.documentElement.scrollWidth')
        check('fits a 390-wide phone', width <= 390, str(width))
        check('no page errors', not errors, '; '.join(errors))
        ctx.close()
        b.close()
    print('\nRESULT:', 'ALL GOOD' if not PROBLEMS else f'{len(PROBLEMS)} problems: {PROBLEMS}')
    sys.exit(1 if PROBLEMS else 0)


main()
