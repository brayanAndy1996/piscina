import { type CierreDelEntrenador, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, retrasoEscalonado } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { diaYMesCorto, MOTIVO_EN_FRASE, nombreDelDia, recuperacionEnTexto } from '../cierres/etiquetas';
import { useAlPerderSesion } from '../sesion/hooks';
import { useMisCierresDelEntrenador } from './hooks';

function textoDeLaFranja(cierre: CierreDelEntrenador): string {
  return cierre.todoElDia || cierre.horaInicio === null || cierre.horaFin === null
    ? 'Todo el día'
    : `De ${cierre.horaInicio} a ${cierre.horaFin}`;
}

/**
 * «Cierres y recuperaciones» de «Mi horario» (017b, criterio 37): los días en que la piscina cierra y afecta a sus clases, con cuántos alumnos
 * tenían esa clase en su mensualidad y cuándo se recupera, o «Recuperación por definir». Sin nombres de alumnos (los ve en la lista de su clase).
 * Solo lectura. No se muestra si no hay cierres.
 */
export function MisCierresDelEntrenador() {
  const consulta = useMisCierresDelEntrenador();
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;

  if (!datos) {
    if (!consulta.isError || esErrorDeApi(consulta.error, 401)) return null;
    return (
      <section aria-labelledby="titulo-mis-cierres" className="space-y-3">
        <h2 id="titulo-mis-cierres" className="titulo-seccion">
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
    <section aria-labelledby="titulo-mis-cierres" className="space-y-3">
      <h2 id="titulo-mis-cierres" className="titulo-seccion">
        Cierres y recuperaciones
      </h2>
      <ul aria-label="Cierres que afectan a tus clases" className="space-y-3">
        {datos.cierres.map((cierre, indice) => (
          <li
            key={`${cierre.fecha}-${cierre.horaInicio ?? 'dia'}`}
            className="tarjeta animate-entrar space-y-2 p-4"
            style={retrasoEscalonado(indice)}
          >
            <p className="break-words font-medium text-noche">
              Cerrado el {diaYMesCorto(cierre.fecha)} ({MOTIVO_EN_FRASE[cierre.motivo]}) · {textoDeLaFranja(cierre)}
            </p>
            {cierre.detalle ? <p className="break-words text-sm text-pizarra">{cierre.detalle}</p> : null}
            <ul className="space-y-2">
              {cierre.clases.map((clase) => (
                <li
                  key={`${clase.diaSemana}-${clase.horaInicio}`}
                  className="rounded-control border border-separador bg-suave p-3 text-noche"
                >
                  <p className="font-medium">
                    {nombreDelDia(clase.diaSemana)} de {clase.horaInicio} a {clase.horaFin} ·{' '}
                    {NOMBRE_NIVEL[clase.nivel]}
                  </p>
                  <p className="text-sm text-pizarra tabular-nums">
                    {clase.alumnosAfectados === 1 ? '1 alumno afectado' : `${clase.alumnosAfectados} alumnos afectados`}
                  </p>
                  <p className="text-sm font-medium text-noche">
                    {clase.recuperacion
                      ? `Recuperación: ${recuperacionEnTexto(clase.recuperacion)}`
                      : 'Recuperación por definir'}
                  </p>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
