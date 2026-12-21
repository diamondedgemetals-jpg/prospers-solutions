import re
"""Three mock users, end to end in a real browser. Every file is fingerprinted going in and
checked coming out: nothing lost, nothing doubled, right folder, file type kept."""
import base64, hashlib, io, json, os, re, sys, zipfile
from playwright.sync_api import sync_playwright

DATA = '/tmp/pt/data'
APP = 'http://localhost:4173'
JUNK = {'.DS_Store', 'Thumbs.db', 'desktop.ini', 'node_modules'}
RESULTS = {}
OURS = ('Sorted by Prospers', '_Organized_by_Prospers')


def is_junk(rel):
    return any(seg in JUNK or seg.startswith('.') for seg in rel.split('/'))


def inventory(root):
    out = []
    for dp, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(dp, f); rel = os.path.relpath(p, root)
            out.append({'rel': rel, 'sha': hashlib.sha256(open(p, 'rb').read()).hexdigest(), 'ext': ext(rel)})
    return sorted(out, key=lambda x: x['rel'])


def ext(path):
    n = path.split('/')[-1]
    return n.rsplit('.', 1)[1].lower() if '.' in n.strip('.') and not n.startswith('.') else ''


def verify(label, inputs, outputs, left_out=(), expect=None):
    """inputs: inventory; outputs: [(path, sha)] (system files removed); expect(rel, out_path) -> problem or None"""
    problems, rows = [], []
    outputs = [(p, s) for p, s in outputs if not p.split('/')[-1].startswith(('_Organization_Summary', 'Read me - what went where')) and '/_Undo/' not in '/' + p]
    by_sha = {}
    for p, s in outputs:
        by_sha.setdefault(s, []).append(p)
    used = set()
    real = [i for i in inputs if not is_junk(i['rel'])]
    for i in inputs:
        if is_junk(i['rel']):
            hits = [p for p in by_sha.get(i['sha'], []) if p.split('/')[-1] == i['rel'].split('/')[-1]]
            rows.append((i['rel'], 'skipped (system file)' if not hits else 'SAVED?!'))
            if hits: problems.append(f'system file was copied: {i["rel"]}')
            continue
        if i['rel'] in left_out:
            rows.append((i['rel'], 'left out by user (not saved)'))
            continue
        cands = [p for p in by_sha.get(i['sha'], []) if p not in used]
        if not cands:
            problems.append(f'MISSING: {i["rel"]} is not in the result'); rows.append((i['rel'], '*** MISSING ***')); continue
        # same content twice (exact copies): pair each input with its own output
        # identical contents (copies, empty files): prefer the one with the same name and type
        stem = i['rel'].split('/')[-1].rsplit('.', 1)[0].lower()
        cands.sort(key=lambda c: (ext(c) != i['ext'], stem not in c.lower()))
        pick = cands[0]
        if expect:
            for c in cands:
                if expect(i['rel'], c) is None: pick = c; break
        used.add(pick)
        rows.append((i['rel'], pick))
        if ext(pick) != i['ext']:
            problems.append(f'file type changed: {i["rel"]} -> {pick}')
        if expect:
            why = expect(i['rel'], pick)
            if why: problems.append(f'wrong place: {i["rel"]} -> {pick} ({why})')
    for p, s in outputs:
        if p not in used:
            problems.append(f'EXTRA file in result (doubled or unknown): {p}')
    saved = sum(1 for r in rows if not r[1].startswith(('skipped', 'left out', '***')))
    print(f'\n===== {label} =====')
    w = max(len(r[0]) for r in rows)
    for a, b in rows:
        print(f'  {a.ljust(w)}  ->  {b}')
    print(f'  In: {len(inputs)} files ({len(real)} real, {len(inputs) - len(real)} system junk) | saved: {saved} | left out: {len(left_out)} | result files: {len(outputs)}')
    print('  RESULT:', 'ALL GOOD' if not problems else f'{len(problems)} PROBLEM(S)')
    for p in problems:
        print('   -', p)
    RESULTS[label] = problems
    return problems


