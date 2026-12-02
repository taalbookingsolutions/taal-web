"""
The taal partner guide: what taal is, how to sell it, and the software studios already use, with what it
costs and what its users most often complain about. For sales partners only, not for the website.
Prices match src/prices.js in taal-web. Competitor facts come from public pricing pages and review sites,
listed on the last page with the date they were checked. Writes public/docs/taal-sales-partner-info.pdf (opened from taal 98, which search engines are told to skip) and its
pages as pictures in public/img/p98/guide-N.jpg. Run: python3 tools/partner_guide.py
"""
import asyncio, os, subprocess, glob
from playwright.async_api import async_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'public'))
PUB = f'file://{ROOT}'
OUT = os.path.join(ROOT, 'docs', 'taal-sales-partner-info.pdf')
CHECKED = '2 December 2026'
TOTAL = 12
MARK = '<svg width="{s}" height="{s}" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="3" height="16" rx="1.5" fill="#A8382B"/><rect x="8.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/><circle cx="15.5" cy="12" r="2.1" fill="none" stroke="#13201E" stroke-width="1.6"/><rect x="19.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/></svg>'

def head(n, where):
  return f'<header>{MARK.format(s=22)}<b>taal</b><span>Sales partner info</span><i>{where}<em>{n} of {TOTAL}</em></i></header>'

def ul(items, cls=''):
  return f'<ul class="{cls}">' + ''.join(f'<li>{i}</li>' for i in items) + '</ul>'

def page(n, where, body, cls=''):
  # main fills the page between header and footer; anything with class "push" sits at the bottom of it.
  return (f'<section class="pg {cls}">{head(n, where)}<main>{body}</main>'
          '<footer><span>taal.solutions</span><span>For sales partners only. Not for sharing with studios as it is.</span></footer></section>')

