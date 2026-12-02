"""
The taal partner guide: what taal is, how to sell it, and the software studios already use, with what it
costs and what its users most often complain about. For sales partners only, not for the website.
Prices match src/prices.js in taal-web. Competitor facts come from public pricing pages and review sites,
listed on the last page with the date they were checked. Writes public/docs/taal-partner-guide.pdf (opened from taal 98, which search engines are told to skip) and its
pages as pictures in public/img/p98/guide-N.jpg. Run: python3 tools/partner_guide.py
"""
import asyncio, os, subprocess, glob
from playwright.async_api import async_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'public'))
PUB = f'file://{ROOT}'
OUT = os.path.join(ROOT, 'docs', 'taal-partner-guide.pdf')
CHECKED = '2 December 2026'
TOTAL = 12
MARK = '<svg width="{s}" height="{s}" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="3" height="16" rx="1.5" fill="#A8382B"/><rect x="8.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/><circle cx="15.5" cy="12" r="2.1" fill="none" stroke="#13201E" stroke-width="1.6"/><rect x="19.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/></svg>'

def head(n, where):
  return f'<header>{MARK.format(s=22)}<b>taal</b><span>Partner guide</span><i>{where}<em>{n} of {TOTAL}</em></i></header>'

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
    name='Mindbody', who='The biggest name in studio software, with a consumer app where people find classes near them. Common with yoga, Pilates, barre and wellness studios, and with salons and spas.',
    tiers=[('Starter', 'From £89 a month per location', 'Not available'), ('Accelerate', 'By quote', 'Add-on, price on request'), ('Ultimate', 'By quote', 'Add-on, price on request'), ('Enterprise', 'By quote, for several sites', 'By quote')],
    notes=['Also extra: payment processing, and 20% of a new client’s first purchase when they find the studio through the Mindbody app (capped at £30).', 'UK prices beyond Starter aren’t published. For scale, Mindbody Australia publishes A$89, A$279 and A$369 a month.'],
    pains=['Total cost creeping well past the headline price once add-ons, processing and marketplace charges stack up. [1, 2]',
           'Contracts that are hard to leave, and auto-renewals. [3, 4]',
           'A dense admin screen that takes time to learn, and bugs. [1, 4]',
           'The Mindbody app shows members other studios nearby, and studios pay a fee when new clients come through it, even ones the studio brought in itself. [4, 5]',
           'Lower value for money scores than most of the market: 3.6 out of 5 on Capterra across about 3,000 reviews. [6]'],
    ask=['What does Mindbody cost you a month, all in, with processing and app fees?', 'When does your contract end, and how much notice do you have to give?', 'How many new clients really find you through the Mindbody app?'],
    taal=['No subscription: they pay once and own it, and nothing goes up each year.', 'Their own app, with only their studio in it.', 'No marketplace fee on anyone.'],
    fair='Mindbody is feature rich, and its app does bring some studios new clients. If a big share of their new clients come through it, say so honestly: taal has no marketplace.',
    move='Mindbody exports clients, memberships and history as files. Card details have to be requested separately and take time (one provider says 30 days), so ask for them early. [7, 8]'),
  dict(
    name='Glofox (ABC Glofox)', who='Boutique studio and gym software with a branded app, now part of ABC Fitness. Common with gyms, CrossFit, boutique fitness and Pilates.',
    tiers=[('Essential', '€220 a month plus tax', 'Add-on, price on request'), ('Boost', '€300 a month plus tax', 'Add-on, price on request'), ('Elite', '€515 a month plus tax', 'Included'), ('Enterprise', 'By quote', 'By quote')],
    notes=['Without the add-on, members use the Glofox app with the studio’s logo in it.', 'Glofox’s plans page now says only “from $99 a month” and quotes each studio; the euro prices are from its own 2026 price page. Payment processing is extra.'],
    pains=['Price increases without anything new to show for them, and rises without warning. [9, 10]',
           'Recurring glitches and slow fixes, mentioned in most negative reviews. [11]',
           'Support that is good at onboarding but slower afterwards. [11]',
           'Pricing reviewers say has to be negotiated hard. [12]'],
    ask=['Has your Glofox price gone up since you joined?', 'Which plan are you on, and are you paying extra for your app?', 'What has gone wrong recently, and how long did it take to fix?'],
    taal=['The branded app is a one-off £1,000, not a higher monthly plan.', 'No yearly price rises: once setup is paid, there is no fee to taal.', 'Changes they ask for in year one are included, with no waiting on a roadmap.'],
    fair='Glofox gives studios a proper branded app and many reviewers rate its support well. The case against it is cost over time and control.',
    move='Glofox brings members and payment details across when studios join it, so moving away is the same job in reverse. [8]'),
  dict(
    name='ClubRight', who='UK gym management software built by gym owners. Common with independent gyms, martial arts clubs and dance schools.',
    tiers=[('Core', '£79 a month plus VAT (£94.80)', 'ClubRight’s own app'), ('Complete', '£129 a month plus VAT (£154.80)', 'ClubRight’s own app'), ('Their own app', 'By application, extra cost not published', 'Their name on the App Store, up to 60 days to set up')],
    notes=['Members download the app called ClubRight and find their club in it, unless the studio pays for its own.', 'No contract and no setup fee. Texts are extra, from £12 a month for 200.'],
    pains=['Very well reviewed (4.8 out of 5), so expect fewer complaints. [13]',
           'Card fees: one owner paid 1.85% through ClubRight against 0.40% on their own card machines. [14]',
           'Support on weekdays only, 9am to 5pm. [15, 16]',
           'Occasional app and reporting glitches, and a first-come waiting list rather than a queue. [17]'],
    ask=['Which plan are you on, and what do you pay a month with VAT and texts?', 'Do your members use the ClubRight app, or your own?', 'Is there anything you have asked ClubRight for that never arrived?'],
    taal=['By the end of year three taal has cost less than ClubRight Complete, and every year after costs a fraction: see the money page.', 'Their own app in their name on the App Store and Google Play, included in the £1,000, not by application.', 'They own it, so it never goes up and never goes away.'],
    fair='ClubRight is good value month to month and its customers like it. Don’t knock it: sell ownership, their own app and the three-year cost.',
    move='ClubRight is a straightforward move: members, memberships and credits come across in the import.'),
  dict(
    name='Momence', who='All-in-one platform popular with yoga, Pilates, dance and creative studios, often chosen by studios leaving Mindbody.',
    tiers=[('All plans', 'By quote only', 'Extra, reported at $250 a month'), ('Light (last published)', 'Free, plus 5% of each sale', 'Extra'), ('Basic (last published)', '$20 a month, plus 1% of each sale', 'Extra'), ('Pro (last published)', '$60 a month', 'Extra')],
    notes=['Momence no longer shows prices: a studio has to take a demo. The older plans are from its Capterra listing; one UK studio said it pays about £300 a month.', 'Card processing goes through Momence, at its own rates.'],
    pains=['Fees added over time, including annual fees and charges that weren’t clear at the start. [18, 19]',
           'Changes to plan features with no notice, and pressure to upgrade. [20]',
           'Review requests sent to the studio’s clients automatically, which studios say they can’t switch off. [21]',
           'Support that struggles when something serious breaks. Rated 3.9 out of 5 on Capterra. [22]'],
    ask=['What do you pay Momence a month, and what does it take on each payment?', 'Has your bill changed since you signed?', 'Do you pay for your own app, or use Momence’s?'],
    taal=['A price on the website, not behind a sales call.', 'Payments go straight to their own Stripe account, with nothing added by taal.', 'They decide what their members are sent.'],
    fair='Momence is modern and easy for staff, and many studios like it. The case against it is unclear, rising costs.',
    move='Clients, memberships and credits come across in the import.'),
  dict(
    name='bsport', who='French studio software used by boutique studios across Europe and the UK. Common with yoga, Pilates and barre.',
    tiers=[('Start and Build', 'By quote, from about £150 a month for studios', 'Not included'), ('Engage and Elevate', 'By quote', 'Included'), ('Scale (several sites)', 'By quote', 'Included'), ('Independent coaches', 'From about £120 a month', 'Not included')],
    notes=['New studios may get a free first period and a lower starting rate, then move to the standard price.', 'Payment processing is extra.'],
    pains=['12-month contracts that are hard to get out of, even when things go wrong. [23, 24]',
           'Price increases and unclear costs. [25]',
           'Parts of the software that feel clunky to change. [23]',
           'Problems with payments and with moving data across, for some studios. [25]'],
    ask=['When does your bsport contract renew?', 'What do you pay a month, and has it gone up?', 'Which plan are you on, and is your app included?'],
    taal=['No contract to be locked into after setup: they own it.', 'One price, published.', 'Their own app comes with a one-off price, not a plan upgrade.'],
    fair='bsport looks good and its support is widely praised. The case against it is contracts and price.',
    move='Clients, memberships and credits come across in the import. Check their contract end date first.'),
]