def chrome_kwargs():
    return {'executable_path': '/usr/bin/google-chrome', 'args': ['--no-sandbox']} if os.path.exists('/usr/bin/google-chrome') else {'args': ['--no-sandbox']}


def go_organizer(pg):
    pg.goto(APP)
    if pg.get_by_role('heading', name='Organize your files').count() == 0:
        pg.locator('button:visible').filter(has_text=re.compile(r'^(Device File Organizer|Organizer)$')).first.click()
    pg.wait_for_timeout(500)


def answer_and_organize(pg):
    pg.get_by_role('button', name=re.compile('Next: 5 Questions')).click()
    cb = pg.locator('label:has-text("I agree to these 5 answers") input[type=checkbox]')
    cb.wait_for(timeout=20000)
    if not cb.is_checked():
        cb.click()
    pg.get_by_role('button', name='Organize My Files').click()
    pg.get_by_role('button', name=re.compile('^Save$|Save \\d+ Photo')).wait_for(timeout=20000)


def board(pg):
    """What the user sees: {file name shown: folder} from the Folders view."""
    out = []
    for s in pg.locator('section:has(> header h3)').all():
        folder = s.locator('h3').get_attribute('title') or s.locator('h3').inner_text()
        if folder.startswith('Left Out'):
            continue
        for n in s.locator('li span.font-mono').all_inner_texts():
            out.append((n, folder))
    return out


def screen_says(shown, name, folder):
    """None if the screen showed this file in this folder (or doesn't show the name), else what it showed."""
    places = [f for n, f in shown if n == name]
    return None if not places or folder in places else ' / '.join(places)


