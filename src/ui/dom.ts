export type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown> | null | undefined;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Props,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

export function append(el: Node, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/**
 * Redibuja un contenedor solo si cambió su contenido (identificado por `key`; null = vacío).
 * Evita destruir un botón en pleno toque cuando un campo pierde el foco y dispara un recálculo.
 */
export function renderKeyed(box: HTMLElement, key: string | null, build: () => Node[]): void {
  const k = key ?? '';
  if (box.dataset['key'] === k) return;
  box.dataset['key'] = k;
  box.replaceChildren(...(key === null ? [] : build()));
  box.hidden = key === null;
}

export function clear(el: Node): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

let toastTimer: number | undefined;
export function toast(message: string, ms = 2600): void {
  document.getElementById('toast')?.remove();
  const t = h('div', { id: 'toast', role: 'status' }, message);
  document.body.appendChild(t);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), ms);
}

export function confirmDialog(message: string, confirmLabel = 'Aceptar', danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    const close = (v: boolean) => {
      overlay.remove();
      resolve(v);
    };
    const overlay = h(
      'div',
      { class: 'overlay', role: 'dialog', 'aria-modal': 'true' },
      h(
        'div',
        { class: 'sheet' },
        h('p', null, message),
        h(
          'div',
          { class: 'row' },
          h('button', { onclick: () => close(false) }, 'Cancelar'),
          h('button', { class: danger ? 'btn-danger' : 'btn-primary', 'data-confirm': '1', onclick: () => close(true) }, confirmLabel),
        ),
      ),
    );
    document.body.appendChild(overlay);
  });
}

/** Grupo de botones tipo "chip" de selección única. */
export interface ChipGroup<T extends string> {
  el: HTMLElement;
  get(): T | undefined;
  set(v: T | undefined): void;
}
export function chipGroup<T extends string>(
  options: { value: T; label: string }[],
  initial: T | undefined,
  onChange?: (v: T) => void,
  label?: string,
): ChipGroup<T> {
  let current = initial;
  const el = h('div', { class: 'chips', role: 'group', 'aria-label': label });
  const buttons = options.map((o) =>
    h(
      'button',
      {
        type: 'button',
        class: 'chip',
        'data-value': o.value,
        'aria-pressed': String(o.value === current),
        onclick: () => {
          current = o.value;
          sync();
          onChange?.(o.value);
        },
      },
      o.label,
    ),
  );
  const sync = () => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset['value'] === current)));
  buttons.forEach((b) => el.appendChild(b));
  return {
    el,
    get: () => current,
    set: (v) => {
      current = v;
      sync();
    },
  };
}

export function field(label: string, input: Node, hint?: Child): HTMLElement {
  return h('label', { class: 'field' }, h('span', { class: 'label' }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}

const ICONS: Record<string, string> = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  fuel: '<path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16"/><path d="M3 21h14"/><path d="M15 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/><path d="M7 8h6"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="4"/>',
};
export function icon(name: keyof typeof ICONS): SVGElement {
  const span = document.createElement('span');
  span.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  return span.firstElementChild as SVGElement;
}
