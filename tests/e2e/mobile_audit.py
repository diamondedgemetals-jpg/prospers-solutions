import os
"""Walk every screen on phone sizes (Android Chrome + iPhone Safari engine) and report layout problems."""
import glob, json, re, sys
from playwright.sync_api import sync_playwright

APP = 'http://localhost:4173'
DATA = '/tmp/pt/data'
DEVICES = [
    ('android-small', 'chromium', 360, 740, 'Mozilla/5.0 (Linux; Android 13; SM-A136U) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36'),
    ('iphone', 'webkit', 390, 844, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'),
    ('android-large', 'chromium', 412, 915, 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36'),
]
CHECK = r"""() => {
  const vw = window.innerWidth, out = { docWidth: document.documentElement.scrollWidth, vw, wide: [], small: [], zoomy: [] };
  const visible = (el) => { if (el.closest('[inert], .spa-view-inactive')) return false;
    const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const inScroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) {
    const ox = getComputedStyle(p).overflowX; if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') return true; } return false; };
  const label = (el) => (el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if ((r.right > vw + 1 || r.left < -1) && !inScroller(el) && el.children.length === 0) out.wide.push(`${el.tagName} "${label(el)}" ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  for (const el of document.querySelectorAll('button, a[href], [role=tab], input[type=checkbox], input[type=radio], summary')) {
    if (!visible(el) || el.closest('.sr-only')) continue;
    const r = el.getBoundingClientRect();
    // a checkbox inside a label counts the whole label as the target
    const t = el.tagName === 'INPUT' && el.closest('label') ? el.closest('label').getBoundingClientRect() : r;
    if (t.height < 32 || t.width < 32) out.small.push(`${el.tagName} "${label(el)}" ${Math.round(t.width)}x${Math.round(t.height)}`);
  }
  for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select')) {
    if (!visible(el)) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 16) out.zoomy.push(`${el.tagName} "${label(el)}" ${fs}px`);
  }
  const hdr = document.querySelector('header'); out.headerBottom = hdr ? Math.round(hdr.getBoundingClientRect().bottom) : 0;
  return out;
}"""
REPORT = {}


def chrome_kwargs():
    return {'executable_path': '/usr/bin/google-chrome', 'args': ['--no-sandbox']} if os.path.exists('/usr/bin/google-chrome') else {'args': ['--no-sandbox']}


def check(pg, dev, screen):
    r = pg.evaluate(CHECK)
    pg.screenshot(path=f'/tmp/pt/m-{dev}-{screen}.png', full_page=False)
    issues = []
    if r['docWidth'] > r['vw']: issues.append(f"page is {r['docWidth']}px wide on a {r['vw']}px screen")
    issues += [f'off-screen: {x}' for x in r['wide'][:6]]
    issues += [f'small to tap: {x}' for x in sorted(set(r['small']))[:12]]
    issues += [f'iPhone zooms in on: {x}' for x in sorted(set(r['zoomy']))]
    REPORT.setdefault(dev, {})[screen] = issues
    return r


def run(p, dev, engine, w, h, ua):
    br = getattr(p, engine).launch(**(chrome_kwargs() if engine == 'chromium' else {}))
    kw = dict(viewport={'width': w, 'height': h}, user_agent=ua, has_touch=True, accept_downloads=True)
    if engine == 'chromium': kw['is_mobile'] = True
    ctx = br.new_context(**kw)
    ctx.add_init_script('delete window.showDirectoryPicker;')
    pg = ctx.new_page(); pg.on('pageerror', lambda e: print(dev, 'PAGE ERROR', e))
    pg.goto(APP); pg.wait_for_timeout(800)
    # App now opens on Organizer by default
    check(pg, dev, '1-organizer-start')
    if dev == 'android-small':
        for code, label in [('fr', 'Français'), ('es', 'Español'), ('hi', 'हिन्दी'), ('en', 'English')]:
            pg.locator('header button[aria-haspopup="menu"]').tap()
            pg.get_by_role('menuitemradio', name=re.compile(label)).tap()
            pg.wait_for_timeout(200)
            check(pg, dev, f'1b-lang-{code}')
    pg.locator('header nav button:visible').filter(has_text=re.compile(r'^(Web Research|Research)$')).first.tap(); pg.wait_for_timeout(500)
    check(pg, dev, '2-research')
    pg.locator('header nav button:visible').filter(has_text=re.compile(r'^(Device File Organizer|Organizer)$')).first.tap(); pg.wait_for_timeout(500)
    files = sorted(glob.glob(f'{DATA}/u1-Downloads/*.*')) + sorted(glob.glob(f'{DATA}/u3-Photos/*'))[:4]
    pg.locator('input[type=file]').nth(1).set_input_files(files)
    pg.get_by_text('Private Mode:').wait_for(timeout=20000); pg.get_by_text('Private Mode:').click()
    check(pg, dev, '3-scanned')
    pg.get_by_role('button', name=re.compile('Next: 5 Questions')).click()
    cb = pg.locator('label:has-text("I agree to these 5 answers") input[type=checkbox]')
    cb.wait_for(timeout=20000)
    check(pg, dev, '4-questions')
    if not cb.is_checked(): cb.tap()
    pg.get_by_role('button', name='Organize My Files').click()
    pg.get_by_role('button', name='Save', exact=True).wait_for(timeout=20000)
    check(pg, dev, '5-review-folders')
    # pick a file: the "now tap a folder" bar must be visible, not under the top bar
    pg.locator('li span.font-mono').first.tap(); pg.wait_for_timeout(300)
    bar = pg.get_by_text(re.compile(r'picked · Now tap a folder'))
    r = check(pg, dev, '6-file-picked')
    if bar.count():
        bb = bar.bounding_box()
        if bb is None or bb['y'] < r['headerBottom'] - 2:
            REPORT[dev]['6-file-picked'].append(f"'files picked' bar is hidden under the top bar (bar y={bb and round(bb['y'])}, top bar ends {r['headerBottom']})")
    else:
        REPORT[dev]['6-file-picked'].append("tapping a file didn't pick it")
    pg.get_by_role('button', name='Cancel').tap()
    pg.get_by_role('button', name='More').tap(); pg.wait_for_timeout(300)
    check(pg, dev, '7-other-ways'); pg.get_by_role('button', name='Close').tap()
    pg.get_by_role('tab', name='List').tap(); pg.wait_for_timeout(300)
    check(pg, dev, '8-review-list')
    pg.get_by_role('tab', name='Folders').tap()
    with pg.expect_download():
        pg.get_by_role('button', name='Save', exact=True).tap()
    pg.get_by_text('Where are my files?').wait_for(timeout=20000)
    check(pg, dev, '9-done')
    pg.goto(APP)
    if pg.get_by_role('heading', name='Organize your files').count() == 0:
        pg.locator('header nav button:visible').filter(has_text=re.compile(r'^(Device File Organizer|Organizer)$')).first.tap()
    pg.wait_for_timeout(500)
    with pg.expect_file_chooser() as fc: pg.get_by_role('button', name='Sort My Photos').tap()
    fc.value.set_files(sorted(glob.glob(f'{DATA}/u3-Photos/*')))
    pg.get_by_role('button', name=re.compile(r'Save \d+ Photo')).wait_for(timeout=30000)
    check(pg, dev, '10-photos-review')
    br.close()


if __name__ == '__main__':
    only = sys.argv[1:]
    with sync_playwright() as p:
        for d in DEVICES:
            if only and d[0] not in only: continue
            try:
                run(p, *d)
            except Exception as e:
                REPORT.setdefault(d[0], {})['CRASH'] = [str(e).splitlines()[0][:300]]
    problems = 0
    for dev, screens in REPORT.items():
        print(f'\n##### {dev}')
        for s, issues in screens.items():
            problems += len(issues)
            print(f'  {s}: ' + ('OK' if not issues else ''))
            for i in issues: print('     -', i)
    if problems:
        sys.exit(1)

