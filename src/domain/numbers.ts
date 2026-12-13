/**
 * Entrada y formato de números para es-CL.
 * El teclado de iOS puede entregar coma o punto decimal según la configuración regional,
 * así que el análisis acepta ambos.
 */

/** Decimal: "12,5" "12.5" "1.234,5" "1,234.5" → número. Devuelve undefined si no es válido. */
export function parseDecimal(input: string): number | undefined {
  const s = input.trim().replace(/\s/g, '');
  if (!s) return undefined;
  if (!/^[0-9.,]+$/.test(s)) return undefined;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let normalized: string;
  if (lastComma >= 0 && lastDot >= 0) {
    // El separador que aparece último es el decimal.
    const decimalSep = lastComma > lastDot ? ',' : '.';
    const thousandSep = decimalSep === ',' ? '.' : ',';
    normalized = s.split(thousandSep).join('').replace(decimalSep, '.');
  } else if (lastComma >= 0) {
    if (s.indexOf(',') !== lastComma) {
      normalized = s.split(',').join(''); // varias comas: miles
    } else {
      normalized = s.replace(',', '.');
    }
  } else if (lastDot >= 0 && s.indexOf('.') !== lastDot) {
    normalized = s.split('.').join(''); // varios puntos: miles
  } else {
    normalized = s;
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : undefined;
}

/** Entero (kilometraje, montos en pesos): cualquier punto, coma o espacio es separador de miles. */
export function parseInteger(input: string): number | undefined {
  const s = input.trim().replace(/[\s.,]/g, '');
  if (!s || !/^[0-9]+$/.test(s)) return undefined;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : undefined;
}

/**
 * Kilometraje. "18.151" o "18,151" son miles; "18151.5" es un decimal y se redondea.
 * (Con parseInteger, "18151.5" se leería como 181.515 km.)
 */
export function parseKm(input: string): number | undefined {
  const s = input.trim().replace(/\s/g, '');
  if (!s) return undefined;
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return parseInteger(s);
  const n = parseDecimal(s);
  return n === undefined ? undefined : Math.round(n);
}

const nf0 = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatInt = (n: number): string => nf0.format(n);
export const formatKm = (n: number): string => `${nf0.format(n)} km`;
export const formatLiters = (n: number): string => `${nf2.format(n)} L`;
export const formatKmPerL = (n: number): string => `${nf1.format(n)} km/L`;
export const formatClp = (n: number): string => `$${nf0.format(Math.round(n))}`;
export const formatRate = (n: number): string =>
  new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(n);
