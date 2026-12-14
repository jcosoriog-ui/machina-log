import { grayToRgba, makeVariants, rgbaToGray, type Roi } from './image';
import { pickOdometer, type OdometerGuess, type RawReading } from './pick';

/** Etapas para mostrar avance al usuario. */
export type OcrProgress = { stage: 'engine' | 'reading'; ratio: number; label: string };

type TessWorker = import('tesseract.js').Worker;

let workerPromise: Promise<TessWorker> | undefined;
let onProgress: ((p: OcrProgress) => void) | undefined;

function assetUrl(path: string): string {
  // Relativo al documento: funciona igual en la raíz y en una subruta (GitHub Pages).
  return new URL(path, document.baseURI).href;
}

async function getWorker(): Promise<TessWorker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, PSM } = await import('tesseract.js');
      const worker = await createWorker('eng', 1, {
        workerPath: assetUrl('ocr/worker.min.js'),
        corePath: assetUrl('ocr/core'),
        langPath: assetUrl('ocr/lang'),
        workerBlobURL: false,
        cacheMethod: 'none', // el service worker ya guarda los archivos
        logger: (m) => {
          if (typeof m.progress !== 'number') return;
          if (/loading|initializ/i.test(m.status)) {
            onProgress?.({ stage: 'engine', ratio: m.progress, label: 'Preparando el lector…' });
          }
        },
      });
      await worker.setParameters({ tessedit_char_whitelist: '0123456789.', tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      return worker;
    })().catch((e) => {
      workerPromise = undefined; // permite reintentar (p. ej. sin señal la primera vez)
      throw e;
    });
  }
  return workerPromise;
}

/** Descarga y arranca el lector con anticipación (así queda en caché para usarlo sin señal). */
export async function prepareReader(cb?: (p: OcrProgress) => void): Promise<void> {
  onProgress = cb;
  try {
    await getWorker();
  } finally {
    onProgress = undefined;
  }
}

/** Libera el motor (memoria) cuando ya no se necesita. */
export async function disposeReader(): Promise<void> {
  const p = workerPromise;
  workerPromise = undefined;
  if (p) await (await p.catch(() => undefined))?.terminate();
}

async function decode(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // El decode ya terminó; el bitmap queda en el elemento.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/** Recorta la región a resolución original (las fotos de 12 MP conservan los dígitos nítidos). */
export async function cropFromBlob(blob: Blob, roi: Roi) {
  const img = await decode(blob);
  const sw = img.naturalWidth, sh = img.naturalHeight;
  const sx = Math.round(roi.x * sw), sy = Math.round(roi.y * sh);
  const cw = Math.max(1, Math.min(sw - sx, Math.round(roi.w * sw)));
  const ch = Math.max(1, Math.min(sh - sy, Math.round(roi.h * sh)));
  // Tope para no gastar memoria con recortes enormes: el OCR reescala de todas formas.
  const k = Math.min(1, 1400 / Math.max(cw, ch));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cw * k));
  canvas.height = Math.max(1, Math.round(ch * k));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('El navegador no permite procesar la imagen.');
  ctx.drawImage(img, sx, sy, cw, ch, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return rgbaToGray(data, width, height);
}

function toPngBlob(g: ReturnType<typeof rgbaToGray>): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = g.width;
  canvas.height = g.height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(g.width, g.height);
  img.data.set(grayToRgba(g));
  ctx.putImageData(img, 0, 0);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo preparar la imagen'))), 'image/png'));
}

export interface ReadResult {
  guess?: OdometerGuess;
  readings: RawReading[];
}

const TIMEOUT_MS = 90_000;

export async function readOdometer(
  blob: Blob,
  roi: Roi,
  opts: { lastKm?: number; onProgress?: (p: OcrProgress) => void } = {},
): Promise<ReadResult> {
  onProgress = opts.onProgress;
  const run = async (): Promise<ReadResult> => {
    onProgress?.({ stage: 'engine', ratio: 0, label: 'Preparando el lector…' });
    const worker = await getWorker();
    const crop = await cropFromBlob(blob, roi);
    const variants = makeVariants(crop);
    const readings: RawReading[] = [];
    for (let i = 0; i < variants.length; i++) {
      onProgress?.({ stage: 'reading', ratio: i / variants.length, label: 'Leyendo el kilometraje…' });
      const { data } = await worker.recognize(await toPngBlob(variants[i]!.gray));
      readings.push({ text: data.text, confidence: data.confidence });
    }
    onProgress?.({ stage: 'reading', ratio: 1, label: 'Listo' });
    console.debug('[ocr] lecturas', JSON.stringify(readings));
    return { guess: pickOdometer(readings, { lastKm: opts.lastKm }), readings };
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('La lectura tardó demasiado.')), TIMEOUT_MS); }),
    ]);
  } finally {
    clearTimeout(timer);
    onProgress = undefined;
  }
}