# ---------------- Mock user 1 ----------------
def user1(b):
    root = f'{DATA}/u1-Downloads'
    inputs = inventory(root)
    files = {i['rel']: base64.b64encode(open(f'{root}/{i["rel"]}', 'rb').read()).decode() for i in inputs}
    opfs = """
    window.showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory();
      try { await root.removeEntry('Downloads', {recursive: true}); } catch {}
      const top = await root.getDirectoryHandle('Downloads', {create: true});
      for (const [rel, b64] of Object.entries(%s)) {
        const parts = rel.split('/'); let d = top;
        for (const seg of parts.slice(0, -1)) d = await d.getDirectoryHandle(seg, {create: true});
        const fh = await d.getFileHandle(parts.at(-1), {create: true});
        const w = await fh.createWritable();
        await w.write(Uint8Array.from(atob(b64), c => c.charCodeAt(0))); await w.close();
      }
      return top;
    };""" % json.dumps(files)

    def assess(route):
        route.fulfill(json={
            'overviewSummary': 'A busy Downloads folder: bills, tax papers, installers, photos and a few documents.',
            'detectedPatterns': ['Bills and invoices', 'Tax papers', 'Installers', 'Copies of the same photo'],
            'proposedCategories': [{'name': 'Bills & Utilities', 'description': 'bills', 'estimatedCount': 2}],
            'questions': [{'id': f'q{n}', 'question': q, 'whyItMatters': 'helps sorting', 'suggestedOptions': [o, 'Other']}
                          for n, (q, o) in enumerate([('Group by topic or by year?', 'By topic'), ('Add dates to names?', 'Yes, at the front'),
                                                      ('What about installers?', 'Put them aside'), ('Rename unclear files?', 'Yes'),
                                                      ('Keep your sub-folders?', 'No, sort everything')], 1)]})

    # A realistic AI answer, with mistakes on purpose
    def organize(route):
        req = json.loads(route.request.post_data)
        ops = []
        for f in req['files']:
            n, rel = f['name'], f['relativePath']
            folder, name = 'Other Stuff', n
            if 'Hydro' in n: folder, name = 'Bills & Utilities', 'BC Hydro Bill - March 2024.docx'  # wrong file type
            elif 'Fortis' in n: folder, name = '../../Bills & Utilities', 'FortisBC Gas Invoice - April 2023.pdf'  # sneaky folder
            elif n.startswith('Scan_'): folder, name = 'Health/Receipts', 'Dental Receipt - Dr Smith.pdf'
            elif n == 'Untitled.txt': folder, name = 'Notes & Lists', 'Grocery List.txt'
            elif n.startswith('Document'): folder, name = 'Letters', 'Strata Parking Letter.docx'
            elif n.startswith('Report_final'): folder, name = 'Clubs & Community', 'Garden Club Annual Report.docx'  # same name twice
            elif n.startswith('IMG_'): folder, name = 'Photos', '2023-07-15 Summer Photo.jpg'
            elif n.startswith('Screenshot'): folder, name = 'Screenshots', 'Screenshot 2024-03-12.png'
            elif n.endswith('.exe'): folder, name = 'Software Installers', n
            elif 'budget' in n: folder, name = 'Money/Budgets', 'Household Budget 2024.xlsx'
            elif 'recipes/' in rel: folder, name = 'Recipes', n.replace('_', ' ').title().replace('.Txt', '.txt')
            elif 'T4' in n: folder, name = 'Taxes/2023', 'Taxes/T4 2023.pdf'  # slash inside a name
            elif 'NOA' in n: folder, name = 'Taxes/2023', 'Notice of Assessment 2023.pdf'
            elif 'pharmacy' in n: folder, name = 'Health/Receipts', 'Pharmacy Receipt 2023.pdf'
            elif n.endswith('.zip'): folder, name = 'Zipped Files', n
            elif n.endswith('.mp3'): continue  # the AI "forgets" this file
            ops.append({'fileId': f['id'], 'originalPath': rel, 'targetFolder': folder, 'newFileName': name,
                        'reason': 'Grouped by topic', 'wasRenamed': name != n})
            if 'cookies' in n:  # the AI lists one file twice
                ops.append({**ops[-1], 'targetFolder': 'Desserts'})
        route.fulfill(json={'planSummary': 'Sorted by topic.', 'categoriesCreated': [], 'operations': ops})

    pg = b.new_page(viewport={'width': 1300, 'height': 900})
    pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    pg.add_init_script(opfs)
    pg.route('**/api/files/assess', assess)
    pg.route('**/api/files/organize', organize)
    pg.route('**/api/files/peek', lambda r: r.fulfill(json={'titles': []}))
    go_organizer(pg)
    pg.get_by_role('button', name='Pick a Folder').click()
    pg.get_by_role('button', name=re.compile('Next: 5 Questions')).wait_for(timeout=20000)
    answer_and_organize(pg)
    shown = board(pg)
    pg.screenshot(path='/tmp/pt/u1-review.png', full_page=True)
    bar = pg.locator('div.fixed.bottom-0').inner_text().replace('\n', ' | ')
    pg.get_by_role('button', name='Save', exact=True).click()
    pg.get_by_text('Where are my files?').wait_for(timeout=20000)
    steps = pg.locator('div:has(> p:text-is("Where are my files?")) ol').inner_text().replace('\n', ' ')
    tree = pg.evaluate("""async () => { const out = []; const root = await navigator.storage.getDirectory();
      async function walk(d, p) { for await (const [n, h] of d.entries()) {
        if (h.kind === 'directory') await walk(h, p + n + '/');
        else { const buf = await (await h.getFile()).arrayBuffer();
               const dig = await crypto.subtle.digest('SHA-256', buf);
               out.push([p + n, [...new Uint8Array(dig)].map(x => x.toString(16).padStart(2, '0')).join('')]); } } }
      await walk(await root.getDirectoryHandle('Downloads'), ''); return out.sort(); }""")
    pg.close()
    run = [t for t in tree if t[0].startswith(OURS)]
    run_folder = run[0][0].split('/')[0] if run else '?'
    originals = [t for t in tree if not t[0].startswith(OURS)]
    print('\n[user 1] save bar said:', bar)
    print('[user 1] where-are-my-files:', steps)
    # Originals must be untouched
    orig_ok = sorted((i['rel'], i['sha']) for i in inputs) == sorted(tuple(t) for t in originals)
    print('[user 1] original files untouched:', orig_ok)
    if not orig_ok: RESULTS.setdefault('user1-originals', ['originals changed'])

    def expect(rel, out):
        out = out.split('/', 1)[1] if '/' in out else out
        folder = out.rsplit('/', 1)[0] if '/' in out else ''
        if '..' in out: return 'escaped its folder'
        if rel.startswith('IMG_4021 (1)'): return None if folder == 'Review Duplicates' else 'exact copy should be in Review Duplicates'
        seen = screen_says(shown, out.rsplit('/', 1)[-1], folder)
        if seen: return f'screen showed "{seen}"'
        return None
    verify('Mock user 1 - Mom, computer, AI sorting, Save Everything into her folder', inputs,
           [(p.split('/', 1)[1] if p.startswith(run_folder) else p, s) for p, s in run], expect=lambda r, o: expect(r, run_folder + '/' + o))


