#!/usr/bin/env python3
"""
The app screenshots used on the website and in the PDFs, made the same way every time so they sit perfectly in a phone:
the app at iPhone size (390 x 844), with a status bar and the island at the top, nothing peeking out under the tab bar,
and the home indicator at the bottom. Also makes framed phones with their shadow drawn in (PNG, see-through
around them), so PDFs never need a CSS shadow or a coloured panel behind the phones.

    python3 tools/appshots.py                 # everything, from a local app at http://localhost:8799
    python3 tools/appshots.py home book       # just these
    BASE=https://app.taal.solutions python3 tools/appshots.py

Needs playwright and Pillow. KIT_FONTROUTE=/path lets a sandbox with no internet serve fonts from local copies.
"""
import asyncio, base64, os, sys, time
from playwright.async_api import async_playwright
from PIL import Image

BASE = os.environ.get('BASE', 'http://localhost:8799').rstrip('/')
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'public', 'img'))
W, H = 390, 844          # iPhone 14/15/16 in points
TOP, BOTTOM = 47, 21      # status bar, and the strip with the home indicator
PAPER = (242, 243, 238, 255)  # #F2F3EE, the paper colour of the taal PDFs
OUT_SCALE = 2             # 780 x 1688: sharp on the site at any size it's shown

# name: (studio, role, app path and screen)
SHOTS = {
    # yue float, the sample studio: real treatments, prices and photos.
    'home': ('yue-float', 'member', '/#home'),
    'book': ('yue-float', 'member', '/#book'),
    'myappts': ('yue-float', 'therapist', '/admin/#myappts'),
    'revenue': ('yue-float', 'owner', '/admin/#revenue'),
    'solo-home': ('sam-lee-pt-abc6r', 'member', '/#home'),
    'solo-book': ('ana-rose-massage-wauf7', 'member', '/#book/recovery'),
    'solo-office': ('sam-lee-pt-abc6r', 'owner', '/admin/#home'),
}
KINDS = {
    'fitness': ('forge-eb6ge', 'book', 'coach', 'myclasses'),
    'wellness': ('yue-float', 'book/recovery', 'therapist', 'myappts'),
    'yoga': ('still-7vmbd', 'book', 'coach', 'myclasses'),
    'dance': ('pulse-dfvcy', 'book', 'coach', 'myclasses'),
    'martial': ('kaizen-dgkc4', 'book', 'coach', 'myclasses'),
    'climbing': ('crux-9f53n', 'book', 'coach', 'myclasses'),
    'trainer': ('sam-lee-pt-abc6r', 'book', 'owner', 'myappts'),
    'therapist': ('ana-rose-massage-wauf7', 'book/recovery', 'owner', 'myappts'),
}
for k, (slug, book, role, diary) in KINDS.items():
    SHOTS[f'kinds/{k}-book'] = (slug, 'member', f'/#{book}')
    SHOTS[f'kinds/{k}-revenue'] = (slug, 'owner', '/admin/#revenue')
    SHOTS[f'kinds/{k}-diary'] = (slug, role, f'/admin/#{diary}')

# Before the app draws: no demo bar, and whatever scrolls under the floating tab bar fades into the page.
CLEAN = r"""
(() => {
  const tidy = () => {
    document.getElementById('demo-bar')?.remove();
    document.querySelector('.setup')?.remove();
    document.documentElement.style.setProperty('--demo-h', '0px');
    const bar = document.querySelector('#tabbar, #abar');
    if (!bar || !document.body) return;
    let veil = document.getElementById('shot-veil');
    if (!veil) { veil = document.createElement('div'); veil.id = 'shot-veil'; document.body.appendChild(veil); }
    const r = bar.getBoundingClientRect();
    const z = Number(getComputedStyle(bar).zIndex) || 50;
    Object.assign(veil.style, { position: 'fixed', left: 0, right: 0, bottom: 0, height: `${Math.max(0, innerHeight - r.top + 18)}px`, zIndex: z - 1, pointerEvents: 'none',
      background: 'linear-gradient(to bottom, transparent, var(--bg) 22px)' });
  };
  new MutationObserver(() => { clearTimeout(window.__shotT); window.__shotT = setTimeout(tidy, 0); }).observe(document, { childList: true, subtree: true });
  addEventListener('load', tidy);
})();
"""

