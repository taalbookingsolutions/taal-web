/**
 * Sales partners: each has a private page at taal.solutions/partner/<token> with the studios they brought in, in
 * full, how far each has got, what each pays and when, what they've earned and been paid, and the lists of studios
 * they plan to approach. A list waits for your approval, and is checked first against everyone else's, so two
 * people never approach the same studio and nobody approaches a studio already talking to taal.
 *
 * A partner's code is the one in their link (taal.solutions/r/<code>), saved with every demo, call and agreement
 * that came through it. Commission is their rate (20% unless set) of each setup payment as it comes in; the care
 * plan isn't included.
 *
 * Partner (the token in the address is the key):
 *   GET  /api/partner/<token>          their page
 *   POST /api/partner/<token>/list     a list of studios to approach: a CSV or Excel file, or text pasted from one
 *
 * You (Bearer ADMIN_KEY):
 *   GET  /api/admin/partners           every partner, with what they've brought in
 *   POST /api/admin/partners           add one { name, email, code, rate }
 *   GET  /api/admin/partners/<code>    one in full, as they see it, with their lists
 *   POST /api/admin/partners/<code>    { action: 'update' | 'send' | 'payout' | 'decide', ... }
 *
 * Kept in CLIENTS, never deleted automatically:
 *   partner:<code>  the record   ptoken:<token>  its code   plist:<code>:<id>  a list
 * Kept for six months from approval: claim:<key>  { code, studio, at }, one per approved studio (by name and website).
 */
import { cleanRef } from './demos.js';
import { quote, gbp } from './prices.js';
import { exportAsCsv } from './xlsx.js';
import { frame, button, p, small, heading, sign, sendEmail, notify, esc } from './mail.js';
import { STAGE_LABEL } from './clients.js';

const CLAIM_DAYS = 183;
const MAX_ROWS = 300;
const MAX_LIST_BYTES = 2 * 1024 * 1024;

export async function partnerRoutes(request, env, url) {
  const path = url.pathname;
  let m;
  try {
    if ((m = path.match(/^\/api\/partner\/([a-f0-9]{32})(?:\/(list))?$/))) {
      const pt = await byToken(env, m[1]);
      if (!pt || pt.active === false) return json({ error: 'This link has stopped working. Ask taal for a new one.' }, 404);
      if (!m[2] && request.method === 'GET') return json({ partner: await partnerView(env, pt) });
      if (m[2] === 'list' && request.method === 'POST') return await uploadList(request, env, pt);
      return json({ error: 'Not found' }, 404);
    }
    if (path === '/api/admin/partners' || path.startsWith('/api/admin/partners/')) {
      if (!admin(request, env)) return json({ error: 'Not signed in' }, 401);
      if (path === '/api/admin/partners' && request.method === 'GET') return json({ partners: await listPartners(env) });
      if (path === '/api/admin/partners' && request.method === 'POST') return await addPartner(request, env);
      if ((m = path.match(/^\/api\/admin\/partners\/([a-z0-9-]+)$/))) {
        const pt = await load(env, m[1]);
        if (!pt) return json({ error: 'No such partner' }, 404);
        if (request.method === 'GET') return json({ partner: await adminView(env, pt) });
        if (request.method === 'POST') return await act(request, env, pt);
      }
      return json({ error: 'Not found' }, 404);
    }
  } catch (err) {
    if (err instanceof Reply) return err.res;
    console.error(err);
    return json({ error: 'Something went wrong. Please try again in a minute.' }, 500);
  }
  return null;
}

/* ---------- What a partner sees ---------- */

