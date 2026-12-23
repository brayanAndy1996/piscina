import { Link } from 'react-router';
import { Aviso, ESTILO_ENLACE } from '../../componentes/ui';
import { useCuposPorHora } from './hooks';
import { ANCLA_DE_CUPOS } from './SeccionCuposPorHora';

export const AVISO_SIN_CUPOS = 'Falta escribir los cupos por hora: nadie puede inscribirse.';

/**
 * El aviso de Configuración, Planes y Clases cuando ninguna hora tiene cupo (038b, criterio 40). Es informativo: mientras los cupos no llegan, o si la
 * lectura falla, no dice nada.
 */
export function AvisoSinCupos() {
  const consulta = useCuposPorHora();
  const sinCupos = consulta.data !== undefined && consulta.data.cupos.every((fila) => fila.cupo === null);
  if (!sinCupos) return null;
  return (
    <Aviso>
      <p className="font-medium">{AVISO_SIN_CUPOS}</p>
      <Link to={`/panel/configuracion#${ANCLA_DE_CUPOS}`} className={ESTILO_ENLACE}>
        Escribir los cupos
      </Link>
    </Aviso>
  );
}
