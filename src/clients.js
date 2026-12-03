/**
 * From signed to live: everything after a studio says yes.
 *
 * Each studio that's offered an agreement gets a private portal at taal.solutions/client/<token>:
 * they sign there, see their invoices, upload what their build needs, tick off the accounts they set
 * up, review their demo and approve it. You run it from the Clients tab on /admin.html.
 *
 * Studio (the token in the address is the key):
 *   GET    /api/client/<token>                   their portal: order, stage, brief, files, invoices
 *   GET    /api/client/<token>/agreement         the agreement, filled in, to read before signing
 *   POST   /api/client/<token>/sign              sign it: name, title, address, typed signature
 *   PUT    /api/client/<token>/brief             save one part of what they've filled in (autosave)
 *   POST   /api/client/<token>/files             upload a file (multipart: section, file)
 *   GET    /api/client/<token>/files/<fid>       see a file they uploaded
 *   DELETE /api/client/<token>/files/<fid>       remove one
 *   POST   /api/client/<token>/submit            "That's everything for now": tells you
 *   POST   /api/client/<token>/accounts          tick an account as set up
 *   POST   /api/client/<token>/approve           approve the demo for go-live
 *   POST   /api/client/<token>/request           ask for a change to the demo
 *   GET    /agreement/<token>                     the agreement as a page to print or save as PDF
 *
 * You (Bearer ADMIN_KEY):
 *   GET    /api/admin/clients                    every studio, newest first
 *   POST   /api/admin/clients                    offer an agreement (and email it)
 *   GET    /api/admin/clients/<id>               one studio in full
 *   POST   /api/admin/clients/<id>               an action: countersign, demo, review, live, note, ...
 *   GET    /api/admin/clients/<id>/files/<fid>   download one of their files
 *   POST   /api/admin/clients/<id>/import-link   a 30 minute link their own app's import fetches the member export from
 *   GET    /api/import/<token>                   that export as CSV (their app's server fetches it)
 *   POST   /api/admin/leads/<id>                 a lead's call summary note, hold, or closed
 *
 * Stripe (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET; optional): invoices go out when a studio signs and
 * when it goes live, monthly plans and the care plan are Direct Debit links, and POST /api/stripe
 * marks them paid. Without a key every invoice is listed for you to send by hand.
 *
 * Kept in the CLIENTS KV namespace, never deleted automatically:
 *   client:<id>   the record      token:<token>   its id      file:<id>:<fid>   an upload
 *   signed:<id>   the exact agreement they signed, as HTML
 */
import { callLink } from './demos.js';
import { demoSlug } from './overview.js';
import { journeyByToken, journeyToken, journeyView, touchJourney } from './journey.js';
import { messagesFor, addMessage, underLimit } from './messages.js';
import { agreementHtml, AGREEMENT_CSS, VERSION } from './agreement.js';
import { quote, gbp, payLine, PLANS, cleanOrder } from './prices.js';
import { esc, frame, button, p, small, heading, sign, steps, rows, sendEmail, notify, overviewUrl } from './mail.js';
import { exportAsCsv } from './xlsx.js';

const DAY = 86400 * 1000;
const MAX_FILE = 15 * 1024 * 1024;
const MAX_FILES = 80;
export const STAGES = ['offered', 'signed', 'building', 'review', 'approved', 'live'];
export const STAGE_LABEL = { offered: 'Agreement sent', signed: 'Signed', building: 'Building', review: 'In review', approved: 'Approved', live: 'Live' };
const SECTIONS = ['logo', 'photos', 'team', 'fonts', 'members', 'other'];
const ACCOUNTS = ['cloudflare', 'stripe', 'resend', 'domain', 'apple', 'google', 'ico'];

export async function clients(request, env, url) {
  const path = url.pathname;
  try {
    let m;
    if ((m = path.match(/^\/api\/client\/([a-f0-9]{32})(?:\/(.*))?$/))) return await portal(request, env, url, m[1], m[2] || '');
    if (path === '/api/stripe' && request.method === 'POST') return await stripeWebhook(request, env);
    if ((m = path.match(/^\/api\/import\/([a-f0-9]{32})$/)) && request.method === 'GET') return await importExport(env, m[1]);
    if (path.startsWith('/api/admin/clients') || /^\/api\/admin\/leads\/[^/]+$/.test(path)) {
      if (!admin(request, env)) return json({ error: 'Not signed in' }, 401);
      if (path === '/api/admin/clients' && request.method === 'GET') return json({ clients: await listClients(env) });
      if (path === '/api/admin/clients' && request.method === 'POST') return await offer(request, env);
      if (path === '/api/admin/clients/example' && request.method === 'POST') return await makeExample(env);
      if (path === '/api/admin/clients/example-call' && request.method === 'POST') return await makeExampleCall(env);
      if (path === '/api/admin/clients/activity' && request.method === 'GET') return json({ events: await activity(env) });
      if (path === '/api/admin/clients/needs' && request.method === 'GET') return json({ items: await needs(env) });
      if (path === '/api/admin/clients/person') return await person(request, env, url);
      if (path === '/api/admin/clients/calendar' && request.method === 'GET') return json(await calendar(env));
      if ((m = path.match(/^\/api\/admin\/clients\/([a-z0-9]+)\/files\/([a-z0-9]+)$/)) && request.method === 'DELETE') return await removeDoc(env, m[1], m[2]);
      if ((m = path.match(/^\/api\/admin\/clients\/([a-z0-9]+)\/files\/([a-z0-9]+)$/))) return await fileOut(env, m[1], m[2], true);
      if ((m = path.match(/^\/api\/admin\/clients\/([a-z0-9]+)\/docs$/)) && request.method === 'POST') return await uploadDoc(request, env, m[1]);
      if ((m = path.match(/^\/api\/admin\/clients\/([a-z0-9]+)\/import-link$/)) && request.method === 'POST') return await importLink(env, m[1]);
      if ((m = path.match(/^\/api\/admin\/clients\/([a-z0-9]+)$/))) {
        const c = await load(env, m[1]);
        if (!c) return json({ error: 'Not found' }, 404);
        if (c.example) env = quiet(env);
        if (request.method === 'GET') return json({ client: await full(env, c) });
        if (request.method === 'POST') return await act(request, env, c);
      }
      if ((m = path.match(/^\/api\/admin\/leads\/([^/]+)$/)) && request.method === 'POST') return await leadUpdate(request, env, decodeURIComponent(m[1]));
    }
  } catch (err) {
    if (err instanceof Reply) return err.res;
    console.error(err);
    return json({ error: 'Something went wrong. Please try again in a minute.' }, 500);
  }
  return null;
}

/** The printable agreement: taal.solutions/agreement/<token>. */
/** The agreement every studio signs, shown publicly with a sample order so anyone can read it before a call. */
export const SAMPLE_CLIENT = { id: 'sample', studio: 'Your studio', order: { apps: true, site: true, plan: 'once', care: false }, party: {} };

