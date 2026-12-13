import type { Repo } from '../data/repo';
import { computeEconomy, type Economy } from '../domain/fuel';
import { lastKnownKm } from '../domain/vehicles';
import type { FuelUp, Maintenance, Settings, Vehicle } from '../domain/types';

export interface AppData {
  vehicles: Vehicle[];
  fuelups: FuelUp[];
  maint: Maintenance[];
  settings: Settings;
}

let repo: Repo;
export let data: AppData = { vehicles: [], fuelups: [], maint: [], settings: { lastFx: {} } };

export function getRepo(): Repo {
  return repo;
}

export async function initState(r: Repo): Promise<void> {
  repo = r;
  await reload();
}

export async function reload(): Promise<void> {
  const [vehicles, fuelups, maint, settings] = await Promise.all([
    repo.listVehicles(),
    repo.listFuelUps(),
    repo.listMaintenance(),
    repo.getSettings(),
  ]);
  vehicles.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  data = { vehicles, fuelups, maint, settings };
}

export const activeVehicles = (): Vehicle[] => data.vehicles.filter((v) => v.active);
export const vehicleById = (id: string): Vehicle | undefined => data.vehicles.find((v) => v.id === id);
export const vehicleName = (id: string): string => vehicleById(id)?.name ?? 'Vehículo eliminado';

export function lastKmMap(): Map<string, number | undefined> {
  return new Map(data.vehicles.map((v) => [v.id, lastKnownKm(v.id, data.fuelups, data.maint)]));
}

const economyCache = new WeakMap<FuelUp[], Map<string, Economy>>();
export function economyFor(vehicleId: string): Economy {
  let perVehicle = economyCache.get(data.fuelups);
  if (!perVehicle) {
    perVehicle = new Map();
    economyCache.set(data.fuelups, perVehicle);
  }
  let e = perVehicle.get(vehicleId);
  if (!e) {
    e = computeEconomy(data.fuelups.filter((f) => f.vehicleId === vehicleId));
    perVehicle.set(vehicleId, e);
  }
  return e;
}

/** km/L de todas las cargas, de todos los vehículos (para historial y CSV). */
export function allPerFill(): Map<string, number> {
  const m = new Map<string, number>();
  for (const v of data.vehicles) for (const [k, x] of economyFor(v.id).perFill) m.set(k, x);
  return m;
}

export function defaultVehicleId(): string | undefined {
  const act = activeVehicles();
  const last = data.settings.lastVehicleId;
  return act.find((v) => v.id === last)?.id ?? act[0]?.id;
}
