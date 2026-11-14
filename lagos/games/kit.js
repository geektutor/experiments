// Tiny kit shared by the backup games: name check, game-over screen, score submit, top 5.
window.Kit = {
  ensureName() {
    if (!localStorage.getItem('bps_name')) {
      const n = (prompt('Your name for the leaderboard?') || 'Guest').replace(/[<>]/g, '').slice(0, 16);
      localStorage.setItem('bps_name', n);
      if (!localStorage.getItem('bps_team')) localStorage.setItem('bps_team', Math.random() < .5 ? 'Mainland' : 'Island');
    }
  },
  esc: s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  async over(el, game, score, again) {
    el.innerHTML = `<div class="kit-over">
      <div class="tag">Game over</div>
      <div class="kit-score">${score}</div>
      <div class="kit-title">${BPS.rankTitle(score)}</div>
      <p class="kit-sent">Sending to the Sheet…</p>
      <div class="kit-top"></div>
      <button class="btn--orange kit-again">Play again</button></div>`;
    el.querySelector('.kit-again').onclick = again;
    try {
      const r = await BPS.submitScore(game, score);
      el.querySelector('.kit-sent').textContent = r && r.row ? `Saved to row #${r.row}` : 'Saved';
      const b = await BPS.retry(() => BPS.get('board', { game }));
      el.querySelector('.kit-top').innerHTML = '<b>Top 5</b><ol>' + b.top.slice(0, 5).map(p => `<li>${Kit.esc(p.name)} · ${p.score}</li>`).join('') + '</ol>';
    } catch (e) { el.querySelector('.kit-sent').textContent = 'Network busy, try again in a moment.'; }
  },
  css: `
    body { padding: 16px; max-width: 560px; margin: 0 auto; min-height: 100svh; }
    .tag { color: var(--orange); }
    h2 { font-size: 28px; margin: 4px 0 8px; }
    .kit-over { text-align: center; padding: 20px 0; }
    .kit-score { font: 400 72px/1 var(--font-display); color: var(--orange); margin: 8px 0; }
    .kit-title { font: 400 24px var(--font-display); color: var(--navy); }
    .kit-sent { color: var(--muted); }
    .kit-top { background: #fff; padding: 12px 16px; text-align: left; margin: 12px 0; }
    .kit-top ol { margin: 6px 0 0; padding-left: 20px; line-height: 1.7; }
    .kit-again { width: 100%; }
    .hud { display: flex; justify-content: space-between; font-weight: 600; margin: 8px 0; }
  `,
};
document.head.insertAdjacentHTML('beforeend', `<style>${Kit.css}</style>`);