# ---------------- Mock user 2 ----------------
def user2(b):
    root = f'{DATA}/u2-Business'
    inputs = inventory(root)
    pg = b.new_page(viewport={'width': 1300, 'height': 2200}, accept_downloads=True)
    pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    pg.add_init_script(save_picker_only())
    go_organizer(pg)
    pg.locator('input[type=file]').nth(0).set_input_files(root)
    pg.get_by_text('Private Mode:').wait_for(timeout=20000)
    pg.get_by_text('Private Mode:').click()
    answer_and_organize(pg)
    before = board(pg)
    print('\n[user 2] folders the app made:', sorted(set(f for _, f in before)))
    # The user rearranges things
    def chip(text):
        return pg.locator('li', has_text=text).first
    def card(folder):
        return pg.locator(f'section:has(> header h3[title="{folder}"])')
    chip('price list').drag_to(card('Documents'))                      # drag
    chip('notes').click()                                                # tap to pick
    pg.get_by_placeholder('Folder name').fill('Scrap Yard')
    pg.get_by_role('button', name='Add', exact=True).click()             # new folder, picked file goes in
    vids = [f for _, f in board(pg) if f.startswith('Videos')][0]
    pg.get_by_role('button', name=f'Rename {vids}').click()              # rename a folder
    inp = pg.locator('section header input').first; inp.fill('Yard Videos'); inp.press('Enter')
    pg.get_by_role('button', name=re.compile('Leave out logo')).click()  # skip one file
    after = board(pg)
    pg.screenshot(path='/tmp/pt/u2-review.png', full_page=True)
    bar = pg.locator('div.fixed.bottom-0').inner_text().replace('\n', ' | ')
    pg.get_by_role('button', name='Save', exact=True).click()
    pg.get_by_text('Where are my files?').wait_for(timeout=20000)
    steps = pg.locator('div:has(> p:text-is("Where are my files?")) ol').inner_text().replace('\n', ' ')
    tree = opfs_tree(pg, 'SaveHere')
    calls = pg.evaluate('window.__pickerCalls')
    pg.close()
    print('[user 2] save bar said:', bar)
    print('[user 2] "where to save" window opened:', len(calls), 'time(s)', calls)
    print('[user 2] where-are-my-files:', steps)
    keep = [t for t in tree if not t[0].startswith(OURS)]
    print('[user 2] file already in the chosen folder:', keep)
    if keep != [('my old note.txt', hashlib.sha256(b'keep me').hexdigest())]: RESULTS['user2-existing'] = ['existing file changed']
    outs = [(p.split('/', 1)[1], h) for p, h in tree if p.startswith(OURS) and '/_Undo/' not in p]

    def expect(rel, out):
        folder, name = out.rsplit('/', 1) if '/' in out else ('', out)
        seen = screen_says(after, name, folder)
        if seen or not any(n == name for n, _ in after): return f'screen showed "{seen}"'
        n = rel.split('/')[-1]
        want = {'price list.csv': 'Documents', 'notes.md': 'Scrap Yard', 'yard walkthrough.mp4': 'Yard Videos'}.get(n)
        if want and folder != want: return f'user put it in "{want}"'
        if n == 'invoice - Copy.pdf' or (rel == 'invoices/2024/invoice.pdf' and folder == 'Review Duplicates'):
            return None if folder in ('Review Duplicates', 'Documents') else 'copy pair should be Documents + Review Duplicates'
        if n.endswith('.msi'):
            return None if folder == 'Installers' else 'installer should be in Installers'
        if rel in ('invoices/2021/invoice.pdf', 'customers.xlsx', 'staff handbook.docx'):
            return None if folder.startswith('Old Files') else 'old file should be in Old Files'
        return None
    verify('Mock user 2 - business folder, Private Mode, moved/renamed/skipped files, saved into a folder they chose', inputs, outs,
           left_out={'logo.svg'}, expect=expect)


