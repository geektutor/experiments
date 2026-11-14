/**
 * Build, Play, Sync — DevFest Lagos 2026
 * One Apps Script web app powers the whole session: phones, stage and every game.
 *
 * SETUP (5 minutes)
 * 1. Create a new Google Sheet. Extensions → Apps Script. Paste this file as Code.gs.
 * 2. Run `setup` once (authorize). It creates the tabs and logs your ADMIN KEY.
 * 3. Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone.
 * 4. Copy the /exec URL into config.js (SCRIPT_URL). Open stage.html?key=<ADMIN KEY>.
 *
 * Tuned for ~500 phones: reads are served from CacheService, writes are
 * appendRow (safe under concurrency), pings use sharded cache counters.
 */

const TABS = {
  Scores: ['Timestamp', 'Name', 'Score', 'Team', 'Game'],
  Players: ['Timestamp', 'Name', 'Team'],
  Votes: ['Timestamp', 'Id', 'Kind', 'Choice'],
  Config: ['Key', 'Value'],
};
const DEFAULT_STATE = {
  step: 0, line: 0,
  config: { timer: 5, chaos: false, mirror: false },
  live: { v: 0, type: '', src: '' },
  quiz: { open: true, reveal: false },
};
const PING_SHARDS = 20;
const cache = CacheService.getScriptCache();
const props = PropertiesService.getScriptProperties();

// ---------- setup ----------
function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(TABS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) sh.appendRow(TABS[name]);
    sh.setFrozenRows(1);
  });
  const s1 = ss.getSheetByName('Sheet1');
  if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s1);
  if (!props.getProperty('ADMIN_KEY')) props.setProperty('ADMIN_KEY', Utilities.getUuid().slice(0, 8));
  saveState_(DEFAULT_STATE);
  Logger.log('ADMIN KEY: ' + props.getProperty('ADMIN_KEY'));
}

/** Wipes scores, players and votes before the talk. Keeps headers. */
function resetForTalk() {
  const ss = SpreadsheetApp.getActive();
  ['Scores', 'Players', 'Votes'].forEach(n => {
    const sh = ss.getSheetByName(n);
    if (sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
  });
  const keys = ['state', 'live', 'board_stroop', 'board_all', 'rows', 'counts'];
  for (let i = 0; i < PING_SHARDS; i++) keys.push('ping_' + i);
  cache.removeAll(keys);
  saveLiveHtml_('');
  saveState_(DEFAULT_STATE);
}

// ---------- HTTP ----------
function doGet(e) {
  const p = e.parameter || {};
  const action = p.action || 'leaderboard';
  let out;
  switch (action) {
    case 'state': out = getState_(); break;
    case 'board': out = cached_('board_' + (p.game || 'stroop'), 4, () => board_(p.game || 'stroop')); break;
    case 'rows': out = cached_('rows', 3, rows_); break;
    case 'counts': out = cached_('counts', 3, counts_); break;
    case 'live': out = { html: cache.get('live') || loadLiveHtml_() }; break;
    // Contract used by Gemini-built games: GET ?game=<id> → [{name, score, team}]
    default: out = cached_('board_' + (p.game || 'stroop'), 4, () => board_(p.game || 'stroop')).top;
  }
  return json_(out);
}

function doPost(e) {
  let b = {};
  try { b = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'bad json' }); }
  const action = b.action || 'score';
  const ss = SpreadsheetApp.getActive();
  const now = new Date();
  switch (action) {
    case 'score': {
      const sh = ss.getSheetByName('Scores');
      sh.appendRow([now, clean_(b.name), Number(b.score) || 0, clean_(b.team) || 'Mainland', clean_(b.game) || 'stroop']);
      return json_({ ok: true, row: sh.getLastRow() });
    }
    case 'join': {
      ss.getSheetByName('Players').appendRow([now, clean_(b.name), clean_(b.team)]);
      return json_({ ok: true });
    }
    case 'ping': {
      const k = 'ping_' + Math.floor(Math.random() * PING_SHARDS);
      cache.put(k, String((Number(cache.get(k)) || 0) + Math.min(Number(b.n) || 1, 50)), 21600);
      return json_({ ok: true });
    }
    case 'answer': {
      ss.getSheetByName('Votes').appendRow([now, clean_(b.id), clean_(b.kind), clean_(b.choice)]);
      return json_({ ok: true });
    }
    case 'admin': return json_(admin_(b));
  }
  return json_({ ok: false, error: 'unknown action' });
}

