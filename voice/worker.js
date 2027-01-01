/* Runs tinyasr (WebAssembly, one thread) away from the page, so the timer stays smooth.
   Adapted from tinyasr's web demo (Apache 2.0, see LICENSE). Messages in: init, start, audio, stop, drop. */
'use strict';
let x = null, M = 0, S = 0, cache = null;
const mem = () => new Uint8Array(x.memory.buffer);
const str = p => { if (!p) return ''; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)) };
const put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length] };
const free = ([p, n]) => x.tinyasr_dealloc(p, n);
const file = async url => { const r = await cache.match(url); if (!r) throw new Error('missing ' + url); return r };

/* the faster build where this browser has relaxed SIMD, else the plain one */
async function engine(fast, plain) {
  const env = { now: () => performance.now() / 1000 };
  const make = async url => { const b = await (await file(url)).arrayBuffer(); if (!WebAssembly.validate(b)) throw new Error('not supported: ' + url); return (await WebAssembly.instantiate(b, { env })).instance.exports };
  if (fast) try { x = await make(fast); return 'relaxed' } catch {}
  x = await make(plain); return 'plain';
}
/* unpack straight into tinyasr's memory. The last 4 bytes of a gzip file are its unpacked size */
async function unpack(url) {
  const blob = await (await file(url)).blob(), n = new DataView(await blob.slice(-4).arrayBuffer()).getUint32(0, true);
  const p = x.tinyasr_alloc(n), rd = blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let at = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; if (at + value.length > n) throw new Error('bad file ' + url); mem().set(value, p + at); at += value.length }
  if (at !== n) throw new Error('bad file ' + url);
  return [p, n];
}
async function init(m) {
  const t0 = performance.now();
  cache = await caches.open(m.cache);
  const build = await engine(m.fast, m.plain), vad = await unpack(m.vad), asr = await unpack(m.asr), err = x.tinyasr_alloc(512), t1 = performance.now();
  mem()[err] = 0;
  M = x.tinyasr_load(asr[0], asr[1], vad[0], vad[1], err, 512);
  const e = str(err); free(asr); free(vad); x.tinyasr_dealloc(err, 512);
  if (!M) throw new Error(e || 'could not load the speech model');
  postMessage({ type: 'ready', id: m.id, build, unpack: t1 - t0, load: performance.now() - t1 });
}
function start(m) {
  drop();
  const l = put(new TextEncoder().encode('en\0')), err = x.tinyasr_alloc(512); mem()[err] = 0;
  /* beam 1 and low_cpu: about a third less work on our test clips, same words */
  S = x.tinyasr_session_new(M, l[0], x.tinyasr_clock(), 1, 1, err, 512);
  const e = str(err); free(l); x.tinyasr_dealloc(err, 512);
  if (!S) throw new Error(e || 'could not start');
}
function audio(m) {
  if (!S) return;
  const t = performance.now(), n = m.x.length, p = x.tinyasr_alloc(n * 4);
  new Float32Array(x.memory.buffer, p, n).set(m.x);
  const ev = JSON.parse(str(x.tinyasr_session_push(S, p, n)) || '[]');
  x.tinyasr_dealloc(p, n * 4);
  postMessage({ type: 'heard', id: m.id, n, ms: performance.now() - t, ev });
}
function stop(m) {
  const t = performance.now(), ev = S ? JSON.parse(str(x.tinyasr_session_finish(S)) || '[]') : [];
  drop(); postMessage({ type: 'end', id: m.id, ms: performance.now() - t, ev });
}
function drop() { if (S) { x.tinyasr_session_free(S); S = 0 } }
/* one message after the other: audio that arrives while the model loads waits here */
let line = Promise.resolve();
onmessage = ({ data: m }) => { line = line.then(() => ({ init, start, audio, stop, drop })[m.type](m)).catch(e => postMessage({ type: 'fail', id: m.id, at: m.type, text: String(e && e.message || e) })) };
