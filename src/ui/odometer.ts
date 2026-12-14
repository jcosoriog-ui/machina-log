import { formatKm } from '../domain/numbers';
import type { OdometerIssue } from '../domain/vehicles';
import { fmtDateTime } from './format';

export function odometerIssueMessage(issue: OdometerIssue, km: number): string {
  const ref = `${formatKm(issue.otherKm)}, ${fmtDateTime(issue.otherAt)}`;
  switch (issue.kind) {
    case 'lower_than_previous':
      return `El kilometraje es menor que el registro anterior (${ref}).`;
    case 'higher_than_next':
      return `El kilometraje es mayor que un registro posterior (${ref}).`;
    case 'big_jump':
      return `Son ${formatKm(km - issue.otherKm)} más que el registro anterior (${ref}). ¿Está bien escrito?`;
  }
}
