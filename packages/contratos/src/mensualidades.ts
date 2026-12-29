import { z } from 'zod';
import {
  diaSemanaSchema,
  diaYHoraSchema,
  fechaSchema,
  horaBloqueSchema,
  horarioElegidoSchema,
  nivelNatacionSchema,
} from './horario';
import { montoDeRachaSchema, montoSchema, respetaElTopeDeUnMes } from './dinero';
import { cantidadDeMesesSchema, cotizacionSchema, mesSchema, planPublicoSchema } from './inscripcion';
import { ajustarMontoSchema, metodoConComprobanteSchema, numeroOperacionSchema, pagoSchema } from './pagos';
import { periodoSchema } from './periodo';
import { textoVisibleSchema } from './texto';

/**
 * Mensualidades y renovación (spec 010a; HU-12, D-03, D-04, D-06). Los montos viajan como texto, nunca como número. Todos los cuerpos
 * son estrictos: la academia, el alumno (va en la dirección) y el estado no se aceptan del cliente. El monto ajustado solo entra como
 * `ajuste` (039).
 */

/** Cabecera con los datos del comprobante de una renovación en `PUT /api/alumnos/{id}/renovacion/comprobante` (criterio 7, DT-8). */
export const CABECERA_DATOS_RENOVACION = 'X-Renovacion-Datos';

/**
 * Largo máximo, en bytes, de la cabecera `X-Renovacion-Datos`: lleva además el mes, el plan y el horario (criterio 7) y, desde la 039, el motivo del ajuste (hasta 200 caracteres,
 * que escapados en ASCII ocupan hasta 1200 bytes).
 */
export const DATOS_RENOVACION_LARGO_MAXIMO = 4096;

/** El alumno de la oferta: lo que recepción necesita para elegir el plan y el horario. Sin DNI, datos médicos ni apoderado. */
const alumnoDeLaOfertaSchema = z.strictObject({
  id: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  nivel: nivelNatacionSchema,
  estado: z.enum(['ALUMNO_ACTIVO', 'ALUMNO_VENCIDO', 'INACTIVO']),
});

/** Una clase de una mensualidad: el día y la hora, tal como las lee la web y el ticket. `id` es `null` si el día y la hora aún no tienen clase con entrenador (038a, criterio 12). */
export const claseDeMensualidadSchema = z.strictObject({
  id: z.uuid().nullable(),
  diaSemana: diaSemanaSchema,
  horaInicio: horaBloqueSchema,
  horaFin: z.string(),
});
export type ClaseDeMensualidad = z.infer<typeof claseDeMensualidadSchema>;

/** Un día y una hora abiertos que el plan deja elegir (038b, criterio 27): con el cupo libre para este alumno y si el lugar le está apartado (D-06). Es la forma de `horasDelPlan` de «Cambiar horario». */
export const horaDeLaOfertaSchema = z.strictObject({
  diaSemana: diaSemanaSchema,
  horaInicio: horaBloqueSchema,
  horaFin: z.string(),
  /** El cupo libre de la hora ese día para este alumno en el mes pedido (sin contar su propio lugar; nunca negativo). */
  cuposRestantes: z.number().int().min(0),
  /** `true` si el alumno es titular de prioridad en ese día y hora (su lugar está apartado en el mes). */
  conPrioridad: z.boolean(),
});
export type HoraDeLaOferta = z.infer<typeof horaDeLaOfertaSchema>;

/**
 * Un día y una hora de la oferta de la renovación (039, criterio 37): `cuposRestantes` es el menor de la racha y `mesesSinCupo` los meses (`AAAA-MM`, en orden) sin lugar.
 * `conPrioridad` es `true` si el alumno es titular en alguno de los meses de la racha.
 */
export const horaDeRenovacionSchema = horaDeLaOfertaSchema.extend({ mesesSinCupo: z.array(mesSchema) });
export type HoraDeRenovacion = z.infer<typeof horaDeRenovacionSchema>;

/** Un plan de la oferta de la renovación, con los meses (`AAAA-MM`, en orden) en que se puede elegir (039, criterio 28). */
export const planDeRenovacionSchema = planPublicoSchema.extend({ meses: z.array(mesSchema) });
export type PlanDeRenovacion = z.infer<typeof planDeRenovacionSchema>;

