import { describe, expect, it } from 'vitest';
import { parseDecimal, parseInteger, parseKm, formatKm, formatKmPerL, formatClp } from '../../src/domain/numbers';
import { computeClp, pricePerLiter } from '../../src/domain/money';
import { computeEconomy } from '../../src/domain/fuel';
import { checkOdometer, lastKnownKm, suggestVehicleForKm } from '../../src/domain/vehicles';
import { computeDue } from '../../src/domain/maintenance';
import { fuelUpsToCsv, maintenanceToCsv, toCsv } from '../../src/domain/csv';
import {
  buildCountryQuery, buildStationQuery, haversineM, lookupPlace, parseCountry, parseStations,
} from '../../src/domain/place';
import type { FuelUp, Maintenance, Vehicle } from '../../src/domain/types';

const base = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
const vehicle = (id: string, name: string, extra: Partial<Vehicle> = {}): Vehicle => ({
  ...base, id, name, kind: 'moto', fuel: '95', active: true, ...extra,
});
let n = 0;
const fill = (vehicleId: string, at: string, km: number, liters: number, full = true, extra: Partial<FuelUp> = {}): FuelUp => ({
  ...base, id: `f${++n}`, vehicleId, at, odometerKm: km, liters, fullTank: full, missedPrevious: false,
  country: 'CL', currency: 'CLP', amountOriginal: liters * 1300, fxRate: 1, fxSource: 'none',
  amountClp: liters * 1300, amountClpIsActual: false, ...extra,
});
const maint = (vehicleId: string, at: string, km: number, kind: Maintenance['kind'], extra: Partial<Maintenance> = {}): Maintenance => ({
  ...base, id: `m${++n}`, vehicleId, at, odometerKm: km, kind, costClp: 50000, ...extra,
});

describe('números', () => {
  it('parseDecimal acepta coma o punto', () => {
    expect(parseDecimal('12,5')).toBe(12.5);
    expect(parseDecimal('12.5')).toBe(12.5);
    expect(parseDecimal('1.234,5')).toBe(1234.5);
    expect(parseDecimal('1,234.5')).toBe(1234.5);
    expect(parseDecimal('1.234.567')).toBe(1234567);
    expect(parseDecimal(' 0,65 ')).toBe(0.65);
    expect(parseDecimal('')).toBeUndefined();
    expect(parseDecimal('abc')).toBeUndefined();
    expect(parseDecimal('1-2')).toBeUndefined();
  });
  it('parseInteger trata puntos, comas y espacios como miles', () => {
    expect(parseInteger('18151')).toBe(18151);
    expect(parseInteger('18.151')).toBe(18151);
    expect(parseInteger('18 151')).toBe(18151);
    expect(parseInteger('18,151')).toBe(18151);
    expect(parseInteger('')).toBeUndefined();
    expect(parseInteger('12a')).toBeUndefined();
  });
  it('parseKm distingue miles de decimales', () => {
    expect(parseKm('18151')).toBe(18151);
    expect(parseKm('18.151')).toBe(18151);
    expect(parseKm('18,151')).toBe(18151);
    expect(parseKm('1.234.567')).toBe(1234567);
    expect(parseKm('18151.5')).toBe(18152); // no debe leerse como 181.515
    expect(parseKm('18151,4')).toBe(18151);
    expect(parseKm(' 84 210 ')).toBe(84210);
    expect(parseKm('')).toBeUndefined();
    expect(parseKm('-5')).toBeUndefined();
    expect(parseKm('abc')).toBeUndefined();
  });
  it('formatea en es-CL', () => {
    expect(formatKm(18151)).toBe('18.151 km');
    expect(formatKmPerL(17.456)).toBe('17,5 km/L');
    expect(formatClp(12345.6)).toBe('$12.346');
  });
});

