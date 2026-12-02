/**
 * taal's prices, the same as the pricing section on the website (public/index.html, ITEMS) and, for
 * trainers and therapists, the /solo page (tools/studio_pages.py, SOLO_PRICE).
 * All in pounds, including VAT. The showcase studio offer (the founding flag) takes 30% off setup, item by item.
 */
export const ITEMS = {
  base: { label: 'Booking system', once: 1900, p12: { start: 400, monthly: 150 }, p24: { start: 300, monthly: 90 } },
  apps: { label: 'Your own apps', once: 1000, p12: { start: 200, monthly: 85 }, p24: { start: 100, monthly: 50 } },
  site: { label: 'Website', once: 800, p12: { start: 200, monthly: 65 }, p24: { start: 200, monthly: 35 } },
};
export const CARE = { base: 30, apps: 40 };
/**
 * A personal trainer or therapist working on their own (the /solo page): about half, with no website
 * item. Brand, website and photography are quoted for them and added as extras, paid once.
 */
export const SOLO_ITEMS = {
  base: { label: 'Booking platform', once: 950, p12: { start: 200, monthly: 75 }, p24: { start: 150, monthly: 45 } },
  apps: { label: 'Your own app', once: 500, p12: { start: 100, monthly: 40 }, p24: { start: 50, monthly: 25 } },
};
export const SOLO_CARE = { base: 15, apps: 20 };
export const BRAND_EXTRAS = ['Brand identity', 'Website', 'Photography'];
export const TIERS = { studio: 'Studio', solo: 'Trainer or therapist' };
export const itemsFor = (tier) => (tier === 'solo' ? SOLO_ITEMS : ITEMS);
export const careFor = (tier) => (tier === 'solo' ? SOLO_CARE : CARE);

/** An order as sent from the admin page, made safe: the tier, the choices and any quoted extras. */
export function cleanOrder(b = {}) {
  const tier = b.tier === 'solo' ? 'solo' : 'studio';
  const extras = (Array.isArray(b.extras) ? b.extras : []).slice(0, 5)
    .map((x) => ({ label: String(x?.label ?? '').trim().slice(0, 60), amount: Math.round(Math.min(Math.max(Number(x?.amount) || 0, 0), 20000)) }))
    .filter((x) => x.label && x.amount > 0);
  return {
    tier, apps: b.apps === true, site: tier === 'studio' && b.site === true,
    plan: ['12', '24'].includes(String(b.plan)) ? String(b.plan) : 'once', founding: b.founding === true, care: b.care === true,
    ...(extras.length ? { extras } : {}),
  };
}
export const FOUNDING_OFF = 0.3;
export const PLANS = { once: 'Once, in two parts', '12': 'Over 12 months', '24': 'Over 24 months' };

/**
 * What a studio, trainer or therapist pays, from their choices:
 * { tier: 'studio' | 'solo', apps, site, plan: 'once' | '12' | '24', founding, extras: [{ label, amount }] }.
 * Extras (a trainer's brand, website or photography, as quoted) are paid once: with setup when paying once,
 * and in full with the start payment on a monthly plan. The showcase studio offer is off setup only.
 */
export function quote({ tier = 'studio', apps = false, site = false, plan = 'once', founding = false, extras = [] } = {}) {
  const ITEMS_ = itemsFor(tier);
  const keys = ['base', ...(apps ? ['apps'] : []), ...(site && tier !== 'solo' ? ['site'] : [])];
  const cut = (v) => Math.round(v * (founding ? 1 - FOUNDING_OFF : 1));
  const months = plan === '12' ? 12 : plan === '24' ? 24 : 0;
  const lines = keys.map((k) => {
    const it = ITEMS_[k];
    const once = cut(it.once);
    const p = months ? it[`p${months}`] : null;
    return { key: k, label: it.label, once, start: p ? cut(p.start) : 0, monthly: p ? cut(p.monthly) : 0 };
  });
  for (const [i, x] of (extras || []).entries()) lines.push({ key: `extra${i}`, label: x.label, once: x.amount, start: months ? x.amount : 0, monthly: 0, extra: true });
  const sum = (f) => lines.reduce((t, l) => t + l[f], 0);
  const once = sum('once'), start = sum('start'), monthly = sum('monthly');
  const total = months ? start + monthly * months : once;
  // Paying once: half when they sign, the rest at go-live (the odd pound goes on the first).
  const first = months ? start : Math.ceil(once / 2);
  const last = months ? 0 : once - first;
  const care = careFor(tier);
  return { tier: tier === 'solo' ? 'solo' : 'studio', keys, lines, plan: months ? String(months) : 'once', months, once, start, monthly, total, first, last, care: apps ? care.apps : care.base, founding: !!founding };
}

export const gbp = (n) => '£' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });

/** One line in plain words, e.g. "£800 when you sign, then £300 a month for 12 months (£4,400 in total)". */
export function payLine(q) {
  if (q.months) return `${gbp(q.start)} when you sign, then ${gbp(q.monthly)} a month for ${q.months} months from go-live (${gbp(q.total)} in total)`;
  return `${gbp(q.total)}: ${gbp(q.first)} when you sign and ${gbp(q.last)} when you go live`;
}