/** `GET /api/alumnos/{id}/renovacion?mes=AAAA-MM&meses=N` (criterio 2; 039, criterios 37, 39 y 46). */
export const ofertaRenovacionSchema = z.strictObject({
  alumno: alumnoDeLaOfertaSchema,
  /** Los meses que se pueden renovar: de M a M+12 sin los que ya tienen una matrícula que ocupa cupo (pagada o en verificación). */
  mesesPermitidos: z.array(mesSchema),
  /** El primer mes de esta oferta: el pedido o, sin `mes`, el primero de `mesesPermitidos` (M si no queda ninguno). */
  mes: mesSchema,
  /** El último día del último mes pagado de la racha seguida que incluye M (o del último pagado antes de M), o `null` (039, criterio 46). */
  pagadoHasta: fechaSchema.nullable(),
  /** El día 1 del primer mes pagado posterior que no está en esa racha, o `null`. */
  proximoInicio: fechaSchema.nullable(),
  /** La matrícula del alumno del mes en curso (la vigente o la que está en verificación), o `null`. */
  mensualidadActual: z
    .strictObject({
      mes: mesSchema,
      plan: z.strictObject({ id: z.uuid(), nombre: z.string() }),
      clases: z.array(claseDeMensualidadSchema),
    })
    .nullable(),
  /** Los planes que valen en toda la racha pedida y para el nivel del alumno. Vacío si el `mes` no está permitido. */
  planes: z.array(planDeRenovacionSchema),
  /** Vacío si el `mes` no está permitido. Solo horas abiertas en los días y franjas de algún plan de la oferta, por día y hora. */
  horas: z.array(horaDeRenovacionSchema),
});
export type OfertaRenovacion = z.infer<typeof ofertaRenovacionSchema>;

/** `POST /api/alumnos/{id}/renovacion/cotizacion` (criterio 5). */
export const cotizarRenovacionSchema = z.strictObject({
  mes: mesSchema,
  meses: cantidadDeMesesSchema,
  planId: z.uuid('El plan no es válido.'),
  horario: horarioElegidoSchema,
});
export type CotizarRenovacion = z.infer<typeof cotizarRenovacionSchema>;

/** `{ cotizacion }`. */
export const respuestaCotizacionRenovacionSchema = z.strictObject({
  cotizacion: cotizacionSchema,
});
export type RespuestaCotizacionRenovacion = z.infer<typeof respuestaCotizacionRenovacionSchema>;

/** `POST /api/alumnos/{id}/renovacion/efectivo` (criterio 6): la clave del intento y el total que la web mostró a quien cobra. */
export const renovarEnEfectivoSchema = z
  .strictObject({
    claveIdempotencia: z.uuid('La clave del cobro no es válida.'),
    mes: mesSchema,
    meses: cantidadDeMesesSchema,
    planId: z.uuid('El plan no es válido.'),
    horario: horarioElegidoSchema,
    montoMostrado: montoDeRachaSchema,
    /** El ajuste del total, opcional (039, criterio 10): pide `AJUSTAR_MONTO_COBRO`; con él, `montoMostrado` es el monto ajustado. */
    ajuste: ajustarMontoSchema.optional(),
  })
  .refine((datos) => respetaElTopeDeUnMes(datos.meses, datos.montoMostrado), {
    path: ['montoMostrado'],
    message: 'El monto debe ser como máximo 100000.00.',
  });
export type RenovarEnEfectivo = z.infer<typeof renovarEnEfectivoSchema>;

/** Los datos de `X-Renovacion-Datos` (criterio 7): los de `datosComprobanteSchema` de la 007b y los de la renovación. */
export const datosRenovacionComprobanteSchema = z
  .strictObject({
    claveIdempotencia: z.uuid('La clave del comprobante no es válida.'),
    mes: mesSchema,
    meses: cantidadDeMesesSchema,
    planId: z.uuid('El plan no es válido.'),
    horario: horarioElegidoSchema,
    metodo: metodoConComprobanteSchema,
    numeroOperacion: numeroOperacionSchema,
    monto: montoDeRachaSchema,
    fechaOperacion: fechaSchema,
    /** El ajuste del total, opcional (039, criterio 10): pide `AJUSTAR_MONTO_COBRO`; con él, `monto` es el monto ajustado. */
    ajuste: ajustarMontoSchema.optional(),
  })
  .refine((datos) => datos.meses >= 2 || montoSchema.safeParse(datos.monto).success, {
    path: ['monto'],
    message: 'El monto debe tener como máximo 99999.99.',
  });
