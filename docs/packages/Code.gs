/**
 * Packages on the way: reads shipping emails in THIS Gmail account (read-only)
 * and sends the list of packages to a Home Assistant webhook.
 *
 * Project Settings > Script properties:
 *   WEBHOOK_URL   https://<your home assistant>/api/webhook/<secret id>
 * Then run `preview` (shows the list, sends nothing) and `setup` (sends it and
 * repeats every 10 minutes). `stop` ends it.
 *
 * Only shop, contents, status, dates and the tracking number leave Gmail,
 * never the email itself. Tracking links are built here from the number; a
 * link found in an email is never passed on.
 */
const VERSION = 2; // raise when parse() changes: emails are then read again
const DAYS = 21;
const MAX_MESSAGES = 300;

const QUERY =
  `newer_than:${DAYS}d -category:promotions -category:social -in:chats -from:me {` +
  ['shipped', 'shipment', 'shipping', 'delivered', 'delivery', 'arriving', 'arrived', 'tracking',
    'package', 'transit', 'dispatched', '"on the way"', '"on its way"']
    .map((w) => `subject:${w}`).join(' ') +
  // "Your gear's here": the subject says nothing, the text does
  ' "package has arrived" "package has been delivered" "package was delivered" "order has arrived"' +
  ' "order has been delivered" "order was delivered" "shipment has arrived" "shipment has been delivered"' +
  ' from:mcinfo@ups.com from:auto-reply@tracking.usps.com from:TrackingUpdates@fedex.com}';

/* ---------- run these ---------- */

function setup() {
  webhookUrl_();
  stop();
  push();
  ScriptApp.newTrigger('push').timeBased().everyMinutes(10).create();
  console.log('Done. The list was sent, and will be sent every 10 minutes.');
}

function stop() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'push')
    .forEach((t) => ScriptApp.deleteTrigger(t));
}

function preview() {
  const items = collect_();
  console.log(`${items.length} package(s)`);
  items.forEach((p) => console.log(JSON.stringify(p)));
}

function push() {
  const url = webhookUrl_();
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ v: 1, items: collect_() }),
    muteHttpExceptions: true,
    followRedirects: false,
  });
  // never put the address in the error: it holds the secret id
  if (res.getResponseCode() !== 200) {
    throw new Error(`Home Assistant answered ${res.getResponseCode()}`);
  }
}

/* ---------- Gmail ---------- */

function webhookUrl_() {
  const url = (PropertiesService.getScriptProperties().getProperty('WEBHOOK_URL') || '').trim();
  if (!/^https:\/\/[^/]+\/api\/webhook\/.{20,}$/.test(url)) {
    throw new Error('Set the script property WEBHOOK_URL first (Project Settings > Script properties).');
  }
  return url;
}

/**
 * Every email is read once: what parse() found is kept in the script
 * properties, so a run stays far below Google's daily run-time limit. The
 * cache can be deleted at any time.
 */
function collect_() {
  const store = PropertiesService.getScriptProperties();
  const all = store.getProperties();
  const prefix = `m${VERSION}:`;
  const ids = [];
  let pageToken;
  do {
    const page = Gmail.Users.Messages.list('me', { q: QUERY, maxResults: 100, pageToken });
    (page.messages || []).forEach((m) => ids.push(m.id));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < MAX_MESSAGES);

  const fresh = {};
  const events = [];
  ids.forEach((id) => {
    let e = all[prefix + id];
    if (e === undefined) {
      e = JSON.stringify(parse(readMessage_(id)));
      fresh[prefix + id] = e;
    }
    e = JSON.parse(e);
    if (e) events.push(e);
  });
  if (Object.keys(fresh).length) store.setProperties(fresh);
  const keep = new Set(ids.map((id) => prefix + id));
  Object.keys(all)
    .filter((k) => /^m\d+:/.test(k) && !keep.has(k))
    .forEach((k) => store.deleteProperty(k));
  return group(events, Date.now());
}