OTHERS = [
  ('TeamUp', 'From £83 a month. Priced by active customers a month: about $119 for up to 100, rising in steps to about $309 for over 600.', 'Price grows as the studio grows. Some say it looks dated, has no weekend support and its custom app is limited. [26, 27]', 'Flat price for up to about 2,000 active clients, and their own app.'),
  ('WellnessLiving', 'Starter $69 a month (one user), Business $199, BusinessPro $349, which includes the white-label app (US prices).', 'The cheap plan is one user only, and the studio’s own app needs the top plan. [28]', 'Their app is a one-off cost, not the top plan.'),
  ('Arketa', 'Individual plans $49, $83 or $124 a month. Studio plans by quote. Branded app and website are add-ons.', 'The branded app and website sit at the top tier or cost extra. [29]', 'Everything they need, with a published price.'),
  ('PushPress', 'Free, Pro $159 or Max $229 a month. Branded app about $81 to $97 a month on top (US prices).', 'Extra modules and the branded app add to the monthly bill. [30]', 'One system, one price, their own app.'),
  ('Wodify', 'Essentials about $179 to $199 a month per location (offers from $79). Accelerate and Ultimate by quote.', 'Monthly cost per location, plus processing. [31]', 'No subscription once setup is paid.'),
  ('Gymcatch', '£10 a month plus VAT, extras £2 each. Apps included.', 'Cheap and simple, and well reviewed. [32]', 'Hard to beat on price. Sell their own brand and app, or the trainer and therapist version.'),
  ('Bookwhen', 'Free plan, then from $15 a month, priced by bookings.', 'Made for classes and events, not memberships and gyms. [33]', 'Memberships, packs, the door, staff and pay in one place.'),
  ('Fresha', '£14.95 a month alone, or £9.95 per bookable team member. 20% of a new marketplace client’s first visit (minimum £4 plus VAT).', 'Some say they are charged for clients who found them elsewhere. Built for salons. [34, 35]', 'No commission on anyone. Packs and memberships built in.'),
  ('Acuity', '$16, $27 or $49 a month on a yearly plan ($20, $34 or $61 monthly).', 'A scheduling tool. Text reminders and packages need the middle plan or above. [36]', 'The whole business in one place, with their own app.'),
  ('Trainerize', 'Pro from about $22 a month for a few clients. Studio about $248 to $275 a month per location, branded app included.', 'A coaching and workout app, not booking. Price rises with clients. [37]', 'Booking, payments and their own app; workouts and personal bests are in taal too.'),
]

