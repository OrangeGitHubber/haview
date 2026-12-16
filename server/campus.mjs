/**
 * Infinite Campus (Campus Parent) bridge for the "Assignments" widget.
 *
 *   GET /campus/status       → { configured, lockedUntil? }
 *   GET /campus/assignments  → { updatedAt, students: [{ id, name, assignments: [...], grades: [...] | null }] }
 *
 * Infinite Campus has no public API: this logs in the way the Campus Parent
 * web page does (verify.jsp with the parent username/password) and reads the
 * same JSON the page uses (/campus/api/portal/students,
 * /campus/api/portal/assignment/listView and /campus/resources/portal/grades).
 * The login is a connection in Settings → Connections (connections.mjs), or
 * the container variables CAMPUS_URL, CAMPUS_DISTRICT (the appName in the
 * login page address: …/parents/mydistrict.jsp), CAMPUS_USERNAME and
 * CAMPUS_PASSWORD[_FILE], which win.
 *
 * The password never leaves the server. Results are cached 15 minutes for all
 * screens together. A refused login is never tried again for an hour, and after
 * two refused logins in an hour (widget and Test button together) nothing is
 * tried, so a wrong password can't lock the parent account.
 */
import {
  registerTest,
  onConnectionChange,
  getConnectionConfig,
  isComplete,
  reportStatus,
} from './connections.mjs';

const env = process.env;

/** the connection (Settings → Connections or CAMPUS_* in the container), cleaned up */
function conf() {
  const c = getConnectionConfig('campus');
  if (!isComplete('campus', c)) return null;
  return {
    base: String(c.url)
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/campus$/, ''),
    district: String(c.district).trim(),
    username: String(c.username).trim(),
    password: String(c.password),
  };
}

export function isCampusConfigured() {
  return !!conf();
}

/* ---------- session (cookie jar) ---------- */

const UA = 'haview (home dashboard)';
/** the widget's session; a test from Settings uses a jar of its own */
const main = { cookies: new Map(), loggedIn: false };
/** after a refused login, no attempts with that login until this time (ms) */
let lockedUntil = 0;
let lockReason = '';
/** the username + password that was refused: never tried again */
let refusedLogin = '';
/** refused logins in the last hour, from the widget and from tests together */
let refusals = [];
const LOCK_MS = 60 * 60 * 1000;
const MAX_REFUSALS = 2;

const loginKey = (c) => `${c.base}\n${c.username}\n${c.password}`;

function keepCookies(jar, r) {
  const list = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
  for (const c of list) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    if (i > 0) jar.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}

