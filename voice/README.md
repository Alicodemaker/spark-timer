# voice: on-device dictation

Speech recognition by [tinyasr](https://github.com/dkaraush/tinyasr) (Apache 2.0, see `LICENSE`), commit `82df8aaa266baacd80f54f80459028dd24e55b31`.

Copied unchanged from there: `tinyasr-relaxed.wasm`, `tinyasr.wasm`, `en-ru-uk.tzf.gz` (only English is used), `silero_vad.onnx.gz` ([Silero VAD](https://github.com/snakers4/silero-vad), MIT, see `LICENSE-silero-vad`).
The speech model was trained mainly on [YODAS](https://huggingface.co/datasets/espnet/yodas3) (CC BY 3.0).

Changed from tinyasr's web demo (`web/index.html`): `worker.js` (one language, one thread, reads its files from the app's cache) and `mic.js` (sends the last samples when asked).

The control code is `dictation.js` in the folder above. `build.py` writes the size and hash of each file here into the page, so a changed file reaches phones and only that file is downloaded again.
