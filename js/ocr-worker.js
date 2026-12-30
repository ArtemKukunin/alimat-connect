/* ALIMAT Connect — odczyt strefy MRZ ze zdjęcia dokumentu, w całości w przeglądarce (Tesseract, pliki z naszego serwera).
   Zdjęcie nie opuszcza urządzenia. Wejście: obraz PNG (Uint8Array) przycięty do dolnej części dokumentu. */
let api = null, M = null;
async function init() {
  if (api) return;
  importScripts('../vendor/ocr/tesseract-core-lstm.wasm.js');
  M = await self.TesseractCore();
  const r = await fetch('../vendor/ocr/eng.traineddata');
  if (!r.ok) throw new Error('DATA');
  M.FS.writeFile('/eng.traineddata', new Uint8Array(await r.arrayBuffer()));
  api = new M.TessBaseAPI();
  if (api.Init('/', 'eng', 1) !== 0) throw new Error('INIT');
  api.SetVariable('tessedit_char_whitelist', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<');
  api.SetVariable('tessedit_pageseg_mode', '6');
  api.SetVariable('load_system_dawg', '0');
  api.SetVariable('load_freq_dawg', '0');
}
self.onmessage = async e => {
  const { id, png } = e.data || {};
  try {
    await init();
    M.FS.writeFile('/input', png);
    if (api.SetImageFile(1, 0) === 1) throw new Error('IMAGE');
    api.Recognize(null);
    const text = api.GetUTF8Text();
    api.Clear();
    self.postMessage({ id, text });
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
