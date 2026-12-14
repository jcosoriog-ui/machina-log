import { openOdometerReader, DEFAULT_ROI } from './odometerReader';
import { isValidRoi } from '../ocr/image';
import type { Repo } from '../data/repo';
import type { Roi, Vehicle } from '../domain/types';

/**
 * Pega el lector de odómetro a un formulario (carga o mantención):
 *  - `open` abre el marco sobre la foto y, si el usuario acepta, rellena el kilometraje;
 *  - `persist` guarda en el vehículo definitivo el marco usado, para partir ahí la próxima vez.
 */
export interface OdoAssistConfig {
  getVehicle: () => Vehicle | undefined;
  getLastKm: () => number | undefined;
  setKm: (km: number) => void;
}

export function savedRoi(v: Vehicle | undefined): Roi {
  return v?.odoRoi && isValidRoi(v.odoRoi) ? v.odoRoi : DEFAULT_ROI;
}

export function createOdoAssist(cfg: OdoAssistConfig) {
  let usedRoi: Roi | undefined;
  let disableAuto = false;
  let opening = false;

  return {
    async open(photo: Blob, auto: boolean): Promise<void> {
      if (opening) return;
      const v = cfg.getVehicle();
      if (auto && v?.odoAuto === false) return;
      opening = true;
      try {
        const res = await openOdometerReader({ photo, roi: savedRoi(v), lastKm: cfg.getLastKm(), vehicleName: v?.name });
        if (res) {
          cfg.setKm(res.km);
          usedRoi = res.roi;
          disableAuto ||= res.disableAuto;
        }
      } finally {
        opening = false;
      }
    },
    /** Llamar al guardar el registro, con el vehículo final elegido. */
    async persist(repo: Repo, vehicle: Vehicle | undefined): Promise<void> {
      if (!vehicle || (!usedRoi && !disableAuto)) return;
      const r = (n: number) => Math.round(n * 1000) / 1000;
      const roi = usedRoi ? { x: r(usedRoi.x), y: r(usedRoi.y), w: r(usedRoi.w), h: r(usedRoi.h) } : vehicle.odoRoi;
      const same = JSON.stringify(roi) === JSON.stringify(vehicle.odoRoi) && (!disableAuto || vehicle.odoAuto === false);
      if (same) return;
      await repo.saveVehicle({ ...vehicle, odoRoi: roi, ...(disableAuto ? { odoAuto: false } : {}) });
    },
  };
}