# ---------------------------------------------------------------- competitors
# Each: name, who, price lines, what users report (with source numbers), what to ask, where taal differs,
# fair to say, moving across.
BIG = [
  dict(
    name='Mindbody', who='The biggest name in studio software, with a consumer app where people find classes near them. Common with yoga, Pilates, barre, wellness studios and spas.',
    tiers=[('Starter', '£89 a month per location', 'Not available; a listing in the Mindbody app'), ('Accelerate', 'By quote (US reports $259 to $289)', 'Add-on (reported $199 to $299)'), ('Ultimate', 'By quote (US reports about $499)', 'Add-on (reported $199 to $299)'), ('Ultimate Plus', 'By quote (US reports $699 and up)', 'Included')],
    notes=['12 to 24 month contracts that renew unless notice is given 30 days before the end. Only Starter has a UK price.', 'On top: 20% of a new client’s first purchase via the Mindbody app (capped at £30), card fees near 3.5% and a reported $499 to export data on leaving.'],
    pains=['Locked in: terms renew automatically; one owner who cancelled after a year was signed up for another. (Trustpilot)',
           'Prices that jump at renewal: one package more than doubled. (Capterra)',
           'Outages: a full outage on 2 June 2026 and a payments fault that ran almost three days in October 2026. (Mindbody status page, StatusGator)',
           'Booking and cancellation windows are set per service category, not per class. (Mindbody developers)',
           'Members need a login for each studio, and the app shows them other studios’ offers.'],
    ask=['What did you pay in year one, and what do you pay now?', 'When does your contract end, and what’s the notice window?', 'What left your account last month in total, with processing and the app?'],
    taal=['No contract to renew and no price rises: they pay once and own it.', 'Their own app, with only their studio in it and no marketplace fee.', 'A booking cutoff and a cancellation window for each class or service, not each category.'],
    fair='Mindbody is feature rich and its app does bring some studios new clients. If a big share of their new clients come through it, say so honestly: taal has no marketplace.',
    move='Owners find leaving harder than joining: memberships, stored card details and class history all need exporting. Ask for the export early.'),
  dict(
    name='Glofox (ABC Glofox)', who='Studio and gym software with a branded app, part of ABC Fitness. Common with gyms, CrossFit, boutique fitness and Pilates.',
    tiers=[('Essential', 'From $99 (reported $110 to $150)', 'Not included'), ('Boost', 'By quote (reported $160 to $250)', 'Not included'), ('Elite', 'By quote (reported $250 to $400 and up)', 'Included'), ('Enterprise', 'By quote (reported $500 to $600 and up, often per location)', 'Included')],
    notes=['Glofox publishes only “from $99 a month”; a UK buyer’s guide puts it at £100 to £300 or more. The dollar ranges are operator reports, not quotes.', 'About 12 month contracts that renew. Glofox uses its own payments, so ask for the all-in card rate in writing.'],
    pains=['Renewal shocks: rises of 70% to more than 100% after the first or second year. (Trustpilot, G2)',
           'A year-long contract, and cancelling made hard: one owner was talked out of it three times, then charged another month. (Trustpilot)',
           'Recurring appointments are created unpaid and charged by hand. (Glofox support)',
           'Members aren’t told when a class is cancelled, and access stops the moment a payment fails. (Capterra, Trustpilot)',
           'Door entry needs a second app (Kisi), and one cancellation setting covers every appointment. (Glofox support)'],
    ask=['Has your Glofox price gone up since you joined?', 'When does your contract end?', 'Which plan are you on, and does it include your own app?'],
    taal=['Their own app is a one-off £1,000, not the top monthly plan.', 'Door entry by QR code in their own app, with nothing else to install.', 'Recurring PT and appointments that take payment or credits automatically.'],
    fair='Glofox gives studios a proper branded app on its top plans and many reviewers rate it well. The case against it is cost over time and control.',
    move='Glofox brings members and payment details across when studios join it, so moving away is the same job in reverse.'),
  dict(
    name='ClubRight', who='UK gym management software built by gym owners. Common with independent gyms, martial arts clubs and dance schools.',
    tiers=[('Core', '£99 a month plus VAT (£118.80)', 'ClubRight’s own app'), ('Complete', '£179 a month plus VAT (£214.80)', 'ClubRight’s own app'), ('Their own app', '£79 a month and £150 setup, plus VAT', 'Their name on the App Store, plus Apple and Google fees')],
    notes=['Appointments, promo codes, freezes, scheduled messages and staff permissions are on Complete only. With its own app, a gym pays £258 a month plus VAT (£309.60) before texts.', 'No contract. Direct Debit 40p to 45p a collection, cards 1.85% + 20p, texts from £10 for 200.'],
    pains=['Owners rate the chat support highly (4.8 out of 5 on Capterra), but the member app rates 2.2 out of 5 on the UK App Store.',
           'Members charged when they shouldn’t have been, including a bug that kept charging people who had left (since fixed). (Software Advice, Trustindex)',
           'Appointments and PT sit on the dearer plan, so Core gyms run them outside the system.',
           'No support out of hours, a problem when door control fails at a 24 hour gym. (Trustindex)',
           'Waiting lists go to whoever taps first, and checking your place removes you from the list.'],
    ask=['Which plan are you on, and what do you pay a month with VAT, texts and the app?', 'Do your members use the ClubRight app, or your own?', 'What do you run outside ClubRight, like appointments or PT?'],
    taal=['Classes and appointments in one diary, with rooms shared between services without clashes.', 'Intro offers, plus a booking cutoff and a cancellation window for each service.', 'Their own app in their name, included in the £1,000: cheaper than ClubRight with its app within a year.'],
    fair='ClubRight is month to month with no contract and owners rate its support highly. Don’t knock it: sell their own app, appointments done properly and the cost over two or three years.',
    move='A straightforward move: members, memberships and credits come across in the import.'),
  dict(
    name='Momence', who='All-in-one platform popular with yoga, Pilates, dance and creative studios, often chosen by studios leaving Mindbody.',
    tiers=[('Basic', 'Free, plus 9% of every sale in fees', 'Not listed now'), ('Individual', '$60 a month, plus about 2.5% of sales', 'Not listed now'), ('Business', '$199 a month', 'Not listed now'), ('Custom', 'By quote, annual contract', 'By quote')],
    notes=['Quote only since autumn 2026; these plans are from a separate page and billed in dollars. UK studios report about £100 to £350 a month. The branded app was last listed at $250.', 'Add-ons each month: AI inbox $399, email and texts $160, bookkeeping $85, leads $74, others $29 to $49. UK cards 2.5% + 20p.'],
    pains=['Add-on creep: most growth features are separate monthly add-ons; one reviewer reports about $2,000 a month leaving their account. (Capterra)',
           'Payments shown as taken when nothing was collected, and failed charges retried for some members but not others. (Capterra, Reddit)',
           'Payouts arrive unpredictably, which makes payroll hard. (Trustpilot)',
           'Since being bought (Clubessential in 2025, Xplor in 2026): AI-style replies and bug reports closed after years.',
           'Studios must link to momence.com from their website, and one says almost £500 was taken three months after cancelling. (Trustpilot)'],
    ask=['What left your account last month in total, with add-ons and fees?', 'Have payouts ever been late, or payments not collected?', 'Do you pay for your own app, or use Momence’s?'],
    taal=['A price on the website, not behind a sales call, and no add-ons.', 'Payments straight to their own Stripe account, with nothing added by taal.', 'Automations, marketing emails and reports all included.'],
    fair='Momence is modern and easy for staff, and it already has intro offers and a cancellation policy per class, so don’t pitch on those. The case against it is the real bill and how payments are handled.',
    move='Clients, memberships and credits come across in the import.'),
  dict(
    name='bsport', who='French studio software used by boutique studios across Europe and the UK. Common with yoga, Pilates and barre.',
    tiers=[('Studios and clubs', 'From about £150 a month (listing sites)', 'bsport’s shared app'), ('Independent coaches', 'About £120 a month (listing sites)', 'bsport’s shared app'), ('Their own app', 'Reported about €150 a month', 'On a higher plan')],
    notes=['bsport doesn’t publish prices and none of these come from bsport; a competitor estimates real bills of €250 to €400 a month. Get a current UK quote.', '12 month contracts with two months’ notice. Users report a monthly fee for Stripe on top of Stripe’s own.'],
    pains=['No way out: 12 month terms with two months’ notice and no grace period, even two weeks in. (Trustpilot)',
           'Money held: one studio says thousands of pounds of member fees sat unreleased after it raised problems. (Trustpilot, July 2026)',
           'Opaque billing: no direct Stripe dashboard, no split between Stripe’s fees and bsport’s, and VAT charged wrongly. (Trustpilot UK)',
           'Migration damage: lost workshop bookings and memberships moved by hand, still being fixed seven months on.',
           'No phone admin: the full back office needs a laptop, and simple changes take many steps. (Software Advice)'],
    ask=['When does your bsport contract renew, and what’s the notice?', 'What do you pay a month, and has it gone up?', 'Have payouts ever been held or late?'],
    taal=['No contract to be locked into: once setup is paid, they own it.', 'Their own Stripe account: they see every payment and payout themselves.', 'Their own app for a one-off price, and the back office works on a phone too.'],
    fair='bsport looks good and many reviewers praise it. The case against it is contracts, payouts and price.',
    move='Clients, memberships and credits come across in the import. Check their contract end date and notice window first.'),
]

