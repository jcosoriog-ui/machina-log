import { h, icon } from '../dom';
import { activeVehicles, data, economyFor, lastKmMap, vehicleName } from '../state';
import { computeDue } from '../../domain/maintenance';
import { formatClp, formatKm, formatKmPerL, formatLiters } from '../../domain/numbers';
import { fmtDate } from '../format';

const BACKUP_REMINDER_DAYS = 30;

export async function homeView(): Promise<HTMLElement> {
  const vehicles = activeVehicles();
  const root = h('div', { 'data-view': 'home' }, h('h1', null, 'Machina Log'));

  if (vehicles.length === 0) {
    root.append(
      h(
        'div',
        { class: 'card stack' },
        h('p', null, h('b', null, 'Empecemos agregando tus vehículos.')),
        h('p', { class: 'muted' }, 'Registra cada auto o moto una vez. Después cada carga o mantención parte eligiendo el vehículo con un toque.'),
        h('a', { class: 'btn btn-primary btn-block', href: '#/vehicle/new', 'data-testid': 'add-first-vehicle' }, 'Agregar vehículo'),
      ),
    );
    return root;
  }

  root.append(
    h(
      'div',
      { class: 'big-actions' },
      h('a', { class: 'btn btn-primary', href: '#/fuel', 'data-testid': 'go-fuel' }, icon('fuel'), 'Cargar combustible'),
      h('a', { class: 'btn', href: '#/maint', 'data-testid': 'go-maint' }, icon('wrench'), 'Registrar mantención'),
    ),
  );

  const records = data.fuelups.length + data.maint.length;
  const last = data.settings.lastBackupAt;
  const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86_400_000) : undefined;
  if (records >= 5 && (days === undefined || days >= BACKUP_REMINDER_DAYS)) {
    root.append(
      h('a', { class: 'notice warn', href: '#/settings', style: 'display:block; text-decoration:none', 'data-testid': 'backup-reminder' },
        days === undefined
          ? 'Tus datos viven solo en este teléfono y aún no tienes un respaldo. Toca para hacerlo.'
          : `Hace ${days} días que no haces un respaldo. Toca para hacerlo.`),
    );
  }

  const kmMap = lastKmMap();
  const currentKm = new Map<string, number>();
  for (const [id, km] of kmMap) if (km !== undefined) currentKm.set(id, km);
  const due = computeDue(data.maint, currentKm, new Date()).filter((d) => d.status !== 'ok');
  if (due.length) {
    root.append(h('h2', null, 'Mantenciones por atender'));
    const card = h('div', { class: 'card', 'data-testid': 'due-list' });
    for (const d of due) {
      const parts: string[] = [];
      if (d.remainingKm !== undefined) parts.push(d.remainingKm <= 0 ? `pasada por ${formatKm(-d.remainingKm)}` : `en ${formatKm(d.remainingKm)}`);
      if (d.remainingDays !== undefined) parts.push(d.remainingDays <= 0 ? `vencida hace ${-d.remainingDays} d` : `en ${d.remainingDays} d`);
      card.append(
        h(
          'div',
          { class: 'row', style: 'padding:6px 0' },
          h('div', { class: 'grow' }, h('b', null, d.kind), h('div', { class: 'muted small' }, `${vehicleName(d.vehicleId)} · ${parts.join(' · ')}`)),
          h('span', { class: `badge ${d.status === 'overdue' ? 'bad' : 'warn'}` }, d.status === 'overdue' ? 'Vencida' : 'Pronto'),
        ),
      );
    }
    root.append(card);
  }

  root.append(h('h2', null, 'Vehículos'));
  for (const v of vehicles) {
    const eco = economyFor(v.id);
    const fills = data.fuelups.filter((f) => f.vehicleId === v.id).sort((a, b) => b.at.localeCompare(a.at));
    const last = fills[0];
    const km = kmMap.get(v.id);
    const lastKmPerL = last ? eco.perFill.get(last.id) : undefined;
    const stats = h('div', { class: 'summary' });
    stats.append(
      stat(eco.overallKmPerL !== undefined ? formatKmPerL(eco.overallKmPerL) : '—', 'Rendimiento promedio'),
      stat(lastKmPerL !== undefined ? formatKmPerL(lastKmPerL) : '—', 'Último tramo'),
      stat(last ? formatLiters(last.liters) : '—', last ? `Última carga · ${fmtDate(last.at)}` : 'Sin cargas'),
      stat(last ? formatClp(last.amountClp) : '—', last && last.liters > 0 ? `${formatClp(last.amountClp / last.liters)}/L` : 'Último gasto'),
    );
    root.append(
      h(
        'div',
        { class: 'card vcard', 'data-testid': `vehicle-${v.name}` },
        h(
          'div',
          { class: 'row' },
          h('div', { class: 'grow' }, h('h3', null, v.name), h('div', { class: 'muted small' }, [v.kind === 'moto' ? 'Moto' : 'Auto', v.model, v.plate].filter(Boolean).join(' · '))),
          h('a', { href: `#/vehicle/${v.id}`, class: 'small' }, 'Editar'),
        ),
        h('div', { class: 'km' }, km !== undefined ? formatKm(km) : 'Sin registros'),
        stats,
      ),
    );
  }
  return root;
}

function stat(value: string, label: string): HTMLElement {
  return h('div', { class: 'stat' }, h('b', null, value), h('span', null, label));
}
