import { confirmDialog, h, toast } from '../dom';
import { allPerFill, data, getRepo, reload } from '../state';
import { exportBackup, importBackup } from '../../data/backup';
import { fuelUpsToCsv, maintenanceToCsv } from '../../domain/csv';
import { fmtDateTime } from '../format';

export const APP_VERSION = '0.2.1';

/** Comparte el archivo con la hoja nativa de iOS si puede; si no, lo descarga. */
export async function shareOrDownload(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return 'shared';
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'cancelled';
      // cualquier otro fallo: cae a descarga
    }
  }
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: file.name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}

const stamp = () => new Date().toISOString().slice(0, 10);

export async function settingsView(): Promise<HTMLElement> {
  const repo = getRepo();
  const root = h('div', { 'data-view': 'settings' }, h('h1', null, 'Ajustes'));

  // Vehículos
  root.append(h('h2', null, 'Vehículos'));
  const vcard = h('div', { class: 'card' });
  if (!data.vehicles.length) vcard.append(h('p', { class: 'muted' }, 'Aún no hay vehículos.'));
  const ul = h('ul', { class: 'list' });
  for (const v of data.vehicles) {
    ul.append(h('li', null, h('a', { href: `#/vehicle/${v.id}`, 'data-testid': `edit-${v.name}` },
      h('div', { class: 'row' }, h('span', { class: 'title grow' }, v.name), v.active ? null : h('span', { class: 'badge' }, 'Archivado')),
      h('div', { class: 'meta' }, [v.kind === 'moto' ? 'Moto' : 'Auto', v.model].filter(Boolean).join(' · ')))));
  }
  vcard.append(ul, h('a', { class: 'btn btn-block', href: '#/vehicle/new', style: 'margin-top:8px', 'data-testid': 'add-vehicle' }, 'Agregar vehículo'));
  root.append(vcard);

  // Administración de registros
  root.append(
    h('h2', null, 'Administrar registros'),
    h('div', { class: 'card stack' },
      h('p', { class: 'small muted' }, 'Para eliminar un registro que ingresaste por error (vehículo equivocado, dato mal escrito). También puedes corregirlo con Editar.'),
      h('a', { class: 'btn btn-block', href: '#/admin', 'data-testid': 'open-admin' }, `Ver y eliminar registros (${data.fuelups.length + data.maint.length})`)),
  );

  // Respaldo
  root.append(h('h2', null, 'Respaldo y exportación'));
  const status = h('p', { class: 'small muted', 'data-testid': 'backup-status' });
  const importInput = h('input', { type: 'file', accept: 'application/json,.json', 'data-testid': 'import-input' });
  importInput.addEventListener('change', async () => {
    const f = importInput.files?.[0];
    if (!f) return;
    try {
      const res = await importBackup(repo, JSON.parse(await f.text()));
      await reload();
      status.textContent = `Respaldo importado: ${res.added} nuevos, ${res.updated} actualizados, ${res.skipped} sin cambios, ${res.photos} fotos.`;
      toast('Respaldo importado');
    } catch (e) {
      status.textContent = `No se pudo importar: ${(e as Error).message}`;
    } finally {
      importInput.value = '';
    }
  });
  const share = async (file: File, label: string, isBackup = false) => {
    const r = await shareOrDownload(file);
    if (r === 'cancelled') return;
    status.textContent = `${label}: ${r === 'shared' ? 'compartido' : 'descargado'} (${file.name}).`;
    if (isBackup) {
      await repo.patchSettings({ lastBackupAt: new Date().toISOString() });
      await reload();
    }
  };
  root.append(
    h('div', { class: 'card stack' },
      h('p', { class: 'small muted' }, 'La app guarda todo en este teléfono. Haz respaldos de vez en cuando y guárdalos en Archivos o iCloud Drive.'),
      h('p', { class: 'small', 'data-testid': 'last-backup' }, data.settings.lastBackupAt ? `Último respaldo: ${fmtDateTime(data.settings.lastBackupAt)}` : 'Aún no has hecho un respaldo.'),
      h('button', { class: 'btn-primary btn-block', 'data-testid': 'export-full', onclick: async () => {
        const b = await exportBackup(repo, true);
        await share(new File([JSON.stringify(b)], `machina-respaldo-completo-${stamp()}.json`, { type: 'application/json' }), 'Respaldo completo', true);
      } }, 'Respaldo completo (con fotos)'),
      h('button', { class: 'btn-block', 'data-testid': 'export-light', onclick: async () => {
        const b = await exportBackup(repo, false);
        await share(new File([JSON.stringify(b)], `machina-respaldo-${stamp()}.json`, { type: 'application/json' }), 'Respaldo ligero', true);
      } }, 'Respaldo ligero (sin fotos)'),
      h('button', { class: 'btn-block', 'data-testid': 'import-btn', onclick: () => importInput.click() }, 'Importar respaldo'),
      importInput,
      h('button', { class: 'btn-block', 'data-testid': 'export-csv-fuel', onclick: () =>
        share(new File(['﻿' + fuelUpsToCsv(data.fuelups, data.vehicles, allPerFill())], `machina-cargas-${stamp()}.csv`, { type: 'text/csv' }), 'CSV de cargas') }, 'Exportar cargas (CSV)'),
      h('button', { class: 'btn-block', 'data-testid': 'export-csv-maint', onclick: () =>
        share(new File(['﻿' + maintenanceToCsv(data.maint, data.vehicles)], `machina-mantenciones-${stamp()}.csv`, { type: 'text/csv' }), 'CSV de mantenciones') }, 'Exportar mantenciones (CSV)'),
      status,
    ),
  );

  // Almacenamiento
  root.append(h('h2', null, 'Almacenamiento en este teléfono'));
  const storage = h('div', { class: 'card small', 'data-testid': 'storage' }, 'Comprobando…');
  root.append(storage);
  void (async () => {
    const lines: string[] = [];
    try {
      const persisted = await navigator.storage?.persisted?.();
      lines.push(persisted ? 'Protegido contra borrado automático: sí.' : 'Protegido contra borrado automático: no confirmado. Instala la app en la pantalla de inicio y haz respaldos.');
      const est = await navigator.storage?.estimate?.();
      if (est?.usage !== undefined) lines.push(`En uso: ${(est.usage / 1_048_576).toFixed(1)} MB.`);
    } catch { /* sin datos */ }
    storage.replaceChildren(...lines.map((l) => h('p', null, l)));
    if (!lines.length) storage.textContent = 'No disponible en este navegador.';
  })();

  // Lector de odómetro
  const ocrStatus = h('p', { class: 'small', 'data-testid': 'ocr-prep-status' });
  const prep = h('button', { class: 'btn-block', 'data-testid': 'ocr-prep' }, 'Preparar lector para usar sin señal');
  prep.addEventListener('click', async () => {
    prep.setAttribute('disabled', '');
    ocrStatus.textContent = 'Descargando el lector (unos 7 MB)…';
    try {
      const { prepareReader } = await import('../../ocr/reader');
      await prepareReader((p) => { ocrStatus.textContent = `${p.label} ${Math.round(p.ratio * 100)}%`; });
      ocrStatus.textContent = 'Listo: el lector queda guardado en el teléfono y funciona sin conexión.';
    } catch (e) {
      ocrStatus.textContent = `No se pudo descargar: ${(e as Error).message || 'sin conexión'}. Inténtalo con señal.`;
    } finally {
      prep.removeAttribute('disabled');
    }
  });
  root.append(
    h('h2', null, 'Lectura del kilometraje'),
    h('div', { class: 'card stack' },
      h('p', { class: 'small muted' }, 'La lectura de la foto se hace en el teléfono, sin enviar nada a internet. La primera vez descarga el lector; puedes hacerlo ahora, con señal, para no depender de ella en la bomba.'),
      prep, ocrStatus),
  );

  // Notion
  root.append(
    h('h2', null, 'Espejo en Notion'),
    h('div', { class: 'card' }, h('p', null, 'Pendiente (siguiente etapa).'), h('p', { class: 'small muted' }, 'Las tres bases ya existen en tu Notion. La sincronización se conectará cuando esté lista la integración.')),
  );

  // Zona de riesgo
  root.append(
    h('h2', null, 'Zona de riesgo'),
    h('div', { class: 'card' },
      h('button', { class: 'btn-danger btn-block', 'data-testid': 'wipe', onclick: async () => {
        if (!(await confirmDialog('Esto elimina TODOS los registros de este teléfono. ¿Hiciste un respaldo?', 'Borrar todo', true))) return;
        await repo.wipeAll();
        await reload();
        toast('Datos eliminados');
        location.hash = '#/';
      } }, 'Borrar todos los datos')),
    h('p', { class: 'muted small', style: 'text-align:center; margin-top:18px' }, `Machina Log v${APP_VERSION}`),
  );
  return root;
}