function cookieHeader(jar) {
  return [...jar.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
}

function until(t) {
  return new Date(t).toLocaleTimeString('en-US', {
    timeZone: env.TZ || 'America/New_York',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** may this login be tried now? throws the reason when not */
function mayTry(c) {
  const now = Date.now();
  refusals = refusals.filter((t) => now - t < LOCK_MS);
  if (now < lockedUntil && refusedLogin === loginKey(c)) throw new Error(lockReason);
  if (refusals.length >= MAX_REFUSALS)
    throw new Error(
      `Infinite Campus refused ${refusals.length} logins in the last hour. haview waits until ${until(refusals[0] + LOCK_MS)} before trying again, so the account can't lock.`,
    );
}

async function login(c, jar) {
  mayTry(c);
  jar.cookies.clear();
  jar.loggedIn = false;
  const body = new URLSearchParams({
    username: c.username,
    password: c.password,
    appName: c.district,
    portalUrl: `portal/parents/${c.district}.jsp`,
    url: 'nav-wrapper',
    lang: 'en',
    portalLoginPage: 'parents',
  });
  let r;
  try {
    r = await fetch(`${c.base}/campus/verify.jsp?nonBrowser=true`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': UA,
      },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error(`Can't reach Infinite Campus at ${c.base}.`);
  }
  keepCookies(jar, r);
  const text = await r.text().catch(() => '');
  // a clearly refused login: the page comes back with its password-error box
  // filled in, or an AUTHENTICATION answer that isn't success. Anything else
  // is judged by whether the API accepts the session (see api()).
  const refused =
    /id="password-error"[^>]*>\s*[^<\s]/i.test(text) ||
    /<AUTHENTICATION>\s*(?!success)[a-z]/i.test(text);
  if (refused || r.status >= 400) {
    lock(
      c,
      jar,
      r.status >= 400
        ? `Infinite Campus login failed (HTTP ${r.status})`
        : 'Infinite Campus refused the username or password',
    );
  }
  jar.loggedIn = true;
}

/** never try this login again for an hour, so a bad password can't lock the account */
function lock(c, jar, why) {
  lockedUntil = Date.now() + LOCK_MS;
  refusedLogin = loginKey(c);
  refusals.push(Date.now());
  lockReason = `${why}; haview won't try this login again until ${until(lockedUntil)}, so the account can't lock. Check the username and password in Settings → Connections.`;
  jar.loggedIn = false;
  if (jar === main)
    reportStatus('campus', getConnectionConfig('campus')?.id ?? 'main', {
      ok: false,
      error: lockReason,
      until: lockedUntil,
    });
  console.warn('campus:', lockReason);
  throw new Error(lockReason);
}

/** GET JSON from the portal API; logs in (again) when needed, once */
async function api(path, c = conf(), jar = main, retried = false) {
  if (!c) throw new Error('Infinite Campus is not connected.');
  if (!jar.loggedIn) await login(c, jar);
  const r = await fetch(`${c.base}${path}`, {
    headers: {
      Accept: 'application/json',
      Cookie: cookieHeader(jar),
      'User-Agent': UA,
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(20000),
  });
  keepCookies(jar, r);
  const type = r.headers.get('content-type') || '';
  // an expired session redirects to the login page or answers 401/403 or HTML
  if (r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400) || !type.includes('json')) {
    // right after a fresh login: the login didn't really work
    if (retried) lock(c, jar, `Infinite Campus did not accept the login (HTTP ${r.status})`);
    jar.loggedIn = false;
    return api(path, c, jar, true);
  }
  if (!r.ok) throw new Error(`Infinite Campus answered ${r.status}`);
  return r.json();
}

/** Settings → Connections: one login with what was typed, in a jar of its own */
registerTest('campus', async (raw) => {
  const c = {
    base: String(raw.url)
      .replace(/\/+$/, '')
      .replace(/\/campus$/, ''),
    district: String(raw.district).trim(),
    username: String(raw.username).trim(),
    password: String(raw.password),
  };
  const students = await api('/campus/api/portal/students', c, {
    cookies: new Map(),
    loggedIn: false,
  });
  const n = Array.isArray(students) ? students.length : 0;
  return {
    ok: true,
    summary: `Signed in. ${n} ${n === 1 ? 'student' : 'students'} found.`,
  };
});

// a new login starts a new session; a changed password may be tried again
onConnectionChange('campus', () => {
  main.cookies.clear();
  main.loggedIn = false;
  cache = { at: 0, data: null };
  inflight = null;
});

/* ---------- data ---------- */

const CACHE_MS = 15 * 60 * 1000;
/** keep assignments due from this many days back (missing work is kept regardless) */
const KEEP_PAST_DAYS = 21;
let cache = { at: 0, data: null };
let inflight = null;

/**
 * Due dates come as local date-times without a zone ("2026-12-11T00:00:00")
 * or as UTC instants; either way the widget wants the school-day date.
 */
function dueDay(v) {
  if (typeof v !== 'string' || !v) return null;
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(v)) {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return null;
    const tz = env.TZ || 'America/New_York';
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d); // YYYY-MM-DD
  }
  return v.slice(0, 10);
}

function num(v) {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function shapeAssignment(a) {
  return {
    id: String(a.objectSectionID ?? `${a.sectionID}-${a.assignmentName}`),
    name: String(a.assignmentName ?? ''),
    course: String(a.courseName ?? ''),
    due: dueDay(a.dueDate),
    assigned: dueDay(a.assignedDate),
    /** when the teacher last changed the score (ISO), for "recently graded" */
    scored: typeof a.scoreModifiedDate === 'string' ? a.scoreModifiedDate : null,
    score: a.score ?? null,
    points: num(a.scorePoints),
    total: num(a.totalPoints),
    percent: num(a.scorePercentage),
    missing: !!a.missing,
    late: !!a.late,
    incomplete: !!a.incomplete,
    turnedIn: !!a.turnedIn,
    dropped: !!a.dropped,
    notGraded: !!a.notGraded,
  };
}

/** today as YYYY-MM-DD in the school's time zone */
function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: env.TZ || 'America/New_York' }).format(new Date());
}

/**
 * One grade per course for the current term (the one today falls in, else
 * the last one that started). Each course has several grading tasks; the
 * running grade is the one built from assignments ("Quarter Average"), then
 * a final/term grade, then any task with a score (e.g. a progress report).
 */
