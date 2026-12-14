// Prueba de punta a punta sobre el build de producción, emulando un iPhone 14 Pro Max (viewport/UA).
// Uso: npm run build && npm run e2e   (SHOTS=/ruta/para/capturas opcional)
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'dist');
const SHOTS = process.env.SHOTS;
if (SHOTS) await mkdir(SHOTS, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.map': 'application/json' };
const server = createServer(async (req, res) => {
  try {
    let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (p.endsWith('/')) p += 'index.html';
    const body = await readFile(join(root, p));
    res.writeHead(200, { 'content-type': MIME[extname(p)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('no'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 430, height: 932 }, deviceScaleFactor: SHOTS ? 2 : 1, isMobile: true, hasTouch: true, locale: 'es-CL',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  permissions: ['geolocation'], geolocation: { latitude: -33.45, longitude: -70.66 }, acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
// Tesseract escribe avisos informativos ("Estimating resolution as…") por stderr; no son errores.
page.on('console', (m) => { if (m.type() === 'error' && !/^Estimating resolution as \d+$/.test(m.text())) errors.push(`console.error: ${m.text()}`); });

let step = 0;
const log = (m) => console.log(`  ✓ ${m}`);
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${String(++step).padStart(2, '0')}-${name}.png`), fullPage: true }); };
const text = () => page.locator('#view').innerText();
const tid = (id) => page.locator(`[data-testid="${id}"]`);

// JPEG sintético (no es una foto real de ningún tablero)
const jpeg = Buffer.from(await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 3000; c.height = 2000;
  const x = c.getContext('2d'); x.fillStyle = '#222'; x.fillRect(0, 0, 3000, 2000); x.fillStyle = '#eee'; x.font = '200px sans-serif'; x.textAlign = 'center'; x.fillText('18151', 1500, 1090);
  return c.toDataURL('image/jpeg', 0.95).split(',')[1];
}).catch(() => ''), 'base64');

await page.goto(BASE);
await page.waitForSelector('[data-view="home"]');

async function fillFuel({ vehicle, km, liters, amount, full = true, currency, country, fx, actual, ack, photo = true }) {
  await page.goto(BASE + '#/fuel');
  await page.waitForSelector('[data-view="fuel"]');
  if (vehicle) await page.locator(`[data-view="fuel"] .chips[aria-label="Vehículo"] button[data-value]`, { hasText: vehicle }).first().click();
  if (photo && jpeg.length) {
    await tid('dash-input').setInputFiles({ name: 'tablero.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await tid('ocr-cancel').click(); // el lector se abre solo al tomar la foto; aquí se omite
  }
  if (country) await page.locator('.chips[aria-label="País"] button', { hasText: country }).click();
  if (currency) await tid('currency').selectOption(currency);
  await tid('odo').fill(String(km));
  await tid('liters').fill(String(liters));
  await tid('amount').fill(String(amount));
  if (fx !== undefined) await tid('fx').fill(String(fx));
  if (actual !== undefined) await tid('actual-clp').fill(String(actual));
  if (!full) await tid('full').uncheck();
  if (ack) await tid('ack-odo').check();
}

console.log('1. Vehículos');
assert.match(await text(), /Empecemos agregando/);
await shot('onboarding');
for (const [name, kind] of [['Auto', 'auto'], ['Moto A', 'moto'], ['Moto B', 'moto']]) {
  await page.goto(BASE + '#/vehicle/new');
  await tid('v-name').fill(name);
  await page.locator(`.chips[aria-label="Tipo"] button[data-value="${kind}"]`).click();
  await tid('v-save').click();
  await page.waitForSelector('[data-view="home"], [data-view="settings"]');
}
await page.goto(BASE + '#/vehicle/new');
await tid('v-name').fill('moto a');
await tid('v-save').click();
assert.match(await text(), /Ya existe un vehículo/);
log('3 vehículos creados; nombre duplicado rechazado');
await page.goto(BASE + '#/fuel');
assert.equal(await tid('dash-gallery').count(), 1);
assert.equal(await tid('dash-input').getAttribute('capture'), 'environment');

console.log('2. Cargas y rendimiento');
await fillFuel({ vehicle: 'Auto', km: '84.210', liters: '40', amount: '52000' });
await tid('save').click(); await page.waitForSelector('[data-view="home"]');
await fillFuel({ vehicle: 'Moto A', km: 18151, liters: '10,5', amount: '13650' });
await shot('fuel-form-filled');
await tid('save').click(); await page.waitForSelector('[data-view="home"]');
let t = await text();
assert.match(t, /18\.151 km/);
assert.match(t, /84\.210 km/);
log('primeras cargas guardadas; el kilometraje aparece formateado');

await fillFuel({ vehicle: 'Moto A', km: 18400, liters: '8,2', amount: '11000' });
assert.match(await tid('summary').innerText(), /30,4 km\/L/); // 249 km / 8,2 L
await tid('save').click(); await page.waitForSelector('[data-view="home"]');
t = await text();
assert.match(t, /30,4 km\/L/);
log('rendimiento 30,4 km/L calculado (249 km / 8,2 L), visible en la vista previa y en Inicio');

console.log('3. Coherencia de kilometraje y sugerencia de vehículo');
await page.goto(BASE + '#/fuel');
await page.locator('.chips[aria-label="Vehículo"] button', { hasText: 'Auto' }).click();
await tid('odo').fill('18.500');
await tid('vehicle-hint').waitFor({ state: 'visible' });
assert.match(await tid('vehicle-hint').innerText(), /Moto A/);
await tid('switch-vehicle').click();
assert.equal(await page.locator('.chips[aria-label="Vehículo"] button[aria-pressed="true"]').innerText(), 'Moto A');
log('al teclear 18.500 con "Auto" seleccionado, sugiere Moto A y cambia con un toque');

await page.goto(BASE + '#/fuel');
await page.locator('.chips[aria-label="Vehículo"] button', { hasText: 'Moto A' }).click();
await tid('odo').fill('30000');
await tid('odo-warning').waitFor({ state: 'visible' });
assert.match(await tid('odo-warning').innerText(), /11\.600 km más que el registro anterior/);
await tid('odo').fill('18400,5'); // decimal: se interpreta como 18.401, no 184.005 (que dispararía el aviso de salto)
await page.waitForFunction(() => !document.querySelector('[data-testid="odo-warning"]'));
log('un salto de +11.600 km pide confirmar; "18400,5" se lee como 18.401 y no como 184.005');

await fillFuel({ vehicle: 'Moto A', km: 18000, liters: 5, amount: 6000, photo: false });
await tid('save').click();
assert.match(await tid('error').innerText(), /Revisa el kilometraje/);
assert.match(await tid('odo-warning').innerText(), /menor que el registro anterior/);
await shot('odometer-warning');
await tid('ack-odo').check();
await tid('save').click(); await page.waitForSelector('[data-view="home"]');
log('un kilometraje menor se bloquea hasta confirmar explícitamente');

console.log('4. Argentina: moneda, tipo de cambio y GPS simulado');
await page.route('https://overpass-api.de/**', async (route) => {
  const q = new URLSearchParams(route.request().postData() ?? '').get('data') ?? '';
  const body = q.includes('is_in')
    ? { elements: [{ type: 'area', tags: { 'ISO3166-1': 'AR', admin_level: '2' } }] }
    : { elements: [{ type: 'node', lat: -33.45002, lon: -70.66002, tags: { amenity: 'fuel', name: 'YPF Ruta 7' } }, { type: 'way', center: { lat: -33.4503, lon: -70.6604 }, tags: { amenity: 'fuel', brand: 'Shell' } }] };
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
});
await page.goto(BASE + '#/fuel');
await page.locator('.chips[aria-label="Vehículo"] button', { hasText: 'Moto B' }).click();
await tid('use-gps').click();
await page.waitForFunction(() => document.querySelector('[data-testid="gps-status"]')?.textContent?.includes('YPF'));
assert.equal(await tid('station').inputValue(), 'YPF Ruta 7');
assert.equal(await tid('currency').inputValue(), 'ARS');
assert.equal(await page.locator('.chips[aria-label="País"] button[aria-pressed="true"]').innerText(), 'Argentina');
log('GPS simulado: detecta estación, país Argentina y moneda ARS');
await tid('odo').fill('5300');
await tid('liters').fill('12');
await tid('amount').fill('30000');
await tid('fx').fill('0,65');
assert.match(await tid('clp-preview').innerText(), /≈ \$19\.500 CLP/);
await shot('argentina-form');
await tid('save').click(); await page.waitForSelector('[data-view="home"]');
await page.goto(BASE + '#/history');
t = await text();
assert.match(t, /30\.000 ARS/);
assert.match(t, /\$19\.500/);
log('monto en ARS convertido a $19.500 CLP y mostrado en el historial');

await page.goto(BASE + '#/fuel');
await page.locator('.chips[aria-label="Vehículo"] button', { hasText: 'Moto B' }).click();
await page.locator('.chips[aria-label="País"] button', { hasText: 'Argentina' }).click();
assert.equal(await tid('fx').inputValue(), '0,65'); // recuerda el último tipo de cambio
await tid('odo').fill('5600'); await tid('liters').fill('10'); await tid('amount').fill('25000'); await tid('actual-clp').fill('17000');
await tid('save').click(); await page.waitForSelector('[data-view="home"]');
await page.goto(BASE + '#/history');
assert.match(await text(), /\$17\.000/);
log('recuerda el tipo de cambio; el monto realmente cobrado ($17.000) manda sobre la conversión');

console.log('5. Mantención y avisos');
await page.goto(BASE + '#/maint');
await page.locator('.chips[aria-label="Vehículo"] button', { hasText: 'Moto A' }).click();
await tid('m-odo').fill('18400');
await page.locator('.chips[aria-label="Tipo de trabajo"] button', { hasText: 'Cambio de aceite' }).click();
await tid('m-cost').fill('45.000');
await tid('m-workshop').fill('Taller Centro');
await tid('m-next-km').fill('18900');
await shot('maintenance-form');
await tid('m-save').click(); await page.waitForSelector('[data-view="home"]');
t = await text();
assert.match(t, /Mantenciones por atender/i);
assert.match(t, /Cambio de aceite/);
assert.match(t, /Pronto/);
await shot('home-with-due');
log('mantención guardada; aviso "Pronto" porque faltan 500 km');

console.log('6. Historial, edición y eliminación');
await page.goto(BASE + '#/history');
await shot('history');
const rowsBefore = await page.locator('[data-testid="history-list"] li').count();
await page.locator('[data-testid="history-list"] a[data-kind="maint"]').first().click();
await page.waitForSelector('[data-view="maint"]');
assert.equal(await tid('m-workshop').inputValue(), 'Taller Centro');
await tid('m-delete').click();
await page.locator('.overlay [data-confirm]').click();
await page.waitForSelector('[data-view="history"]');
assert.equal(await page.locator('[data-testid="history-list"] li').count(), rowsBefore - 1);
log('editar abre el registro con sus datos; eliminar pide confirmación y lo quita');

console.log('7. Respaldo, CSV y restauración');
await page.goto(BASE + '#/');
assert.ok(await tid('backup-reminder').isVisible(), 'debe recordar el respaldo con 5+ registros');
await page.goto(BASE + '#/settings');
assert.match(await tid('last-backup').innerText(), /Aún no has hecho un respaldo/);
const dl = async (id) => { const [d] = await Promise.all([page.waitForEvent('download'), tid(id).click()]); return [d.suggestedFilename(), await readFile(await d.path(), 'utf8')]; };
const [csvName, csv] = await dl('export-csv-fuel');
assert.match(csvName, /^machina-cargas-.*\.csv$/);
assert.ok(csv.startsWith('﻿fecha,vehiculo'));
assert.match(csv, /Moto A,18151/);
assert.match(csv, /ARS/);
const [bkName, bk] = await dl('export-full');
const backup = JSON.parse(bk);
assert.equal(backup.app, 'machina-log');
assert.ok(backup.fuelups.length >= 6);
if (jpeg.length) assert.ok(backup.photos.length >= 1);
// La marca de "último respaldo" se guarda justo después de iniciar la descarga: se espera a que termine.
await page.waitForTimeout(600);
await page.goto(BASE + '#/');
assert.equal(await page.locator('[data-testid="backup-reminder"]').count(), 0);
await page.goto(BASE + '#/settings');
log('el recordatorio de respaldo aparece y desaparece al respaldar');
log(`CSV (${csvName}) y respaldo completo (${backup.fuelups.length} cargas, ${backup.photos?.length ?? 0} fotos) descargados`);

await tid('wipe').click(); await page.locator('.overlay [data-confirm]').click();
await page.waitForSelector('[data-view="home"]');
assert.match(await text(), /Empecemos agregando/);
await page.goto(BASE + '#/settings');
await tid('import-input').setInputFiles({ name: bkName, mimeType: 'application/json', buffer: Buffer.from(bk) });
await page.waitForFunction(() => document.querySelector('[data-testid="backup-status"]')?.textContent?.includes('importado'));
await page.goto(BASE + '#/');
t = await text();
assert.match(t, /18\.400 km/);
assert.match(t, /84\.210 km/);
log('tras borrar todo, la restauración recupera vehículos, cargas y kilometrajes');
await shot('settings');

console.log('8. Persistencia y modo sin conexión');
await page.reload();
await page.waitForSelector('[data-view="home"]');
assert.match(await text(), /18\.400 km/);
await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload(); // ya controlada por el service worker
await page.waitForFunction(() => !!navigator.serviceWorker.controller);
await context.setOffline(true);
await page.reload();
await page.waitForSelector('[data-view="home"]');
assert.match(await text(), /18\.400 km/);
await page.goto(BASE + '#/history');
assert.match(await text(), /Moto A/);
await context.setOffline(false);
log('los datos sobreviven a recargar y la app abre sin conexión (service worker)');


console.log('9. Lectura del odómetro con marco guía (OCR local)');
const pickFrame = async () => { const b = await tid('ocr-frame').boundingBox(); return b; };
const dragFrame = async (dx, dy) => {
  const b = await pickFrame();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2); await page.mouse.move(x + dx, y + dy); await page.mouse.up();
};
const openReader = async (vehicle) => {
  await page.goto(BASE + '#/fuel');
  await page.waitForSelector('[data-view="fuel"]');
  await page.locator('[data-view="fuel"] .chips[aria-label="Vehículo"] button[data-value]', { hasText: vehicle }).first().click();
  await tid('dash-input').setInputFiles({ name: 'tablero.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await tid('ocr-dialog').waitFor();
};
const readNow = async () => { await tid('ocr-read').click(); await page.waitForSelector('[data-testid="ocr-result"]:not([hidden])', { timeout: 120_000 }); };

await openReader('Moto A');
assert.ok(await tid('ocr-frame').isVisible());
await shot('ocr-frame');
const f0 = await pickFrame();
await dragFrame(8, 4); // mover el marco con el dedo
const f1 = await pickFrame();
assert.ok(Math.abs(f1.x - f0.x - 8) < 3 && Math.abs(f1.y - f0.y - 4) < 3, 'el marco sigue al dedo');
await readNow();
assert.equal(await tid('ocr-km').inputValue(), '18151');
await shot('ocr-result');
assert.match(await tid('ocr-level').innerText(), /18\.151 km/);
log('el marco se arrastra y la lectura devuelve 18.151 (imagen sintética)');
await tid('ocr-use').click();
assert.equal(await tid('odo').inputValue(), '18151');
await tid('odo').fill('18500'); // evita el aviso de km menor al anterior
await tid('liters').fill('9'); await tid('amount').fill('11000');
await tid('save').click(); await page.waitForSelector('[data-view="home"]');

await openReader('Moto A');
const f2 = await pickFrame();
assert.ok(Math.abs(f2.x - f1.x) < 4 && Math.abs(f2.y - f1.y) < 4, 'el marco queda recordado para el vehículo');
log('el marco se recuerda por vehículo');

await dragFrame(-f2.x + 4, -f2.y + 4); // a una zona sin números
await tid('ocr-read').click();
await page.waitForSelector('[data-testid="ocr-none"]', { timeout: 120_000 });
log('en una zona sin números dice que no pudo leer (no inventa un valor)');
await tid('ocr-adjust').click();
await tid('ocr-cancel').click();
assert.equal(await tid('odo').inputValue(), '', 'cancelar deja el kilometraje para escribir a mano');

await openReader('Moto A');
await context.setOffline(true);
await readNow();
assert.equal(await tid('ocr-km').inputValue(), '18151');
await context.setOffline(false);
log('la lectura funciona sin conexión (motor y modelo en caché del service worker)');

await tid('ocr-auto-off').check();
await tid('ocr-use').click();
await tid('odo').fill('18600'); await tid('liters').fill('9'); await tid('amount').fill('11000');
await tid('save').click(); await page.waitForSelector('[data-view="home"]');
await page.goto(BASE + '#/fuel');
await page.locator('[data-view="fuel"] .chips[aria-label="Vehículo"] button[data-value]', { hasText: 'Moto A' }).first().click();
await tid('dash-input').setInputFiles({ name: 'tablero.jpg', mimeType: 'image/jpeg', buffer: jpeg });
await page.waitForTimeout(500);
assert.equal(await tid('ocr-dialog').count(), 0, 'con "no abrir automáticamente" no se abre solo');
await tid('dash-read').click();
await tid('ocr-dialog').waitFor();
await tid('ocr-cancel').click();
log('"no abrir automáticamente" se respeta y el botón "Leer kilometraje" sigue disponible');

console.log('10. Administrar registros y vehículo sin patente');
await page.goto(BASE + '#/vehicle/new');
assert.equal(await tid('v-plate').count(), 0, 'ya no existe el campo de patente');
await page.goto(BASE + '#/settings');
await tid('open-admin').click();
await page.waitForSelector('[data-view="admin"]');
await shot('admin');
const adminRows = page.locator('[data-testid="admin-list"] li');
const nBefore = await adminRows.count();
assert.ok(nBefore >= 5);
const firstText = await adminRows.first().innerText();
await adminRows.first().locator('[data-testid="admin-delete"]').click();
assert.match(await page.locator('.overlay .sheet').innerText(), /¿Eliminar este registro\?/);
await page.locator('.overlay button', { hasText: 'Cancelar' }).click();
assert.equal(await adminRows.count(), nBefore, 'cancelar no elimina');
await adminRows.first().locator('[data-testid="admin-delete"]').click();
await page.locator('.overlay [data-confirm]').click();
await page.waitForFunction((n) => document.querySelectorAll('[data-testid="admin-list"] li').length === n - 1, nBefore);
assert.notEqual(await adminRows.first().innerText(), firstText, 'se eliminó justo el registro elegido');
await page.goto(BASE + '#/history');
assert.equal(await page.locator('[data-testid="history-list"] li').count(), nBefore - 1);
log('en Administrar registros se elimina un registro puntual (con confirmación) y desaparece del historial');

await page.goto(BASE + '#/settings');
await tid('ocr-prep').click();
await page.waitForFunction(() => document.querySelector('[data-testid="ocr-prep-status"]')?.textContent?.startsWith('Listo'), null, { timeout: 120_000 });
log('"Preparar lector" descarga el motor y confirma que queda disponible sin señal');

assert.deepEqual(errors, [], `errores en consola:\n${errors.join('\n')}`);
log('sin errores de consola ni excepciones');

await browser.close();
server.close();
console.log('\nE2E OK');
