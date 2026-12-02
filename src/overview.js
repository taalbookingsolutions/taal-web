/**
 * The overview made for one studio after a call: their name and colours, what they use now and what they need, the
 * package talked about and its price, and the next step. A private page that prints as a three-page PDF
 * (taal.solutions/overview/<their journey token>), sent from the Leads tab in /admin.html.
 *
 * GET  /overview/<token>             the page (only once you've prepared it)
 * POST /api/admin/overview           save it: { email, now, needs, timing, note, order }   (Bearer ADMIN_KEY)
 * POST /api/admin/overview/send      email them the link: { email }
 * GET  /api/admin/overview?email=    what's saved, to fill the form in again
 */
import { quote, payLine, cleanOrder, gbp, PLANS } from './prices.js';
import { esc, frame, button, sendEmail, isUnsubscribed } from './mail.js';
import { journeyByToken, journeyToken, touchJourney, journeyUrl } from './journey.js';

const origin = (env) => (env.PUBLIC_URL || 'https://taal.solutions').replace(/\/$/, '');

export async function overviewRoutes(request, env, url) {
  const p = url.pathname;
  let m;
  if ((m = p.match(/^\/overview\/([a-f0-9]{32})$/)) && request.method === 'GET') {
    const j = await journeyByToken(env, m[1]);
    if (!j || !j.tailored || !(j.tailored.prepared_at || j.tailored.pdf)) return new Response('Not found', { status: 404 });
    // An overview you made yourself and uploaded takes the place of the one written from the ticks.
    if (j.tailored.pdf) {
      const got = await env.ENQUIRIES.getWithMetadata(`jdoc:${j.token}`, { type: 'arrayBuffer' });
      if (got && got.value) return new Response(got.value, { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${String(j.studio || 'taal').replace(/[^\w .-]/g, '')} overview.pdf"`, 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff' } });
    }
    if (!j.tailored.prepared_at) return new Response('Not found', { status: 404 });
    return new Response(page(j, env), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' } });
  }
  if (!p.startsWith('/api/admin/overview')) return null;
  if (!admin(request, env)) return json({ error: 'Not signed in' }, 401);
  try {
    if (p === '/api/admin/overview' && request.method === 'GET') {
      const t = await journeyToken(env, url.searchParams.get('email') || '');
      const j = t ? await journeyByToken(env, t) : null;
      return json({ tailored: (j && j.tailored) || null, url: j ? `${origin(env)}/overview/${j.token}` : '', brand: (j && j.brand) || null, studio: (j && j.studio) || '',
        rubric: { needs: NEEDS.map(([key, label, studio, solo]) => ({ key, label, studio: !!studio, solo: !!solo })), systems: SYSTEMS } });
    }
    if (p === '/api/admin/overview/pdf' && request.method === 'POST') return await uploadPdf(request, env);
    if (p === '/api/admin/overview/pdf' && request.method === 'DELETE') {
      const t = await journeyToken(env, url.searchParams.get('email') || '');
      if (!t) return json({ error: 'No such lead' }, 404);
      await env.ENQUIRIES.delete(`jdoc:${t}`);
      await touchJourney(env, { email: url.searchParams.get('email'), tailored: { pdf: null } });
      return json({ ok: true });
    }
    const b = await request.json().catch(() => ({}));
    const email = String(b.email || '').trim().toLowerCase();
    if (p === '/api/admin/overview/demo' && request.method === 'POST') {
      // A demo you changed or made by hand, in place of the one they built: their page and emails link to it.
      const slug = demoSlug(b.url);
      if (!slug) return json({ error: 'Paste the demo address, e.g. https://app.taal.solutions/?s=flow-yoga-k3x9p' }, 400);
      const app = (env.BOOKING_URL || 'https://app.taal.solutions').replace(/\/$/, '');
      const until = /^\d{4}-\d{2}-\d{2}$/.test(b.until || '') ? `${b.until}T23:59:00.000Z` : new Date(Date.now() + 30 * 86400_000).toISOString();
      await touchJourney(env, { email, demo: { member_url: `${app}/?s=${slug}`, admin_url: `${app}/admin/?s=${slug}`, expires_at: until, by_hand: true } });
      return json({ ok: true, slug });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: 'This lead has no email address.' }, 400);
    if (p === '/api/admin/overview' && request.method === 'POST') {
      const keys = NEEDS.map((n) => n[0]);
      const tailored = {
        system: SYSTEMS.includes(b.system) || b.system === 'Other' ? b.system : '',
        system_other: String(b.system_other || '').trim().slice(0, 60),
        cost: Math.max(0, Math.min(20000, Math.round(Number(b.cost) || 0))),
        picks: (Array.isArray(b.picks) ? b.picks : []).filter((k) => keys.includes(k)),
        when: TIMING[b.when] ? b.when : 'open',
        month: /^\d{4}-\d{2}$/.test(b.month || '') ? b.month : '',
        note: String(b.note || '').trim().slice(0, 1200),
        order: cleanOrder(b.order || {}),
        call_at: String(b.call_at || '').slice(0, 40),
        prepared_at: new Date().toISOString(),
      };
      const token = await touchJourney(env, { email, name: String(b.name || '').slice(0, 80), studio: String(b.studio || '').slice(0, 60), kind: String(b.kind || '').slice(0, 20), ref: String(b.ref || '').slice(0, 30), tailored });
      return json({ ok: true, url: `${origin(env)}/overview/${token}` });
    }
    if (p === '/api/admin/overview/send' && request.method === 'POST') {
      const t = await journeyToken(env, email);
      const j = t ? await journeyByToken(env, t) : null;
      if (!j || !j.tailored || !(j.tailored.prepared_at || j.tailored.pdf)) return json({ error: 'Save the overview, or upload your own, first.' }, 400);
      const link = `${origin(env)}/overview/${j.token}`;
      const first = (j.name || '').split(' ')[0] || 'there';
      const html = frame(env, `<p style="margin:0 0 16px">Hi ${esc(first)},</p>
<p style="margin:0 0 16px">Thanks for your time on the call. Here's an overview made for ${esc(j.studio || 'your studio')}: what we talked about, how your app would work and what it would cost.</p>
<p style="margin:0 0 24px">${button(link, 'Open your overview')}</p>
<p style="margin:0 0 16px">You can save it as a PDF from the page. When you're ready, reply to this email and I'll send your agreement to sign online.</p>
<p style="margin:0 0 6px"><a href="${esc(journeyUrl(env, j.token))}" style="color:#0F5C57;font-weight:600">Your taal page</a> shows where you are and what comes next.</p>
<p style="margin:24px 0 0">Tim<br><span style="color:#55625F">Founder, taal</span></p>`);
      const text = `Hi ${first},\n\nThanks for your time on the call. Here's an overview made for ${j.studio || 'your studio'}: what we talked about, how your app would work and what it would cost.\n\nYour overview: ${link}\n\nYou can save it as a PDF from the page. When you're ready, reply to this email and I'll send your agreement to sign online.\n\nYour taal page: ${journeyUrl(env, j.token)}\n\nTim\nFounder, taal`;
      // A follow-up after a call: it carries the unsubscribe link, and never goes to anyone who unsubscribed.
      if (await isUnsubscribed(env, j.email)) return json({ error: 'They unsubscribed from follow-ups, so this wasn’t sent. Share the link with them yourself if they ask for it.' }, 409);
      const sent = await sendEmail(env, { to: j.email, replyTo: env.CONTACT_EMAIL, subject: `Your overview: ${j.studio || 'taal'}`, html, text, marketing: true });
      if (!sent) return json({ error: 'The email could not be sent just now. Try again in a minute.' }, 502);
      await touchJourney(env, { email, tailored: { sent_at: new Date().toISOString() } });
      return json({ ok: true, url: link });
    }
  } catch (err) {
    return json({ error: String((err && err.message) || 'That didn’t work.').slice(0, 200) }, 400);
  }
  return json({ error: 'Not found' }, 404);
}

/** Their brand colour, darkened if it must be so white text on it is readable (WCAG AA), and a pale tint of it. */
function shades(hex) {
  let [r, g, b] = [1, 3, 5].map((i) => parseInt((/^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#0F5C57').slice(i, i + 2), 16));
  const lum = (x) => x.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (let i = 0; i < 30 && 1.05 / (lum([r, g, b]) + 0.05) < 4.7; i++) [r, g, b] = [r, g, b].map((v) => v * 0.92);
  const hx = (x) => `#${x.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const mix = (t) => hx([r, g, b].map((c) => c + (255 - c) * t));
  return { brand: hx([r, g, b]), on: '#FFFFFF', tint: mix(0.9), soft: mix(0.75) };
}

const INCLUDED = {
  studio: ['Members book classes, appointments and treatments, and check in with a QR code', 'Memberships by Direct Debit or card, with tiers, add-ons, packs, intro offers and gift cards',
    'Waitlists that fill themselves, reminders and cancellation rules for each class', 'Back office: timetable, rooms, team diaries, rota and pay, member notes and messages',
    'Reports on revenue, attendance and members at risk, and Ask, the built-in assistant', 'Your members, memberships and credits moved across, and your team trained'],
  solo: ['Clients book your free times, buy packs and pay by card', 'Your cancellation window, reminders and bookings in your phone’s calendar',
    'Health forms, private notes and workouts or treatment notes', 'Messages in the app, gift cards and your own link to share', 'Your clients and what they have left moved across'],
};

/**
 * What the overview says comes from ticks on the call, not from notes: each need ticked is a fixed line, worded for a
 * studio or for a trainer or therapist; the system they use now and what it costs give the savings; their colours and
 * name come from the demo they built.
 */
export const NEEDS = [
  ['app', 'Own app', 'Your own app, in your name, on the App Store and Google Play', 'Your own app, in your name'],
  ['site', 'Website', 'A website with your live timetable built in', null],
  ['dd', 'Direct Debit', 'Memberships by Direct Debit, with tiers and add-ons', 'Regular clients paying monthly by Direct Debit or card'],
  ['packs', 'Packs and offers', 'Class packs, intro offers and gift cards', 'Session packs, intro offers and gift cards'],
  ['appts', 'Appointments', 'Appointments and treatments alongside your classes', 'Clients booking your free times themselves'],
  ['waitlist', 'Waitlists and rules', 'Waitlists that fill themselves, and your own cancellation rules', 'Your own cancellation window, with reminders'],
  ['team', 'Rota and pay', 'Your rota, cover and pay in one place', null],
  ['checkin', 'QR check-in', 'QR check-in at the door', null],
  ['forms', 'Health forms', 'Health forms with consent, and notes only the right staff see', 'Health forms with consent, and private session notes'],
  ['move', 'Move members', 'Your members, memberships and credits moved across', 'Your clients and what they have left moved across'],
  ['cards', 'Keep payment details', "Members' payment details carried over where your provider allows", "Clients' payment details carried over where your provider allows"],
  ['costs', 'Lower costs', 'Lower running costs, with no monthly fee to us', 'Lower running costs, with no monthly fee to us'],
  ['own', 'Own their data', 'Your system and data in accounts in your own name', 'Your system and data in accounts in your own name'],
  ['reports', 'Reports', 'Clear reports on revenue, attendance and members at risk', 'A clear view of your bookings and income'],
];
export const SYSTEMS = ['Mindbody', 'Glofox', 'TeamUp', 'ClubRight', 'Arketa', 'PushPress', 'Fresha', 'Momence', 'bsport', 'Gymcatch', 'A spreadsheet or paper', 'Nothing yet'];
const TIMING = { asap: 'As soon as possible', contract: 'When your current contract ends', by: 'Live by', open: 'No fixed date yet' };
const RUNNING = { studio: 30, solo: 10 };

/** The order they talked about, from the picks they made when booking the call (e.g. "... apps ..., over 12 months, with the care plan"). */
export function orderFromPicks(text = '', kind = '') {
  const t = String(text).toLowerCase();
  return cleanOrder({ tier: ['trainer', 'therapist'].includes(kind) ? 'solo' : 'studio', apps: /\bapps?\b/.test(t), site: /website/.test(t),
    plan: /24 months/.test(t) ? '24' : /12 months/.test(t) ? '12' : 'once', care: /care plan/.test(t), founding: /showcase/.test(t) });
}

function needLines(t, solo) {
  if (Array.isArray(t.picks)) return NEEDS.filter((n) => t.picks.includes(n[0]) && (solo ? n[3] : n[2])).map((n) => (solo ? n[3] : n[2]));
  return t.needs || [];
}
function nowLine(t) {
  if (t.system === undefined) return t.now || '';
  const sys = t.system === 'Other' ? t.system_other || '' : t.system || '';
  if (!sys) return '';
  return t.cost > 0 ? `${sys}, about ${gbp(t.cost)} a month` : sys;
}
function timingLine(t) {
  if (!t.when) return t.timing || '';
  const month = t.month ? new Date(t.month + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : '';
  if (t.when === 'contract') return month ? `When your current contract ends, in ${month}` : TIMING.contract;
  if (t.when === 'by') return month ? `Live by ${month}` : TIMING.asap;
  return TIMING[t.when] || '';
}
/** What switching saves, worked out from what they pay now: only shown when it's a real saving. */
export function savings(t, q, care = false) {
  const cost = Number(t.cost) || 0;
  const run = RUNNING[q.tier] || 30;
  const monthly = cost - run;
  if (!(cost > 0) || monthly <= 0) return null;
  const payback = Math.ceil(q.total / monthly);
  // Over three years, counting the care plan for years two and three if they're taking it. Card fees are left out of
  // both sides: they pay those either way.
  const three = monthly * 36 - q.total - (care ? q.care * 24 : 0);
  if (three <= 0) return null;
  return { cost, run, monthly, payback, three, year: cost * 12, care: !!care };
}

function page(j, env) {
  const t = j.tailored;
  const q = quote(t.order);
  const solo = q.tier === 'solo';
  const c = shades(j.brand && j.brand.colour);
  const needs = needLines(t, solo), now = nowLine(t), timing = timingLine(t), save = savings(t, q, t.order && t.order.care);
  const headFont = { elegant: "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif", bold: "'Arial Black', Arial, sans-serif" }[(j.brand && j.brand.font) || ''] || "'Funnel Display', sans-serif";
  const studio = j.studio || 'Your studio';
  const when = t.call_at ? new Date(t.call_at) : new Date(t.prepared_at);
  const day = when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });
  const rows = q.lines.map((l) => `<tr><td>${esc(l.label)}</td><td>${q.months ? (l.monthly ? `${gbp(l.start)} then ${gbp(l.monthly)} a month` : gbp(l.start)) : gbp(l.once)}</td></tr>`).join('');
  const head = (n) => `<header><span class="mono">${esc(studio.slice(0, 1).toUpperCase())}</span><b>${esc(studio)}</b><i>Made for you by taal &nbsp;·&nbsp; ${n} of 3</i></header>`;
  const foot = `<footer><span>taal.solutions</span><span>Prepared for ${esc(studio)}, ${esc(day)}</span></footer>`;
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(studio)}: your overview from taal</title>
<style>
@font-face { font-family:'Funnel Display'; src:url('/fonts/funnel-display.woff2') format('woff2'); font-weight:300 800; }
@font-face { font-family:'Funnel Sans'; src:url('/fonts/funnel-sans.woff2') format('woff2'); font-weight:300 800; }
@page { size:A4; margin:0; }
* { box-sizing:border-box; }
html { background:#E3E5DE; }
body { margin:0; font-family:'Funnel Sans', system-ui, sans-serif; color:#13201E; font-size:10.5pt; line-height:1.5; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
.bar { position:sticky; top:0; z-index:2; display:flex; justify-content:center; gap:10px; padding:12px; background:#F2F3EE; border-bottom:1px solid #D3DAD3; font-size:14px; }
.bar button, .bar a { font:inherit; font-weight:600; border:0; border-radius:999px; padding:10px 18px; background:${c.brand}; color:${c.on}; cursor:pointer; text-decoration:none; }
.bar a { background:transparent; color:#0F5C57; box-shadow:inset 0 0 0 1.5px #0F5C57; }
.pg { width:210mm; height:297mm; margin:18px auto; background:#fff; position:relative; overflow:hidden; padding:16mm 16mm 20mm; display:flex; flex-direction:column; box-shadow:0 6px 24px rgb(0 0 0 / .08); }
header { display:flex; align-items:center; gap:10px; font-size:9pt; color:#55625F; padding-bottom:5mm; border-bottom:1px solid #D3DAD3; }
header b { color:#13201E; font-size:10.5pt; }
header i { margin-left:auto; font-style:normal; }
.mono { width:9mm; height:9mm; border-radius:50%; background:${c.brand}; color:${c.on}; display:grid; place-items:center; font-family:'Funnel Display', sans-serif; font-weight:650; font-size:11pt; }
footer { position:absolute; left:16mm; right:16mm; bottom:9mm; display:flex; justify-content:space-between; font-size:8.5pt; color:#55625F; border-top:1px solid #D3DAD3; padding-top:3mm; }
h1, h2, h3 { font-family:${headFont}; letter-spacing:-0.02em; margin:0; }
.cover { margin:10mm -16mm 0; padding:14mm 16mm 12mm; background:${c.brand}; color:${c.on}; }
.cover small { display:block; font-size:10pt; margin-bottom:4mm; }
.cover h1 { font-size:34pt; line-height:1; font-weight:650; }
h2 { font-size:19pt; margin:9mm 0 4mm; }
h3 { font-size:12pt; margin:0 0 2mm; }
.two { display:grid; grid-template-columns:1fr 1fr; gap:8mm; }
.box { background:${c.tint}; border-radius:5mm; padding:5mm 6mm; }
ul.t { list-style:none; margin:0; padding:0; }
ul.t li { position:relative; padding:1.6mm 0 1.6mm 7mm; border-bottom:1px solid #E7EBE6; }
ul.t li:last-child { border-bottom:0; }
ul.t li::before { content:''; position:absolute; left:0; top:3.2mm; width:3mm; height:3mm; border-radius:50%; background:${c.brand}; }
.note { margin-top:8mm; padding:6mm; border-left:3px solid ${c.brand}; background:#F7F8F4; white-space:pre-wrap; }
.note b { display:block; margin-top:3mm; }
.steps { display:grid; gap:0; }
.steps div { display:grid; grid-template-columns:9mm 1fr auto; gap:3mm; padding:2.6mm 0; border-bottom:1px solid #E7EBE6; align-items:baseline; }
.steps span { font-family:'Funnel Display', sans-serif; font-weight:650; color:${c.brand}; }
.steps em { font-style:normal; color:#55625F; font-size:9pt; }
table { width:100%; border-collapse:collapse; font-size:11pt; }
td { padding:3mm 0; border-bottom:1px solid #E7EBE6; }
td:last-child { text-align:right; font-weight:600; }
tr.tot td { border-bottom:0; font-family:'Funnel Display', sans-serif; font-size:14pt; padding-top:4mm; }
.small { font-size:9pt; color:#55625F; }
.save { display:grid; grid-template-columns:repeat(4, 1fr); border-top:2px solid ${c.brand}; margin:0 0 7mm; }
.save div { padding:3mm 3mm 0 0; }
.save div + div { padding-left:3mm; border-left:1px solid #E7EBE6; }
.save b { display:block; font-family:'Funnel Display', sans-serif; font-size:16pt;  }
.save span { font-size:8.5pt; color:#55625F; }
.next { margin-top:auto; margin-bottom:6mm; background:${c.brand}; color:${c.on}; border-radius:5mm; padding:6mm 7mm; }
.next h3 { color:${c.on}; font-size:15pt; margin-bottom:2mm; }
.next a { color:${c.on}; }
@media print { html { background:#fff; } .bar { display:none; } .pg { margin:0; box-shadow:none; page-break-after:always; } }
@media screen and (max-width:820px) { .pg { width:auto; height:auto; min-height:0; margin:12px; padding:20px 18px 60px; } .two { grid-template-columns:1fr; } .cover { margin:16px -18px 0; padding:22px 18px; } .cover h1 { font-size:30px; } footer { left:18px; right:18px; } }
</style></head><body>
<nav class="bar" aria-label="This overview"><button type="button" onclick="window.print()">Save as PDF</button><a href="/client/${esc(j.token)}">Your taal page</a></nav>
<main>

<section class="pg">${head(1)}
  <div class="cover"><small>After our call on ${esc(day)}</small><h1>Your own app,<br>made for ${esc(studio)}</h1></div>
  <h2>What we talked about</h2>
  <div class="two">
    <div class="box"><h3>What you use now</h3><p style="margin:0">${esc(now || 'Not covered on the call.')}</p>
      ${timing ? `<h3 style="margin-top:5mm">Timing</h3><p style="margin:0">${esc(timing)}</p>` : ''}</div>
    <div class="box"><h3>What you need</h3>${needs.length ? `<ul class="t">${needs.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '<p style="margin:0">Your own app, in your brand, that you own.</p>'}</div>
  </div>
  ${t.note ? `<div class="note">${esc(t.note)}<b>Tim, founder of taal</b></div>` : ''}
  ${foot}
</section>

<section class="pg">${head(2)}
  <h2>Your app</h2>
  <p style="margin:0 0 5mm;max-width:150mm">Built for ${esc(studio)}, not a template: your ${solo ? 'sessions, packs, prices and hours' : 'classes, memberships, prices, rota and pay'}, in your name, logo and colours. Your data stays in accounts in your own name, and goes with you if you ever leave.</p>
  <div class="two">
    <div><h3>What's included</h3><ul class="t">${INCLUDED[solo ? 'solo' : 'studio'].map((x) => `<li>${esc(x)}</li>`).join('')}${t.order.apps ? `<li>${solo ? 'Your own app' : 'Your own apps'} on the App Store and Google Play</li>` : ''}${t.order.site ? '<li>A website with your live timetable built in</li>' : ''}<li>12 months of updates and support from go-live</li></ul></div>
    <div><h3>How it works</h3><div class="steps">
      <div><span>1</span><b>Sign online</b><em>Day one</em></div>
      <div><span>2</span><b>Send us your details</b><em>Your first week</em></div>
      <div><span>3</span><b>Set up your accounts</b><em>Alongside</em></div>
      <div><span>4</span><b>Review your app</b><em>Within 4 weeks</em></div>
      <div><span>5</span><b>Go live on your date</b><em>When you're ready</em></div></div>
      <p class="small" style="margin-top:4mm">You'll follow every step on your taal page, with what's needed from you and what we're doing.</p></div>
  </div>
  ${foot}
</section>

<section class="pg">${head(3)}
  <h2>Your price</h2>
  <p style="margin:0 0 4mm">${esc(PLANS[q.plan])}${q.founding ? ', with the showcase studio offer: 30% off setup, in return for a short case study' : ''}.</p>
  <table>${rows}<tr class="tot"><td>${q.months ? 'In total' : 'Paid once'}</td><td>${gbp(q.total)}</td></tr></table>
  <p style="margin:3mm 0 6mm">${esc(payLine(q))}. Prices include VAT and don't change.</p>
  ${save ? `<div class="save"><div><b>${gbp(save.cost)}</b><span>a month now${now ? `, ${esc(now.split(',')[0])}` : ''}</span></div><div><b>${gbp(save.run)}</b><span>a month running costs after setup, paid to the providers</span></div><div><b>${save.payback} months</b><span>for setup to pay for itself</span></div><div><b>${gbp(save.three)}</b><span>kept over three years</span></div></div>
  <p class="small" style="margin:-4mm 0 6mm">Worked out from what you told us you pay now. Over three years it counts setup${save.care ? ' and the care plan from year two' : ''}. Card fees are left out of both, as you pay them either way.</p>` : ''}
  <div class="two">
    <div class="box"><h3>Running costs</h3><p style="margin:0">${solo ? 'Paid straight to your own providers, never to us: often free for one person, sometimes about £5 to £20 a month.' : 'About £30 a month for hosting and email, paid straight to those providers from accounts in your name.'} Card payments go through Stripe at their standard rates, taken automatically.</p></div>
    <div class="box"><h3>After year one</h3><p style="margin:0">The care plan is optional: ${gbp(q.care)} a month for updates, fixes and help, stopped any year with 30 days' notice. Without it, changes are a one-off fee, quoted first.</p></div>
  </div>
  <div class="next"><h3>Next step</h3><p style="margin:0">Reply to the email this came with, and we'll send your agreement to sign online. Your app is ready to try within about four weeks of your details.</p></div>
  ${foot}
</section>
</main>
</body></html>`;
}

/** The slug from a demo address (https://app.taal.solutions/?s=flow-yoga-k3x9p, /admin/?s=…) or the slug itself. */
export function demoSlug(v) {
  const t = String(v || '').trim();
  let slug = t;
  try { if (/^https?:/i.test(t)) slug = new URL(t).searchParams.get('s') || ''; } catch { slug = ''; }
  return /^[a-z0-9-]{3,60}$/.test(slug) ? slug : '';
}

/** Your own overview, as a PDF, in place of the generated one: { email, file } as a form. */
async function uploadPdf(request, env) {
  const form = await request.formData().catch(() => null);
  const email = String((form && form.get('email')) || '').trim().toLowerCase();
  const file = form && form.get('file');
  if (!email || !file || typeof file !== 'object' || !file.size) return json({ error: 'Choose the PDF.' }, 400);
  if (file.size > 15 * 1024 * 1024) return json({ error: 'That PDF is over 15 MB.' }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) return json({ error: 'That isn’t a PDF.' }, 400);
  const token = await touchJourney(env, { email, tailored: { pdf: { name: String(file.name || 'overview.pdf').slice(0, 120), size: file.size, at: new Date().toISOString() } } });
  await env.ENQUIRIES.put(`jdoc:${token}`, bytes, { expirationTtl: 365 * 86400, metadata: { name: String(file.name || '').slice(0, 120) } });
  return json({ ok: true, url: `${origin(env)}/overview/${token}` });
}

function admin(request, env) {
  const auth = request.headers.get('authorization') || '';
  const want = `Bearer ${env.ADMIN_KEY || ''}`;
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 16 || auth.length !== want.length) return false;
  let d = 0;
  for (let i = 0; i < auth.length; i++) d |= auth.charCodeAt(i) ^ want.charCodeAt(i);
  return d === 0;
}

function json(b, status = 200) {
  return new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