SOURCES = [
  'vibefam.com: Mindbody pricing and Reddit reviews summaries (2026)', 'vibefam.com: Mindbody review 2026', 'Better Business Bureau: Mindbody customer reviews',
  'schedulingkit.com: Mindbody pros and cons; Capterra Mindbody reviews', 'Capterra: Mindbody review, 18 Nov 2026', 'Capterra: Mindbody pricing and ratings',
  'Mindbody: How to switch fitness software; Zenoti: switching from Mindbody', 'Glofox help centre: migrating from Mindbody', 'GetApp: ABC Glofox reviews',
  'Trustpilot: ABC Glofox reviews', 'Capterra: ABC Glofox review summary', 'Capterra: ABC Glofox reviews, page 8', 'Capterra UK: ClubRight and bsport listings', 'Capterra UK: ClubRight review, 13 May 2026',
  'ClubRight help centre: terms of business', 'Capterra: ClubRight reviews, page 3', 'Capterra: ClubRight reviews, page 2', 'Capterra: WellnessLiving vs Momence reviews',
  'vibefam.com: Momence pricing 2026; recess.tv: Momence vs Recess (branded app price)', 'Capterra: Momence reviews, page 2', 'Trustpilot: Momence reviews', 'Capterra: Momence reviews', 'Capterra Canada: bsport reviews',
  'Capterra South Africa: bsport review', 'GetApp: bsport reviews', 'goteamup.com/pricing; Capterra UK: TeamUp', 'Capterra: TeamUp reviews', 'wellnessliving.com/pricing',
  'PricingSaaS: Arketa', 'Capterra: PushPress pricing; Wodify blog: PushPress pricing', 'Capterra and Toolradar: Wodify pricing', 'gymcatch.com/business/pricing; Software Advice: Gymcatch reviews', 'bookwhen.com; Techbloat: Bookwhen review',
  'whito.co.uk: Fresha costs for UK salons', 'Software Advice and G2: Fresha reviews', 'Capterra and SchedulingKit: Acuity Scheduling pricing', 'G2 and Capterra: ABC Trainerize pricing',
  'mindbodyonline.com/en-gb/business/pricing (plans, branded app, marketplace fee)', 'glofox.com/price-2026 and glofox.com/plans; OfferingTree: Mindbody vs Glofox (branded app by plan)',
  'ClubRight help centre: Your branded app; App Store: ClubRight member app', 'Capterra listing for Momence (last published plans)', 'pro.bsport.io/en/pricing; bsport help centre: plans',
  'G2: TeamUp pricing tiers; Capterra Ireland: TeamUp',
]
LINKS = ('Prices from each company’s own pricing page where it publishes one: mindbodyonline.com/en-gb/business/pricing, glofox.com/price-2026, clubright.co.uk (Core and Complete, help centre), '
         'pro.bsport.io/en/pricing, momence.com (quote only) and lp.momence.com/pricing (processing), goteamup.com/pricing, gymcatch.com/business/pricing, fresha.com/pricing.')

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
      <p class="small">Paying once is half on signing and half at go-live. Founding offer: 30% off setup for the first three studios. Trainer or therapist: £950, apps +£500.</p></div>
  </div>
  <div class="rule push"><h3>Using this guide</h3><p>Find out which software a studio uses before you approach them (page 5 shows how), then read its page: Mindbody, Glofox, ClubRight, Momence and bsport on pages 6 to 10, everything else on page 11. Competitor prices and reviews were checked on {CHECKED}. They change, so check before quoting a figure. taal prices include VAT; most others add it.</p></div>'''))

# 2 why studios switch
USP = [
  ('All in one', 'Every job an owner does again and again, in one place: bookings, memberships, payments, the timetable, the rota and cover, staff pay, messages, enquiries and reports. No more moving between booking software, spreadsheets, the bank and the staff group chat.'),
  ('Made for their business', 'Designed around how they run, not a template they have to fit: their classes, memberships, prices, rules, rota and pay splits, in their name, colours and photos. Changes they ask for in year one are included, and it’s ready to try in four weeks.'),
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
club = [154.80 * 12 * y for y in (1, 2, 3)]
assert once0 == [3260, 3620, 3980] and spread0 == [3780, 4140, 4500] and round(club[2], 2) == 5572.80
cell = lambda a, b, y: g(a) if y == 0 else f'{g(a)}<small>{g(b)} with the care plan</small>'
rows = ''.join(f'<tr><td>By the end of year {y + 1}</td><td>{cell(once0[y], once[y], y)}</td><td>{cell(spread0[y], spread[y], y)}</td><td>{g(club[y])}</td></tr>' for y in range(3))
P.append(page(4, 'The money', f'''<h1>The money</h1>
  <p class="lede">In year one taal costs more than a low monthly plan. By the end of year three it costs less, whichever way they pay, and every year after that it costs a fraction, because the monthly fee stops.</p>
  <h3 class="sec">taal with its apps, against ClubRight Complete</h3>
  <table class="tbl cost"><tr><th>What they’ve paid in total</th><th>taal, paid once</th><th>taal, over 12 months</th><th>ClubRight Complete</th></tr>{rows}
    <tr class="tot"><td>Each year after</td><td>£360<small>£840 with the care plan</small></td><td>£360<small>£840 with the care plan</small></td><td>£1,857.60</td></tr></table>
  <p class="small after">taal: booking system and apps (£2,900 paid once, or £600 then £235 a month for a year), plus about £30 a month for hosting and email, plus the optional care plan at £40 a month from year two. ClubRight Complete: £129 a month plus VAT (£154.80); its members use the ClubRight app, and a studio’s own app is extra, by application. Card and Direct Debit fees are left out of both; with taal they are Stripe’s own rates on the studio’s own account. ClubRight is one of the cheapest: Mindbody, Glofox, bsport and Momence usually cost more each month, so taal catches them up sooner.</p>
  <div class="grid2 gap push">
    <div class="rule"><h3>Work it out with their own numbers</h3>{ul(["Find out what they pay a month, all in: software, app, texts, website.", "Multiply by 12, 24 and 36.", "Set it against taal’s column for the way they’d pay.", "Their own figures are always more convincing than ours."])}</div>
    <div class="rule"><h3>If setup feels like a lot</h3>{ul(["Spread it: £400 then £150 a month for a year, or £300 then £90 a month for two (booking system alone).", "Paying once is half when they sign and half when they go live.", "The website has a cost comparison they can fill in.", "Founding offer: 30% off setup for the first three studios."])}</div>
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
      <li>What does it cost you a month, all in?</li>
      <li>When does your contract end, and how much notice do you give?</li>
      <li>How many active members or clients do you have?</li>
      <li>What annoys you about it most? And your members?</li>
      <li>What takes your team the most time each week?</li></ol>
      <div class="band small-band"><h3>Then</h3>{ul(["Build their demo with them on taal.solutions, or send them the link. It takes about a minute.", "Book a call with Tim from the demo. He sends the proposal."])}</div></div>
    <div class="rule"><h3>What they’ll say</h3>
      <dl class="obj">
        <dt>“That’s a lot up front.”</dt><dd>Spread it over 12 or 24 months, then look at the money page with their own numbers.</dd>
        <dt>“What if you disappear?”</dt><dd>It runs in their own accounts, and they get the full source code and a handover document, so any developer can take over.</dd>
        <dt>“Switching is a nightmare.”</dt><dd>We move their members, memberships and credits. Members confirm in the app and their payments carry on from the day their old ones stop. It runs alongside the old system until their notice ends.</dd>
        <dt>“We get clients from Mindbody or ClassPass.”</dt><dd>Ask how many, and what each costs. Be honest: taal has no marketplace.</dd>
        <dt>“Do we need the apps?”</dt><dd>No. It works on any phone through the browser. Apps can come later.</dd>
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
  <div class="grid2 gap push"><div class="rule"><h3>Spreadsheets and WhatsApp</h3><p>Very common in small studios. Ask how long admin takes each week and how many payments they chase. taal’s demo shows the difference quickly.</p></div>
  <div class="rule"><h3>Prices in dollars or euros</h3><p>Some companies only publish prices in US dollars or euros. Don’t convert them for a studio: ask what they actually pay.</p></div></div>'''))

# 12 fair + sources
src = ''.join(f'<li>{s}</li>' for s in SOURCES)
P.append(page(12, 'Playing it fair', f'''<h1>Playing it fair</h1>
  <div class="grid2 gap">
    <div class="rule"><h3>How to talk about them</h3>{ul(["Never run down another company. Ask questions and let the studio say what’s wrong.", "The complaints in this guide are what users have written in public reviews. Say “some owners find”, never “they always”.", "Quote a competitor’s price only from what the studio tells you, or from its own pricing page, checked that day.", "Don’t promise savings or figures. Work them out with the studio from their own numbers."])}</div>
    <div class="rule"><h3>When taal isn’t the right fit</h3>{ul(["They want the cheapest tool possible and don’t mind its branding: a £10 a month tool may suit them.", "Most of their new clients come through a marketplace.", "They have well over 2,000 active clients, or many sites: pass them to Tim for a quote."])}</div>
  </div>
  <div class="push"><h3 class="sec">Sources, checked {CHECKED}</h3><div class="srcs"><ol class="src">{src}</ol><p class="small">{LINKS}</p></div></div>'''))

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
.cost td:nth-child(n+2), .cost th:nth-child(n+2) {{ width:22%; }}
.cost small {{ display:block; font-size:8.4pt; color:#55625F; font-weight:400; margin-top:.5mm; }}
.cost .tot td {{ font-weight:700; color:#13201E; border-top:1.5px solid #13201E; border-bottom:0; }}
.small.after {{ margin-top:3.5mm; }}
.rest {{ font-size:8.4pt; line-height:1.38; }}
.rest td {{ padding:1.6mm 2.6mm 1.6mm 0; }}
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
.step {{ position:relative; padding:0 0 2.6mm; margin-bottom:2.6mm; border-bottom:1px solid #D3DAD3; }}
.step:last-child {{ border-bottom:0; margin-bottom:0; padding-bottom:0; }}
.step .n {{ position:absolute; left:-9mm; top:.8mm; width:4.6mm; height:4.6mm; border-radius:50%; background:#F2F3EE; box-shadow:inset 0 0 0 1.6px #13201E; }}
.step:first-child .n {{ background:#A8382B; box-shadow:none; }}
.step:last-child .n {{ background:#0F5C57; box-shadow:none; }}
.step p {{ font-size:9.2pt; line-height:1.5; }}
.qs li {{ margin-bottom:2.2mm; }}
.obj {{ margin:0; }}
.obj dt {{ font-weight:600; color:#13201E; }}
.obj dd {{ margin:.3mm 0 2.2mm; font-size:9.2pt; line-height:1.5; }}
.band .grid2 ul {{ margin:0; }}
/* Competitor pages */
.cp .rule li {{ font-size:9.2pt; margin-bottom:1.4mm; line-height:1.45; }}
.cp .rule p {{ font-size:9.2pt; }}
.ask li {{ color:#0A3F3B; }}
/* Page 12 */
.srcs {{ border-top:1.5px solid #13201E; padding-top:3mm; }}
.src {{ font-size:7.5pt; line-height:1.32; columns:2; column-gap:9mm; padding-left:5.5mm; color:#55625F; }}
.src li {{ margin-bottom:.35mm; break-inside:avoid; }}
.srcs .small {{ margin-top:2mm; font-size:7.5pt; }}
"""

HTML = f'<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>taal partner guide</title><style>{CSS}</style></head><body>{"".join(P)}</body></html>'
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
