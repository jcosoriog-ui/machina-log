import { h } from './dom';
import { objectUrl } from './photo';
import { clampRoi, type Roi } from '../ocr/image';
import { formatKm, parseKm } from '../domain/numbers';

export interface ReaderOptions {
  photo: Blob;
  /** Marco recordado de este vehículo (si lo hay). */
  roi?: Roi;
  lastKm?: number;
  vehicleName?: string;
}

export interface ReaderResult {
  km: number;
  roi: Roi;
  /** El usuario pidió no abrir el lector automáticamente para este vehículo. */
  disableAuto: boolean;
}

export const DEFAULT_ROI: Roi = { x: 0.3, y: 0.45, w: 0.4, h: 0.12 };

type Corner = 'nw' | 'ne' | 'sw' | 'se';

/**
 * Pantalla completa con la foto y un marco ajustable: el usuario lo coloca sobre los dígitos del odómetro
 * (no del trip) y la app lee solo esa zona. Devuelve null si se cancela / se prefiere escribir a mano.
 */
export function openOdometerReader(opts: ReaderOptions): Promise<ReaderResult | null> {
  return new Promise((resolve) => {
    let roi = clampRoi(opts.roi ?? DEFAULT_ROI);
    let busy = false;
    let closed = false;

    const img = h('img', { src: objectUrl(opts.photo), alt: 'Foto del tablero', draggable: 'false' });
    const frame = h('div', { class: 'ocr-frame', 'data-testid': 'ocr-frame' },
      ...(['nw', 'ne', 'sw', 'se'] as Corner[]).map((c) => h('span', { class: `ocr-handle ${c}`, 'data-corner': c })),
    );
    const inner = h('div', { class: 'ocr-stage-inner' }, img, frame);
    const stage = h('div', { class: 'ocr-stage' }, inner);

    const status = h('div', { class: 'ocr-status', 'data-testid': 'ocr-status', role: 'status' });
    const bar = h('div', { class: 'ocr-bar', hidden: true }, h('i'));
    const result = h('div', { class: 'ocr-result', hidden: true, 'data-testid': 'ocr-result' });
    const kmInput = h('input', { type: 'text', inputmode: 'numeric', class: 'big', autocomplete: 'off', 'data-testid': 'ocr-km' });
    const autoOff = h('input', { type: 'checkbox', 'data-testid': 'ocr-auto-off' });
    const readBtn = h('button', { type: 'button', class: 'btn-primary', 'data-testid': 'ocr-read' }, 'Leer kilometraje');
    const useBtn = h('button', { type: 'button', class: 'btn-primary', 'data-testid': 'ocr-use' }, 'Usar este valor');
    const adjustBtn = h('button', { type: 'button', 'data-testid': 'ocr-adjust' }, 'Ajustar marco');
    const cancelBtn = h('button', { type: 'button', 'data-testid': 'ocr-cancel' }, 'Escribir a mano');
    const framePanel = h('div', { class: 'row' }, cancelBtn, readBtn);
    const resultPanel = h('div', { class: 'row', hidden: true }, adjustBtn, useBtn);

    const root = h('div', { class: 'ocr', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Leer kilometraje', 'data-testid': 'ocr-dialog' },
      h('div', { class: 'ocr-head' },
        h('b', null, opts.vehicleName ? `Kilometraje · ${opts.vehicleName}` : 'Kilometraje'),
        h('div', { class: 'muted small' }, 'Encuadra solo los dígitos del odómetro (ODO), no el parcial (TRIP).'),
      ),
      stage,
      h('div', { class: 'ocr-foot' }, status, bar, result, framePanel, resultPanel,
        h('label', { class: 'ocr-auto small muted' }, autoOff, opts.vehicleName ? `No abrir esto automáticamente con ${opts.vehicleName}` : 'No abrir esto automáticamente')),
    );

    const close = (v: ReaderResult | null) => {
      if (closed) return;
      closed = true;
      window.removeEventListener('keydown', onKey);
      root.remove();
      document.body.classList.remove('no-scroll');
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) close(null); };
    window.addEventListener('keydown', onKey);

    function paint() {
      frame.style.left = `${roi.x * 100}%`;
      frame.style.top = `${roi.y * 100}%`;
      frame.style.width = `${roi.w * 100}%`;
      frame.style.height = `${roi.h * 100}%`;
    }
    paint();

    // ---- arrastrar / redimensionar con el dedo ----
    frame.addEventListener('pointerdown', (e) => {
      if (busy) return;
      e.preventDefault();
      const corner = (e.target as HTMLElement).dataset['corner'] as Corner | undefined;
      const box = inner.getBoundingClientRect();
      const start = { ...roi };
      const x0 = e.clientX, y0 = e.clientY;
      frame.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const dx = (ev.clientX - x0) / box.width, dy = (ev.clientY - y0) / box.height;
        let { x, y, w, h: hh } = start;
        const MIN = 0.04;
        if (!corner) { x = start.x + dx; y = start.y + dy; }
        else {
          if (corner.includes('w')) { const nx = Math.min(start.x + start.w - MIN, Math.max(0, start.x + dx)); w = start.x + start.w - nx; x = nx; }
          else w = Math.max(MIN, Math.min(1 - start.x, start.w + dx));
          if (corner.includes('n')) { const ny = Math.min(start.y + start.h - MIN, Math.max(0, start.y + dy)); hh = start.y + start.h - ny; y = ny; }
          else hh = Math.max(MIN, Math.min(1 - start.y, start.h + dy));
        }
        roi = clampRoi({ x, y, w, h: hh });
        paint();
      };
      const up = () => {
        frame.removeEventListener('pointermove', move);
        frame.removeEventListener('pointerup', up);
        frame.removeEventListener('pointercancel', up);
      };
      frame.addEventListener('pointermove', move);
      frame.addEventListener('pointerup', up);
      frame.addEventListener('pointercancel', up);
    });

    // ---- acciones ----
    const showFrameMode = (msg = '') => {
      result.hidden = true;
      resultPanel.hidden = true;
      framePanel.hidden = false;
      bar.hidden = true;
      frame.hidden = false;
      status.textContent = msg;
    };

    cancelBtn.addEventListener('click', () => { if (!busy) close(null); });
    adjustBtn.addEventListener('click', () => showFrameMode());
    useBtn.addEventListener('click', () => {
      const km = parseKm(kmInput.value);
      if (km === undefined || km <= 0) { status.textContent = 'Escribe un kilometraje válido.'; return; }
      close({ km, roi, disableAuto: autoOff.checked });
    });

    readBtn.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      readBtn.setAttribute('disabled', '');
      cancelBtn.setAttribute('disabled', '');
      bar.hidden = false;
      status.textContent = 'Preparando el lector…';
      const fill = bar.firstElementChild as HTMLElement;
      try {
        // El motor de OCR es pesado: se carga solo cuando se usa por primera vez.
        const { readOdometer } = await import('../ocr/reader');
        const r = await readOdometer(opts.photo, roi, {
          lastKm: opts.lastKm,
          onProgress: (p) => {
            status.textContent = p.label;
            fill.style.width = `${Math.round(p.ratio * 100)}%`;
          },
        });
        if (closed) return;
        frame.hidden = true;
        framePanel.hidden = true;
        resultPanel.hidden = false;
        result.hidden = false;
        bar.hidden = true;
        result.replaceChildren();
        if (r.guess) {
          const g = r.guess;
          kmInput.value = String(g.km);
          const msg = g.level === 'alta'
            ? `Leí ${formatKm(g.km)} (${g.votes} de ${g.total} lecturas coinciden). Compáralo con el tablero.`
            : `Leí ${formatKm(g.km)}, pero con poca seguridad (${g.votes} de ${g.total} lecturas). Revisa cada dígito.`;
          status.textContent = '';
          result.append(
            h('div', { class: g.level === 'alta' ? 'notice info' : 'notice warn', 'data-testid': 'ocr-level' }, msg),
            ...(g.sawTripLike ? [h('div', { class: 'notice warn' }, 'Ojo: también vi un número con decimales; puede que el marco incluya el parcial (TRIP).')] : []),
            h('label', { class: 'field' }, h('span', { class: 'label' }, 'Kilometraje (puedes corregirlo)'), h('div', { class: 'unit-wrap' }, kmInput, h('span', { class: 'unit' }, 'km'))),
          );
        } else {
          kmInput.value = '';
          status.textContent = '';
          result.append(
            h('div', { class: 'notice warn', 'data-testid': 'ocr-none' }, 'No pude leer números en ese recuadro. Ajusta el marco (solo los dígitos, bien centrados) o escríbelo a mano.'),
            h('label', { class: 'field' }, h('span', { class: 'label' }, 'Kilometraje (a mano)'), h('div', { class: 'unit-wrap' }, kmInput, h('span', { class: 'unit' }, 'km'))),
          );
        }
      } catch (e) {
        if (closed) return;
        showFrameMode(`No se pudo leer: ${(e as Error).message || 'error desconocido'}. Revisa la conexión (la primera vez se descarga el lector, unos 7 MB) o escríbelo a mano.`);
      } finally {
        busy = false;
        readBtn.removeAttribute('disabled');
        cancelBtn.removeAttribute('disabled');
      }
    });

    document.body.classList.add('no-scroll');
    document.body.appendChild(root);
  });
}
