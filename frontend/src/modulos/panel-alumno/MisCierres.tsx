import { type CierreDelAlumno, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useId } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, retrasoEscalonado } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { diaYMesCorto, MOTIVO_EN_FRASE, nombreDelDia, recuperacionEnTexto } from '../cierres/etiquetas';
import { useAlPerderSesion } from '../sesion/hooks';
import { useMisCierres } from './hooks';

/** «Cerrado el 7/12 (feriado) · se recupera el sábado 12/12 de 19:00 a 20:00» o «… · Recuperación por definir» (017b, criterio 39); si la recuperación de esa clase no le toca, «… · Ese día no hay clase.». */
export function textoDelCierre(cierre: CierreDelAlumno, hoy: string): string {
  const cerrado = `Cerrado el ${diaYMesCorto(cierre.fecha)} (${MOTIVO_EN_FRASE[cierre.motivo]})`;
  const { recuperacion } = cierre;
  if (cierre.recuperacionNoLeToca) return `${cerrado} · Ese día no hay clase.`;
  if (recuperacion === null) return `${cerrado} · Recuperación por definir`;
  return `${cerrado} · ${recuperacion.fecha < hoy ? 'se recuperó' : 'se recupera'} el ${recuperacionEnTexto(recuperacion)}`;
}

function textoDeLaFranja(cierre: CierreDelAlumno): string {
  return cierre.todoElDia || cierre.horaInicio === null || cierre.horaFin === null
    ? 'La piscina estuvo cerrada todo el día.'
    : `La piscina estuvo cerrada de ${cierre.horaInicio} a ${cierre.horaFin}.`;
}

/**
 * «Cierres y recuperaciones» del panel del alumno y del apoderado (017b, criterio 39): cada clase de su mensualidad que cayó en un día de cierre, con
 * cuándo se recupera o «Recuperación por definir». Solo lectura; no se muestra si no hay cierres. Lo que se muestra lo decide la API.
 */
export function MisCierres({ indice = 0 }: { indice?: number }) {
  const idTitulo = useId();
  const consulta = useMisCierres();
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;

  if (!datos) {
    if (!consulta.isError || esErrorDeApi(consulta.error, 401)) return null;
    return (
      <section
        aria-labelledby={idTitulo}
        className="space-y-3 seccion animate-entrar p-4 sm:p-6"
        style={retrasoEscalonado(indice)}
      >
        <h2 id={idTitulo} className="titulo-seccion">
          Cierres y recuperaciones
        </h2>
        <Alerta>No pudimos cargar los cierres de tus clases. {mensajeGeneral(consulta.error)}</Alerta>
        <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
          Volver a intentar
        </button>
      </section>
    );
  }
  if (datos.cierres.length === 0) return null;

  return (
    <section
      aria-labelledby={idTitulo}
      className="space-y-3 seccion animate-entrar p-4 sm:p-6"
      style={retrasoEscalonado(indice)}
    >
      <h2 id={idTitulo} className="titulo-seccion">
        Cierres y recuperaciones
      </h2>
      <ul className="space-y-3">
        {datos.cierres.map((cierre) => (
          <li
            key={`${cierre.fecha}-${cierre.clase.diaSemana}-${cierre.clase.horaInicio}`}
            className="space-y-1 rounded-control border border-separador bg-suave p-3"
          >
            <p className="break-words font-medium text-noche">{textoDelCierre(cierre, datos.hoy)}</p>
            <p className="text-sm text-pizarra">
              Tu clase del {nombreDelDia(cierre.clase.diaSemana).toLowerCase()} de {cierre.clase.horaInicio} a{' '}
              {cierre.clase.horaFin} · {NOMBRE_NIVEL[cierre.clase.nivel]}. {textoDeLaFranja(cierre)}
            </p>
            {cierre.detalle ? <p className="break-words text-sm text-pizarra">{cierre.detalle}</p> : null}
          </li>
        ))}
      </ul>
      <p className="text-sm text-pizarra">
        La clase cerrada no gasta ninguna clase de tu mensualidad. Tu asistencia a la recuperación se marca con tu
        carnet, como en una clase normal.
      </p>
    </section>
  );
}