export async function partnerView(env, pt) {
  const [leads, studios] = await Promise.all([leadsFor(env, pt.code), clientsFor(env, pt.code)]);
  const rate = rateOf(pt);
  const byEmail = new Map();
  // One row per studio: their demo and call, then their agreement if they have one.
  for (const l of leads) {
    const e = norm(l.email);
    const row = byEmail.get(e) || { studio: l.studio, name: l.name, email: l.email, phone: '', kind: l.kind || '', first_at: l.created_at, demo_at: '', call_at: '', closed: false };
    if (l.studio) row.studio = l.studio;
    if (l.name && !row.name) row.name = l.name;
    if (l.phone) row.phone = l.phone;
    if (l.kind) row.kind = l.kind;
    if (l.created_at < row.first_at) row.first_at = l.created_at;
    if (l.type === 'demo') row.demo_at = row.demo_at || l.created_at;
    if (l.type === 'call') row.call_at = l.call_at || row.call_at || l.created_at;
    if (l.closed) row.closed = true;
    if (l.package) row.package = l.package;
    if (l.partner_hidden) row.hidden = true;
    byEmail.set(e, row);
  }
  for (const c of studios) {
    const e = norm(c.email);
    const row = byEmail.get(e) || { studio: c.studio, name: c.name, email: c.email, phone: '', kind: '', first_at: c.created_at, demo_at: '', call_at: '', closed: false };
    row.studio = c.studio;
    row.client = clientPart(c, rate);
    byEmail.set(e, row);
  }
  const rows = [...byEmail.values()].map((r) => (r.hidden ? { studio: r.studio, first_at: r.first_at, client: r.client, closed: r.closed, call_at: r.call_at, hidden: true } : r)).map((r) => ({ ...r, stage: stageOf(r) })).sort((a, b) => String(b.first_at).localeCompare(String(a.first_at)));
  const paid = (pt.payouts || []).reduce((t, x) => t + x.amount, 0);
  const earned = round(rows.reduce((t, r) => t + (r.client ? r.client.earned : 0), 0));
  const expected = round(rows.reduce((t, r) => t + (r.client && !r.client.ended ? r.client.commission - r.client.earned : 0), 0));
  const lists = await listsFor(env, pt.code);
  return {
    name: pt.name, first: (pt.name || '').split(' ')[0], code: pt.code, rate,
    link: `${origin(env)}/r/${pt.code}`,
    totals: { earned, paid: round(paid), owed: round(Math.max(0, earned - paid)), expected, studios: rows.length, signed: rows.filter((r) => r.client && r.client.signed).length },
    studios: rows,
    payouts: (pt.payouts || []).map(({ at, amount, note }) => ({ at, amount, note })).sort((a, b) => b.at.localeCompare(a.at)),
    lists: lists.map((l) => ({ id: l.id, at: l.at, note: l.note, status: l.status, decided_at: l.decided_at || null,
      rows: l.rows.map(({ studio, area, website, status, why }) => ({ studio, area, website, status, why: shownWhy(status, why) })) })),
    contact: env.CONTACT_EMAIL || '',
  };
}

/** The partner sees that a studio is taken, never by whom. */
function shownWhy(status, why) {
  if (!why) return '';
  if (why.kind === 'yours') return 'Already one of yours';
  if (why.kind === 'lead') return 'Already talking to taal';
  if (why.kind === 'client') return 'Already a taal client';
  if (why.kind === 'claim' || why.kind === 'asked') return 'Someone else is approaching them';
  if (why.kind === 'twice') return 'Twice in this list';
  return '';
}

function stageOf(r) {
  if (r.client) {
    if (r.client.stage === 'offered') return { key: 'offered', label: 'Agreement sent' };
    return { key: r.client.stage, label: STAGE_LABEL[r.client.stage] || r.client.stage };
  }
  if (r.closed) return { key: 'closed', label: 'Not going ahead' };
  if (r.call_at) return Date.parse(r.call_at) > Date.now() ? { key: 'call', label: 'Call booked' } : { key: 'called', label: 'Had a call' };
  return { key: 'demo', label: 'Made a demo' };
}

