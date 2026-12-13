import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { Repo } from '../../src/data/repo';
import { exportBackup, importBackup, isValidRecord, validateBackup } from '../../src/data/backup';

let seq = 0;
let repo: Repo;
beforeEach(async () => {
  repo = await Repo.open(`test-${++seq}`);
});

const vehicleDraft = { name: 'Moto A', kind: 'moto' as const, fuel: '95' as const, active: true };
const fuelDraft = (vehicleId: string, km: number) => ({
  vehicleId, at: '2026-01-01T10:00:00.000Z', odometerKm: km, liters: 10, fullTank: true, missedPrevious: false,
  country: 'CL' as const, currency: 'CLP', amountOriginal: 13000, fxRate: 1, fxSource: 'none' as const,
  amountClp: 13000, amountClpIsActual: false,
});

describe('Repo', () => {
  it('guarda, lista y edita un vehículo conservando createdAt', async () => {
    const v = await repo.saveVehicle(vehicleDraft);
    expect(v.id).toBeTruthy();
    const edited = await repo.saveVehicle({ ...v, name: 'Moto A (azul)' });
    expect(edited.createdAt).toBe(v.createdAt);
    expect(edited.updatedAt >= v.updatedAt).toBe(true);
    expect((await repo.listVehicles()).map((x) => x.name)).toEqual(['Moto A (azul)']);
  });

  it('el borrado es lógico y deja de listarse', async () => {
    const v = await repo.saveVehicle(vehicleDraft);
    const f = await repo.saveFuelUp(fuelDraft(v.id, 1000));
    await repo.deleteFuelUp(f.id);
    expect(await repo.listFuelUps()).toHaveLength(0);
    const all = await repo.listFuelUps(true);
    expect(all).toHaveLength(1);
    expect(all[0]!.deletedAt).toBeTruthy();
  });

  it('ajustes: parcha sin perder tipos de cambio previos', async () => {
    await repo.patchSettings({ lastFx: { ARS: 0.65 } });
    const s = await repo.patchSettings({ lastVehicleId: 'x' });
    expect(s.lastFx).toEqual({ ARS: 0.65 });
    expect(s.lastVehicleId).toBe('x');
  });

  it('fotos: guarda y recupera un blob', async () => {
    const id = await repo.savePhoto(new Blob(['hola'], { type: 'image/jpeg' }));
    const p = await repo.getPhoto(id);
    expect(p?.blob.size).toBe(4);
  });
});

describe('mantenimiento de datos', () => {
  it('wipeAll borra todo físicamente y un respaldo previo se puede restaurar', async () => {
    const v = await repo.saveVehicle(vehicleDraft);
    await repo.saveFuelUp(fuelDraft(v.id, 1000));
    const backup = JSON.parse(JSON.stringify(await exportBackup(repo, false)));
    await repo.wipeAll();
    expect(await repo.listVehicles(true)).toHaveLength(0);
    expect(await repo.listFuelUps(true)).toHaveLength(0);
    const res = await importBackup(repo, backup);
    expect(res.added).toBe(2);
    expect(await repo.listFuelUps()).toHaveLength(1);
  });

  it('purgeOrphanPhotos elimina solo fotos sin referencia', async () => {
    const v = await repo.saveVehicle(vehicleDraft);
    const used = await repo.savePhoto(new Blob(['a']));
    const orphan = await repo.savePhoto(new Blob(['b']));
    const fu = await repo.saveFuelUp({ ...fuelDraft(v.id, 1000), dashboardPhotoId: used });
    expect(await repo.purgeOrphanPhotos()).toBe(1);
    expect(await repo.getPhoto(orphan)).toBeUndefined();
    expect(await repo.getPhoto(used)).toBeDefined();
    // un registro con borrado lógico conserva su foto
    await repo.deleteFuelUp(fu.id);
    expect(await repo.purgeOrphanPhotos()).toBe(0);
    expect(await repo.getPhoto(used)).toBeDefined();
  });
});