export type DatosRenovacionComprobante = z.infer<typeof datosRenovacionComprobanteSchema>;

/** La renovación registrada (criterio 11). Sin DNI, token, datos médicos, apoderado ni clave del archivo. */
export const renovacionRegistradaSchema = z.strictObject({
  matriculaId: z.uuid(),
  periodo: periodoSchema,
  estado: z.enum(['VIGENTE', 'EN_VERIFICACION']),
  plan: z.strictObject({ id: z.uuid(), nombre: z.string() }),
  clases: z.array(claseDeMensualidadSchema),
  /** Con varios meses (039b), `fechaInicio` y `fechaFin` cubren todo el periodo: del primer mes al último. */
  fechaInicio: fechaSchema,
  fechaFin: fechaSchema,
  /** Las clases de UN mes (cada mes tiene las suyas), no la suma del periodo. */
  clasesTotales: z.number().int(),
  /** El total cobrado o por verificar, con dos decimales. */
  total: z.string().regex(/^[0-9]+\.[0-9]{2}$/),
  /** Los días y horas en los que usó su prioridad (era titular en ellos), por día y hora. */
  conPrioridad: z.array(diaYHoraSchema),
});
export type RenovacionRegistrada = z.infer<typeof renovacionRegistradaSchema>;

/** `201` del registro (o `200` con `repetida: true` si ya estaba, criterio 12). */
export const respuestaRenovacionSchema = z.strictObject({
  renovacion: renovacionRegistradaSchema,
  pago: pagoSchema,
  repetida: z.boolean(),
});
export type RespuestaRenovacion = z.infer<typeof respuestaRenovacionSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------
// 010b · Estados de la mensualidad y listado (HU-11)
// ---------------------------------------------------------------------------------------------------------------------------------

/** Los estados de la mensualidad de un alumno en un mes (criterio 24, HU-11). */
export const ESTADOS_MENSUALIDAD = ['AL_DIA', 'POR_VENCER', 'VENCIDO', 'PENDIENTE_VERIFICACION'] as const;
export const estadoMensualidadSchema = z.enum(ESTADOS_MENSUALIDAD);
export type EstadoMensualidad = z.infer<typeof estadoMensualidadSchema>;

/** El primer mes que acepta el listado (criterio 25): `2000-01`. El tope, el mes en curso de Lima, lo comprueba el servicio con el reloj. */
export const PRIMER_MES_DEL_LISTADO = '2000-01';
const PATRON_DE_MES = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

/**
 * Los parámetros de `GET /api/mensualidades` (criterio 25). Todos son opcionales y el esquema es estricto: uno que no se define (como una
 * academia), repetido o con otra forma es un 400 `SOLICITUD_INVALIDA` con el campo. La academia sale siempre de la sesión.
 */
export const consultaListadoMensualidadesSchema = z.strictObject({
  // La cota solo se comprueba si el formato es válido: un mes mal escrito da un solo error, el del formato.
  mes: mesSchema
    .refine((mes) => !PATRON_DE_MES.test(mes) || mes >= PRIMER_MES_DEL_LISTADO, {
      message: 'El mes no puede ser anterior a 2000-01.',
    })
    .optional(),
  estado: estadoMensualidadSchema.optional(),
  planId: z.uuid('El plan no es válido.').optional(),
  nivel: nivelNatacionSchema.optional(),
  claseId: z.uuid('La clase no es válida.').optional(),
  /** Solo a este alumno (la ficha del alumno): uno de otra academia o que no existe da la lista vacía. */
  alumnoId: z.uuid('El alumno no es válido.').optional(),
});
export type ConsultaListadoMensualidades = z.infer<typeof consultaListadoMensualidadesSchema>;

