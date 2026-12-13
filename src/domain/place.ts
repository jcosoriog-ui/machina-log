/**
 * Detección de estación de servicio y país a partir de GPS usando OpenStreetMap (Overpass API).
 * La respuesta se interpreta de forma defensiva: cualquier falla devuelve "sin dato" y la app
 * pide los datos a mano.
 */
import type { CountryCode } from './types';

export interface Station {
  name: string;
  distanceM: number;
  lat: number;
  lon: number;
}

export interface PlaceLookup {
  station?: Station;
  /** Otras estaciones cercanas, por si la más próxima no es la correcta. */
  alternatives: Station[];
  country?: CountryCode;
}

export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
export const STATION_RADIUS_M = 80;

export function buildStationQuery(lat: number, lon: number, radiusM = STATION_RADIUS_M): string {
  // nwr = nodos, vías y relaciones: muchas estaciones están mapeadas como área.
  return `[out:json][timeout:10];nwr["amenity"="fuel"](around:${radiusM},${lat},${lon});out center tags;`;
}

export function buildCountryQuery(lat: number, lon: number): string {
  return `[out:json][timeout:10];is_in(${lat},${lon});area._["admin_level"="2"]["ISO3166-1"];out tags;`;
}

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

interface OverpassElement {
  type?: string;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export function parseStations(json: unknown, lat: number, lon: number): Station[] {
  const elements = (json as { elements?: OverpassElement[] } | null)?.elements;
  if (!Array.isArray(elements)) return [];
  const out: Station[] = [];
  for (const e of elements) {
    const eLat = e.lat ?? e.center?.lat;
    const eLon = e.lon ?? e.center?.lon;
    if (typeof eLat !== 'number' || typeof eLon !== 'number') continue;
    const t = e.tags ?? {};
    const name = t['name'] ?? t['brand'] ?? t['operator'] ?? 'Estación de servicio';
    out.push({ name, lat: eLat, lon: eLon, distanceM: Math.round(haversineM(lat, lon, eLat, eLon)) });
  }
  return out.sort((a, b) => a.distanceM - b.distanceM);
}

export function parseCountry(json: unknown): CountryCode | undefined {
  const elements = (json as { elements?: OverpassElement[] } | null)?.elements;
  if (!Array.isArray(elements)) return undefined;
  for (const e of elements) {
    const iso = e.tags?.['ISO3166-1'];
    if (iso === 'CL') return 'CL';
    if (iso === 'AR') return 'AR';
  }
  // Hay país pero no es CL ni AR.
  return elements.some((e) => e.tags?.['ISO3166-1']) ? 'OTHER' : undefined;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

async function overpass(fetchFn: FetchLike, query: string, timeoutMs: number): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(OVERPASS_URL, {
      method: 'POST',
      body: new URLSearchParams({ data: query }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupPlace(
  lat: number,
  lon: number,
  fetchFn: FetchLike = (i, init) => fetch(i, init),
  timeoutMs = 12_000,
): Promise<PlaceLookup> {
  const [stationsJson, countryJson] = await Promise.all([
    overpass(fetchFn, buildStationQuery(lat, lon), timeoutMs),
    overpass(fetchFn, buildCountryQuery(lat, lon), timeoutMs),
  ]);
  const stations = parseStations(stationsJson, lat, lon);
  return { station: stations[0], alternatives: stations.slice(1, 4), country: parseCountry(countryJson) };
}

export function defaultCurrencyFor(country: CountryCode): string {
  return country === 'AR' ? 'ARS' : 'CLP';
}
