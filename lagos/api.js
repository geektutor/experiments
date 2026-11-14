// Shared API client. Talks to Apps Script, or to a localStorage mock for rehearsal
// (add ?mock=1, or leave SCRIPT_URL unset). Mock syncs across tabs in one browser.
(function () {
  const CFG = window.BPS_CONFIG || {};
  const q = new URLSearchParams(location.search);
  if (q.has('mock')) sessionStorage.setItem('bps_mock', '1');
  const MOCK = sessionStorage.getItem('bps_mock') === '1' || !CFG.SCRIPT_URL || /PASTE/.test(CFG.SCRIPT_URL);

  const DEFAULT_STATE = {
    step: 0, line: 0,
    config: { timer: 5, chaos: false, mirror: false },
    live: { v: 0, type: '', src: '' },
    quiz: { open: true, reveal: false },
  };

  // ---------- remote ----------
  async function rget(action, params = {}) {
    const u = new URL(CFG.SCRIPT_URL);
    u.searchParams.set('action', action);
    Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
    const r = await fetch(u.toString(), { redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async function rpost(body) {
    // No custom headers → text/plain "simple request": no CORS preflight.
    const r = await fetch(CFG.SCRIPT_URL, { method: 'POST', body: JSON.stringify(body), redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  // ---------- mock (mirrors Code.gs) ----------
  const KEY = 'bps_mock_v1';
  const fresh = () => ({ state: JSON.parse(JSON.stringify(DEFAULT_STATE)), scores: [], players: [], votes: [], pings: 0, liveHtml: '' });
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch (e) { return fresh(); } };
  const save = db => localStorage.setItem(KEY, JSON.stringify(db));
  const clean = s => String(s == null ? '' : s).replace(/[<>]/g, '').trim().slice(0, 24);

  function board(scores, game) {
    const best = {};
    scores.forEach(r => {
      if (game !== 'all' && r.game !== game) return;
      const k = r.name + '|' + r.team + '|' + r.game;
      if (!best[k] || r.score > best[k].score) best[k] = r;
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

  const mock = {
    async get(action, p = {}) {
      const db = load();
      switch (action) {
        case 'state': return db.state;
        case 'board': return board(db.scores, p.game || 'stroop');
        case 'rows': {
          const start = Math.max(0, db.scores.length - 12);
          return { rows: db.scores.slice(start).map((r, i) => ({ row: start + i + 2, ...r })), total: db.scores.length };
        }
        case 'counts': {
          const latest = {};
          db.votes.forEach(v => { latest[v.kind + '|' + v.id] = v; });
          const quiz = {}, vote = {};
          Object.values(latest).forEach(v => { const o = v.kind === 'quiz' ? quiz : vote; o[v.choice] = (o[v.choice] || 0) + 1; });
          return { quiz, vote, pings: db.pings, players: db.players.length, recent: db.players.slice(-8) };
        }
        case 'live': return { html: db.liveHtml };
        default: return board(db.scores, p.game || 'stroop').top;
      }
    },
    async post(b) {
      const db = load();
      const t = new Date().toISOString();
      const action = b.action || 'score';
      let out = { ok: true };
      if (action === 'score') {
        db.scores.push({ t, name: clean(b.name), score: Number(b.score) || 0, team: clean(b.team) || 'Mainland', game: clean(b.game) || 'stroop' });
        out.row = db.scores.length + 1;
      } else if (action === 'join') db.players.push({ t, name: clean(b.name), team: clean(b.team) });
      else if (action === 'ping') db.pings += Math.min(Number(b.n) || 1, 50);
      else if (action === 'answer') db.votes.push({ t, id: clean(b.id), kind: clean(b.kind), choice: clean(b.choice) });
      else if (action === 'admin') {
        if (b.op === 'reset') { save(fresh()); return { ok: true, state: fresh().state }; }
        const st = db.state;
        if (b.op === 'state') ['step', 'line', 'config', 'quiz'].forEach(k => { if (b[k] !== undefined) st[k] = b[k]; });
        if (b.op === 'live') {
          if (b.type === 'html') db.liveHtml = String(b.html || '');
          st.live = { v: (st.live.v || 0) + 1, type: b.type, src: b.src || '' };
        }
        out.state = st;
      }
      save(db);
      return out;
    },
  };

  // ---------- public ----------
  const api = {
    MOCK, CFG, DEFAULT_STATE,
    get: (a, p) => (MOCK ? mock.get(a, p) : rget(a, p)),
    post: b => (MOCK ? mock.post(b) : rpost(b)),
    // Retries with backoff + jitter so a full room doesn't stampede the script.
    async retry(fn, tries = 4) {
      let wait = 600;
      for (let i = 0; i < tries; i++) {
        try { return await fn(); } catch (e) {
          if (i === tries - 1) throw e;
          await new Promise(r => setTimeout(r, wait + Math.random() * wait));
          wait *= 2;
        }
      }
    },
    onMockChange(cb) { if (MOCK) window.addEventListener('storage', e => { if (e.key === KEY) cb(); }); },
    rankTitle(score) {
      if (score < 300) return 'Intern Bug';
      if (score < 800) return 'Junior Debugger';
      if (score < 1500) return 'Danfo Conductor of Colours';
      if (score < 2500) return 'Okada Speedrunner';
      if (score < 4000) return 'Senior Pixel Pusher';
      if (score < 6000) return 'Third Mainland Bridge Legend';
      return 'AI Overlord';
    },
    me() {
      return { name: localStorage.getItem('bps_name') || '', team: localStorage.getItem('bps_team') || '' };
    },
    // Games call this at game over: posts the score, returns {row}.
    submitScore(game, score) {
      const me = api.me();
      return api.retry(() => api.post({ action: 'score', name: me.name || 'Guest', team: me.team || 'Mainland', game, score }));
    },
  };
  window.BPS = api;
})();
