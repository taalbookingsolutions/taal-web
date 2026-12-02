/**
 * One private page for a studio from its first demo to going live. The link is made the first time someone builds a
 * demo or books a call, and stays the same when they're offered an agreement (the client portal takes it over), so
 * taal.solutions/client/<token> always shows where they are, what's needed from them and what comes next.
 *
 * Kept in ENQUIRIES (a year, like the leads):
 *   jy:<token>   { token, email, name, studio, kind, ref, demo, call, created_at }
 *   jye:<email>  the token for that email
 */
const YEAR = 365 * 86400;
const norm = (e) => String(e || '').trim().toLowerCase();

function newToken() {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Their journey, made if it's new; what's given is added to it. Returns the token. */
export async function touchJourney(env, { email, name = '', studio = '', kind = '', ref = '', demo = null, call = null, brand = null, tailored = null }) {
  if (!env.ENQUIRIES || !email) return '';
  const e = norm(email);
  let token = await env.ENQUIRIES.get(`jye:${e}`);
  let j = token ? JSON.parse((await env.ENQUIRIES.get(`jy:${token}`)) || 'null') : null;
  if (!j) {
    token = newToken();
    j = { token, email: e, created_at: new Date().toISOString() };
  }
  if (name && !j.name) j.name = name;
  if (studio) j.studio = studio;
  if (kind) j.kind = kind;
  if (ref && !j.ref) j.ref = ref;
  if (demo) j.demo = demo;
  if (call) j.call = { ...(j.call || {}), ...call };
  if (brand) j.brand = brand;
  if (tailored) j.tailored = { ...(j.tailored || {}), ...tailored };
  j.updated_at = new Date().toISOString();
  await env.ENQUIRIES.put(`jy:${token}`, JSON.stringify(j), { expirationTtl: YEAR });
  await env.ENQUIRIES.put(`jye:${e}`, token, { expirationTtl: YEAR });
  return token;
}

export async function journeyByToken(env, token) {
  if (!env.ENQUIRIES || !/^[a-f0-9]{32}$/.test(token || '')) return null;
  return JSON.parse((await env.ENQUIRIES.get(`jy:${token}`)) || 'null');
}

/** The token already given to this email, for the client portal to carry on with. */
export async function journeyToken(env, email) {
  return env.ENQUIRIES ? (await env.ENQUIRIES.get(`jye:${norm(email)}`)) || '' : '';
}

export function journeyUrl(env, token) {
  return token ? `${(env.PUBLIC_URL || 'https://taal.solutions').replace(/\/$/, '')}/client/${token}` : '';
}

/** What their page shows before an agreement: their demo, their call and what's next. */
export function journeyView(j, env, extra = {}) {
  const live = j.demo && j.demo.expires_at && Date.parse(j.demo.expires_at) > Date.now();
  const upcoming = j.call && j.call.at && !j.call.cancelled && Date.parse(j.call.at) > Date.now() - 3600_000;
  return {
    lead: true,
    studio: j.studio || '', name: j.name || '', email: j.email, kind: j.kind || '',
    stage: j.call && j.call.at && !j.call.cancelled ? 'call' : 'demo',
    demo: j.demo ? { member_url: j.demo.member_url, admin_url: j.demo.admin_url, expires_at: j.demo.expires_at, live: !!live } : null,
    call: j.call && j.call.at ? { at: j.call.at, cancelled: !!j.call.cancelled, upcoming: !!upcoming } : null,
    overview: j.tailored && j.tailored.sent_at ? { url: `${(env.PUBLIC_URL || 'https://taal.solutions').replace(/\/$/, '')}/overview/${j.token}`, sent_at: j.tailored.sent_at, pdf: !!j.tailored.pdf } : null,
    brand: j.brand ? { colour: /^#[0-9a-f]{6}$/i.test(j.brand.colour || '') ? j.brand.colour : '', accent: /^#[0-9a-f]{6}$/i.test(j.brand.accent || '') ? j.brand.accent : '', font: j.brand.font || '', logo: '' } : null,
    contact: env.CONTACT_EMAIL || '',
    ...extra,
  };
}
