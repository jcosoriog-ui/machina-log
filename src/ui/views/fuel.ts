import { chipGroup, confirmDialog, field, h, renderKeyed, toast } from '../dom';
import { activeVehicles, data, defaultVehicleId, getRepo, lastKmMap, reload, vehicleById } from '../state';
import { go } from '../router';
import { photoField } from '../photo';
import { createOdoAssist } from '../odoAssist';
import { computeEconomy } from '../../domain/fuel';
import { computeClp, pricePerLiter } from '../../domain/money';
import { formatClp, formatKm, formatKmPerL, parseDecimal, parseInteger, parseKm } from '../../domain/numbers';
import { odometerIssueMessage } from '../odometer';
import { checkOdometer, suggestVehicleForKm } from '../../domain/vehicles';
import { defaultCurrencyFor, lookupPlace, type Station } from '../../domain/place';
import type { CountryCode, FuelUp } from '../../domain/types';
import { fromLocalInput, toLocalInput } from '../format';

const COUNTRIES: { value: CountryCode; label: string }[] = [
  { value: 'CL', label: 'Chile' },
  { value: 'AR', label: 'Argentina' },
  { value: 'OTHER', label: 'Otro país' },
];
const CURRENCIES = ['CLP', 'ARS', 'USD', 'OTRA'] as const;