# ---------------- Mock user 3 ----------------
def user3(b):
    root = f'{DATA}/u3-Photos'
    inputs = inventory(root)
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, accept_downloads=True,
                        user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36')
    ctx.add_init_script('delete window.showDirectoryPicker;')  # real phones don't have it
    pg = ctx.new_page(); pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    go_organizer(pg)
    with pg.expect_file_chooser() as fc:
        pg.get_by_role('button', name='Sort My Photos').click()
    fc.value.set_files([f'{root}/{i["rel"]}' for i in inputs])
    pg.get_by_role('button', name=re.compile('Save \\d+ Photo')).wait_for(timeout=30000)
    pg.get_by_role('button', name='Use all name ideas').click(); pg.wait_for_timeout(300)   # this user likes the ideas
    shown = board(pg)
    width = pg.evaluate('document.documentElement.scrollWidth')
    print(f'\n[user 3] page width on a 390-wide phone: {width}', 'OK' if width <= 390 else 'TOO WIDE')
    if width > 390: RESULTS['user3-width'] = ['page wider than phone']
    pg.screenshot(path='/tmp/pt/u3-review.png', full_page=True)
    with pg.expect_download() as d:
        pg.get_by_role('button', name=re.compile('Save \\d+ Photo')).click()
    pg.get_by_text('Where are my files?').wait_for(timeout=20000)
    steps = pg.locator('div:has(> p:text-is("Where are my files?")) ol').inner_text().replace('\n', ' ')
    z = zipfile.ZipFile(io.BytesIO(open(d.value.path(), 'rb').read()))
    outs = [(n, hashlib.sha256(z.read(n)).hexdigest()) for n in z.namelist() if not n.endswith('/')]
    pg.screenshot(path='/tmp/pt/u3-done.png', full_page=True)
    ctx.close()
    print('\n[user 3] where-are-my-files:', steps)
    want = {'IMG_20220814_183005.jpg': 'Photos/2022/08 - August', 'IMG_20231225_091500.jpg': 'Photos/2023/12 - December',
            'IMG_20231225_091500 (1).jpg': 'Review Duplicates', 'PXL_20240102_120000123.jpg': 'Photos/2024/01 - January',
            'DSC_0012.JPG': 'Photos/2024/01 - January', 'IMG_4402.jpg': 'Photos/2024/07 - July',
            'IMG-20240702-WA0004.jpg': 'Review Similar', 'Screenshot_20240305-101530.png': 'Screenshots/2024/03 - March',
            'VID_20230105_101500.mp4': 'Videos/2023/01 - January', 'holiday-no-date.png': 'Photos/2021/06 - June'}
    date_in_name = {'IMG_20220814_183005.jpg': '2022-08-14 18.30', 'IMG_20231225_091500.jpg': '2023-12-25 09.15',
                    'PXL_20240102_120000123.jpg': '2024-01-02 12.00', 'DSC_0012.JPG': '2024-01-02 16.45', 'IMG_4402.jpg': '2024-07-01 20.10'}

    def expect(rel, out):
        folder, name = out.rsplit('/', 1)
        problems = []
        if rel in want and folder != want[rel]:
            # the exact-copy pair: either one may be the one set aside
            pair = {'IMG_20231225_091500.jpg', 'IMG_20231225_091500 (1).jpg'}
            if not (rel in pair and folder in ('Review Duplicates', 'Photos/2023/12 - December')):
                problems.append(f'expected "{want[rel]}"')
        stem = rel.rsplit('.', 1)[0].replace(' (1)', '')
        if stem not in name: problems.append('original camera name not kept in new name')
        if rel in date_in_name and folder.startswith('Photos') and not name.startswith(date_in_name[rel]):
            problems.append(f'name should start with {date_in_name[rel]}')
        seen = screen_says(shown, name, folder)
        if seen: problems.append(f'screen showed "{seen}"')
        return '; '.join(problems) or None
    verify('Mock user 3 - phone, Sort My Photos, Save', inputs, outs, expect=expect)