function readMessage_(id) {
  const m = Gmail.Users.Messages.get('me', id, { format: 'full' });
  const head = {};
  (m.payload.headers || []).forEach((h) => (head[h.name.toLowerCase()] = h.value));
  const out = { id, t: Number(m.internalDate), from: head.from || '', subject: head.subject || '', text: '', html: '' };
  const walk = (p) => {
    if (p.body && p.body.data && !p.filename) {
      if (p.mimeType === 'text/plain') out.text += decode_(p.body.data);
      if (p.mimeType === 'text/html') out.html += decode_(p.body.data);
    }
    (p.parts || []).forEach(walk);
  };
  walk(m.payload);
  return out;
}

function decode_(data) {
  // the Gmail service hands the body over as bytes; the plain API as base64
  const bytes = typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data;
  return Utilities.newBlob(bytes).getDataAsString('UTF-8');
}

/* ---------- one email -> what it says (no Google services below) ---------- */

const CARRIERS = { 'ups.com': 'UPS', 'usps.com': 'USPS', 'fedex.com': 'FedEx', 'dhl.com': 'DHL' };
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** @returns null when the email is not about a package on its way to you */
function parse(m) {
  const subject = clean_(m.subject);
  const addr = ((m.from.match(/<([^>]+)>/) || [])[1] || m.from).trim().toLowerCase();
  const domain = addr.split('@')[1] || '';
  const sender = clean_(m.from.replace(/<[^>]*>/, '').replace(/"/g, '')) || domain;
  const amazon = /(^|\.)amazon\.[a-z.]+$/.test(domain);
  const carrier = Object.keys(CARRIERS).find((d) => domain === d || domain.endsWith(`.${d}`));
  let status = statusOf_(subject);
  // a subject without news: only "your package has arrived" in the text counts
  const byText = !status && !amazon && !carrier && !NOT_NEWS.test(subject);
  if (!status && !byText) return null;

  const plain = clean_(m.text);
  const body = `${plain} ${stripHtml_(m.html)}`;
  if (byText) {
    if (!ARRIVED.test(body)) return null;
    status = 'delivered';
  }
  const e = { m: m.id, t: m.t, status, from: domain };

  if (amazon) {
    // A box can hold several orders. "Shipped" and "Delivered" may then name
    // different ones, each with its own shipment id: keep every order number.
    const raw = `${m.text} ${m.html}`.replace(/&amp;/g, '&');
    const ship = (raw.match(/[?&]shipmentId=([A-Za-z0-9]{5,20})/) || [])[1];
    if (!ship) return null;
    const order = (raw.match(/[?&]orderId=([\d-]{10,25})/) || [])[1];
    e.shop = 'Amazon';
    e.carrier = 'Amazon';
    e.track = `AMZ-${ship}`;
    if (order) {
      e.order = order;
      e.url = `https://www.amazon.com/progress-tracker/package?orderId=${order}&shipmentId=${ship}`;
    }
    e.orders = [...new Set(raw.match(/(?<!\d)\d{3}-\d{7}-\d{7}(?!\d)/g) || [])].slice(0, 6);
    const what = subject.match(/:\s*(.+)$/);
    if (what) e.what = cut_(what[1].replace(/^"|"$/g, ''), 80);
    const to = m.text.match(/^\s*([^\n]{2,30}?) - [A-Z][A-Z .'-]+, [A-Z]{2}\s*$/m);
    if (to) e.to = clean_(to[1]);
  } else {
    Object.assign(e, tracking_(subject, body));
    const order = orderNo_(subject) || orderNo_(body);
    if (order) e.order = order;
    if (carrier) {
      if (!e.track) return null; // carrier advertising and account mail
      e.carrier = CARRIERS[carrier];
      const by = body.match(/(?:Shipped from:?|\bFrom)\s+([A-Z0-9][A-Z0-9 &.,'’-]{2,40}?)(?=\s+(?:Estimated|Delivered|Expected|Scheduled|Tracking|Track|[A-Z]{2}\s+\d{5})\b)/)
        || body.match(/\bYour ([A-Z0-9][A-Z0-9 &.,'’-]{2,40}) package\b/);
      if (by) e.shop = cut_(title_(by[1]), 40);
    } else {
      const evidence = e.track || e.order || /\byour\b.*\b(order|package|shipment)\b/i.test(subject);
      if (!evidence) return null;
      if (byText) {
        if (!e.track && !e.order) return null;
        e.byText = true;
      }
      const seller = domain.endsWith('paypal.com') && body.match(/\|?\s*([^|.]{2,40}?) added shipping details/);
      e.shop = cut_(seller ? clean_(seller[1]).replace(/^(?:\S*\d{5}\S*\s+)+/, '') : sender, 40);
      if (e.order) e.what = `Order ${e.order}`;
    }
  }
  if (status !== 'delivered') Object.assign(e, eta_(`${subject} . ${body}`, m.t));
  if (e.status === 'shipped' && e.eta === day_(m.t) && carrier) e.status = 'out';
  return e;
}

const NOT_NEWS = /\b(refund|return(ed|s)?|cancel+ed|cancel+ation|review|rate|feedback)\b/i;
// not "once your package has arrived", not a return that reached the shop
const ARRIVED = /(?<!\b(?:once|when|after|if|until|before|unless) )\byour (?:order|package|shipment) (?:has|was) (?:now )?(?:been )?(?:successfully )?(?:delivered|arrived)\b(?! (?:back )?(?:at|to) (?:our|the) )/i;

function statusOf_(s) {
  if (NOT_NEWS.test(s)) return null;
  const notYet = /delivered (by|in time|for|before)\b|to be delivered|get .*delivered|not (be )?delivered|un(able|deliver)|attempt/i;
  if (/\bdelivered\b|\b(has|have) arrived\b/i.test(s) && !notYet.test(s)) return 'delivered';
  if (/out for delivery|(arriving|will arrive|arrives) today|delivery today/i.test(s)) return 'out';
  if (/\bshipped\b|\bshipment\b|on (its|the|their) way|in transit|dispatched|about to ship|get ready for your package|expected delivery|scheduled for delivery|delivery (update|date)|\barriving\b|\bwill arrive\b|\btracking (number|info)/i.test(s)) return 'shipped';
  return null;
}

function tracking_(subject, body) {
  // numbers in the text first; inside long links only if there is no other
  const noLinks = `${subject} ${body.replace(/https?:\/\/\S+/g, ' ')}`;
  for (const s of [noLinks, body]) {
    let r = s.match(/(?<![A-Za-z0-9])1Z[0-9A-Z]{16}(?![A-Za-z0-9])/);
    if (r) return { carrier: 'UPS', track: r[0], url: `https://www.ups.com/track?tracknum=${r[0]}` };
    r = s.match(/(?<![A-Za-z0-9])9[2-5]\d{18,24}(?![A-Za-z0-9])/);
    if (r) return { carrier: 'USPS', track: r[0], url: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${r[0]}` };
    r = s.match(/(?<![A-Za-z0-9])TBA\d{9,15}(?![A-Za-z0-9])/);
    if (r) return { carrier: 'Amazon', track: r[0], url: `https://track.amazon.com/tracking/${r[0]}` };
    r = /fedex/i.test(s) && s.match(/(?<![A-Za-z0-9])(\d{12}|\d{15})(?![A-Za-z0-9])/);
    if (r) return { carrier: 'FedEx', track: r[1], url: `https://www.fedex.com/fedextrack/?trknbr=${r[1]}` };
  }
  const g = noLinks.match(/tracking\s*(?:number|no\.?|#)\s*:?\s*([A-Z0-9]{10,30})(?![A-Za-z0-9])/i);
  return g && (g[1].match(/\d/g) || []).length >= 6 ? { track: g[1].toUpperCase() } : {};
}

function orderNo_(s) {
  const r = s.match(/\border\s*\(?\s*(?:#|number|no\.)?\s*:?\s*#?\s*([A-Z]{0,3}\d[\d-]{3,20})(?![A-Za-z0-9])/i)
    || (s.length < 200 && s.match(/#\s?([A-Z]{0,3}\d{5,15})\b/));
  return r ? r[1].toUpperCase() : null;
}

/** the promised day, as a date: "tomorrow" is counted from the email's own day */
function eta_(s, t) {
  const today = day_(t);
  const when = '(today|tomorrow|overnight|(?:(?:sun|mon|tues|wednes|thurs|fri|satur)day,?\\s+)?(?:\\d{1,2}/\\d{1,2}/\\d{4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.? \\d{1,2}(?:,? \\d{4})?)|(?:sun|mon|tues|wednes|thurs|fri|satur)day)';
  const re = new RegExp(`\\b(?:arriv\\w*|deliver\\w*|expected|estimated|scheduled)\\b[^.]{0,45}?\\b${when}\\b(?:\\s*(?:-|–|to)\\s*${when}\\b)?`, 'gi');
  let r;
  let out = {};
  while ((r = re.exec(s))) {
    const d = date_(r[2] || r[1], today) || date_(r[1], today);
    if (!d || d < today || d > addDays_(today, 60)) continue;
    // the first date counts; a later mention of the same day may add the hours
    if (!out.eta) out = { eta: d };
    else if (out.eta !== d) continue;
    const w = s.slice(r.index + r[0].length, r.index + r[0].length + 60)
      .match(/^[^.]{0,25}?(\d{1,2}(?::\d\d)?\s*[ap]\.?m\.?)\s*(?:-|–|to|and)\s*(\d{1,2}(?::\d\d)?\s*[ap]\.?m\.?)/i);
    if (w) {
      out.window = `${time_(w[1])} – ${time_(w[2])}`;
      break;
    }
  }
  return out;
}

function date_(w, today) {
  w = w.toLowerCase();
  if (w === 'today') return today;
  if (w === 'tomorrow' || w === 'overnight') return addDays_(today, 1);
  let r = w.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (r) return iso_(r[3], r[1], r[2]);
  r = w.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:,? (\d{4}))?/);
  if (r) {
    const mon = MONTHS.indexOf(r[1]) + 1;
    const year = Number(today.slice(0, 4));
    if (r[3]) return iso_(r[3], mon, r[2]);
    const d = iso_(year, mon, r[2]);
    return d < addDays_(today, -180) ? iso_(year + 1, mon, r[2]) : d; // Dec -> Jan
  }
  const wd = WEEKDAYS.indexOf(w.replace(/,.*/, '').trim());
  if (wd < 0) return null;
  const now = new Date(`${today}T12:00:00Z`).getUTCDay();
  return addDays_(today, (wd - now + 7) % 7 || 7);
}

const iso_ = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const addDays_ = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const time_ = (s) => s.replace(/\./g, '').replace(/:00/, '').replace(/\s*([ap])m/i, (_, a) => ` ${a.toUpperCase()}M`);
const cut_ = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trim()}…` : s);
const title_ = (s) => clean_(s).toLowerCase().replace(/(^|[\s&-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

function day_(t) {
  return typeof Utilities !== 'undefined'
    ? Utilities.formatDate(new Date(t), Session.getScriptTimeZone(), 'yyyy-MM-dd')
    : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(t));
}

/** one line, without the invisible filler and table bars emails are full of */
function clean_(s) {
  return String(s || '')
    .replace(/[\u00ad\u034f\u200b-\u200f\u2060\ufeff®]/g, '')
    .replace(/[|*\s\u00a0]+/g, ' ')
    .trim();
}

function stripHtml_(h) {
  return clean_(String(h || '')
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\b[^>]*?href="(https?:[^"]+)"[^>]*>/gi, ' $1 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;|&zwnj;|&#847;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&#0?39;|&rsquo;|&#8217;/gi, "'").replace(/&[a-z]+;/gi, ' '));
}

/* ---------- all emails -> packages ---------- */

const norm_ = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * "Delivered" for a box with several orders, under another shipment id than
 * "Shipped" had: the same contents, and an order number in common. Without
 * one, only when a single package on its way has those contents.
 */
function amazonPack_(e, open) {
  if (e.status !== 'delivered' || !e.what) return undefined;
  const same = open.filter((x) => x.what === e.what);
  return same.find((x) => x.orders.some((o) => e.orders.includes(o))) || (same.length === 1 ? same[0] : undefined);
}

function group(events, now) {
  const packs = [];
  const open = (p) => p.status !== 'delivered';
  const arrived = new Set(events.filter((e) => e.status === 'delivered' && e.track).map((e) => e.track));
  events.slice().sort((a, b) => a.t - b.t).forEach((e) => {
    let p = e.track && packs.find((x) => x.track === e.track);
    if (!p && e.orders) p = amazonPack_(e, packs.filter((x) => open(x) && x.orders && !arrived.has(x.track)));
    if (!p && e.order && !e.orders) {
      const same = packs.filter((x) => x.order === e.order && (!e.track || !x.track));
      p = same.find(open) || (e.status === 'delivered' ? null : same[0]);
    }
    if (!p && e.byText) return; // it only closes a package we know
    // "From MACYS" in the carrier's email = the Macy's order without a number,
    // whichever of the two emails came first
    if (!p && norm_(e.shop).length > 3) {
      p = packs.find((x) => open(x) && (e.track ? !x.track : x.shopByCarrier && !x.order) &&
        norm_(x.shop).length > 3 &&
        (norm_(x.shop).includes(norm_(e.shop)) || norm_(e.shop).includes(norm_(x.shop))));
    }
    // "Your shipment has arrived" without any number: the only one from that sender
    if (!p && !e.track && !e.order && e.status === 'delivered') {
      const same = packs.filter((x) => open(x) && x.from === e.from);
      if (same.length === 1) p = same[0];
    }
    if (!p) {
      p = { key: e.m, first: e.t, from: e.from };
      packs.push(p);
    }
    const isCarrier = !!CARRIERS[Object.keys(CARRIERS).find((d) => e.from.endsWith(d))];
    if (e.shop && (!p.shop || (p.shopByCarrier && !isCarrier))) {
      p.shop = e.shop;
      p.shopByCarrier = isCarrier;
    }
    ['what', 'to', 'order', 'orders', 'track', 'carrier', 'url'].forEach((k) => {
      if (e[k] && !p[k]) p[k] = e[k];
    });
    if (p.status === 'delivered') return; // a late "shipped" changes nothing
    p.status = e.status;
    p.last = e.t;
    if (e.eta) {
      p.eta = e.eta;
      p.window = e.window;
    }
    if (e.status === 'out' && !e.eta) {
      p.eta = day_(e.t);
      p.window = undefined;
    }
    if (e.status === 'delivered') p.done = new Date(e.t).toISOString();
  });
  return packs
    .filter((p) => open(p) || now - Date.parse(p.done) < 2 * 864e5)
    .sort((a, b) => b.last - a.last)
    .slice(0, 40)
    .map((p) => ({
      key: p.key,
      shop: p.shop || p.carrier || 'Package',
      what: p.what || '',
      to: p.to || '',
      status: p.status,
      eta: p.eta || '',
      window: p.window || '',
      carrier: p.carrier || '',
      track: p.track || '',
      url: p.url || '',
      last: new Date(p.last).toISOString(),
      done: p.done || '',
    }));
}

if (typeof module !== 'undefined') module.exports = { parse, group };
