import re
"""Builds the studio pages (gyms, wellness, yoga, Pilates) from the copy the
studio-type toggle uses in index.html, and keeps the nav and footer of every
inner page the same.

Run from the repo root:  python3 tools/studio_pages.py
"""
import html, json, re, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUB = ROOT / 'public'
T = json.loads(subprocess.check_output(['node', str(ROOT / 'tools/extract_t.js'), str(PUB / 'index.html')]))

MARK = ('<svg{cls} width="{s}" height="{s}" viewBox="0 0 24 24" aria-hidden="true">'
        '<rect class="ts" x="2.5" y="4" width="3" height="16" rx="1.5" fill="#A8382B"/>'
        '<rect class="t2" x="8.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/>'
        '<circle class="tk" cx="15.5" cy="12" r="2.1" fill="none" stroke="#13201E" stroke-width="1.6"/>'
        '<rect class="t3" x="19.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/></svg>')

# The large looping mark used as the art on the compare and leaving pages.
ART = ('<div class="art" aria-hidden="true"><svg class="tala-loop" viewBox="0 0 24 24">'
       '<rect class="ts" x="2.5" y="4" width="3" height="16" rx="1.5" fill="#A8382B"/>'
       '<rect class="t2" x="8.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/>'
       '<circle class="tk" cx="15.5" cy="12" r="2.1" fill="none" stroke="#13201E" stroke-width="1.4"/>'
       '<rect class="t3" x="19.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/></svg></div>')

FAVICON = ("data:image/svg+xml,%3Csvg width='64' height='64' viewBox='0 0 24 24' xmlns='http://www.w3.org/2000/svg'%3E"
           "%3Crect width='24' height='24' rx='5.76' fill='%230F5C57'/%3E%3Cg transform='translate(3.5 3.5) scale(0.7083)'%3E"
           "%3Crect x='2.5' y='4' width='3' height='16' rx='1.5' fill='%23E59A8C'/%3E%3Crect x='8.5' y='7' width='3' height='10' rx='1.5' fill='%23F2F3EE'/%3E"
           "%3Ccircle cx='15.5' cy='12' r='2.1' fill='none' stroke='%23F2F3EE' stroke-width='1.8'/%3E"
           "%3Crect x='19.5' y='7' width='3' height='10' rx='1.5' fill='%23F2F3EE'/%3E%3C/g%3E%3C/svg%3E")

# file, key in T, menu label, how the page names the studio, the team, the sample brand
KINDS = [
    ('gyms.html', 'fitness', 'Gyms', 'your gym', 'coaches', ('Forge', '#24365C')),
    ('wellness.html', 'wellness', 'Wellness', 'your wellness studio', 'therapists', ('Haven', '#155E5A')),
    ('yoga-pilates.html', 'yoga', 'Yoga and Pilates', 'your yoga or Pilates studio', 'teachers', ('Still', '#5E2C4E'), 'yoga and Pilates studios'),
    ('dance.html', 'dance', 'Dance', 'your dance studio', 'teachers', ('Pulse', '#8A3324')),
    ('martial-arts.html', 'martial', 'Martial arts', 'your martial arts club', 'coaches', ('Kaizen', '#3B2F2F')),
    ('climbing.html', 'climbing', 'Climbing', 'your climbing wall', 'staff', ('Crux', '#4D5A2C')),
]

# Page titles: the words studios search for first, then taal.
TITLES = {
    'gyms.html': 'Gym booking software, with your own app: taal',
    'wellness.html': 'Booking software for wellness studios, with your own app: taal',
    'yoga-pilates.html': 'Yoga and Pilates studio booking software, with your own app: taal',
    'dance.html': 'Dance studio booking software, with your own app: taal',
    'martial-arts.html': 'Martial arts club booking software, with your own app: taal',
    'climbing.html': 'Climbing wall booking software, with your own app: taal',
}

# Old addresses that now live on a combined page.
REDIRECTS = {'yoga.html': 'yoga-pilates.html', 'pilates.html': 'yoga-pilates.html', 'personal-trainers.html': 'solo.html', 'therapists.html': 'solo.html'}

e = html.escape


def nav(current=''):
    items = [('compare.html', 'Compare costs'), ('index.html#pricing', 'Pricing'), ('leaving.html', 'Leaving taal')]
    lis = ''.join(f'<li><a href="{h}"{" aria-current=\"page\"" if h == current else ""}>{t}</a></li>' for h, t in items)
    return (f'<nav><div class="wrap">\n  <a class="logo" href="index.html" aria-label="taal home">{MARK.format(s=24, cls=' class="beat"')}taal</a>\n'
            f'  <ul>{lis}</ul>\n  <a class="btn btn-seal" href="demo.html">Build your demo</a>\n</div></nav>')


