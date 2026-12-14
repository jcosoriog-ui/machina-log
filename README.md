# Machina Log

Bitácora personal de **kilometraje, combustible y mantenciones** para iPhone, pensada para 2 motos y 1 auto
que cargan en Chile y Argentina. Es una PWA (web app instalable desde Safari), gratuita de alojar y sin cuenta de Apple de pago.

> Estado: **primera versión (0.1.0)**. Probada con navegador emulado; **aún no probada en un iPhone real**.
> Falta el OCR del kilometraje y el espejo en Notion (ver "Pendiente").

## Qué hace hoy

- **Cargas de combustible**: foto del tablero (evidencia), vehículo con un toque, kilometraje, litros, monto, país/moneda,
  estación (con GPS opcional y búsqueda en OpenStreetMap), foto del surtidor o boleta, notas.
- **Rendimiento en km/L "lleno a lleno"**: suma las cargas parciales intermedias, permite marcar "no registré la carga anterior"
  y el promedio global es km totales / litros totales (no promedio de promedios).
- **Otras monedas**: guarda monto original, moneda, tipo de cambio (CLP por unidad) y monto en CLP.
  Si tu tarjeta cobró otro valor, el monto realmente cobrado manda sobre la conversión.
- **Controles de kilometraje**: avisa si es menor que el registro anterior, si es mayor que uno posterior o si el salto es de
  más de 5.000 km; sugiere otro vehículo si el kilometraje encaja mejor con él.
- **Mantenciones**: tipo, costo, taller, notas, foto de factura y próxima mantención por km o fecha, con aviso en Inicio.
- **Historial** filtrable por vehículo, con totales; edición y eliminación de registros.
- **Respaldo y exportación**: JSON completo (con fotos) o ligero, CSV de cargas y de mantenciones, restauración, recordatorio de respaldo.
- **Funciona sin conexión** (service worker) y guarda todo localmente (IndexedDB).

## Decisiones de diseño

| Decisión | Motivo |
|---|---|
| PWA en vez de app nativa | Sin pago a Apple, sin reinstalar cada 7 días, se puede construir y probar sin Mac. |
| Todo local (IndexedDB), sin backend | Costo cero y funciona sin señal. El riesgo es que Safari borre datos: por eso hay respaldo y recordatorio. |
| Entrada de números propia (`parseDecimal`, `parseKm`, `parseInteger`) | El teclado de iOS entrega coma o punto según la región; "18.151" son miles y "18151,5" un decimal. |
| Borrado lógico (`deletedAt`) | Permite propagar eliminaciones al espejo de Notion. "Borrar todos los datos" sí es físico. |
| OCR **no** incluido aún | Una prueba con una foto real mostró que Tesseract genérico no lee estos tableros de segmentos con cursiva. Ver "Pendiente". |
| Tipo de cambio manual | No se verificó qué API cubre el peso argentino con fecha; se recuerda el último valor usado por moneda. |

## Estructura

```
src/domain   Lógica pura y probada: rendimiento, dinero, números, vehículos, mantenciones, CSV, lugar (Overpass)
src/data     IndexedDB (db.ts), repositorio (repo.ts), respaldo/restauración (backup.ts)
src/ui       Pantallas (views/), componentes (dom.ts, photo.ts), estado y estilos
public       manifest, service worker, íconos
tests/unit   Vitest (lógica y repositorio con fake-indexeddb)
tests/e2e    Playwright sobre el build, emulando un iPhone 14 Pro Max
```

## Comandos

```bash
npm install
npm run dev          # desarrollo
npm run build        # typecheck + build en dist/
npm test             # pruebas unitarias
npm run e2e          # prueba de punta a punta (requiere haber hecho build; SHOTS=/ruta guarda capturas)
```

## Publicar y probar en el iPhone

El build en `dist/` es estático y usa rutas relativas, así que sirve en cualquier subruta.
**Necesita HTTPS**: Safari exige contexto seguro para geolocalización y service worker.
En el iPhone: abrir la URL en Safari → Compartir → "Agregar a inicio". Instalada, la app tiene más protección contra el borrado automático de datos.

## Pendiente

1. **Lectura del kilometraje por foto.** Probar lectura por plantillas por vehículo (la fuente de cada tablero es fija) con fotos reales de los tres vehículos.
2. **Espejo en Notion** (una vía, app → Notion). Las tres bases ya existen; falta una función serverless que guarde el token y la cola de sincronización. Los registros ya llevan `id`, `updatedAt`, `deletedAt` y `notionPageId`.
3. **Tipo de cambio automático**, una vez verificada la fuente (Banco Central de Chile u otra) y su cobertura del peso argentino.
4. **Prueba en iPhone real**: cámara, ubicación, persistencia de datos y comportamiento como app instalada en iOS 27.
5. Detección de estación y país con OpenStreetMap: probada solo con respuestas simuladas, no contra el servicio real.


## Publicación en GitHub Pages

El flujo `.github/workflows/pages.yml` construye y publica `dist/` al actualizarse `main`. Pasos, una sola vez:

1. GitHub Pages en el plan Free solo funciona con repositorios **públicos** (documentación de GitHub); el código no contiene datos personales ni fotos, pero el historial de commits muestra el correo de los autores.
2. Settings → Pages → *Build and deployment* → Source: **GitHub Actions**.
3. Integrar la rama de trabajo en `main` (la app queda en `https://<usuario>.github.io/machina-log/`).
4. En el iPhone: abrir esa dirección en Safari → Compartir → *Añadir a pantalla de inicio*.