SAVE_PICKER = """
    window.__pickerCalls = [];
    window.__saveHere = async () => {
      const root = await navigator.storage.getDirectory();
      const d = await root.getDirectoryHandle('SaveHere', {create: true});
      const f = await d.getFileHandle('my old note.txt', {create: true});
      if ((await f.getFile()).size === 0) { const w = await f.createWritable(); await w.write('keep me'); await w.close(); }
      return d;
    };
    window.__wipeSaveHere = (async () => { const root = await navigator.storage.getDirectory();
      try { await root.removeEntry('SaveHere', {recursive: true}); } catch {} })();
"""


def save_picker_only():
    return SAVE_PICKER + """
    window.showDirectoryPicker = async (o) => { window.__pickerCalls.push(o || {}); await window.__wipeSaveHere; return window.__saveHere(); };"""


def opfs_loader(root, top):
    files = {i['rel']: base64.b64encode(open(f'{root}/{i["rel"]}', 'rb').read()).decode() for i in inventory(root)}
    return SAVE_PICKER + """
    window.showDirectoryPicker = async (o) => {
      window.__pickerCalls.push(o || {});
      if (o && o.id === 'prospers-save') { await window.__wipeSaveHere; return window.__saveHere(); }
      const root = await navigator.storage.getDirectory();
      try { await root.removeEntry(%s, {recursive: true}); } catch {}
      const top = await root.getDirectoryHandle(%s, {create: true});
      for (const [rel, b64] of Object.entries(%s)) {
        const parts = rel.split('/'); let d = top;
        for (const seg of parts.slice(0, -1)) d = await d.getDirectoryHandle(seg, {create: true});
        const fh = await d.getFileHandle(parts.at(-1), {create: true});
        const w = await fh.createWritable();
        await w.write(Uint8Array.from(atob(b64), c => c.charCodeAt(0))); await w.close();
      }
      return top;
    };""" % (json.dumps(top), json.dumps(top), json.dumps(files))


def opfs_tree(pg, top):
    return [tuple(x) for x in pg.evaluate("""async (top) => { const out = []; const root = await navigator.storage.getDirectory();
      async function walk(d, p) { for await (const [n, h] of d.entries()) {
        if (h.kind === 'directory') await walk(h, p + n + '/');
        else { const buf = await (await h.getFile()).arrayBuffer();
               const dig = await crypto.subtle.digest('SHA-256', buf);
               out.push([p + n, [...new Uint8Array(dig)].map(x => x.toString(16).padStart(2, '0')).join('')]); } } }
      await walk(await root.getDirectoryHandle(top), ''); return out.sort(); }""", top)]