PILL = ('<a class="float-go" href="{href}"><span class="fg-t"><b>Your own app</b><small>Free demo, ready in a minute</small></span>'
        '<span class="fg-b">Build your demo<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span></a>\n')


def footer(current='', demo='demo.html', pill=True):
    def a(h, t, extra=''):
        return f'<a href="{h}"{extra}{" aria-current=\"page\"" if h == current else ""}>{t}</a>'
    studios = ''.join(a(f, label) for f, _, label, *_ in KINDS) + a('solo.html', 'Trainers and therapists')
    before = a('compare.html', 'Compare costs') + a('/guides/', 'Guides') + a('leaving.html', 'Leaving taal') + a('privacy.html', 'Privacy') + a('terms.html', 'Terms') + '<a class="mail" href="mailto:hello@taal.solutions">Contact</a>'
    return ((PILL.format(href=demo) if pill else '') + f'<footer><div class="wrap foot">\n'
            f'  <div class="foot-brand"><a class="logo" href="index.html" aria-label="taal home">{MARK.format(s=20, cls='')}taal</a><p>Tailored studio software made in London for independent gyms, studios and clubs.</p></div>\n'
            f'  <div class="foot-col foot-two"><span class="foot-h">For your studio</span>{studios}</div>\n'
            f'  <div class="foot-col"><span class="foot-h">Before you sign</span>{before}</div>\n'
            '</div></footer>\n'
            "<script>(function () { const EMAIL = 'hello@taal.solutions'; if (EMAIL.includes('@')) document.querySelectorAll('a.mail').forEach(a => { a.href = 'mailto:' + EMAIL; if (a.textContent === 'EMAIL') a.textContent = EMAIL; });\n"
            "  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('seen'); io.unobserve(e.target); } }), { threshold: .35 });\n"
            "  document.querySelectorAll('.coda, .line-in').forEach(el => io.observe(el));\n"
            "  if (location.hash) { const d = document.querySelector(location.hash); if (d && d.tagName === 'DETAILS') d.open = true; }\n"
            "})();</script>\n<script src='/js/rhythm.js' defer></script>")


def head(title, desc):
    return f'''<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:image" content="https://taal.solutions/img/share.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="taal: your own booking app, in your brand, that you own">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#F2F3EE">
<link rel="icon" href="{FAVICON}">
<link rel="preload" href="fonts/funnel-display.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="page.css">
<link rel="stylesheet" href="/app-mock.css">
<link rel="stylesheet" href="/app-styles.css">
<link rel="stylesheet" href="/rhythm.css">
</head>
<body>
'''


def cols(pairs, cls=''):
    return f'<div class="cols{cls}">' + ''.join(f'<div><h3>{e(h)}</h3><p>{e(p)}</p></div>' for h, p in pairs) + '</div>'


def fold(id_, title, small, body, open_=False):
    return (f'<details class="fold" id="{id_}"{" open" if open_ else ""}><summary><h2>{title}</h2><small>{small}</small></summary>\n'
            f'  <div class="in">{body}</div>\n</details>')


def coda(title, text, href, extra=''):
    return f'''<section class="coda">
  <div class="giant" aria-hidden="true"><span class="g-sam"></span><span>taal</span></div>
  <div class="wrap">
    <h2>{title}</h2>
    <div class="cta"><p>{text}</p><a class="btn btn-seal" href="{href}">Try your free demo</a>{extra}</div>
  </div>
</section>'''