/** La mensualidad que muestra una fila: la del mes del listado o, si el alumno está vencido, la del mes anterior (criterio 25). */
export const mensualidadDelListadoSchema = z.strictObject({
  mes: mesSchema,
  plan: z.strictObject({ id: z.uuid(), nombre: z.string() }),
  clases: z.array(claseDeMensualidadSchema),
  clasesUsadas: z.number().int().min(0),
  clasesTotales: z.number().int().min(0),
});
export type MensualidadDelListado = z.infer<typeof mensualidadDelListadoSchema>;

/** Una fila del listado: sin DNI, datos médicos ni apoderado (DT-14, Ley 29733). */
export const filaDelListadoMensualidadesSchema = z.strictObject({
  alumnoId: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  nivel: nivelNatacionSchema,
  estado: estadoMensualidadSchema,
  mensualidad: mensualidadDelListadoSchema,
  /** La mensualidad del mes siguiente (solo si el mes del listado es el mes en curso): pagada, en verificación o ninguna (`null`). */
  siguiente: z.strictObject({ mes: mesSchema, estado: z.enum(['PAGADA', 'EN_VERIFICACION']) }).nullable(),
  /** «Pagado hasta» del alumno con la fecha de hoy, sea cual sea el mes del listado (039, criterio 46). */
  pagadoHasta: fechaSchema.nullable(),
  proximoInicio: fechaSchema.nullable(),
});
export type FilaDelListadoMensualidades = z.infer<typeof filaDelListadoMensualidadesSchema>;

/** `GET /api/mensualidades` (criterio 25). `totales` cuenta por estado a todos los alumnos que cumplen los filtros, menos el de `estado`. */
export const listadoMensualidadesSchema = z.strictObject({
  mes: mesSchema,
  hoy: fechaSchema,
  totales: z.strictObject({
    AL_DIA: z.number().int().min(0),
    POR_VENCER: z.number().int().min(0),
    VENCIDO: z.number().int().min(0),
    PENDIENTE_VERIFICACION: z.number().int().min(0),
  }),
  alumnos: z.array(filaDelListadoMensualidadesSchema),
  /** `true` si hay más filas de las que se devuelven (como mucho 500, DT-14). */
  hayMas: z.boolean(),
});
export type ListadoMensualidades = z.infer<typeof listadoMensualidadesSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------
// 043a · «Por empezar» y «Por reactivar» (criterio 19, P-1)
// ---------------------------------------------------------------------------------------------------------------------------------

/** Un alumno que no tiene ninguno de los cuatro estados en el mes en curso y sí un mes pagado que todavía no empieza. */
export const alumnoPorEmpezarSchema = z.strictObject({
  alumnoId: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  nivel: nivelNatacionSchema,
  plan: z.strictObject({ id: z.uuid(), nombre: z.string() }),
  /** El día 1 del primer mes pagado que viene (el `proximoInicio` de la 039). */
  fechaInicio: fechaSchema,
});
export type AlumnoPorEmpezar = z.infer<typeof alumnoPorEmpezarSchema>;

/** Un alumno bloqueado que ya pagó y espera que recepción reactive su cuenta. */
export const alumnoPorReactivarSchema = z.strictObject({
  alumnoId: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  nivel: nivelNatacionSchema,
  bloqueadaDesde: fechaSchema,
  pagadoHasta: fechaSchema.nullable(),
});
export type AlumnoPorReactivar = z.infer<typeof alumnoPorReactivarSchema>;

/** `GET /api/mensualidades/aparte`: las dos listas, por apellidos y nombres, con como mucho 500 alumnos cada una y `hayMas`. */
export const mensualidadesAparteSchema = z.strictObject({
  hoy: fechaSchema,
  porEmpezar: z.strictObject({ alumnos: z.array(alumnoPorEmpezarSchema), hayMas: z.boolean() }),
  porReactivar: z.strictObject({ alumnos: z.array(alumnoPorReactivarSchema), hayMas: z.boolean() }),
});
export type MensualidadesAparte = z.infer<typeof mensualidadesAparteSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------
// 010c · Cambio de horario (HU-03, RN-08)
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * `POST /api/matriculas/{id}/horario` (criterio 35): el horario que tendrá la matrícula (todos los días, no solo los que cambian) y el motivo, de 3 a 200
 * caracteres visibles. Estricto: la academia, el alumno, el plan y los montos no se aceptan del cliente; la matrícula va en la dirección.
 */