# ---------------- Run 4: remove old copies, then Undo Everything ----------------
def user4(b):
    root = f'{DATA}/u4-Pictures'
    inputs = inventory(root)
    original = sorted((i['rel'], i['sha']) for i in inputs)
    pg = b.new_page(viewport={'width': 1300, 'height': 900})
    pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    pg.add_init_script(opfs_loader(root, 'Pictures'))
    go_organizer(pg)
    pg.get_by_role('button', name='Pick a Folder').click()
    pg.get_by_text('Private Mode:').wait_for(timeout=20000)
    pg.get_by_text('Private Mode:').click()
    answer_and_organize(pg)
    pg.get_by_role('button', name='More').click()
    pg.get_by_text('also remove the old copies').click()
    checked = pg.locator('label:has-text("also remove the old copies") input').is_checked()
    pg.get_by_role('button', name='Save', exact=True).click()
    pg.get_by_text('Where are my files?').wait_for(timeout=30000)
    msg = pg.locator('section p.text-sm, section p.sm\\:text-base').first.inner_text()
    after_save = opfs_tree(pg, 'Pictures')
    run = [t for t in after_save if t[0].startswith(OURS)]
    run_folder = run[0][0].split('/')[0]
    left_behind = [t[0] for t in after_save if not t[0].startswith(OURS)]
    print(f'\n[run 4] "remove the old copies" ticked: {checked}')
    print(f'[run 4] finished screen: {msg}')
    print(f'[run 4] still in the old places after saving: {left_behind}')
    verify('Run 4a - remove old copies: everything arrived in the new folder', inputs,
           [(p.split('/', 1)[1], h) for p, h in run])
    stray = [x for x in left_behind if not is_junk(x)]
    if stray: RESULTS['run4-not-removed'] = [f'not removed: {stray}']
    # Undo
    pg.get_by_role('button', name='Undo Everything').click()
    pg.get_by_text(re.compile('^(Undone|Mostly undone)')).wait_for(timeout=30000)
    undo_msg = pg.get_by_text(re.compile('^(Undone|Mostly undone)')).inner_text()
    after_undo = opfs_tree(pg, 'Pictures')
    pg.close()
    print(f'\n[run 4] after Undo Everything: {undo_msg}')
    same = after_undo == original
    print('[run 4] every file back in its exact place, byte for byte:', same)
    if not same:
        print('   missing:', sorted(set(original) - set(after_undo)))
        print('   extra  :', sorted(set(after_undo) - set(original)))
        RESULTS['run4-undo'] = ['undo did not restore exactly']
    else:
        RESULTS['Run 4b - Undo Everything restores every file exactly'] = []