OTHERS = [
  ('TeamUp', '£99 for up to 100 active customers, rising to £299 for over 500. Own app £79, Marketing Suite £89 and Perform £79 a month on top.', 'The step from 100 to 101 customers is a 40% jump; no staff app; waitlists for classes only; two-way messaging is paid. (TeamUp help, Capterra)', 'One price up to about 2,000 active clients, with a staff app and their own app. TeamUp already has rooms and per-type rules: don’t pitch those.'),
  ('WellnessLiving', '$69, $199 or $349 a month, billed in dollars; most studios need $199. Own app on BusinessPro, or $209 a month a location.', 'Annual contracts that renew without warning, add-ons enrolled without consent, glitches. (Capterra, BBB)', 'No contract, priced in pounds, their own app as a one-off.'),
  ('Arketa', 'Solo $49, $83 or $124 a month plus 3% of every sale. Studios by quote (reported $200, $450 or $699); own app on the top plan.', 'The 3% grows with sales; payouts held for two to three weeks. (Capterra)', 'Nothing taken from their sales. Arketa already has per-service rules: don’t pitch those.'),
  ('PushPress', 'Free (4.99% card rate), Pro $159, Max $229 a month. Own app $97, CRM $329, workouts $79 a month.', 'Add-ons can triple the bill. Built for CrossFit, not appointments or PT. (G2, Capterra)', 'One system, one price: PT, classes and their own app.'),
  ('Wodify', 'Per location: Essentials $99 (list $199), Accelerate $199, Ultimate $399 a month. Entry price rose from $79 in August 2026.', 'Dollar pricing, slow deep screens, and class and appointment calendars that don’t link. (Capterra, G2)', 'No subscription once setup is paid; one diary for classes and appointments.'),
  ('Gymcatch', '£10 a month plus VAT (sign-up has shown £12.75); £2 bolt-ons for memberships, courses and codes, about £24 with all. Own-brand app by enquiry.', 'Cheap and reliable, but basics are extras, no text reminders, and studios live inside Gymcatch’s app. (Capterra)', 'Hard to beat on price. Sell their own brand and app, or the trainer and therapist version.'),
  ('Bookwhen', '£12, £19 or £39 a month plus VAT, capped at 300, 800 or 1,800 bookings a month.', 'A booking tool, not studio software: no app, no text reminders, and caps a busy studio soon passes. (Trustpilot)', 'Memberships, packs, the door, staff and pay in one place, with no cap.'),
  ('Fresha', 'Since November 2025: £14.95 a month alone or £9.95 per team member, plus VAT. 20% of a new marketplace client’s first booking (at least £4); cards 1.40% + 25p.', 'Charged 20% on clients who were already theirs; no group sessions; one cancellation deadline for the business. (Capterra UK, Trustpilot)', 'No commission on anyone. Classes, packs and memberships built in.'),
  ('Acuity', '£12, £22 or £40 a month (£11, £20 or £37 billed yearly), by number of calendars.', 'An appointment tool stretched to classes: no member app, packs that work after expiry, rooms that don’t stop classes clashing. (Capterra, Acuity help)', 'The whole business in one place, with their own app.'),
  ('Spreadsheets and WhatsApp', 'Free, but hours of admin each week', 'Payments chased by hand, no app for members, the rota in a group chat.', 'Ask how long admin takes each week; the demo shows the difference.'),
  ('Trainerize', 'By coaching clients: $10 for 2 up to $250 for 200 (31 clients jumps $79 to $135); studios from $275 a location. Payments $10 a month extra.', 'A coaching app, not booking, so studios pay for a second system; crashes and lost data. (Capterra)', 'Booking, payments and their own app; workouts and personal bests are in taal too.'),
]

SOURCE_TEXT = ('Prices and complaints come from taal’s research, “UK gym and studio software: pricing and pain points”, checked on 2 December 2026. '
  'It reads each company’s own pricing page and help centre where they exist, and reviews on Trustpilot, Capterra, G2, GetApp, Software Advice, Trustindex and the app stores, '
  'with Mindbody’s status page and StatusGator for outages. The source of each complaint is in brackets after it.')
CONFIDENCE = [
  ('Sure', 'ClubRight, Gymcatch, TeamUp, Fresha and Mindbody’s Starter price, from UK price lists.'),
  ('Fairly sure', 'Acuity and Bookwhen in pounds; WellnessLiving, PushPress, Wodify, Trainerize and Arketa’s solo plans in dollars.'),
  ('Check first', 'Glofox, Momence, bsport, Arketa’s studio plans and Mindbody above Starter: quote only, so these are reported figures.'),
]
LIMITS = ('Reviews are individual accounts and not verified, and several of these companies have high average ratings: these are the ways things go wrong, '
  'not the typical experience. Reddit was read through digests that competing companies publish. Some gaps may since have been fixed; those from a company’s own help centre are the firmest.')

def competitor(n, c):
  pains = ''.join(f'<li>{p}</li>' for p in c['pains'])
  tiers = ''.join(f'<tr><td><b>{p}</b></td><td>{pr}</td><td>{a}</td></tr>' for p, pr, a in c["tiers"])
  return page(n, 'What they use now', f'''
  <p class="kick">If they use</p><h1>{c["name"]}</h1>
  <p class="who">{c["who"]}</p>
  <h3 class="sec">What it costs</h3>
  <table class="tbl tiers"><tr><th>Plan</th><th>Price</th><th>Branded app</th></tr>{tiers}</table>
  {ul(c["notes"], "notes")}
  <div class="grid2 gap">
    <div class="rule"><h3>What its users say</h3><ul>{pains}</ul></div>
    <div class="rule"><h3>What to ask</h3>{ul(c["ask"], "ask")}<h3 class="then">Moving across</h3><p>{c["move"]}</p></div>
  </div>
  <div class="band push split"><div><h3>Where taal is different</h3>{ul(c["taal"])}</div><p class="fair"><b>Be fair</b>{c["fair"]}</p></div>''', 'cp')

def phone(img, cap):
  return f'<figure class="ph"><img src="{PUB}/img/framed/{img}-paper.jpg" alt=""><figcaption>{cap}</figcaption></figure>'

