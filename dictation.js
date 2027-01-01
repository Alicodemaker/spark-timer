/* Dictation for the thought box: start, stop, onPartial, onFinal, onState, as the page knows it from Claude.
   Two engines. 'local' = tinyasr in voice/, on this device, after one download the user says yes to. 'system' = the browser's own
   speech recognition, which may send audio to a server of the browser's maker. Typing works whatever happens here. */
window.makeDictation = (V) => {
  const $ = id => document.getElementById(id), HZ = 16000;
  const ls = { get(k) { try { return localStorage.getItem(k) } catch { return null } }, set(k, v) { try { localStorage.setItem(k, v) } catch {} } };
  const on = { p() {}, f() {}, s() {} };
  const say = t => { const m = $('tcmsg'); if (m && !$('tc').hidden) m.textContent = t };

  /* ---------- which engine ---------- */
  const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
  const able = (() => { try {
    return !!V && isSecureContext && WebAssembly.validate(SIMD) && typeof AudioWorkletNode === 'function' && typeof DecompressionStream === 'function' &&
      typeof Worker === 'function' && !!window.caches && !!crypto.subtle && !!navigator.mediaDevices?.getUserMedia && !(navigator.deviceMemory < 4);
  } catch { return false } })();
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recBad = false; /* only for this visit: it may have been the connection */
  /* kept on the device: bad = why tinyasr is not used ('failed', 'slow'), pick = the user chose the browser's. A voice update clears both */
  let mem = {}; try { mem = JSON.parse(ls.get('spark-voice')) || {} } catch {}
  if (V && mem.v !== V.v) mem = { v: V.v };
  const note = o => { Object.assign(mem, o); ls.set('spark-voice', JSON.stringify(mem)) };
  const sysOK = () => !!Rec && !recBad, localOK = () => able && mem.bad !== 'failed' && !(mem.bad === 'slow' && sysOK());
  const engine = () => localOK() && !(mem.pick === 'system' && sysOK()) ? 'local' : sysOK() ? 'system' : '';
  const hideIfNone = () => { if (!engine() && $('tcmic')) $('tcmic').hidden = true };

  /* ---------- the files: own cache, each under its content hash, so app updates leave them alone ---------- */
  const url = n => new URL(`voice/${n}?${V.files[n].h}`, document.baseURI).href;
  const missing = async () => { const c = await caches.open(V.cache), L = []; for (const n in V.files) if (!await c.match(url(n))) L.push(n); return L };
  const MB = n => Math.max(1, Math.round(n / 1e6));
  let loading = null, wanted = false; /* wanted = start listening when the download is done */
  async function fetchAll(list) {
    /* an older sw.js would save a second copy: give a new one a moment to take over (and clean up below) */
    await Promise.race([new Promise(f => setTimeout(f, 1500)), (async () => { const g = await navigator.serviceWorker?.getRegistration(); if (!g) return; await g.update(); const k = g.installing || g.waiting; if (k) await new Promise(f => { k.onstatechange = () => /activated|redundant/.test(k.state) && f(); k.onstatechange() }) })().catch(() => {})]);
    const c = await caches.open(V.cache), total = list.reduce((a, n) => a + V.files[n].size, 0); let got = 0;
    for (const n of list) {
      const r = await fetch(url(n)); if (!r.ok) throw new Error(n + ' ' + r.status);
      const rd = r.body.getReader(), parts = [];
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; if (wanted) say(`Downloading ${Math.min(MB(total), Math.floor(got / 1e6))} of ${MB(total)} MB. You can keep typing.`) }
      const b = new Blob(parts), h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].map(v => v.toString(16).padStart(2, '0')).join('');
      if (!h.startsWith(V.files[n].h)) throw new Error(n + ' arrived damaged');
      await c.put(url(n), new Response(b, { headers: { 'Content-Type': n.endsWith('.js') ? 'text/javascript' : n.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } }));
    }
    /* drop files of older voice versions */
    const keep = new Set(Object.keys(V.files).map(url));
    for (const q of await c.keys()) if (!keep.has(q.url)) await c.delete(q);
    for (const k of await caches.keys()) if (k.startsWith('spark-voice-') && k !== V.cache) await caches.delete(k);
    setTimeout(async () => { for (const k of await caches.keys()) if (k !== V.cache) { const o = await caches.open(k); for (const q of await o.keys()) if (q.url.includes('/voice/')) o.delete(q) } }, 4000);
    /* asks nothing in Chrome; Firefox would show a question, so not there */
    if ('userAgentData' in navigator) navigator.storage?.persist?.().catch(() => {});
  }
  function download(list) {
    wanted = true; ask(null);
    if (!loading) { say('Downloading…'); loading = fetchAll(list).then(() => '', e => e.name === 'QuotaExceededError' ? 'Not enough free space on this device for the download.' : navigator.onLine ? 'The download stopped. Tap the mic to go on.' : 'No internet. Tap the mic again when you are online.').then(async err => {
      loading = null; const go = wanted && !$('tc').hidden; wanted = false;
      if (err) { if (go) say(err) } else if (go) { say('Ready. Opening the mic…'); await record() }
    }) }
    return loading;
  }
  /* a question or a choice under the message; built here, so the page itself stays as it is */
  function ask(buttons) {
    let d = $('tcask'); if (d) d.remove(); if (!buttons) return;
    d = document.createElement('div'); d.id = 'tcask'; d.className = 'tcrow'; d.style.cssText = 'flex-wrap:wrap;justify-content:flex-start';
    buttons.forEach(([t, f], i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; if (!i) b.style.cssText = 'background:#8ea2ff;color:#0b0e1a;font-weight:700'; b.onclick = f; d.append(b) });
    $('tcmsg').after(d);
  }

  /* ---------- the microphone ---------- */
  async function openMic(onPiece, onLost) {
    const C = window.AudioContext, ctx = new C(); ctx.resume().catch(() => {});
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
      await ctx.audioWorklet.addModule(url('mic.js'));
      if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 1000))]);
      if (ctx.state !== 'running') throw new DOMException('', 'SuspendedError');
    } catch (e) { stream?.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {}); throw e }
    const src = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'mic', { numberOfOutputs: 0 });
    let open = true, ended = null;
    node.port.onmessage = ({ data }) => { if (data === 'end') ended?.(); else onPiece(data) };
    src.connect(node);
    stream.getTracks().forEach(t => t.onended = () => open && onLost()); ctx.onstatechange = () => { if (open && ctx.state !== 'running') onLost() };
    const close = () => { if (!open) return; open = false; stream.getTracks().forEach(t => t.stop()); src.disconnect(); ctx.close().catch(() => {}) };
    return { close, /* the last words are still on their way through the device: wait a moment, then take the rest */
      async finish() { await new Promise(r => setTimeout(r, 180)); await new Promise(r => { ended = r; setTimeout(r, 400); node.port.postMessage('flush') }); close() } };
  }
  const micError = e => ({ NotAllowedError: 'The mic is blocked for this app. Allow it in the site settings of your browser, or just type.', SecurityError: 'The mic is blocked for this app. Allow it in the site settings of your browser, or just type.',
    NotFoundError: 'No microphone found. You can type instead.', NotReadableError: 'Another app is using the mic. Close it and try again.', SuspendedError: 'Tap the mic once more to start.' })[e.name] || 'The mic did not start. Try again, or just type.';

  /* ---------- tinyasr ---------- */
  let run = null; /* the dictation going on: recording, or writing down its last words */
  let w = null, ready = false, idle = 0, ids = 0;
  const stats = {};
  const rest = () => { clearTimeout(idle); if (w) { w.terminate(); w = null; ready = false } };
  function restSoon() { clearTimeout(idle); if (document.hidden) rest(); else idle = setTimeout(() => { if (!run) rest() }, 180000) }
  function wake(plainOnly) {
    clearTimeout(idle); if (w) return;
    ready = false; let k; try { k = w = new Worker(url('worker.js')) } catch (e) { setTimeout(() => trouble(String(e))); return }
    k.onmessage = ({ data }) => { if (k === w) heard(data) }; k.onerror = e => { e.preventDefault?.(); if (k === w) trouble('crashed') };
    k.postMessage({ type: 'init', cache: V.cache, fast: plainOnly ? '' : url('tinyasr-relaxed.wasm'), plain: url('tinyasr.wasm'), vad: url('silero_vad.onnx.gz'), asr: url('en-ru-uk.tzf.gz') });
  }
  const text = L => L.reduce((a, t) => a + (a && !t.join ? ' ' : '') + t.text, '').trim();
  const feed = r => { w?.postMessage({ type: 'start', id: r.id }); r.kept.forEach(k => w?.postMessage({ type: 'audio', id: r.id, x: k.x })) };
  async function record() {
    let set; const r = run = { mode: 'local', phase: 'open', id: ++ids, base: 0, sent: 0, done: 0, kept: [], partial: '', win: [], tries: 0, quiet: 0, over: new Promise(f => set = f) };
    r.close = v => { if (r.closed) return; r.closed = true; clearInterval(r.tick); r.mic?.close(); if (run === r) { run = null; restSoon() } set(v || {}) };
    try { r.mic = await openMic(x => piece(r, x), () => { if (run === r) stop() }) }
    catch (e) { if (run === r) say(micError(e)); r.close(); return }
    if (r.closed) { r.mic.close(); return } /* cancelled while the permission question was open */
    if (document.hidden) { r.close(); return }
    r.phase = 'rec'; r.from = performance.now(); wake(); feed(r);
    /* counted in ticks, not by the clock: a phone that sleeps must not look like a stuck engine */
    r.tick = setInterval(() => { if (!ready || r.done < r.sent || r.phase === 'end') { if (++r.quiet > (ready ? 25 : 60)) trouble('stuck') } else r.quiet = 0 }, 1000);
    say('Listening…'); on.s({ state: 'listening' });
  }
  function piece(r, x) { if (r.closed) return; r.kept.push({ at: r.sent, x }); r.sent += x.length; if (r.phase !== 'open') w?.postMessage({ type: 'audio', id: r.id, x }) }
  function words(r, ev, last) {
    for (const e of ev) {
      if (e.type === 'commit' && e.words.length) {
        let t = text(e.words); if (last) t = t.replace(/\s*(\.\.\.|…)$/, ''); /* it marks a cut-off sentence; he simply stopped */
        r.partial = ''; const end = r.base + e.words[e.words.length - 1].end * HZ;
        r.kept = r.kept.filter(k => k.at + k.x.length > end); if (t) on.f({ text: t });
      } else if (e.type === 'partial') { r.partial = text([...e.open, ...e.tail]); if (r.partial && !last) on.p({ text: r.partial }) }
    }
    /* long silence: nothing to save there */
    if (!r.partial) r.kept = r.kept.filter(k => k.at > r.done - 10 * HZ);
  }
  function heard(m) {
    if (m.type === 'ready') { ready = true; stats.build = m.build; stats.load = Math.round(m.unpack + m.load); if (run) run.quiet = 0; return }
    const r = run; if (m.type === 'fail') { if (m.at === 'init' || (r && m.id === r.id)) trouble(m.text); return }
    if (!r || m.id !== r.id) return; r.quiet = 0;
    if (m.type === 'heard') {
      r.done += m.n; words(r, m.ev);
      /* speed over the last 8 seconds of sound: 1 = exactly as fast as he talks */
      r.win.push(m); let n = r.win.reduce((a, q) => a + q.n, 0); while (n - r.win[0].n > 8 * HZ) n -= r.win.shift().n;
      const load = r.win.reduce((a, q) => a + q.ms, 0) / (n / HZ * 1000), behind = (r.sent - r.done) / HZ;
      stats.speed = +load.toFixed(2); stats.top = Math.max(stats.top || 0, n > 4 * HZ ? stats.speed : 0); stats.behind = +Math.max(stats.behind || 0, r.done > 4 * HZ ? behind : 0).toFixed(1);
      if (n > 4 * HZ && load > .9 && behind > 2) r.slow = true;
      if (r.phase === 'end' && behind > 1) say(`Writing down the last ${Math.ceil(behind)} seconds…`);
    } else if (m.type === 'end') {
      words(r, m.ev, true); if (r.partial) on.f({ text: r.partial });
      stats.wait = Math.round(performance.now() - r.stopAt); if (stats.wait > 5000 && ready) r.slow = true;
      if (r.slow) note({ bad: 'slow' });
      say(r.slow && sysOK() ? 'That was slow on this device. Next time the mic uses the browser’s speech recognition.' : ''); r.close();
    }
  }
  /* the engine broke. Everything not written down yet is still in r.kept: try once more with the plain build, else hand the sound back */
  function trouble(why) {
    stats.trouble = why; console.warn('dictation:', why); rest(); const r = run; if (!r || r.mode !== 'local') return;
    if (!r.tries++) {
      r.id = ++ids; r.base = r.done = r.kept.length ? r.kept[0].at : r.sent; r.win = []; r.quiet = 0; r.partial = '';
      wake(true); feed(r);
      if (r.phase === 'end' && !r.ending) w?.postMessage({ type: 'stop', id: r.id }); return;
    }
    note({ bad: 'failed' }); const sound = r.kept, had = r.partial; if (had) on.f({ text: had });
    on.s({ state: 'idle' }); r.close({ lost: true }); hideIfNone();
    say('Dictation stopped working on this device. ' + (sound.length ? 'Your words are not lost: play them back and type them.' : '') + (sysOK() ? ' Next time the mic uses the browser’s speech recognition.' : ''));
    if (sound.length) { unheard = true; ask([['▶ Play it back', () => play(sound)]]) }
  }
  let player = null, unheard = false; /* sound he still has to type out */
  function play(L) { player?.close().catch(() => {}); const c = player = new AudioContext(), n = L.reduce((a, k) => a + k.x.length, 0), b = c.createBuffer(1, n, HZ); let at = 0; for (const k of L) { b.copyToChannel(k.x, 0, at); at += k.x.length } const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start() }

  /* ---------- the browser's speech recognition ---------- */
  function listen() {
    let set; const r = run = { mode: 'system', partial: '', over: new Promise(f => set = f) }, c = new Rec(); r.rec = c;
    r.close = v => { if (r.closed) return; r.closed = true; clearTimeout(r.late); if (run === r) run = null; on.s({ state: 'idle' }); set(v || {}) };
    c.lang = 'en-US'; c.interimResults = true; c.continuous = false;
    c.onstart = () => { if (run === r) on.s({ state: 'listening' }) };
    c.onresult = e => { if (r.closed) return; let p = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript.trim(); if (e.results[i].isFinal) { r.partial = ''; if (t) on.f({ text: t }) } else p += (p ? ' ' : '') + t } if (p) { r.partial = p; on.p({ text: p }) } };
    /* ended without a final version: what was on screen counts */
    r.finish = () => { if (r.closed) return; if (r.partial) on.f({ text: r.partial }); r.close() };
    c.onend = r.finish;
    c.onerror = e => {
      if (r.closed) return; const q = e.error; let t = '', next = null;
      if (q === 'not-allowed' ) t = micError({ name: 'NotAllowedError' });
      else if (q === 'audio-capture') t = micError({ name: 'NotFoundError' });
      else if (q === 'no-speech') t = 'I didn’t hear anything. Tap the mic to try again.';
      else if (q !== 'aborted') {
        if (q !== 'network' || navigator.onLine) recBad = true;
        const other = engine() === 'local' || (q === 'network' && localOK());
        t = other ? 'The browser’s speech recognition didn’t work.' : q === 'network' && !recBad ? 'The browser’s speech recognition needs internet. You can type instead.' : 'Speech recognition doesn’t work in this browser. You can type instead.'; if (other) next = () => local(true);
      }
      r.finish(); if (t) say(t); hideIfNone(); if (next) next();
    };
    try { c.start() } catch { recBad = true; r.close(); say('The mic did not start. You can type instead.'); hideIfNone() }
  }

  /* ---------- start, stop, cancel ---------- */
  async function local(again) {
    let L; try { L = await missing() } catch { note({ bad: 'failed' }); return begin() }
    if (!L.length) return record();
    if (loading) { wanted = true; return }
    const sum = L.reduce((a, n) => a + V.files[n].size, 0), size = MB(sum);
    /* a voice update that leaves the big speech model as it is: small, and he said yes to the download before */
    if (sum < 2.5e6) return download(L);
    say((again ? 'The browser’s speech recognition didn’t work. ' : '') + `This device can do dictation by itself, also offline. It needs one download of ${size} MB.`);
    ask([[`Download ${size} MB`, () => download(L)], sysOK() ? ['Use the browser’s instead', () => { note({ pick: 'system' }); ask(null); say(''); listen() }] : ['Not now', () => { ask(null); say('') }]]);
  }
  async function begin() { ask(null); unheard = false; const e = engine(); if (e === 'local') await local(); else if (e === 'system') { say(''); listen() } else { hideIfNone(); say('Dictation doesn’t work on this device. You can type instead.') } }
  async function start() { if (run) return; try { await begin() } catch (e) { console.warn(e); say('The mic did not start. Try again, or just type.') } }
  async function stop() {
    const r = run; if (!r) return {};
    if (r.mode === 'system') { if (!r.late) { r.late = setTimeout(() => { try { r.rec.abort() } catch {} r.finish() }, 3000); try { r.rec.stop() } catch { r.finish() } } return r.over }
    if (r.phase === 'open') { r.close(); return r.over }
    if (r.phase === 'rec') {
      r.phase = 'end'; r.ending = true; r.stopAt = performance.now(); say('Writing down the last words…');
      await r.mic.finish(); r.ending = false; if (!r.closed) { on.s({ state: 'idle' }); w?.postMessage({ type: 'stop', id: r.id }) }
    }
    return r.over;
  }
  /* stops at once and forgets everything that was heard */
  function cancel() {
    wanted = unheard = false; ask(null); player?.close().catch(() => {}); player = null; const r = run; if (!r) return;
    if (r.mode === 'system') { r.partial = ''; const c = r.rec; r.close(); try { c.abort() } catch {} } else { r.close(); w?.postMessage({ type: 'drop' }); on.s({ state: 'idle' }) }
  }
  /* Save while listening: first the last words, then the page's own Save. Cancel: nothing stays in the box */
  let saving = false;
  document.addEventListener('click', e => {
    const b = e.target.closest?.('#tcs,#tcx'); if (!b) return;
    if (b.id === 'tcx') { saving = false; cancel(); $('tct').value = ''; $('tcmsg').textContent = ''; return }
    if (!run && !saving) {
      /* Save on an empty box would close it and lose that sound */
      if (unheard && !$('tct').value.trim()) { e.stopImmediatePropagation(); say('Play it back and type it first, or press Cancel.') }
      return;
    }
    e.stopImmediatePropagation(); e.preventDefault(); if (saving) return; saving = true;
    stop().then(({ lost }) => { if (!saving) return; saving = false; if (!lost && !$('tc').hidden) b.click() });
  }, true);
  addEventListener('DOMContentLoaded', () => new MutationObserver(() => { if ($('tc').hidden) { saving = false; cancel() } }).observe($('tc'), { attributes: true, attributeFilter: ['hidden'] }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (w && !run) restSoon(); return } if (run) stop(); else rest() });
  addEventListener('pagehide', () => { if (run) stop() });

  if (!engine()) return null;
  return { onPartial: f => on.p = f, onFinal: f => on.f = f, onState: f => on.s = f, start, stop, get busy() { return !!(run || loading) }, stats };
};
