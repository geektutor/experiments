/**
 * Build, Play, Sync — DevFest Ibadan 2026
 * One Apps Script web app powers the whole session: phones, stage, games,
 * the tug-of-war finale and the champion's certificate in Google Slides.
 *
 * SETUP (5 minutes)
 * 1. Create a NEW Google Sheet. Extensions → Apps Script. Paste this file as Code.gs.
 * 2. Run `setup` once and authorize (Sheets, Slides, Drive). It logs your ADMIN KEY.
 * 3. Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone.
 * 4. Copy the /exec URL into config.js (SCRIPT_URL). Open stage.html?key=<ADMIN KEY>.
 *
 * The Config tab is the real remote control: edit timer / chaos / lookalike in the
 * Sheet and every phone picks it up within a few seconds.
 */

const TABS = {
  Scores: ['Timestamp', 'Name', 'Score', 'Team', 'Game'],
  Players: ['Timestamp', 'Name', 'Team'],
  Votes: ['Timestamp', 'Id', 'Kind', 'Choice'],
  Config: ['Key', 'Value'],
};
const DEFAULT_CONFIG = { timer: 5, chaos: false, lookalike: false };
const DEFAULT_STATE = {
  step: 0, line: 0,
  live: { v: 0, type: '', src: '' },
  quiz: { open: true, reveal: false },
  finale: { mode: '', round: 0, startAt: 0, dur: 30 },
  cert: { name: '', url: '', id: '' },
};
const TEAMS = ['Amala', 'Iyan'];
const SHARDS = 20;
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
  writeConfig_(DEFAULT_CONFIG);
  if (!props.getProperty('ADMIN_KEY')) props.setProperty('ADMIN_KEY', Utilities.getUuid().slice(0, 8));
  saveState_(DEFAULT_STATE);
  // Touch Slides + Drive once so the authorization prompt covers the certificate.
  DriveApp.getRootFolder();
  Logger.log('ADMIN KEY: ' + props.getProperty('ADMIN_KEY'));
}

/** Wipes scores, players and votes before the talk. Keeps headers. */
function resetForTalk() {
  const ss = SpreadsheetApp.getActive();
  ['Scores', 'Players', 'Votes'].forEach(n => {
    const sh = ss.getSheetByName(n);
    if (sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
  });
  const keys = ['state', 'live', 'config', 'rows', 'counts'];
  ['oddone', 'all', 'amala', 'tug'].forEach(g => keys.push('board_' + g));
  for (let i = 0; i < SHARDS; i++) keys.push('ping_' + i);
  cache.removeAll(keys);
  saveLiveHtml_('');
  writeConfig_(DEFAULT_CONFIG);
  saveState_(DEFAULT_STATE);
}

// ---------- HTTP ----------
function doGet(e) {
  const p = e.parameter || {};
  const action = p.action || 'leaderboard';
  let out;
  switch (action) {
    case 'state': out = publicState_(); break;
    case 'board': out = cached_('board_' + (p.game || 'oddone'), 4, () => board_(p.game || 'oddone')); break;
    case 'rows': out = cached_('rows', 3, rows_); break;
    case 'counts': out = cached_('counts', 2, counts_); break;
    case 'live': out = { html: cache.get('live') || loadLiveHtml_() }; break;
    // Contract used by Gemini-built games: GET ?game=<id> → [{name, score, team}]
    default: out = cached_('board_' + (p.game || 'oddone'), 4, () => board_(p.game || 'oddone')).top;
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
      sh.appendRow([now, clean_(b.name), Number(b.score) || 0, team_(b.team), clean_(b.game) || 'oddone']);
      return json_({ ok: true, row: sh.getLastRow() });
    }
    case 'join': {
      ss.getSheetByName('Players').appendRow([now, clean_(b.name), team_(b.team)]);
      return json_({ ok: true });
    }
    case 'ping': {
      bump_('ping_' + Math.floor(Math.random() * SHARDS), Math.min(Number(b.n) || 1, 50));
      return json_({ ok: true });
    }
    case 'tug': {
      // Taps are batched on the phone and added to sharded cache counters per team.
      const st = getState_();
      if (Number(b.round) !== st.finale.round) return json_({ ok: false, error: 'round over' });
      bump_('tug_' + st.finale.round + '_' + team_(b.team) + '_' + Math.floor(Math.random() * SHARDS), Math.min(Number(b.n) || 0, 60));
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
  switch (b.op) {
    case 'state':
      ['step', 'line', 'quiz'].forEach(k => { if (b[k] !== undefined) st[k] = b[k]; });
      break;
    case 'config':
      writeConfig_(Object.assign(readConfig_(), b.config || {}));
      break;
    case 'live':
      if (b.type === 'html') saveLiveHtml_(String(b.html || ''));
      st.live = { v: (st.live.v || 0) + 1, type: b.type, src: b.src || '' };
      break;
    case 'finale':
      // Start a synced 30-second round. Phones count down to startAt using server time.
      st.finale = { mode: b.mode, round: Date.now(), startAt: Date.now() + (Number(b.lead) || 20000), dur: Number(b.dur) || 30 };
      break;
    case 'certificate': {
      const c = makeCertificate_(clean_(b.name), Number(b.score) || 0, String(b.title || 'Champion').slice(0, 40));
      st.cert = { name: clean_(b.name), url: c.url, id: c.id };
      break;
    }
    case 'reset':
      resetForTalk();
      return { ok: true, state: publicState_() };
  }
  saveState_(st);
  return { ok: true, state: publicState_() };
}

// ---------- the champion's certificate (Google Slides) ----------
function makeCertificate_(name, score, title) {
  const pres = SlidesApp.create('DevFest Ibadan 2026 · Champion · ' + name);
  const slide = pres.getSlides()[0];
  slide.getPageElements().forEach(el => el.remove());
  slide.getBackground().setSolidFill('#fff5d4');
  const W = pres.getPageWidth(), H = pres.getPageHeight();
  const bar = slide.insertShape(SlidesApp.ShapeType.RECTANGLE, 0, 0, W, 12);
  bar.getFill().setSolidFill('#f9ab00'); bar.getBorder().setTransparent();
  const text = (s, y, h, size, color, bold, font) => {
    const t = slide.insertTextBox(s, 40, y, W - 80, h);
    t.getText().getTextStyle().setFontSize(size).setForegroundColor(color).setBold(!!bold).setFontFamily(font || 'Arial');
    t.getText().getParagraphStyle().setParagraphAlignment(SlidesApp.ParagraphAlignment.CENTER);
  };
  text('DEVFEST IBADAN 2026 · BUILD, PLAY, SYNC', 40, 28, 12, '#ef4e22', true);
  text('Certificate of Victory', 78, 50, 34, '#171717', false, 'Georgia');
  text('awarded to', 136, 24, 14, '#6b665c');
  text(name, 160, 60, 44, '#171717', true);
  text(title + ' · ' + score + ' points', 228, 30, 18, '#1b3a73');
  text('Generated live by Apps Script during the session · ' + Utilities.formatDate(new Date(), 'Africa/Lagos', 'd MMMM yyyy') + ' · #DevFestIbadan', H - 56, 24, 11, '#6b665c');
  pres.saveAndClose();
  try { DriveApp.getFileById(pres.getId()).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* domain policy may block public links */ }
  return { id: pres.getId(), url: pres.getUrl() };
}

// ---------- config (the Sheet is the remote control) ----------
function readConfig_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Config');
  const cfg = Object.assign({}, DEFAULT_CONFIG);
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(([k, v]) => {
      if (!(k in cfg)) return;
      cfg[k] = typeof cfg[k] === 'number' ? Number(v) || cfg[k] : (v === true || String(v).toUpperCase() === 'TRUE');
    });
  }
  return cfg;
}
function writeConfig_(cfg) {
  const sh = SpreadsheetApp.getActive().getSheetByName('Config');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).clearContent();
  const rows = Object.keys(DEFAULT_CONFIG).map(k => [k, cfg[k]]);
  sh.getRange(2, 1, rows.length, 2).setValues(rows);
  cache.remove('config');
}

