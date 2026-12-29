import {
  NOMBRE_DIA,
  horaFinDe,
  type Bloque,
  NOMBRE_NIVEL,
  type AlcanceDeReporteDeAsistencia,
  type DiaSemana,
  type RegistroDeAsistencia,
  type RegistroDeFalta,
  type RespuestaAsistenciaAlumno,
  type RespuestaAsistenciaGeneral,
  type RespuestaMensualidades,
} from '@aquagestion/contratos';
import type { EtiquetasDeAsistencia } from '../asistencia/etiquetas-asistencia';
import type { ContextoDelArchivo } from './definicion';
import type { CeldaDeReporte, DocumentoDeReporte, FiltroEnPalabras, HojaDeReporte } from './documento';
import { col, SIN_DATOS, tabla as tablaComun } from './documentos';
import {
  fechaCorta,
  mesEnPalabras,
  NOMBRE_DE_ESTADO_DE_MENSUALIDAD,
  textoDeGeneracion,
  textoDelPeriodo,
} from './formato';

/**
 * Las funciones de documento de R4, R5 y R7 (spec 034a, criterios 31 y 32; DT-4 de la 033): convierten la respuesta ya validada del JSON, la misma que se entrega en pantalla, en un
 * `DocumentoDeReporte` común para el Excel y el PDF. Puras: sin Nest, sin base de datos y sin la zona del servidor. Nada de lo que escriben es un id interno, un DNI ni un dato
 * médico o del apoderado: de la respuesta solo toman lo que se ve (nombres, estados y tipos en palabras, cifras, horas y fechas de Lima). El `alumnoId` de R7 solo va en el JSON.
 */

/** Lo que el documento necesita además de la respuesta: la academia, quién lo pide, a qué hora de Lima y el nombre de los filtros. */
export interface ContextoDeAsistencia extends ContextoDelArchivo {
  readonly etiquetas: EtiquetasDeAsistencia;
}

const SIN_COINCIDENCIA = 'No se encontró';

/** Una tabla con su fila «Total»: el texto de «sin datos» solo viaja en el documento si la tabla no tiene filas (un archivo con filas no lo dice en ninguna parte). */
export const tabla: typeof tablaComun = (titulo, columnas, filas, total, vacia = SIN_DATOS) =>
  tablaComun(titulo, columnas, filas, total, filas.length === 0 ? vacia : '');

const NOMBRE_DEL_TIPO_DE_SESION = { NORMAL: 'Normal', RECUPERACION_CIERRE: 'Recuperación de cierre' } as const;

export interface OpcionesDeEncabezado {
  readonly periodo: string;
  readonly filtros: readonly FiltroEnPalabras[];
}

/** El encabezado común: la academia, el periodo, los filtros en palabras y, con `SUS_CLASES`, «Solo las clases de {nombres} {apellidos}» (criterio 32). */
export function documento(
  titulo: string,
  respuesta: { desde: string; hasta: string; generadoEn: string; alcance: AlcanceDeReporteDeAsistencia },
  contexto: ContextoDeAsistencia,
  hojas: readonly HojaDeReporte[],
  opciones: OpcionesDeEncabezado,
): DocumentoDeReporte {
  return {
    titulo,
    tituloDelArchivo: `${titulo} ${respuesta.desde} ${respuesta.hasta}`,
    academia: contexto.academia,
    periodo: opciones.periodo,
    filtros: opciones.filtros,
    alcance:
      respuesta.alcance === 'SUS_CLASES'
        ? `Solo las clases de ${contexto.usuario.nombres} ${contexto.usuario.apellidos}`
        : null,
    generado: textoDeGeneracion(respuesta.generadoEn, contexto.usuario),
    instante: respuesta.generadoEn,
    hojas,
  };
}

/** Los filtros en palabras de un reporte: solo los pedidos, con el nombre leído en la misma lectura (el id nunca va en el archivo). */
export function filtrosEnPalabras(
  filtros: Readonly<Record<string, string | number | undefined>> | null,
  etiquetas: EtiquetasDeAsistencia,
): FiltroEnPalabras[] {
  const palabras: FiltroEnPalabras[] = [];
  const dice = (etiqueta: string, valor: string | undefined) => {
    if (valor !== undefined) palabras.push({ etiqueta, valor });
  };
  const nivel = filtros?.['nivel'];
  dice('Nivel', nivel === undefined ? undefined : NOMBRE_NIVEL[nivel as keyof typeof NOMBRE_NIVEL]);
  const dia = filtros?.['diaSemana'];
  dice('Día', dia === undefined ? undefined : NOMBRE_DIA[dia as DiaSemana]);
  const horaInicio = filtros?.['horaInicio'];
  dice('Hora de inicio', horaInicio === undefined ? undefined : String(horaInicio));
  dice('Clase', etiquetas.clase === undefined ? undefined : (etiquetas.clase ?? SIN_COINCIDENCIA));
  dice('Entrenador', etiquetas.entrenador === undefined ? undefined : (etiquetas.entrenador ?? SIN_COINCIDENCIA));
  dice('Plan', etiquetas.plan === undefined ? undefined : (etiquetas.plan ?? SIN_COINCIDENCIA));
  const estado = filtros?.['estado'];
  dice(
    'Estado',
    estado === undefined
      ? undefined
      : NOMBRE_DE_ESTADO_DE_MENSUALIDAD[estado as keyof typeof NOMBRE_DE_ESTADO_DE_MENSUALIDAD],
  );
  return palabras;
}