function shapeGrades(raw) {
  const enrollments = Array.isArray(raw) ? raw : [];
  const day = today();
  const out = [];
  for (const e of enrollments) {
    const terms = Array.isArray(e.terms) ? e.terms : [];
    const started = terms.filter((t) => String(t.startDate) <= day);
    const term =
      terms.find((t) => String(t.startDate) <= day && String(t.endDate) >= day) ??
      started[started.length - 1] ??
      terms[0];
    if (!term) continue;
    for (const c of Array.isArray(term.courses) ? term.courses : []) {
      if (c.dropped) continue;
      const tasks = (Array.isArray(c.gradingTasks) ? c.gradingTasks : []).filter(
        (t) => t.portal !== false,
      );
      const has = (t) => t.progressPercent != null || t.percent != null || t.progressScore || t.score;
      const task =
        tasks.find((t) => t.hasAssignments && has(t)) ??
        tasks.find((t) => /final|term|semester|quarter/i.test(t.taskName || '') && has(t)) ??
        tasks.find(has);
      out.push({
        course: String(c.courseName ?? ''),
        teacher: String(c.teacherDisplay ?? ''),
        room: String(c.roomName ?? ''),
        term: String(term.termName ?? ''),
        task: task ? String(task.taskName ?? '') : '',
        score: task ? (task.progressScore ?? task.score ?? null) : null,
        percent: task ? num(task.progressPercent ?? task.percent) : null,
        points: task ? num(task.progressPointsEarned ?? task.pointsEarned) : null,
        total: task ? num(task.progressTotalPoints ?? task.totalPoints) : null,
        updated: task && typeof task.modifiedDate === 'string' ? task.modifiedDate : null,
      });
    }
  }
  return out.sort((a, b) => a.course.localeCompare(b.course));
}

async function loadAll() {
  const students = await api('/campus/api/portal/students');
  const list = Array.isArray(students) ? students : [];
  const cutoff = new Date(Date.now() - KEEP_PAST_DAYS * 86400e3).toISOString().slice(0, 10);
  const out = [];
  for (const s of list) {
    const id = s.personID;
    if (id == null) continue;
    const raw = await api(`/campus/api/portal/assignment/listView?personID=${encodeURIComponent(id)}`);
    const assignments = (Array.isArray(raw) ? raw : [])
      .filter((a) => a.active !== false)
      .map(shapeAssignment)
      .filter(
        (a) =>
          !a.dropped &&
          (a.missing || (a.due && a.due >= cutoff) || (a.scored && a.scored.slice(0, 10) >= cutoff)),
      )
      .sort((a, b) => String(a.due).localeCompare(String(b.due)));
    let grades = null;
    try {
      grades = shapeGrades(
        await api(`/campus/resources/portal/grades?personID=${encodeURIComponent(id)}`),
      );
    } catch (e) {
      // grades are extra: keep the assignments if only this part fails
      if (Date.now() < lockedUntil) throw e;
      console.warn('campus: grades failed:', e.message);
    }
    out.push({
      id: String(id),
      name: String(s.firstName || s.preferredName || s.lastName || 'Student'),
      lastName: String(s.lastName || ''),
      assignments,
      grades,
    });
  }
  return { updatedAt: Date.now(), students: out };
}

async function data() {
  if (cache.data && Date.now() - cache.at < CACHE_MS) return cache.data;
  if (!inflight) {
    inflight = loadAll()
      .then((d) => {
        cache = { at: Date.now(), data: d };
        reportStatus('campus', getConnectionConfig('campus')?.id ?? 'main', {
          ok: true,
        });
        return d;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/* ---------- HTTP ---------- */

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

export async function handleCampus(req, res) {
  const u = new URL(req.url || '/', 'http://x');
  if (req.method !== 'GET') return json(res, 405, { error: 'GET only' });

  if (u.pathname === '/campus/status') {
    return json(res, 200, {
      configured: isCampusConfigured(),
      ...(Date.now() < lockedUntil && conf() && refusedLogin === loginKey(conf())
        ? { lockedUntil, error: lockReason }
        : {}),
    });
  }
  if (!isCampusConfigured()) {
    return json(res, 503, {
      error: 'Infinite Campus is not connected: add it in Settings → Connections.',
    });
  }
  if (u.pathname === '/campus/assignments') {
    try {
      return json(res, 200, await data());
    } catch (e) {
      // show the last good data with a note rather than nothing
      if (cache.data) return json(res, 200, { ...cache.data, stale: e.message });
      console.warn('campus: assignments failed:', e.message);
      return json(res, 502, { error: e.message });
    }
  }
  return json(res, 404, { error: 'not found' });
}