/** What a studio pays and when, and the partner's share of each payment. */
export function clientPart(c, rate) {
  const q = quote(c.order || {});
  const inv = (ref) => (c.invoices || []).find((i) => i.ref === ref);
  const cut = (n) => round((n * rate) / 100);
  const schedule = [];
  if (q.months) {
    const first = inv('first'), plan = inv('plan');
    const done = Math.min(q.months, (plan && plan.payments) || 0);
    schedule.push({ label: 'First payment, on signing', amount: q.start, share: cut(q.start), status: first && first.status === 'paid' ? 'paid' : c.signed ? 'due' : 'later', at: (first && first.paid_at) || '' });
    schedule.push({ label: `${q.months} monthly payments of ${gbp(q.monthly)}, from go-live`, amount: q.monthly * q.months, share: cut(q.monthly * q.months), each: q.monthly, each_share: cut(q.monthly), count: q.months, done,
      status: done >= q.months ? 'paid' : done > 0 || (plan && plan.status === 'active') ? 'paying' : 'later' });
  } else {
    const first = inv('first'), last = inv('last');
    schedule.push({ label: 'First half, on signing', amount: q.first, share: cut(q.first), status: first && first.status === 'paid' ? 'paid' : c.signed ? 'due' : 'later', at: (first && first.paid_at) || '' });
    schedule.push({ label: 'Second half, at go-live', amount: q.last, share: cut(q.last), status: last && last.status === 'paid' ? 'paid' : c.stage === 'live' ? 'due' : 'later', at: (last && last.paid_at) || '' });
  }
  const received = schedule.reduce((t, s) => t + (s.status === 'paid' ? s.amount : s.done ? s.each * s.done : 0), 0);
  return {
    stage: c.stage, signed: !!c.signed, signed_at: c.signed ? c.signed.at : null, live_at: c.live_at || null, go_live: c.go_live || '',
    plan: q.months ? `Over ${q.months} months` : 'Paid once', total: q.total, received, commission: cut(q.total), earned: cut(received),
    ended: !!c.ended, schedule,
  };
}

/* ---------- Lists of studios to approach ---------- */

async function uploadList(request, env, pt) {
  if (!(await underLimit(env, pt.code))) fail(429, "That's a lot of lists today. Try again tomorrow, or email them to us.");
  let text = '', note = '';
  const type = request.headers.get('content-type') || '';
  if (type.includes('multipart/form-data')) {
    const form = await request.formData().catch(() => fail(400, 'That file could not be read.'));
    const file = form.get('file');
    note = String(form.get('note') || '').slice(0, 500);
    if (file && typeof file === 'object' && file.size) {
      if (file.size > MAX_LIST_BYTES) fail(413, 'That file is over 2 MB. Save just the studios as a CSV and try again.');
      text = await exportAsCsv(await file.arrayBuffer(), file.name).catch(() => fail(400, 'That file could not be read. Save it as CSV or Excel and try again.'));
    } else text = String(form.get('text') || '');
  } else {
    const b = await request.json().catch(() => ({}));
    text = String(b.text || ''); note = String(b.note || '').slice(0, 500);
  }
  const rows = parseList(text);
  if (!rows.length) fail(400, "We couldn't find any studios in that. Put one studio a line, with its name first.");
  if (rows.length > MAX_ROWS) fail(400, `That's ${rows.length} studios. Send up to ${MAX_ROWS} at a time.`);
  const checked = await checkRows(env, pt.code, rows);
  const list = { id: shortId(), code: pt.code, at: new Date().toISOString(), note, status: 'waiting', rows: checked };
  await env.CLIENTS.put(`plist:${pt.code}:${list.id}`, JSON.stringify(list), { metadata: { at: list.at, status: list.status, n: checked.length } });
  const clashes = checked.filter((r) => r.why).length;
  await notify(env, `Studios to approve from ${pt.name}`, [['Partner', `${pt.name} (${pt.code})`], ['Studios', String(checked.length)], ['Already taken', clashes ? String(clashes) : 'None'], ['Note', note]],
    [`${origin(env)}/admin#partner=${pt.code}`, 'Review the list']);
  return json({ ok: true, partner: await partnerView(env, pt) });
}

