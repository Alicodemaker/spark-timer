/* Spark app shell: gives the timer page the same data interface it has inside Claude, backed by one private GitHub repo.
   This file holds no personal data. The key and a copy of the tasks live only in this phone's storage. */
(() => {
  const ls = { get(k, d = '') { try { return localStorage.getItem(k) ?? d } catch { return d } }, set(k, v) { try { localStorage.setItem(k, v) } catch {} }, del(k) { try { localStorage.removeItem(k) } catch {} } };
  const json = (k, d) => { try { return JSON.parse(ls.get(k)) ?? d } catch { return d } };
  const OWNER = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : 'Alicodemaker', REPO = 'sparknudge';
  const API = `https://api.github.com/repos/${OWNER}/${REPO}/contents/`;
  const key = () => ls.get('spark-key');
  const call = (path, o = {}) => fetch(API + path, { cache: 'no-store', ...o, headers: { Authorization: 'Bearer ' + key(), Accept: 'application/vnd.github.raw+json', ...(o.headers || {}) } });

  /* tasks: read app/plan.json now, on return to the app, and every minute while it is open */
  const subs = [];
  let bad = false;
  async function pull() {
    if (!key()) return false;
    const r = await call('app/plan.json');
    if (r.status === 401 || r.status === 403 || r.status === 404) { if (r.status === 401) { bad = true; setup('That key stopped working. Make a new one and paste it here.') } return false }
    if (!r.ok) return false;
    const plan = await r.json(), old = ls.get('spark-plan'), now = JSON.stringify(plan);
    if (now !== old) { ls.set('spark-plan', now); subs.forEach(f => f({ exists: true, data: () => plan })) }
    return true;
  }

  /* wins and thoughts: kept in a queue first, so nothing is lost offline, then saved as one small file per batch */
  let sending = false, timer = 0;
  async function flush() {
    const q = json('spark-queue', []);
    if (sending || !q.length || !key() || !navigator.onLine) return;
    sending = true;
    try {
      const body = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(q, null, 1))));
      const r = await call(`app/in/${q[0].id}.json`, { method: 'PUT', body: JSON.stringify({ message: `Spark app: ${q.length} saved`, content: body }) });
      /* 422 = this batch is already there: an earlier try got through but its answer was lost */
      if (r.ok || r.status === 422) ls.set('spark-queue', JSON.stringify(json('spark-queue', []).slice(q.length)));
    } catch {}
    sending = false;
    if (json('spark-queue', []).length) later(20000);
  }
  const later = ms => { clearTimeout(timer); timer = setTimeout(flush, ms) };
  const db = { doc(path) {
    const [kind, id] = path.split('/');
    return {
      onSnapshot(f) { subs.push(f); pull().catch(() => {}) },
      async get() { const p = json('spark-plan', null); return { exists: !!p, data: () => p } },
      async set(v) { const q = json('spark-queue', []); q.push({ kind, id, ...v }); ls.set('spark-queue', JSON.stringify(q)); later(4000) }
    };
  } };

  /* the mic in the thought catcher, where the browser has speech recognition */
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const dictation = Rec && (() => {
    const on = { p() {}, f() {}, s() {} }; let r = null;
    return { onPartial: f => on.p = f, onFinal: f => on.f = f, onState: f => on.s = f,
      async stop() { r && r.stop() },
      async start() { r = new Rec(); r.lang = 'en-US'; r.interimResults = true; r.continuous = false;
        r.onstart = () => on.s({ state: 'listening' }); r.onend = () => on.s({ state: 'idle' }); r.onerror = () => on.s({ state: 'idle' });
        r.onresult = e => { const x = e.results[e.results.length - 1]; (x.isFinal ? on.f : on.p)({ text: x[0].transcript.trim() }) }; r.start() } };
  })();
  window.claude = { use: async n => n === 'db' ? db : n === 'dictation' ? dictation || null : null };

  const EMPTY = { rev: 'none', current: 'A', tasks: [{ id: 'A', task: 'Spark', doneWhen: '', at: 0, steps: [['Stand up and stretch', '', '', []]] }] };
  window.SPARK = { plan: json('spark-plan', null) || EMPTY, cfg: json('spark-cfg', {}) };

  /* first start: paste the key, then install */
  let install = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; const b = document.getElementById('su-inst'); if (b) b.hidden = false });
  const installed = () => matchMedia('(display-mode: standalone)').matches;
  function setup(msg = '') {
    let d = document.getElementById('setup'); if (d) d.remove();
    d = document.createElement('div'); d.id = 'setup';
    d.innerHTML = `<div class="su"><h2>Connect your tasks</h2><p id="su-msg" role="status"></p>
      <a id="su-new" target="_blank" rel="noopener">1. Make a key on GitHub</a>
      <small>Under "Repository access" choose "Only select repositories", then ${REPO}. Scroll down, tap Generate and copy the key.</small>
      <label for="su-key">2. Paste it here</label><input id="su-key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false">
      <button id="su-go">Connect</button><small>The key stays on this phone and only opens that one repo.</small></div>`;
    d.querySelector('#su-new').href = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({ name: 'Spark app', description: 'Lets the Spark app read tasks and save wins', target_name: OWNER, expires_in: 'none', contents: 'write' });
    const m = d.querySelector('#su-msg'), i = d.querySelector('#su-key'), b = d.querySelector('#su-go'); m.textContent = msg;
    b.onclick = async () => {
      const v = i.value.trim(); if (!v) { m.textContent = 'Paste the key first.'; return }
      const was = key(); ls.set('spark-key', v); b.disabled = true; m.textContent = 'Checking…';
      try {
        const r = await call('app/config.json');
        if (r.ok) { ls.set('spark-cfg', JSON.stringify(await r.json())); bad = false; await pull(); d.remove(); if (installed()) location.reload(); else done(); return }
        m.textContent = r.status === 401 ? 'GitHub does not know that key. Copy it again?' : `That key can't open ${REPO}. Check that you picked that repo.`;
      } catch { m.textContent = 'No connection. Try again in a moment.' }
      was ? ls.set('spark-key', was) : ls.del('spark-key'); b.disabled = false;
    };
    document.body.appendChild(d);
  }
  function done() {
    const d = document.createElement('div'); d.id = 'setup';
    d.innerHTML = `<div class="su"><h2>Connected ✓</h2><button id="su-inst" ${install ? '' : 'hidden'}>Install the app</button>
      <small>No install button? Open the browser menu and tap "Add to Home screen".</small><button id="su-skip" class="q">Go to the timer</button></div>`;
    d.querySelector('#su-inst').onclick = async () => { if (install) { install.prompt(); await install.userChoice; location.reload() } };
    d.querySelector('#su-skip').onclick = () => location.reload();
    document.body.appendChild(d);
  }

  /* updates: compare version.txt when the app opens or comes back; reload only while the timer is at the start, so a paused time is never lost */
  const mine = document.documentElement.dataset.v;
  let fresh = false;
  const swap = () => { const p = document.getElementById('play'), t = document.getElementById('tc'); if (fresh && !(p && (p.classList.contains('run') || document.getElementById('time').textContent !== '2:00')) && (!t || t.hidden) && !document.getElementById('setup')) location.reload() };
  async function update() {
    try {
      const v = (await (await fetch('version.txt', { cache: 'no-store' })).text()).trim();
      if (/^[0-9a-f]{12}$/.test(v) && v !== mine && ls.get('spark-tried') !== v) { ls.set('spark-tried', v); fresh = true }
    } catch {}
    swap();
  }
  const config = () => call('app/config.json').then(async r => { if (r.ok) ls.set('spark-cfg', JSON.stringify(await r.json())) });
  const wake = () => { if (document.hidden) return; update(); if (key() && !bad) { pull().catch(() => {}); config().catch(() => {}); flush() } };
  addEventListener('DOMContentLoaded', () => { if (!key()) setup(); wake() });
  document.addEventListener('visibilitychange', () => document.hidden ? flush() : wake());
  addEventListener('online', wake);
  setInterval(() => { if (!document.hidden) { swap(); if (key() && !bad) pull().catch(() => {}) } }, 60000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
