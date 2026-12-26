import { Aviso } from '../../../componentes/ui';
import { mesActualEnLima } from '../../../lib/fechas';
import { useCuentaDelAlumno } from '../../cuenta/hooks';
import { useAlPerderSesion } from '../../sesion/hooks';
import { textoDeClasesPorDescontar } from './mensajes';

/**
 * En «Renovar», si la renovación empieza en el mes en curso y ya asistió sin pagar: se le avisa que se descuentan (043b, criterios 33 y 38). Solo con
 * lo que se pide al abrir el diálogo; si no se puede consultar, no dice nada (el descuento lo hace la API igual).
 */
export function AvisoDeClasesSinPago({ alumnoId, mes }: { alumnoId: string; mes: string }) {
  const consulta = useCuentaDelAlumno(alumnoId);
  useAlPerderSesion(consulta.error);
  const cantidad = consulta.isFetchedAfterMount ? consulta.data?.asistenciasSinPago : undefined;
  if (mes !== mesActualEnLima() || !cantidad) return null;
  return <Aviso>{textoDeClasesPorDescontar(cantidad)}</Aviso>;
}
