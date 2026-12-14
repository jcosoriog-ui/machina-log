export type VehicleKind = 'auto' | 'moto';
export type FuelGrade = '93' | '95' | '97' | 'diesel' | 'otro';
export type CountryCode = 'CL' | 'AR' | 'OTHER';

/** Región rectangular normalizada (0–1) de una foto: dónde está el odómetro en el tablero de un vehículo. */
export interface Roi {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Entity {
  id: string;
  createdAt: string; // ISO
  updatedAt: string; // ISO
  /** Borrado lógico: permite propagar eliminaciones al espejo de Notion más adelante. */
  deletedAt?: string;
  /** Reservado para el espejo en Notion (fase posterior). */
  notionPageId?: string;
}

export interface Vehicle extends Entity {
  name: string;
  kind: VehicleKind;
  plate?: string;
  model?: string;
  year?: number;
  fuel: FuelGrade;
  active: boolean;
  /** Marco recordado para leer el odómetro en la foto del tablero (ver src/ocr). */
  odoRoi?: Roi;
  /** false = no abrir el lector automáticamente al tomar la foto (p. ej. tablero que el OCR no logra leer). */
  odoAuto?: boolean;
}

export interface FuelUp extends Entity {
  vehicleId: string;
  at: string; // ISO
  odometerKm: number;
  liters: number;
  fullTank: boolean;
  /** true si no se registró la carga anterior: rompe la cadena de cálculo de rendimiento. */
  missedPrevious: boolean;
  country: CountryCode;
  currency: string; // 'CLP', 'ARS', 'USD', ...
  amountOriginal: number;
  /** CLP por 1 unidad de la moneda original (1 para CLP). */
  fxRate: number;
  fxSource: 'none' | 'manual';
  /** Monto final en CLP (convertido o el realmente cobrado). */
  amountClp: number;
  /** true si el usuario ingresó el monto CLP realmente cobrado por su tarjeta. */
  amountClpIsActual: boolean;
  station?: string;
  lat?: number;
  lon?: number;
  dashboardPhotoId?: string;
  receiptPhotoId?: string;
  notes?: string;
}

export const MAINTENANCE_KINDS = [
  'Cambio de aceite',
  'Filtros',
  'Frenos',
  'Neumáticos',
  'Cadena y kit de arrastre',
  'Batería',
  'Revisión general',
  'Reparación',
  'Otro',
] as const;
export type MaintenanceKind = (typeof MAINTENANCE_KINDS)[number];

export interface Maintenance extends Entity {
  vehicleId: string;
  at: string;
  odometerKm: number;
  kind: MaintenanceKind;
  costClp: number;
  workshop?: string;
  description?: string;
  nextDueKm?: number;
  nextDueDate?: string; // YYYY-MM-DD
  dashboardPhotoId?: string;
  invoicePhotoId?: string;
}

export interface PhotoRecord {
  id: string;
  createdAt: string;
  blob: Blob;
}

export interface Settings {
  lastVehicleId?: string;
  lastCountry?: CountryCode;
  /** Último respaldo exportado o restaurado (ISO). */
  lastBackupAt?: string;
  /** Último tipo de cambio usado por moneda (CLP por unidad). */
  lastFx: Record<string, number>;
}
