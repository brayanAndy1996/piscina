import {
  NOMBRE_NIVEL,
  type ClaseDeReporte,
  type ExcepcionDeReporte,
  type RespuestaCierresYRecuperaciones,
  type RespuestaClasesParticularesDeReporte,
  type RespuestaExcepciones,
  type RespuestaOcupacionDeAforo,
} from '@aquagestion/contratos';
import type { LecturaDeAsistencia } from '../asistencia/lectura-de-asistencia';
import type { ContextoDelArchivo } from './definicion';
import type { CeldaDeReporte, DocumentoDeReporte, FiltroEnPalabras } from './documento';
import { col, SIN_DATOS } from './documentos';
import {
  type ContextoDeAsistencia,
  documento,
  documentoDeAsistenciaAlumno,
  documentoDeAsistenciaGeneral,
  documentoDeMensualidades,
  filtrosEnPalabras,
  horario,
  nombreDelDia,
  tabla,
} from './documentos-asistencia';
import {
  fechaCorta,
  fechaYHoraEnLima,
  mesEnPalabras,
  NOMBRE_DE_ESTADO_DE_CIERRE,
  NOMBRE_DE_ESTADO_DE_CLASE_PARTICULAR,
  NOMBRE_DE_ESTADO_DE_RECUPERABLE,
  NOMBRE_DE_ESTADO_DE_RECUPERACION,
  NOMBRE_DE_ESTADO_DEL_PAGO,
  NOMBRE_DE_METODO,
  NOMBRE_DE_MOTIVO_DE_CIERRE,
  NOMBRE_DE_TIPO_DE_EXCEPCION,
  textoDelPeriodo,
} from './formato';

/**
 * Las funciones de documento de R10, R11, R13 y R15 (spec 034b, criterios 31 y 32): convierten la respuesta ya validada del JSON, la misma que se entrega en pantalla, en un
 * `DocumentoDeReporte` común para el Excel y el PDF. Puras: sin Nest, sin base de datos y sin la zona del servidor. Nada de lo que escriben es un id interno, un DNI ni un dato médico
 * o del apoderado: de la respuesta solo toman lo que se ve (nombres, estados y tipos en palabras, cifras, horas y fechas de Lima). Los ids de las clases solo van en el JSON.
 */

/** El mes en palabras dentro de una frase: «octubre de 2026». */
const mesEnFrase = (mes: string): string => mesEnPalabras(mes).toLowerCase();

const persona = (quien: { nombres: string; apellidos: string }): string => `${quien.nombres} ${quien.apellidos}`;

/** Una clase en palabras: «Lunes 18:00 a 19:00 (Básico)». */
const claseEnPalabras = (clase: ClaseDeReporte): string =>
  `${nombreDelDia(clase.diaSemana)} ${horario(clase.horaInicio, clase.horaFin)} (${NOMBRE_NIVEL[clase.nivel]})`;

// ---------------------------------------------------------------------------------------------------------------------
// R10 · Clases particulares
// ---------------------------------------------------------------------------------------------------------------------

export function documentoDeClasesParticulares(
  respuesta: RespuestaClasesParticularesDeReporte,
  contexto: ContextoDeAsistencia,
): DocumentoDeReporte {
  const { clases, porEntrenador, totales } = respuesta;
  const clasesTabla = tabla(
    null,
    [
      col('Fecha', 'fecha', 12),
      col('Horario', 'texto', 14),
      col('Duración (min)', 'entero', 11),
      col('Alumno', 'texto', 30),
      col('Entrenador', 'texto', 28),
      col('Estado', 'texto', 12),
      col('Precio', 'monto', 12),
      col('Método de pago', 'texto', 15),
      col('Estado del pago', 'texto', 24),
      col('Monto del pago', 'monto', 14),
    ],
    clases.map((clase) => [
      clase.fecha,
      horario(clase.horaInicio, clase.horaFin),
      clase.duracionMinutos,
      persona(clase.alumno),
      persona(clase.entrenador),
      NOMBRE_DE_ESTADO_DE_CLASE_PARTICULAR[clase.estado],
      clase.precio,
      clase.pago === null ? null : NOMBRE_DE_METODO[clase.pago.metodo],
      clase.pago === null ? null : NOMBRE_DE_ESTADO_DEL_PAGO[clase.pago.estado],
      clase.pago === null ? null : clase.pago.monto,
    ]),
    null,
  );
  const porEntrenadorTabla = tabla(
    null,
    [
      col('Entrenador', 'texto', 30),
      col('Generadas', 'entero', 11),
      col('Autorizadas', 'entero', 12),
      col('Cobradas', 'entero', 10),
      col('Realizadas', 'entero', 11),
      col('Canceladas', 'entero', 11),
      col('Monto cobrado', 'monto', 15),
    ],
    porEntrenador.map((fila) => [
      persona(fila.entrenador),
      fila.generadas,
      fila.autorizadas,
      fila.cobradas,
      fila.realizadas,
      fila.canceladas,
      fila.montoCobrado,
    ]),
    [
      'Total',
      totales.generadas,
      totales.autorizadas,
      totales.cobradas,
      totales.realizadas,
      totales.canceladas,
      totales.montoCobrado,
    ],
  );
  return documento(
    'Clases particulares',
    respuesta,
    contexto,
    [
      { nombre: 'Clases', tablas: [clasesTabla] },
      { nombre: 'Por entrenador', tablas: [porEntrenadorTabla] },
    ],
    {
      periodo: textoDelPeriodo(respuesta.desde, respuesta.hasta),
      filtros: filtrosDeClasesParticulares(respuesta, contexto),
    },
  );
}

