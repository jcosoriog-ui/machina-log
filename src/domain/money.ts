export function roundClp(n: number): number {
  return Math.round(n);
}

export interface ClpResult {
  amountClp: number;
  isActual: boolean;
}

/**
 * Monto final en CLP. Si el usuario ingresó lo que realmente cobró su tarjeta, ese valor manda
 * (la conversión con un tipo de cambio de referencia casi nunca coincide con el cobro bancario).
 */
export function computeClp(amountOriginal: number, fxRate: number, actualClp?: number): ClpResult {
  if (actualClp !== undefined && actualClp > 0) {
    return { amountClp: roundClp(actualClp), isActual: true };
  }
  return { amountClp: roundClp(amountOriginal * fxRate), isActual: false };
}

export function pricePerLiter(amountClp: number, liters: number): number | undefined {
  if (!(liters > 0)) return undefined;
  return amountClp / liters;
}