def leaving_page():
    keep = [
        ('The system', "Your licence is permanent once setup is paid. It keeps working after we've gone."),
        ('Hosting and email', "Accounts in your studio's name, on your own billing. Nothing to move."),
        ('Payments', "Your Stripe account is yours. Cards and Direct Debits stay set up."),
        ('Your apps', "Published under your own Apple and Google accounts, so they stay in the stores."),
        ('Your web address', 'Registered to you.'),
        ('Your data', 'In a database in your own account, not one shared with other studios.'),
        ('The code', "If we stop trading or can't support you for 90 days, you get the full source code, and any developer can look after it for you."),
    ]
    rows = ''.join(f'<li><b>{e(a)}</b><span>{e(b)}</span></li>' for a, b in keep)
    folds = '\n'.join([
        fold('export', 'How to export', "You don't need us for this", '<div class="prose"><p>In the back office, open <b>Import &amp; export</b> and download your clients, memberships, bookings, payments for any dates, and a sales journal for Xero, QuickBooks or Sage with VAT split out.</p>\n    <p>They\'re CSV files: they open in Excel, Numbers and Google Sheets, and other booking systems can import them. For the whole database as one file, ask us, or download it from your Cloudflare account.</p></div>'),
        fold('going', 'When you go', 'What we do', '<div class="prose"><ul><li>Remove our access to your accounts, and confirm it in writing.</li><li>Hand over what we hold for you: logins we set up, your brand files, a copy of your data and an up-to-date handover document, so another developer can take over in a day.</li><li>Delete our own copies once you have everything.</li></ul></div>'),
        fold('care', 'The care plan', 'Stopping it', '<div class="prose"><p>It\'s paid monthly and runs a year at a time. Tell us 30 days before it renews and it stops; there\'s nothing else to cancel. Your system keeps running without it, but without updates or support. If you have your own apps, Apple and Google ask for regular updates, so you\'d need someone to do those.</p></div>'),
    ])
    out = head('Leaving taal: what you keep and how to take it with you',
               "If you stop working with taal, your system, your apps and your data stay yours. Here's what you keep and how to export it.") + nav('leaving.html') + f'''

<header class="head"><div class="wrap">
  <div>
    <h1><span>Leaving taal.</span><span class="tone">It stays yours.</span></h1>
    <p class="lede">Stop working with us whenever you like. Your system keeps running, because it was never ours.</p>
  </div>
  {ART}
</div></header>

<section class="band"><div class="wrap">
  <h2 class="h2">What you keep</h2>
  <ul class="plain" style="margin-top:32px">{rows}</ul>
</div></section>

<div class="folds"><div class="wrap">
{folds}
</div></div>

''' + coda('See your studio in it first.', "We'd rather you knew all this before you start. Ask us anything on the call.", 'demo.html', '<a href="compare.html">Compare three years of costs</a>') + '\n\n' + footer('leaving.html') + '\n</body>\n</html>\n'
    (PUB / 'leaving.html').write_text(out)



# ─────────────── Pages for each kind of studio, and for trainers and therapists ───────────────
# Each one is the homepage with its own words, its own phone and its own screenshots. The homepage's
# scripts read <html data-kind> (and data-tier="solo") to start on the right kind and the right prices.

# The words that change on each studio page. h: the end of the headline; lede; sync: the rhythm line;
# ping: a sample alert from a studio of that kind.
CAT = {
    'fitness': dict(h='For your gym.', lede='Classes, the gym floor, PT, memberships and payments, under your own name. We build it, move your members across and train your team, ready to try in four&nbsp;weeks.',
                    sync='Keep your gym in sync.', ping=('Forge', 'A space opened in Strength at 18:30. Tap to book.'), noun='gym'),
    'wellness': dict(h='For your wellness studio.', lede='Treatments, sauna, classes, packages and payments, under your own name. We build it, move your clients across and train your team, ready to try in four&nbsp;weeks.',
                     sync='Keep your studio in sync.', ping=('Haven', 'A sauna slot opened at 18:30. Tap to book.'), noun='studio'),
    'yoga': dict(h='For your yoga or Pilates studio.', lede='Classes, reformer, privates, memberships and payments, under your own name. We build it, move your clients across and train your teachers, ready to try in four&nbsp;weeks.',
                 sync='Keep your studio in sync.', ping=('Still', 'A space opened in Reformer at 18:30. Tap to book.'), noun='studio'),
    'dance': dict(h='For your dance studio.', lede='Drop-ins, courses, privates, passes and payments, under your own name. We build it, move your dancers across and train your teachers, ready to try in four&nbsp;weeks.',
                  sync='Keep your studio in sync.', ping=('Pulse', 'A space opened in Salsa improvers at 19:00. Tap to book.'), noun='studio'),
    'martial': dict(h='For your martial arts club.', lede='Classes, open mat, privates, memberships and payments, under your own name. We build it, move your members across and train your coaches, ready to try in four&nbsp;weeks.',
                    sync='Keep your club in sync.', ping=('Kaizen', 'A space opened in Muay Thai at 18:00. Tap to book.'), noun='club'),
    'climbing': dict(h='For your climbing wall.', lede='Timed entry, classes, inductions, memberships and payments, under your own name. We build it, move your climbers across and train your team, ready to try in four&nbsp;weeks.',
                     sync='Keep your wall in sync.', ping=('Crux', 'Two places opened in the evening session. Tap to book.'), noun='wall'),
}

# One person's prices: about half of a studio's, paid the same ways. Kept in step with src/prices.js (SOLO_ITEMS)
# and the pricing builder in index.html.
SOLO_PRICE = dict(base=950, apps=500, s12=(200, 75), s24=(150, 45), a12=(100, 40), a24=(50, 25), care=(15, 20))
BRAND_PACK = [('Brand identity', 'Your logo, colours, lettering and a short guide, so everything you put out looks like you.', 'From £450'),
              ('Website', 'A site in your brand, written with you, with booking built in and your prices kept up to date from the app.', 'From £600'),
              ('Photography', 'A shoot in the space you work in, with a London photographer we work with, for your site, app and social.', 'Priced on the call')]

SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{}</svg>'
ICON = {
    'cal': '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    'layers': '<path d="M12 2 2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5"/>',
    'card': '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
    'up': '<path d="M22 7 13.5 15.5 8.5 10.5 2 17M16 7h6v6"/>',
    'bell': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    'chat': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    'sync': '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18m-12 6 2 2 4-4"/>',
    'gift': '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
    'clock': '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    'list': '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    'pulse': '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    'rule': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    'pie': '<path d="M21.2 15.9A10 10 0 1 1 8 2.8M22 12A10 10 0 0 0 12 2v10z"/>',
    'till': '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    'tag': '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    'move': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
}
# Features for one person: what their clients get, and what they get. A key is copy that changes between
# trainer and therapist (T.trainer.copy and T.therapist.copy in index.html).
SOLO_FEATS = {
    'clients': [('cal', 'Book your free times', 'c1h'), ('layers', 'Session packs', 'c2h'), ('card', 'Pay by card when they book', None),
                ('up', 'Workouts and personal bests', 'c4h'), ('bell', 'Reminders before they come', None), ('chat', 'Message you in the app', None),
                ('sync', 'Calendar sync', None), ('gift', 'Gift cards', None)],
    'you': [('clock', 'Your hours and breaks', None), ('list', 'Your diary, by day or week', None), ('pulse', 'Client notes', 'y3h'),
            ('rule', 'Your cancellation rules', None), ('pie', 'Takings and reports', None), ('till', 'Take payment in person', None),
            ('tag', 'Offers and referrals', None), ('move', 'We move your clients across', None)],
}


def _grid(items):
    def one(ic, text, key):
        span = f'<span data-t="{key}">{e(text)}</span>' if key else f'<span>{e(text)}</span>'
        return f'<div><h3>{SVG.format(ICON[ic])}{span}</h3></div>'
    return '<div class="grid6">\n      ' + '\n      '.join(one(*x) for x in items) + '\n    </div>'


SOLO_FEATURES = f'''<section class="features" id="features" data-beat="2"><div class="wrap">
  <h2>Everything one person needs</h2>
  <div class="place">
    <p>Bookings, payments, client notes, reminders and messages, in one app with your name on it. Nothing you'd have to set up and never use.</p>
    <div class="instead" aria-label="What it replaces">
      <span>Booking links</span><span>Payment requests</span><span>Notes app</span><span>Reminder texts</span>
      <b><svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><rect class="ts" x="2.5" y="4" width="3" height="16" rx="1.5" fill="#A8382B"/><rect class="t2" x="8.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/><circle class="tk" cx="15.5" cy="12" r="2.1" fill="none" stroke="#13201E" stroke-width="1.6"/><rect class="t3" x="19.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/></svg>one app</b>
    </div>
  </div>
  <div class="also">
    <div><h3>Runs itself</h3><p>The admin you'd do between sessions happens on its own: clients pay when they book, reminders go before every session, your cancellation rules apply themselves and packs count down by themselves.</p></div>
    <div><h3>Easy to use, with Ask</h3><p>Simple screens you'll know your way round in minutes, on a phone or a computer. Ask, the AI assistant built in, answers your clients' questions from what their own screens show, any time, and takes them to the right place.</p></div>
  </div>
  <div class="tabs" role="tablist" aria-label="Features by who uses them">
    <button role="tab" id="t-members" aria-controls="p-members" aria-selected="true" data-t="People">Clients</button>
    <button role="tab" id="t-team" aria-controls="p-team" aria-selected="false" tabindex="-1" data-t="Self">PT</button>
  </div>

  <div role="tabpanel" id="p-members" aria-labelledby="t-members">
    {_grid(SOLO_FEATS['clients'])}
  </div>

  <div role="tabpanel" id="p-team" aria-labelledby="t-team" hidden>
    {_grid(SOLO_FEATS['you'])}
  </div>
</div></section>'''


def _g(n):
    return f'£{n:,}'


