import { chipGroup, confirmDialog, h, toast } from '../dom';
import { data, getRepo, reload, vehicleName } from '../state';
import { formatClp, formatKm, formatLiters } from '../../domain/numbers';
import { fmtDateTime } from '../format';
import type { FuelUp, Maintenance } from '../../domain/types';

type Row = { kind: 'fuel'; at: string; rec: FuelUp } | { kind: 'maint'; at: string; rec: Maintenance };

/** Lista de todos los registros con eliminación directa (para corregir errores de ingreso). */
export async function adminView(): Promise<HTMLElement> {
  const repo = getRepo();
  let filter = 'all';
  const list = h('div');
  const chips = chipGroup<string>(
    [{ value: 'all', label: 'Todos' }, ...data.vehicles.map((v) => ({ value: v.id, label: v.name }))],
    'all',
    (v) => { filter = v; render(); },
    'Filtrar por vehículo',
  );

  function describe(r: Row): string {
    return r.kind === 'fuel'
      ? `Carga de ${vehicleName(r.rec.vehicleId)} del ${fmtDateTime(r.rec.at)} (${formatKm(r.rec.odometerKm)}, ${formatLiters(r.rec.liters)})`
      : `${r.rec.kind} de ${vehicleName(r.rec.vehicleId)} del ${fmtDateTime(r.rec.at)} (${formatKm(r.rec.odometerKm)})`;
  }

  function render() {
    const rows: Row[] = [
      ...data.fuelups.filter((f) => filter === 'all' || f.vehicleId === filter).map((rec) => ({ kind: 'fuel' as const, at: rec.at, rec })),
      ...data.maint.filter((m) => filter === 'all' || m.vehicleId === filter).map((rec) => ({ kind: 'maint' as const, at: rec.at, rec })),
    ].sort((a, b) => b.at.localeCompare(a.at) || b.rec.odometerKm - a.rec.odometerKm);

    list.replaceChildren();
    if (!rows.length) {
      list.append(h('div', { class: 'empty', 'data-testid': 'admin-empty' }, 'No hay registros.'));
      return;
    }
    const ul = h('ul', { class: 'admin-list', 'data-testid': 'admin-list' });
    for (const r of rows) {
      const isFuel = r.kind === 'fuel';
      const title = isFuel ? `⛽ ${vehicleName(r.rec.vehicleId)}` : `🔧 ${(r.rec as Maintenance).kind} · ${vehicleName(r.rec.vehicleId)}`;
      const detail = isFuel
        ? `${formatLiters((r.rec as FuelUp).liters)} · ${formatClp((r.rec as FuelUp).amountClp)}`
        : formatClp((r.rec as Maintenance).costClp);
      const del = h('button', { type: 'button', class: 'btn-danger', 'data-testid': 'admin-delete', 'aria-label': `Eliminar: ${describe(r)}` }, 'Eliminar');
      del.addEventListener('click', async () => {
        if (!(await confirmDialog(`¿Eliminar este registro?\n${describe(r)}`, 'Eliminar', true))) return;
        if (isFuel) await repo.deleteFuelUp(r.rec.id);
        else await repo.deleteMaintenance(r.rec.id);
        await reload();
        toast('Registro eliminado');
        render();
      });
      ul.append(h('li', { 'data-kind': r.kind },
        h('div', { class: 'grow' },
          h('div', { class: 'title' }, title),
          h('div', { class: 'meta' }, `${fmtDateTime(r.rec.at)} · ${formatKm(r.rec.odometerKm)}`),
          h('div', { class: 'meta' }, detail)),
        h('div', { class: 'admin-actions' },
          h('a', { class: 'btn', href: isFuel ? `#/fuel/${r.rec.id}` : `#/maint/${r.rec.id}` }, 'Editar'), del)));
    }
    list.append(ul);
  }
  render();

  return h('div', { 'data-view': 'admin' },
    h('h1', null, 'Administrar registros'),
    h('p', { class: 'small muted' }, 'Elimina un registro ingresado por error. Los rendimientos se recalculan solos. Si solo te equivocaste de vehículo o de dato, usa Editar.'),
    data.vehicles.length > 1 ? chips.el : null,
    h('div', { class: 'card', style: 'margin-top:14px' }, list),
    h('a', { class: 'btn btn-block', href: '#/settings', style: 'margin-top:14px' }, 'Volver a Ajustes'),
  );
}
