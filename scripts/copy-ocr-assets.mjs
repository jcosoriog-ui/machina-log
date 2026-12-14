// Copia el motor de OCR (tesseract.js, Apache-2.0) y el modelo de idioma al directorio público,
// para que la app los sirva desde su propio origen (sin CDN: funciona sin conexión tras la primera lectura).
// Los archivos generados no se versionan (ver .gitignore).
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'ocr');
const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));

const tess = pkgDir('tesseract.js');
const core = pkgDir('tesseract.js-core');
const lang = join(pkgDir('@tesseract.js-data/eng'), '4.0.0_best_int');

await mkdir(join(out, 'core'), { recursive: true });
await mkdir(join(out, 'lang'), { recursive: true });
await copyFile(join(tess, 'dist', 'worker.min.js'), join(out, 'worker.min.js'));
// Solo las variantes LSTM con WASM embebido; el navegador usa la primera que su CPU soporte.
for (const f of ['tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js']) {
  await copyFile(join(core, f), join(out, 'core', f));
}
await copyFile(join(lang, 'eng.traineddata.gz'), join(out, 'lang', 'eng.traineddata.gz'));
await writeFile(
  join(out, 'NOTICE.txt'),
  'Componentes de OCR incluidos:\n- tesseract.js y tesseract.js-core (Apache-2.0)\n- Datos de idioma "eng" de tessdata_best (Apache-2.0)\n',
);
console.log('OCR assets copiados a public/ocr');