def solo_faq():
    P = SOLO_PRICE
    b12, b24 = P['s12'], P['s24']
    w12 = (b12[0] + P['a12'][0], b12[1] + P['a12'][1]); w24 = (b24[0] + P['a24'][0], b24[1] + P['a24'][1])
    tot = lambda sm, n: sm[0] + sm[1] * n
    qa = [
        ('How is this different from taal for studios?', "It's the same system, without the parts a studio needs and you don't: classes, memberships, a team rota and door entry. There's less to set up, and it costs about half."),
        ('What do I pay after setup?', "Nothing to us. Hosting and email run in accounts in your own name, and what they cost depends on how many clients, bookings and emails you have. For one person they're often within their free plans, and sometimes about £5 to £20 a month. Your web address is about £1 a month. We'll tell you what to expect before you sign."),
        ('How do I pay for setup?', f'Pay once, in two parts: half when you sign and half when you go live. Or spread it over 12 months: {_g(b12[0])} to start then {_g(b12[1])} a month ({_g(tot(b12, 12))} in total), or {_g(w12[0])} then {_g(w12[1])} a month with your own app ({_g(tot(w12, 12))}). Or over 24 months: {_g(b24[0])} then {_g(b24[1])} a month ({_g(tot(b24, 24))}), or {_g(w24[0])} then {_g(w24[1])} a month with your own app ({_g(tot(w24, 24))}).'),
        ('Can my clients come across?', 'Yes. We bring your clients over, with any sessions or treatments they have left, and email them a link to set a password.'),
        ('Do I need my own app?', 'No. Clients can book on the web and add it to their home screen, and it works like an app. Your own app puts your name in the App Store and Google Play. Apple charges about £79 a year for that.'),
        ('What happens after the first year?', f"Your licence is permanent, so it's yours to keep using. Setup includes 12 months of updates, fixes and support. After that the care plan is optional: {_g(P['care'][0])} a month, or {_g(P['care'][1])} with your own app. If you have your own app we recommend it, because Apple and Google require regular updates."),
        ('What about card fees?', "Stripe charges its standard rates on each payment, paid straight to Stripe from your own account. We don't add anything on top."),
        ('Who owns it, and what if I want to leave?', "You do. Everything runs in accounts in your name and your licence is permanent, so it keeps running without us. You can export your clients, bookings and payments at any time, and if we ever can't look after it you get the full source code. <a href=\"/leaving\">What you keep, and how</a>."),
    ]
    return '\n'.join(f'    <details><summary>{e(q)}</summary><p>{a if "<a " in a else e(a, quote=False)}</p></details>' for q, a in qa)


def _sub(s, old, new, count=1, regex=False):
    """Replaces exactly what the homepage says now, and stops the build if the homepage has changed."""
    if regex:
        out, n = re.subn(old, new, s, flags=re.S)
    else:
        n = s.count(old); out = s.replace(old, new)
    assert n == count, f'{n} matches for {old[:70]!r}'
    return out


def category_page(file, key, label, studio, team, brand, plural=None):
    k = T[key]; c = k['copy']; w = CAT[key]
    plural = plural or studio.replace('your ', '') + 's'
    title = TITLES.get(file, f'Booking app for {plural}: taal')
    desc = f"Your own booking app for {plural}, in your brand. {c['show1']} Pay once from £1,900, or spread it over 12 or 24 months."
    name, text = w['ping']
    subs = [
        # The page is for one kind of studio, so the phone stays on it.
        (r're:\n      <div class="kinds" role="radiogroup".*?</div>', ''),
        ('<h2>taal means rhythm. <small class="match">A booking platform that matches your rhythm.</small> <span>Keep your studio in sync.</span></h2>', f'<h2>taal means rhythm. <small class="match">A booking platform that matches your rhythm.</small> <span>{w["sync"]}</span></h2>'),
        # the homepage tabs always say Clients and The studio; each type page uses its own words
        ('<button role="tab" id="t-members" aria-controls="p-members" aria-selected="true">Clients</button>', f'<button role="tab" id="t-members" aria-controls="p-members" aria-selected="true" data-t="People">{e(c["People"])}</button>'),
        ('<button role="tab" id="t-studio" aria-controls="p-studio" aria-selected="false" tabindex="-1">The studio</button>', f'<button role="tab" id="t-studio" aria-controls="p-studio" aria-selected="false" tabindex="-1" data-t="Place">{e(c["Place"])}</button>'),
        ('<span class="ic">H</span><div><b>Haven</b><span>A space opened in Reformer at 18:30. Tap to book.</span></div>', f'<span class="ic">{name[0]}</span><div><b>{name}</b><span>{e(text)}</span></div>'),
        ('<label class="name" for="studioName">Try it with your studio</label>', f'<label class="name" for="studioName">Try it with your {w["noun"]}</label>'),
        ('placeholder="Your studio\'s name"', f'placeholder="Your {w["noun"]}\'s name"'),
        ('src="img/kinds/fitness-book.jpg"', f'src="img/kinds/{key}-book.jpg"'),
        ('src="img/kinds/fitness-revenue.jpg"', f'src="img/kinds/{key}-revenue.jpg"'),
        ('src="img/kinds/fitness-diary.jpg"', f'src="img/kinds/{key}-diary.jpg"'),
        ('<h2>See your studio in it first.</h2>', f'<h2>See {studio} in it first.</h2>'),
        ('<a class="btn btn-seal to-demo" href="/demo">', f'<a class="btn btn-seal to-demo" href="/demo?type={key}">', 4),
    ]
    from_home_subs(file, key, title, desc, w['h'], w['lede'], subs)