FRAME = """<!doctype html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; width: {W}px; height: {H}px; overflow: hidden; background: {bg}; }
.status { position: absolute; left: 0; right: 0; top: 0; height: {TOP}px; display: flex; align-items: center; justify-content: space-between; padding: 4px 30px 0 44px; box-sizing: border-box;
  color: {ink}; font: 600 16px/1 -apple-system, 'Helvetica Neue', Arial, sans-serif; letter-spacing: -0.01em; }
.island { position: absolute; left: 50%; top: 11px; width: 122px; height: 35px; margin-left: -61px; border-radius: 20px; background: #000; }
.icons { display: flex; gap: 6px; align-items: center; }
.bars { display: flex; gap: 2px; align-items: flex-end; } .bars i { width: 3px; border-radius: 1px; background: currentColor; display: block; }
.batt { width: 24px; height: 11.5px; border: 1.2px solid currentColor; border-radius: 3.5px; position: relative; opacity: .95; box-sizing: border-box; }
.batt::before { content: ''; position: absolute; inset: 1.5px 4px 1.5px 1.5px; background: currentColor; border-radius: 1.5px; }
.batt::after { content: ''; position: absolute; right: -3.5px; top: 3px; width: 1.6px; height: 4px; background: currentColor; border-radius: 0 1px 1px 0; opacity: .5; }
.wifi { width: 16px; height: 12px; }
.app { position: absolute; left: 0; top: {TOP}px; width: {W}px; display: block; }
.home { position: absolute; left: 50%; bottom: 8px; width: 134px; height: 5px; margin-left: -67px; border-radius: 3px; background: {ink}; }
</style></head><body>
<div class="status"><span>9:41</span><span class="icons"><span class="bars"><i style="height:4px"></i><i style="height:6px"></i><i style="height:8.5px"></i><i style="height:11px"></i></span>
<svg class="wifi" viewBox="0 0 16 12" fill="currentColor"><path d="M8 11.5 5.6 9a3.4 3.4 0 0 1 4.8 0zM3.5 7a6.4 6.4 0 0 1 9 0l-1.4 1.4a4.4 4.4 0 0 0-6.2 0zM1.2 4.7a9.6 9.6 0 0 1 13.6 0l-1.4 1.4a7.6 7.6 0 0 0-10.8 0z"/></svg><span class="batt"></span></span></div>
<div class="island"></div>
<img class="app" src="{img}"><div class="home"></div></body></html>"""

def ink_for(bg):
    h = bg.strip().lstrip('#')
    if len(h) != 6:
        return '#111111'
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    L = 0.2126 * r + 0.7152 * g + 0.0722 * b
    return '#111111' if L > 0.5 else '#ffffff'

async def hook(ctx):
    if os.environ.get('KIT_FONTROUTE'):
        sys.path.insert(0, os.environ['KIT_FONTROUTE'])
        import fontroute
        await fontroute.install(ctx)

async def shoot(browser, name, slug, role, path):
    ctx = await browser.new_context(viewport={'width': W, 'height': H - TOP - BOTTOM}, device_scale_factor=3, is_mobile=True, has_touch=True)
    await hook(ctx)
    await ctx.add_init_script(CLEAN)
    pg = await ctx.new_page()
    # Early in the day, so the day's timetable is full rather than mostly gone.
    when = os.environ.get('SHOT_TIME') or time.strftime('%Y-%m-%dT07:40:00Z', time.gmtime())
    await pg.clock.install(time=when)
    app = '/admin/' if path.startswith('/admin/') else '/'
    await pg.goto(f'{BASE}{app}?s={slug}')
    await pg.wait_for_timeout(900)
    ok = await pg.evaluate("([s, r]) => fetch('/api/s/' + s + '/auth/demo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ as: r }) }).then((x) => x.ok)", [slug, role])
    if not ok:
        print('  could not sign in as', role, 'at', slug)
    hashpart = path.split('#', 1)[1]
    await pg.goto(f'{BASE}{app}?s={slug}#{hashpart}')
    await pg.wait_for_timeout(2600)
    await pg.evaluate('document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0)')
    await pg.wait_for_timeout(300)
    bg = await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || getComputedStyle(document.body).backgroundColor")
    png = await pg.screenshot(type='png')
    await ctx.close()

    comp = await browser.new_context(viewport={'width': W, 'height': H}, device_scale_factor=OUT_SCALE)
    cp = await comp.new_page()
    html = (FRAME.replace('{W}', str(W)).replace('{H}', str(H)).replace('{TOP}', str(TOP)).replace('{bg}', bg if bg.startswith('#') else '#f6f3ee')
            .replace('{ink}', ink_for(bg)).replace('{img}', 'data:image/png;base64,' + base64.b64encode(png).decode()))
    await cp.set_content(html)
    await cp.wait_for_timeout(200)
    out = os.path.join(ROOT, f'{name}.jpg')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    tmp = out + '.png'
    await cp.screenshot(path=tmp)
    Image.open(tmp).convert('RGB').save(out, quality=86, optimize=True, progressive=True)
    os.remove(tmp)
    await comp.close()
    print('  ', name)