P = []
# 1 taal in one minute
P.append(page(1, 'taal in one minute', f'''
  <h1 class="hero">Their own booking app.<br>In their brand.<br><span class="seal">That they own.</span></h1>
  <p class="lede">taal is booking, memberships, payments and the back office for independent gyms, studios and clubs, under the studio’s own name. We build it, move their members across and train their team, ready to try in four weeks. They pay once and it’s theirs.</p>
  <div class="band"><h3>Say it in one breath</h3><p class="quote">“It’s your own booking app and back office, in your brand. You pay once instead of every month, your members come across with you, and it’s ready to try in four weeks.”</p></div>
  <div class="grid2 gap">
    <div class="rule"><h3>Who it’s for</h3>{ul(["Independent gyms, studios and clubs run by the people who teach in them.", "Fitness, yoga and Pilates, dance, martial arts, climbing, saunas and wellness.", "Up to about 2,000 active clients. Bigger studios get a quote.", "Personal trainers and therapists working alone have their own version, from £950."])}</div>
    <div class="rule"><h3>Prices, including VAT</h3>
      <table class="tbl flat"><tr><td>Booking system</td><td>£1,900</td></tr><tr><td>Their own apps</td><td>+£1,000</td></tr><tr><td>Website</td><td>+£800</td></tr>
      <tr><td>Or over 12 months</td><td>£400, then £150 a month</td></tr><tr><td>Or over 24 months</td><td>£300, then £90 a month</td></tr>
      <tr><td>Hosting and email</td><td>About £30 a month</td></tr><tr><td>Care plan, from year two</td><td>£30 a month, £40 with apps</td></tr></table>
      <p class="small">Paying once is half on signing and half at go-live. Showcase studio offer: 30% off setup for three studios, in return for a short case study. Trainer or therapist: £950, apps +£500.</p></div>
  </div>
  <div class="rule push"><h3>Using this document</h3><p>Find out which software a studio uses before you approach them (page 5 shows how), then read its page: Mindbody, Glofox, ClubRight, Momence and bsport on pages 6 to 10, everything else on page 11. Competitor prices and reviews were checked on {CHECKED}. They change, so check before quoting a figure. taal prices include VAT; most others add it.</p></div>'''))

# 2 why studios switch
USP = [
  ('All in one', 'Every job an owner does again and again, in one place: bookings, memberships, payments, the timetable, the rota, staff pay, messages and reports. One system instead of a booking app, a rota app, email marketing and a group chat, each paid for separately.'),
  ('Made for their business', 'Designed around how they run, not a template they have to fit: their classes, memberships, prices, rules, rota and pay splits, in their name, colours and photos. Small changes are included in year one, up to two hours a month; bigger features get a fixed quote first.'),
  ('Automated', 'The repeat work runs itself as far as it can. Payments are taken and failed ones chased, the timetable repeats, reminders and waitlist offers go out, quiet members get a nudge, and staff pay is worked out from the classes taught.'),
  ('Easy to use, with Ask', 'Clear screens the whole team picks up quickly, on phone or computer. Ask, the AI assistant built in, answers questions from what each person’s own screens show and takes them to the right place. It can also book, cancel or mark someone arrived, once they tap to confirm.'),
  ('Ownership', 'Once setup is paid it’s theirs for good. It runs in their own accounts, so their data is never in a database shared with other studios, and goes with them if they leave. If taal ever can’t look after it, they get the full source code.'),
  ('Money saved', 'No subscription to taal after setup. They pay about £1 a day for hosting and email, straight to those companies, with nobody adding a mark-up. No price rises, no per-member pricing, no marketplace commission.'),
]
P.append(page(2, 'Why studios switch', '<h1>Why studios switch</h1><p class="lede">taal is the one system a studio runs on, made for their business: every task the owner and team repeat each week, in one place and automated as far as it can be, behind screens that are easy to use and an assistant that answers questions.</p><div class="usps">' + ''.join(f'<div class="rule"><h3>{t}</h3><p>{d}</p></div>' for t, d in USP) + '</div>'
  + f'<div class="phones push">{phone("home", "The members’ app")}{phone("book", "Booking a class")}{phone("revenue", "Their back office")}</div>'))


# 3 features, each tagged by what it does for the studio
T, F, R = 'time', 'friction', 'revenue'
TAG = {T: 'Saves time', F: 'Less friction', R: 'More revenue'}
FEAT = [
  ('Their members', [
    ('Book classes, gym time, appointments and PT in two taps', [F]),
    ('Memberships, packs and credits, with what’s left always showing', [F, T]),
    ('Card or Direct Debit, set up once', [F]),
    ('Door entry by QR code', [T, F]),
    ('Waitlists that offer a freed space straight away', [R]),
    ('Add-ons, upgrades and packs a tap away', [R]),
    ('Gift cards, offers and referrals', [R]),
    ('Reminders and calendar sync', [T, F]),
    ('Workouts and personal bests', [F]),
    ('Ask, the assistant: answers questions any time', [T, F]),
    ('Their own app on the App Store and Google Play', [F]),
  ]),
  ('Their team', [
    ('Their own diary and class plans', [T]),
    ('Check people in', [T]),
    ('Client notes, health notes only for chosen staff', [F]),
    ('Rota and cover in the app, not a group chat', [T]),
    ('Pay and invoices worked out from the classes taught', [T]),
    ('Stats for every class', [R]),
    ('Alerts about their clients', [R]),
  ]),
  ('The owner', [
    ('Timetable and rooms', [T]),
    ('Memberships with tiers and add-ons', [R]),
    ('Sell at reception', [R, F]),
    ('What each class earns, after coach splits', [R]),
    ('Enquiries and leads, followed up', [R]),
    ('Emails, alerts and a team inbox', [T]),
    ('Staff roles and permissions', [F]),
    ('Members moved across for them', [T, F]),
    ('Imported members carry on by confirming in the app', [F]),
    ('No commission on new clients, no monthly fee to taal', [R]),
  ]),
]
def chips(tags):
  return ''.join(f'<span class="tag {t}">{TAG[t]}</span>' for t in tags)
