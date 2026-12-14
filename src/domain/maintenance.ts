import type { Maintenance } from './types';

export type DueStatus = 'overdue' | 'soon' | 'ok';

export interface DueItem {
  vehicleId: string;
  kind: string;
  maintenanceId: string;
  dueKm?: number;
  dueDate?: string;
  remainingKm?: number;
  remainingDays?: number;
  status: DueStatus;
}

export const SOON_KM = 500;
export const SOON_DAYS = 30;

function daysBetween(fromIso: string, to: Date): number {
  const [y, m, d] = fromIso.split('-').map(Number) as [number, number, number];
  const due = Date.UTC(y, m - 1, d);
  const now = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((due - now) / 86_400_000);
}

/**
 * Próximas mantenciones por vehículo y tipo. Solo cuenta el último registro de cada tipo:
 * si se hizo el servicio después y no se programó otro, ya no está pendiente.
 */
export function computeDue(maint: Maintenance[], currentKmByVehicle: Map<string, number>, today: Date): DueItem[] {
  const latest = new Map<string, Maintenance>();
  for (const m of maint) {
    if (m.deletedAt) continue;
    const key = `${m.vehicleId}|${m.kind}`;
    const cur = latest.get(key);
    if (!cur || m.at > cur.at) latest.set(key, m);
  }
  const items: DueItem[] = [];
  for (const m of latest.values()) {
    if (m.nextDueKm === undefined && m.nextDueDate === undefined) continue;
    const currentKm = currentKmByVehicle.get(m.vehicleId);
    const remainingKm = m.nextDueKm !== undefined && currentKm !== undefined ? m.nextDueKm - currentKm : undefined;
    const remainingDays = m.nextDueDate !== undefined ? daysBetween(m.nextDueDate, today) : undefined;
    let status: DueStatus = 'ok';
    if ((remainingKm !== undefined && remainingKm <= 0) || (remainingDays !== undefined && remainingDays <= 0)) {
      status = 'overdue';
    } else if (
      (remainingKm !== undefined && remainingKm <= SOON_KM) ||
      (remainingDays !== undefined && remainingDays <= SOON_DAYS)
    ) {
      status = 'soon';
    }
    items.push({
      vehicleId: m.vehicleId,
      kind: m.kind,
      maintenanceId: m.id,
      dueKm: m.nextDueKm,
      dueDate: m.nextDueDate,
      remainingKm,
      remainingDays,
      status,
    });
  }
  const rank: Record<DueStatus, number> = { overdue: 0, soon: 1, ok: 2 };
  return items.sort((a, b) => rank[a.status] - rank[b.status]);
}
