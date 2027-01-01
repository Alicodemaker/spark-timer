"""Make the app page from the Spark timer artifact's index.html: python3 build.py <artifact index.html>
Personal parts (tasks, playlist, sound list) are taken out here; the app reads them from the private repo."""
import re, sys, json, hashlib, pathlib
here = pathlib.Path(__file__).parent
s = open(sys.argv[1], encoding='utf-8').read()
def rep(a, b):
    global s
    assert s.count(a) == 1, (a[:60], s.count(a)); s = s.replace(a, b)
def line(start, new):
    global s
    m = re.findall(r'^' + re.escape(start) + r'.*$', s, re.M); assert len(m) == 1, (start, len(m)); s = s.replace(m[0], new); return m[0]
raw = s
i = s.index("const MD='"); j = s.index('const FALLBACK=', i); s = s[:i] + 'const TASKS=[];\n' + s[j:]
line('const FALLBACK=', 'const FALLBACK=SPARK.plan;')
# every text and link of the removed parts, to prove below that none is left
old = raw[raw.index("const MD='"):raw.index('let POS=')]
private = [t for t in re.findall(r'"([^"]{12,})"|\'([^\']{12,})\'', old) for t in t if t]
sounds = json.loads(line('const S=', "const S=SPARK.cfg.sounds||[];if(!S.length)document.querySelector('.snd').style.display='none';")[8:].rstrip(';'))
pl = re.search(r'&list=([\w-]+)&', s).group(1); rep('&list=' + pl + '&', '&list=${SPARK.cfg.playlist}&')
rep("shuffle();$('shuf').textContent='🔀3'", "if(S.length)shuffle();$('shuf').textContent='🔀3'")
s = re.sub(r'<meta name="claude:search".*?>\n', '', s)
rep('</title>', '''</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://api.github.com https://fonts.googleapis.com https://fonts.gstatic.com; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="robots" content="noindex">
<meta name="description" content="A focus timer for tiny steps">
<meta name="theme-color" content="#171b2b">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon-192.png">
<link rel="apple-touch-icon" href="icon-192.png">
<style>
#setup{position:fixed;inset:0;z-index:50;display:grid;place-items:center;padding:16px;background:#0b0d16b8;overflow:auto}
.su{width:100%;max-width:420px;padding:22px;border-radius:24px;background:#1d2131;border:1px solid #ffffff2b;display:flex;flex-direction:column;gap:12px}
.su h2{margin:0;font-size:24px}.su p{margin:0;color:#7fe0d9}.su p:empty{display:none}.su small{color:#a6aec6;font-size:14px}.su label{font-weight:700;margin-top:6px}
.su a,.su button{min-height:52px;border-radius:999px;display:grid;place-items:center;background:#8ea2ff;color:#0b0e1a;font-weight:700;text-decoration:none}
.su button[hidden]{display:none}.su button:disabled{opacity:.5}.su .q{background:none;color:#eef1ff;border:1px solid #ffffff2b}
.su input{min-height:52px;padding:0 16px;border-radius:14px;border:1px solid #ffffff40;background:#13161f;font-size:16px}
</style>
<script>window.VOICE=@VOICE@</script>
<script src="dictation.js"></script>
<script src="shell.js"></script>''')
private += [pl] + [x['u'] for x in sounds]
for bad in private: assert bad not in s, 'private text left in the page'
# the voice files by content: the page knows their size and hash, so a changed file changes the version and is downloaded again
files = {f: {'h': hashlib.sha256((here / 'voice' / f).read_bytes()).hexdigest()[:16], 'size': (here / 'voice' / f).stat().st_size}
         for f in ['worker.js', 'mic.js', 'tinyasr-relaxed.wasm', 'tinyasr.wasm', 'silero_vad.onnx.gz', 'en-ru-uk.tzf.gz']}
rep('@VOICE@', json.dumps({'v': hashlib.sha256(json.dumps(files).encode()).hexdigest()[:12], 'cache': 'spark-voice-1', 'files': files}))
v = hashlib.sha256((s + ''.join((here / f).read_text() for f in ['shell.js', 'dictation.js', 'sw.js', 'manifest.webmanifest'])).encode()).hexdigest()[:12]
rep('<html lang="en">', f'<html lang="en" data-v="{v}">')
s = s.replace('src="shell.js"', f'src="shell.js?{v}"').replace('src="dictation.js"', f'src="dictation.js?{v}"')
(here / 'index.html').write_text(s, encoding='utf-8'); (here / 'version.txt').write_text(v + '\n')
if len(sys.argv) > 2: pathlib.Path(sys.argv[2]).write_text(json.dumps({'playlist': pl, 'sounds': sounds}, ensure_ascii=False, indent=0))
print(v, len(s), len(sounds))
