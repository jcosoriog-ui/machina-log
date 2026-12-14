import { describe, expect, it } from 'vitest';
import { autocontrast, borderMedian, clampRoi, cropGray, invertGray, isValidRoi, makeVariants, padGray, resizeGray, type Gray } from '../../src/ocr/image';
import { odometerFromText, pickOdometer } from '../../src/ocr/pick';

const flat = (w: number, h: number, v: number): Gray => ({ width: w, height: h, data: new Uint8ClampedArray(w * h).fill(v) });

describe('ocr/image', () => {
  it('clampRoi mantiene el marco dentro de la foto y con tamaño mínimo', () => {
    expect(clampRoi({ x: 0.9, y: -0.2, w: 0.4, h: 0.001 })).toEqual({ x: 0.6, y: 0, w: 0.4, h: 0.03 });
  });

  it('isValidRoi rechaza datos inválidos (p. ej. de un respaldo manipulado)', () => {
    expect(isValidRoi({ x: 0.1, y: 0.2, w: 0.5, h: 0.2 })).toBe(true);
    expect(isValidRoi({ x: 0.8, y: 0.2, w: 0.5, h: 0.2 })).toBe(false);
    expect(isValidRoi({ x: 0, y: 0, w: 'a', h: 1 })).toBe(false);
    expect(isValidRoi(null)).toBe(false);
    expect(isValidRoi({ x: 0, y: 0, w: NaN, h: 1 })).toBe(false);
  });

  it('cropGray recorta la región pedida', () => {
    const g = flat(100, 50, 0);
    g.data[10 * 100 + 20] = 200; // (20,10)
    const c = cropGray(g, { x: 0.2, y: 0.2, w: 0.5, h: 0.5 });
    expect([c.width, c.height]).toEqual([50, 25]);
    expect(c.data[0]).toBe(200);
  });

  it('autocontrast estira el rango y no amplifica una imagen casi plana', () => {
    const g = flat(10, 10, 100);
    for (let i = 0; i < 50; i++) g.data[i] = 140;
    const a = autocontrast(g);
    expect(Math.min(...a.data)).toBe(0);
    expect(Math.max(...a.data)).toBe(255);
    const noisy = flat(10, 10, 100);
    noisy.data[0] = 104;
    expect(Array.from(autocontrast(noisy).data)).toEqual(Array.from(noisy.data));
  });

  it('resizeGray conserva valores constantes al ampliar y al reducir', () => {
    for (const [w, h] of [[40, 20], [5, 3]] as const) {
      const r = resizeGray(flat(10, 6, 77), w, h);
      expect([r.width, r.height]).toEqual([w, h]);
      expect(new Set(r.data)).toEqual(new Set([77]));
    }
  });

  it('invertGray y padGray', () => {
    expect(Array.from(invertGray(flat(2, 1, 10)).data)).toEqual([245, 245]);
    const p = padGray(flat(2, 2, 5), 3, 200);
    expect([p.width, p.height]).toEqual([8, 8]);
    expect(p.data[0]).toBe(200);
    expect(p.data[3 * 8 + 3]).toBe(5);
  });

  it('makeVariants: 6 variantes y el margen toma el color del fondo', () => {
    const g = flat(120, 40, 30); // fondo oscuro
    for (let y = 10; y < 30; y++) for (let x = 40; x < 80; x++) g.data[y * 120 + x] = 220;
    expect(borderMedian(autocontrast(g))).toBe(0);
    const v = makeVariants(g);
    expect(v).toHaveLength(6);
    expect(v[0]!.gray.data[0]).toBe(0); // normal: margen oscuro, como el fondo
    expect(v[1]!.gray.data[0]).toBe(255); // invertida: margen claro
    expect(v[0]!.gray.height).toBeCloseTo(180 + 60, -1);
  });
});

describe('ocr/pick', () => {
  it('lee un odómetro simple, con y sin separador de miles', () => {
    expect(odometerFromText('164910\n').km).toBe(164910);
    expect(odometerFromText('164.910').km).toBe(164910);
    expect(odometerFromText('7893').km).toBe(7893);
  });

  it('descarta parciales con decimales y los avisa', () => {
    const r = odometerFromText('9119.9\n164910');
    expect(r.km).toBe(164910);
    expect(r.tripLike).toBe(true);
    expect(odometerFromText('3248.5')).toEqual({ km: undefined, tripLike: true });
  });

  it('descarta ruido: demasiado corto, ceros, solo puntos', () => {
    for (const t of ['12', '0000', '000', '.', '..\n.', '', '1234567890']) expect(odometerFromText(t).km).toBeUndefined();
  });

  it('LIMITACIÓN CONOCIDA: si el OCR pierde el punto decimal de un parcial, parece un odómetro', () => {
    // Por eso el usuario debe encuadrar solo el odómetro y siempre confirma el valor.
    expect(odometerFromText('32485').km).toBe(32485);
  });

  it('vota ponderando por confianza y exige acuerdo para marcar "alta"', () => {
    const g = pickOdometer([
      { text: '164910', confidence: 90 }, { text: '164910', confidence: 85 }, { text: '164910', confidence: 80 },
      { text: '110', confidence: 20 }, { text: '', confidence: 0 }, { text: '164910', confidence: 70 },
    ]);
    expect(g).toMatchObject({ km: 164910, votes: 4, valid: 5, total: 6, level: 'alta' });
  });

  it('con poco acuerdo o muchas lecturas vacías queda en "baja"', () => {
    const g = pickOdometer([
      { text: '7833', confidence: 10 }, { text: '7833', confidence: 10 }, { text: '', confidence: 0 }, { text: '', confidence: 0 },
      { text: '', confidence: 0 }, { text: '7893', confidence: 30 },
    ]);
    expect(g?.level).toBe('baja');
  });

  it('si no hay nada legible devuelve undefined (nunca inventa un valor)', () => {
    expect(pickOdometer([{ text: '', confidence: 0 }, { text: '.\n', confidence: 5 }])).toBeUndefined();
  });

  it('un valor menor al último kilometraje conocido pierde frente a uno compatible', () => {
    const g = pickOdometer([{ text: '1815', confidence: 50 }, { text: '18151', confidence: 40 }], { lastKm: 18100 });
    expect(g?.km).toBe(18151);
  });
});