export async function fuelView(id?: string): Promise<HTMLElement> {
  const repo = getRepo();
  const existing = id ? data.fuelups.find((f) => f.id === id) : undefined;
  if (id && !existing) return h('div', { class: 'empty' }, 'Registro no encontrado.');
  const vehicles = activeVehicles();
  if (!existing && vehicles.length === 0) {
    return h('div', { class: 'card stack' }, h('p', null, 'Primero agrega un vehículo.'), h('a', { class: 'btn btn-primary', href: '#/vehicle/new' }, 'Agregar vehículo'));
  }
  // Al editar, el vehículo puede estar archivado: se incluye igualmente.
  const vehicleOptions = existing && !vehicles.some((v) => v.id === existing.vehicleId) && vehicleById(existing.vehicleId)
    ? [...vehicles, vehicleById(existing.vehicleId)!]
    : vehicles;

  const settings = data.settings;
  const initialCountry: CountryCode = existing?.country ?? settings.lastCountry ?? 'CL';
  let currencyTouched = !!existing;
  let lat = existing?.lat;
  let lon = existing?.lon;

  // ---- controles ----
  const assist = createOdoAssist({
    getVehicle: () => { const id = vehicle.get(); return id ? vehicleById(id) : undefined; },
    getLastKm: () => { const id = vehicle.get(); return id ? lastKmMap().get(id) : undefined; },
    setKm: (km) => { odo.value = String(km); odo.dispatchEvent(new Event('input')); },
  });
  const dashPhoto = photoField('Foto del tablero', repo, existing?.dashboardPhotoId, 'dash', { onSource: (b, auto) => void assist.open(b, auto) });
  const vehicle = chipGroup<string>(
    vehicleOptions.map((v) => ({ value: v.id, label: v.name })),
    existing?.vehicleId ?? defaultVehicleId(),
    () => update(),
    'Vehículo',
  );
  const odo = h('input', { type: 'text', inputmode: 'numeric', class: 'big', autocomplete: 'off', placeholder: '0', value: existing ? String(existing.odometerKm) : '', 'data-testid': 'odo' });
  const when = h('input', { type: 'datetime-local', value: toLocalInput(existing ? new Date(existing.at) : new Date()), 'data-testid': 'when' });
  const liters = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00', value: existing ? String(existing.liters).replace('.', ',') : '', 'data-testid': 'liters' });
  const full = h('input', { type: 'checkbox', checked: existing ? existing.fullTank : true, 'data-testid': 'full' });
  const missed = h('input', { type: 'checkbox', checked: existing?.missedPrevious ?? false, 'data-testid': 'missed' });
  const country = chipGroup<CountryCode>(COUNTRIES, initialCountry, (c) => {
    if (!currencyTouched) currency.value = defaultCurrencyFor(c) as string;
    update();
  }, 'País');
  const initialCurrency = existing?.currency ?? defaultCurrencyFor(initialCountry);
  const currency = h('select', { 'data-testid': 'currency' },
    ...CURRENCIES.map((c) => h('option', { value: c, selected: c === (CURRENCIES.includes(initialCurrency as never) ? initialCurrency : 'OTRA') }, c === 'OTRA' ? 'Otra moneda' : c)),
  );
  const otherCurrency = h('input', { type: 'text', placeholder: 'Código (EUR, BRL…)', autocapitalize: 'characters', maxlength: '5', value: existing && !CURRENCIES.includes(existing.currency as never) ? existing.currency : '', 'data-testid': 'currency-other' });
  const amount = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', value: existing ? String(existing.amountOriginal).replace('.', ',') : '', 'data-testid': 'amount' });
  const fx = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej.: 0,65', value: existing && existing.currency !== 'CLP' ? String(existing.fxRate).replace('.', ',') : '', 'data-testid': 'fx' });
  const actualClp = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: 'Opcional', value: existing?.amountClpIsActual ? String(existing.amountClp) : '', 'data-testid': 'actual-clp' });
  const station = h('input', { type: 'text', autocomplete: 'off', placeholder: 'Nombre de la estación', value: existing?.station ?? '', 'data-testid': 'station' });
  const notes = h('textarea', { 'data-testid': 'notes' }, existing?.notes ?? '');
  const receipt = photoField('Foto del surtidor o la boleta', repo, existing?.receiptPhotoId, 'receipt');

  const hintOdo = h('div', { class: 'hint' });
  const warnBox = h('div', { hidden: true });
  const ackOdo = h('input', { type: 'checkbox', 'data-testid': 'ack-odo' });
  const suggestBox = h('div', { hidden: true, 'data-testid': 'vehicle-hint' });
  const fxBlock = h('div', { hidden: true });
  const clpPreview = h('div', { class: 'hint', 'data-testid': 'clp-preview' });
  const summary = h('div', { class: 'summary', hidden: true, 'data-testid': 'summary' });
  const errorBox = h('div', { class: 'notice bad', hidden: true, role: 'alert', 'data-testid': 'error' });
  const gpsStatus = h('div', { class: 'hint', 'data-testid': 'gps-status' });
  const stationChoices = h('div', { class: 'chips', style: 'margin-top:8px' });

  const curCode = (): string => {
    const c = currency.value;
    return c === 'OTRA' ? otherCurrency.value.trim().toUpperCase() || '—' : c;
  };

  // ---- cálculo en vivo ----
  const read = () => ({
    km: parseKm(odo.value),
    l: parseDecimal(liters.value),
    amt: parseDecimal(amount.value),
    rate: curCode() === 'CLP' ? 1 : parseDecimal(fx.value),
    actual: actualClp.value.trim() ? parseInteger(actualClp.value) : undefined,
  });

  function update() {
    const { km, l, amt, rate, actual } = read();
    const vId = vehicle.get();
    const isClp = curCode() === 'CLP';
    otherCurrency.hidden = currency.value !== 'OTRA';
    fxBlock.hidden = isClp;
    (fxBlock.querySelector('[data-label-fx]') as HTMLElement).textContent = `Tipo de cambio: CLP por 1 ${curCode()}`;
    (amountLabel as HTMLElement).textContent = `Monto pagado (${curCode()})`;

    // Previsualización de conversión
    if (!isClp && amt !== undefined && rate !== undefined) {
      const r = computeClp(amt, rate, actual);
      clpPreview.textContent = r.isActual ? `Se registrará lo cobrado: ${formatClp(r.amountClp)}` : `≈ ${formatClp(r.amountClp)} CLP`;
    } else clpPreview.textContent = '';

    // Kilometraje: pista de ayuda, coherencia y sugerencia de vehículo
    const kmMap = lastKmMap();
    const last = vId ? kmMap.get(vId) : undefined;
    hintOdo.textContent = last !== undefined ? `Último registrado: ${formatKm(last)}` : vId ? 'Primer registro de este vehículo' : '';
    let warnKey: string | null = null;
    let warnMsg = '';
    let hintKey: string | null = null;
    let hint: ReturnType<typeof suggestVehicleForKm>;
    if (km !== undefined && vId) {
      const at = fromLocalInput(when.value) ?? new Date().toISOString();
      const issue = checkOdometer(vId, at, km, data.fuelups, data.maint, existing?.id);
      if (issue) {
        warnMsg = odometerIssueMessage(issue, km);
        warnKey = warnMsg;
      }
      hint = suggestVehicleForKm(vehicleOptions, kmMap, vId, km);
      if (hint) hintKey = `${hint.vehicle.id}|${hint.reason}`;
    }
    renderKeyed(warnBox, warnKey, () => {
      ackOdo.checked = false; // otro aviso distinto: hay que confirmar de nuevo
      return [
      h('div', { class: 'notice warn', 'data-testid': 'odo-warning' }, warnMsg, h('label', null, ackOdo, 'Es correcto (cambié de tablero o corrijo un dato)')),
      ];
    });
    renderKeyed(suggestBox, hintKey, () => [
      h('div', { class: 'notice info' }, `${hint!.reason} `, h('button', {
        type: 'button', class: 'chip', style: 'margin-top:8px', 'data-testid': 'switch-vehicle',
        onclick: () => { vehicle.set(hint!.vehicle.id); update(); },
      }, `Cambiar a ${hint!.vehicle.name}`)),
    ]);

    // Resumen: precio por litro y rendimiento estimado de este tramo
    summary.replaceChildren();
    summary.hidden = true;
    if (amt !== undefined && rate !== undefined && l !== undefined && l > 0) {
      const clp = computeClp(amt, rate, actual).amountClp;
      const ppl = pricePerLiter(clp, l);
      const cells: HTMLElement[] = [];
      if (ppl !== undefined) cells.push(stat(formatClp(ppl), 'Precio por litro'));
      if (km !== undefined && vId) {
        const draft = { ...(existing ?? ({} as FuelUp)), id: existing?.id ?? 'draft', vehicleId: vId, at: fromLocalInput(when.value) ?? new Date().toISOString(), odometerKm: km, liters: l, fullTank: full.checked, missedPrevious: missed.checked } as FuelUp;
        const others = data.fuelups.filter((f) => f.vehicleId === vId && f.id !== existing?.id);
        const kpl = computeEconomy([...others, draft]).perFill.get(draft.id);
        cells.push(stat(kpl !== undefined ? formatKmPerL(kpl) : '—', kpl !== undefined ? 'Rendimiento de este tramo' : full.checked ? 'Rendimiento (necesita una carga llena anterior)' : 'Carga parcial: sin rendimiento'));
      }
      if (cells.length) {
        summary.hidden = false;
        summary.append(...cells);
      }
    }
  }

  // ---- ubicación ----
  async function useLocation() {
    if (!('geolocation' in navigator)) {
      gpsStatus.textContent = 'Este dispositivo no ofrece ubicación.';
      return;
    }
    gpsStatus.textContent = 'Buscando tu ubicación…';
    stationChoices.replaceChildren();
    try {
      const pos = await new Promise<GeolocationPosition>((res, rej) =>
        navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 }),
      );
      lat = pos.coords.latitude;
      lon = pos.coords.longitude;
      gpsStatus.textContent = 'Ubicación lista. Consultando estaciones cercanas…';
      const place = await lookupPlace(lat, lon);
      if (place.country) {
        country.set(place.country);
        if (!currencyTouched) currency.value = defaultCurrencyFor(place.country);
      }
      const choose = (s: Station) => { station.value = s.name; update(); };
      if (place.station) {
        if (!station.value.trim()) station.value = place.station.name;
        gpsStatus.textContent = `Estación más cercana: ${place.station.name} (a ${place.station.distanceM} m).`;
        for (const s of [place.station, ...place.alternatives]) {
          stationChoices.append(h('button', { type: 'button', class: 'chip', onclick: () => choose(s) }, `${s.name} · ${s.distanceM} m`));
        }
      } else {
        gpsStatus.textContent = 'Ubicación guardada, pero no encontré una estación cercana (o no hay señal). Escribe el nombre a mano.';
      }
      update();
    } catch (e) {
      const denied = (e as GeolocationPositionError)?.code === 1;
      gpsStatus.textContent = denied ? 'Permiso de ubicación denegado. Puedes escribir la estación a mano.' : 'No pude obtener la ubicación. Puedes escribir la estación a mano.';
    }
  }

  // ---- guardado ----
  const save = h('button', { type: 'button', class: 'btn-primary btn-block', 'data-testid': 'save' }, existing ? 'Guardar cambios' : 'Guardar carga');
  save.addEventListener('click', async () => {
    const fail = (m: string) => { errorBox.textContent = m; errorBox.hidden = false; errorBox.scrollIntoView({ block: 'center' }); };
    errorBox.hidden = true;
    const { km, l, amt, rate, actual } = read();
    const vId = vehicle.get();
    const at = fromLocalInput(when.value);
    if (!vId) return fail('Elige el vehículo.');
    if (km === undefined || km <= 0) return fail('Ingresa el kilometraje del tablero.');
    if (!at) return fail('La fecha no es válida.');
    if (l === undefined || l <= 0) return fail('Ingresa los litros cargados.');
    if (amt === undefined || amt <= 0) return fail('Ingresa el monto pagado.');
    const code = curCode();
    if (code === '—' || !/^[A-Z]{3,5}$/.test(code)) return fail('Indica el código de la moneda (por ejemplo EUR).');
    if (code !== 'CLP' && (rate === undefined || rate <= 0)) return fail(`Ingresa el tipo de cambio (CLP por 1 ${code}).`);
    if (actualClp.value.trim() && (actual === undefined || actual <= 0)) return fail('El monto cobrado en CLP no es válido.');
    const issue = checkOdometer(vId, at, km, data.fuelups, data.maint, existing?.id);
    if (issue && !ackOdo.checked) {
      update();
      return fail('Revisa el kilometraje: marca "Es correcto" si quieres guardarlo igual.');
    }
    const money = computeClp(amt, code === 'CLP' ? 1 : rate!, actual);
    save.setAttribute('disabled', '');
    try {
      const dashboardPhotoId = await dashPhoto.commit(repo);
      const receiptPhotoId = await receipt.commit(repo);
      await assist.persist(repo, vehicleById(vId));
      await repo.saveFuelUp({
        ...existing,
        vehicleId: vId,
        at,
        odometerKm: km,
        liters: l,
        fullTank: full.checked,
        missedPrevious: missed.checked,
        country: country.get() ?? 'CL',
        currency: code,
        amountOriginal: amt,
        fxRate: code === 'CLP' ? 1 : rate!,
        fxSource: code === 'CLP' ? 'none' : 'manual',
        amountClp: money.amountClp,
        amountClpIsActual: money.isActual,
        station: station.value.trim() || undefined,
        lat, lon,
        dashboardPhotoId,
        receiptPhotoId,
        notes: notes.value.trim() || undefined,
      });
      await repo.patchSettings({
        lastVehicleId: vId,
        lastCountry: country.get() ?? 'CL',
        lastFx: code === 'CLP' ? settings.lastFx : { ...settings.lastFx, [code]: rate! },
      });
      await reload();
      toast(existing ? 'Carga actualizada' : 'Carga guardada');
      go('#/');
    } catch (e) {
      save.removeAttribute('disabled');
      fail(`No se pudo guardar: ${(e as Error).message}`);
    }
  });

  // Recordar el último tipo de cambio al cambiar de moneda
  currency.addEventListener('change', () => {
    currencyTouched = true;
    const code = curCode();
    if (code !== 'CLP' && !fx.value.trim() && settings.lastFx[code]) fx.value = String(settings.lastFx[code]).replace('.', ',');
    update();
  });
  if (!existing && curCode() !== 'CLP' && settings.lastFx[curCode()]) fx.value = String(settings.lastFx[curCode()]).replace('.', ',');
  for (const el of [odo, when, liters, amount, fx, actualClp, otherCurrency, full, missed]) {
    el.addEventListener('input', update);
    el.addEventListener('change', update);
  }

  const amountLabel = h('span', { class: 'label' }, 'Monto pagado');
  fxBlock.append(
    h('label', { class: 'field' }, h('span', { class: 'label', 'data-label-fx': '1' }, 'Tipo de cambio'), fx,
      h('span', { class: 'hint' }, 'Pesos chilenos por cada unidad de la moneda local. Se recuerda para la próxima vez.')),
    field('Monto realmente cobrado en CLP (opcional)', actualClp, 'Si tu tarjeta cobró otro valor, anótalo: ese monto manda sobre la conversión.'),
  );

  const root = h(
    'div',
    { 'data-view': 'fuel' },
    h('h1', null, existing ? 'Editar carga' : 'Cargar combustible'),
    dashPhoto.el,
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'Vehículo'), vehicle.el),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'Kilometraje del odómetro'), h('div', { class: 'unit-wrap' }, odo, h('span', { class: 'unit' }, 'km')), hintOdo),
    suggestBox,
    warnBox,
    field('Fecha y hora', when),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'Litros cargados'), h('div', { class: 'unit-wrap' }, liters, h('span', { class: 'unit' }, 'L'))),
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'País'), country.el),
    field('Moneda', currency),
    otherCurrency,
    h('label', { class: 'field' }, amountLabel, amount, clpPreview),
    fxBlock,
    summary,
    h('div', { class: 'card', style: 'margin-top:16px; padding:2px 14px' },
      h('label', { class: 'switch' }, h('span', null, h('b', null, 'Estanque lleno'), h('div', { class: 'muted small' }, 'Necesario para calcular el rendimiento')), full),
      h('label', { class: 'switch' }, h('span', null, h('b', null, 'No registré la carga anterior'), h('div', { class: 'muted small' }, 'Reinicia el cálculo desde esta carga')), missed),
    ),
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'Estación de servicio'), station,
      h('div', { style: 'margin-top:8px' }, h('button', { type: 'button', 'data-testid': 'use-gps', onclick: () => void useLocation() }, 'Usar mi ubicación')), gpsStatus, stationChoices),
    receipt.el,
    field('Notas (opcional)', notes),
    errorBox,
    h('div', { class: 'stack', style: 'margin-top:20px' }, save),
  );

  if (existing) {
    const del = h('button', { type: 'button', class: 'btn-danger btn-block', 'data-testid': 'delete' }, 'Eliminar esta carga');
    del.addEventListener('click', async () => {
      if (!(await confirmDialog('¿Eliminar esta carga? Los rendimientos se recalcularán.', 'Eliminar', true))) return;
      await repo.deleteFuelUp(existing.id);
      await reload();
      toast('Carga eliminada');
      go('#/history');
    });
    root.querySelector('.stack')!.append(del);
  }
  update();
  return root;
}

function stat(value: string, label: string): HTMLElement {
  return h('div', { class: 'stat' }, h('b', null, value), h('span', null, label));
}