SHOW = '<div class="band small-band"><h3>Show, don’t promise</h3><p>Show how each part works and let them picture their own week. Don’t promise hours saved or money made.</p></div>'
cols = ''.join(f'<div class="rule"><h3>{who}</h3><ul class="feat">' + ''.join(f'<li><span>{name}</span><span class="tags">{chips(tags)}</span></li>' for name, tags in items) + '</ul>'
               + (SHOW if who == 'Their team' else '') + '</div>' for who, items in FEAT)
P.append(page(3, 'What it does', f'''<h1>What it does</h1>
  <p class="lede">One system for the whole studio, in place of the booking software, the rota spreadsheet, the pay calculations and the staff group chat. Each part is tagged by what it does for them.</p>
  <p class="legend">{chips([T, F, R])}</p>
  <div class="cols3">{cols}</div>'''))

# 4 the money: one, two and three years
def g(n): return f'£{n:,.2f}'.replace('.00', '') if n % 1 else f'£{n:,.0f}'
RUN, CARE = 360, 480                       # hosting and email a year; care plan with apps a year (from year two)
once = [2900 + RUN * y + CARE * max(0, y - 1) for y in (1, 2, 3)]
once0 = [2900 + RUN * y for y in (1, 2, 3)]
spread = [600 + 235 * 12 + RUN * y + CARE * max(0, y - 1) for y in (1, 2, 3)]
spread0 = [600 + 235 * 12 + RUN * y for y in (1, 2, 3)]
CR, CR_APP, CR_APP_SETUP = 214.80, 94.80, 180   # ClubRight Complete £179 + VAT a month; its own app £79 + VAT a month and £150 + VAT setup
club = [round(CR * 12 * y, 2) for y in (1, 2, 3)]
clubapp = [round((CR + CR_APP) * 12 * y + CR_APP_SETUP, 2) for y in (1, 2, 3)]
assert once0 == [3260, 3620, 3980] and spread0 == [3780, 4140, 4500] and club[2] == 7732.80 and clubapp[0] == 3895.20
# What the lede says: with their own app taal costs less within year one either way; without it, by the end of year two.
assert once0[0] < clubapp[0] and spread0[0] < clubapp[0] and once0[0] > club[0] and spread[1] < club[1] and once[1] < club[1]
cell = lambda a, b, y: g(a) if y == 0 else f'{g(a)}<small>{g(b)} with the care plan</small>'
rows = ''.join(f'<tr><td>By the end of year {y + 1}</td><td>{cell(once0[y], once[y], y)}</td><td>{cell(spread0[y], spread[y], y)}</td><td>{g(club[y])}</td><td>{g(clubapp[y])}</td></tr>' for y in range(3))
P.append(page(4, 'The money', f'''<h1>The money</h1>
  <p class="lede">Against ClubRight, one of the cheapest, taal costs less within the first year if they want their own app, and by the end of year two if they don’t. Every year after that it costs a fraction, because the monthly fee stops.</p>
  <h3 class="sec">taal with its apps, against ClubRight Complete</h3>
  <table class="tbl cost"><tr><th>What they’ve paid in total</th><th>taal, paid once</th><th>taal, over 12 months</th><th>ClubRight Complete</th><th>ClubRight, with its own app</th></tr>{rows}
    <tr class="tot"><td>Each year after</td><td>£360<small>£840 with the care plan</small></td><td>£360<small>£840 with the care plan</small></td><td>{g(club[0])}</td><td>{g(clubapp[1] - clubapp[0])}</td></tr></table>
  <p class="small after">taal: booking system and apps (£2,900 paid once, or £600 then £235 a month for a year), about £30 a month for hosting and email, and the optional care plan at £40 a month from year two. ClubRight Complete is £179 a month plus VAT (£214.80); its own app adds £79 a month and £150 setup, plus VAT. Texts and card fees are left out of both, and so are the other tools taal replaces, like a rota app, email marketing or a forms tool. Mindbody, Glofox, bsport and Momence usually cost more each month, so taal catches them up sooner.</p>
  <div class="grid2 gap push">
    <div class="rule"><h3>Work it out with their own numbers</h3>{ul(["Find out everything they pay a month: booking software, app, texts, website, and the other tools taal replaces, like a rota app, email marketing or a forms tool.", "Multiply by 12, 24 and 36.", "Set it against taal’s column for the way they’d pay.", "Their own figures are always more convincing than ours."])}</div>
    <div class="rule"><h3>If setup feels like a lot</h3>{ul(["Spread it: £400 then £150 a month for a year, or £300 then £90 a month for two (booking system alone).", "Paying once is half when they sign and half when they go live.", "The website has a cost comparison they can fill in.", "Showcase studio offer: 30% off setup for three studios, in return for a short case study."])}</div>
  </div>'''))

