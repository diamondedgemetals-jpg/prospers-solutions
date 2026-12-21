"""(B) photo parts into one chosen folder, (C) folder drops, (D) cancel, (E) undo for a chosen folder,
(G) session persistence across views, (H) photo preview lightbox, (I) inline file rename, (J) 4-language switcher."""
import os, re, json, sys, hashlib, zipfile, io, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mock_users import OURS, opfs_loader, opfs_tree, save_picker_only, inventory, go_organizer, answer_and_organize, chrome_kwargs, DATA, APP
from playwright.sync_api import sync_playwright
ok = {}
with sync_playwright() as p:
    b = p.chromium.launch(**chrome_kwargs())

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
      const zone = [...document.querySelectorAll('section')].find(d => d.className.includes('border-dashed'));
      const ev = new Event('drop', { bubbles: true, cancelable: true }); Object.defineProperty(ev, 'dataTransfer', { value: dt });
      zone.dispatchEvent(ev);
    }""")
    pg.get_by_text('Private Mode:').wait_for(timeout=20000)
    pg.get_by_text('Private Mode:').click()
    answer_and_organize(pg)
    bar = pg.locator('div.fixed.bottom-0').inner_text().replace('\n', ' | ')
    print('(C1) dropped folder, save bar:', bar[:150])
    pg.get_by_role('button', name='Save', exact=True).click(); pg.get_by_text('Where are my files?').wait_for(timeout=30000)
    run = [t for t in opfs_tree(pg, 'Business') if t[0].startswith(OURS)]
    print(f'(C1) saved back into the dropped folder: {len([r for r in run if "/_Undo/" not in r[0]])} files')
    ok['C1 Chrome folder drop'] = 'in "Business"' in bar and len([r for r in run if '/_Undo/' not in r[0]]) == 15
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
      const zone = [...document.querySelectorAll('section')].find(d => d.className.includes('border-dashed'));
      const ev = new Event('drop', { bubbles: true, cancelable: true }); Object.defineProperty(ev, 'dataTransfer', { value: dt });
      zone.dispatchEvent(ev);
    }""", files)
    pg.get_by_text('Private Mode:').wait_for(timeout=20000)
    pg.get_by_text('Private Mode:').click()
    answer_and_organize(pg)
    with pg.expect_download() as d:
        pg.get_by_role('button', name='Save', exact=True).click()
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
    pg.get_by_role('button', name='Save', exact=True).click(); pg.wait_for_timeout(1500)
    still = pg.get_by_role('button', name='Save', exact=True).is_visible() and pg.get_by_text('Where are my files?').count() == 0
    print('(D) closed the "where to save" window: still on the review screen, nothing saved:', still)
    ok['D cancel does nothing'] = still
    pg.get_by_role('button', name='Save', exact=True).click(); pg.get_by_text('Where are my files?').wait_for(timeout=30000)
    first = opfs_tree(pg, 'SaveHere')
    n = len([t for t in first if t[0].startswith(OURS) and '/_Undo/' not in t[0]])
    # (F) save again straight away: must get its own "(2)" folder, never mix into the first
    pg.get_by_role('button', name='Back to File List').click()
    pg.get_by_role('button', name='Save', exact=True).click(); pg.get_by_text('Where are my files?').wait_for(timeout=30000)
    folders = sorted({t[0].split('/')[0] for t in opfs_tree(pg, 'SaveHere') if t[0].startswith(OURS)})
    print('(F) two saves in a row made these folders:', folders)
    ok['F second save gets its own folder'] = len(folders) == 2 and folders[1] == folders[0] + ' (2)'
    pg.get_by_role('button', name='Undo Everything').click(); pg.get_by_text(re.compile('^Undone')).wait_for(timeout=30000)
    after = opfs_tree(pg, 'SaveHere')
    print(f'(E) saved {n} files; after Undo of the 2nd save the folder holds the 1st save + the old note, unchanged: {after == first}')
    ok['E undo removes only the latest save'] = n > 0 and after == first
    pg.close()

    # (G) Session persistence across views: Organizer Step 2 -> Terms -> Organizer keeps state
    pg = b.new_page(viewport={'width': 1300, 'height': 900}); pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    go_organizer(pg)
    sample_files = sorted(f'{DATA}/u1-Downloads/{i["rel"]}' for i in inventory(f'{DATA}/u1-Downloads') if '/' not in i['rel'] and not i['rel'].startswith('.'))[:5]
    pg.locator('input[type=file]').nth(1).set_input_files(sample_files)
    pg.get_by_text('Private Mode:').wait_for(timeout=20000)
    pg.get_by_text('Private Mode:').click()
    pg.get_by_role('button', name=re.compile('Next: 5 Questions')).click()
    pg.get_by_role('button', name='Organize My Files').wait_for(timeout=20000)
    pg.locator('label:has-text("I agree to these 5 answers") button:has-text("Terms")').click()
    pg.get_by_role('heading', name=re.compile('Terms', re.I)).first.wait_for(timeout=10000)
    pg.locator('header nav button:visible').filter(has_text='Organizer').first.click()
    kept_q = pg.get_by_role('button', name='Organize My Files').is_visible()
    kept_count = pg.get_by_text(re.compile(r'\b5\b.*files?', re.I)).count() > 0 or pg.get_by_text('5').count() > 0
    print(f'(G) session persistence via Terms: stayed on Questions={kept_q}, count_visible={kept_count}')
    ok['G session persistence via Terms'] = kept_q and kept_count
    pg.close()

    # (H) Photo preview lightbox + (I) Inline filename edit in Folders view
    pg = b.new_page(viewport={'width': 1300, 'height': 900}, accept_downloads=True); pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    pg.add_init_script('delete window.showDirectoryPicker;')
    go_organizer(pg)
    with pg.expect_file_chooser() as fc:
        pg.get_by_role('button', name='Sort My Photos').click()
    fc.value.set_files(sorted(glob.glob(f'{DATA}/u3-Photos/*')))
    pg.get_by_role('button', name=re.compile(r'Save \d+ Photo')).wait_for(timeout=30000)

    # (H) Lightbox open & close
    thumb = pg.locator('button[aria-label^="Preview photo"]').first
    thumb.wait_for(timeout=10000)
    thumb.click()
    dlg = pg.locator('dialog.photo-preview-dialog[open]')
    dlg.wait_for(timeout=5000)
    dlg_open = dlg.is_visible()
    dlg.get_by_role('button', name='Close').click()
    pg.wait_for_timeout(200)
    dlg_closed = pg.locator('dialog.photo-preview-dialog[open]').count() == 0
    print(f'(H) photo preview lightbox: opened={dlg_open}, closed={dlg_closed}')
    ok['H photo preview lightbox'] = dlg_open and dlg_closed

    # (I) Inline filename edit in Folders view -> saved ZIP contains renamed file with extension preserved
    rename_btn = pg.locator('button[aria-label^="Rename file"]').first
    old_label = rename_btn.get_attribute('aria-label') or ''
    old_name = old_label.replace('Rename file ', '', 1)
    old_ext = '.' + old_name.rsplit('.', 1)[1] if '.' in old_name else ''
    rename_btn.click()
    edit_inp = pg.locator('li input[type="text"]').first
    edit_inp.wait_for(timeout=5000)
    edit_inp.fill('My Custom Vacation Shot')
    edit_inp.press('Enter')
    pg.wait_for_timeout(300)
    expected_name = f'My Custom Vacation Shot{old_ext}'
    chip_updated = pg.locator('li span.font-mono', has_text=expected_name).count() > 0
    with pg.expect_download() as d:
        pg.get_by_role('button', name=re.compile(r'Save \d+ Photo')).click()
    z = zipfile.ZipFile(io.BytesIO(open(d.value.path(), 'rb').read()))
    zip_has_renamed = any(n.endswith('/' + expected_name) or n == expected_name for n in z.namelist())
    print(f'(I) inline rename "{old_name}" -> "{expected_name}": chip={chip_updated}, zip={zip_has_renamed}')
    ok['I inline rename in Folders view'] = chip_updated and zip_has_renamed
    pg.close()

    # (J) 4-language switcher EN -> FR -> ES -> HI -> EN
    pg = b.new_page(viewport={'width': 1300, 'height': 900}); pg.on('pageerror', lambda e: print('PAGE ERROR', e))
    go_organizer(pg)
    lang_results = {}
    for label, heading in [
        ('Français', 'Organisez vos fichiers'),
        ('Español', 'Organiza tus archivos'),
        ('हिन्दी', 'अपनी फ़ाइलें व्यवस्थित करें'),
        ('English', 'Organize your files'),
    ]:
        pg.locator('header button[aria-haspopup="menu"]').click()
        pg.get_by_role('menuitemradio', name=re.compile(label)).click()
        pg.wait_for_timeout(200)
        lang_results[label] = pg.get_by_role('heading', name=heading).is_visible()
    print(f'(J) language switcher results: {lang_results}')
    ok['J 4-language switcher'] = all(lang_results.values())
    pg.close()

    b.close()
print('\nRESULTS:', ok)
if not all(ok.values()):
    sys.exit(1)