export const APLICAR_CAMBIO_A = ['SOLO_ESTE_MES', 'DESDE_ESTE_MES'] as const;
export type AplicarCambioA = (typeof APLICAR_CAMBIO_A)[number];

export const cambiarHorarioSchema = z.strictObject({
  horario: horarioElegidoSchema,
  motivo: textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: 200 }),
  /** `SOLO_ESTE_MES` (por defecto): la matrícula de la dirección. `DESDE_ESTE_MES`: ese mes y todos los siguientes ya registrados (039, criterio 42; P-5). */
  aplicarA: z.enum(APLICAR_CAMBIO_A, 'Elige «Solo este mes» o «Este mes y los siguientes».').optional(),
});
export type CambiarHorario = z.infer<typeof cambiarHorarioSchema>;

/** La matrícula después del cambio. Sin DNI, nombres, plan ni pagos: el dinero y las clases del mes no cambian (criterio 37). */
export const respuestaCambioHorarioSchema = z.strictObject({
  matricula: z.strictObject({
    id: z.uuid(),
    mes: mesSchema,
    clases: z.array(claseDeMensualidadSchema),
    clasesTotales: z.number().int().min(0),
    clasesUsadas: z.number().int().min(0),
    /** Las clases del nuevo horario que quedan en el mes de la matrícula desde «ahora» (o desde el día 1 si es de un mes futuro). */
    ocurrenciasRestantes: z.number().int().min(0),
  }),
  /**
   * Los meses (`AAAA-MM`, en orden) que se cambiaron: el de `matricula` y, con `DESDE_ESTE_MES`, los siguientes. Sin cambios, vacío. La API de «Cambiar horario» lo envía siempre; es opcional en el esquema
   * porque la matrícula sola (la que devuelve el cambio de nivel, 029) también lo cumple.
   */
  mesesCambiados: z.array(mesSchema).optional(),
});
export type RespuestaCambioHorario = z.infer<typeof respuestaCambioHorarioSchema>;

/**
 * `GET /api/alumnos/{id}/horario` (criterio 46, DT-38): las matrículas del alumno cuyo horario se puede cambiar (de cualquier mes desde M, `VIGENTE` o en
 * verificación), cada una con su plan tal como está hoy, sus clases actuales y las horas que el plan deja elegir con su cupo para este alumno (sin contar
 * la matrícula que se cambia). Sin DNI, nombres, datos médicos, apoderado, montos ni datos de otros alumnos.
 */
export const matriculaDelHorarioSchema = z.strictObject({
  id: z.uuid(),
  mes: mesSchema,
  /** El estado de la matrícula (no el de la mensualidad de HU-11): `VIGENTE`, o `EN_VERIFICACION` si espera la aprobación de su pago. */
  estado: z.enum(['VIGENTE', 'EN_VERIFICACION']),
  plan: z.strictObject({
    id: z.uuid(),
    nombre: z.string(),
    vecesPorSemana: z.number().int(),
    diasPermitidos: z.array(diaSemanaSchema),
    franjasPermitidas: z.array(horaBloqueSchema),
  }),
  /** Las clases actuales de la matrícula, por día y hora. */
  clases: z.array(claseDeMensualidadSchema),
  clasesTotales: z.number().int().min(0),
  clasesUsadas: z.number().int().min(0),
  /** Las horas abiertas en los días y franjas del plan, por día y hora (038b, criterio 27). */
  horasDelPlan: z.array(horaDeLaOfertaSchema),
});
export type MatriculaDelHorario = z.infer<typeof matriculaDelHorarioSchema>;

export const horarioDelAlumnoSchema = z.strictObject({
  alumno: z.strictObject({ id: z.uuid(), nivel: nivelNatacionSchema }),
  /** Ordenadas por mes; vacío si el alumno no tiene ninguna que se pueda cambiar. */
  matriculas: z.array(matriculaDelHorarioSchema),
});
export type HorarioDelAlumno = z.infer<typeof horarioDelAlumnoSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------
// 029 · Cambio de nivel directo por recepción, con clases opcionales (HU-03, HU-21, RN-11, RN-22)
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * `POST /api/alumnos/{id}/cambio-de-nivel` (criterio 2.2 del lote 029): `nivelActual` es el que vio quien cambia (control optimista), `nivel` el nuevo (distinto), el
 * motivo de 3 a 200 caracteres visibles y, si se quiere, `horario`: los días y horas de UNA matrícula con las reglas del cambio de horario (010c). Estricto: la academia, el
 * alumno (va en la dirección) y el estado no se aceptan del cliente.
 */
