/**
 * Elige el kilometraje a partir de varias lecturas OCR del mismo recorte.
 * Reglas (no se elige "el número más grande": en tableros reales el parcial/trip puede perder el
 * punto decimal en el OCR y parecer más grande que el odómetro; por eso el usuario encuadra solo el odómetro):
 *  - Se aceptan lecturas de 3 a 7 dígitos, con o sin separador de miles.
 *  - Una lectura con un solo decimal (123.4) se descarta como parcial.
 *  - Voto ponderado por confianza; si se conoce el último km del vehículo, un valor menor se penaliza.
 */
export interface RawReading {
  text: string;
  confidence: number; // 0–100
}

export interface OdometerGuess {
  km: number;
  /** Lecturas que coinciden con el ganador / lecturas válidas. */
  votes: number;
  valid: number;
  /** Total de lecturas intentadas (incluye las vacías). */
  total: number;
  /** 'alta' si hay acuerdo claro; 'baja' si conviene mirar con atención. */
  level: 'alta' | 'baja';
  /** Se vio al menos una lectura con decimales (probable parcial/trip). */
  sawTripLike: boolean;
}

export function tokenize(text: string): string[] {
  return text.split(/[^0-9.]+/).map((t) => t.replace(/^\.+|\.+$/g, '')).filter(Boolean);
}

/** Devuelve el entero de 3–7 dígitos que representa el odómetro en una lectura, o undefined. */
export function odometerFromText(text: string): { km?: number; tripLike: boolean } {
  let best: number | undefined;
  let tripLike = false;
  for (const tok of tokenize(text)) {
    if (/^\d+\.\d{1,2}$/.test(tok) && !/^\d{1,3}(\.\d{3})+$/.test(tok)) { tripLike = true; continue; }
    const digits = /^\d{1,3}(\.\d{3})+$/.test(tok) ? tok.replace(/\./g, '') : tok.includes('.') ? '' : tok;
    if (!/^\d{3,7}$/.test(digits)) continue;
    const n = Number(digits);
    if (n <= 0) continue; // "000" o "0000": ruido, no un odómetro
    // Si hay varios, prefiere el de más dígitos (el odómetro suele ser la cifra más larga del recorte).
    if (best === undefined || digits.length > String(best).length) best = n;
  }
  return { km: best, tripLike };
}

export function pickOdometer(readings: RawReading[], opts: { lastKm?: number } = {}): OdometerGuess | undefined {
  const score = new Map<number, { w: number; n: number }>();
  let valid = 0;
  let sawTripLike = false;
  for (const r of readings) {
    const { km, tripLike } = odometerFromText(r.text);
    sawTripLike ||= tripLike;
    if (km === undefined) continue;
    valid++;
    const cur = score.get(km) ?? { w: 0, n: 0 };
    // Piso de 10 para que una confianza baja no anule un voto coincidente.
    cur.w += Math.max(10, r.confidence);
    cur.n++;
    score.set(km, cur);
  }
  if (valid === 0) return undefined;
  let bestKm = 0, bestScore = -1, bestN = 0;
  for (const [km, s] of score) {
    let sc = s.w;
    if (opts.lastKm !== undefined && km < opts.lastKm) sc *= 0.6;
    if (sc > bestScore || (sc === bestScore && km > bestKm)) { bestKm = km; bestScore = sc; bestN = s.n; }
  }
  // 'alta' exige acuerdo sobre el total de lecturas (no solo las que dieron algo): lecturas vacías = poca seguridad.
  const level = bestN >= 3 && bestN / readings.length >= 0.5 ? 'alta' : 'baja';
  return { km: bestKm, votes: bestN, valid, total: readings.length, level, sawTripLike };
}