# ---------------- Run 5: any kind of file + double-click Organize/Undo files ----------------
def user5(b):
    import shutil, subprocess
    root = f'{DATA}/u5-Project'
    inputs = inventory(root)
    pg = b.new_page(viewport={'width': 1300, 'height': 1000}, accept_downloads=True)
    pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    go_organizer(pg)
    pg.locator('input[type=file]').nth(0).set_input_files(root)
    pg.get_by_text('Private Mode:').wait_for(timeout=60000)
    pg.get_by_text('Private Mode:').click()
    answer_and_organize(pg)
    shown = board(pg)
    print('\n[run 5] summary on screen:', pg.locator('h2 ~ p.text-sm.text-slate-600').first.inner_text())
    lo = pg.locator('section:has(> header h3:text-is("Left Out · not saved")) li span.font-mono').all_inner_texts()
    print('[run 5] Left Out box shows:', lo)
    if lo:
        RESULTS['run5-left-out'] = [f'expected empty Left Out (projects stay intact in Projects/), got {lo}']
    # 1) Save Everything -> download
    pg.get_by_role('button', name='More').click()
    with pg.expect_download(timeout=120000) as d:
        pg.get_by_role('button', name='Download as one file (ZIP)').click()
    pg.get_by_text('Where are my files?').wait_for(timeout=120000)
    z = zipfile.ZipFile(io.BytesIO(open(d.value.path(), 'rb').read()))
    outs = [(n, hashlib.sha256(z.read(n)).hexdigest()) for n in z.namelist() if not n.endswith('/')]
    def expect5(rel, out):
        folder, name = out.rsplit('/', 1) if '/' in out else ('', out)
        if screen_says(shown, name, folder) is not None:
            return 'screen showed something else'
        if rel.startswith('my-app/'):
            expected_folder = 'Projects/' + rel.rsplit('/', 1)[0]
            if folder != expected_folder:
                return f'project file should be in "{expected_folder}", got "{folder}"'
        return None
    verify('Run 5a - every kind of file, Other ways > Download as one file (ZIP)', inputs, outs, left_out=(), expect=expect5)
    # 2) The double-click Organize + Undo files, run for real on a copy of the folder
    pg.get_by_role('button', name='Back to File List').click()
    pg.get_by_role('button', name='More').click()
    with pg.expect_download() as d2:
        pg.get_by_role('button', name='Get Organize & Undo Files').click()
    sz = zipfile.ZipFile(io.BytesIO(open(d2.value.path(), 'rb').read()))
    pg.close()
    disk = '/tmp/pt/disk/u5-Project'
    shutil.rmtree('/tmp/pt/disk', ignore_errors=True); shutil.copytree(root, disk)
    for n in ('Organize-My-Files.sh', 'Undo-Organize.sh'):
        open(f'{disk}/{n}', 'wb').write(sz.read(n))
    r1 = subprocess.run(['sh', 'Organize-My-Files.sh'], cwd=disk, capture_output=True, text=True)
    print('\n[run 5] Organize file said:', r1.stdout.strip().splitlines()[-1] if r1.stdout.strip() else r1.stderr[:300])
    tree = [(i['rel'], i['sha']) for i in inventory(disk) if not i['rel'].endswith('.sh')]
    run = [t for t in tree if t[0].startswith(OURS)]
    run_folder = run[0][0].split('/')[0] if run else '?'
    stayed = [t[0] for t in tree if not t[0].startswith(OURS)]
    verify('Run 5b - double-click Organize file, moved for real on disk', inputs, [(p.split('/', 1)[1], h) for p, h in run], left_out=(), expect=expect5)
    print('[run 5] left in old places (should only be system/hidden files):', stayed)
    if [x for x in stayed if not is_junk(x)]: RESULTS['run5-organize-left'] = ['files not moved']
    r2 = subprocess.run(['sh', 'Undo-Organize.sh'], cwd=disk, capture_output=True, text=True)
    print('[run 5] Undo file said:', r2.stdout.strip().splitlines()[-1] if r2.stdout.strip() else r2.stderr[:300])
    back = sorted((i['rel'], i['sha']) for i in inventory(disk) if not i['rel'].endswith('.sh'))
    same = back == sorted((i['rel'], i['sha']) for i in inputs)
    print('[run 5] after Undo file, every file back exactly, byte for byte:', same)
    if not same:
        print('   missing:', sorted(set((i['rel'], i['sha']) for i in inputs) - set(back))[:10])
        print('   extra  :', sorted(set(back) - set((i['rel'], i['sha']) for i in inputs))[:10])
        RESULTS['run5-undo'] = ['undo file did not restore exactly']
    else:
        RESULTS['Run 5c - double-click Undo file restores every file exactly'] = []


if __name__ == '__main__':
    which = sys.argv[1:] or ['1', '2', '3', '4', '5']
    with sync_playwright() as p:
        b = p.chromium.launch(**chrome_kwargs())
        for n in which:
            try:
                {'1': user1, '2': user2, '3': user3, '4': user4, '5': user5}[n](b)
            except Exception as e:
                import traceback; traceback.print_exc(limit=-3); print(f'!!! mock user {n} could not finish')
                RESULTS[f'user{n}'] = ['run crashed']
        b.close()
    print('\nSUMMARY:', {k: ('ok' if not v else f'{len(v)} problems') for k, v in RESULTS.items()})
    if any(RESULTS.values()):
        sys.exit(1)