describe('dinero', () => {
  it('convierte y redondea a CLP entero', () => {
    expect(computeClp(30000, 0.65)).toEqual({ amountClp: 19500, isActual: false });
    expect(computeClp(10, 1_000.5)).toEqual({ amountClp: 10005, isActual: false });
  });
  it('el monto realmente cobrado manda sobre la conversión', () => {
    expect(computeClp(30000, 0.65, 20100)).toEqual({ amountClp: 20100, isActual: true });
    expect(computeClp(30000, 0.65, 0)).toEqual({ amountClp: 19500, isActual: false });
  });
  it('precio por litro', () => {
    expect(pricePerLiter(13000, 10)).toBe(1300);
    expect(pricePerLiter(13000, 0)).toBeUndefined();
  });
});

describe('rendimiento lleno a lleno', () => {
  it('el primer llenado solo fija la base', () => {
    const e = computeEconomy([fill('v', '2026-01-01', 1000, 10)]);
    expect(e.segments).toHaveLength(0);
    expect(e.overallKmPerL).toBeUndefined();
  });
  it('calcula km/L entre dos llenados completos', () => {
    const a = fill('v', '2026-01-01', 1000, 10);
    const b = fill('v', '2026-01-10', 1200, 8);
    const e = computeEconomy([b, a]); // desordenado a propósito
    expect(e.perFill.get(b.id)).toBeCloseTo(25);
    expect(e.overallKmPerL).toBeCloseTo(25);
  });
  it('suma los litros de cargas parciales intermedias', () => {
    const a = fill('v', '2026-01-01', 1000, 10);
    const p = fill('v', '2026-01-05', 1100, 4, false);
    const b = fill('v', '2026-01-10', 1300, 6);
    const e = computeEconomy([a, p, b]);
    expect(e.perFill.has(p.id)).toBe(false);
    expect(e.perFill.get(b.id)).toBeCloseTo(300 / 10); // 300 km / (4+6) L
  });
  it('ignora cargas parciales antes del primer llenado completo', () => {
    const p = fill('v', '2026-01-01', 900, 3, false);
    const a = fill('v', '2026-01-02', 1000, 10);
    const b = fill('v', '2026-01-10', 1150, 5);
    const e = computeEconomy([p, a, b]);
    expect(e.segments).toHaveLength(1);
    expect(e.segments[0]!.liters).toBe(5);
  });
  it('missedPrevious corta la cadena y reinicia la base', () => {
    const a = fill('v', '2026-01-01', 1000, 10);
    const b = fill('v', '2026-01-10', 1200, 8);
    const c = fill('v', '2026-02-01', 2000, 40, true, { missedPrevious: true }); // faltó registrar cargas
    const d = fill('v', '2026-02-10', 2200, 10);
    const e = computeEconomy([a, b, c, d]);
    expect(e.perFill.has(c.id)).toBe(false);
    expect(e.perFill.get(d.id)).toBeCloseTo(20);
    expect(e.segments).toHaveLength(2);
    expect(e.overallKmPerL).toBeCloseTo((200 + 200) / (8 + 10));
  });
  it('promedio global = km totales / litros totales, no promedio de promedios', () => {
    const a = fill('v', '2026-01-01', 0, 10);
    const b = fill('v', '2026-01-02', 100, 10); // 10 km/L
    const c = fill('v', '2026-01-03', 1100, 10); // 100 km/L
    const e = computeEconomy([a, b, c]);
    expect(e.overallKmPerL).toBeCloseTo(1100 / 20);
  });
  it('ignora registros eliminados', () => {
    const a = fill('v', '2026-01-01', 1000, 10);
    const b = fill('v', '2026-01-10', 1200, 8, true, { deletedAt: '2026-01-11T00:00:00.000Z' });
    expect(computeEconomy([a, b]).segments).toHaveLength(0);
  });
});

