import { chipGroup, h } from '../dom';
import { activeVehicles, allPerFill, data, vehicleName } from '../state';
import { computeEconomy } from '../../domain/fuel';
import { formatClp, formatInt, formatKm, formatKmPerL, formatLiters } from '../../domain/numbers';
import { fmtDateTime } from '../format';
import type { FuelUp, Maintenance } from '../../domain/types';

type Row = { kind: 'fuel'; at: string; rec: FuelUp } | { kind: 'maint'; at: string; rec: Maintenance };

export async function historyView(): Promise<HTMLElement> {
  const vehicles = activeVehicles();
  let filter: string = 'all';
  const list = h('div');
  const summary = h('div');
  const chips = chipGroup<string>(
    [{ value: 'all', label: 'Todos' }, ...vehicles.map((v) => ({ value: v.id, label: v.name }))],
    'all',
    (v) => {
      filter = v;
      render();
    },
    'Filtrar por vehículo',
  );

  const perFill = allPerFill();
  function render() {
    const fuel = data.fuelups.filter((f) => filter === 'all' || f.vehicleId === filter);
    const maint = data.maint.filter((m) => filter === 'all' || m.vehicleId === filter);
    const rows: Row[] = [
      ...fuel.map((rec) => ({ kind: 'fuel' as const, at: rec.at, rec })),
      ...maint.map((rec) => ({ kind: 'maint' as const, at: rec.at, rec })),
    ].sort((a, b) => b.at.localeCompare(a.at) || b.rec.odometerKm - a.rec.odometerKm);

    // Resumen del filtro
    summary.replaceChildren();
    if (rows.length) {
      const spentFuel = fuel.reduce((s, f) => s + f.amountClp, 0);
      const spentMaint = maint.reduce((s, m) => s + m.costClp, 0);
      const liters = fuel.reduce((s, f) => s + f.liters, 0);
      const eco = filter === 'all' ? undefined : computeEconomy(fuel);
      summary.append(
        h(
          'div',
          { class: 'summary' },
          stat(formatClp(spentFuel), 'Gasto en combustible'),
          stat(formatClp(spentMaint), 'Gasto en mantención'),
          stat(formatLiters(liters), 'Litros cargados'),
          stat(eco?.overallKmPerL !== undefined ? formatKmPerL(eco.overallKmPerL) : '—', filter === 'all' ? 'Elige un vehículo para ver su rendimiento' : 'Rendimiento promedio'),
        ),
      );
    }

    list.replaceChildren();
    if (!rows.length) {
      list.append(h('div', { class: 'empty', 'data-testid': 'history-empty' }, 'Todavía no hay registros.'));
      return;
    }
    const ul = h('ul', { class: 'list', 'data-testid': 'history-list' });
    for (const r of rows) {
      if (r.kind === 'fuel') {
        const f = r.rec;
        const kpl = perFill.get(f.id);
        const foreign = f.currency !== 'CLP' ? ` · ${formatInt(f.amountOriginal)} ${f.currency}` : '';
        ul.append(
          h(
            'li',
            null,
            h(
              'a',
              { href: `#/fuel/${f.id}`, 'data-kind': 'fuel' },
              h('div', { class: 'row' }, h('span', { class: 'title grow' }, `⛽ ${vehicleName(f.vehicleId)}`), kpl !== undefined ? h('span', { class: 'badge' }, formatKmPerL(kpl)) : null),
              h('div', { class: 'meta' }, `${fmtDateTime(f.at)} · ${formatKm(f.odometerKm)}`),
              h('div', { class: 'meta' }, `${formatLiters(f.liters)} · ${formatClp(f.amountClp)}${foreign}${f.fullTank ? '' : ' · parcial'}${f.station ? ' · ' + f.station : ''}`),
            ),
          ),
        );
      } else {
        const m = r.rec;
        ul.append(
          h(
            'li',
            null,
            h(
              'a',
              { href: `#/maint/${m.id}`, 'data-kind': 'maint' },
              h('div', { class: 'title' }, `🔧 ${m.kind} · ${vehicleName(m.vehicleId)}`),
              h('div', { class: 'meta' }, `${fmtDateTime(m.at)} · ${formatKm(m.odometerKm)} · ${formatClp(m.costClp)}${m.workshop ? ' · ' + m.workshop : ''}`),
            ),
          ),
        );
      }
    }
    list.append(ul);
  }
  render();

  return h(
    'div',
    { 'data-view': 'history' },
    h('h1', null, 'Historial'),
    vehicles.length > 1 ? chips.el : null,
    summary,
    h('div', { class: 'card', style: 'margin-top:14px; padding-top:4px; padding-bottom:4px' }, list),
  );
}

function stat(value: string, label: string): HTMLElement {
  return h('div', { class: 'stat' }, h('b', null, value), h('span', null, label));
}