# 5 the conversation
P.append(page(5, 'The conversation', f'''<h1>The conversation</h1>
  <h3 class="sec">Before you approach them</h3>
  <div class="steps">
    <div class="step"><span class="n"></span><h4>Find out what they use</h4><p>Tap Book on their website: the link or the small print usually names the software (mindbodyonline.com, glofox.com, momence.com, bsport, clubright.co.uk, goteamup.com and so on). If they have an app, its developer name on the App Store says who made it.</p></div>
    <div class="step"><span class="n"></span><h4>Read that software’s page</h4><p>In this guide, so you know what they likely pay and what usually annoys its users.</p></div>
    <div class="step"><span class="n"></span><h4>Note what you can see</h4><p>Roughly how big they are, their prices, whether members book in the studio’s own app or the software company’s, and anything in their Google reviews about booking.</p></div>
  </div>
  <div class="grid2 gap">
    <div class="rule"><h3>Questions to ask</h3><ol class="qs">
      <li>How long have you been with them, and how do you find it?</li>
      <li>What did you pay in year one, and what do you pay now?</li>
      <li>What left your account last month in total, not just the plan price?</li>
      <li>When does your contract end, and what’s the notice window?</li>
      <li>What else do you pay for each month: a rota app, email marketing, a website?</li>
      <li>What do you run outside the system, on paper or in a second app?</li>
      <li>How many active members or clients do you have?</li></ol>
      <div class="band small-band"><h3>Then</h3>{ul(["Build their demo with them on taal.solutions, or send them the link. It takes about a minute.", "Book a call with Tim from the demo. He sends the proposal."])}</div></div>
    <div class="rule"><h3>What they’ll say</h3>
      <dl class="obj">
        <dt>“That’s a lot up front.”</dt><dd>Spread it over 12 or 24 months, then look at the money page with their own numbers.</dd>
        <dt>“What if you disappear?”</dt><dd>It runs in their own accounts, and they get the full source code and a handover document, so any developer can take over.</dd>
        <dt>“Switching is a nightmare.”</dt><dd>We move their members, memberships and credits. Members confirm in the app and their payments carry on from the day their old ones stop. It runs alongside the old system until their notice ends.</dd>
        <dt>“We get clients from Mindbody or ClassPass.”</dt><dd>Ask how many, and what each costs. Be honest: taal has no marketplace.</dd>
        <dt>“We already pay for a rota app and email marketing.”</dt><dd>taal does both, with health forms and door entry, so those subscriptions stop. Add them to what they pay now.</dd>
        <dt>“Who helps when something goes wrong?”</dt><dd>Updates, fixes and support are included for a year, then on the optional care plan.</dd>
      </dl></div>
  </div>
'''))

for i, c in enumerate(BIG):
  P.append(competitor(6 + i, c))

# 11 the rest
rows = ''.join(f'<tr><td><b>{n}</b></td><td>{p}</td><td>{w}</td><td>{t}</td></tr>' for n, p, w, t in OTHERS)
P.append(page(11, 'What they use now', f'''<p class="kick">If they use</p><h1>Anything else</h1>
  <table class="tbl rest"><tr><th>Software</th><th>What it costs</th><th>What its users say</th><th>taal’s answer</th></tr>{rows}</table>
  <p class="small after">Some companies only publish prices in US dollars or euros. Don’t convert them for a studio: ask what they actually pay.</p>'''))

# 12 fair + sources
conf = ''.join(f'<tr><td><b>{k}</b></td><td>{v}</td></tr>' for k, v in CONFIDENCE)
P.append(page(12, 'Playing it fair', f'''<h1>Playing it fair</h1>
  <div class="grid2 gap">
    <div class="rule"><h3>How to talk about them</h3>{ul(["Never run down another company. Ask questions and let the studio say what’s wrong.", "Intro offers, booking cutoffs, a cancellation window per service and rooms without clashes are strong points against ClubRight, Glofox, Mindbody and Fresha. TeamUp, Momence, Arketa, PushPress and Wodify have most of them, so lead on ownership, cost and their own app there.", "The complaints in this guide are what users have written in public reviews. Say “some owners find”, never “they always”.", "Quote a competitor’s price only from what the studio tells you, or from its own pricing page, checked that day.", "Don’t promise savings or figures. Work them out with the studio from their own numbers."])}</div>
    <div class="rule"><h3>When taal isn’t the right fit</h3>{ul(["They want the cheapest tool possible and don’t mind its branding: a £10 a month tool may suit them.", "Most of their new clients come through a marketplace.", "They have well over 2,000 active clients, or many sites: pass them to Tim for a quote."])}</div>
  </div>
  <div class="push"><h3 class="sec">Where the figures come from</h3><p class="srcp">{SOURCE_TEXT}</p>
    <table class="tbl conf"><tr><th>How sure</th><th>Prices</th></tr>{conf}</table><p class="small after">{LIMITS}</p></div>'''))

