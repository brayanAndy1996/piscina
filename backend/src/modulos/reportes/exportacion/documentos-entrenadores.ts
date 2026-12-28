import { NOMBRE_NIVEL, type RespuestaAsistenciaEntrenadores } from '@aquagestion/contratos';
import type { DocumentoDeReporte } from './documento';
import { col } from './documentos';
import { type ContextoDeAsistencia, documento, filtrosEnPalabras, horario, tabla } from './documentos-asistencia';
import { textoDelPeriodo } from './formato';

/**
 * El documento de R6 «Asistencia de entrenadores» (spec 035b, criterio 27): las hojas «Por entrenador» (con «Total») y «Registros», de la misma respuesta que la pantalla. De cada persona, nombres y apellidos:
 * sin DNI, QR, ids, motivos, alumnos ni montos (D-02).
 */

export const AVISO_DE_ASISTENCIA_DE_ENTRENADORES = 'Control de puntualidad. No calcula pagos.';

const NOMBRE_DEL_RESULTADO = { DICTADA: 'Dictada', REEMPLAZO: 'Reemplazo', FALTA: 'Falta' } as const;

export function documentoDeAsistenciaDeEntrenadores(
  respuesta: RespuestaAsistenciaEntrenadores,
  contexto: ContextoDeAsistencia,
): DocumentoDeReporte {
  const { porEntrenador, registros, totales } = respuesta;
  const porEntrenadorTabla = tabla(
    null,
    [
      col('Apellidos', 'texto', 24),
      col('Nombres', 'texto', 22),
      col('Dictadas', 'entero', 10),
      col('Reemplazos', 'entero', 12),
      col('Tardanzas', 'entero', 11),
      col('Faltas', 'entero', 9),
      col('Faltas reemplazadas', 'entero', 14),
      col('Clases particulares', 'entero', 14),
    ],
    porEntrenador.map((fila) => [
      fila.entrenador.apellidos,
      fila.entrenador.nombres,
      fila.dictadas,
      fila.reemplazos,
      fila.tardanzas,
      fila.faltas,
      fila.faltasReemplazadas,
      fila.particulares,
    ]),
    [
      'Total',
      null,
      totales.dictadas,
      totales.reemplazos,
      totales.tardanzas,
      totales.faltas,
      totales.faltasReemplazadas,
      totales.particulares,
    ],
  );
  const registrosTabla = tabla(
    null,
    [
      col('Fecha', 'fecha', 12),
      col('Clase', 'texto', 14),
      col('Nivel', 'texto', 12),
      col('Entrenador', 'texto', 28),
      col('Resultado', 'texto', 12),
      col('Hora de llegada', 'texto', 12),
      col('Llegada', 'texto', 10),
      col('Método', 'texto', 12),
      col('Reemplazado por', 'texto', 28),
    ],
    registros.map((registro) => [
      registro.fecha,
      horario(registro.horaInicio, registro.horaFin),
      NOMBRE_NIVEL[registro.clase.nivel],
      `${registro.entrenador.nombres} ${registro.entrenador.apellidos}`,
      NOMBRE_DEL_RESULTADO[registro.resultado],
      registro.horaLlegada,
      registro.estadoLlegada === null ? null : registro.estadoLlegada === 'PUNTUAL' ? 'Puntual' : 'Tarde',
      registro.metodo === null ? null : registro.metodo === 'QR' ? 'Código QR' : 'Manual',
      registro.reemplazadoPor === null
        ? null
        : `${registro.reemplazadoPor.nombres} ${registro.reemplazadoPor.apellidos}`,
    ]),
    null,
  );
  return {
    ...documento(
      'Asistencia de entrenadores',
      respuesta,
      contexto,
      [
        { nombre: 'Por entrenador', tablas: [porEntrenadorTabla] },
        { nombre: 'Registros', tablas: [registrosTabla] },
      ],
      {
        periodo: textoDelPeriodo(respuesta.desde, respuesta.hasta),
        filtros: filtrosEnPalabras(respuesta.filtros, contexto.etiquetas),
      },
    ),
    aviso: AVISO_DE_ASISTENCIA_DE_ENTRENADORES,
  };
}