export const cambiarNivelSchema = z
  .strictObject({
    nivelActual: nivelNatacionSchema,
    nivel: nivelNatacionSchema,
    motivo: textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: 200 }),
    horario: z.strictObject({ matriculaId: z.uuid(), horario: horarioElegidoSchema }).optional(),
  })
  .refine((cuerpo) => cuerpo.nivel !== cuerpo.nivelActual, {
    path: ['nivel'],
    message: 'El nivel nuevo debe ser distinto del actual.',
  });
export type CambiarNivel = z.infer<typeof cambiarNivelSchema>;

/** `200` del cambio de nivel: el nivel del alumno y, si vino `horario`, la matrícula tal como queda (la misma forma que la respuesta del cambio de horario); si no, `null`. */
export const respuestaCambiarNivelSchema = z.strictObject({
  alumno: z.strictObject({ id: z.uuid(), nivel: nivelNatacionSchema }),
  matricula: respuestaCambioHorarioSchema.shape.matricula.nullable(),
});
export type RespuestaCambiarNivel = z.infer<typeof respuestaCambiarNivelSchema>;

/** Una matrícula modificable en la lectura del cambio de nivel: la del horario más `planAplica` (¿el plan se ofrece para el nivel nuevo?). Si no aplica, `horasDelPlan` es `[]`. */
export const matriculaDelCambioDeNivelSchema = matriculaDelHorarioSchema.extend({ planAplica: z.boolean() });
export type MatriculaDelCambioDeNivel = z.infer<typeof matriculaDelCambioDeNivelSchema>;

/**
 * `GET /api/alumnos/{id}/cambio-de-nivel?nivel={N}` (criterio 2.1 del lote 029): lo que la pantalla de «Cambiar nivel» necesita. `recomendacionPendiente` es la de la 013
 * del alumno (el cambio directo no la toca), o `null`. Sin DNI, datos médicos ni datos de otros alumnos.
 */
export const opcionesCambioDeNivelSchema = z.strictObject({
  alumno: z.strictObject({ id: z.uuid(), nivel: nivelNatacionSchema }),
  /** El nivel pedido (N). */
  nivel: nivelNatacionSchema,
  recomendacionPendiente: z.strictObject({ id: z.uuid(), nivelPropuesto: nivelNatacionSchema }).nullable(),
  /** Ordenadas por mes; vacío si el alumno no tiene ninguna que se pueda cambiar. */
  matriculas: z.array(matriculaDelCambioDeNivelSchema),
});
export type OpcionesCambioDeNivel = z.infer<typeof opcionesCambioDeNivelSchema>;

/** La consulta del `GET` (criterio 2.1): `?nivel=` obligatorio. No es estricta: el resto de los parámetros se ignora (`?academiaId=` no cambia nada). */
export const consultaCambioDeNivelSchema = z.object({ nivel: nivelNatacionSchema });
export type ConsultaCambioDeNivel = z.infer<typeof consultaCambioDeNivelSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------
// 039 · Liberar meses pagados (criterio 45, P-4)
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * `POST /api/alumnos/{id}/meses-pagados/liberacion` (criterio 45): cancela las matrículas `VIGENTE` del mes `desde` en adelante; `desde` debe ser posterior al mes en curso (lo comprueba el
 * servicio con el reloj, 400). No devuelve dinero. Estricto: la academia y el alumno (va en la dirección) no se aceptan del cliente.
 */
export const liberarMesesSchema = z.strictObject({
  desde: mesSchema,
  motivo: textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: 200 }),
});
export type LiberarMeses = z.infer<typeof liberarMesesSchema>;

/** `200`: los meses (`AAAA-MM`, en orden) que se liberaron ahora; vacío si ya estaban liberados (repetir no escribe). */
export const respuestaLiberarMesesSchema = z.strictObject({ mesesLiberados: z.array(mesSchema) });
export type RespuestaLiberarMeses = z.infer<typeof respuestaLiberarMesesSchema>;