describe('vehículos y kilometraje', () => {
  const car = vehicle('car', 'Auto', { kind: 'auto' });
  const motoA = vehicle('ma', 'Moto A');
  const motoB = vehicle('mb', 'Moto B');
  const vs = [car, motoA, motoB];
  const lastKm = new Map<string, number | undefined>([['car', 84210], ['ma', 18151], ['mb', 5300]]);

  it('lastKnownKm considera cargas y mantenciones vigentes', () => {
    const f = [fill('ma', '2026-01-01', 18000, 10)];
    const m = [maint('ma', '2026-02-01', 18151, 'Filtros'), maint('ma', '2026-03-01', 99999, 'Filtros', { deletedAt: 'x' })];
    expect(lastKnownKm('ma', f, m)).toBe(18151);
    expect(lastKnownKm('nada', f, m)).toBeUndefined();
  });
  it('sugiere otro vehículo si el km es imposible para el seleccionado', () => {
    const hint = suggestVehicleForKm(vs, lastKm, 'car', 18200);
    expect(hint?.vehicle.id).toBe('ma');
  });
  it('sugiere el vehículo mucho más cercano aunque el seleccionado sea posible', () => {
    const hint = suggestVehicleForKm(vs, lastKm, 'car', 18400); // imposible para auto (84210)
    expect(hint?.vehicle.id).toBe('ma');
    const hint2 = suggestVehicleForKm([motoA, motoB], new Map([['ma', 18151], ['mb', 5300]]), 'mb', 18300);
    expect(hint2?.vehicle.id).toBe('ma'); // moto B queda a 13.000 km; moto A a 149
  });
  it('no sugiere nada si el seleccionado encaja bien', () => {
    expect(suggestVehicleForKm(vs, lastKm, 'ma', 18300)).toBeUndefined();
  });
  it('checkOdometer detecta retrocesos y saltos incoherentes', () => {
    const f = [fill('ma', '2026-01-01T10:00:00.000Z', 18000, 10), fill('ma', '2026-03-01T10:00:00.000Z', 18500, 10)];
    expect(checkOdometer('ma', '2026-02-01T10:00:00.000Z', 18200, f, [])).toBeUndefined();
    expect(checkOdometer('ma', '2026-02-01T10:00:00.000Z', 17900, f, [])?.kind).toBe('lower_than_previous');
    expect(checkOdometer('ma', '2026-02-01T10:00:00.000Z', 18600, f, [])?.kind).toBe('higher_than_next');
    expect(checkOdometer('ma', '2026-04-01T10:00:00.000Z', 18400, f, [])?.kind).toBe('lower_than_previous');
    // un salto enorme pide confirmación (típico error de tecleo o de lectura)
    expect(checkOdometer('ma', '2026-04-01T10:00:00.000Z', 18500 + 5001, f, [])?.kind).toBe('big_jump');
    expect(checkOdometer('ma', '2026-04-01T10:00:00.000Z', 18500 + 5000, f, [])).toBeUndefined();
    // al editar un registro, no se compara consigo mismo
    expect(checkOdometer('ma', f[1]!.at, 18500, f, [], f[1]!.id)).toBeUndefined();
  });
});

describe('próximas mantenciones', () => {
  const today = new Date(2026, 11, 12); // 12-dic-2026
  const km = new Map([['v', 10_000]]);
  it('clasifica por km y por fecha', () => {
    const items = computeDue(
      [
        maint('v', '2026-06-01', 8000, 'Cambio de aceite', { nextDueKm: 10_300 }), // faltan 300 → soon
        maint('v', '2026-06-01', 8000, 'Frenos', { nextDueKm: 9_800 }), // vencida por km
        maint('v', '2026-06-01', 8000, 'Batería', { nextDueDate: '2026-12-20' }), // 8 días → soon
        maint('v', '2026-06-01', 8000, 'Filtros', { nextDueKm: 15_000, nextDueDate: '2027-06-01' }), // ok
      ],
      km,
      today,
    );
    const by = Object.fromEntries(items.map((i) => [i.kind, i.status]));
    expect(by).toEqual({ 'Cambio de aceite': 'soon', Frenos: 'overdue', Batería: 'soon', Filtros: 'ok' });
    expect(items[0]!.status).toBe('overdue'); // vencidas primero
  });
  it('un servicio posterior del mismo tipo sin próxima fecha cancela el aviso', () => {
    const items = computeDue(
      [
        maint('v', '2026-01-01', 5000, 'Cambio de aceite', { nextDueKm: 9000 }),
        maint('v', '2026-09-01', 9500, 'Cambio de aceite'),
      ],
      km,
      today,
    );
    expect(items).toHaveLength(0);
  });
});

