import type { Repo } from './repo';
import type { Entity, FuelUp, Maintenance, Vehicle } from '../domain/types';

export const BACKUP_VERSION = 1;

export interface Backup {
  app: 'machina-log';
  version: number;
  exportedAt: string;
  vehicles: Vehicle[];
  fuelups: FuelUp[];
  maintenance: Maintenance[];
  /** Fotos como data URL. Opcional: el respaldo "ligero" las omite. */
  photos?: { id: string; createdAt: string; dataUrl: string }[];
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000; // evita desbordar la pila con fotos grandes
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(bin)}`;
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m) throw new Error('Foto inválida en el respaldo');
  const mime = m[1] ?? 'application/octet-stream';
  const bin = m[2] ? atob(m[3]!) : decodeURIComponent(m[3]!);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function exportBackup(repo: Repo, withPhotos: boolean): Promise<Backup> {
  const [vehicles, fuelups, maintenance] = await Promise.all([
    repo.listVehicles(true),
    repo.listFuelUps(true),
    repo.listMaintenance(true),
  ]);
  const backup: Backup = {
    app: 'machina-log',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    vehicles,
    fuelups,
    maintenance,
  };
  if (withPhotos) {
    const photos = await repo.listPhotos();
    backup.photos = await Promise.all(
      photos.map(async (p) => ({ id: p.id, createdAt: p.createdAt, dataUrl: await blobToDataUrl(p.blob) })),
    );
  }
  return backup;
}

export interface ImportResult {
  added: number;
  updated: number;
  skipped: number;
  photos: number;
}

export function validateBackup(x: unknown): Backup {
  const b = x as Partial<Backup> | null;
  if (!b || b.app !== 'machina-log') throw new Error('El archivo no es un respaldo de Machina Log.');
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) {
    throw new Error('El respaldo es de una versión más nueva de la app.');
  }
  for (const k of ['vehicles', 'fuelups', 'maintenance'] as const) {
    if (!Array.isArray(b[k])) throw new Error(`Respaldo incompleto: falta "${k}".`);
  }
  return b as Backup;
}

const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

type StoreKey = 'vehicles' | 'fuelups' | 'maintenance';
const VALID: Record<StoreKey, (r: Record<string, unknown>) => boolean> = {
  vehicles: (r) => isStr(r['name']) && (r['kind'] === 'auto' || r['kind'] === 'moto') && typeof r['active'] === 'boolean',
  fuelups: (r) =>
    isStr(r['vehicleId']) && isStr(r['at']) && isNum(r['odometerKm']) && isNum(r['liters']) && isNum(r['amountClp']) &&
    isNum(r['amountOriginal']) && isNum(r['fxRate']) && isStr(r['currency']) && typeof r['fullTank'] === 'boolean',
  maintenance: (r) =>
    isStr(r['vehicleId']) && isStr(r['at']) && isNum(r['odometerKm']) && isStr(r['kind']) && isNum(r['costClp']),
};

/** Un registro importado debe tener la forma esperada; si no, las pantallas podrían romperse. */
export function isValidRecord(store: StoreKey, rec: unknown): rec is Entity {
  if (!rec || typeof rec !== 'object') return false;
  const r = rec as Record<string, unknown>;
  return isStr(r['id']) && isStr(r['createdAt']) && isStr(r['updatedAt']) && VALID[store](r);
}

/** Fusiona por id: gana el registro con `updatedAt` más reciente. Nunca borra nada local. */
export async function importBackup(repo: Repo, raw: unknown): Promise<ImportResult> {
  const backup = validateBackup(raw);
  const result: ImportResult = { added: 0, updated: 0, skipped: 0, photos: 0 };

  const merge = async (store: 'vehicles' | 'fuelups' | 'maintenance', incoming: Entity[], current: Entity[]) => {
    const byId = new Map(current.map((r) => [r.id, r]));
    for (const rec of incoming) {
      if (!isValidRecord(store, rec)) {
        result.skipped++;
        continue;
      }
      const local = byId.get(rec.id);
      if (!local) {
        await repo.putRaw(store, rec);
        result.added++;
      } else if (rec.updatedAt > local.updatedAt) {
        await repo.putRaw(store, rec);
        result.updated++;
      } else {
        result.skipped++;
      }
    }
  };

  await merge('vehicles', backup.vehicles, await repo.listVehicles(true));
  await merge('fuelups', backup.fuelups, await repo.listFuelUps(true));
  await merge('maintenance', backup.maintenance, await repo.listMaintenance(true));

  if (backup.photos?.length) {
    const have = new Set((await repo.listPhotos()).map((p) => p.id));
    for (const p of backup.photos) {
      if (have.has(p.id)) continue;
      await repo.putPhotoRecord({ id: p.id, createdAt: p.createdAt, blob: await dataUrlToBlob(p.dataUrl) });
      result.photos++;
    }
  }
  await repo.patchSettings({ lastBackupAt: new Date().toISOString() });
  return result;
}
