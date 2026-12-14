import type { FuelUp } from './types';

export interface FuelSegment {
  /** Carga completa que cierra el tramo. */
  fuelUpId: string;
  km: number;
  liters: number;
  kmPerL: number;
}

export interface Economy {
  perFill: Map<string, number>;
  segments: FuelSegment[];
  totalKm: number;
  totalLiters: number;
  /** km totales / litros totales de los tramos válidos (más fiel que promediar promedios). */
  overallKmPerL?: number;
}

export function sortChronologically<T extends { at: string; odometerKm: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.at.localeCompare(b.at) || a.odometerKm - b.odometerKm);
}

/**
 * Rendimiento "lleno a lleno":
 * - El primer llenado completo solo fija el punto de partida.
 * - Los litros de las cargas parciales entre dos llenados completos se suman al tramo.
 * - Si una carga está marcada `missedPrevious`, la cadena se corta y esa carga reinicia el punto de partida.
 */
export function computeEconomy(fuelUps: FuelUp[]): Economy {
  const live = fuelUps.filter((f) => !f.deletedAt);
  const sorted = sortChronologically(live);
  const perFill = new Map<string, number>();
  const segments: FuelSegment[] = [];
  let baselineKm: number | null = null;
  let pendingLiters = 0;

  for (const f of sorted) {
    if (f.missedPrevious) {
      baselineKm = null;
      pendingLiters = 0;
    }
    if (baselineKm === null) {
      if (f.fullTank) {
        baselineKm = f.odometerKm;
        pendingLiters = 0;
      }
      continue;
    }
    pendingLiters += f.liters;
    if (f.fullTank) {
      const km = f.odometerKm - baselineKm;
      if (km > 0 && pendingLiters > 0) {
        const kmPerL = km / pendingLiters;
        perFill.set(f.id, kmPerL);
        segments.push({ fuelUpId: f.id, km, liters: pendingLiters, kmPerL });
      }
      baselineKm = f.odometerKm;
      pendingLiters = 0;
    }
  }

  const totalKm = segments.reduce((s, x) => s + x.km, 0);
  const totalLiters = segments.reduce((s, x) => s + x.liters, 0);
  return {
    perFill,
    segments,
    totalKm,
    totalLiters,
    overallKmPerL: totalLiters > 0 ? totalKm / totalLiters : undefined,
  };
}