// ---------- reads ----------
function getState_() {
  const c = cache.get('state');
  if (c) return JSON.parse(c);
  const s = props.getProperty('STATE');
  const st = Object.assign({}, DEFAULT_STATE, s ? JSON.parse(s) : {});
  cache.put('state', JSON.stringify(st), 21600);
  return st;
}
function saveState_(st) {
  props.setProperty('STATE', JSON.stringify(st));
  cache.put('state', JSON.stringify(st), 21600);
}
/** What phones see: state + live Config tab values (cached 3s) + server clock. */
function publicState_() {
  const st = getState_();
  st.config = cached_('config', 3, readConfig_);
  st.now = Date.now();
  return st;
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
  const teams = { Amala: 0, Iyan: 0 };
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
  const out = { quiz: {}, vote: {}, finale: {} };
  Object.values(latest).forEach(([kind, c]) => { const o = out[kind] || (out[kind] = {}); o[c] = (o[c] || 0) + 1; });
  out.pings = sumShards_('ping_');
  const round = getState_().finale.round;
  out.tug = { round };
  TEAMS.forEach(t => { out.tug[t] = round ? sumShards_('tug_' + round + '_' + t + '_') : 0; });
  const ps = ss.getSheetByName('Players');
  const pn = ps.getLastRow() - 1;
  const recent = pn > 0 ? ps.getRange(Math.max(2, ps.getLastRow() - 7), 2, Math.min(8, pn), 2).getValues() : [];
  out.players = Math.max(pn, 0);
  out.recent = recent.map(r => ({ name: r[0], team: r[1] }));
  return out;
}

// ---------- live build storage ----------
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
function bump_(key, n) { cache.put(key, String((Number(cache.get(key)) || 0) + n), 21600); }
function sumShards_(prefix) {
  const keys = []; for (let i = 0; i < SHARDS; i++) keys.push(prefix + i);
  return Object.values(cache.getAll(keys)).reduce((a, v) => a + Number(v), 0);
}
function team_(t) { return TEAMS.indexOf(String(t)) > -1 ? String(t) : 'Amala'; }
function clean_(s) { return String(s == null ? '' : s).replace(/[<>]/g, '').trim().slice(0, 24); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