/** Rows from CSV, tab-separated text pasted from Excel, or one name a line. A header row is skipped. */
export function parseList(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(',') || lines[0].includes(';') ? (lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',') : null;
  let rows = lines.map((l) => (sep ? splitLine(l, sep) : [l]));
  const head = rows[0].map((h) => h.toLowerCase());
  let col = { studio: 0, area: -1, website: -1, contact: -1 };
  if (head.some((h) => /^(studio|name|business|gym|company|club)/.test(h))) {
    const find = (re) => head.findIndex((h) => re.test(h));
    col = { studio: Math.max(0, find(/^(studio|business|gym|company|club|name)/)), area: find(/area|town|city|location|postcode|address/), website: find(/web|site|url|instagram/), contact: find(/contact|owner|person/) };
    rows = rows.slice(1);
  }
  const at = (r, i) => (i >= 0 && r[i] ? String(r[i]).trim().slice(0, 160) : '');
  return rows.map((r) => ({ studio: at(r, col.studio).slice(0, 120), area: at(r, col.area), website: at(r, col.website), contact: at(r, col.contact) })).filter((r) => r.studio);
}

function splitLine(line, sep) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** A studio's name boiled down, so "The Flow Yoga Studio Ltd" and "flow yoga" meet. */
export function nameKey(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ')
    .replace(/\b(the|ltd|limited|llp|uk|studios?|gym|club|co)\b/g, ' ').replace(/[^a-z0-9]/g, '');
}
export function siteKey(s) {
  const v = String(s || '').trim().toLowerCase();
  if (!v) return '';
  const ig = v.match(/instagram\.com\/([a-z0-9._]+)/) || v.match(/^@([a-z0-9._]+)$/);
  if (ig) return 'ig:' + ig[1];
  try { return new URL(/^https?:/.test(v) ? v : 'https://' + v).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/** Each row marked: free to approach, or why not. */
export async function checkRows(env, code, rows) {
  const [leads, studios, lists] = await Promise.all([allLeads(env), allClients(env), allWaiting(env)]);
  const leadNames = new Map(), clientNames = new Map();
  for (const l of leads) { const k = nameKey(l.studio); if (k) leadNames.set(k, l.ref || ''); }
  for (const c of studios) { const k = nameKey(c.studio); if (k) clientNames.set(k, c.ref || ''); }
  const askedBy = new Map();
  for (const l of lists) if (l.code !== code) for (const r of l.rows) if (r.status === 'waiting') { const k = nameKey(r.studio); if (k) askedBy.set(k, l.code); }
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const k = nameKey(r.studio), s = siteKey(r.website);
    let why = null;
    if (!k || seen.has(k) || (s && seen.has(s))) why = { kind: 'twice' };
    else {
      const claim = (await claimOf(env, k)) || (s ? await claimOf(env, s) : null);
      if (clientNames.has(k)) why = clientNames.get(k) === code ? { kind: 'yours' } : { kind: 'client', by: clientNames.get(k) };
      else if (leadNames.has(k)) why = leadNames.get(k) === code ? { kind: 'yours' } : { kind: 'lead', by: leadNames.get(k) };
      else if (claim) why = claim.code === code ? { kind: 'yours' } : { kind: 'claim', by: claim.code, until: claim.until };
      else if (askedBy.has(k)) why = { kind: 'asked', by: askedBy.get(k) };
    }
    if (k) seen.add(k);
    if (s) seen.add(s);
    out.push({ ...r, key: k, site: s, status: why ? 'taken' : 'waiting', why });
  }
  return out;
}

async function claimOf(env, key) {
  const raw = await env.CLIENTS.get(`claim:${key}`);
  if (!raw) return null;
  const c = JSON.parse(raw);
  return Date.parse(c.until) > Date.now() ? c : null;
}

async function claim(env, code, row) {
  const until = new Date(Date.now() + CLAIM_DAYS * 86400_000).toISOString();
  const rec = JSON.stringify({ code, studio: row.studio, at: new Date().toISOString(), until });
  for (const k of [row.key, row.site].filter(Boolean)) await env.CLIENTS.put(`claim:${k}`, rec, { expirationTtl: CLAIM_DAYS * 86400 });
}

/* ---------- You ---------- */

async function listPartners(env) {
  const keys = await listAll(env.CLIENTS, 'partner:');
  const out = [];
  for (const k of keys) {
    const pt = await load(env, k.name.slice(8));
    if (!pt) continue;
    const v = await partnerView(env, pt);
    out.push({ code: pt.code, name: pt.name, email: pt.email, rate: v.rate, active: pt.active !== false, created_at: pt.created_at, totals: v.totals,
      waiting: v.lists.filter((l) => l.status === 'waiting').length });
  }
  return out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

async function adminView(env, pt) {
  const v = await partnerView(env, pt);
  const lists = await listsFor(env, pt.code);
  return { ...v, email: pt.email, active: pt.active !== false, page_url: pageUrl(env, pt), sent_at: pt.sent_at || null,
    lists: lists.map((l) => ({ ...l, rows: l.rows.map((r) => ({ ...r, shown: shownWhy(r.status, r.why) })) })) };
}

async function addPartner(request, env) {
  const b = await request.json().catch(() => fail(400, 'Bad request'));
  const name = String(b.name || '').trim().slice(0, 80);
  const email = String(b.email || '').trim().slice(0, 200);
  const code = cleanRef(b.code || name.split(' ')[0]);
  if (!name || !email.includes('@')) fail(400, 'Give their name and email address.');
  if (!code) fail(400, 'Give them a link code: letters, numbers and hyphens, 2 to 30 long.');
  if (await load(env, code)) fail(409, `The code "${code}" is taken. Choose another.`);
  const pt = { code, name, email, rate: clampRate(b.rate), token: token(), created_at: new Date().toISOString(), payouts: [], active: true };
  await save(env, pt);
  await env.CLIENTS.put(`ptoken:${pt.token}`, code);
  return json({ ok: true, partner: await adminView(env, pt) });
}

async function act(request, env, pt) {
  const b = await request.json().catch(() => fail(400, 'Bad request'));
  if (b.action === 'update') {
    if ('name' in b) pt.name = String(b.name || pt.name).trim().slice(0, 80) || pt.name;
    if ('email' in b && String(b.email).includes('@')) pt.email = String(b.email).trim().slice(0, 200);
    if ('rate' in b) pt.rate = clampRate(b.rate);
    if ('active' in b) pt.active = b.active !== false;
  } else if (b.action === 'send') {
    const ok = await sendEmail(env, { to: pt.email, subject: 'Your taal sales partner page', replyTo: env.CONTACT_EMAIL, ...pageEmail(env, pt) });
    if (!ok) fail(502, "The email didn't send. Try again in a minute.");
    pt.sent_at = new Date().toISOString();
  } else if (b.action === 'payout') {
    const amount = Math.round(Number(b.amount) * 100) / 100;
    if (!(amount > 0) || amount > 100000) fail(400, 'Give the amount you paid them.');
    pt.payouts = [...(pt.payouts || []), { id: shortId(), at: b.at && /^\d{4}-\d\d-\d\d$/.test(b.at) ? `${b.at}T12:00:00.000Z` : new Date().toISOString(), amount, note: String(b.note || '').slice(0, 200) }];
  } else if (b.action === 'unpay') {
    pt.payouts = (pt.payouts || []).filter((x) => x.id !== b.id);
  } else if (b.action === 'decide') {
    await decide(env, pt, String(b.list || ''), b.rows || {}, String(b.reply || '').slice(0, 600));
  } else if (b.action === 'token') {
    await env.CLIENTS.delete(`ptoken:${pt.token}`);
    pt.token = token();
    await env.CLIENTS.put(`ptoken:${pt.token}`, pt.code);
  } else fail(400, 'Unknown action');
  await save(env, pt);
  return json({ ok: true, partner: await adminView(env, pt) });
}

/** Approve or decline the studios in a list: { <index>: 'approved' | 'declined' }; the rest stay waiting. */
async function decide(env, pt, id, choices, reply) {
  const key = `plist:${pt.code}:${id}`;
  const list = JSON.parse((await env.CLIENTS.get(key)) || 'null');
  if (!list) fail(404, 'No such list');
  let approved = 0, declined = 0;
  for (const [i, v] of Object.entries(choices)) {
    const r = list.rows[Number(i)];
    if (!r || r.status === 'taken' && v === 'approved' && r.why && r.why.kind !== 'asked') continue;
    if (v === 'approved' && r.status !== 'approved') {
      // Checked again now: someone may have taken it since the list came in.
      const again = (await claimOf(env, r.key)) || (r.site ? await claimOf(env, r.site) : null);
      if (again && again.code !== pt.code) { r.status = 'taken'; r.why = { kind: 'claim', by: again.code, until: again.until }; continue; }
      await claim(env, pt.code, r);
      r.status = 'approved'; approved++;
    } else if (v === 'declined') { r.status = 'declined'; declined++; }
  }
  list.status = list.rows.some((r) => r.status === 'waiting') ? 'waiting' : 'done';
  list.decided_at = new Date().toISOString();
  if (reply) list.reply = reply;
  await env.CLIENTS.put(key, JSON.stringify(list), { metadata: { at: list.at, status: list.status, n: list.rows.length } });
  if (approved || declined) {
    await sendEmail(env, { to: pt.email, subject: `Your list: ${approved} studio${approved === 1 ? '' : 's'} approved`, replyTo: env.CONTACT_EMAIL, ...decidedEmail(env, pt, list, approved, declined, reply) }).catch(() => false);
  }
}

/* ---------- Emails ---------- */

function pageEmail(env, pt) {
  const first = (pt.name || '').split(' ')[0] || 'there';
  const url = pageUrl(env, pt);
  const html = frame(env, heading('Your sales partner page')
    + p(`Hi ${esc(first)}, this is your own page for taal: the studios you've introduced and how far each has got, what they pay and when, what you've earned and been paid, and the lists of studios you plan to approach.`)
    + p(`Your link for studios is <a href="${esc(origin(env))}/r/${esc(pt.code)}" style="color:#0F5C57;font-weight:600">${esc(origin(env).replace(/^https?:\/\//, ''))}/r/${esc(pt.code)}</a>. Anything they do after opening it is counted as yours.`)
    + `<p style="margin:0 0 20px">${button(url, 'Open your page')}</p>`
    + small('The page is private to you, so keep the link to yourself. It shows the details studios gave us, to help you follow up with them.') + sign, 'Your studios, sales and payments in one place');
  return { html, text: `Hi ${first},\n\nYour own page for taal: ${url}\n\nYour link for studios: ${origin(env)}/r/${pt.code}\n\nThe page is private to you, so keep the link to yourself.\n\nTim\nFounder, taal` };
}

function decidedEmail(env, pt, list, approved, declined, reply) {
  const first = (pt.name || '').split(' ')[0] || 'there';
  const url = pageUrl(env, pt) + '#lists';
  const html = frame(env, heading(`${approved} studio${approved === 1 ? '' : 's'} approved`)
    + p(`Hi ${esc(first)}, we've been through the list you sent on ${esc(new Date(list.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' }))}. ${approved ? `You can approach ${approved === 1 ? 'that studio' : `those ${approved} studios`} now; they're kept for you for six months.` : ''}${declined ? ` ${declined} ${declined === 1 ? "wasn't" : "weren't"} approved this time.` : ''}`)
    + (reply ? p(esc(reply)) : '')
    + `<p style="margin:0 0 8px">${button(url, 'See the list')}</p>` + sign, 'Your list has been checked');
  return { html, text: `Hi ${first},\n\n${approved} approved, ${declined} not this time.${reply ? `\n\n${reply}` : ''}\n\n${url}\n\nTim\nFounder, taal` };
}

/* ---------- Storage ---------- */

async function load(env, code) {
  const raw = env.CLIENTS ? await env.CLIENTS.get(`partner:${code}`) : null;
  return raw ? JSON.parse(raw) : null;
}
async function byToken(env, t) {
  if (!env.CLIENTS) return null;
  const code = await env.CLIENTS.get(`ptoken:${t}`);
  const pt = code ? await load(env, code) : null;
  return pt && pt.token === t ? pt : null;
}
async function save(env, pt) {
  pt.updated_at = new Date().toISOString();
  await env.CLIENTS.put(`partner:${pt.code}`, JSON.stringify(pt), { metadata: { code: pt.code, name: pt.name } });
}

async function leadsFor(env, code) {
  return (await allLeads(env)).filter((l) => l.ref === code);
}
async function allLeads(env) {
  if (!env.ENQUIRIES) return [];
  return (await listAll(env.ENQUIRIES, 'lead:')).map((k) => ({ id: k.name.slice(5), ...(k.metadata || {}) }));
}
async function clientsFor(env, code) {
  const mine = (await allClients(env)).filter((c) => c.ref === code);
  const out = [];
  for (const c of mine) { const raw = await env.CLIENTS.get(`client:${c.id}`); if (raw) out.push(JSON.parse(raw)); }
  return out;
}
async function allClients(env) {
  if (!env.CLIENTS) return [];
  return (await listAll(env.CLIENTS, 'client:')).map((k) => ({ id: k.name.slice(7), ...(k.metadata || {}) }));
}
async function listsFor(env, code) {
  const keys = await listAll(env.CLIENTS, `plist:${code}:`);
  const out = [];
  for (const k of keys) { const raw = await env.CLIENTS.get(k.name); if (raw) out.push(JSON.parse(raw)); }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
async function allWaiting(env) {
  const keys = (await listAll(env.CLIENTS, 'plist:')).filter((k) => !k.metadata || k.metadata.status === 'waiting');
  const out = [];
  for (const k of keys) { const raw = await env.CLIENTS.get(k.name); if (raw) out.push(JSON.parse(raw)); }
  return out;
}
async function listAll(ns, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await ns.list({ prefix, cursor });
    out.push(...page.keys);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor && out.length < 5000);
  return out;
}

/** Ten lists a day per partner. */
async function underLimit(env, code) {
  const key = `plimit:${code}:${new Date().toISOString().slice(0, 10)}`;
  const n = Number((await env.CLIENTS.get(key)) || 0);
  if (n >= 10) return false;
  await env.CLIENTS.put(key, String(n + 1), { expirationTtl: 90000 });
  return true;
}

/* ---------- Helpers ---------- */

class Reply { constructor(res) { this.res = res; } }
function fail(status, error) { throw new Reply(json({ error }, status)); }
function json(b, status = 200) {
  return new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
function admin(request, env) {
  const auth = request.headers.get('authorization') || '';
  const want = `Bearer ${env.ADMIN_KEY || ''}`;
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 16 || auth.length !== want.length) return false;
  let d = 0;
  for (let i = 0; i < auth.length; i++) d |= auth.charCodeAt(i) ^ want.charCodeAt(i);
  return d === 0;
}
const origin = (env) => (env.PUBLIC_URL || 'https://taal.solutions').replace(/\/$/, '');
const pageUrl = (env, pt) => `${origin(env)}/partner/${pt.token}`;
const norm = (e) => String(e || '').trim().toLowerCase();
const round = (n) => Math.round(n * 100) / 100;
const rateOf = (pt) => (Number.isFinite(pt.rate) ? pt.rate : 20);
function clampRate(v) { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 50 ? Math.round(n * 10) / 10 : 20; }
function token() { return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
function shortId() { return [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 8); }
