import './styles.css';
import { Repo } from './data/repo';
import { clear, h, icon } from './ui/dom';
import { initState } from './ui/state';
import { revokeObjectUrls } from './ui/photo';
import { homeView } from './ui/views/home';
import { fuelView } from './ui/views/fuel';
import { maintenanceView } from './ui/views/maintenance';
import { historyView } from './ui/views/history';
import { settingsView } from './ui/views/settings';
import { vehicleView } from './ui/views/vehicle';
import { adminView } from './ui/views/admin';

const TABS = [
  { hash: '#/', label: 'Inicio', icon: 'home', match: /^#\/?$/ },
  { hash: '#/fuel', label: 'Combustible', icon: 'fuel', match: /^#\/fuel/ },
  { hash: '#/maint', label: 'Mantención', icon: 'wrench', match: /^#\/maint/ },
  { hash: '#/history', label: 'Historial', icon: 'list', match: /^#\/history/ },
  { hash: '#/settings', label: 'Ajustes', icon: 'gear', match: /^#\/(settings|vehicle|admin)/ },
] as const;

async function route(): Promise<HTMLElement> {
  const hash = location.hash || '#/';
  const [, a, b] = hash.split('/');
  switch (a) {
    case 'fuel': return fuelView(b);
    case 'maint': return maintenanceView(b);
    case 'history': return historyView();
    case 'settings': return settingsView();
    case 'admin': return adminView();
    case 'vehicle': return vehicleView(b === 'new' ? undefined : b);
    default: return homeView();
  }
}

function renderTabs(): void {
  const tabs = document.getElementById('tabs')!;
  clear(tabs);
  const hash = location.hash || '#/';
  for (const t of TABS) {
    const a = h('a', { href: t.hash, 'data-tab': t.label }, icon(t.icon), t.label);
    if (t.match.test(hash)) a.setAttribute('aria-current', 'page');
    tabs.appendChild(a);
  }
}

async function render(): Promise<void> {
  const view = document.getElementById('view')!;
  revokeObjectUrls();
  renderTabs();
  try {
    const el = await route();
    view.replaceChildren(el);
  } catch (e) {
    console.error(e);
    view.replaceChildren(h('div', { class: 'notice bad' }, `Algo salió mal: ${(e as Error).message}`));
  }
  window.scrollTo(0, 0);
}

async function boot(): Promise<void> {
  try {
    const repo = await Repo.open();
    await initState(repo);
    await repo.purgeOrphanPhotos().catch(() => 0);
  } catch (e) {
    document.getElementById('view')!.replaceChildren(
      h('div', { class: 'notice bad' }, `No se pudo abrir el almacenamiento local: ${(e as Error).message}. En modo privado de Safari no funciona.`),
    );
    return;
  }
  window.addEventListener('hashchange', () => void render());
  await render();
  // Pide protección contra el borrado automático de datos del navegador (no siempre la concede).
  void navigator.storage?.persist?.();
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* sin soporte o sin HTTPS */ });
  }
}

void boot();