describe('respaldo', () => {
  it('exporta e importa en otra base (ida y vuelta) incluyendo fotos', async () => {
    const v = await repo.saveVehicle(vehicleDraft);
    const photoId = await repo.savePhoto(new Blob(['foto-binaria'], { type: 'image/jpeg' }));
    await repo.saveFuelUp({ ...fuelDraft(v.id, 18151), dashboardPhotoId: photoId });
    const backup = await exportBackup(repo, true);
    expect(backup.photos).toHaveLength(1);

    const other = await Repo.open(`test-${++seq}`);
    const res = await importBackup(other, JSON.parse(JSON.stringify(backup)));
    expect(res.added).toBe(2);
    expect(res.photos).toBe(1);
    const [f] = await other.listFuelUps();
    expect(f!.odometerKm).toBe(18151);
    const p = await other.getPhoto(photoId);
    expect(await p!.blob.text()).toBe('foto-binaria');
  });

  it('importar dos veces no duplica; gana el registro más reciente', async () => {
    const v = await repo.saveVehicle(vehicleDraft);
    const backup = JSON.parse(JSON.stringify(await exportBackup(repo, false)));
    const again = await importBackup(repo, backup);
    expect(again.added).toBe(0);
    expect(again.skipped).toBe(1);
    // una versión más nueva en el respaldo reemplaza a la local
    backup.vehicles[0].name = 'Renombrada';
    backup.vehicles[0].updatedAt = '2999-01-01T00:00:00.000Z';
    const res = await importBackup(repo, backup);
    expect(res.updated).toBe(1);
    expect((await repo.listVehicles())[0]!.name).toBe('Renombrada');
    expect(v.id).toBe((await repo.listVehicles())[0]!.id);
  });

  it('omite registros mal formados sin romper el resto y anota la fecha del respaldo', async () => {
    const v = await repo.saveVehicle(vehicleDraft);
    const good = await repo.saveFuelUp(fuelDraft(v.id, 1000));
    const backup = JSON.parse(JSON.stringify(await exportBackup(repo, false)));
    const other = await Repo.open(`test-${++seq}`);
    backup.fuelups.push({ id: 'x1', createdAt: 'a', updatedAt: 'b', vehicleId: v.id }); // faltan campos
    backup.fuelups.push({ ...good, id: 'x2', odometerKm: 'mucho' }); // tipo incorrecto
    backup.vehicles.push(null);
    const res = await importBackup(other, backup);
    expect(res.added).toBe(2);
    expect(res.skipped).toBe(3);
    expect(await other.listFuelUps()).toHaveLength(1);
    expect((await other.getSettings()).lastBackupAt).toBeTruthy();
  });

  it('isValidRecord exige id, fechas y campos propios del tipo', () => {
    expect(isValidRecord('vehicles', { id: 'a', createdAt: 'x', updatedAt: 'x', name: 'M', kind: 'moto', active: true })).toBe(true);
    expect(isValidRecord('vehicles', { id: 'a', createdAt: 'x', updatedAt: 'x', name: 'M', kind: 'bici', active: true })).toBe(false);
    expect(isValidRecord('maintenance', { id: 'a', createdAt: 'x', updatedAt: 'x', vehicleId: 'v', at: 't', odometerKm: 1, kind: 'Frenos', costClp: 0 })).toBe(true);
    expect(isValidRecord('maintenance', undefined)).toBe(false);
  });

  it('rechaza archivos que no son respaldos', () => {
    expect(() => validateBackup({ hola: 1 })).toThrow(/no es un respaldo/);
    expect(() => validateBackup({ app: 'machina-log', version: 99, vehicles: [], fuelups: [], maintenance: [] })).toThrow(/más nueva/);
    expect(() => validateBackup({ app: 'machina-log', version: 1, vehicles: [] })).toThrow(/incompleto/);
  });
});
