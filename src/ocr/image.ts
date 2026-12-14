/**
 * Preprocesado de imagen en escala de grises, en funciones puras (probables en Node).
 * Las variantes replican las que dieron mejor resultado al calibrar con fotos reales de tableros:
 * recorte → autocontraste → ampliación → (opcional) inversión → margen.
 */
export interface Gray {
  width: number;
  height: number;
  data: Uint8ClampedArray; // 1 byte por píxel, 0 = negro
}

import type { Roi } from '../domain/types';
export type { Roi };

export const MIN_ROI = 0.03;

export function clampRoi(r: Roi): Roi {
  const w = Math.min(1, Math.max(MIN_ROI, r.w));
  const h = Math.min(1, Math.max(MIN_ROI, r.h));
  return { x: Math.min(1 - w, Math.max(0, r.x)), y: Math.min(1 - h, Math.max(0, r.y)), w, h };
}

export function isValidRoi(r: unknown): r is Roi {
  if (!r || typeof r !== 'object') return false;
  const o = r as Record<string, unknown>;
  return ['x', 'y', 'w', 'h'].every((k) => typeof o[k] === 'number' && Number.isFinite(o[k] as number)) &&
    (o.w as number) >= MIN_ROI && (o.h as number) >= MIN_ROI && (o.x as number) >= 0 && (o.y as number) >= 0 &&
    (o.x as number) + (o.w as number) <= 1.0001 && (o.y as number) + (o.h as number) <= 1.0001;
}

export function rgbaToGray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    data[i] = Math.round(0.299 * rgba[j]! + 0.587 * rgba[j + 1]! + 0.114 * rgba[j + 2]!);
  }
  return { width, height, data };
}

export function grayToRgba(g: Gray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(g.width * g.height * 4);
  for (let i = 0, j = 0; i < g.data.length; i++, j += 4) {
    const v = g.data[i]!;
    out[j] = v; out[j + 1] = v; out[j + 2] = v; out[j + 3] = 255;
  }
  return out;
}

export function cropGray(g: Gray, roi: Roi): Gray {
  const r = clampRoi(roi);
  const x0 = Math.floor(r.x * g.width);
  const y0 = Math.floor(r.y * g.height);
  const w = Math.max(1, Math.min(g.width - x0, Math.round(r.w * g.width)));
  const h = Math.max(1, Math.min(g.height - y0, Math.round(r.h * g.height)));
  const data = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) data.set(g.data.subarray((y0 + y) * g.width + x0, (y0 + y) * g.width + x0 + w), y * w);
  return { width: w, height: h, data };
}

/** Estira el histograma entre los percentiles 1 y 99 (ignora reflejos y puntos muertos aislados). */
export function autocontrast(g: Gray): Gray {
  const hist = new Array<number>(256).fill(0);
  for (const v of g.data) hist[v]!++;
  const total = g.data.length;
  let lo = 0, hi = 255, acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]!; if (acc >= total * 0.01) { lo = i; break; } }
  acc = 0;
  for (let i = 255; i >= 0; i--) { acc += hist[i]!; if (acc >= total * 0.01) { hi = i; break; } }
  if (hi - lo < 8) return { ...g, data: g.data.slice() }; // casi plana: no amplificar ruido
  const out = new Uint8ClampedArray(g.data.length);
  const k = 255 / (hi - lo);
  for (let i = 0; i < out.length; i++) out[i] = (g.data[i]! - lo) * k;
  return { width: g.width, height: g.height, data: out };
}

export function invertGray(g: Gray): Gray {
  const out = new Uint8ClampedArray(g.data.length);
  for (let i = 0; i < out.length; i++) out[i] = 255 - g.data[i]!;
  return { width: g.width, height: g.height, data: out };
}

/** Escalado bilineal (suficiente para texto; al reducir se promedia por áreas para no perder trazos finos). */
export function resizeGray(g: Gray, width: number, height: number): Gray {
  width = Math.max(1, Math.round(width));
  height = Math.max(1, Math.round(height));
  if (width === g.width && height === g.height) return { ...g, data: g.data.slice() };
  const out = new Uint8ClampedArray(width * height);
  const sx = g.width / width, sy = g.height / height;
  if (sx > 1 || sy > 1) {
    // Reducción: promedio de caja.
    for (let y = 0; y < height; y++) {
      const y0 = Math.floor(y * sy), y1 = Math.min(g.height, Math.max(y0 + 1, Math.ceil((y + 1) * sy)));
      for (let x = 0; x < width; x++) {
        const x0 = Math.floor(x * sx), x1 = Math.min(g.width, Math.max(x0 + 1, Math.ceil((x + 1) * sx)));
        let sum = 0, n = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { sum += g.data[yy * g.width + xx]!; n++; }
        out[y * width + x] = sum / n;
      }
    }
    return { width, height, data: out };
  }
  for (let y = 0; y < height; y++) {
    const fy = Math.min(g.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(g.height - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.min(g.width - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(g.width - 1, x0 + 1), tx = fx - x0;
      const a = g.data[y0 * g.width + x0]!, b = g.data[y0 * g.width + x1]!;
      const c = g.data[y1 * g.width + x0]!, d = g.data[y1 * g.width + x1]!;
      out[y * width + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    }
  }
  return { width, height, data: out };
}

export function padGray(g: Gray, border: number, value: number): Gray {
  const width = g.width + border * 2, height = g.height + border * 2;
  const out = new Uint8ClampedArray(width * height).fill(value);
  for (let y = 0; y < g.height; y++) out.set(g.data.subarray(y * g.width, (y + 1) * g.width), (y + border) * width + border);
  return { width, height, data: out };
}

/** Valor típico del fondo: mediana del borde del recorte (el marco rodea los dígitos, así que el borde es fondo). */
export function borderMedian(g: Gray): number {
  const vals: number[] = [];
  for (let x = 0; x < g.width; x++) { vals.push(g.data[x]!, g.data[(g.height - 1) * g.width + x]!); }
  for (let y = 0; y < g.height; y++) { vals.push(g.data[y * g.width]!, g.data[y * g.width + g.width - 1]!); }
  vals.sort((a, b) => a - b);
  return vals[vals.length >> 1]!;
}

export interface Variant {
  name: string;
  gray: Gray;
}

/** Alturas objetivo (px) del recorte ampliado; 250 y 375 equivalen a los ×2 y ×3 que funcionaron en la calibración. */
export const TARGET_HEIGHTS = [180, 250, 375] as const;
const MAX_WIDTH = 2400;

/** A partir del recorte, genera las variantes (3 tamaños × normal/invertida) que se leerán y votarán. */
export function makeVariants(crop: Gray): Variant[] {
  const base = autocontrast(crop);
  const bg = borderMedian(base);
  const out: Variant[] = [];
  for (const th of TARGET_HEIGHTS) {
    const k = Math.min(th / base.height, MAX_WIDTH / base.width);
    const scaled = resizeGray(base, base.width * k, base.height * k);
    // El margen toma el color del fondo (no blanco/negro fijo) para que no parezca un marco con borde.
    out.push({ name: `h${th}`, gray: padGray(scaled, 30, bg) });
    out.push({ name: `h${th}-inv`, gray: padGray(invertGray(scaled), 30, 255 - bg) });
  }
  return out;
}
