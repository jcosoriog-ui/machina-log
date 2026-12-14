import { clearStore, deleteOne, getAll, getOne, openDb, putOne, STORES } from './db';
import { newId, nowIso } from '../domain/id';
import type { Entity, FuelUp, Maintenance, PhotoRecord, Settings, Vehicle } from '../domain/types';

type Draft<T extends Entity> = Omit<T, keyof Entity> & Partial<Entity>;

const DEFAULT_SETTINGS: Settings = { lastFx: {} };

/**
 * Repositorio local. Los registros no se borran físicamente: llevan `deletedAt`,
 * para que la sincronización futura con Notion pueda propagar eliminaciones.
 */
export class Repo {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(name?: string): Promise<Repo> {
    return new Repo(await openDb(name));
  }

  close(): void {
    this.db.close();
  }

  // ---- genérico ----
  private async save<T extends Entity>(store: 'vehicles' | 'fuelups' | 'maintenance', draft: Draft<T>): Promise<T> {
    const now = nowIso();
    const existing = draft.id ? await getOne<T>(this.db, store, draft.id) : undefined;
    const record = {
      ...existing,
      ...draft,
      id: draft.id ?? newId(),
      createdAt: existing?.createdAt ?? draft.createdAt ?? now,
      updatedAt: now,
    } as T;
    await putOne(this.db, store, record);
    return record;
  }

  private async list<T extends Entity>(store: 'vehicles' | 'fuelups' | 'maintenance', includeDeleted = false): Promise<T[]> {
    const all = await getAll<T>(this.db, store);
    return includeDeleted ? all : all.filter((r) => !r.deletedAt);
  }

  private async softDelete(store: 'vehicles' | 'fuelups' | 'maintenance', id: string): Promise<void> {
    const rec = await getOne<Entity>(this.db, store, id);
    if (!rec) return;
    const now = nowIso();
    await putOne(this.db, store, { ...rec, deletedAt: now, updatedAt: now });
  }

  // ---- vehículos ----
  saveVehicle = (v: Draft<Vehicle>) => this.save<Vehicle>('vehicles', v);
  listVehicles = (includeDeleted = false) => this.list<Vehicle>('vehicles', includeDeleted);
  deleteVehicle = (id: string) => this.softDelete('vehicles', id);

  // ---- cargas ----
  saveFuelUp = (f: Draft<FuelUp>) => this.save<FuelUp>('fuelups', f);
  listFuelUps = (includeDeleted = false) => this.list<FuelUp>('fuelups', includeDeleted);
  deleteFuelUp = (id: string) => this.softDelete('fuelups', id);

  // ---- mantenciones ----
  saveMaintenance = (m: Draft<Maintenance>) => this.save<Maintenance>('maintenance', m);
  listMaintenance = (includeDeleted = false) => this.list<Maintenance>('maintenance', includeDeleted);
  deleteMaintenance = (id: string) => this.softDelete('maintenance', id);

  // ---- fotos ----
  async savePhoto(blob: Blob): Promise<string> {
    const rec: PhotoRecord = { id: newId(), createdAt: nowIso(), blob };
    await putOne(this.db, 'photos', rec);
    return rec.id;
  }
  getPhoto = (id: string) => getOne<PhotoRecord>(this.db, 'photos', id);
  listPhotos = () => getAll<PhotoRecord>(this.db, 'photos');
  putPhotoRecord = (rec: PhotoRecord) => putOne(this.db, 'photos', rec);
  deletePhoto = (id: string) => deleteOne(this.db, 'photos', id);

  // ---- ajustes ----
  async getSettings(): Promise<Settings> {
    const s = await getOne<Settings>(this.db, 'meta', 'settings');
    return { ...DEFAULT_SETTINGS, ...s, lastFx: { ...(s?.lastFx ?? {}) } };
  }
  async patchSettings(patch: Partial<Settings>): Promise<Settings> {
    const next = { ...(await this.getSettings()), ...patch };
    await putOne(this.db, 'meta', next, 'settings');
    return next;
  }

  /** Borrado físico de todo (reinicio completo). A diferencia del borrado lógico, un respaldo posterior sí puede restaurarlo. */
  async wipeAll(): Promise<void> {
    for (const store of STORES) await clearStore(this.db, store);
  }

  /**
   * Elimina fotos que ningún registro referencia (reemplazadas, o de un guardado que falló).
   * Los registros con borrado lógico conservan sus fotos.
   */
  async purgeOrphanPhotos(): Promise<number> {
    const [fuel, maint, photos] = await Promise.all([this.listFuelUps(true), this.listMaintenance(true), this.listPhotos()]);
    const used = new Set<string>();
    for (const f of fuel) {
      if (f.dashboardPhotoId) used.add(f.dashboardPhotoId);
      if (f.receiptPhotoId) used.add(f.receiptPhotoId);
    }
    for (const m of maint) {
      if (m.dashboardPhotoId) used.add(m.dashboardPhotoId);
      if (m.invoicePhotoId) used.add(m.invoicePhotoId);
    }
    let removed = 0;
    for (const p of photos) {
      if (!used.has(p.id)) {
        await this.deletePhoto(p.id);
        removed++;
      }
    }
    return removed;
  }

  /** Reemplazo directo de un registro ya construido (importación de respaldos). */
  async putRaw(store: 'vehicles' | 'fuelups' | 'maintenance', rec: Entity): Promise<void> {
    await putOne(this.db, store, rec);
  }
}
