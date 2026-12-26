import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { contarSinDescontarDelMes } from '../asistencia/sin-pago';
import { mesDeTexto, mesEnCurso } from './dominio/ventana';

/**
 * ¿Ya asistió sin pagar en el mes en curso y lo va a pagar? (spec 043b, criterio 35; P-6). Vale cuando la racha empieza en M y queda alguna asistencia sin pago de M sin descontar: entonces no se aplica
 * `SIN_CLASES_EN_EL_MES`. Los demás errores, incluido `SIN_CUPO`, siguen.
 */
export async function asistioSinPagar(
  tx: TransaccionAcademia,
  alumnoId: string,
  primerMes: string,
  ahora: Date,
): Promise<boolean> {
  if (primerMes !== mesEnCurso(ahora)) return false;
  return (await contarSinDescontarDelMes(tx, alumnoId, mesDeTexto(primerMes))) > 0;
}
