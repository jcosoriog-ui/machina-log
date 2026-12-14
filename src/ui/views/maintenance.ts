import { chipGroup, confirmDialog, field, h, renderKeyed, toast } from '../dom';
import { activeVehicles, data, defaultVehicleId, getRepo, lastKmMap, reload, vehicleById } from '../state';
import { go } from '../router';
import { photoField } from '../photo';
import { createOdoAssist } from '../odoAssist';
import { formatClp, formatKm, parseInteger, parseKm } from '../../domain/numbers';
import { odometerIssueMessage } from '../odometer';
import { checkOdometer, suggestVehicleForKm } from '../../domain/vehicles';
import { MAINTENANCE_KINDS, type MaintenanceKind } from '../../domain/types';
import { fromLocalInput, toLocalInput } from '../format';

export async function maintenanceView(id?: string): Promise<HTMLElement> {
  const repo = getRepo();
  const existing = id ? data.maint.find((m) => m.id === id) : undefined;
  if (id && !existing) return h('div', { class: 'empty' }, 'Registro no encontrado.');
  const vehicles = activeVehicles();
  if (!existing && vehicles.length === 0) {
    return h('div', { class: 'card stack' }, h('p', null, 'Primero agrega un vehículo.'), h('a', { class: 'btn btn-primary', href: '#/vehicle/new' }, 'Agregar vehículo'));
  }
  const vehicleOptions = existing && !vehicles.some((v) => v.id === existing.vehicleId) && vehicleById(existing.vehicleId)
    ? [...vehicles, vehicleById(existing.vehicleId)!]
    : vehicles;

  const assist = createOdoAssist({
    getVehicle: () => { const id = vehicle.get(); return id ? vehicleById(id) : undefined; },
    getLastKm: () => { const id = vehicle.get(); return id ? lastKmMap().get(id) : undefined; },
    setKm: (km) => { odo.value = String(km); odo.dispatchEvent(new Event('input')); },
  });
  const dashPhoto = photoField('Foto del tablero', repo, existing?.dashboardPhotoId, 'mdash', { onSource: (b, auto) => void assist.open(b, auto) });
  const invoicePhoto = photoField('Foto de la factura o boleta', repo, existing?.invoicePhotoId, 'invoice');
  const vehicle = chipGroup<string>(vehicleOptions.map((v) => ({ value: v.id, label: v.name })), existing?.vehicleId ?? defaultVehicleId(), () => update(), 'Vehículo');
  const odo = h('input', { type: 'text', inputmode: 'numeric', class: 'big', autocomplete: 'off', placeholder: '0', value: existing ? String(existing.odometerKm) : '', 'data-testid': 'm-odo' });
  const when = h('input', { type: 'datetime-local', value: toLocalInput(existing ? new Date(existing.at) : new Date()), 'data-testid': 'm-when' });
  const kind = chipGroup<MaintenanceKind>(MAINTENANCE_KINDS.map((k) => ({ value: k, label: k })), existing?.kind, undefined, 'Tipo de trabajo');
  const cost = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '0', value: existing ? String(existing.costClp) : '', 'data-testid': 'm-cost' });
  const workshop = h('input', { type: 'text', autocomplete: 'off', value: existing?.workshop ?? '', 'data-testid': 'm-workshop' });
  const description = h('textarea', { 'data-testid': 'm-desc', placeholder: 'Qué se hizo, repuestos, observaciones' }, existing?.description ?? '');
  const nextKm = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: 'Opcional', value: existing?.nextDueKm !== undefined ? String(existing.nextDueKm) : '', 'data-testid': 'm-next-km' });
  const nextDate = h('input', { type: 'date', value: existing?.nextDueDate ?? '', 'data-testid': 'm-next-date' });
  const hintOdo = h('div', { class: 'hint' });
  const warnBox = h('div', { hidden: true });
  const ackOdo = h('input', { type: 'checkbox', 'data-testid': 'm-ack-odo' });
  const suggestBox = h('div', { hidden: true });
  const errorBox = h('div', { class: 'notice bad', hidden: true, role: 'alert', 'data-testid': 'm-error' });

  function update() {
    const km = parseKm(odo.value);
    const vId = vehicle.get();
    const kmMap = lastKmMap();
    const last = vId ? kmMap.get(vId) : undefined;
    hintOdo.textContent = last !== undefined ? `Último registrado: ${formatKm(last)}` : '';
    let warnMsg: string | null = null;
    let hint: ReturnType<typeof suggestVehicleForKm>;
    if (km !== undefined && vId) {
      const at = fromLocalInput(when.value) ?? new Date().toISOString();
      const issue = checkOdometer(vId, at, km, data.fuelups, data.maint, existing?.id);
      if (issue) {
        warnMsg = odometerIssueMessage(issue, km);
      }
      hint = suggestVehicleForKm(vehicleOptions, kmMap, vId, km);
    }
    renderKeyed(warnBox, warnMsg, () => {
      ackOdo.checked = false; // otro aviso distinto: hay que confirmar de nuevo
      return [
      h('div', { class: 'notice warn', 'data-testid': 'm-odo-warning' }, warnMsg!, h('label', null, ackOdo, 'Es correcto')),
      ];
    });
    renderKeyed(suggestBox, hint ? `${hint.vehicle.id}|${hint.reason}` : null, () => [
      h('div', { class: 'notice info' }, `${hint!.reason} `, h('button', {
        type: 'button', class: 'chip', style: 'margin-top:8px', 'data-testid': 'm-switch-vehicle',
        onclick: () => { vehicle.set(hint!.vehicle.id); update(); },
      }, `Cambiar a ${hint!.vehicle.name}`)),
    ]);
  }
  for (const el of [odo, when]) { el.addEventListener('input', update); el.addEventListener('change', update); }

  const quickNext = h('div', { class: 'chips', style: 'margin-top:8px' },
    ...[3000, 5000, 10000].map((n) => h('button', {
      type: 'button', class: 'chip', onclick: () => {
        const km = parseKm(odo.value);
        if (km !== undefined) nextKm.value = String(km + n);
      },
    }, `+${n.toLocaleString('es-CL')} km`)),
  );

  const save = h('button', { type: 'button', class: 'btn-primary btn-block', 'data-testid': 'm-save' }, existing ? 'Guardar cambios' : 'Guardar mantención');
  save.addEventListener('click', async () => {
    const fail = (m: string) => { errorBox.textContent = m; errorBox.hidden = false; errorBox.scrollIntoView({ block: 'center' }); };
    errorBox.hidden = true;
    const vId = vehicle.get();
    const km = parseKm(odo.value);
    const at = fromLocalInput(when.value);
    const k = kind.get();
    const c = cost.value.trim() ? parseInteger(cost.value) : 0;
    const nk = nextKm.value.trim() ? parseKm(nextKm.value) : undefined;
    if (!vId) return fail('Elige el vehículo.');
    if (km === undefined || km <= 0) return fail('Ingresa el kilometraje del tablero.');
    if (!at) return fail('La fecha no es válida.');
    if (!k) return fail('Elige el tipo de trabajo.');
    if (c === undefined) return fail('El costo no es válido.');
    if (nextKm.value.trim() && (nk === undefined || nk <= km)) return fail('La próxima mantención por km debe ser mayor al kilometraje actual.');
    if (nextDate.value && nextDate.value < at.slice(0, 10)) return fail('La próxima fecha no puede ser anterior a la mantención.');
    const issue = checkOdometer(vId, at, km, data.fuelups, data.maint, existing?.id);
    if (issue && !ackOdo.checked) { update(); return fail('Revisa el kilometraje: marca "Es correcto" si quieres guardarlo igual.'); }
    save.setAttribute('disabled', '');
    try {
      const dashboardPhotoId = await dashPhoto.commit(repo);
      const invoicePhotoId = await invoicePhoto.commit(repo);
      await assist.persist(repo, vehicleById(vId));
      await repo.saveMaintenance({
        ...existing,
        vehicleId: vId, at, odometerKm: km, kind: k, costClp: c,
        workshop: workshop.value.trim() || undefined,
        description: description.value.trim() || undefined,
        nextDueKm: nk,
        nextDueDate: nextDate.value || undefined,
        dashboardPhotoId, invoicePhotoId,
      });
      await repo.patchSettings({ lastVehicleId: vId });
      await reload();
      toast(existing ? 'Mantención actualizada' : 'Mantención guardada');
      go('#/');
    } catch (e) {
      save.removeAttribute('disabled');
      fail(`No se pudo guardar: ${(e as Error).message}`);
    }
  });

  const root = h(
    'div',
    { 'data-view': 'maint' },
    h('h1', null, existing ? 'Editar mantención' : 'Registrar mantención'),
    dashPhoto.el,
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'Vehículo'), vehicle.el),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'Kilometraje del odómetro'), h('div', { class: 'unit-wrap' }, odo, h('span', { class: 'unit' }, 'km')), hintOdo),
    suggestBox,
    warnBox,
    field('Fecha y hora', when),
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'Tipo de trabajo'), kind.el),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'Costo total (CLP)'), cost),
    field('Taller o lugar (opcional)', workshop),
    field('Descripción (opcional)', description),
    h('h2', null, 'Próxima mantención (opcional)'),
    h('div', { class: 'card' },
      h('label', { class: 'field', style: 'margin-top:0' }, h('span', { class: 'label' }, 'A los (km)'), nextKm, quickNext),
      field('O en la fecha', nextDate),
      h('p', { class: 'muted small' }, 'La app te avisa en Inicio cuando falten 500 km o 30 días.')),
    invoicePhoto.el,
    errorBox,
    h('div', { class: 'stack', style: 'margin-top:20px' }, save),
  );
  if (existing) {
    const del = h('button', { type: 'button', class: 'btn-danger btn-block', 'data-testid': 'm-delete' }, 'Eliminar esta mantención');
    del.addEventListener('click', async () => {
      if (!(await confirmDialog(`¿Eliminar "${existing.kind}" (${formatClp(existing.costClp)})?`, 'Eliminar', true))) return;
      await repo.deleteMaintenance(existing.id);
      await reload();
      toast('Mantención eliminada');
      go('#/history');
    });
    root.querySelector('.stack')!.append(del);
  }
  update();
  return root;
}
