import type { FuelUp, Maintenance, Vehicle } from './types';

function esc(v: unknown): string {
  if (v === undefined || v === null) return '';
  const s = String(v);
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}

const nameOf = (vs: Vehicle[], id: string) => vs.find((v) => v.id === id)?.name ?? id;

export function fuelUpsToCsv(fuelUps: FuelUp[], vehicles: Vehicle[], kmPerL: Map<string, number>): string {
  const rows = fuelUps
    .filter((f) => !f.deletedAt)
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((f) => [
      f.at,
      nameOf(vehicles, f.vehicleId),
      f.odometerKm,
      f.liters,
      f.fullTank ? 'si' : 'no',
      kmPerL.has(f.id) ? Number(kmPerL.get(f.id)!.toFixed(2)) : '',
      f.country,
      f.currency,
      f.amountOriginal,
      f.fxRate,
      f.amountClp,
      f.amountClpIsActual ? 'cobrado' : 'convertido',
      f.liters > 0 ? Math.round(f.amountClp / f.liters) : '',
      f.station ?? '',
      f.lat ?? '',
      f.lon ?? '',
      f.notes ?? '',
    ]);
  return toCsv(
    [
      'fecha', 'vehiculo', 'kilometraje', 'litros', 'estanque_lleno', 'km_por_litro', 'pais', 'moneda',
      'monto_original', 'tipo_cambio_clp', 'monto_clp', 'origen_monto_clp', 'precio_litro_clp', 'estacion',
      'lat', 'lon', 'notas',
    ],
    rows,
  );
}

export function maintenanceToCsv(maint: Maintenance[], vehicles: Vehicle[]): string {
  const rows = maint
    .filter((m) => !m.deletedAt)
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((m) => [
      m.at,
      nameOf(vehicles, m.vehicleId),
      m.odometerKm,
      m.kind,
      m.costClp,
      m.workshop ?? '',
      m.description ?? '',
      m.nextDueKm ?? '',
      m.nextDueDate ?? '',
    ]);
  return toCsv(
    ['fecha', 'vehiculo', 'kilometraje', 'tipo', 'costo_clp', 'taller', 'descripcion', 'proxima_km', 'proxima_fecha'],
    rows,
  );
}
