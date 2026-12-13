import { h, icon } from './dom';
import type { Repo } from '../data/repo';

/**
 * Reduce la foto para que ocupe poco (límite de 5 MiB por archivo en Notion Free y
 * cuota de almacenamiento del navegador). Si algo falla, se conserva el original:
 * nunca se pierde la foto por no poder comprimirla.
 */
export async function compressImage(file: Blob, maxSide = 1280, quality = 0.72): Promise<Blob> {
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const hgt = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = hgt;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.drawImage(img, 0, 0, w, hgt);
      const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
      if (!out || out.size === 0) return file;
      return out.size < file.size ? out : file;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return file;
  }
}

const liveUrls: string[] = [];
export function objectUrl(blob: Blob): string {
  const u = URL.createObjectURL(blob);
  liveUrls.push(u);
  return u;
}
export function revokeObjectUrls(): void {
  while (liveUrls.length) URL.revokeObjectURL(liveUrls.pop()!);
}

export interface PhotoField {
  el: HTMLElement;
  /** Guarda lo pendiente y devuelve el id final (o undefined si no hay foto). */
  commit(repo: Repo): Promise<string | undefined>;
  hasPhoto(): boolean;
}

export function photoField(label: string, repo: Repo, existingId: string | undefined, testId: string): PhotoField {
  let currentId = existingId;
  let pending: Blob | undefined;
  let removed = false;

  const box = h('div', { class: 'photo-box' });
  const input = h('input', { type: 'file', accept: 'image/*', capture: 'environment', 'data-testid': `${testId}-input` });
  // Sin `capture`, iOS ofrece la galería (útil para una foto sacada antes, en la bomba).
  const gallery = h('input', { type: 'file', accept: 'image/*', 'data-testid': `${testId}-gallery` });

  const render = async () => {
    box.replaceChildren();
    let src: string | undefined;
    if (pending) src = objectUrl(pending);
    else if (currentId && !removed) {
      const rec = await repo.getPhoto(currentId);
      if (rec) src = objectUrl(rec.blob);
    }
    const thumb = src ? h('img', { src, alt: label }) : h('div', { class: 'photo-empty' }, 'Sin foto');
    const pick = h('button', { type: 'button', class: 'btn', onclick: () => input.click() }, icon('camera'), src ? 'Otra foto' : 'Tomar foto');
    const actions: Node[] = [pick, h('button', { type: 'button', onclick: () => gallery.click() }, 'Galería')];
    if (src) {
      actions.push(
        h('button', { type: 'button', onclick: () => { pending = undefined; removed = true; void render(); } }, 'Quitar'),
      );
    }
    box.append(thumb, h('div', { class: 'row wrap' }, ...actions));
  };

  for (const el of [input, gallery]) {
    el.addEventListener('change', async () => {
      const f = el.files?.[0];
      if (!f) return;
      pending = await compressImage(f);
      removed = false;
      el.value = '';
      await render();
    });
  }
  void render();

  return {
    el: h('div', { class: 'field' }, h('span', { class: 'label' }, label), box, input, gallery),
    hasPhoto: () => !!pending || (!!currentId && !removed),
    async commit(r) {
      if (pending) {
        currentId = await r.savePhoto(pending);
        pending = undefined;
        removed = false;
      } else if (removed) {
        currentId = undefined;
      }
      return currentId;
    },
  };
}
