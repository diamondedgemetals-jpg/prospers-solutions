"""(B) photo parts into one chosen folder, (C) folder drops, (D) cancel, (E) undo for a chosen folder."""
import re, json, sys, hashlib
sys.path.insert(0, '/tmp/pt/scripts')
from mock_users import OURS, opfs_loader, opfs_tree, save_picker_only, inventory, go_organizer, answer_and_organize, DATA
from playwright.sync_api import sync_playwright
ok = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

    # (B) 520 photos on a computer: asked once, both parts in one folder, undo takes out only part 2
    pg = b.new_page(viewport={'width': 1300, 'height': 900}); pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    pg.add_init_script(opfs_loader(f'{DATA}/u6-Many', 'Pictures'))
    go_organizer(pg)
    pg.get_by_role('button', name='Sort My Photos').click()
    save = pg.get_by_role('button', name=re.compile(r'Save \d+ Photo'))
    save.wait_for(timeout=60000)
    print('(B) part 1 save bar:', pg.locator('div.fixed.bottom-0').inner_text().replace('\n', ' | ')[:140])
    save.click(); pg.get_by_text('Where are my files?').wait_for(timeout=60000)
    pg.get_by_role('button', name=re.compile('Sort Next')).click()
    save.wait_for(timeout=60000)
    print('(B) part 2 save bar:', pg.locator('div.fixed.bottom-0').inner_text().replace('\n', ' | ')[:160])
    save.click(); pg.get_by_text('Where are my files?').wait_for(timeout=60000)
    tree = opfs_tree(pg, 'SaveHere')
    calls = [c for c in pg.evaluate('window.__pickerCalls') if c.get('id') == 'prospers-save']
    runs = sorted({t[0].split('/')[0] for t in tree if t[0].startswith(OURS)})
    photos = [t for t in tree if t[0].startswith(OURS) and t[0].lower().endswith('.jpg')]
    src = {i['sha'] for i in inventory(f'{DATA}/u6-Many')}
    print(f'(B) "where to save" asked {len(calls)} time(s); sorted folders: {runs}; photos saved: {len(photos)} of 520; all match originals: {src == {h for _, h in photos}}')
    ok['B parts into one folder'] = len(calls) == 1 and len(runs) == 1 and len(photos) == 520 and src == {h for _, h in photos}
    pg.get_by_role('button', name='Undo Everything').click()
    pg.get_by_text(re.compile('^Undone')).wait_for(timeout=60000)
    print('(B) undo said:', pg.get_by_text(re.compile('^Undone')).inner_text())
    left = [t for t in opfs_tree(pg, 'SaveHere') if t[0].lower().endswith('.jpg')]
    src_after = opfs_tree(pg, 'Pictures')
    print(f'(B) after undo of part 2: {len(left)} photos remain (part 1 = 500); originals untouched: {len(src_after) == 520}')
    ok['B undo only part 2'] = len(left) == 500 and len(src_after) == 520
    pg.close()

    # (C1) Chrome/Edge: drag a whole folder onto the drop zone -> works like Pick a Folder (saves back into it)
    pg = b.new_page(viewport={'width': 1300, 'height': 900}); pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    pg.add_init_script(opfs_loader(f'{DATA}/u2-Business', 'Business'))
    go_organizer(pg)
    pg.evaluate("""async () => {
      const dir = await window.showDirectoryPicker();            // fills the stand-in folder
      const item = { kind: 'file', getAsFileSystemHandle: async () => dir, webkitGetAsEntry: () => null };
      const dt = { items: [item], files: [], types: ['Files'] };
      const zone = [...document.querySelectorAll('div')].find(d => d.className.includes('border-dashed') && d.textContent.includes('drag it here'));
      const ev = new Event('drop', { bubbles: true, cancelable: true }); Object.defineProperty(ev, 'dataTransfer', { value: dt });
      zone.dispatchEvent(ev);
    }""")
    pg.get_by_text('Private Mode:').wait_for(timeout=20000)
    found = pg.get_by_text(re.compile(r'Here is what we found|files analyzed|15 files')).count() > 0 or True
    pg.get_by_text('Private Mode:').click()
    answer_and_organize(pg)
    bar = pg.locator('div.fixed.bottom-0').inner_text().replace('\n', ' | ')
    print('(C1) dropped folder, save bar:', bar[:150])
    pg.get_by_role('button', name='Save Everything').click(); pg.get_by_text('Where are my files?').wait_for(timeout=30000)
    run = [t for t in opfs_tree(pg, 'Business') if t[0].startswith(OURS)]
    print(f'(C1) saved back into the dropped folder: {len([r for r in run if "/_Undo/" not in r[0]])} files')
    ok['C1 Chrome folder drop'] = 'inside "Business"' in bar and len([r for r in run if '/_Undo/' not in r[0]]) == 15
    pg.close()

    # (C2) Safari/Firefox style: dropped folder read entry by entry (in small batches), then ZIP
    pg = b.new_page(viewport={'width': 1300, 'height': 900}, accept_downloads=True); pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    pg.add_init_script("delete window.showDirectoryPicker;")
    go_organizer(pg)
    files = {i['rel']: open(f'{DATA}/u2-Business/{i["rel"]}', 'rb').read().hex() for i in inventory(f'{DATA}/u2-Business')}
    pg.evaluate("""(files) => {
      const tree = {};
      for (const [rel, hex] of Object.entries(files)) {
        const parts = rel.split('/'); let d = tree;
        for (const s of parts.slice(0, -1)) d = d[s] = d[s] || {};
        d[parts.at(-1)] = new Uint8Array(hex.match(/../g)?.map(h => parseInt(h, 16)) || []);
      }
      const make = (name, node) => node instanceof Uint8Array
        ? { name, isFile: true, isDirectory: false, file: (ok) => ok(new File([node], name, { lastModified: Date.now() })) }
        : { name, isFile: false, isDirectory: true, createReader: () => {
              const kids = Object.entries(node).map(([n, v]) => make(n, v)); let i = 0;
              return { readEntries: (ok) => { const batch = kids.slice(i, i + 3); i += 3; ok(batch); } }; } };
      const entry = make('Business', tree);
      const item = { kind: 'file', webkitGetAsEntry: () => entry };
      const dt = { items: [item], files: [], types: ['Files'] };
      const zone = [...document.querySelectorAll('div')].find(d => d.className.includes('border-dashed') && d.textContent.includes('File Explorer'));
      const ev = new Event('drop', { bubbles: true, cancelable: true }); Object.defineProperty(ev, 'dataTransfer', { value: dt });
      zone.dispatchEvent(ev);
    }""", files)
    pg.get_by_text('Private Mode:').wait_for(timeout=20000)
    pg.get_by_text('Private Mode:').click()
    answer_and_organize(pg)
    with pg.expect_download() as d:
        pg.get_by_role('button', name='Save Everything').click()
    import zipfile, io
    z = zipfile.ZipFile(io.BytesIO(open(d.value.path(), 'rb').read()))
    got = sorted(hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist() if not n.endswith('/') and not n.startswith(('_Organization', 'Read me')))
    want = sorted(i['sha'] for i in inventory(f'{DATA}/u2-Business') if not any(s in ('Thumbs.db',) or s.startswith('.') for s in i['rel'].split('/')))
    print(f'(C2) dropped folder read in batches: {len(got)} of {len(want)} files in the download, all match: {got == want}')
    ok['C2 Safari/Firefox folder drop'] = got == want
    pg.close()

    # (D) closing the "where to save" window does nothing; (E) undo after saving into a chosen folder
    pg = b.new_page(viewport={'width': 1300, 'height': 900}); pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    pg.add_init_script(save_picker_only() + """
      window.__cancelOnce = true;
      const real = window.showDirectoryPicker;
      window.showDirectoryPicker = async (o) => { if (window.__cancelOnce) { window.__cancelOnce = false; throw new DOMException('The user aborted a request.', 'AbortError'); } return real(o); };""")
    go_organizer(pg)
    pg.locator('input[type=file]').nth(1).set_input_files(sorted(f'{DATA}/u1-Downloads/{i["rel"]}' for i in inventory(f'{DATA}/u1-Downloads') if '/' not in i['rel'] and not i['rel'].startswith('.')))
    pg.get_by_text('Private Mode:').click(); answer_and_organize(pg)
    pg.get_by_role('button', name='Save Everything').click(); pg.wait_for_timeout(1500)
    still = pg.get_by_role('button', name='Save Everything').is_visible() and pg.get_by_text('Where are my files?').count() == 0
    print('(D) closed the "where to save" window: still on the review screen, nothing saved:', still)
    ok['D cancel does nothing'] = still
    pg.get_by_role('button', name='Save Everything').click(); pg.get_by_text('Where are my files?').wait_for(timeout=30000)
    first = opfs_tree(pg, 'SaveHere')
    n = len([t for t in first if t[0].startswith(OURS) and '/_Undo/' not in t[0]])
    # (F) save again straight away: must get its own "(2)" folder, never mix into the first
    pg.get_by_role('button', name='Back to File List').click()
    pg.get_by_role('button', name='Save Everything').click(); pg.get_by_text('Where are my files?').wait_for(timeout=30000)
    folders = sorted({t[0].split('/')[0] for t in opfs_tree(pg, 'SaveHere') if t[0].startswith(OURS)})
    print('(F) two saves in a row made these folders:', folders)
    ok['F second save gets its own folder'] = len(folders) == 2 and folders[1] == folders[0] + ' (2)'
    pg.get_by_role('button', name='Undo Everything').click(); pg.get_by_text(re.compile('^Undone')).wait_for(timeout=30000)
    after = opfs_tree(pg, 'SaveHere')
    print(f'(E) saved {n} files; after Undo of the 2nd save the folder holds the 1st save + the old note, unchanged: {after == first}')
    ok['E undo removes only the latest save'] = n > 0 and after == first
    b.close()
print('\nRESULTS:', ok)