export async function agreementPage(env, token) {
  const sample = token === 'sample';
  const c = sample ? SAMPLE_CLIENT : await byToken(env, token);
  if (!c) return new Response('Not found', { status: 404 });
  const signedCopy = c.signed ? await env.CLIENTS.get(`signed:${c.id}`) : null;
  const body = (sample ? '<p class="sample-note">This is the agreement every studio signs, shown with a sample order: the booking system, your own apps and a website, paid once. Yours is filled in with your studio\'s details and the options you choose.</p>' : '')
    + (signedCopy ? withSignatures(signedCopy, c, env) : agreementHtml(c, env));
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${sample ? 'The taal studio agreement' : `Agreement: ${esc(c.studio)} and taal`}</title>
<style>@font-face { font-family:'Funnel Display'; src:url('/fonts/funnel-display.woff2') format('woff2'); font-weight:300 800; }
@font-face { font-family:'Funnel Sans'; src:url('/fonts/funnel-sans.woff2') format('woff2'); font-weight:300 800; }
body { margin:0; background:#F2F3EE; font-family:'Funnel Sans', system-ui, sans-serif; color:#13201E; }
.page { max-width:760px; margin:0 auto; padding:40px 24px 64px; }
.top { display:flex; justify-content:space-between; align-items:center; gap:16px; margin-bottom:28px; }
.top p { margin:0; color:#55625F; font-size:14px; }
.paper { background:#fff; border-radius:20px; padding:36px 34px; }
.audit { margin-top:18px; font-size:12.5px; color:#55625F; line-height:1.55; }
.sample-note { background:#F2F3EE; border-radius:12px; padding:12px 16px; margin:0 0 22px; font-size:14.5px; line-height:1.5; color:#55625F; }
button { font:inherit; font-weight:600; background:#0F5C57; color:#fff; border:0; border-radius:999px; padding:10px 18px; cursor:pointer; }
${AGREEMENT_CSS}
@media print { body { background:#fff; } .page { padding:0; } .paper { padding:0; } .noprint { display:none; } @page { margin:18mm 16mm; } }
</style></head><body><div class="page">
<div class="top"><div><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="3" height="16" rx="1.5" fill="#A8382B"/><rect x="8.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/><circle cx="15.5" cy="12" r="2.1" fill="none" stroke="#13201E" stroke-width="1.6"/><rect x="19.5" y="7" width="3" height="10" rx="1.5" fill="#0F5C57"/></svg> <b style="font-family:'Funnel Display';font-size:20px;vertical-align:4px">taal</b></div>
<button class="noprint" onclick="print()">Save as PDF or print</button></div>
<div class="paper">${body}${sample ? '' : audit(c)}</div></div></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': sample ? 'no-cache' : 'no-store', ...(sample ? {} : { 'x-robots-tag': 'noindex' }) } });
}

/* ---------- The studio's portal ---------- */

async function portal(request, env, url, token, rest) {
  const c = await byToken(env, token);
  if (c && c.example) env = quiet(env);
  const method = request.method;
  if (rest === 'messages') {
    // Their messages with you, before and after an agreement alike.
    const who = c || (await journeyByToken(env, token));
    if (!who) return json({ error: 'Not found' }, 404);
    return thread(request, env, who, c ? portalUrl(env, c) : `${origin(env)}/client/${token}`);
  }
  if (!c) {
    // Before an agreement: their demo, their call and what comes next.
    const j = rest === '' && method === 'GET' ? await journeyByToken(env, token) : null;
    if (j) return json({ client: journeyView(j, env, { call_url: callLink(env, { name: j.name, email: j.email, studio: j.studio, ref: j.ref }), overview_url: overviewUrl(env, j.kind) }) });
    return json({ error: "This link doesn't work. Check the email we sent, or reply to it and we'll send a new one." }, 404);
  }
  if (rest === '' && method === 'GET') {
    // The demo and call that came before, for the stages at the top.
    // Their journey from before the agreement (demo, call, the overview from the call): by this page's link, or by their email.
    const j = (await journeyByToken(env, c.token)) || (await journeyByToken(env, await journeyToken(env, c.email)));
    return json({ client: { ...view(c, env), brand: brandOf(c, j), journey: j ? journeyView(j, env) : null } });
  }
  if (rest === 'agreement' && method === 'GET') {
    const copy = c.signed ? await env.CLIENTS.get(`signed:${c.id}`) : null;
    return json({ html: copy ? withSignatures(copy, c, env) : agreementHtml(c, env), version: c.signed?.version || VERSION });
  }
  if (rest === 'sign' && method === 'POST') return signIt(request, env, c);
  if (rest === 'brief' && method === 'PUT') return saveBrief(request, env, c);
  if (rest === 'files' && method === 'POST') return upload(request, env, c);
  let m;
  if ((m = rest.match(/^files\/([a-z0-9]+)$/))) {
    if (method === 'GET') return fileOut(env, c.id, m[1], false);
    if (method === 'DELETE') return removeFile(env, c, m[1]);
  }
  if (rest === 'submit' && method === 'POST') return submitBrief(env, c);
  if (rest === 'accounts' && method === 'POST') return tickAccount(request, env, c);
  if (rest === 'approve' && method === 'POST') return approve(env, c);
  if (rest === 'request' && method === 'POST') return changeRequest(request, env, c);
  return json({ error: 'Not found' }, 404);
}

/** Their side of the messages: read them, or write one (you're emailed). */
async function thread(request, env, who, pageUrl) {
  if (request.method === 'GET') return json({ messages: await messagesFor(env, who.email) });
  if (request.method !== 'POST') return json({ error: 'Not found' }, 404);
  const b = await request.json().catch(() => ({}));
  const text = String(b.text || '').trim();
  if (!text) fail(400, 'Write your message first.');
  if (!(await underLimit(env, who.email))) fail(429, "That's a lot of messages today. Email us instead and we'll reply.");
  const messages = await addMessage(env, who.email, 'them', text);
  await notify(env, `Message from ${who.studio || who.name || who.email}`, [['From', `${who.name || ''} <${who.email}>`], ['Studio', who.studio], ['Message', text.slice(0, 1500)]],
    [`${origin(env)}/admin${who.id ? `#client=${who.id}` : '#leads'}`, 'Reply in admin']);
  return json({ ok: true, messages });
}

/** What the studio sees: everything except your notes and the audit details. */
function view(c, env) {
  const q = quote(c.order);
  return {
    studio: c.studio, name: c.name, email: c.email, stage: c.stage, stages: STAGES.map((s) => ({ key: s, label: STAGE_LABEL[s] })),
    order: c.order, quote: q, pay_line: payLine(q), plan_label: PLANS[q.plan],
    signed: c.signed ? { name: c.signed.name, at: c.signed.at } : null,
    countersigned: c.countersigned ? { name: c.countersigned.name, at: c.countersigned.at } : null,
    party: c.party || null,
    invoices: (c.invoices || []).map(({ kind, label, amount, url: link, status, at, terms }) => ({ kind, label, amount, url: link, status, at, terms })),
    brief: c.brief || {}, brief_submitted: c.brief_submitted || null, build_open: buildOpen(c),
    files: (c.files || []).map(({ id, section, name, type, size, label, at }) => ({ id, section, name, type, size, label, at })),
    accounts: c.accounts || {}, needs: accountsFor(c),
    demo: c.review_sent ? c.demo : null, review_sent: c.review_sent || null, approved: c.approved || null,
    requests: c.requests || [], live_at: c.live_at || null, go_live: c.go_live || '',
    contact: env.CONTACT_EMAIL || '', call_url: callLink(env, {}),
    brand: brandOf(c), example: !!c.example, schedule: scheduleOf(c),
  };
}

/**
 * Every payment in their agreement, with a date where one is known: setup on signing and at go-live, or the start
 * payment then each monthly payment from go-live; and the care plan from a year after go-live.
 * Status: paid, due (owed now), paying (a monthly plan under way), set (the Direct Debit is ready), later.
 */
export function scheduleOf(c, now = Date.now()) {
  const q = quote(c.order || {});
  const inv = (ref) => (c.invoices || []).find((i) => i.ref === ref);
  const day = (iso) => (iso ? String(iso).slice(0, 10) : '');
  const live = c.live_at ? day(c.live_at) : c.go_live || '';
  const addMonths = (d, n) => { if (!d) return ''; const x = new Date(d + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
  const dd = inv('mandate');
  const ddReady = !!(dd && dd.status === 'active');
  const rows = [];
  const first = inv('first');
  rows.push({ key: 'first', label: q.months ? 'Start payment' : 'Setup, first half', when: 'On signing', date: day(first && first.paid_at) || day(c.signed && c.signed.at), amount: q.first,
    status: first && first.status === 'paid' ? 'paid' : c.signed ? 'due' : 'later' });
  if (q.months) {
    const plan = inv('plan');
    const done = Math.min(q.months, (plan && plan.payments) || 0);
    rows.push({ key: 'plan', label: `${q.months} monthly payments`, when: 'Monthly from go-live', date: live, until: addMonths(live, q.months - 1), amount: q.monthly, each: true, count: q.months, done,
      status: done >= q.months ? 'paid' : done > 0 || (plan && plan.status === 'active') ? 'paying' : ddReady ? 'set' : 'later' });
  } else {
    const last = inv('last');
    rows.push({ key: 'last', label: 'Setup, second half', when: 'At go-live', date: day(last && last.paid_at) || live, amount: q.last,
      status: last && last.status === 'paid' ? 'paid' : c.stage === 'live' ? 'due' : ddReady ? 'set' : 'later' });
  }
  if (c.order && c.order.care) {
    const care = inv('care');
    rows.push({ key: 'care', label: 'Care plan', when: 'Monthly from a year after go-live', date: addMonths(live, 12), amount: q.care, each: true, rolling: true, done: (care && care.payments) || 0,
      status: care && (care.status === 'active' || care.payments) ? 'paying' : ddReady ? 'set' : 'later' });
  }
  const total = q.total;
  const paid = rows.reduce((t, r) => t + (r.key === 'care' ? 0 : r.each ? r.amount * (r.done || 0) : r.status === 'paid' ? r.amount : 0), 0);
  return { rows, total, paid, left: Math.max(0, total - paid), dd: ddReady };
}

/** Their colours, type and logo: from their build document, or the demo they built before signing. */
export function brandOf(c, j = null) {
  const br = (c && c.brief && c.brief.brand) || {};
  const jb = (j && j.brand) || (c && c.demo_brand) || {};
  const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? String(v).toUpperCase() : '');
  const logo = ((c && c.files) || []).find((f) => f.section === 'logo' && /^image\/(png|jpeg|webp|gif)$/.test(f.type || ''));
  return { colour: hex(br.colour) || hex(jb.colour), accent: hex(br.accent) || hex(jb.accent), font: br.font || jb.font || '', logo: logo ? logo.id : '' };
}

/** The example client: nothing it does reaches Stripe, and its emails go nowhere (src/mail.js skips example.com). */
function quiet(env) {
  return { ...env, STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '' };
}

/** The build document opens once the first payment is in (or there was nothing to pay). */
export function buildOpen(c) {
  if (!c.signed) return false;
  const first = (c.invoices || []).find((i) => i.ref === 'first');
  return !first || !(first.amount > 0) || first.status === 'paid';
}

/** The moment the first payment lands: open the build document and tell them, once. */
async function openBuild(env, c) {
  if (c.build_open_at || !buildOpen(c)) return;
  c.build_open_at = new Date().toISOString();
  log(c, 'Build document opened');
  await sendEmail(env, { to: c.email, replyTo: env.CONTACT_EMAIL, subject: `Your build document is open: ${c.studio}`, ...buildOpenEmail(env, c, portalUrl(env, c)) });
}

/** Which accounts this studio needs: store apps add Apple and Google. */
function accountsFor(c) {
  return ACCOUNTS.filter((a) => (a === 'apple' || a === 'google' ? c.order.apps : true));
}

async function signIt(request, env, c) {
  if (c.signed) fail(400, "You've already signed. Your copy is in the Agreement section.");
  const b = await request.json().catch(() => fail(400, 'Please try that again.'));
  const get = (k, max) => String(b[k] ?? '').trim().slice(0, max);
  const party = {
    legal_name: get('legal_name', 120), address: get('address', 300), company_number: get('company_number', 20),
    locations: get('locations', 300), care: b.care === true,
  };
  const s = { name: get('name', 80), title: get('title', 60), typed: get('signature', 80) };
  if (!party.legal_name) fail(400, "Add your studio's legal name: the company name, or your own name if you're a sole trader.");
  if (!party.address) fail(400, 'Add the address for the agreement.');
  if (!s.name) fail(400, 'Add your full name.');
  if (b.accept !== true) fail(400, 'Tick the box to say you agree.');
  if (norm(s.typed) !== norm(s.name)) fail(400, 'Type your full name exactly as above to sign.');

  const at = new Date().toISOString();
  c.party = party;
  c.order = { ...c.order, care: party.care };
  c.signed = {
    name: s.name, title: s.title, at, version: VERSION,
    email: c.email,
    ip: request.headers.get('cf-connecting-ip') || '',
    agent: (request.headers.get('user-agent') || '').slice(0, 200),
  };
  // The exact words they signed, and a fingerprint of them, kept for good.
  const copy = agreementHtml(c, env, party);
  c.signed.sha256 = await sha256(copy);
  await env.CLIENTS.put(`signed:${c.id}`, copy);
  c.stage = 'signed';
  log(c, `Signed by ${s.name}`);
  await invoiceAtSigning(env, c);
  await mandateAtSigning(env, c);
  await openBuild(env, c);
  await save(env, c);

  const link = portalUrl(env, c);
  await sendEmail(env, {
    to: c.email, replyTo: env.CONTACT_EMAIL,
    subject: `Welcome to taal, ${c.studio}`,
    ...welcomeEmail(env, c, link),
  });
  await notify(env, `Signed: ${c.studio}`, [
    ['Studio', `${c.studio} (${party.legal_name})`], ['Signed by', `${s.name}${s.title ? `, ${s.title}` : ''}`],
    ['Order', payLine(quote(c.order))], ['Care plan', party.care ? 'Yes' : 'No'],
    ['First invoice', firstInvoiceNote(c)],
  ], [`${origin(env)}/admin#client=${c.id}`, 'Countersign']);
  return json({ ok: true, client: view(c, env) });
}

const norm = (s) => String(s).toLowerCase().replace(/[^a-z\p{L}]/gu, '');

function firstInvoiceNote(c) {
  const inv = (c.invoices || [])[0];
  if (!inv) return '';
  return inv.status === 'manual' ? `${gbp(inv.amount)}: send it yourself (Stripe isn't connected)` : `${gbp(inv.amount)}, sent by Stripe`;
}

/* ---------- What they upload ---------- */

const BRIEF_PARTS = {
  studio: 'object', brand: 'object', classes: 'list', timetable: 'list', treatments: 'list',
  memberships: 'list', packs: 'list', team: 'list', website: 'object', members: 'object', notes: 'object',
};

const CLOSED = 'Your build document opens as soon as your first payment arrives.';

async function saveBrief(request, env, c) {
  if (!c.signed) fail(400, 'Sign the agreement first.');
  if (!buildOpen(c)) fail(400, CLOSED);
  const b = await request.json().catch(() => fail(400, 'Please try that again.'));
  const part = String(b.part || '');
  if (!BRIEF_PARTS[part]) fail(400, 'Unknown section.');
  const data = clean(b.data, 0);
  if (BRIEF_PARTS[part] === 'list' && !Array.isArray(data)) fail(400, 'Expected a list.');
  if (BRIEF_PARTS[part] === 'object' && (typeof data !== 'object' || Array.isArray(data) || data === null)) fail(400, 'Expected a section.');
  if (JSON.stringify(data).length > 60000) fail(400, "That section is too long to save. Split long copy into a file under 'Anything else'.");
  c.brief = { ...(c.brief || {}), [part]: data };
  c.brief_saved = new Date().toISOString();
  if (c.stage === 'signed') c.stage = 'building';
  await save(env, c);
  await firstUploadNote(env, c);
  return json({ ok: true, saved: c.brief_saved });
}

/** Strings trimmed and capped, objects and lists kept shallow, nothing else. */
function clean(v, depth) {
  if (depth > 3) return null;
  if (typeof v === 'string') return v.slice(0, 8000);
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.slice(0, 200).map((x) => clean(x, depth + 1));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).slice(0, 40).map(([k, x]) => [String(k).slice(0, 40), clean(x, depth + 1)]));
  return null;
}

async function upload(request, env, c) {
  if (!c.signed) fail(400, 'Sign the agreement first.');
  if (!buildOpen(c)) fail(400, CLOSED);
  const form = await request.formData().catch(() => fail(400, 'Please try that again.'));
  const section = SECTIONS.includes(String(form.get('section'))) ? String(form.get('section')) : 'other';
  const file = form.get('file');
  if (!file || typeof file !== 'object' || !file.size) fail(400, 'Choose a file.');
  if (file.size > MAX_FILE) fail(400, `${file.name} is over 15 MB. Make it smaller, or send a link to it under "Anything else".`);
  if ((c.files || []).length >= MAX_FILES) fail(400, "That's the most files we can take here. Send the rest as a link under \"Anything else\".");
  const okType = section === 'members'
    ? /\.(csv|xlsx|xls|txt|json)$/i.test(file.name)
    : section === 'fonts' ? /\.(otf|ttf|woff2?|zip)$/i.test(file.name)
      : section === 'other' ? true : /^image\/(png|jpeg|webp|svg\+xml|gif|heic|heif)$/.test(file.type || '') || /\.(heic|heif)$/i.test(file.name);
  if (!okType) fail(400, section === 'members' ? 'Member exports can be CSV or Excel.' : section === 'fonts' ? 'Fonts can be OTF, TTF, WOFF or a ZIP.' : 'Photos and logos can be PNG, JPG, WebP, SVG or HEIC.');
  const fid = token().slice(0, 12);
  const meta = { id: fid, section, name: String(file.name).slice(0, 120), type: file.type || 'application/octet-stream', size: file.size, at: new Date().toISOString() };
  await env.CLIENTS.put(`file:${c.id}:${fid}`, await file.arrayBuffer(), { metadata: meta });
  // One logo: a new one replaces the old.
  if (section === 'logo') for (const f of (c.files || []).filter((x) => x.section === 'logo')) await env.CLIENTS.delete(`file:${c.id}:${f.id}`);
  c.files = [...(c.files || []).filter((x) => !(section === 'logo' && x.section === 'logo')), meta];
  if (c.stage === 'signed') c.stage = 'building';
  await save(env, c);
  await firstUploadNote(env, c);
  return json({ ok: true, file: { id: fid, section, name: meta.name, type: meta.type, size: meta.size } });
}

async function removeFile(env, c, fid) {
  if ((c.files || []).some((f) => f.id === fid && f.section === 'docs')) fail(403, 'That document is from us: ask us if it needs changing.');
  if (c.stage === 'live') fail(400, "You're live: email us to change anything now.");
  c.files = (c.files || []).filter((f) => f.id !== fid);
  await env.CLIENTS.delete(`file:${c.id}:${fid}`);
  await save(env, c);
  return json({ ok: true });
}

async function fileOut(env, id, fid, download) {
  const got = await env.CLIENTS.getWithMetadata(`file:${id}:${fid}`, { type: 'arrayBuffer' });
  if (!got || !got.value) return json({ error: 'Not found' }, 404);
  const m = got.metadata || {};
  // Their own files only show inline when they're pictures; everything else downloads.
  const inline = !download && /^image\/(png|jpeg|webp|gif)$/.test(m.type || '');
  return new Response(got.value, { headers: {
    'content-type': inline ? m.type : 'application/octet-stream',
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${String(m.name || 'file').replace(/["\\\r\n]/g, '')}"`,
    'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff',
  } });
}

/**
 * Moving their members: their own app's import screen opens with the export from the build document already
 * loaded. The link lasts 30 minutes and is fetched by their app's server, so the file goes nowhere else.
 */
async function importLink(env, id) {
  const c = await load(env, id);
  if (!c) return json({ error: 'Not found' }, 404);
  if (!c.app_url) fail(400, 'Add the address of their back office first.');
  const f = (c.files || []).filter((x) => x.section === 'members').at(-1);
  if (!f) fail(400, "They haven't uploaded a member export yet.");
  const t = token();
  await env.CLIENTS.put(`import:${t}`, JSON.stringify({ id: c.id, fid: f.id }), { expirationTtl: 1800 });
  log(c, `Import link made for ${f.name}`);
  await save(env, c);
  const from = `${origin(env)}/api/import/${t}`;
  return json({ url: `${c.app_url.replace(/#.*$/, '')}#data?from=${encodeURIComponent(from)}`, file: f.name });
}

async function importExport(env, t) {
  const ref = JSON.parse((await env.CLIENTS.get(`import:${t}`)) || 'null');
  if (!ref) return json({ error: 'This link has run out. Make a new one from the client page.' }, 404);
  const got = await env.CLIENTS.getWithMetadata(`file:${ref.id}:${ref.fid}`, { type: 'arrayBuffer' });
  if (!got?.value) return json({ error: 'The export is no longer there.' }, 404);
  let csv;
  try { csv = await exportAsCsv(got.value, got.metadata?.name || ''); } catch (e) { return json({ error: String(e.message || e) }, 422); }
  return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' } });
}

/** The first upload of the day tells you something's arriving; later ones don't. */
async function firstUploadNote(env, c) {
  const today = new Date().toISOString().slice(0, 10);
  if (c.upload_note_day === today) return;
  c.upload_note_day = today;
  await save(env, c);
  await notify(env, `${c.studio} is filling in their details`, [['Studio', c.studio], ['So far', briefSummary(c)]], [`${origin(env)}/admin#client=${c.id}`, 'Open in admin']);
}

/** What's still missing before the demo can be built, in their words. */
export function missing(c) {
  const b = c.brief || {}, f = c.files || [];
  const has = (s) => f.some((x) => x.section === s);
  const list = (k) => (Array.isArray(b[k]) ? b[k].filter((x) => x && Object.values(x).some((v) => String(v ?? '').trim())) : []);
  const out = [];
  if (!has('logo')) out.push('Your logo');
  if (!b.brand?.colour) out.push('Your main colour');
  if (f.filter((x) => x.section === 'photos').length < 3) out.push('At least three photos');
  if (!b.studio?.about) out.push('A few lines about your studio');
  if (!b.studio?.address) out.push('Your address');
  if (!list('classes').length && !list('treatments').length) out.push('Your classes or treatments');
  if (list('classes').length && !list('timetable').length) out.push('Your timetable');
  if (!list('memberships').length && !list('packs').length && !list('treatments').some((t) => t.price)) out.push('Your prices');
  if (!list('team').length) out.push('Your team');
  if (!has('members') && !b.members?.none) out.push('Your member export (or tick that you have none)');
  return out;
}

function briefSummary(c) {
  const b = c.brief || {}, f = c.files || [];
  const n = (k) => (Array.isArray(b[k]) ? b[k].length : 0);
  return [`${n('classes')} classes`, `${n('timetable')} timetable slots`, `${n('treatments')} treatments`, `${n('memberships') + n('packs')} prices`, `${n('team')} team`, `${f.length} files`].join(', ');
}

async function submitBrief(env, c) {
  if (!c.signed) fail(400, 'Sign the agreement first.');
  if (!buildOpen(c)) fail(400, CLOSED);
  const gaps = missing(c);
  c.brief_submitted = new Date().toISOString();
  if (c.stage === 'signed') c.stage = 'building';
  log(c, gaps.length ? `Sent their details, still missing: ${gaps.join(', ')}` : 'Sent all their details');
  // Their app builds itself from what they sent; you check it, then send it for review.
  let built = '';
  try { const made = await buildDemo(env, c); built = made.slug; log(c, `Demo built automatically: ${made.slug}`); } catch (e) { built = ''; log(c, `Automatic build failed: ${String(e.message || e).slice(0, 120)}`); }
  await save(env, c);
  await notify(env, gaps.length ? `${c.studio} sent their details (some missing)` : `${c.studio} sent everything`, [
    ['Studio', c.studio], ['What came in', briefSummary(c)], ['Still missing', gaps.join(', ')],
    ['Their app', built && c.demo ? `Built: ${c.demo.member_url} (back office ${c.demo.admin_url}). Check it, then send it for review.` : 'Not built automatically: build it from admin.'],
  ], [`${origin(env)}/admin#client=${c.id}`, built ? 'Check and send for review' : 'Build their demo']);
  return json({ ok: true, missing: gaps, client: view(c, env) });
}

async function tickAccount(request, env, c) {
  const b = await request.json().catch(() => fail(400, 'Please try that again.'));
  const k = String(b.account || '');
  if (!ACCOUNTS.includes(k)) fail(400, 'Unknown account.');
  c.accounts = { ...(c.accounts || {}), [k]: b.done === true ? new Date().toISOString() : null };
  if (b.done === true) log(c, `Set up their ${k} account`);
  await save(env, c);
  if (b.done === true) {
    const left = accountsFor(c).filter((a) => !c.accounts[a]);
    await notify(env, `${c.studio} set up ${ACCOUNT_NAMES[k]}`, [['Studio', c.studio], ['Still to do', left.map((a) => ACCOUNT_NAMES[a]).join(', ') || 'None: all accounts ready']]);
  }
  return json({ ok: true, accounts: c.accounts });
}

export const ACCOUNT_NAMES = { cloudflare: 'Cloudflare', stripe: 'Stripe', resend: 'Resend', domain: 'their domain', apple: 'Apple Developer', google: 'Google Play', ico: 'the ICO fee' };

async function approve(env, c) {
  if (!c.review_sent) fail(400, "There's nothing to approve yet.");
  if (c.approved) return json({ ok: true, client: view(c, env) });
  c.approved = { at: new Date().toISOString() };
  c.stage = 'approved';
  log(c, 'Approved the demo');
  await save(env, c);
  await sendEmail(env, { to: c.email, replyTo: env.CONTACT_EMAIL, subject: `Approved: next, ${c.studio} goes live`, ...approvedEmail(env, c) });
  await notify(env, `Approved: ${c.studio}`, [['Studio', c.studio], ['Accounts ready', accountsFor(c).filter((a) => c.accounts?.[a]).map((a) => ACCOUNT_NAMES[a]).join(', ') || 'None yet'], ['Next', 'Connect their accounts and set the go-live date']], [`${origin(env)}/admin#client=${c.id}`, 'Open in admin']);
  return json({ ok: true, client: view(c, env) });
}

async function changeRequest(request, env, c) {
  const b = await request.json().catch(() => fail(400, 'Please try that again.'));
  const text = String(b.text || '').trim().slice(0, 3000);
  if (!text) fail(400, 'Write what you would like changed.');
  c.requests = [...(c.requests || []), { text, at: new Date().toISOString() }].slice(-50);
  log(c, 'Asked for a change');
  await save(env, c);
  await notify(env, `Change request: ${c.studio}`, [['Studio', c.studio], ['They asked', text]], [`${origin(env)}/admin#client=${c.id}`, 'Open in admin']);
  return json({ ok: true, requests: c.requests });
}

/* ---------- Your side ---------- */

async function offer(request, env) {
  const b = await request.json().catch(() => fail(400, 'Bad request'));
  const get = (k, max) => String(b[k] ?? '').trim().slice(0, max);
  const c = {
    id: token().slice(0, 16), token: token(), created_at: new Date().toISOString(), stage: 'offered',
    studio: get('studio', 80), name: get('name', 80), email: get('email', 200).toLowerCase(), phone: get('phone', 30),
    ref: get('ref', 30), lead_id: get('lead_id', 100), kind: get('kind', 20),
    order: cleanOrder(b),
    notes: get('notes', 3000), log: [],
  };
  if (!c.studio) fail(400, 'Add the studio name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email)) fail(400, 'Check the email address.');
  // Someone who built a demo or booked a call already has their page: the agreement carries on at the same link.
  const jt = await journeyToken(env, c.email);
  if (jt && !(await env.CLIENTS.get(`token:${jt}`))) {
    c.token = jt;
    const j = await journeyByToken(env, jt);
    if (j && j.brand) c.demo_brand = j.brand;
  }
  log(c, `Agreement offered: ${payLine(quote(c.order))}`);
  await env.CLIENTS.put(`token:${c.token}`, c.id);
  await save(env, c);
  let emailed = false;
  if (b.send !== false) emailed = await sendAgreement(env, c);
  return json({ ok: true, client: await full(env, c), emailed });
}

async function sendAgreement(env, c) {
  const ok = await sendEmail(env, { to: c.email, replyTo: env.CONTACT_EMAIL, subject: `Your taal agreement for ${c.studio}`, ...agreementEmail(env, c, portalUrl(env, c)) });
  if (ok) { c.agreement_sent = new Date().toISOString(); log(c, 'Agreement emailed'); await save(env, c); }
  return ok;
}

async function act(request, env, c) {
  const b = await request.json().catch(() => fail(400, 'Bad request'));
  const what = String(b.do || '');
  const done = async (msg) => { if (msg) log(c, msg); await save(env, c); return json({ ok: true, client: await full(env, c) }); };

  if (what === 'resend') { if (!(await sendAgreement(env, c))) fail(502, 'The email did not send. Check Resend.'); return done(); }
  if (what === 'countersign') {
    if (!c.signed) fail(400, "They haven't signed yet.");
    if (c.countersigned) return done();
    c.countersigned = { name: String(b.name || env.SIGNER_NAME || 'Tim Allan').slice(0, 80), title: String(b.title || 'Founder').slice(0, 60), at: new Date().toISOString() };
    await sendEmail(env, { to: c.email, replyTo: env.CONTACT_EMAIL, subject: `Your signed agreement with taal`, ...countersignedEmail(env, c) });
    return done('Countersigned');
  }
  if (what === 'order') {
    if (c.signed) fail(400, 'They have signed: the order is fixed now. Agree any change in writing.');
    c.order = cleanOrder(b);
    return done(`Order changed: ${payLine(quote(c.order))}`);
  }
  if (what === 'quote') {
    // A price for a changed order, without saving it.
    const o = cleanOrder(b);
    return json({ ok: true, quote: quote(o), pay_line: payLine(quote(o)), schedule: scheduleOf({ ...c, order: o }) });
  }
  if (what === 'plan_payment') {
    // A monthly payment that came in by hand (Stripe not connected, or paid another way).
    const ref = b.ref === 'care' ? 'care' : 'plan';
    const q = quote(c.order);
    let inv = (c.invoices || []).find((i) => i.ref === ref);
    if (!inv) {
      if (ref === 'plan' && !q.months) fail(400, 'They pay once: there are no monthly payments.');
      if (ref === 'care' && !c.order.care) fail(400, 'They have no care plan.');
      inv = { ref, kind: 'monthly', label: ref === 'plan' ? `${gbp(q.monthly)} a month for ${q.months} months` : `Care plan, ${gbp(q.care)} a month`, amount: ref === 'plan' ? q.monthly : q.care, months: ref === 'plan' ? q.months : undefined, status: 'manual', at: new Date().toISOString() };
      c.invoices = [...(c.invoices || []), inv];
    }
    const n = Math.max(-1, Math.min(1, Number(b.n) || 1));
    inv.payments = Math.max(0, Math.min(ref === 'plan' ? q.months : 600, (inv.payments || 0) + n));
    return done(n > 0 ? `${inv.label}: payment ${inv.payments} recorded by hand` : `${inv.label}: a payment taken off (now ${inv.payments})`);
  }
  if (what === 'requests_done') {
    // Changes they asked for, done: marked on their page, and one email listing them, with a line from you.
    const ats = new Set((Array.isArray(b.ats) ? b.ats : []).map(String));
    const finished = (c.requests || []).filter((r) => ats.has(r.at) && !r.done_at);
    if (!finished.length) fail(400, 'Tick the changes that are done.');
    const at = new Date().toISOString();
    const reply = String(b.reply || '').trim().slice(0, 1500);
    for (const r of finished) { r.done_at = at; if (reply) r.reply = reply; }
    if (b.tell !== false) await sendEmail(env, { to: c.email, replyTo: env.CONTACT_EMAIL, subject: finished.length === 1 ? `Done: your change to ${c.studio}` : `Done: ${finished.length} changes to ${c.studio}`, ...changesDoneEmail(env, c, finished, reply) });
    return done(`${finished.length} change${finished.length === 1 ? '' : 's'} marked done${b.tell !== false ? ' and emailed' : ''}`);
  }
  if (what === 'request_reopen') {
    const r = (c.requests || []).find((x) => x.at === String(b.at));
    if (!r) fail(404, 'No such request');
    delete r.done_at; delete r.reply;
    return done('Change reopened');
  }
  /* By hand, for anything agreed outside the portal: by email, on a call or on paper. */
  if (what === 'signed_offline') {
    if (c.signed) fail(400, 'They have signed already.');
    const name = String(b.name || c.name || '').trim().slice(0, 80);
    if (!name) fail(400, 'Give the name of the person who signed.');
    const at = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? `${b.date}T12:00:00.000Z` : new Date().toISOString();
    c.party = { legal_name: String(b.legal_name || c.party?.legal_name || c.studio).slice(0, 120), address: String(b.address || c.party?.address || '').slice(0, 300), company_number: '', locations: '', care: !!c.order.care, ...(c.party || {}) };
    c.signed = { name, title: String(b.title || '').slice(0, 60), at, version: VERSION, email: c.email, ip: '', method: 'outside the portal', agent: '' };
    await env.CLIENTS.put(`signed:${c.id}`, agreementHtml(c, env, c.party));
    c.stage = 'signed';
    await invoiceAtSigning(env, c);
    await mandateAtSigning(env, c);
    await openBuild(env, c);
    return done(`Marked signed by ${name} (outside the portal)`);
  }
  if (what === 'details_received') { c.brief_submitted = new Date().toISOString(); if (c.stage === 'signed') c.stage = 'building'; return done('Their details marked as received'); }
  if (what === 'accounts') {
    const acc = b.accounts || {};
    c.accounts = { ...(c.accounts || {}) };
    for (const a of ACCOUNTS) if (a in acc) c.accounts[a] = acc[a] === true;
    return done('Accounts updated');
  }
  if (what === 'approved_offline') {
    if (!c.demo) fail(400, 'Set their demo first.');
    c.review_sent = c.review_sent || new Date().toISOString();
    c.approved = { at: new Date().toISOString(), how: String(b.how || 'by email').slice(0, 80) };
    c.stage = 'approved';
    return done(`Marked approved (${c.approved.how})`);
  }
  if (what === 'note') { c.notes = String(b.notes || '').slice(0, 5000); return done(); }
  if (what === 'go_live') { c.go_live = String(b.date || '').slice(0, 10); return done(c.go_live ? `Go-live date set: ${c.go_live}` : ''); }
  if (what === 'app_url') {
    const u = String(b.url || '').trim();
    if (u && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(u)) fail(400, 'Use the full address of their back office, starting https://');
    c.app_url = u;
    return done(u ? `Back office address set: ${u}` : '');
  }
  if (what === 'demo') {
    const made = await buildDemo(env, c);
    return done(`Demo built from their details: ${made.slug}`);
  }
  if (what === 'demo_link') {
    // A demo you made or changed by hand: point the review at it.
    const slug = demoSlug(b.slug || b.url);
    if (!slug) fail(400, 'Paste the demo address, e.g. https://app.taal.solutions/?s=flow-yoga-k3x9p');
    const app = (env.BOOKING_URL || '').replace(/\/$/, '');
    c.demo = { slug, member_url: `${app}/?s=${slug}`, admin_url: `${app}/admin/?s=${slug}`, at: new Date().toISOString() };
    return done(`Demo set to ${slug}`);
  }
  if (what === 'review') {
    if (!c.demo) fail(400, 'Build their demo first.');
    c.review_sent = new Date().toISOString();
    c.review_round = (c.review_round || 0) + 1;
    c.approved = null;
    c.stage = 'review';
    const ok = await sendEmail(env, { to: c.email, replyTo: env.CONTACT_EMAIL, subject: c.review_round > 1 ? `Your changes are in: ${c.studio}` : `Your ${c.studio} app is ready to review`, ...reviewEmail(env, c) });
    return done(`Review link sent${ok ? '' : ' (email failed)'}`);
  }
  if (what === 'live') {
    if (c.stage === 'live') return done();
    c.stage = 'live';
    c.live_at = new Date().toISOString();
    await invoiceAtLive(env, c);
    await sendEmail(env, { to: c.email, replyTo: env.CONTACT_EMAIL, subject: `${c.studio} is live`, ...liveEmail(env, c) });
    return done('Live');
  }
  if (what === 'stage') { if (!STAGES.includes(b.stage)) fail(400, 'Unknown stage'); c.stage = b.stage; return done(`Stage set to ${STAGE_LABEL[b.stage]}`); }
  if (what === 'paid') {
    const inv = (c.invoices || []).find((i) => i.ref === b.ref);
    if (!inv) fail(404, 'No such invoice');
    inv.status = 'paid'; inv.paid_at = new Date().toISOString();
    await openBuild(env, c);
    return done(`${inv.label} marked paid`);
  }
  if (what === 'care_link') {
    const link = await careLink(env, c);
    if (!link) fail(503, 'Stripe is not connected: set up the care plan Direct Debit by hand.');
    return done('Care plan Direct Debit link made');
  }
  fail(400, 'Unknown action');
}

/** Build their app from everything in the build document. Run when they send it, and again from admin after changes. */
async function buildDemo(env, c) {
  if (!env.BOOKING || typeof env.BOOKING.createFromBrief !== 'function') fail(503, 'The booking app is not connected here.');
  const brief = await demoBrief(env, c);
  let made;
  try { made = await env.BOOKING.createFromBrief(brief); } catch (e) { console.error('brief demo', e); made = null; }
  if (!made || !made.ok) fail(400, (made && made.error) || 'The demo could not be built. Try again in a minute.');
  const app = (env.BOOKING_URL || '').replace(/\/$/, '');
  c.demo = { slug: made.slug, member_url: `${app}/?s=${made.slug}`, admin_url: `${app}/admin/?s=${made.slug}`, at: new Date().toISOString(), expires_at: made.expires_at };
  if (c.stage === 'signed' || c.stage === 'offered') c.stage = 'building';
  return made;
}

/** Their details as the booking app's demo maker wants them, with the pictures attached. */
async function demoBrief(env, c) {
  const b = c.brief || {};
  const pick = async (section, n) => {
    const out = [];
    for (const f of (c.files || []).filter((x) => x.section === section && /^image\/(png|jpeg|webp|svg\+xml)$/.test(x.type)).slice(0, n)) {
      const data = await env.CLIENTS.get(`file:${c.id}:${f.id}`, { type: 'arrayBuffer' });
      if (data) out.push({ type: f.type, data });
    }
    return out;
  };
  const [logo] = await pick('logo', 1);
  const photos = await pick('photos', 6);
  return {
    name: c.studio, kind: c.kind || 'fitness',
    brand_color: b.brand?.colour || '#135855', accent_color: b.brand?.accent || '#D8BF8C',
    font: b.brand?.font || 'modern', heading_font: b.brand?.heading_font || '', body_font: b.brand?.body_font || '',
    first_name: (c.name || '').split(/\s+/)[0],
    tagline: b.studio?.tagline || '', about: b.studio?.about || '', address: b.studio?.address || '',
    classes: b.classes || [], timetable: b.timetable || [], treatments: b.treatments || [],
    memberships: b.memberships || [], packs: b.packs || [], team: b.team || [],
    logo: logo || null, hero: photos[0] || null, photos: photos.slice(1),
    days: 90,
  };
}

async function leadUpdate(request, env, id) {
  const b = await request.json().catch(() => fail(400, 'Bad request'));
  const key = `lead:${id}`;
  const got = await env.ENQUIRIES.getWithMetadata(key);
  if (!got || got.value == null) fail(404, 'No such lead');
  const meta = { ...(got.metadata || {}) };
  if ('summary_note' in b) meta.summary_note = String(b.summary_note || '').slice(0, 900);
  if ('summary_hold' in b) meta.summary_hold = b.summary_hold === true;
  if ('closed' in b) meta.closed = b.closed === true;
  // They asked not to be shown to the partner who introduced them: the partner keeps only the studio's name, stage and payments.
  if ('partner_hidden' in b) meta.partner_hidden = b.partner_hidden === true;
  const left = Math.max(60, Math.round((Date.parse(meta.created_at || new Date().toISOString()) + 365 * DAY - Date.now()) / 1000));
  await env.ENQUIRIES.put(key, got.value, { expirationTtl: left, metadata: meta });
  return json({ ok: true, lead: { id, ...meta } });
}

/* ---------- Invoices and Direct Debits (Stripe) ---------- */

async function invoiceAtSigning(env, c) {
  const q = quote(c.order);
  const label = q.months ? `Start payment (${q.months} month plan)` : 'Setup, first half (on signing)';
  await addInvoice(env, c, { ref: 'first', label, amount: q.first, description: `taal setup for ${c.studio}: ${label.toLowerCase()}` });
}

async function invoiceAtLive(env, c) {
  const q = quote(c.order);
  const pm = mandateMethod(c);
  if (q.months) { if (!(pm && (await planOnMandate(env, c, q, pm)))) await planLink(env, c, q); }
  else await addInvoice(env, c, { ref: 'last', label: 'Setup, second half (at go-live)', amount: q.last, description: `taal setup for ${c.studio}: second half, at go-live`, pm });
  if (c.order.care && !(pm && (await careOnMandate(env, c, q, pm)))) await careLink(env, c);
}

/** What the Direct Debit set up at signing will collect, in plain words, for Stripe's page and the portal. */
export function scheduleTerms(q, care) {
  const parts = [q.months ? `${gbp(q.monthly)} a month for ${q.months} months from your go-live date, then it stops` : `the second half of your setup fee (${gbp(q.last)}) when you go live`];
  if (care) parts.push(`the care plan, ${gbp(q.care)} a month from a year after go-live, renewing yearly until you cancel (at least 30 days before the renewal date)`);
  return `Nothing is taken today. This Direct Debit (or card) is used for ${parts.join(', and ')}. Stripe emails you before every payment.`;
}

/** At signing: one link to set up the Direct Debit for everything after the first payment. */
async function mandateAtSigning(env, c) {
  const q = quote(c.order);
  if (!(q.months || q.last > 0 || c.order.care) || (c.invoices || []).some((i) => i.ref === 'mandate')) return;
  const inv = { ref: 'mandate', kind: 'mandate', label: 'Direct Debit for your later payments', amount: 0, status: 'manual', at: new Date().toISOString(), terms: scheduleTerms(q, c.order.care) };
  c.invoices = [...(c.invoices || []), inv];
  if (!env.STRIPE_SECRET_KEY) return;
  try {
    const customer = await stripeCustomer(env, c);
    const back = portalUrl(env, c);
    const s = await stripe(env, 'checkout/sessions', {
      mode: 'setup', customer, currency: 'gbp',
      'payment_method_types[0]': 'bacs_debit', 'payment_method_types[1]': 'card',
      success_url: `${back}?mandate=1#payments`, cancel_url: `${back}#payments`,
      'metadata[client_id]': c.id, 'metadata[ref]': 'mandate', 'setup_intent_data[metadata][client_id]': c.id,
      'custom_text[submit][message]': inv.terms.slice(0, 1200),
    });
    if (s.url) Object.assign(inv, { status: 'to_set_up', url: s.url });
  } catch (e) { console.error('stripe mandate', e); inv.error = String(e.message || e).slice(0, 200); }
}

const mandateMethod = (c) => (c.invoices || []).find((i) => i.ref === 'mandate' && i.status === 'active')?.payment_method || '';

/** The monthly plan on the Direct Debit they already set up: starts at go-live, stops after the agreed payments. */
async function planOnMandate(env, c, q, pm) {
  if ((c.invoices || []).some((i) => i.ref === 'plan')) return true;
  try {
    const end = new Date(); end.setUTCMonth(end.getUTCMonth() + q.months); end.setUTCDate(end.getUTCDate() - 3);
    const sub = await stripe(env, 'subscriptions', {
      customer: await stripeCustomer(env, c), default_payment_method: pm, cancel_at: Math.floor(end.getTime() / 1000),
      'items[0][price_data][currency]': 'gbp', 'items[0][price_data][unit_amount]': Math.round(q.monthly * 100),
      'items[0][price_data][recurring][interval]': 'month', 'items[0][price_data][product]': await productFor(env, `taal setup for ${c.studio}, ${q.months} monthly payments`),
      'metadata[client_id]': c.id, 'metadata[ref]': 'plan', 'metadata[months]': q.months,
    });
    c.invoices = [...(c.invoices || []), { ref: 'plan', kind: 'monthly', label: `${gbp(q.monthly)} a month for ${q.months} months`, amount: q.monthly, months: q.months, status: 'active', subscription: sub.id, terms: renewalTerms({ amount: q.monthly, months: q.months }), at: new Date().toISOString() }];
    log(c, 'Monthly plan started on their Direct Debit');
    return true;
  } catch (e) { console.error('plan on mandate', e); return false; }
}

/** The care plan on the same Direct Debit: first payment a year after go-live. */
async function careOnMandate(env, c, q, pm) {
  if ((c.invoices || []).some((i) => i.ref === 'care')) return true;
  const start = new Date(c.live_at || Date.now()); start.setUTCFullYear(start.getUTCFullYear() + 1);
  const at = Math.floor(start.getTime() / 1000);
  try {
    const sub = await stripe(env, 'subscriptions', {
      customer: await stripeCustomer(env, c), default_payment_method: pm, trial_end: at,
      'items[0][price_data][currency]': 'gbp', 'items[0][price_data][unit_amount]': Math.round(q.care * 100),
      'items[0][price_data][recurring][interval]': 'month', 'items[0][price_data][product]': await productFor(env, `taal care plan for ${c.studio}`),
      'metadata[client_id]': c.id, 'metadata[ref]': 'care',
    });
    c.invoices = [...(c.invoices || []), { ref: 'care', kind: 'monthly', label: `Care plan, ${gbp(q.care)} a month from your second year`, amount: q.care, status: 'active', subscription: sub.id, terms: renewalTerms({ amount: q.care, startsAt: at }), at: new Date().toISOString() }];
    log(c, 'Care plan scheduled on their Direct Debit');
    return true;
  } catch (e) { console.error('care on mandate', e); return false; }
}

/** Subscriptions made directly need a product id, not a name. */
async function productFor(env, name) {
  return (await stripe(env, 'products', { name })).id;
}

async function addInvoice(env, c, { ref, label, amount, description, pm = '' }) {
  if ((c.invoices || []).some((i) => i.ref === ref)) return;
  const inv = { ref, kind: 'invoice', label, amount, status: 'manual', at: new Date().toISOString() };
  c.invoices = [...(c.invoices || []), inv];
  if (!env.STRIPE_SECRET_KEY || amount <= 0) return;
  try {
    const customer = await stripeCustomer(env, c);
    await stripe(env, 'invoiceitems', { customer, amount: Math.round(amount * 100), currency: 'gbp', description });
    // On their Direct Debit it's collected automatically (Stripe gives notice first); otherwise it's sent to pay within 14 days.
    const how = pm ? { collection_method: 'charge_automatically', default_payment_method: pm, auto_advance: 'true' } : { collection_method: 'send_invoice', days_until_due: 14 };
    const made = await stripe(env, 'invoices', {
      customer, ...how, pending_invoice_items_behavior: 'include',
      description: `Thank you for choosing taal. Prices include any VAT that applies.`,
      'metadata[client_id]': c.id, 'metadata[ref]': ref,
    });
    const fin = await stripe(env, `invoices/${made.id}/finalize`, {});
    if (!pm) await stripe(env, `invoices/${made.id}/send`, {});
    Object.assign(inv, { status: 'open', stripe_id: made.id, url: fin.hosted_invoice_url || '', number: fin.number || '' });
  } catch (e) {
    console.error('stripe invoice', e);
    inv.error = String(e.message || e).slice(0, 200);
  }
}

/** The monthly plan: a Direct Debit (or card) that collects the agreed number of payments and stops. */
async function planLink(env, c, q) {
  if ((c.invoices || []).some((i) => i.ref === 'plan')) return;
  const inv = { ref: 'plan', kind: 'monthly', label: `${gbp(q.monthly)} a month for ${q.months} months`, amount: q.monthly, months: q.months, status: 'manual', at: new Date().toISOString() };
  c.invoices = [...(c.invoices || []), inv];
  const link = await checkout(env, c, { amount: q.monthly, name: `taal setup for ${c.studio}, ${q.months} monthly payments`, ref: 'plan', months: q.months });
  inv.terms = renewalTerms({ amount: q.monthly, months: q.months });
  if (link) Object.assign(inv, { status: 'to_set_up', url: link });
}

async function careLink(env, c) {
  const existing = (c.invoices || []).find((i) => i.ref === 'care');
  if (existing?.url) return existing.url;
  const q = quote(c.order);
  const inv = existing || { ref: 'care', kind: 'monthly', label: `Care plan, ${gbp(q.care)} a month from your second year`, amount: q.care, status: 'manual', at: new Date().toISOString() };
  if (!existing) c.invoices = [...(c.invoices || []), inv];
  // The first payment is a year after go-live: Stripe's limit on a delayed start is about two years.
  const start = new Date(c.live_at || Date.now());
  start.setUTCFullYear(start.getUTCFullYear() + 1);
  const link = await checkout(env, c, { amount: q.care, name: `taal care plan for ${c.studio}`, ref: 'care', startsAt: Math.floor(start.getTime() / 1000) });
  inv.terms = renewalTerms({ amount: q.care, startsAt: Math.floor(start.getTime() / 1000) });
  if (link) Object.assign(inv, { status: 'to_set_up', url: link });
  return link;
}

/** What happens after signing up, in plain words: shown in Stripe's checkout above the button, and in the portal. */
export function renewalTerms({ amount, months, startsAt }) {
  if (months) {
    return `${gbp(amount)} a month by Direct Debit or card, for ${months} payments in total, starting today. After the last payment it stops on its own: nothing renews.`;
  }
  const from = startsAt ? new Date(startsAt * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }) : 'your start date';
  return `Nothing is taken today. From ${from}, ${gbp(amount)} a month by Direct Debit or card. It runs a year at a time and renews automatically. To stop it, email us at least 30 days before the renewal date.`;
}

async function checkout(env, c, { amount, name, ref, months, startsAt }) {
  if (!env.STRIPE_SECRET_KEY) return '';
  try {
    const customer = await stripeCustomer(env, c);
    const back = portalUrl(env, c);
    const params = {
      mode: 'subscription', customer,
      'line_items[0][quantity]': 1,
      'line_items[0][price_data][currency]': 'gbp',
      'line_items[0][price_data][unit_amount]': Math.round(amount * 100),
      'line_items[0][price_data][recurring][interval]': 'month',
      'line_items[0][price_data][product_data][name]': name,
      'payment_method_types[0]': 'bacs_debit', 'payment_method_types[1]': 'card',
      success_url: `${back}?paid=1#payments`, cancel_url: `${back}#payments`,
      'metadata[client_id]': c.id, 'metadata[ref]': ref,
      'subscription_data[metadata][client_id]': c.id, 'subscription_data[metadata][ref]': ref,
    };
    if (months) params['subscription_data[metadata][months]'] = months;
    if (startsAt) params['subscription_data[trial_end]'] = startsAt;
    // The renewal terms, right above the pay button.
    params['custom_text[submit][message]'] = renewalTerms({ amount, months, startsAt }).slice(0, 1200);
    const s = await stripe(env, 'checkout/sessions', params);
    return s.url || '';
  } catch (e) {
    console.error('stripe checkout', e);
    return '';
  }
}

async function stripeCustomer(env, c) {
  if (c.stripe_customer) return c.stripe_customer;
  const made = await stripe(env, 'customers', {
    email: c.email, name: c.party?.legal_name || c.studio,
    'address[line1]': (c.party?.address || '').slice(0, 200), 'address[country]': 'GB',
    'metadata[client_id]': c.id, 'metadata[studio]': c.studio,
  });
  c.stripe_customer = made.id;
  return made.id;
}

export async function stripe(env, path, params, method = 'POST') {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') body.append(k, String(v));
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: method === 'GET' ? undefined : body,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error?.message || `Stripe ${res.status}`);
  return out;
}

async function stripeWebhook(request, env) {
  if (!env.STRIPE_WEBHOOK_SECRET) fail(503, 'Stripe is not connected.');
  const raw = await request.text();
  if (!(await stripeSigned(env.STRIPE_WEBHOOK_SECRET, raw, request.headers.get('stripe-signature') || ''))) fail(401, 'Bad signature');
  let ev; try { ev = JSON.parse(raw); } catch { fail(400, 'Bad JSON'); }
  const o = ev.data?.object || {};
  const meta = o.metadata?.client_id ? o.metadata : (o.subscription_details?.metadata || o.parent?.subscription_details?.metadata || {});
  const id = meta.client_id;
  if (!id) return json({ ok: true });
  const c = await load(env, id);
  if (!c) return json({ ok: true });
  const ref = meta.ref;
  const inv = (c.invoices || []).find((i) => i.ref === ref);

  if (ev.type === 'checkout.session.completed' && o.mode === 'setup' && o.setup_intent) {
    const si = await stripe(env, `setup_intents/${o.setup_intent}`, {}, 'GET').catch(() => null);
    const pm = si?.payment_method || '';
    if (inv && pm) Object.assign(inv, { status: 'active', payment_method: pm });
    if (pm) await stripe(env, `customers/${c.stripe_customer || o.customer}`, { 'invoice_settings[default_payment_method]': pm }).catch((e) => console.error('default pm', e));
    log(c, 'Direct Debit set up for later payments');
    await save(env, c);
    await notify(env, `Direct Debit set up: ${c.studio}`, [['Studio', c.studio], ['For', 'Everything after the first payment']]);
  } else if (ev.type === 'checkout.session.completed' && o.subscription) {
    if (inv) Object.assign(inv, { status: 'active', subscription: o.subscription });
    // A plan stops itself after the agreed number of payments: the first now, the last a few days before cancel_at.
    const months = Number(meta.months) || Number(inv?.months) || 0;
    if (months) {
      const end = new Date(); end.setUTCMonth(end.getUTCMonth() + months); end.setUTCDate(end.getUTCDate() - 3);
      await stripe(env, `subscriptions/${o.subscription}`, { cancel_at: Math.floor(end.getTime() / 1000) }).catch((e) => console.error('cancel_at', e));
    }
    log(c, `${inv?.label || 'Direct Debit'} set up`);
    await save(env, c);
    await notify(env, `Direct Debit set up: ${c.studio}`, [['Studio', c.studio], ['For', inv?.label || ref]]);
  } else if (ev.type === 'invoice.paid') {
    if (inv && inv.kind === 'invoice') Object.assign(inv, { status: 'paid', paid_at: new Date().toISOString() });
    else if (inv) inv.payments = (inv.payments || 0) + 1;
    log(c, `Paid: ${gbp((o.amount_paid || 0) / 100)} (${inv?.label || ref || 'payment'})`);
    await openBuild(env, c);
    await save(env, c);
    if ((o.amount_paid || 0) > 0) await notify(env, `Paid: ${c.studio}, ${gbp(o.amount_paid / 100)}`, [['Studio', c.studio], ['For', inv?.label || ref], ['Partner', c.ref]]);
  } else if (ev.type === 'invoice.payment_failed') {
    log(c, `Payment failed (${inv?.label || ref})`);
    await save(env, c);
    await notify(env, `Payment failed: ${c.studio}`, [['Studio', c.studio], ['For', inv?.label || ref], ['Amount', gbp((o.amount_due || 0) / 100)]]);
  }
  return json({ ok: true });
}

/** Stripe's signature: t=<time>,v1=<hmac of "time.body">, within five minutes. */
export async function stripeSigned(secret, raw, header, now = Date.now()) {
  const parts = Object.fromEntries(header.split(',').map((x) => x.split('=')).filter((x) => x.length === 2).map(([k, v]) => [k.trim(), v.trim()]));
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > 300) return false;
  const want = await hmacHex(secret, `${t}.${raw}`);
  return header.split(',').some((x) => { const [k, v] = x.split('='); return k.trim() === 'v1' && timingSafe(v.trim(), want); });
}

/* ---------- Daily jobs ---------- */

/**
 * Run hourly by the cron. Call summaries go out about an hour after a booked call; follow-ups five and
 * twelve days later unless they've been offered an agreement. Once a day: reminders to sign (five and twelve
 * days after the agreement was sent), to send the build details, and to review.
 */
export async function clientJobs(env, now = Date.now()) {
  let sent = 0;
  sent += await callSummaries(env, now);
  if (new Date(now).getUTCHours() === 9) sent += await reminders(env, now);
  return sent;
}

async function callSummaries(env, now) {
  if (!env.ENQUIRIES) return 0;
  const leads = await listAll(env.ENQUIRIES, 'lead:');
  const offered = new Set((await listClients(env)).map((c) => (c.email || '').toLowerCase()));
  let n = 0;
  for (const k of leads) {
    const m = k.metadata || {};
    if (m.type !== 'call' || !m.booked || m.cancelled || m.closed || !m.email || !m.call_at) continue;
    const since = now - Date.parse(m.call_at);
    if (offered.has(m.email.toLowerCase())) continue;
    const first = (m.name || '').split(' ')[0] || 'there';
    const ctx = { first, studio: m.studio, note: m.summary_note || '', call_url: callLink(env, { name: m.name, email: m.email, studio: m.studio, ref: m.ref }), deck: deckUrl(env, m.kind || ''), demo: env.PUBLIC_URL ? `${origin(env)}/demo` : '' };
    let send = null;
    if (!m.summary_at && !m.summary_hold && since >= 60 * 60 * 1000 && since < 3 * DAY) send = ['summary_at', `Following up on our call: ${m.studio}`, summaryEmail(env, ctx)];
    else if (m.summary_at && !m.follow1_at && now - Date.parse(m.summary_at) >= 5 * DAY && now - Date.parse(m.summary_at) < 11 * DAY) send = ['follow1_at', `Any questions about taal for ${m.studio}?`, followEmail(env, ctx, 1)];
    else if (m.follow1_at && !m.follow2_at && now - Date.parse(m.summary_at) >= 12 * DAY && now - Date.parse(m.summary_at) < 20 * DAY) send = ['follow2_at', `Last note from me: ${m.studio}`, followEmail(env, ctx, 2)];
    if (!send) continue;
    const ok = await sendEmail(env, { to: m.email, replyTo: env.CONTACT_EMAIL, subject: send[1], ...send[2], marketing: true });
    if (!ok) continue;
    const got = await env.ENQUIRIES.getWithMetadata(k.name);
    if (got?.value != null) {
      const left = Math.max(60, Math.round((Date.parse(m.created_at || new Date(now).toISOString()) + 365 * DAY - now) / 1000));
      await env.ENQUIRIES.put(k.name, got.value, { expirationTtl: left, metadata: { ...(got.metadata || {}), [send[0]]: new Date(now).toISOString() } });
    }
    n++;
  }
  return n;
}

async function reminders(env, now) {
  let n = 0;
  for (const s of await listClients(env)) {
    const c = await load(env, s.id);
    if (!c) continue;
    const link = portalUrl(env, c);
    let send = null;
    // Agreement: five days after it was sent, then twelve, if it isn't signed.
    if (c.stage === 'offered' && !c.signed && c.agreement_sent) {
      const age = now - Date.parse(c.agreement_sent);
      if (age >= 5 * DAY && age < 11 * DAY && !c.sign_nudge1) send = ['sign_nudge1', `Your ${c.studio} agreement is ready when you are`, agreementEmail(env, c, link, 1)];
      else if (age >= 12 * DAY && age < 20 * DAY && !c.sign_nudge2) send = ['sign_nudge2', `Last note from me: ${c.studio}`, agreementEmail(env, c, link, 2)];
    }
    // Details: three days after signing, then a week, if nothing's been sent over.
    if ((c.stage === 'signed' || c.stage === 'building') && c.signed && buildOpen(c) && !c.brief_submitted && !c.demo) {
      const age = now - Date.parse(c.build_open_at || c.signed.at);
      if (age >= 3 * DAY && !c.remind1) send = ['remind1', `A reminder: what we need to build ${c.studio}`, uploadReminderEmail(env, c, link)];
      else if (age >= 8 * DAY && !c.remind2) send = ['remind2', `Still need a hand with your ${c.studio} details?`, uploadReminderEmail(env, c, link, true)];
    }
    // Review: five days after it was sent, if not approved or answered.
    if (c.stage === 'review' && c.review_sent && !c.approved && !c[`review_nudge_${c.review_round}`]) {
      const lastAsk = (c.requests || []).filter((r) => r.at > c.review_sent).length;
      if (!lastAsk && now - Date.parse(c.review_sent) >= 5 * DAY) send = [`review_nudge_${c.review_round}`, `Have you had a look at ${c.studio}?`, reviewEmail(env, c, true)];
    }
    if (!send) continue;
    // The reminders to sign are sales follow-ups: they carry the unsubscribe link and headers.
    if (await sendEmail(env, { to: c.email, replyTo: env.CONTACT_EMAIL, subject: send[1], ...send[2], marketing: send[0].startsWith('sign_nudge') })) {
      c[send[0]] = new Date(now).toISOString();
      await save(env, c);
      n++;
    }
  }
  return n;
}

/* ---------- Emails to studios ---------- */

const deckUrl = overviewUrl;
const portalUrl = (env, c) => `${origin(env)}/client/${c.token}`;
const firstName = (c) => (c.name || '').split(' ')[0] || 'there';

export function summaryEmail(env, { first, studio, note, call_url, deck }) {
  const html = frame(env, `${p(`Hi ${esc(first)},`)}
${p(`Thanks for your time today. Here's a short recap of taal for ${esc(studio)}, and the overview to keep or share with your team.`)}
${note ? `<div style="background:#F2F3EE;border-radius:14px;padding:16px 18px;margin:0 0 20px;white-space:pre-wrap;font-size:15px">${esc(note)}</div>` : ''}
${steps([
    ['Your own app, in your brand', 'Booking, memberships, payments and the back office, on your own web address and, if you like, the App Store and Google Play.'],
    ['You own it', 'Pay once, or spread it over 12 or 24 months. No monthly fee to us; your running costs go to the providers in your own name, about £1 a day.'],
    ['We do the setup', 'You send us your logo, photos, timetable and prices through a simple upload page. We build it, you review it, then we move your members across.'],
  ])}
<p style="margin:0 0 24px">${button(deck, 'Download the overview (PDF)')}</p>
${p(`When you're ready, reply to this email and I'll send your agreement to sign online. ${call_url ? `If you'd like another look together first, <a href="${esc(call_url)}" style="color:#0F5C57;font-weight:600">book a time</a>.` : ''}`)}
${sign}`, `A recap of taal for ${studio}`);
  const text = `Hi ${first},

Thanks for your time today. Here's a short recap of taal for ${studio}, and the overview to keep or share with your team.
${note ? `\n${note}\n` : ''}
1. Your own app, in your brand: booking, memberships, payments and the back office, on your own web address and, if you like, the App Store and Google Play.
2. You own it: pay once, or spread it over 12 or 24 months. No monthly fee to us; running costs go to the providers in your own name, about £1 a day.
3. We do the setup: you send us your logo, photos, timetable and prices through a simple upload page. We build it, you review it, then we move your members across.

The overview (PDF): ${deck}

When you're ready, reply to this email and I'll send your agreement to sign online.${call_url ? ` If you'd like another look together first, book a time: ${call_url}` : ''}

Tim
Founder, taal`;
  return { html, text };
}

function followEmail(env, { first, studio, call_url, deck }, n) {
  const body = n === 1
    ? `Just checking in after our call about ${studio}. Is there anything I can answer, or anyone on your team who'd like to see it? Reply here and I'll come back to you the same day.`
    : `I won't keep emailing, so this is my last note. If the timing isn't right, no problem at all: the overview stays at the link below, and you can reply whenever you're ready and I'll pick it up from there.`;
  const html = frame(env, `${p(`Hi ${esc(first)},`)}${p(esc(body))}
<p style="margin:0 0 22px">${button(deck, 'The overview (PDF)', n === 2)}</p>
${call_url && n === 1 ? p(`Or <a href="${esc(call_url)}" style="color:#0F5C57;font-weight:600">book another short call</a>.`) : ''}${sign}`, n === 1 ? 'Any questions?' : 'My last note');
  return { html, text: `Hi ${first},\n\n${body}\n\nThe overview: ${deck}${call_url && n === 1 ? `\nBook another short call: ${call_url}` : ''}\n\nTim\nFounder, taal` };
}

function agreementEmail(env, c, link, nudge = 0) {
  const q = quote(c.order);
  // The reminders: a nudge after five days, and a last note after twelve.
  const intro = nudge === 2
    ? `I won't keep emailing, so this is my last note. Your agreement for ${c.studio} is still there whenever you're ready, and if anything in it isn't right for you, reply and we'll change it.`
    : nudge === 1
      ? `Just checking you got your agreement for ${c.studio}. If you have any questions about it, or want something changed, reply here and I'll sort it. Otherwise it takes a couple of minutes to sign online.`
      : `Here's your agreement for ${c.studio}. Read it, add your studio's details and sign online in a couple of minutes. You'll get a copy by email.`;
  const html = frame(env, `${p(`Hi ${esc(firstName(c))},`)}
${p(esc(intro))}
${rows([['What you chose', q.lines.map((l) => l.label).join(', ')], ['How you pay', payLine(q)], ['Showcase studio offer', q.founding ? '30% off setup, in return for a short case study' : '']])}
<p style="margin:0 0 24px">${button(link, 'Read and sign')}</p>
${small(`After you sign, the same page is where you upload your logo, photos, timetable and prices, see your invoices and review your app. Keep this email: the link is private to you.`)}
${sign}`, `Your agreement for ${c.studio}, ready to sign`);
  return { html, text: `Hi ${firstName(c)},\n\n${intro}\n\nWhat you chose: ${q.lines.map((l) => l.label).join(', ')}\nHow you pay: ${payLine(q)}\n\nRead and sign: ${link}\n\nAfter you sign, the same page is where you upload your details, see your invoices and review your app. Keep this email: the link is private to you.\n\nTim\nFounder, taal` };
}

function welcomeEmail(env, c, link) {
  const inv = (c.invoices || [])[0];
  const pay = inv ? (inv.url ? `Your first invoice (${gbp(inv.amount)}) is on its way from Stripe, and in your portal.` : `Your first invoice (${gbp(inv.amount)}) will follow shortly.`) : '';
  const html = frame(env, `${heading(`Welcome, ${c.studio}`)}
${p(`Hi ${esc(firstName(c))}, thank you for signing. Here's what happens next. It all lives on one page, your portal.`)}
${steps([
    ['Pay your first invoice', 'Your build document opens as soon as it arrives, and we email you. Set up the Direct Debit for your later payments in the portal too.'],
    ['Fill in your build document', 'Logo, photos, colours, fonts, business details, classes, timetable, treatments, prices and team. It saves as you go.'],
    ['Set up your accounts', `${c.order.apps ? 'Start with Apple and Google: they take a couple of weeks to approve. ' : ''}Each has a step by step guide, and they're in your name, so you own everything.`],
    ['Review your app', "It builds itself from what you send; we check it and email you a link to try it. Ask for changes or approve it."],
    ['Go live', 'We connect payments and email, move your members across and train your team.'],
  ])}
<p style="margin:0 0 22px">${button(link, 'Open your portal')}</p>
${pay ? small(esc(pay)) : ''}${small(`Your signed agreement is in the portal under Agreement. Once I've countersigned, you'll get the final copy too.`)}
${sign}`, 'What happens next');
  return { html, text: `Hi ${firstName(c)}, thank you for signing. Here's what happens next. It all lives on one page, your portal: ${link}\n\n1. Pay your first invoice: your build document opens as soon as it arrives. Set up the Direct Debit for your later payments in the portal too.\n2. Fill in your build document: logo, photos, colours, fonts, business details, classes, timetable, treatments, prices and team. It saves as you go.\n3. Set up your accounts: each has a step by step guide${c.order.apps ? '. Start with Apple and Google, which take a couple of weeks.' : '.'}\n4. Review your app: it builds itself from what you send; we check it and email you a link to try it.\n5. Go live: we connect payments and email, move your members across and train your team.\n\n${pay}\n\nTim\nFounder, taal` };
}

function buildOpenEmail(env, c, link) {
  const html = frame(env, `${heading('Your build document is open')}
${p(`Hi ${esc(firstName(c))}, thank you: your first payment has arrived. Your build document is ready in your portal.`)}
${steps([
    ['Add your brand', 'Logo, colours, fonts and photos.'],
    ['Add your business', 'Your details, classes or treatments, timetable, prices and team.'],
    ['Send it', 'Your app builds itself from what you send, and we check it before you see it.'],
  ])}
<p style="margin:0 0 22px">${button(`${link}#details`, 'Open your build document')}</p>
${small(esc('It saves as you go, so do it in a few sittings if you like. Your accounts checklist is in the portal too, with a step by step guide for each.'))}
${sign}`, 'Your build document is open');
  return { html, text: `Hi ${firstName(c)}, thank you: your first payment has arrived. Your build document is ready in your portal: ${link}#details\n\nAdd your brand (logo, colours, fonts and photos) and your business (details, classes or treatments, timetable, prices and team), then send it. Your app builds itself from what you send, and we check it before you see it.` };
}

function countersignedEmail(env, c) {
  const link = `${origin(env)}/agreement/${c.token}`;
  const html = frame(env, `${p(`Hi ${esc(firstName(c))},`)}
${p(`I've countersigned your agreement, so it's now signed by us both. Here's your copy to keep: open it and choose "Save as PDF".`)}
<p style="margin:0 0 22px">${button(link, 'Your signed agreement')}</p>
${p(`Next step: your details, in your <a href="${esc(portalUrl(env, c))}" style="color:#0F5C57;font-weight:600">portal</a>.`)}${sign}`, 'Signed by us both');
  return { html, text: `Hi ${firstName(c)},\n\nI've countersigned your agreement, so it's now signed by us both. Your copy: ${link}\n\nNext step: your details, in your portal: ${portalUrl(env, c)}\n\nTim\nFounder, taal` };
}

function uploadReminderEmail(env, c, link, second = false) {
  const gaps = missing(c);
  const html = frame(env, `${p(`Hi ${esc(firstName(c))},`)}
${p(second ? `Just checking whether you need a hand with your details for ${esc(c.studio)}. If something's hard to pull together, send what you have and reply with the rest: we can work from rough notes.` : `To start building ${esc(c.studio)}, we need a few things from you. Everything you add saves as you go.`)}
${gaps.length ? `${p('<b>Still to add</b>', 'margin-bottom:6px')}<ul style="margin:0 0 20px;padding-left:20px;color:#33403D">${gaps.map((g) => `<li style="margin:4px 0">${esc(g)}</li>`).join('')}</ul>` : ''}
<p style="margin:0 0 22px">${button(link, 'Add your details')}</p>${sign}`, 'What we still need');
  return { html, text: `Hi ${firstName(c)},\n\n${second ? `Just checking whether you need a hand with your details for ${c.studio}. Send what you have and reply with the rest.` : `To start building ${c.studio}, we need a few things from you.`}\n\n${gaps.length ? `Still to add:\n${gaps.map((g) => `- ${g}`).join('\n')}\n\n` : ''}Add your details: ${link}\n\nTim\nFounder, taal` };
}

function reviewEmail(env, c, nudge = false) {
  const link = `${portalUrl(env, c)}#review`;
  const again = (c.review_round || 1) > 1;
  const html = frame(env, `${heading(nudge ? 'Ready when you are' : again ? 'Your changes are in' : 'Your app is ready to review')}
${p(`Hi ${esc(firstName(c))}, ${nudge ? `your ${esc(c.studio)} app is waiting for your review.` : again ? `we've made the changes you asked for in ${esc(c.studio)}.` : `here's ${esc(c.studio)}, built from what you sent us: your timetable, prices, team and brand.`}`)}
${p('Try it as a member, then as staff and as the owner with the bar at the top. Then, in your portal, either approve it or tell us what to change.')}
<p style="margin:0 0 14px">${button(link, 'Review your app')}</p>
${c.demo ? small(`Or open it straight away: <a href="${esc(c.demo.member_url)}" style="color:#0F5C57">your app</a> and <a href="${esc(c.demo.admin_url)}" style="color:#0F5C57">the back office</a>.`) : ''}
${small('Your first round of changes is included. Approving it is what starts go-live: payments, email and moving your members across.')}${sign}`, 'Try it, then approve or ask for changes');
  return { html, text: `Hi ${firstName(c)},\n\n${again ? `We've made the changes you asked for in ${c.studio}.` : `Here's ${c.studio}, built from what you sent us.`} Try it as a member, then as staff and as the owner. Then approve it or tell us what to change in your portal: ${link}\n\n${c.demo ? `Your app: ${c.demo.member_url}\nThe back office: ${c.demo.admin_url}\n\n` : ''}Tim\nFounder, taal` };
}

function changesDoneEmail(env, c, done, reply) {
  const link = `${portalUrl(env, c)}#review`;
  const list = `<ul style="margin:0 0 18px;padding-left:20px">${done.map((r) => `<li style="margin:0 0 6px">${esc(r.text.length > 300 ? r.text.slice(0, 300) + '…' : r.text)}</li>`).join('')}</ul>`;
  const html = frame(env, `${heading(done.length === 1 ? 'Your change is done' : 'Your changes are done')}
${p(`Hi ${esc(firstName(c))}, ${done.length === 1 ? "here's what you asked for, now in" : "here's what you asked for, all now in"} ${esc(c.studio)}:`)}
${list}${reply ? `<div style="margin:0 0 18px;padding:12px 14px;border-left:3px solid #0F5C57;background:#F7F8F4;white-space:pre-wrap">${esc(reply)}</div>` : ''}
${c.demo ? `<p style="margin:0 0 14px">${button(c.demo.member_url, 'See it in your app')}</p>` : ''}
${small(`Your page shows every change and where it's up to: <a href="${esc(link)}" style="color:#0F5C57">your taal page</a>.`)}${sign}`, 'What you asked for is in your app');
  return { html, text: `Hi ${firstName(c)},\n\nDone in ${c.studio}:\n${done.map((r) => `- ${r.text}`).join('\n')}${reply ? `\n\n${reply}` : ''}\n\n${c.demo ? `See it: ${c.demo.member_url}\n` : ''}Your page: ${link}\n\nTim\nFounder, taal` };
}

function approvedEmail(env, c) {
  const left = accountsFor(c).filter((a) => !c.accounts?.[a]).map((a) => ACCOUNT_NAMES[a]);
  const html = frame(env, `${heading('Approved: thank you')}
${p(`Hi ${esc(firstName(c))}, ${esc(c.studio)} is approved. Next we connect your payments and email, set your go-live date and move your members across.`)}
${left.length ? p(`<b>To finish first:</b> ${esc(left.join(', '))}. The step by step guides are in your portal under Accounts.`) : p("All your accounts are ready, so we'll be in touch to agree your go-live date.")}
<p style="margin:0 0 22px">${button(portalUrl(env, c) + '#accounts', 'Open your portal')}</p>${sign}`, 'Next: go-live');
  return { html, text: `Hi ${firstName(c)}, ${c.studio} is approved. Next we connect your payments and email, set your go-live date and move your members across.\n\n${left.length ? `To finish first: ${left.join(', ')}. The guides are in your portal.` : "All your accounts are ready, so we'll be in touch to agree your go-live date."}\n\n${portalUrl(env, c)}\n\nTim\nFounder, taal` };
}

function liveEmail(env, c) {
  const q = quote(c.order);
  const plan = (c.invoices || []).find((i) => i.ref === 'plan');
  const last = (c.invoices || []).find((i) => i.ref === 'last');
  const care = (c.invoices || []).find((i) => i.ref === 'care');
  const money = [
    last ? `The second half of your setup fee (${gbp(last.amount)}) is ${last.url ? 'on its way from Stripe' : 'on its way'}.` : '',
    plan ? `Your monthly payments (${gbp(q.monthly)} for ${q.months} months) start now: ${plan.url ? 'set up your Direct Debit from your portal.' : "we'll send the Direct Debit link."}` : '',
    care ? `Your care plan (${gbp(q.care)} a month) starts in a year: ${care.url ? 'you can set up its Direct Debit now from your portal, and nothing is taken until then.' : "we'll send the Direct Debit link before it starts."}` : '',
  ].filter(Boolean);
  const html = frame(env, `${heading(`${c.studio} is live`)}
${p(`Hi ${esc(firstName(c))}, congratulations: your members can now book, pay and check in with your own app. Your 12 months of updates and support start today.`)}
${money.length ? `<ul style="margin:0 0 20px;padding-left:20px;color:#33403D">${money.map((m) => `<li style="margin:6px 0">${esc(m)}</li>`).join('')}</ul>` : ''}
${p('Anything not working as it should, or a small change you need: just reply to this email.')}
<p style="margin:0 0 8px">${button(portalUrl(env, c) + '#payments', 'Your portal')}</p>${sign}`, 'Your members can book now');
  return { html, text: `Hi ${firstName(c)}, congratulations: ${c.studio} is live. Your 12 months of updates and support start today.\n\n${money.join('\n')}\n\nAnything not working, or a small change you need: just reply.\n\n${portalUrl(env, c)}\n\nTim\nFounder, taal` };
}

/** What's happened lately, newest first: demos and calls, every step a client or you took, with partner lists. */
async function activity(env, limit = 80) {
  const ev = [];
  if (env.ENQUIRIES) for (const k of await listAll(env.ENQUIRIES, 'lead:')) {
    const m = k.metadata || {};
    if (!m.created_at) continue;
    if (m.type === 'call') ev.push({ at: m.created_at, who: m.studio || m.name, what: m.booked ? `Booked a call for ${new Date(m.call_at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}${m.cancelled ? ' (since cancelled)' : ''}` : 'Asked for a call', kind: 'call', ref: m.ref || '' });
    else ev.push({ at: m.created_at, who: m.studio || m.name, what: 'Built a demo', kind: 'demo', ref: m.ref || '' });
  }
  for (const k of await listAll(env.CLIENTS, 'client:')) {
    const c = await load(env, k.name.slice(7));
    if (!c) continue;
    for (const l of (c.log || []).slice(-30)) ev.push({ at: l.at, who: c.studio, what: l.what, kind: 'client', id: c.id, example: !!c.example });
    for (const r of (c.requests || []).slice(-10)) ev.push({ at: r.at, who: c.studio, what: `Asked for a change: ${String(r.text).slice(0, 140)}`, kind: 'request', id: c.id, example: !!c.example });
  }
  for (const k of await listAll(env.CLIENTS, 'plist:')) {
    const m = k.metadata || {};
    if (m.at) ev.push({ at: m.at, who: k.name.split(':')[1], what: `Sent a list of ${m.n || 'some'} studios to approach${m.status === 'waiting' ? ', waiting for you' : ''}`, kind: 'partner', code: k.name.split(':')[1] });
  }
  return ev.filter((e) => e.at).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit);
}

/**
 * Someone's right of access and right to erasure: everything held about one email address as a download, or deleted.
 * Their leads, their journey page, their overview, messages and the log of emails sent. An unsubscribe is kept, so it
 * goes on being honoured. A client's agreement and payment records stay: they're kept for six years by law.
 */
async function person(request, env, url) {
  const email = String(url.searchParams.get('email') || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail(400, 'Give their email address.');
  const leads = [];
  if (env.ENQUIRIES) for (const k of await listAll(env.ENQUIRIES, 'lead:')) if ((k.metadata?.email || '').toLowerCase() === email) leads.push(k);
  const jt = await journeyToken(env, email);
  const journey = jt ? await journeyByToken(env, jt) : null;
  const clientsHeld = [];
  for (const k of await listAll(env.CLIENTS, 'client:')) if ((k.metadata?.email || '').toLowerCase() === email) clientsHeld.push(k.name.slice(7));
  if (request.method === 'GET') {
    const out = { email, exported_at: new Date().toISOString(), leads: [], journey, messages: await messagesFor(env, email), emails_sent: JSON.parse((await env.ENQUIRIES.get(`elog:${email}`)) || '[]'), unsubscribed: !!(await env.ENQUIRIES.get(`unsub:${email}`)), clients: [] };
    for (const k of leads) out.leads.push({ id: k.name.slice(5), ...(k.metadata || {}), record: JSON.parse((await env.ENQUIRIES.get(k.name)) || 'null') });
    for (const id of clientsHeld) { const c = await load(env, id); if (c) out.clients.push(view(c, env)); }
    return new Response(JSON.stringify(out, null, 2), { headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="taal-data-${email.replace(/[^a-z0-9.@-]/g, '')}.json"`, 'cache-control': 'no-store' } });
  }
  if (request.method === 'DELETE') {
    for (const k of leads) await env.ENQUIRIES.delete(k.name);
    if (jt && !clientsHeld.length) { await env.ENQUIRIES.delete(`jy:${jt}`); await env.ENQUIRIES.delete(`jye:${email}`); }
    await env.ENQUIRIES.delete(`msg:${email}`);
    await env.ENQUIRIES.delete(`elog:${email}`);
    return json({ ok: true, deleted: leads.length, kept: clientsHeld.length ? 'Their agreement and payment records stay, as the law requires. Everything else is gone.' : '' });
  }
  fail(405, 'Method not allowed');
}

/** A document from you on their page: an overview, a signed agreement, an invoice, anything. PDF or picture. */
async function uploadDoc(request, env, id) {
  const c = await load(env, id);
  if (!c) fail(404, 'Not found');
  const form = await request.formData().catch(() => fail(400, 'Please try that again.'));
  const file = form.get('file');
  const label = String(form.get('label') || '').trim().slice(0, 80);
  if (!file || typeof file !== 'object' || !file.size) fail(400, 'Choose a file.');
  if (file.size > MAX_FILE) fail(400, 'That file is over 15 MB.');
  if (!/\.(pdf|png|jpe?g|webp)$/i.test(file.name || '')) fail(400, 'Documents can be PDF, PNG, JPG or WebP.');
  const fid = token().slice(0, 12);
  const meta = { id: fid, section: 'docs', name: String(file.name).slice(0, 120), type: file.type || 'application/pdf', size: file.size, at: new Date().toISOString(), label: label || String(file.name).replace(/\.[a-z]+$/i, '') };
  await env.CLIENTS.put(`file:${c.id}:${fid}`, await file.arrayBuffer(), { metadata: meta });
  c.files = [...(c.files || []), meta];
  log(c, `Document added: ${meta.label}`);
  await save(env, c);
  return json({ ok: true, client: await full(env, c) });
}

async function removeDoc(env, id, fid) {
  const c = await load(env, id);
  if (!c) fail(404, 'Not found');
  const f = (c.files || []).find((x) => x.id === fid);
  if (!f) fail(404, 'No such file');
  c.files = c.files.filter((x) => x.id !== fid);
  await env.CLIENTS.delete(`file:${c.id}:${fid}`);
  log(c, `File removed: ${f.label || f.name}`);
  await save(env, c);
  return json({ ok: true, client: await full(env, c) });
}

/**
 * An example lead whose call has just happened: Lift Club built a demo in its colours, picked a package and booked a
 * call, which ended half an hour ago. Open it on the Leads tab to tick through the overview and send it. Its email is
 * at example.com, so nothing is sent, and the call summary is held.
 */
async function makeExampleCall(env) {
  const email = 'sam@example.com';
  for (const k of await listAll(env.ENQUIRIES, 'lead:')) if (k.metadata && k.metadata.example) await env.ENQUIRIES.delete(k.name);
  const jt = await journeyToken(env, email);
  if (jt) { await env.ENQUIRIES.delete(`jy:${jt}`); await env.ENQUIRIES.delete(`jye:${email}`); await env.ENQUIRIES.delete(`jdoc:${jt}`); }
  await env.ENQUIRIES.delete(`msg:${email}`);
  const now = Date.now();
  const at = (h) => new Date(now - h * 3600_000).toISOString();
  const app = (env.BOOKING_URL || 'https://app.taal.solutions').replace(/\/$/, '');
  const demo = { member_url: `${app}/?s=yue-float`, admin_url: `${app}/admin/?s=yue-float`, expires_at: new Date(now + 27 * 86400_000).toISOString() };
  const base = { studio: 'Lift Club', name: 'Sam Lee', email, kind: 'fitness', ref: '', example: true };
  const put = (id, meta) => env.ENQUIRIES.put(`lead:${id}`, JSON.stringify(meta), { expirationTtl: 30 * 86400, metadata: meta });
  await put(`ex-demo-${token().slice(0, 6)}`, { ...base, type: 'demo', created_at: at(72), ...demo });
  await put(`ex-call-${token().slice(0, 6)}`, { ...base, type: 'call', booked: true, phone: '07700 900456', created_at: at(48), call_at: at(1), summary_hold: true,
    package: 'Booking system and your own apps, over 12 months, with the care plan. £600 to start, then £235 a month for 12 months.', note: 'Moving from Glofox; about 180 members' });
  await touchJourney(env, { email, name: base.name, studio: base.studio, kind: base.kind, demo, call: { at: at(1), cancelled: false }, brand: { colour: '#C2410C', accent: '#FDBA74', font: 'bold' } });
  return json({ ok: true });
}

/**
 * Every date that matters, for every client and prospect: go-live dates, when their details and their review are due,
 * calls, payments and when a prospect's contract with their current system ends. A date we only expect (no one has
 * set it yet) is marked estimated: details a week after signing, the app ready to review four weeks after the
 * details, go-live two weeks after that.
 */
export async function calendar(env, now = Date.now()) {
  const DAYMS = 86400_000;
  const d = (x) => (x ? new Date(x).toISOString().slice(0, 10) : '');
  const add = (iso, days) => (iso ? new Date(Date.parse(iso.length === 10 ? iso + 'T12:00:00Z' : iso) + days * DAYMS).toISOString().slice(0, 10) : '');
  const addM = (day, n) => { if (!day) return ''; const x = new Date(day + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
  const events = [];
  const paths = [];
  const ev = (date, kind, who, what, extra = {}) => { if (date) events.push({ date, kind, who, what, ...extra }); };
  for (const k of await listAll(env.CLIENTS, 'client:')) {
    const c = await load(env, k.name.slice(7));
    if (!c || c.stage === 'offered' && !c.signed) { if (c) ev(add(c.created_at, 14), 'build', c.studio, 'Agreement waiting: chase', { id: c.id, est: true, example: !!c.example }); continue; }
    const q = quote(c.order || {});
    const signed = d(c.signed && c.signed.at);
    const details = d(c.brief_submitted) || add(signed, 7);
    const detailsEst = !c.brief_submitted;
    const review = d(c.review_sent) || add(details, 28);
    const reviewEst = !c.review_sent;
    const approved = d(c.approved && c.approved.at);
    const live = d(c.live_at) || c.go_live || add(approved || review, 14);
    const liveEst = !c.live_at && !c.go_live;
    const x = { id: c.id, example: !!c.example };
    paths.push({ ...x, studio: c.studio, stage: c.stage, colour: brandOf(c).colour, signed, details, detailsEst, review, reviewEst, approved, live, liveEst, isLive: c.stage === 'live' });
    if (c.stage !== 'live') {
      if (detailsEst) ev(details, 'build', c.studio, 'Their details due', { ...x, est: true });
      if (reviewEst) ev(review, 'build', c.studio, 'App ready to review', { ...x, est: detailsEst || true });
      ev(live, 'live', c.studio, liveEst ? 'Go-live (estimated)' : 'Go-live', { ...x, est: liveEst });
    } else ev(d(c.live_at), 'live', c.studio, 'Went live', x);
    const first = (c.invoices || []).find((i) => i.ref === 'first');
    if (first && first.status !== 'paid') ev(add(signed, 14), 'money', c.studio, `${gbp(first.amount)} due`, x);
    if (!q.months && q.last > 0) ev(live, 'money', c.studio, `Second half, ${gbp(q.last)}`, { ...x, est: liveEst });
    if (q.months) ev(live, 'money', c.studio, `Monthly payments start, ${gbp(q.monthly)}`, { ...x, est: liveEst });
    if (c.order && c.order.care) ev(addM(live, 12), 'money', c.studio, `Care plan starts, ${gbp(q.care)} a month`, { ...x, est: liveEst });
    if (c.stage === 'live') ev(addM(d(c.live_at), 12), 'build', c.studio, 'Year one of updates ends', x);
  }
  if (env.ENQUIRIES) {
    for (const k of await listAll(env.ENQUIRIES, 'lead:')) {
      const m = k.metadata || {};
      if (m.type === 'call' && m.booked && m.call_at) ev(d(m.call_at), 'call', m.studio || m.name, `${m.cancelled ? 'Cancelled call' : 'Call'} at ${new Date(m.call_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}`, { lead: k.name.slice(5), cancelled: !!m.cancelled, example: !!m.example });
      if (m.type === 'demo' && m.expires_at && Date.parse(m.expires_at) > now) ev(d(m.expires_at), 'prospect', m.studio, 'Their demo ends', { lead: k.name.slice(5), example: !!m.example });
    }
    for (const k of await listAll(env.ENQUIRIES, 'jy:')) {
      const j = JSON.parse((await env.ENQUIRIES.get(k.name)) || 'null');
      const t = j && j.tailored;
      if (t && t.month && ['contract', 'by'].includes(t.when)) ev(`${t.month}-01`, 'prospect', j.studio, t.when === 'contract' ? 'Their current contract ends this month' : 'Wants to be live this month', { email: j.email });
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date));
  return { today: d(now), events, paths };
}

/* ---------- An example client, to see the portal from both sides ---------- */

/**
 * Flow Yoga (example): signed, paid the first payment, details sent, a branded review demo built and one change asked
 * for. Its email is at example.com, so nothing is ever sent, and Stripe is never called for it. Making it again
 * replaces the last one.
 */
async function makeExample(env) {
  env = quiet(env);
  for (const k of await listAll(env.CLIENTS, 'client:')) if (k.metadata && k.metadata.example) await removeClient(env, k.name.slice(7));
  const now = Date.now();
  const ago = (d, h = 10) => new Date(now - d * DAY + (h - 12) * 3600_000).toISOString();
  const email = 'ana@example.com';
  const brand = { colour: '#5B3A6B', accent: '#E8C9A0', font: 'elegant' };
  const jtoken = await touchJourney(env, { email, name: 'Ana Ruiz', studio: 'Flow Yoga', kind: 'yoga', brand,
    demo: { member_url: `${(env.BOOKING_URL || '').replace(/\/$/, '')}/?s=yue-float`, admin_url: `${(env.BOOKING_URL || '').replace(/\/$/, '')}/admin/?s=yue-float`, expires_at: ago(-20) },
    call: { at: ago(12, 11), cancelled: false },
    // The overview made after their call, sent the same day: in their history once they've signed.
    tailored: { system: 'Mindbody', system_other: '', cost: 260, picks: ['app', 'site', 'dd', 'packs', 'waitlist', 'move', 'costs', 'own'], when: 'contract', month: new Date(now + 40 * DAY).toISOString().slice(0, 7), note: 'Lovely to talk, Ana. Here is everything we covered, and what it would cost.', order: { tier: 'studio', apps: true, site: true, plan: '12', care: true, founding: false }, call_at: ago(12, 11), prepared_at: ago(12, 14), sent_at: ago(12, 15) } });
  const c = {
    id: token().slice(0, 16), token: jtoken || token(), created_at: ago(10), stage: 'review', example: true,
    studio: 'Flow Yoga', name: 'Ana Ruiz', email, phone: '07700 900123', ref: '', kind: 'yoga',
    order: { tier: 'studio', apps: true, site: true, plan: '12', care: true, founding: false },
    party: { legal_name: 'Flow Yoga Ltd', address: '12 Northcote Road, London SW11', company_number: '', locations: 'Clapham', care: true },
    notes: 'An example, to see the portal as a client does. Safe to change or remove.', log: [],
    brief: {
      studio: { tagline: 'Slow flow, reformer and breath in Clapham', about: 'A small, calm studio above a bakery on Northcote Road: vinyasa, yin, reformer and breathwork, with no more than twelve people in a class.', address: '12 Northcote Road, London SW11', hours: 'Weekdays 7am to 9pm, weekends 8am to 2pm', email: 'hello@flowyoga.example', phone: '020 7946 0000', instagram: '@flowyoga.example' },
      brand: { ...brand },
      classes: [{ name: 'Slow flow', minutes: '60', capacity: '12', description: 'Unhurried vinyasa for every level.' }, { name: 'Yin', minutes: '75', capacity: '12', description: 'Long holds, lights low.' }, { name: 'Reformer', minutes: '50', capacity: '6', description: 'Strength and control on the reformer.' }, { name: 'Breathwork', minutes: '45', capacity: '10', description: 'Guided breathing to settle the week.' }],
      timetable: [{ day: 'Monday', time: '07:00', class: 'Slow flow', teacher: 'Ana Ruiz' }, { day: 'Monday', time: '18:30', class: 'Reformer', teacher: 'Leo Hart' }, { day: 'Wednesday', time: '19:00', class: 'Yin', teacher: 'Ana Ruiz' }, { day: 'Saturday', time: '09:00', class: 'Slow flow', teacher: 'Mae Okafor' }, { day: 'Sunday', time: '17:00', class: 'Breathwork', teacher: 'Mae Okafor' }],
      memberships: [{ name: 'Unlimited', price: '135', includes: 'Every mat class and two reformer classes a month' }, { name: 'Eight a month', price: '95', includes: 'Any eight classes' }],
      packs: [{ name: 'Intro week', price: '25', sessions: '7', valid_days: '7' }, { name: 'Five classes', price: '80', sessions: '5', valid_days: '60' }, { name: 'Drop-in', price: '19', sessions: '1', valid_days: '30' }],
      team: [{ name: 'Ana Ruiz', role: 'Owner and teacher', bio: 'Teaching for twelve years.' }, { name: 'Leo Hart', role: 'Reformer teacher' }, { name: 'Mae Okafor', role: 'Yoga and breathwork' }],
      website: { domain: 'flowyoga.example', pages: 'Home, timetable, prices, teachers, contact' },
    },
    brief_saved: ago(5), brief_submitted: ago(5), build_open: true,
    accounts: { cloudflare: true, stripe: true, resend: true, domain: true, apple: true, google: true, ico: true },
    go_live: new Date(now + 21 * DAY).toISOString().slice(0, 10),
    requests: [{ text: 'Could the Intro week offer show first on the prices page?', at: ago(1, 15) }],
  };
  c.signed = { name: 'Ana Ruiz', title: 'Owner', at: ago(9), version: VERSION, email, ip: '', agent: 'example' };
  c.countersigned = { name: env.SIGNER_NAME || 'Tim Allan', title: 'Founder', at: ago(8) };
  const copy = agreementHtml(c, env, c.party);
  c.signed.sha256 = await sha256(copy);
  const q = quote(c.order);
  c.invoices = [
    { ref: 'first', kind: 'invoice', label: `Start payment (${q.months} month plan)`, amount: q.first, status: 'paid', at: ago(9), paid_at: ago(8) },
    { ref: 'mandate', kind: 'mandate', label: 'Direct Debit for your later payments', amount: 0, status: 'active', at: ago(9), terms: scheduleTerms(q, true) },
  ];
  // Their logo, from the site, as if they'd uploaded it.
  let logo = null;
  try { const r = env.ASSETS ? await env.ASSETS.fetch(new Request(`${origin(env)}/img/example/flow-yoga-logo.png`)) : null; logo = r && r.ok ? await r.arrayBuffer() : null; } catch { logo = null; }
  c.files = [];
  if (logo && logo.byteLength) {
    const meta = { id: token().slice(0, 12), section: 'logo', name: 'flow-yoga-logo.png', type: 'image/png', size: logo.byteLength, at: ago(6) };
    await env.CLIENTS.put(`file:${c.id}:${meta.id}`, logo, { metadata: meta });
    c.files.push(meta);
  }
  // Their review demo, built from their details in their colours; yue float, the sample studio, if the booking app can't be reached.
  try { await buildDemo(env, c); } catch { const app = (env.BOOKING_URL || '').replace(/\/$/, ''); c.demo = { slug: 'yue-float', member_url: `${app}/?s=yue-float`, admin_url: `${app}/admin/?s=yue-float`, at: ago(2) }; }
  c.stage = 'review';
  c.review_sent = ago(2);
  c.log = [[10, 'Agreement offered: ' + payLine(q)], [9, 'Signed by Ana Ruiz'], [8, 'Countersigned'], [8, `Paid: ${gbp(q.first)} (Start payment)`], [8, 'Direct Debit set up for later payments'],
    [6, 'Logo uploaded'], [5, 'Details sent'], [3, 'Demo built from their details'], [2, 'Sent for review']].map(([d, what]) => ({ at: ago(d, 11), what }));
  await env.CLIENTS.put(`signed:${c.id}`, copy);
  await env.CLIENTS.put(`token:${c.token}`, c.id);
  await save(env, c);
  if (!(await messagesFor(env, email)).length) {
    await addMessage(env, email, 'taal', 'Hi Ana, your review demo is ready: it is linked under Your app. Have a look round as a member and in the back office, and tell us anything you would like changed.');
    await addMessage(env, email, 'them', 'Looks lovely! One thing: could the Intro week offer show first on the prices page?');
  }
  return json({ ok: true, client: await full(env, c) });
}

async function removeClient(env, id) {
  const c = await load(env, id);
  if (!c || !c.example) return;
  for (const f of c.files || []) await env.CLIENTS.delete(`file:${id}:${f.id}`);
  await env.CLIENTS.delete(`signed:${id}`);
  await env.CLIENTS.delete(`token:${c.token}`);
  await env.CLIENTS.delete(`client:${id}`);
}

/* ---------- Storage ---------- */

async function load(env, id) {
  const raw = await env.CLIENTS.get(`client:${id}`);
  return raw ? JSON.parse(raw) : null;
}

async function byToken(env, t) {
  if (!env.CLIENTS || !/^[a-f0-9]{32}$/.test(t)) return null;
  const id = await env.CLIENTS.get(`token:${t}`);
  return id ? load(env, id) : null;
}

async function save(env, c) {
  const now = new Date().toISOString();
  // When the stage last moved, so the list can show who's been stuck longest.
  if (c.stage_seen !== c.stage) { c.stage_at = c.stage_seen === undefined ? c.stage_at || c.updated_at || c.created_at : now; c.stage_seen = c.stage; }
  c.updated_at = now;
  await env.CLIENTS.put(`client:${c.id}`, JSON.stringify(c), { metadata: listMeta(c) });
}

/** What the clients list shows without opening each record. */
function listMeta(c) {
  const sch = scheduleOf(c);
  return { id: c.id, studio: c.studio, name: c.name, email: c.email, stage: c.stage, ref: c.ref, example: !!c.example, created_at: c.created_at, updated_at: c.updated_at,
    countersigned: !!c.countersigned, waiting: waitingOn(c), go_live: c.live_at ? String(c.live_at).slice(0, 10) : c.go_live || '',
    owed: sch.rows.filter((r) => r.status === 'due').reduce((t, r) => t + (r.amount || 0), 0), left: sch.left, stage_at: c.stage_at || c.created_at,
    requests: (c.requests || []).filter((r) => !r.done_at).length };
}

/**
 * Needs you now: everything waiting on Tim, most urgent first. Calls today, overviews to send after a call, a summary
 * on hold, client steps that are his, money owed, agreements unsigned for five days and partner lists to check.
 */
async function needs(env, now = Date.now()) {
  const out = [];
  const add = (rank, kind, who, what, at, extra = {}) => out.push({ rank, kind, who, what, at, ...extra });
  const ukDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const ukTime = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
  const clients = await listClients(env);
  const hasClient = new Set(clients.map((c) => String(c.email || '').toLowerCase()));
  if (env.ENQUIRIES) {
    for (const k of await listAll(env.ENQUIRIES, 'lead:')) {
      const m = k.metadata || {};
      if (m.type !== 'call' || !m.booked || m.cancelled || m.closed || !m.call_at) continue;
      const t = Date.parse(m.call_at);
      const lead = k.name.slice(5);
      const who = m.studio || m.name || m.email;
      if (ukDay(t) === ukDay(now) && t > now - 3600_000) add(0, 'call', who, `Call today at ${ukTime(t)}`, m.call_at, { lead, example: !!m.example });
      if (t > now - 3600_000 || t < now - 21 * 86400_000 || hasClient.has(String(m.email || '').toLowerCase())) continue;
      if (m.summary_hold && !m.summary_at) add(1, 'lead', who, 'Call summary on hold: add your note or let it go', m.call_at, { lead, example: !!m.example });
      const token = m.email ? await env.ENQUIRIES.get(`jye:${String(m.email).toLowerCase().trim()}`) : '';
      const j = token ? await journeyByToken(env, token) : null;
      const sent = j && j.tailored && j.tailored.sent_at;
      if (!sent) add(1, 'lead', who, 'Tick through the call and send their overview', m.call_at, { lead, example: !!m.example });
      else if (now - Date.parse(sent) > 5 * 86400_000) add(3, 'lead', who, 'Overview sent 5+ days ago, no agreement yet: follow up or send one', sent, { lead, example: !!m.example });
    }
  }
  for (const meta of clients) {
    const c = 'owed' in meta ? meta : await load(env, meta.id).then((x) => (x ? listMeta(x) : null));
    if (!c) continue;
    const who = c.studio;
    if (/^You/.test(c.waiting || '')) add(1, 'client', who, String(c.waiting).replace(/^You:\s*/, '').replace(/^./, (x) => x.toUpperCase()), c.stage_at || c.updated_at, { id: c.id, example: !!c.example });
    if (c.owed > 0) add(2, 'money', who, `${gbp(c.owed)} due`, c.updated_at, { id: c.id, example: !!c.example });
    if (c.stage === 'offered' && now - Date.parse(c.created_at) > 5 * 86400_000) add(3, 'client', who, `Agreement unsigned for ${Math.floor((now - Date.parse(c.created_at)) / 86400_000)} days: chase`, c.created_at, { id: c.id, example: !!c.example });
  }
  const waiting = {};
  for (const k of await listAll(env.CLIENTS, 'plist:')) if (k.metadata && k.metadata.status === 'waiting') { const code = k.name.split(':')[1]; waiting[code] = (waiting[code] || 0) + 1; }
  for (const [code, n] of Object.entries(waiting)) {
    const pt = JSON.parse((await env.CLIENTS.get(`partner:${code}`)) || 'null');
    add(2, 'partner', pt ? pt.name : code, `${n} studio list${n === 1 ? '' : 's'} to check`, '', { code });
  }
  return out.sort((a, b) => a.rank - b.rank || String(a.at).localeCompare(String(b.at)));
}

/** One line for the list: who the next step is waiting on. */
function waitingOn(c) {
  if (c.stage === 'offered') return 'Them: to sign';
  if (c.signed && !c.countersigned) return 'You: to countersign';
  if ((c.stage === 'signed' || c.stage === 'building') && !c.brief_submitted && !c.demo) return 'Them: their details';
  if (c.stage === 'building') return 'You: build the demo';
  if (c.stage === 'review') return (c.requests || []).some((r) => !r.done_at && r.at > c.review_sent) ? 'You: their changes' : 'Them: to review';
  if (c.stage === 'approved') return 'You: go-live';
  return '';
}

async function listClients(env) {
  if (!env.CLIENTS) return [];
  const keys = await listAll(env.CLIENTS, 'client:');
  const out = [];
  // Records saved before the list showed money and dates are read once in full.
  for (const k of keys) {
    const m = k.metadata || {};
    if ('owed' in m) out.push({ id: k.name.slice(7), ...m });
    else { const c = await load(env, k.name.slice(7)); if (c) out.push(listMeta(c)); }
  }
  return out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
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

/** Everything about one studio, for you. */
async function full(env, c) {
  const j = (await journeyByToken(env, c.token).catch(() => null)) || (await journeyByToken(env, await journeyToken(env, c.email)).catch(() => null));
  return { ...c, brand: brandOf(c, j), before: j ? { ...journeyView(j, env), overview_pdf: j.tailored && j.tailored.pdf ? j.tailored.pdf.name : '', overview_saved: !!(j.tailored && (j.tailored.prepared_at || j.tailored.pdf)), overview_url: j.tailored && (j.tailored.prepared_at || j.tailored.pdf) ? `${origin(env)}/overview/${j.token}` : '' } : null, schedule: scheduleOf(c), stripe: !!env.STRIPE_SECRET_KEY, portal_url: portalUrl(env, c), agreement_url: `${origin(env)}/agreement/${c.token}`, quote: quote(c.order), pay_line: payLine(quote(c.order)), missing: missing(c), needs: accountsFor(c), waiting: waitingOn(c) };
}

function log(c, what) {
  c.log = [...(c.log || []), { at: new Date().toISOString(), what }].slice(-200);
}

/** The signature lines in a signed copy, brought up to date with the countersignature. */
function withSignatures(copy, c, env) {
  if (!c.countersigned) return copy;
  return copy.replace(/<div class="sig sig-empty"><p>Signed for taal: waiting<\/p><\/div>/,
    `<div class="sig"><p class="sig-name">${esc(c.countersigned.name)}</p><p>${esc(c.countersigned.title ? `${c.countersigned.title}, ` : '')}signed for taal on ${esc(new Date(c.countersigned.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }))}</p></div>`);
}

function audit(c) {
  if (!c.signed) return '';
  const when = (iso) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/London' });
  return `<div class="audit"><b>Signing record.</b> Signed electronically by ${esc(c.signed.name)} (${esc(c.signed.email)}) by typing their name and ticking to agree, on ${esc(when(c.signed.at))} UK time, from IP address ${esc(c.signed.ip || 'not recorded')}. Agreement version ${esc(c.signed.version)}; fingerprint of the signed text (SHA-256) ${esc(c.signed.sha256 || '')}.${c.countersigned ? ` Countersigned for taal by ${esc(c.countersigned.name)} on ${esc(when(c.countersigned.at))}.` : ''}</div>`;
}

/* ---------- Helpers ---------- */

class Reply { constructor(res) { this.res = res; } }
function fail(status, error) { throw new Reply(json({ error }, status)); }
function json(b, status = 200) {
  return new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
function admin(request, env) {
  const auth = request.headers.get('authorization') || '';
  return env.ADMIN_KEY && env.ADMIN_KEY.length >= 16 && timingSafe(auth, `Bearer ${env.ADMIN_KEY}`);
}
const origin = (env) => (env.PUBLIC_URL || 'https://taal.solutions').replace(/\/$/, '');
function token() { return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function hmacHex(secret, data) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function timingSafe(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