// ---------- presenter ----------
function admin_(b) {
  if (b.key !== props.getProperty('ADMIN_KEY')) return { ok: false, error: 'bad key' };
  const st = getState_();
  if (b.op === 'state') {
    ['step', 'line', 'config', 'quiz'].forEach(k => { if (b[k] !== undefined) st[k] = b[k]; });
  }
  if (b.op === 'live') {
    if (b.type === 'html') saveLiveHtml_(String(b.html || ''));
    st.live = { v: (st.live.v || 0) + 1, type: b.type, src: b.src || '' };
  }
  if (b.op === 'reset') { resetForTalk(); return { ok: true, state: getState_() }; }
  saveState_(st);
  return { ok: true, state: st };
}

// ---------- reads ----------
function getState_() {
  const c = cache.get('state');
  if (c) return JSON.parse(c);
  const s = props.getProperty('STATE');
  const st = s ? JSON.parse(s) : DEFAULT_STATE;
  cache.put('state', JSON.stringify(st), 21600);
  return st;
}
function saveState_(st) {
  props.setProperty('STATE', JSON.stringify(st));
  cache.put('state', JSON.stringify(st), 21600);
}

function scores_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Scores');
  const n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, 5).getValues() : [];
}

/** Best score per player per game; game='all' sums each player's bests across games. */
function board_(game) {
  const best = {};
  scores_().forEach(([, name, score, team, g]) => {
    if (game !== 'all' && g !== game) return;
    const key = name + '|' + team + '|' + g;
    if (!best[key] || score > best[key].score) best[key] = { name, team, score, g };
  });
  const per = {};
  Object.values(best).forEach(r => {
    const k = r.name + '|' + r.team;
    per[k] = per[k] || { name: r.name, team: r.team, score: 0 };
    per[k].score += r.score;
  });
  const list = Object.values(per).sort((a, b) => b.score - a.score);
  const teams = { Mainland: 0, Island: 0 };
  list.forEach(r => { teams[r.team] = (teams[r.team] || 0) + r.score; });
  return { top: list.slice(0, 10), teams, players: list.length, ranks: list.slice(0, 600).map(r => [r.name, r.team, r.score]) };
}

function rows_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Scores');
  const last = sh.getLastRow();
  if (last < 2) return { rows: [], total: 0 };
  const start = Math.max(2, last - 11);
  const vals = sh.getRange(start, 1, last - start + 1, 5).getValues();
  return { rows: vals.map((r, i) => ({ row: start + i, t: r[0], name: r[1], score: r[2], team: r[3], game: r[4] })), total: last - 1 };
}

function counts_() {
  const ss = SpreadsheetApp.getActive();
  const vs = ss.getSheetByName('Votes');
  const n = vs.getLastRow() - 1;
  const latest = {};
  if (n > 0) vs.getRange(2, 2, n, 3).getValues().forEach(([id, kind, choice]) => { latest[kind + '|' + id] = [kind, choice]; });
  const quiz = {}, vote = {};
  Object.values(latest).forEach(([kind, c]) => { const o = kind === 'quiz' ? quiz : vote; o[c] = (o[c] || 0) + 1; });
  const keys = []; for (let i = 0; i < PING_SHARDS; i++) keys.push('ping_' + i);
  const shards = cache.getAll(keys);
  const pings = Object.values(shards).reduce((a, v) => a + Number(v), 0);
  const ps = ss.getSheetByName('Players');
  const pn = ps.getLastRow() - 1;
  const recent = pn > 0 ? ps.getRange(Math.max(2, ps.getLastRow() - 7), 2, Math.min(8, pn), 2).getValues() : [];
  return { quiz, vote, pings, players: Math.max(pn, 0), recent: recent.map(r => ({ name: r[0], team: r[1] })) };
}

// Live-build HTML lives in a 'Live' tab, split across cells (a cell holds 50k chars).
function saveLiveHtml_(html) {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName('Live') || ss.insertSheet('Live');
  sh.clear();
  const parts = html.match(/[\s\S]{1,45000}/g) || [''];
  sh.getRange(1, 1, parts.length, 1).setNumberFormat('@').setValues(parts.map(p => [p]));
  if (html.length < 95000) cache.put('live', html, 21600); else cache.remove('live');
}
function loadLiveHtml_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Live');
  if (!sh || sh.getLastRow() < 1) return '';
  return sh.getRange(1, 1, sh.getLastRow(), 1).getValues().map(r => r[0]).join('');
}

// ---------- helpers ----------
/** Serve from cache; only one execution rebuilds a stale value. */
function cached_(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const lock = LockService.getScriptLock();
  if (lock.tryLock(3000)) {
    try {
      const again = cache.get(key);
      if (again) return JSON.parse(again);
      const val = fn();
      cache.put(key, JSON.stringify(val), ttl);
      return val;
    } finally { lock.releaseLock(); }
  }
  return fn();
}
function clean_(s) { return String(s == null ? '' : s).replace(/[<>]/g, '').trim().slice(0, 24); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