def from_home_subs(file, kind, title, desc, h1, lede, subs, html_extra=''):
    s = (PUB / 'index.html').read_text()
    s = _sub(s, '<html lang="en-GB">', f'<html lang="en-GB" data-kind="{kind}"{html_extra}>')
    s = _sub(s, r'<title>.*?</title>', f'<title>{e(title, quote=False)}</title>', regex=True)
    s = _sub(s, r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{e(desc)}">', regex=True)
    s = _sub(s, r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{e(title)}">', regex=True)
    s = _sub(s, r'<meta property="og:description" content="[^"]*">', f'<meta property="og:description" content="{e(desc)}">', regex=True)
    s = _sub(s, r'<!--seo-->.*?<!--/seo-->\n?', '', regex=True)  # tools/seo.py writes this page's own
    s = _sub(s, '<a class="logo" href="#top" aria-label="taal home">', '<a class="logo" href="/" aria-label="taal home">')
    if h1:
        s = _sub(s, '<span>In your brand.</span><span class="h1-tag">That you own.</span></h1>', f'<span>{h1}</span><span class="h1-tag">That you own.</span></h1>')
    if len(h1 or '') > 15 or html_extra:
        s = _sub(s, '<h1><span>Your own', '<h1 class="long"><span>Your own')
    s = _sub(s, r'<p class="lede">.*?</p>', f'<p class="lede">{lede}</p>', regex=True)
    # the footer marks this page
    head_, foot = s.split('<div class="foot-col foot-two">')
    href = '/' + file.replace('.html', '')
    s = head_ + '<div class="foot-col foot-two">' + _sub(foot, f'<a href="{href}">', f'<a href="{href}" aria-current="page">')
    for x in subs:
        old, new = x[0], x[1]
        count = x[2] if len(x) > 2 else 1
        if old.startswith('re:'):
            s = _sub(s, old[3:], new, count, regex=True)
        else:
            s = _sub(s, old, new, count)
    (PUB / file).write_text(s)


def solo_page():
    P = SOLO_PRICE
    title = 'Booking platform for personal trainers and therapists: taal'
    desc = (f'Your own booking platform as a personal trainer or therapist, in your brand. Clients book, buy packs and pay in it. '
            f'Pay once from {_g(P["base"])}, with branding, a website and photography if you want them.')
    brand = ('<section class="brand-band" id="brand" data-beat="3"><div class="wrap">\n'
             '  <h2>Your brand, done properly.</h2>\n'
             '  <p class="sub">Starting out, or ready to look the part? Add any of these to your booking platform, or have them on their own.</p>\n'
             '  <ul class="brand-lines">' + ''.join(f'<li><b>{e(a)}</b><span>{e(b)}</span><em>{e(c)}</em></li>' for a, b, c in BRAND_PACK) + '</ul>\n'
             '  <div class="brand-go"><a class="btn btn-seal" href="mailto:hello@taal.solutions?subject=Brand%20and%20website">Ask about your brand</a><span>We\'ll quote once we know what you need</span></div>\n'
             '</div></section>\n\n')
    incl = ''.join(f'\n      <li>{e(x)}</li>' for x in [
        'Hosting, email and app store accounts in your name, on your own billing',
        'Your brand, sessions or treatments, prices and hours, set up for you',
        'Your clients, and what they have left, moved across',
        'Training, including how to change your prices, hours and emails yourself',
        '12 months of updates, fixes and support',
        'A handover document, so another developer could take over if you ever needed one'])
    subs = [
        (r're:<div class="kinds" role="radiogroup" aria-label="Your kind of studio">.*?</div>',
         '<div class="kinds two" role="radiogroup" aria-label="I work as a">\n        <button type="button" role="radio" aria-checked="true" data-k="trainer">Personal trainer</button>\n        <button type="button" role="radio" aria-checked="false" data-k="therapist" tabindex="-1">Therapist</button>\n      </div>'),
        ('<span>Your own<br class="m-br"> booking app.</span><span>In your brand.</span><span class="h1-tag">That you own.</span>', '<span>Your own<br class="m-br"> booking platform.</span><span class="h1-tag">Just for you.</span>'),
        ('<p>Pay once from £1,900, or spread it over 12 or 24&nbsp;months.', f'<p>Pay once from {_g(P["base"])}, or spread it over 12 or 24&nbsp;months.'),
        ('<p class="swap">Replaces the likes of Mindbody, Glofox and&nbsp;TeamUp.</p>', '<p class="swap">Replaces booking links, payment requests and reminder&nbsp;texts.</p>'),
        ('<h2>taal means rhythm. <small class="match">A booking platform that matches your rhythm.</small> <span>Keep your studio in sync.</span></h2>', '<h2>taal means rhythm. <small class="match">A booking platform that matches your rhythm.</small> <span>Keep your diary in sync.</span></h2>'),
        ('<span class="ic">H</span><div><b>Haven</b><span>A space opened in Reformer at 18:30. Tap to book.</span></div>', '<span class="ic">S</span><div><b>Sam Lee PT</b><span>A 7am slot opened on Thursday. Tap to book.</span></div>'),
        ('<p class="sub">Made for independent businesses, not chains. Your data is kept in your own accounts, never in a database shared with other studios, and if you leave, it goes with you.</p>',
         '<p class="sub">Made for people who work for themselves. Your data is kept in your own accounts, never in a database shared with anyone else, and if you leave, it goes with you.</p>'),
        ('<p class="sub">Built to your requirements, not a template: your classes, memberships, prices, rota and pay, in your name and colours. When your studio changes, it changes with you,',
         '<p class="sub">Built to your requirements, not a template: your sessions, packs, prices, hours and rules, in your name and colours. When the way you work changes, it changes with you,'),
        ('<p>Tailored studio software made in London for independent gyms, studios and clubs.</p>', '<p>Tailored booking software made in London for independent personal trainers and therapists.</p>'),
        # two tabs here, so the bar splits in two on a phone
        ('  .tabs { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); width:100%; margin:32px 0 28px; }', '  .tabs { display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); width:100%; margin:32px 0 28px; } /* two tabs here: clients and you */'),
        ('<label class="name" for="studioName">Try it with your studio</label>', '<label class="name" for="studioName">Try it with your name</label>'),
        ('placeholder="Your studio\'s name"', 'placeholder="Your business name"'),
        ('<span>Your custom demo has more features, plus the staff and owner&nbsp;side.</span>', '<span>Your custom demo has more features, plus your side of&nbsp;it.</span>'),
        ('<span class="who">Your team</span>', '<span class="who">Your day</span>'),
        ('src="img/kinds/fitness-book.jpg"', 'src="img/kinds/trainer-book.jpg"'),
        ('src="img/kinds/fitness-revenue.jpg"', 'src="img/kinds/trainer-revenue.jpg"'),
        ('src="img/kinds/fitness-diary.jpg"', 'src="img/kinds/trainer-diary.jpg"'),
        (r're:<section class="features" id="features" data-beat="2">.*?</div></section>', SOLO_FEATURES.replace('\\', '\\\\')),
        # pricing: one person's prices, no website option (that's in the brand package) and no studio founding offer
        ('<p>No ongoing fee to us once setup is paid. Hosting and email cost about £1 a day on top, separate from our fees and paid straight to those companies from your own accounts, not to us.</p>',
         "<p>No ongoing fee to us once setup is paid. Hosting and email run in accounts in your name and are paid straight to those companies, and for one person they're often free.</p>"),
        (r're:\n      <button type="button" class="founding".*?</button>', ''),
        ('<b>Booking system</b><small>Web booking, payments, back office</small></span><span class="opt-price" data-item="base">£1,900</span><input type="checkbox" role="switch" checked disabled aria-label="Booking system, always included">',
         f'<b>Booking platform</b><small>Web booking, payments and your diary</small></span><span class="opt-price" data-item="base">{_g(P["base"])}</span><input type="checkbox" role="switch" checked disabled aria-label="Booking platform, always included">'),
        ('<b>Your own apps</b><small>App Store and Google Play</small></span><span class="opt-price" data-item="apps">+£1,000</span><input type="checkbox" role="switch" id="optApps" checked aria-label="Your own apps">',
         f'<b>Your own app</b><small>App Store and Google Play</small></span><span class="opt-price" data-item="apps">+{_g(P["apps"])}</span><input type="checkbox" role="switch" id="optApps" checked aria-label="Your own app">'),
        (r're:\n      <label class="opt"><span class="opt-text"><b>Studio website</b>.*?</label>', ''),
        ('<b>Hosting and email</b><small>Paid to third-party providers from your own accounts, not to us</small></span><span class="opt-price">about £30<small> a month</small></span>',
         '<b>Hosting and email</b><small>In your name, paid to third-party providers, not to us. Often free for one person</small></span><span class="opt-price">£0 to £20<small> a month</small></span>'),
        ('<p class="opt-foot">Up to 2,000 active clients. Bigger than that? We\'ll quote.</p>', '<p class="opt-foot">Want a website or a new look too? <a href="#brand">See your brand, below</a>.</p>'),
        (r're:<ul class="incl-list">.*?\n    </ul>', f'<ul class="incl-list">{incl}\n    </ul>'),
        ('</div></section>\n\n<section class="save-band"', '</div></section>\n\n' + brand + '<section class="save-band"'),
        ('<a class="save-link" href="/compare">', '<a class="save-link" href="/compare?for=solo">'),
        ('<span class="save-t">Spend less from year two. Get more for it.<small>Most studios save significantly, with a system built around how they work, in their own brand, changed when they ask. See your three years against what you use now.</small></span>',
         '<span class="save-t">Own it outright. Get more for it.<small>No monthly fee to us, and a booking platform built around how you work, in your own brand, changed when you ask. See how three years compare with what you use now.</small></span>'),
        (r're:<section class="solo-band" data-beat="3">.*?</section>',
         '<section class="solo-band" data-beat="3"><div class="wrap"><a href="/"><span><b>Running a studio?</b><small>The full system for gyms, studios and clubs, with classes, memberships and your team. From £1,900.</small></span><i aria-hidden="true"></i></a></div></section>'),
        ('<span class="step-text">We build your system the way you want it and move your members across. Ready for you and your team to try in four weeks.</span>',
         '<span class="step-text">We set it up the way you work, with your prices, hours and clients, ready for you to try within four weeks.</span>'),
        ('<span class="step-text">Go live when your current provider\'s notice ends. Give it when you sign, so it runs alongside the build. Your apps follow a few weeks later.</span>',
         '<span class="step-text">Share your link when you\'re ready. Your own app, if you chose one, follows a few weeks later.</span>'),
        ('<p class="sub">A demo in your brand in a minute. Your full system, with your members moved across, ready to try in four weeks. Your switch date depends on your current provider\'s notice, so give it when you sign and the two run side by side.</p>',
         '<p class="sub">A demo with your name on it in a minute. Your booking platform, with your clients moved across, ready to try within four weeks. If you use another booking app now, give its notice when you sign so the two run side by side.</p>'),
        ('<h2>For independent studios, not chains.</h2>', '<h2>For people who work for themselves.</h2>'),
        ('<p>taal is made for small studios run by the people who teach in them. The aim is to give them software as good as the big chains have, at a price they can own outright, so more of what members pay stays in the studio.</p>',
         '<p>taal started with small studios run by the people who teach in them. The same idea works for one person: software as good as the big platforms, with your name on it, at a price you own outright, so more of what clients pay stays with you.</p>'),
        ('<small>Costs, moving across and your data</small>', '<small>Costs, your clients and who owns it</small>'),
        (r're:(<div class="faq-list">\n).*?(\n  </div>\n  </details>)', r'\1' + solo_faq().replace('\\', '\\\\') + r'\2'),
        ('<h2>See your studio in it first.</h2>', '<h2>See it with your name on it.</h2>'),
        ('<p>A working version of your app, with your name and colours.', '<p>A working version of your booking platform, in your colours.'),
        (r're:\n    <a class="haven-link".*?</a>', ''),
        ('<a class="btn btn-seal to-demo" href="/demo">', '<a class="btn btn-seal to-demo" href="/demo?type=trainer">', 4),
    ]
    from_home_subs('solo.html', 'trainer', title, desc, None,
                   'Clients book your free times, buy packs and pay in an app with your name on it. We set it up, move your clients across and show you how it&nbsp;works.',
                   subs, ' data-tier="solo"')


def stamp(file):
    """Puts the shared nav and footer into a hand-written inner page."""
    p = PUB / file; s = p.read_text()
    s = re.sub(r'<!--nav-->.*?<!--/nav-->', lambda m: '<!--nav-->' + nav(file) + '<!--/nav-->', s, flags=re.S)
    s = re.sub(r'<!--foot-->.*?<!--/foot-->', lambda m: '<!--foot-->' + footer(file, pill=file not in ('privacy.html', 'compare.html', 'terms.html')) + '<!--/foot-->', s, flags=re.S)
    p.write_text(s)


if __name__ == '__main__':
    for row in KINDS:
        category_page(*row)
    solo_page()
    leaving_page()
    for old, new in REDIRECTS.items():
        (PUB / old).write_text(f'<!DOCTYPE html>\n<html lang="en-GB"><head><meta charset="utf-8"><title>taal</title><meta name="robots" content="noindex"><link rel="canonical" href="{new}"><meta http-equiv="refresh" content="0; url={new}"></head><body><a href="{new}">Continue</a></body></html>\n')
    for f in ('compare.html', 'privacy.html', 'terms.html'):
        if (PUB / f).exists():
            stamp(f)
    print('built', ', '.join(r[0] for r in KINDS))
    # Search: clean links, canonical addresses, structured data, sitemap and llms.txt.
    import guides, seo
    guides.main()
    seo.main()