describe('CSV', () => {
  it('escapa comillas, comas y saltos de línea', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'say "hi"'], ['l1\nl2', 1]])).toBe('a,b\r\n"x,y","say ""hi"""\r\n"l1\nl2",1\r\n');
  });
  it('exporta cargas con km/L y origen del monto', () => {
    const v = vehicle('ma', 'Moto A');
    const a = fill('ma', '2026-01-01T00:00:00.000Z', 1000, 10);
    const b = fill('ma', '2026-01-10T00:00:00.000Z', 1200, 8, true, { currency: 'ARS', fxRate: 0.65, amountOriginal: 20000, amountClp: 13000 });
    const csv = fuelUpsToCsv([a, b], [v], computeEconomy([a, b]).perFill);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toContain('km_por_litro');
    expect(lines[2]).toContain('Moto A');
    expect(lines[2]).toContain(',25,');
    expect(lines[2]).toContain('ARS');
    expect(lines[2]).toContain('convertido');
  });
  it('exporta mantenciones', () => {
    const v = vehicle('ma', 'Moto A');
    const csv = maintenanceToCsv([maint('ma', '2026-01-01T00:00:00.000Z', 1000, 'Frenos', { workshop: 'Taller, Centro' })], [v]);
    expect(csv).toContain('"Taller, Centro"');
  });
});

describe('lugar (Overpass)', () => {
  // Fixtures escritas a mano con la forma documentada del JSON de Overpass; no son respuestas reales.
  const stationsJson = {
    elements: [
      { type: 'way', center: { lat: -33.4500, lon: -70.6600 }, tags: { amenity: 'fuel', brand: 'Copec' } },
      { type: 'node', lat: -33.4501, lon: -70.6601, tags: { amenity: 'fuel', name: 'Shell Centro' } },
      { type: 'node', tags: { amenity: 'fuel', name: 'Sin coordenadas' } },
    ],
  };
  it('ordena por distancia y tolera elementos incompletos', () => {
    const s = parseStations(stationsJson, -33.45005, -70.66005);
    expect(s).toHaveLength(2);
    expect(s[0]!.distanceM).toBeLessThanOrEqual(s[1]!.distanceM);
    expect(['Copec', 'Shell Centro']).toContain(s[0]!.name);
  });
  it('parsea país', () => {
    expect(parseCountry({ elements: [{ tags: { 'ISO3166-1': 'AR' } }] })).toBe('AR');
    expect(parseCountry({ elements: [{ tags: { 'ISO3166-1': 'CL' } }] })).toBe('CL');
    expect(parseCountry({ elements: [{ tags: { 'ISO3166-1': 'PE' } }] })).toBe('OTHER');
    expect(parseCountry({ elements: [] })).toBeUndefined();
    expect(parseCountry(null)).toBeUndefined();
  });
  it('haversine razonable (≈111 km por grado de latitud)', () => {
    expect(haversineM(0, 0, 1, 0)).toBeGreaterThan(110_000);
    expect(haversineM(0, 0, 1, 0)).toBeLessThan(112_000);
  });
  it('construye consultas con el punto y el radio', () => {
    expect(buildStationQuery(-33.4, -70.6, 80)).toContain('around:80,-33.4,-70.6');
    expect(buildCountryQuery(-33.4, -70.6)).toContain('is_in(-33.4,-70.6)');
  });
  it('lookupPlace devuelve vacío si la red falla', async () => {
    const r = await lookupPlace(-33.4, -70.6, async () => { throw new Error('offline'); });
    expect(r.station).toBeUndefined();
    expect(r.country).toBeUndefined();
    expect(r.alternatives).toEqual([]);
  });
  it('lookupPlace combina estación y país', async () => {
    const fetchFn = async (_u: string, init?: RequestInit) => {
      const q = String((init?.body as URLSearchParams).get('data'));
      const body = q.includes('is_in') ? { elements: [{ tags: { 'ISO3166-1': 'AR' } }] } : stationsJson;
      return new Response(JSON.stringify(body), { status: 200 });
    };
    const r = await lookupPlace(-33.45005, -70.66005, fetchFn);
    expect(r.country).toBe('AR');
    expect(r.station).toBeDefined();
    expect(r.alternatives).toHaveLength(1);
  });
});