/** El entrenador (con su nombre leído en la misma lectura) y el estado de la clase, en palabras. */
function filtrosDeClasesParticulares(
  respuesta: RespuestaClasesParticularesDeReporte,
  contexto: ContextoDeAsistencia,
): FiltroEnPalabras[] {
  const palabras = filtrosEnPalabras(null, contexto.etiquetas);
  const estado = respuesta.filtros?.estado;
  if (estado !== undefined) palabras.push({ etiqueta: 'Estado', valor: NOMBRE_DE_ESTADO_DE_CLASE_PARTICULAR[estado] });
  return palabras;
}

// ---------------------------------------------------------------------------------------------------------------------
// R11 · Ocupación de aforo
// ---------------------------------------------------------------------------------------------------------------------

export function documentoDeOcupacionDeAforo(
  respuesta: RespuestaOcupacionDeAforo,
  contexto: ContextoDeAsistencia,
): DocumentoDeReporte {
  const { clases, totales } = respuesta;
  const clasesTabla = tabla(
    null,
    [
      col('Día', 'texto', 12),
      col('Horario', 'texto', 14),
      col('Nivel', 'texto', 12),
      col('Entrenador', 'texto', 28),
      col('Clases', 'entero', 9),
      col('Aforo', 'entero', 8),
      col('Pagados', 'entero', 10),
      col('Reservados', 'entero', 12),
      col('Extras', 'entero', 9),
      col('Ocupados', 'entero', 11),
      col('Libres', 'entero', 9),
      col('Ocupación', 'porcentaje', 11),
    ],
    clases.map((fila) => [
      nombreDelDia(fila.clase.diaSemana),
      horario(fila.clase.horaInicio, fila.clase.horaFin),
      NOMBRE_NIVEL[fila.clase.nivel],
      persona(fila.entrenador),
      1,
      fila.aforo,
      fila.pagados,
      fila.reservados,
      fila.extras,
      fila.ocupados,
      fila.libres,
      fila.porcentajeOcupacion,
    ]),
    [
      'Total',
      null,
      null,
      null,
      totales.clases,
      totales.aforo,
      clases.reduce((suma, fila) => suma + fila.pagados, 0),
      clases.reduce((suma, fila) => suma + fila.reservados, 0),
      clases.reduce((suma, fila) => suma + fila.extras, 0),
      totales.ocupados,
      totales.libres,
      totales.porcentajeOcupacion,
    ],
  );
  return documento('Ocupación de aforo', respuesta, contexto, [{ nombre: 'Clases', tablas: [clasesTabla] }], {
    periodo: mesEnPalabras(respuesta.desde),
    filtros: filtrosEnPalabras(respuesta.filtros, contexto.etiquetas),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// R13 · Excepciones del administrador
// ---------------------------------------------------------------------------------------------------------------------

/** El detalle de una excepción en palabras (el de cada tipo, criterio 27) y, solo en un ajuste de monto, sus tres montos en celdas de moneda. */
function detalleDeExcepcion(excepcion: ExcepcionDeReporte): {
  texto: string;
  montos: [string | null, string | null, string | null];
} {
  switch (excepcion.tipo) {
    case 'RECUPERABLE': {
      const { mesOrigen, cantidad, usadas, fechaLimite, estado } = excepcion.detalle;
      return {
        texto: `Clases de ${mesEnFrase(mesOrigen)}: ${cantidad} (usadas: ${usadas}), hasta el ${fechaCorta(fechaLimite)}; ${NOMBRE_DE_ESTADO_DE_RECUPERABLE[estado]}`,
        montos: [null, null, null],
      };
    }
    case 'RECUPERACION': {
      const { clase, fecha, estado } = excepcion.detalle;
      return {
        texto: `${claseEnPalabras(clase)} el ${fechaCorta(fecha)}; ${NOMBRE_DE_ESTADO_DE_RECUPERACION[estado]}`,
        montos: [null, null, null],
      };
    }
    case 'FUERA_HORARIO': {
      const { clase, horaLlegada } = excepcion.detalle;
      return { texto: `${claseEnPalabras(clase)}; llegó a las ${horaLlegada}`, montos: [null, null, null] };
    }
    case 'AJUSTE_MONTO': {
      const { mes, plan, montoCalculado, montoAnterior, montoAjustado } = excepcion.detalle;
      return {
        texto: `Matrícula de ${mesEnFrase(mes)}, plan ${plan.nombre}`,
        montos: [montoCalculado, montoAnterior, montoAjustado],
      };
    }
  }
}

export function documentoDeExcepciones(
  respuesta: RespuestaExcepciones,
  contexto: ContextoDeAsistencia,
): DocumentoDeReporte {
  const { excepciones, totales } = respuesta;
  const excepcionesTabla = tabla(
    null,
    [
      col('Fecha', 'fecha', 12),
      col('Hora', 'texto', 7),
      col('Tipo', 'texto', 18),
      col('Alumno', 'texto', 24),
      col('Registrado por', 'texto', 22),
      col('Motivo', 'texto', 30),
      col('Detalle', 'texto', 46),
      col('Monto calculado', 'monto', 12),
      col('Monto anterior', 'monto', 12),
      col('Monto ajustado', 'monto', 12),
    ],
    excepciones.map((excepcion): CeldaDeReporte[] => {
      const { texto, montos } = detalleDeExcepcion(excepcion);
      return [
        excepcion.fecha,
        excepcion.hora,
        NOMBRE_DE_TIPO_DE_EXCEPCION[excepcion.tipo],
        persona(excepcion.alumno),
        persona(excepcion.registradoPor),
        excepcion.motivo,
        texto,
        ...montos,
      ];
    }),
    null,
  );
  const hay = excepciones.length > 0;
  const totalesTabla = tabla(
    null,
    [col('Tipo', 'texto', 30), col('Cantidad', 'entero', 12)],
    hay
      ? [
          [NOMBRE_DE_TIPO_DE_EXCEPCION.RECUPERABLE, totales.RECUPERABLE],
          [NOMBRE_DE_TIPO_DE_EXCEPCION.RECUPERACION, totales.RECUPERACION],
          [NOMBRE_DE_TIPO_DE_EXCEPCION.FUERA_HORARIO, totales.FUERA_HORARIO],
          [NOMBRE_DE_TIPO_DE_EXCEPCION.AJUSTE_MONTO, totales.AJUSTE_MONTO],
        ]
      : [],
    null,
    SIN_DATOS,
  );
  const tipo = respuesta.filtros?.tipo;
  return documento(
    'Excepciones del administrador',
    respuesta,
    contexto,
    [
      { nombre: 'Excepciones', tablas: [excepcionesTabla] },
      { nombre: 'Totales', tablas: [totalesTabla] },
    ],
    {
      periodo: textoDelPeriodo(respuesta.desde, respuesta.hasta),
      filtros: tipo === undefined ? [] : [{ etiqueta: 'Tipo', valor: NOMBRE_DE_TIPO_DE_EXCEPCION[tipo] }],
    },
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// R15 · Cierres y recuperaciones
// ---------------------------------------------------------------------------------------------------------------------

const TODO_EL_DIA = 'Todo el día';

export function documentoDeCierresYRecuperaciones(
  respuesta: RespuestaCierresYRecuperaciones,
  contexto: ContextoDeAsistencia,
): DocumentoDeReporte {
  const { cierres, totales } = respuesta;
  const cierresTabla = tabla(
    null,
    [
      col('Fecha', 'fecha', 12),
      col('Horario', 'texto', 14),
      col('Motivo', 'texto', 15),
      col('Detalle', 'texto', 40),
      col('Estado', 'texto', 11),
      col('Anulado el', 'fechaHora', 17),
      col('Motivo de la anulación', 'texto', 36),
      col('Clases afectadas', 'entero', 12),
      col('Con recuperación', 'entero', 13),
    ],
    cierres.map((cierre) => [
      cierre.fecha,
      cierre.todoElDia || cierre.horaInicio === null || cierre.horaFin === null
        ? TODO_EL_DIA
        : horario(cierre.horaInicio, cierre.horaFin),
      NOMBRE_DE_MOTIVO_DE_CIERRE[cierre.motivo],
      cierre.detalle,
      NOMBRE_DE_ESTADO_DE_CIERRE[cierre.estado],
      cierre.anulacion === null ? null : fechaYHoraEnLima(cierre.anulacion.en),
      cierre.anulacion === null ? null : cierre.anulacion.motivo,
      cierre.clases.length,
      cierre.clases.filter((clase) => clase.recuperacion !== null).length,
    ]),
    null,
  );
  const hay = cierres.length > 0;
  const totalesTabla = tabla(
    'Totales',
    [col('Concepto', 'texto', 30), col('Cantidad', 'entero', 12)],
    hay
      ? [
          ['Cierres', totales.cierres],
          ['Anulados', totales.anulados],
          ['Clases afectadas', totales.clasesAfectadas],
          ['Con recuperación', totales.conRecuperacion],
          ['Sin recuperación', totales.sinRecuperacion],
        ]
      : [],
    null,
    SIN_DATOS,
  );
  const afectadas = cierres.flatMap((cierre) => cierre.clases.map((clase) => ({ cierre, clase })));
  const clasesTabla = tabla(
    null,
    [
      col('Fecha del cierre', 'fecha', 14),
      col('Horario del cierre', 'texto', 17),
      col('Día', 'texto', 12),
      col('Horario de la clase', 'texto', 17),
      col('Nivel', 'texto', 12),
      col('Entrenador', 'texto', 28),
      col('Alumnos afectados', 'entero', 13),
      col('Fecha de la recuperación', 'fecha', 16),
      col('Horario de la recuperación', 'texto', 18),
    ],
    afectadas.map(({ cierre, clase }) => [
      cierre.fecha,
      cierre.todoElDia || cierre.horaInicio === null || cierre.horaFin === null
        ? TODO_EL_DIA
        : horario(cierre.horaInicio, cierre.horaFin),
      nombreDelDia(clase.clase.diaSemana),
      horario(clase.clase.horaInicio, clase.clase.horaFin),
      NOMBRE_NIVEL[clase.clase.nivel],
      persona(clase.entrenador),
      clase.alumnosAfectados,
      clase.recuperacion === null ? null : clase.recuperacion.fecha,
      clase.recuperacion === null
        ? 'Sin recuperación'
        : horario(clase.recuperacion.horaInicio, clase.recuperacion.horaFin),
    ]),
    null,
  );
  return documento(
    'Cierres y recuperaciones',
    respuesta,
    contexto,
    [
      { nombre: 'Cierres', tablas: [cierresTabla, totalesTabla] },
      { nombre: 'Clases afectadas', tablas: [clasesTabla] },
    ],
    { periodo: textoDelPeriodo(respuesta.desde, respuesta.hasta), filtros: [] },
  );
}

/** El documento de cualquier reporte de asistencia y operación ya leído (R4, R5, R7, R10, R11, R13 o R15). */
export function documentoDeLecturaDeAsistencia(
  lectura: LecturaDeAsistencia,
  contexto: ContextoDelArchivo,
): DocumentoDeReporte {
  const completo = { ...contexto, etiquetas: lectura.etiquetas };
  switch (lectura.reporte) {
    case 'ASISTENCIA_GENERAL':
      return documentoDeAsistenciaGeneral(lectura.respuesta, completo);
    case 'ASISTENCIA_ALUMNO':
      return documentoDeAsistenciaAlumno(lectura.respuesta, completo);
    case 'MENSUALIDADES':
      return documentoDeMensualidades(lectura.respuesta, completo);
    case 'CLASES_PARTICULARES':
      return documentoDeClasesParticulares(lectura.respuesta, completo);
    case 'OCUPACION_AFORO':
      return documentoDeOcupacionDeAforo(lectura.respuesta, completo);
    case 'EXCEPCIONES':
      return documentoDeExcepciones(lectura.respuesta, completo);
    case 'CIERRES_RECUPERACIONES':
      return documentoDeCierresYRecuperaciones(lectura.respuesta, completo);
  }
}