CSS = f"""
@font-face {{ font-family:'FD'; src:url('{PUB}/fonts/funnel-display.woff2'); font-weight:300 800; }}
@font-face {{ font-family:'FS'; src:url('{PUB}/fonts/funnel-sans.woff2'); font-weight:300 800; }}
@page {{ size:A4; margin:0; }}
* {{ box-sizing:border-box; }}
body {{ margin:0; font-family:'FS',sans-serif; color:#33403D; font-size:10pt; line-height:1.55; -webkit-print-color-adjust:exact; print-color-adjust:exact; }}
/* Page: header, a main area that fills the page, footer. Same frame as the overview PDF. */
.pg {{ width:210mm; height:297mm; padding:14mm 15mm 25mm; background:#F2F3EE; position:relative; overflow:hidden; page-break-after:always; display:flex; flex-direction:column; }}
header {{ display:flex; align-items:center; gap:7px; font-size:9pt; color:#55625F; border-bottom:1px solid #D3DAD3; padding-bottom:4mm; flex:none; }}
header b {{ font-family:'FD'; font-size:16pt; color:#13201E; letter-spacing:-.03em; margin-right:6px; }}
header i {{ margin-left:auto; font-style:normal; }}
header em {{ font-style:normal; margin-left:6mm; color:#13201E; }}
main {{ flex:1; display:flex; flex-direction:column; min-height:0; overflow:hidden; }}
main > * {{ flex-shrink:0; }}
.push {{ margin-top:auto !important; }}
footer {{ position:absolute; left:15mm; right:15mm; bottom:9mm; font-size:8.5pt; color:#55625F; display:flex; justify-content:space-between; border-top:1px solid #D3DAD3; padding-top:3mm; }}
/* Type */
h1 {{ font-family:'FD'; font-weight:650; color:#13201E; font-size:32pt; line-height:1; letter-spacing:-.04em; margin:8mm 0 4.5mm; }}
h1.hero {{ font-size:36pt; line-height:.98; letter-spacing:-.045em; margin-bottom:5mm; }}
.seal {{ color:#A8382B; }}
h3 {{ font-family:'FD'; font-weight:650; color:#13201E; font-size:12.5pt; line-height:1.2; letter-spacing:-.01em; margin:0 0 2.5mm; }}
h3.sec {{ margin:6mm 0 2.5mm; }}
h3.then {{ margin-top:5mm; }}
h4 {{ font-family:'FD'; font-weight:650; color:#13201E; font-size:11pt; margin:0 0 .8mm; }}
p {{ margin:0; }}
.lede {{ font-size:12pt; line-height:1.5; max-width:160mm; }}
.who {{ font-size:10.8pt; line-height:1.5; max-width:175mm; }}
.kick {{ margin:7mm 0 0; color:#0F5C57; font-weight:600; font-size:10pt; }}
.kick + h1 {{ margin-top:1.5mm; }}
.small {{ font-size:8.6pt; line-height:1.5; color:#55625F; }}
ul, ol {{ margin:0; padding-left:4.5mm; }}
li {{ margin:0 0 2mm; }}
ul li::marker {{ color:#0F5C57; }}
ol li::marker {{ color:#0F5C57; font-weight:600; }}
.grid2 {{ display:grid; grid-template-columns:1fr 1fr; gap:10mm; }}
.gap {{ margin-top:7mm; }}
/* Rhythm: a ruled line with a red beat, not a box */
.rule {{ border-top:1.5px solid #13201E; padding-top:4mm; position:relative; }}
.rule::before {{ content:''; position:absolute; left:0; top:-2.2mm; width:.9mm; height:3.6mm; border-radius:.5mm; background:#A8382B; }}
/* One green band per page at most */
.band {{ background:#0F5C57; color:#E9EFEA; border-radius:6mm; padding:5.5mm 7mm 5mm; }}
.band h3 {{ color:#fff; }}
.band ul li::marker {{ color:#A9C2B2; }}
.band li {{ margin-bottom:1.4mm; }}
.band .quote {{ font-size:11.5pt; line-height:1.5; color:#fff; }}
.band .fair {{ font-size:9pt; color:#C9D9CF; margin-top:3mm; padding-top:3mm; border-top:1px solid rgba(255,255,255,.18); }}
.band .fair b {{ color:#fff; }}
main > .band {{ margin-top:6mm; }}
.split {{ display:grid; grid-template-columns:1.55fr 1fr; gap:8mm; align-items:start; }}
.split .fair {{ margin:0; padding:0 0 0 6mm; border-top:0; border-left:1px solid rgba(255,255,255,.2); font-size:8.9pt; line-height:1.5; }}
.split .fair b {{ display:block; font-family:'FD'; font-weight:650; font-size:11pt; margin:0 0 1.5mm; }}
.cp .band li {{ font-size:9.4pt; margin-bottom:1.2mm; line-height:1.45; }}
/* Tables: open, an ink line on top, hairlines between rows */
.tbl {{ width:100%; border-collapse:collapse; border-top:1.5px solid #13201E; font-size:9.6pt; line-height:1.45; }}
.tbl th {{ text-align:left; font-size:8.4pt; color:#55625F; font-weight:600; padding:2mm 3mm 2mm 0; border-bottom:1px solid #D3DAD3; vertical-align:bottom; }}
.tbl td {{ text-align:left; padding:2mm 3mm 2mm 0; border-bottom:1px solid #D3DAD3; vertical-align:top; }}
.tbl td b {{ color:#13201E; font-weight:600; }}
.tbl.flat {{ border-top:0; font-size:9.4pt; margin-top:-1.5mm; }}
.tbl.flat td {{ padding:1.35mm 2mm 1.35mm 0; }}
.tbl.flat td:first-child {{ white-space:nowrap; padding-right:5mm; }}
.tbl.flat td:first-child {{ color:#13201E; }}
.flat + .small {{ margin-top:2.5mm; }}
.tiers td {{ padding:1.6mm 3mm 1.6mm 0; }}
.tiers td:first-child, .tiers th:first-child {{ width:30%; }} .tiers td:nth-child(2), .tiers th:nth-child(2) {{ width:38%; }}
.notes {{ margin-top:2.5mm; font-size:8.8pt; color:#55625F; line-height:1.5; }}
.notes li {{ margin-bottom:1mm; }}
.notes li::marker {{ color:#A9C2B2; }}
.cost td, .cost th {{ padding-top:3mm; padding-bottom:3mm; }}
.cost td:first-child {{ color:#13201E; }}
.cost td:nth-child(n+2), .cost th:nth-child(n+2) {{ width:18.5%; }}
.cost small {{ display:block; white-space:nowrap; font-size:7.8pt; color:#55625F; font-weight:400; margin-top:.5mm; }}
.cost .tot td {{ font-weight:700; color:#13201E; border-top:1.5px solid #13201E; border-bottom:0; }}
.small.after {{ margin-top:3.5mm; }}
.rest {{ font-size:8.1pt; line-height:1.33; }}
.rest td {{ padding:1.25mm 2.4mm 1.25mm 0; }}
.rest td:first-child {{ width:23mm; }}
/* Page 2 */
.usps {{ display:grid; grid-template-columns:1fr 1fr 1fr; gap:8mm 8mm; margin-top:7mm; }}
.usps p {{ font-size:9.6pt; line-height:1.55; }}
.phones {{ display:flex; justify-content:center; gap:10mm; }}
.ph {{ margin:0; width:37mm; }}
.ph img {{ display:block; width:100%; margin:-1mm 0 -3mm; }}
.ph figcaption {{ text-align:center; font-size:8.6pt; color:#55625F; margin-top:2.5mm; }}
/* Page 3 */
.legend {{ margin:4mm 0 7mm; display:flex; gap:6mm; }}
.cols3 {{ display:grid; grid-template-columns:1fr 1fr 1fr; gap:8mm; }}
.feat {{ list-style:none; padding:0; }}
.feat li {{ margin:0; padding:2mm 0; border-bottom:1px solid #D3DAD3; font-size:9.4pt; line-height:1.35; color:#13201E; }}
.feat li:first-child {{ padding-top:0; }}
.feat .tags {{ display:flex; gap:3mm; margin-top:1mm; }}
.tag {{ display:inline-flex; align-items:center; gap:1.3mm; font-size:7.8pt; color:#55625F; white-space:nowrap; line-height:1.2; }}
.tag::before {{ content:''; width:2.2mm; height:2.2mm; border-radius:50%; flex:none; }}
.tag.time::before {{ background:#0F5C57; }}
.tag.friction::before {{ box-shadow:inset 0 0 0 1.3px #13201E; }}
.tag.revenue::before {{ background:#A8382B; }}
.legend .tag {{ font-size:9.4pt; color:#13201E; gap:2mm; }}
.legend .tag::before {{ width:3mm; height:3mm; }}
.small-band {{ margin-top:7mm; padding:5mm 5.5mm 4.5mm; border-radius:5mm; font-size:9.2pt; }}
.small-band h3 {{ font-size:11.5pt; }}
/* Page 5: the overview's path of beats */
.steps {{ position:relative; padding-left:9mm; }}
.steps::before {{ content:''; position:absolute; left:2.2mm; top:2.5mm; bottom:4mm; width:1.5px; background:#13201E; }}
.step {{ position:relative; padding:0 0 2.2mm; margin-bottom:2.2mm; border-bottom:1px solid #D3DAD3; }}
.step:last-child {{ border-bottom:0; margin-bottom:0; padding-bottom:0; }}
.step .n {{ position:absolute; left:-9mm; top:.8mm; width:4.6mm; height:4.6mm; border-radius:50%; background:#F2F3EE; box-shadow:inset 0 0 0 1.6px #13201E; }}
.step:first-child .n {{ background:#A8382B; box-shadow:none; }}
.step:last-child .n {{ background:#0F5C57; box-shadow:none; }}
.step p {{ font-size:9.2pt; line-height:1.5; }}
.qs li {{ margin-bottom:1.8mm; }}
.obj {{ margin:0; }}
.obj dt {{ font-weight:600; color:#13201E; }}
.obj dd {{ margin:.3mm 0 1.7mm; font-size:9pt; line-height:1.45; }}
.band .grid2 ul {{ margin:0; }}
/* Competitor pages */
.cp .rule li {{ font-size:9pt; margin-bottom:1.1mm; line-height:1.42; }}
.cp .kick {{ margin-top:4mm; }} .cp h1 {{ margin-bottom:3mm; }} .cp h3.sec {{ margin:5mm 0 2mm; }} .cp .gap {{ margin-top:6mm; }}
.cp main > .band {{ margin-top:5mm; padding:5mm 6.5mm 4.5mm; }} .cp .notes {{ font-size:8.5pt; }}
.cp .rule p {{ font-size:9.2pt; }}
.ask li {{ color:#0A3F3B; }}
/* Page 12 */
.srcs {{ border-top:1.5px solid #13201E; padding-top:3mm; }}
.srcp {{ font-size:9.4pt; margin-bottom:4mm; max-width:170mm; }}
.conf {{ font-size:9.2pt; }} .conf td:first-child {{ width:28mm; white-space:nowrap; }}
.src {{ font-size:7.5pt; line-height:1.32; columns:2; column-gap:9mm; padding-left:5.5mm; color:#55625F; }}
.src li {{ margin-bottom:.35mm; break-inside:avoid; }}
.srcs .small {{ margin-top:2mm; font-size:7.5pt; }}
"""

