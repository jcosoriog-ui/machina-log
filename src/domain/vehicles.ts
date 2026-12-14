import type { FuelUp, Maintenance, Vehicle } from './types';

/** Último kilometraje conocido de un vehículo, entre cargas y mantenciones vigentes. */
export function lastKnownKm(vehicleId: string, fuelUps: FuelUp[], maint: Maintenance[]): number | undefined {
  let max: number | undefined;
  for (const r of [...fuelUps, ...maint]) {
    if (r.vehicleId !== vehicleId || r.deletedAt) continue;
    if (max === undefined || r.odometerKm > max) max = r.odometerKm;
  }
  return max;
}

export interface VehicleHint {
  vehicle: Vehicle;
  reason: string;
}

/**
 * Con tres vehículos, el kilometraje tecleado suele delatar de cuál se trata:
 * el odómetro no baja, así que solo pueden ser candidatos los que tengan un último km menor o igual.
 * Devuelve una sugerencia si otro vehículo encaja mucho mejor que el seleccionado.
 */
export function suggestVehicleForKm(
  vehicles: Vehicle[],
  lastKmById: Map<string, number | undefined>,
  selectedId: string | undefined,
  km: number,
): VehicleHint | undefined {
  const gap = (v: Vehicle): number | undefined => {
    const last = lastKmById.get(v.id);
    if (last === undefined) return undefined;
    return km >= last ? km - last : undefined;
  };
  const selected = vehicles.find((v) => v.id === selectedId);
  const selectedLast = selected ? lastKmById.get(selected.id) : undefined;
  const selectedGap = selected ? gap(selected) : undefined;
  const selectedImpossible = selectedLast !== undefined && km < selectedLast;

  let best: Vehicle | undefined;
  let bestGap = Infinity;
  for (const v of vehicles) {
    if (!v.active || v.id === selectedId) continue;
    const g = gap(v);
    if (g !== undefined && g < bestGap) {
      best = v;
      bestGap = g;
    }
  }
  if (!best) return undefined;

  if (selectedImpossible) {
    return { vehicle: best, reason: `El último kilometraje de ${selected!.name} es mayor que el ingresado.` };
  }
  if (selectedGap !== undefined && bestGap * 5 < selectedGap) {
    return { vehicle: best, reason: `Este kilometraje está mucho más cerca del último de ${best.name}.` };
  }
  return undefined;
}

/** Salto de kilometraje a partir del cual se pide confirmar (suele ser un error de tecleo o de lectura). */
export const BIG_JUMP_KM = 5000;

export interface OdometerIssue {
  kind: 'lower_than_previous' | 'higher_than_next' | 'big_jump';
  otherKm: number;
  otherAt: string;
}

/** Revisa que el kilometraje sea coherente con los registros vecinos en el tiempo. */
export function checkOdometer(
  vehicleId: string,
  at: string,
  km: number,
  fuelUps: FuelUp[],
  maint: Maintenance[],
  ignoreId?: string,
): OdometerIssue | undefined {
  const all = [...fuelUps, ...maint].filter((r) => r.vehicleId === vehicleId && !r.deletedAt && r.id !== ignoreId);
  let prev: (typeof all)[number] | undefined;
  let next: (typeof all)[number] | undefined;
  for (const r of all) {
    if (r.at <= at) {
      if (!prev || r.at > prev.at || (r.at === prev.at && r.odometerKm > prev.odometerKm)) prev = r;
    } else if (!next || r.at < next.at) {
      next = r;
    }
  }
  if (prev && km < prev.odometerKm) return { kind: 'lower_than_previous', otherKm: prev.odometerKm, otherAt: prev.at };
  if (next && km > next.odometerKm) return { kind: 'higher_than_next', otherKm: next.odometerKm, otherAt: next.at };
  if (prev && km - prev.odometerKm > BIG_JUMP_KM) return { kind: 'big_jump', otherKm: prev.odometerKm, otherAt: prev.at };
  return undefined;
}