PHONE = """<!doctype html><html><head><style>
html, body { margin: 0; background: transparent; }
.stage { position: relative; width: {SW}px; height: {SH}px; }
.ph { position: absolute; width: {PW}px; aspect-ratio: 390 / 844; box-sizing: content-box; border: {B}px solid #111816; border-radius: {R}px; overflow: hidden; background: #111816;
  box-shadow: 0 {S1}px {S2}px -{S3}px rgb(19 32 30 / 40%), 0 2px 6px rgb(19 32 30 / 18%), inset 0 0 0 1px #2a302e; }
.ph img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: {RI}px; }
</style></head><body><div class="stage">{phones}</div></body></html>"""

async def framed(browser, out, shots, layout, size):
    """Phones with their bezel and a soft shadow drawn in, on a see-through background."""
    sw, sh, pw = size
    b, r = round(pw * 0.035), round(pw * 0.17)
    phones = ''.join(f'<div class="ph" style="left:{x}px;top:{y}px;z-index:{z}"><img src="file://{ROOT}/{s}.jpg"></div>' for s, (x, y, z) in zip(shots, layout))
    html = (PHONE.replace('{SW}', str(sw)).replace('{SH}', str(sh)).replace('{PW}', str(pw)).replace('{B}', str(b)).replace('{R}', str(r)).replace('{RI}', str(r - b))
            .replace('{S1}', str(round(pw * .16))).replace('{S2}', str(round(pw * .3))).replace('{S3}', str(round(pw * .12))).replace('{phones}', phones))
    ctx = await browser.new_context(viewport={'width': sw, 'height': sh}, device_scale_factor=3)
    pg = await ctx.new_page()
    path = os.path.join(ROOT, 'tmp-frame.html')
    with open(path, 'w') as f:
        f.write(html)
    await pg.goto(f'file://{path}')
    await pg.wait_for_timeout(400)
    dst = os.path.join(ROOT, f'{out}.png')
    await pg.screenshot(path=dst, omit_background=True)
    os.remove(path)
    # Trimmed to the phones and their shadow, so layouts can place them exactly.
    im = Image.open(dst)
    box = im.getchannel('A').point(lambda a: 255 if a > 6 else 0).getbbox()
    if box:
        m = 6
        im = im.crop((max(0, box[0] - m), max(0, box[1] - m), min(im.width, box[2] + m), min(im.height, box[3] + m)))
        im.save(dst, optimize=True)
    # And flat on the documents' paper colour, for PDFs: no transparency for any PDF viewer to get wrong.
    flat = Image.new('RGBA', im.size, PAPER)
    flat.alpha_composite(im.convert('RGBA'))
    flat.convert('RGB').save(dst.replace('.png', '-paper.jpg'), quality=90, optimize=True)
    await ctx.close()
    print('  ', out + '.png')

async def main():
    only = set(sys.argv[1:])
    async with async_playwright() as p:
        chrome = '/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None
        browser = await p.chromium.launch(**({'executable_path': chrome} if chrome else {}), args=['--no-proxy-server'])
        for name, (slug, role, path) in SHOTS.items():
            if only and name not in only and not any(name.startswith(o) for o in only):
                continue
            await shoot(browser, name, slug, role, path)
        if not only or 'framed' in only:
            # Two phones, the second a little higher, for PDFs (and anywhere else that wants them ready made).
            await framed(browser, 'framed/duo', ['home', 'book'], [(24, 46, 1), (150, 16, 2)], (330, 410, 132))
            await framed(browser, 'framed/duo-solo', ['solo-home', 'solo-book'], [(24, 46, 1), (150, 16, 2)], (330, 410, 132))
            for s in ['home', 'book', 'revenue', 'solo-home', 'solo-book', 'solo-office']:
                await framed(browser, f'framed/{s}', [s], [(36, 18, 1)], (204, 380, 132))
        await browser.close()

if __name__ == '__main__':
    os.makedirs(os.path.join(ROOT, 'framed'), exist_ok=True)
    asyncio.run(main())