export const nombreDelDia = (dia: number): string => NOMBRE_DIA[dia as DiaSemana];
export const horario = (inicio: string, fin: string): string => `${inicio} a ${fin}`;

/** El mes `AAAA-MM` como `MM/AAAA` (sin el nombre del mes: el periodo de R5 no repite las palabras de la columna «Mes»). */
const mesCorto = (mes: string): string => `${mes.slice(5, 7)}/${mes.slice(0, 4)}`;

// ---------------------------------------------------------------------------------------------------------------------
// R4 · Asistencia general
// ---------------------------------------------------------------------------------------------------------------------

export function documentoDeAsistenciaGeneral(
  respuesta: RespuestaAsistenciaGeneral,
  contexto: ContextoDeAsistencia,
): DocumentoDeReporte {
  const { porClase, sesiones, porHora, totales } = respuesta;
  const porClaseTabla = tabla(
    null,
    [
      col('Día', 'texto', 12),
      col('Horario', 'texto', 14),
      col('Nivel', 'texto', 12),
      col('Entrenador', 'texto', 26),
      col('Sesiones', 'entero', 10),
      col('Asistentes', 'entero', 11),
      col('Puntuales', 'entero', 11),
      col('Tardes', 'entero', 9),
      col('Otro horario', 'entero', 12),
      col('Recuperando', 'entero', 12),
      col('Faltas', 'entero', 9),
      col('Promedio por sesión', 'decimal', 12),
      col('Ocupación', 'porcentaje', 11),
    ],
    porClase.map((fila) => [
      nombreDelDia(fila.clase.diaSemana),
      horario(fila.clase.horaInicio, fila.clase.horaFin),
      NOMBRE_NIVEL[fila.clase.nivel],
      `${fila.entrenador.nombres} ${fila.entrenador.apellidos}`,
      fila.sesiones,
      fila.asistentes,
      fila.puntuales,
      fila.tardes,
      fila.deOtroHorario,
      fila.recuperando,
      fila.faltas,
      fila.promedioPorSesion,
      // La ocupación es de la hora, de todos los niveles: solo el total la tiene (038b, criterio 36).
      null,
    ]),
    [
      'Total',
      null,
      null,
      null,
      totales.sesiones,
      totales.asistentes,
      totales.puntuales,
      totales.tardes,
      totales.deOtroHorario,
      totales.recuperando,
      totales.faltas,
      totales.promedioPorSesion,
      totales.porcentajeOcupacion,
    ],
  );
  const sesionesTabla = tabla(
    null,
    [
      col('Fecha', 'fecha', 12),
      col('Día', 'texto', 12),
      col('Horario', 'texto', 14),
      col('Tipo', 'texto', 20),
      col('Nivel', 'texto', 12),
      col('Entrenador', 'texto', 26),
      col('Asistentes', 'entero', 11),
      col('Puntuales', 'entero', 11),
      col('Tardes', 'entero', 9),
      col('Otro horario', 'entero', 12),
      col('Recuperando', 'entero', 12),
      col('Faltas', 'entero', 9),
    ],
    sesiones.map((sesion) => [
      sesion.fecha,
      nombreDelDia(sesion.clase.diaSemana),
      horario(sesion.horaInicio, sesion.horaFin),
      NOMBRE_DEL_TIPO_DE_SESION[sesion.tipo],
      NOMBRE_NIVEL[sesion.clase.nivel],
      // Una sesión de un horario sin clase no tiene entrenador (038a, criterio 12).
      sesion.entrenador === null
        ? 'Sin entrenador asignado'
        : `${sesion.entrenador.nombres} ${sesion.entrenador.apellidos}`,
      sesion.asistentes,
      sesion.puntuales,
      sesion.tardes,
      sesion.deOtroHorario,
      sesion.recuperando,
      sesion.faltas,
    ]),
    null,
  );
  // Por día y hora (038b, criterio 36): solo cuando se mide toda la hora (sin filtros de clase, nivel o entrenador).
  const porHoraTabla =
    porHora === null
      ? null
      : tabla(
          null,
          [
            col('Día', 'texto', 12),
            col('Horario', 'texto', 14),
            col('Fechas', 'entero', 9),
            col('Cupo', 'entero', 8),
            col('Asistentes', 'entero', 11),
            col('Promedio por fecha', 'decimal', 12),
            col('Ocupación', 'porcentaje', 11),
          ],
          porHora.map((fila) => [
            nombreDelDia(fila.diaSemana),
            horario(fila.horaInicio, horaFinDe(fila.horaInicio as Bloque)),
            fila.fechas,
            fila.cupo,
            fila.asistentes,
            fila.promedioPorFecha,
            fila.porcentajeOcupacion,
          ]),
          null,
        );
  return documento(
    'Asistencia general',
    respuesta,
    contexto,
    [
      { nombre: 'Por clase', tablas: [porClaseTabla] },
      { nombre: 'Sesiones', tablas: [sesionesTabla] },
      ...(porHoraTabla === null ? [] : [{ nombre: 'Por hora', tablas: [porHoraTabla] }]),
    ],
    {
      periodo: textoDelPeriodo(respuesta.desde, respuesta.hasta),
      filtros: filtrosEnPalabras(respuesta.filtros, contexto.etiquetas),
    },
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// R5 · Asistencia por alumno
// ---------------------------------------------------------------------------------------------------------------------

/** Lo que dice de una asistencia o de una falta, en palabras y sin el motivo de un registro posterior (criterio 9). */
function observaciones(registro: RegistroDeAsistencia | RegistroDeFalta): string {
  const notas: string[] = [];
  if (registro.recuperacion !== undefined)
    notas.push(`Recuperación de cierre (clase del ${fechaCorta(registro.recuperacion.fechaCerrada)})`);
  if (registro.recuperacionAgendada !== undefined)
    notas.push(`Recuperación agendada (clases de ${mesEnPalabras(registro.recuperacionAgendada.mesOrigen)})`);
  if (registro.claseExtra === true) notas.push('Clase extra');
  if (registro.tipo === 'ASISTENCIA') {
    if (registro.fueraDeHorario === true) notas.push('Otro horario');
    if (registro.sinPago === true) notas.push('Sin pago');
    if (registro.faltaCubierta) notas.push('Cubrió una falta');
  }
  return notas.join('; ');
}

export function documentoDeAsistenciaAlumno(
  respuesta: RespuestaAsistenciaAlumno,
  contexto: ContextoDeAsistencia,
): DocumentoDeReporte {
  const { alumno, meses, totales } = respuesta;
  const hayRegistros = meses.some((mes) => mes.registros.length > 0);
  const delAlumno = tabla(
    'Alumno',
    [col('Nombres', 'texto', 24), col('Apellidos', 'texto', 24), col('Nivel', 'texto', 14), col('Estado', 'texto', 16)],
    [[alumno.nombres, alumno.apellidos, NOMBRE_NIVEL[alumno.nivel], NOMBRE_DEL_ESTADO_DEL_ALUMNO[alumno.estado]]],
    null,
  );
  const porMes = tabla(
    'Totales por mes',
    [
      col('Mes', 'mes', 22),
      col('Clases del plan', 'entero', 14),
      col('Clases usadas', 'entero', 13),
      col('Clases restantes', 'entero', 15),
      col('Asistencias', 'entero', 12),
      col('Puntuales', 'entero', 11),
      col('Tardes', 'entero', 9),
      col('Faltas', 'entero', 9),
      col('Código QR', 'entero', 10),
      col('Manuales', 'entero', 10),
    ],
    meses.map((mes) => [
      mes.mes,
      mes.matricula?.clasesTotales ?? null,
      mes.matricula?.clasesUsadas ?? null,
      mes.matricula?.clasesRestantes ?? null,
      mes.totales.asistencias,
      mes.totales.puntuales,
      mes.totales.tardes,
      mes.totales.faltas,
      mes.totales.qr,
      mes.totales.manuales,
    ]),
    [
      'Total',
      null,
      null,
      null,
      totales.asistencias,
      totales.puntuales,
      totales.tardes,
      totales.faltas,
      totales.qr,
      totales.manuales,
    ],
  );
  const filasDeRegistros: CeldaDeReporte[][] = meses.flatMap((mes) =>
    mes.registros.map((registro): CeldaDeReporte[] =>
      registro.tipo === 'FALTA'
        ? [
            registro.fecha,
            horario(registro.clase.horaInicio, registro.clase.horaFin),
            'Falta',
            null,
            null,
            null,
            null,
            observaciones(registro),
          ]
        : [
            registro.fecha,
            horario(registro.clase.horaInicio, registro.clase.horaFin),
            'Asistencia',
            registro.horaLlegada,
            registro.estadoLlegada === 'PUNTUAL' ? 'Puntual' : 'Tarde',
            registro.metodo === 'QR' ? 'Código QR' : 'Manual',
            registro.registroPosterior ? 'Registro posterior' : null,
            observaciones(registro),
          ],
    ),
  );
  const registros = tabla(
    null,
    [
      col('Fecha', 'fecha', 12),
      col('Clase', 'texto', 14),
      col('Registro', 'texto', 12),
      col('Hora de llegada', 'texto', 14),
      col('Llegada', 'texto', 11),
      col('Método', 'texto', 12),
      col('Posterior', 'texto', 18),
      col('Observaciones', 'texto', 44),
    ],
    hayRegistros ? filasDeRegistros : [],
    null,
  );
  return documento(
    'Asistencia por alumno',
    respuesta,
    contexto,
    [
      { nombre: 'Resumen', tablas: [delAlumno, porMes] },
      { nombre: 'Registros', tablas: [registros] },
    ],
    // Los meses van como `MM/AAAA`: «Octubre de 2026» es el valor de la columna «Mes» del resumen y no se repite en el encabezado.
    { periodo: `De ${mesCorto(respuesta.desde)} a ${mesCorto(respuesta.hasta)}`, filtros: [] },
  );
}

const NOMBRE_DEL_ESTADO_DEL_ALUMNO = {
  ALUMNO_ACTIVO: 'Activo',
  ALUMNO_VENCIDO: 'Vencido',
  INACTIVO: 'Inactivo',
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// R7 · Mensualidades
// ---------------------------------------------------------------------------------------------------------------------

const NOMBRE_DE_LA_SIGUIENTE = { PAGADA: 'Pagada', EN_VERIFICACION: 'En verificación' } as const;

export function documentoDeMensualidades(
  respuesta: RespuestaMensualidades,
  contexto: ContextoDeAsistencia,
): DocumentoDeReporte {
  const { alumnos, totales } = respuesta;
  const alumnosTabla = tabla(
    null,
    [
      col('Apellidos', 'texto', 24),
      col('Nombres', 'texto', 22),
      col('Nivel', 'texto', 12),
      col('Estado', 'texto', 22),
      col('Mes pagado', 'texto', 11),
      col('Mes de la mensualidad', 'mes', 22),
      col('Plan', 'texto', 22),
      col('Clases', 'texto', 34),
      col('Clases usadas', 'entero', 12),
      col('Clases del plan', 'entero', 12),
      col('Mes siguiente', 'texto', 30),
    ],
    alumnos.map((alumno) => [
      alumno.apellidos,
      alumno.nombres,
      NOMBRE_NIVEL[alumno.nivel],
      NOMBRE_DE_ESTADO_DE_MENSUALIDAD[alumno.estado],
      alumno.mesPagado ? 'Sí' : 'No',
      alumno.mensualidad.mes,
      alumno.mensualidad.plan.nombre,
      alumno.mensualidad.clases
        .map((clase) => `${nombreDelDia(clase.diaSemana)} ${horario(clase.horaInicio, clase.horaFin)}`)
        .join(', '),
      alumno.mensualidad.clasesUsadas,
      alumno.mensualidad.clasesTotales,
      alumno.siguiente === null
        ? null
        : `${mesEnPalabras(alumno.siguiente.mes)}: ${NOMBRE_DE_LA_SIGUIENTE[alumno.siguiente.estado]}`,
    ]),
    null,
  );
  const hay = alumnos.length > 0;
  const totalesTabla = tabla(
    null,
    [col('Estado', 'texto', 30), col('Alumnos', 'entero', 12)],
    hay
      ? [
          [NOMBRE_DE_ESTADO_DE_MENSUALIDAD.AL_DIA, totales.AL_DIA],
          [NOMBRE_DE_ESTADO_DE_MENSUALIDAD.POR_VENCER, totales.POR_VENCER],
          [NOMBRE_DE_ESTADO_DE_MENSUALIDAD.VENCIDO, totales.VENCIDO],
          [NOMBRE_DE_ESTADO_DE_MENSUALIDAD.PENDIENTE_VERIFICACION, totales.PENDIENTE_VERIFICACION],
          ['Con el mes pagado', totales.conMesPagado],
        ]
      : [],
    null,
    SIN_DATOS,
  );
  return documento(
    'Mensualidades',
    respuesta,
    contexto,
    [
      { nombre: 'Alumnos', tablas: [alumnosTabla] },
      { nombre: 'Totales', tablas: [totalesTabla] },
    ],
    { periodo: mesEnPalabras(respuesta.desde), filtros: filtrosEnPalabras(respuesta.filtros, contexto.etiquetas) },
  );
}