HTML = f'<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>taal sales partner info</title><style>{CSS}</style></head><body>{"".join(P)}</body></html>'
assert len(P) == TOTAL, len(P)

async def main():
  open('/tmp/taal-partner-guide.html', 'w').write(HTML)
  async with async_playwright() as p:
    b = await p.chromium.launch()
    pg = await b.new_page()
    await pg.goto('file:///tmp/taal-partner-guide.html')
    await pg.wait_for_timeout(600)
    # Anything that spills past the footer is a layout bug: report it.
    over = await pg.evaluate("""[...document.querySelectorAll('.pg main')].map((m,i)=>m.scrollHeight>m.clientHeight+1?(i+1)+': '+(m.scrollHeight-m.clientHeight):null).filter(Boolean)""")
    print('overflow', over)
    await pg.pdf(path=OUT, format='A4', print_background=True, prefer_css_page_size=True)
    await b.close()
  print('wrote', OUT)
  # The pages as pictures, for the viewer on taal 98, the same width as the proposal's.
  for f in glob.glob(os.path.join(ROOT, 'img', 'p98', 'guide-*.jpg')): os.remove(f)
  subprocess.run(['pdftoppm', '-jpeg', '-jpegopt', 'quality=80', '-scale-to-x', '794', '-scale-to-y', '-1', OUT,
                  os.path.join(ROOT, 'img', 'p98', 'guide')], check=True)
  for f in glob.glob(os.path.join(ROOT, 'img', 'p98', 'guide-*.jpg')):   # pdftoppm pads to guide-01: drop the zero
    n = int(os.path.basename(f)[6:-4]); os.rename(f, os.path.join(ROOT, 'img', 'p98', f'guide-{n}.jpg'))
  print('wrote public/img/p98/guide-1.jpg to', f'guide-{TOTAL}.jpg')

asyncio.run(main())
