import { chipGroup, confirmDialog, field, h, toast } from '../dom';
import { data, getRepo, reload, vehicleById } from '../state';
import { go } from '../router';
import { parseInteger } from '../../domain/numbers';
import type { FuelGrade, Vehicle, VehicleKind } from '../../domain/types';

export async function vehicleView(id?: string): Promise<HTMLElement> {
  const existing = id ? vehicleById(id) : undefined;
  if (id && !existing) return h('div', { class: 'empty' }, 'Vehículo no encontrado.');
  const repo = getRepo();

  const name = h('input', { type: 'text', value: existing?.name ?? '', placeholder: 'Ej.: Moto Tenere', 'data-testid': 'v-name', autocomplete: 'off' });
  const kind = chipGroup<VehicleKind>([{ value: 'auto', label: 'Auto' }, { value: 'moto', label: 'Moto' }], existing?.kind ?? 'moto', undefined, 'Tipo');
  const plate = h('input', { type: 'text', value: existing?.plate ?? '', autocapitalize: 'characters', autocomplete: 'off', 'data-testid': 'v-plate' });
  const model = h('input', { type: 'text', value: existing?.model ?? '', placeholder: 'Marca y modelo', autocomplete: 'off', 'data-testid': 'v-model' });
  const year = h('input', { type: 'text', inputmode: 'numeric', value: existing?.year ?? '', autocomplete: 'off', 'data-testid': 'v-year' });
  const fuel = chipGroup<FuelGrade>(
    [
      { value: '93', label: '93' }, { value: '95', label: '95' }, { value: '97', label: '97' },
      { value: 'diesel', label: 'Diésel' }, { value: 'otro', label: 'Otro' },
    ],
    existing?.fuel ?? '95',
    undefined,
    'Combustible',
  );
  const error = h('div', { class: 'notice bad', hidden: true, role: 'alert' });

  const save = h('button', { type: 'button', class: 'btn-primary btn-block', 'data-testid': 'v-save' }, existing ? 'Guardar cambios' : 'Agregar vehículo');
  save.addEventListener('click', async () => {
    const n = name.value.trim();
    const y = year.value.trim() ? parseInteger(year.value) : undefined;
    if (!n) return showError('Ponle un nombre al vehículo.');
    if (data.vehicles.some((v) => v.id !== existing?.id && v.name.toLowerCase() === n.toLowerCase())) {
      return showError('Ya existe un vehículo con ese nombre.');
    }
    if (year.value.trim() && (y === undefined || y < 1950 || y > new Date().getFullYear() + 1)) return showError('El año no es válido.');
    const draft: Partial<Vehicle> & Pick<Vehicle, 'name' | 'kind' | 'fuel' | 'active'> = {
      ...existing,
      name: n,
      kind: kind.get() ?? 'moto',
      fuel: fuel.get() ?? '95',
      active: existing?.active ?? true,
      plate: plate.value.trim().toUpperCase() || undefined,
      model: model.value.trim() || undefined,
      year: y,
    };
    await repo.saveVehicle(draft);
    await reload();
    toast(existing ? 'Vehículo actualizado' : 'Vehículo agregado');
    go(existing ? '#/settings' : '#/');
  });
  function showError(msg: string) {
    error.textContent = msg;
    error.hidden = false;
  }

  const root = h(
    'div',
    { 'data-view': 'vehicle' },
    h('h1', null, existing ? 'Editar vehículo' : 'Nuevo vehículo'),
    field('Nombre', name),
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'Tipo'), kind.el),
    field('Marca y modelo', model),
    field('Patente (opcional)', plate),
    field('Año (opcional)', year),
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'Combustible habitual'), fuel.el),
    error,
    h('div', { class: 'stack', style: 'margin-top:20px' }, save),
  );

  if (existing) {
    const hasRecords = data.fuelups.some((f) => f.vehicleId === existing.id) || data.maint.some((m) => m.vehicleId === existing.id);
    const archive = h('button', { type: 'button', class: 'btn-block' }, existing.active ? 'Archivar (ocultar de las listas)' : 'Reactivar');
    archive.addEventListener('click', async () => {
      await repo.saveVehicle({ ...existing, active: !existing.active });
      await reload();
      toast(existing.active ? 'Vehículo archivado' : 'Vehículo reactivado');
      go('#/settings');
    });
    root.querySelector('.stack')!.append(archive);
    if (!hasRecords) {
      const del = h('button', { type: 'button', class: 'btn-danger btn-block', 'data-testid': 'v-delete' }, 'Eliminar vehículo');
      del.addEventListener('click', async () => {
        if (!(await confirmDialog(`¿Eliminar ${existing.name}?`, 'Eliminar', true))) return;
        await repo.deleteVehicle(existing.id);
        await reload();
        go('#/settings');
      });
      root.querySelector('.stack')!.append(del);
    } else {
      root.append(h('p', { class: 'muted small' }, 'Este vehículo tiene registros, por eso solo se puede archivar.'));
    }
  }
  return root;
}
