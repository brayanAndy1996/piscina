import {
  type ActorSinPersona,
  CAMPOS_CONFIGURACION,
  CAMPOS_DATOS_DE_PAGO,
  CLAVES_CONFIGURACION,
  type RolUsuario,
  type TipoDeAuditoria,
  TIPOS_DE_AUDITORIA,
} from '@aquagestion/contratos';
import {
  campo,
  camposEditados,
  clasesExtra,
  conPrioridad,
  conteo,
  cuantos,
  cuposPorHora,
  type Dato,
  delPago,
  esperadoDelCierre,
  horario,
  marca,
  meses,
  mesesOMes,
  recuperacionOExtra,
  referencia,
} from './datos';
import {
  conUnidad,
  dia,
  entero,
  fecha,
  type Formato,
  hora,
  instante,
  lista,
  mes,
  mesOFecha,
  monto,
  nivel,
  palabra,
  referido,
  siNo,
  texto,
} from './formato';

/**
 * El catálogo de la auditoría (spec 036, tabla «Catálogo»): la lista cerrada de operaciones con su nombre, su tipo, qué datos se ven y si se ve el motivo. **Lo que no
 * está aquí no se ve** (DT-2). Toda historia que registre una operación nueva la agrega aquí y en la tabla de la spec (una prueba lee el código y lo exige).
 */

/** Cómo se llama quien no es una persona del personal (criterio 5): en la columna «Quién» y en el filtro. */
export const NOMBRE_DE_ACTOR_SIN_PERSONA: Readonly<Record<ActorSinPersona, string>> = {
  WEB: 'Persona desde la web',
  AQUAGESTION: 'Mybra Tech',
  SISTEMA: 'Sistema',
};

/** Columna «Motivo»: `SI`, detalle y Excel; `PANTALLA`, solo el detalle; `NO`, nunca; `-`, la operación no guarda motivo. */
export type MotivoDelCatalogo = 'SI' | 'PANTALLA' | 'NO' | '-';

export interface Operacion {
  readonly nombre: string;
  readonly tipo: Exclude<TipoDeAuditoria, 'OTRAS'>;
  readonly motivo: MotivoDelCatalogo;
  readonly datos: readonly Dato[];
  /** Claves que se conocen y no se muestran (ids, DNI, código, medidas…): no dan el aviso de dato desconocido. */
  readonly ocultos: readonly string[];
}

const op = (
  nombre: string,
  tipo: Operacion['tipo'],
  motivo: MotivoDelCatalogo,
  datos: readonly Dato[] = [],
  ocultos: readonly string[] = [],
): Operacion => ({ nombre, tipo, motivo, datos, ocultos });

// ---------------------------------------------------------------------------------------------------------------------
// Las palabras de los estados, métodos y roles (las mismas que usa el sistema)
// ---------------------------------------------------------------------------------------------------------------------

const conceptos = palabra({
  INSCRIPCION: 'Inscripción',
  MENSUALIDAD: 'Mensualidad',
  CLASE_PARTICULAR: 'Clase particular',
  EGRESO_MENOR: 'Egreso menor',
  PAGO_ENTRENADOR: 'Pago a entrenador',
  AJUSTE: 'Ajuste',
});
const metodos = palabra({ EFECTIVO: 'Efectivo', YAPE: 'Yape', TRANSFERENCIA: 'Transferencia' });
const estadoDePago = palabra({
  PENDIENTE_VERIFICACION: 'Pendiente de verificación',
  CONFIRMADO: 'Confirmado',
  RECHAZADO: 'Rechazado',
});
const estadoDeSolicitud = palabra({
  PENDIENTE_PAGO: 'Pendiente de pago',
  VENCIDA: 'Vencida',
  CANCELADA: 'Cancelada',
  CONFIRMADA: 'Pago confirmado',
  EN_VERIFICACION: 'Comprobante en revisión',
  PAGO_RECHAZADO: 'Pago rechazado',
});
const estadoDePropuesta = palabra({
  PENDIENTE: 'Pendiente',
  CONFIRMADA: 'Confirmada',
  RECHAZADA: 'Rechazada',
  REEMPLAZADA: 'Reemplazada',
  ANULADA: 'Anulada',
});
const estadoDeCambioDeNivel = palabra({ PENDIENTE: 'Pendiente', APROBADA: 'Aprobada', RECHAZADA: 'Rechazada' });
const estadoDeFoto = palabra({
  SUBIENDO: 'Subiendo',
  PENDIENTE: 'Pendiente',
  VISIBLE: 'Visible',
  RECHAZADA: 'Rechazada',
  DESCARTADA: 'Descartada',
  ELIMINADA: 'Eliminada',
});
const estadoDeClaseParticular = palabra({
  CREADA: 'Creada',
  AUTORIZADA: 'Autorizada',
  PAGADA: 'Pagada',
  REALIZADA: 'Realizada',
  CANCELADA: 'Cancelada',
});
const estadoDeCuenta = palabra({ ACTIVO: 'Activo', INACTIVO: 'Inactivo' });
const estadoDeAgendada = palabra({ AGENDADA: 'Agendada', CANCELADA: 'Cancelada' });
const estadoDeRecuperable = palabra({ VIGENTE: 'Vigente', ANULADA: 'Anulada' });
const estadoDeCierre = palabra({ VIGENTE: 'Vigente', ANULADO: 'Anulado' });
const estadoDePagoAEntrenador = palabra({ CANCELADO: 'Cancelado', ANULADO: 'Anulado' });
export const NOMBRE_DE_ROL: Readonly<Record<RolUsuario, string>> = {
  ADMIN: 'Administrador',
  SECRETARIA: 'Secretaria',
  ENTRENADOR: 'Entrenador',
  ALUMNO: 'Alumno',
};
const roles = palabra(NOMBRE_DE_ROL);
const llegada = palabra({ PUNTUAL: 'Puntual', TARDE: 'Tarde' });
const tipoDeEntrenador = palabra({ TITULAR: 'Titular', REEMPLAZO: 'Reemplazo' });
const resultadoDeCierre = palabra({
  CUADRA: 'Cuadra',
  SOBRANTE: 'Sobrante',
  FALTANTE: 'Faltante',
  MIXTO: 'Sobra y falta',
});
/** Un color guardado (`#` y seis hexadecimales). */
const color: Formato = (valor) => (typeof valor === 'string' && /^#[0-9a-f]{6}$/.test(valor) ? valor : null);
const causaDeCierre = palabra({ FERIADO: 'Feriado', MANTENIMIENTO: 'Mantenimiento', OTRO: 'Otro' });

/** El «quién» de los filtros de una descarga: un actor sin persona con su nombre, o la persona por el suyo. */
const quienDelFiltro: Formato = (valor, contexto) =>
  typeof valor === 'string' && Object.hasOwn(NOMBRE_DE_ACTOR_SIN_PERSONA, valor)
    ? NOMBRE_DE_ACTOR_SIN_PERSONA[valor as ActorSinPersona]
    : referido('persona')(valor, contexto);

// ---------------------------------------------------------------------------------------------------------------------
// Datos que comparten varias operaciones
// ---------------------------------------------------------------------------------------------------------------------

const clase = referencia('claseId', 'Clase', 'clase', referido('clase'));
const caja = referencia('cajaId', 'Caja', 'caja', referido('caja'));
const alumno = referencia('alumnoId', 'Alumno', 'alumno', referido('alumno'));
const entrenador = (opcional = false): Dato =>
  referencia('entrenadorId', 'Entrenador', 'persona', referido('persona'), { opcional });
const plan = referencia('planId', 'Plan', 'plan', referido('plan'));
const estado = (formato: Formato): Dato => campo('estado', 'Estado', formato);
const fechaDe = campo('fecha', 'Fecha', fecha);
const metodoDe = campo('metodo', 'Método', metodos);
const montoDe = campo('monto', 'Monto', monto);

/** Los datos de una clase particular: en una edición solo los que cambiaron. */
const datosDeClaseParticular = (opcional: boolean): readonly Dato[] => [
  { ...alumno, opcional },
  entrenador(opcional),
  campo('fecha', 'Fecha', fecha, { opcional }),
  campo('horaInicio', 'Hora', hora, { opcional }),
  campo('duracionMinutos', 'Duración', conUnidad('minutos'), { opcional }),
  campo('precio', 'Precio', monto, { opcional }),
];

const DATOS_DE_PLAN: readonly Dato[] = [
  campo('nombre', 'Nombre', texto, { opcional: true }),
  campo('vecesPorSemana', 'Veces por semana', entero, { opcional: true }),
  campo('clasesPorMes', 'Clases', entero, { opcional: true }),
  campo('duracionMinutos', 'Duración', conUnidad('minutos'), { opcional: true }),
  campo('precio', 'Precio', monto, { opcional: true }),
  campo('diasPermitidos', 'Días', lista(dia), { opcional: true }),
  campo('franjasPermitidas', 'Horas', lista(hora), { opcional: true }),
  campo('nivelesAplicables', 'Niveles', lista(nivel), { opcional: true }),
  campo('vigenciaInicio', 'Vigente desde', mesOFecha, { opcional: true }),
  campo('vigenciaFin', 'Vigente hasta', mesOFecha, { opcional: true }),
  campo('activo', 'Activo', siNo, { opcional: true }),
];

const DATOS_DE_CLASE: readonly Dato[] = [
  campo('nivel', 'Nivel', nivel, { opcional: true }),
  campo('diaSemana', 'Día', dia, { opcional: true }),
  campo('horaInicio', 'Hora de inicio', hora, { opcional: true }),
  campo('horaFin', 'Hora de fin', hora, { opcional: true }),
  entrenador(true),
  campo('activo', 'Activa', siNo, { opcional: true }),
  campo('vigenciaInicio', 'Vigente desde', mesOFecha, { opcional: true }),
  campo('vigenciaFin', 'Vigente hasta', mesOFecha, { opcional: true }),
];

/** Las opciones de «Configuración», con el nombre que tienen en esa pantalla. */
const DATOS_DE_CONFIGURACION: readonly Dato[] = [...CAMPOS_CONFIGURACION, ...CAMPOS_DATOS_DE_PAGO].map((opcion) => {
  const definicion = CLAVES_CONFIGURACION[opcion];
  const formato = definicion.tipo === 'entero' ? conUnidad(definicion.unidad) : texto;
  return campo(opcion, definicion.etiqueta, formato, { opcional: true });
});

/** El horario de un cierre por horas: sin valor cuando es todo el día. */
const horaDelCierre = (clave: string, nombre: string): Dato => ({
  nombre,
  claves: [clave],
  opcional: true,
  renglones: (lado, contexto) =>
    lado[clave] === null || lado[clave] === undefined ? [] : campo(clave, nombre, hora).renglones(lado, contexto),
});

const DATOS_DE_APROBACION = (formato: Formato): readonly Dato[] => [estado(formato), entrenador()];
const IMAGEN = (clave: 'tieneLogo' | 'tieneQr', nombre: string): readonly Dato[] => [campo(clave, nombre, siNo)];
const OCULTOS_DE_IMAGEN = ['ancho', 'alto', 'sha256'];
/** Las imágenes de fondo (048b): la forma y si había imagen. */
const DATOS_DE_FONDO: readonly Dato[] = [
  campo('forma', 'Pantalla', palabra({ escritorio: 'Escritorio', celular: 'Celular' })),
  campo('tieneFondo', 'Imagen de fondo', siNo),
];
const OCULTOS_DE_FONDO = ['ancho', 'alto'];
const RECUPERACION_DE_CIERRE: readonly Dato[] = [clase, fechaDe, campo('horaInicio', 'Hora', hora)];

// ---------------------------------------------------------------------------------------------------------------------
// Las operaciones
// ---------------------------------------------------------------------------------------------------------------------

const OPERACIONES: Readonly<Record<string, Operacion>> = {
  // --- Caja ---
  CAJA_ABIERTA: op('Abrió la caja', 'CAJA', '-', [fechaDe, campo('montoInicial', 'Monto inicial', monto)]),
  CAJA_INGRESO_REGISTRADO: op(
    'Ingreso en la caja',
    'CAJA',
    '-',
    [caja, campo('numero', 'Número', entero), campo('concepto', 'Concepto', conceptos), metodoDe, montoDe, alumno],
    ['pagoId'],
  ),
  CAJA_EGRESO_REGISTRADO: op('Egreso de la caja', 'CAJA', '-', [
    caja,
    campo('numero', 'Número', entero),
    campo('descripcion', 'Descripción', texto),
    montoDe,
    campo('comprobante', 'Comprobante', texto),
  ]),
  CAJA_AJUSTE_REGISTRADO: op('Ajuste de caja', 'CAJA', 'SI', [
    caja,
    campo('numero', 'Número', entero),
    campo('tipo', 'Suma o resta', palabra({ INGRESO: 'Suma', EGRESO: 'Resta' })),
    montoDe,
    referencia('cajaCorregidaId', 'Caja que corrige', 'caja', referido('caja')),
  ]),
  CAJA_CERRADA: op('Cerró la caja', 'CAJA', '-', [
    campo('numeroCierre', 'N.º de cierre', entero),
    esperadoDelCierre,
    campo('montoDeclarado', 'Declarado en efectivo', monto),
    campo('declaradoYape', 'Declarado en Yape', monto, { opcional: true }),
    campo('declaradoTransferencia', 'Declarado en transferencia', monto, { opcional: true }),
    campo('diferencia', 'Diferencia en efectivo', monto),
    campo('diferenciaYape', 'Diferencia en Yape', monto, { opcional: true }),
    campo('diferenciaTransferencia', 'Diferencia en transferencia', monto, { opcional: true }),
    campo('diferenciaTotal', 'Diferencia total', monto, { opcional: true }),
    conteo,
    campo('resultado', 'Resultado', resultadoDeCierre),
    campo('recibidoPor', 'Quién recibió', texto, { opcional: true }),
    campo('observacion', 'Observación', texto, { opcional: true }),
    campo('tardio', 'Cierre tardío', siNo),
  ]),

  // --- Pagos ---
  PAGO_REGISTRADO: op(
    'Cobro en efectivo',
    'PAGOS',
    '-',
    [
      campo('concepto', 'Concepto', conceptos),
      metodoDe,
      montoDe,
      campo('numeroTicket', 'Ticket', entero),
      meses,
      campo('clasesDescontadas', 'Clases descontadas', entero, { opcional: true }),
    ],
    ['cobroId', 'claseParticularId'],
  ),
  PAGO_COMPROBANTE_REGISTRADO: op(
    'Comprobante de pago recibido',
    'PAGOS',
    '-',
    [
      metodoDe,
      montoDe,
      campo('numeroOperacionNormalizado', 'Número de operación', texto),
      campo('fechaOperacion', 'Fecha de la operación', fecha),
    ],
    ['matriculaId', 'claseParticularId'],
  ),
  PAGO_APROBADO: op(
    'Aprobó un pago',
    'PAGOS',
    '-',
    [
      estado(estadoDePago),
      ...delPago(conceptos, metodos),
      campo('numeroTicket', 'Ticket', entero),
      meses,
      campo('clasesDescontadas', 'Clases descontadas', entero, { opcional: true }),
    ],
    ['cobroId'],
  ),
  PAGO_RECHAZADO: op('Rechazó un pago', 'PAGOS', 'SI', [estado(estadoDePago), ...delPago(conceptos, metodos)]),
  RENOVACION_REGISTRADA: op('Renovó la mensualidad', 'PAGOS', '-', [
    mesesOMes,
    plan,
    horario,
    campo('clasesTotales', 'Clases', entero),
    campo('montoCalculado', 'Monto calculado', monto),
    campo('total', 'Total', monto),
    metodoDe,
    conPrioridad,
  ]),
  MESES_PAGADOS_LIBERADOS: op(
    'Liberó meses pagados',
    'PAGOS',
    'PANTALLA',
    [campo('desde', 'Desde', mes), campo('meses', 'Meses', lista(mes))],
    ['matriculaIds'],
  ),
  PAGO_ENTRENADOR_REGISTRADO: op(
    'Pago a un entrenador',
    'PAGOS',
    '-',
    [
      entrenador(),
      campo('periodo', 'Periodo', mes),
      montoDe,
      campo('fechaPago', 'Fecha', fecha),
      campo('concepto', 'Concepto', texto),
      campo('origen', 'Salió de caja', palabra({ DESDE_CAJA: 'Sí', EXTERNO: 'No' })),
    ],
    ['movimientoCajaId'],
  ),
  PAGO_ENTRENADOR_ANULADO: op('Anuló un pago a un entrenador', 'PAGOS', 'SI', [estado(estadoDePagoAEntrenador)]),

  // --- Ajustes de monto ---
  MATRICULA_MONTO_AJUSTADO: op('Ajustó el monto de un cobro', 'AJUSTES_DE_MONTO', 'SI', [
    campo('montoAjustado', 'Monto ajustado', monto, { vacio: 'Sin ajuste' }),
    campo('total', 'Total', monto),
  ]),

  // --- Horarios y clases del alumno ---
  MATRICULA_HORARIO_CAMBIADO: op(
    'Cambió el horario de un alumno',
    'HORARIOS_Y_CLASES',
    'PANTALLA',
    [horario],
    [
      // Antes de la 038b se guardaban las clases y no el horario.
      'claseIds',
    ],
  ),
  CLASES_EXTRA_ASIGNADAS: op('Asignó clases extra', 'HORARIOS_Y_CLASES', '-', [clasesExtra], ['alumnoId']),
  CLASES_EXTRA_QUITADAS: op(
    'Quitó clases extra',
    'HORARIOS_Y_CLASES',
    'PANTALLA',
    [estado(estadoDeAgendada), clasesExtra],
    ['alumnoId', 'causa', 'cierreId'],
  ),
  CLASES_RECUPERABLES_HABILITADAS: op(
    'Pasó clases al mes siguiente',
    'HORARIOS_Y_CLASES',
    'PANTALLA',
    [
      campo('mesOrigen', 'Mes de origen', mes),
      campo('noUsadas', 'Clases no usadas', entero),
      campo('cantidad', 'Cantidad', entero),
      campo('fechaLimite', 'Fecha límite', fecha),
    ],
    ['alumnoId'],
  ),
  CLASES_RECUPERABLES_ANULADAS: op(
    'Anuló el pase de clases',
    'HORARIOS_Y_CLASES',
    'PANTALLA',
    [
      estado(estadoDeRecuperable),
      campo('cantidad', 'Cantidad', entero),
      campo('usadas', 'Usadas', entero),
      campo('mesOrigen', 'Mes de origen', mes),
      campo('fechaLimite', 'Fecha límite', fecha),
    ],
    ['alumnoId'],
  ),
  RECUPERACION_AGENDADA: op(
    'Agendó una recuperación',
    'HORARIOS_Y_CLASES',
    '-',
    [clase, fechaDe],
    ['recuperacionAgendadaId'],
  ),
  RECUPERACION_AGENDADA_CANCELADA: op(
    'Canceló una recuperación',
    'HORARIOS_Y_CLASES',
    'PANTALLA',
    [
      estado(estadoDeAgendada),
      clase,
      fechaDe,
      referencia('cierreId', 'Cierre que la canceló', 'cierre', referido('cierre'), { opcional: true }),
    ],
    ['recuperacionAgendadaId'],
  ),

  // --- Asistencia ---
  ASISTENCIA_POSTERIOR_REGISTRADA: op(
    'Registró una asistencia después de la clase',
    'ASISTENCIA',
    'PANTALLA',
    [
      clase,
      fechaDe,
      campo('horaLlegada', 'Llegada', hora),
      campo('estadoLlegada', 'Puntual o tarde', llegada),
      campo('faltaCubierta', 'Cubrió una falta', siNo),
      recuperacionOExtra,
    ],
    ['alumnoId'],
  ),
  ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA: op(
    'Autorizó asistir en otro horario',
    'ASISTENCIA',
    'PANTALLA',
    [
      clase,
      fechaDe,
      campo('horaLlegada', 'Llegada', hora),
      campo('estadoLlegada', 'Puntual o tarde', llegada),
      campo('metodo', 'Cómo se identificó', palabra({ QR: 'Con su QR', MANUAL: 'A mano' })),
      campo('nivelDistinto', 'De otro nivel', siNo),
      cuantos('faltasCubiertas', 'Faltas cubiertas'),
    ],
    // `motivo`: la copia del motivo del registro (criterio 13).
    ['alumnoId', 'motivo'],
  ),
  PERMISO_SIN_PAGO_ACTIVADO: op('Permitió asistir sin pagar', 'ASISTENCIA', '-', [
    campo('tope', 'Tope de clases', entero),
    campo('mes', 'Mes', mes),
  ]),
  PERMISO_SIN_PAGO_RETIRADO: op('Quitó el permiso de asistir sin pagar', 'ASISTENCIA', '-', [
    campo('mes', 'Mes', mes),
    campo('tope', 'Tope de clases', entero),
    campo('usadas', 'Clases usadas', entero),
  ]),
  ASISTENCIAS_SIN_PAGO_AVISADAS: op('Avisó a la familia de clases sin pagar', 'ASISTENCIA', '-', [
    cuantos('asistenciaIds', 'Clases avisadas'),
  ]),
  ASISTENCIA_ENTRENADOR_REGISTRADA: op(
    'Registró la llegada de un entrenador',
    'ASISTENCIA',
    'NO',
    [
      clase,
      fechaDe,
      campo('horaInicio', 'Hora de la clase', hora),
      campo('tipo', 'Titular o reemplazo', tipoDeEntrenador),
      campo('horaLlegada', 'Llegada', hora),
      campo('estadoLlegada', 'Puntual o tarde', llegada),
    ],
    ['entrenadorId'],
  ),
  ASISTENCIA_ENTRENADOR_ANULADA: op(
    'Anuló la llegada de un entrenador',
    'ASISTENCIA',
    'NO',
    [clase, fechaDe, campo('tipo', 'Titular o reemplazo', tipoDeEntrenador)],
    ['entrenadorId'],
  ),

  // --- Inscripciones ---
  SOLICITUD_INSCRIPCION_CREADA: op(
    'Solicitud de inscripción',
    'INSCRIPCIONES',
    '-',
    [
      plan,
      horario,
      mesesOMes,
      campo('clasesTotales', 'Clases', entero),
      campo('montoCalculado', 'Monto calculado', monto),
      campo('reservaVenceEn', 'Reservado hasta', instante),
    ],
    ['codigo', 'menorDeEdad'],
  ),
  SOLICITUD_INSCRIPCION_CANCELADA: op('Canceló una solicitud', 'INSCRIPCIONES', 'PANTALLA', [
    estado(estadoDeSolicitud),
  ]),

  // --- Datos del alumno ---
  ALUMNO_DATOS_EDITADOS: op('Editó los datos de un alumno', 'DATOS_DEL_ALUMNO', '-', [
    camposEditados,
    campo('sesionesCerradas', 'Se cerraron sus sesiones', siNo),
    campo('pasaASerMenor', 'Pasó a ser menor de edad', siNo),
    campo(
      'consentimientos',
      'Consentimientos registrados',
      lista(palabra({ DATOS_PERSONALES: 'Datos personales', DESLINDE: 'Deslinde', IMAGEN: 'Uso de imagen' })),
    ),
  ]),
  ALUMNO_FOTO_ACTUALIZADA: op('Cambió la foto de un alumno', 'DATOS_DEL_ALUMNO', '-', [
    campo('tieneFoto', 'Foto', siNo),
    campo('origen', 'Desde', palabra({ PANEL_ALUMNO: 'Ficha del alumno', PANEL_SOLICITUD: 'Panel de solicitudes' })),
  ]),
  CONSENTIMIENTO_IMAGEN_REGISTRADO: op('Registró el permiso de uso de imagen', 'DATOS_DEL_ALUMNO', '-', [
    campo('aceptado', 'Permiso aceptado', siNo),
    campo('otorgadoPor', 'Lo dio', palabra({ TITULAR: 'Titular', APODERADO: 'Apoderado' })),
    campo('multimediaEliminada', 'Fotos eliminadas', entero),
  ]),
  NIVEL_CAMBIADO: op('Cambió el nivel de un alumno', 'DATOS_DEL_ALUMNO', 'PANTALLA', [
    campo('nivel', 'Nivel', nivel),
    marca('solicitudId', 'Por recomendación del entrenador', (id) => typeof id === 'string'),
  ]),
  CUENTA_REACTIVADA: op('Reactivó la cuenta de un alumno', 'DATOS_DEL_ALUMNO', '-', [
    campo('bloqueadaDesde', 'Bloqueada desde', fecha),
    campo('pagadoHasta', 'Pagado hasta', fecha),
    marca('permisoSinPago', 'Por el permiso sin pago', (vale) => vale === true),
  ]),
  CARNET_QR_REGENERADO: op('Cambió el QR de un alumno', 'DATOS_DEL_ALUMNO', 'PANTALLA', [
    campo('qrGeneradoEn', 'QR generado', instante),
  ]),

  // --- Aprobaciones ---
  CAMBIO_NIVEL_RECHAZADO: op('Rechazó un cambio de nivel', 'APROBACIONES', 'NO', [estado(estadoDeCambioDeNivel)]),
  EVALUACION_CONFIRMADA: op('Confirmó una evaluación', 'APROBACIONES', '-', DATOS_DE_APROBACION(estadoDePropuesta), [
    'alumnoId',
  ]),
  EVALUACION_RECHAZADA: op('Rechazó una evaluación', 'APROBACIONES', 'NO', DATOS_DE_APROBACION(estadoDePropuesta), [
    'alumnoId',
  ]),
  COMENTARIO_CONFIRMADO: op('Confirmó un comentario', 'APROBACIONES', '-', DATOS_DE_APROBACION(estadoDePropuesta), [
    'alumnoId',
  ]),
  COMENTARIO_RECHAZADO: op('Rechazó un comentario', 'APROBACIONES', 'NO', DATOS_DE_APROBACION(estadoDePropuesta), [
    'alumnoId',
  ]),
  COMENTARIO_ANULADO: op('Anuló un comentario', 'APROBACIONES', 'NO', DATOS_DE_APROBACION(estadoDePropuesta), [
    'alumnoId',
  ]),
  MULTIMEDIA_APROBADA: op('Aprobó una foto', 'APROBACIONES', '-', DATOS_DE_APROBACION(estadoDeFoto), ['alumnoId']),
  MULTIMEDIA_RECHAZADA: op('Rechazó una foto', 'APROBACIONES', 'NO', DATOS_DE_APROBACION(estadoDeFoto), ['alumnoId']),
  MULTIMEDIA_ELIMINADA: op(
    'Borró una foto',
    'APROBACIONES',
    '-',
    [estado(estadoDeFoto), campo('mes', 'Mes', mes)],
    ['alumnoId'],
  ),

  // --- Clases particulares ---
  CLASE_PARTICULAR_CREADA: op('Creó una clase particular', 'CLASES_PARTICULARES', '-', [
    ...datosDeClaseParticular(false),
    estado(estadoDeClaseParticular),
  ]),
  CLASE_PARTICULAR_ACTUALIZADA: op(
    'Editó una clase particular',
    'CLASES_PARTICULARES',
    '-',
    datosDeClaseParticular(true),
  ),
  CLASE_PARTICULAR_AUTORIZADA: op('Autorizó una clase particular', 'CLASES_PARTICULARES', '-', [
    estado(estadoDeClaseParticular),
  ]),
  CLASE_PARTICULAR_REPROGRAMADA: op('Reprogramó una clase particular', 'CLASES_PARTICULARES', 'PANTALLA', [
    entrenador(),
    fechaDe,
    campo('horaInicio', 'Hora', hora),
    campo('duracionMinutos', 'Duración', conUnidad('minutos')),
  ]),
  CLASE_PARTICULAR_CANCELADA: op('Canceló una clase particular', 'CLASES_PARTICULARES', 'PANTALLA', [
    estado(estadoDeClaseParticular),
  ]),
  ASISTENCIA_PARTICULAR_REGISTRADA: op(
    'Registró la asistencia a una clase particular',
    'CLASES_PARTICULARES',
    'PANTALLA',
    [
      fechaDe,
      campo('horaLlegada', 'Llegada', hora),
      campo('estadoLlegada', 'Puntual o tarde', llegada),
      campo('registroPosterior', 'Registrada después de la clase', siNo),
    ],
    ['asistenciaId'],
  ),

  // --- Planes, clases y cierres ---
  PLAN_CREADO: op('Creó un plan', 'PLANES_CLASES_Y_CIERRES', '-', DATOS_DE_PLAN, ['id']),
  PLAN_ACTUALIZADO: op('Editó un plan', 'PLANES_CLASES_Y_CIERRES', '-', DATOS_DE_PLAN, ['id']),
  PLAN_ELIMINADO: op('Eliminó un plan', 'PLANES_CLASES_Y_CIERRES', '-', DATOS_DE_PLAN, ['id']),
  CLASE_CREADA: op('Creó una clase', 'PLANES_CLASES_Y_CIERRES', '-', DATOS_DE_CLASE, ['id']),
  CLASE_ACTUALIZADA: op('Editó una clase', 'PLANES_CLASES_Y_CIERRES', '-', DATOS_DE_CLASE, ['id']),
  CIERRE_REGISTRADO: op(
    'Registró un cierre',
    'PLANES_CLASES_Y_CIERRES',
    '-',
    [
      fechaDe,
      campo('todoElDia', 'Todo el día', siNo),
      horaDelCierre('horaInicio', 'Desde'),
      horaDelCierre('horaFin', 'Hasta'),
      campo('motivo', 'Causa', causaDeCierre),
      campo('detalle', 'Detalle', texto),
    ],
    ['estado'],
  ),
  CIERRE_ANULADO: op('Anuló un cierre', 'PLANES_CLASES_Y_CIERRES', 'SI', [estado(estadoDeCierre)]),
  RECUPERACION_ASIGNADA: op(
    'Puso fecha a la recuperación de un cierre',
    'PLANES_CLASES_Y_CIERRES',
    '-',
    RECUPERACION_DE_CIERRE,
  ),
  RECUPERACION_CAMBIADA: op(
    'Cambió la recuperación de un cierre',
    'PLANES_CLASES_Y_CIERRES',
    'SI',
    RECUPERACION_DE_CIERRE,
  ),

  // --- Configuración ---
  CONFIGURACION_ACTUALIZADA: op('Cambió la configuración', 'CONFIGURACION', '-', DATOS_DE_CONFIGURACION),
  CUPOS_POR_HORA_ACTUALIZADOS: op('Cambió los cupos por hora', 'CONFIGURACION', '-', [cuposPorHora]),
  LOGO_ACADEMIA_ACTUALIZADO: op('Cambió el logo', 'CONFIGURACION', '-', IMAGEN('tieneLogo', 'Logo'), OCULTOS_DE_IMAGEN),
  LOGO_ACADEMIA_QUITADO: op('Quitó el logo', 'CONFIGURACION', '-', IMAGEN('tieneLogo', 'Logo'), OCULTOS_DE_IMAGEN),
  QR_YAPE_ACTUALIZADO: op(
    'Cambió el QR de Yape',
    'CONFIGURACION',
    '-',
    IMAGEN('tieneQr', 'QR de Yape'),
    OCULTOS_DE_IMAGEN,
  ),
  QR_YAPE_QUITADO: op('Quitó el QR de Yape', 'CONFIGURACION', '-', IMAGEN('tieneQr', 'QR de Yape'), OCULTOS_DE_IMAGEN),
  COLORES_DE_ACADEMIA_CAMBIADOS: op('Cambió los colores de la academia', 'CONFIGURACION', '-', [
    campo('colorBotones', 'Color de los botones', color, { vacio: 'Por defecto' }),
    campo('colorEncabezados', 'Color de los encabezados', color, { vacio: 'Por defecto' }),
  ]),
  FONDO_DE_ACADEMIA_ACTUALIZADO: op(
    'Cambió la imagen de fondo',
    'CONFIGURACION',
    '-',
    DATOS_DE_FONDO,
    OCULTOS_DE_FONDO,
  ),
  FONDO_DE_ACADEMIA_QUITADO: op('Quitó la imagen de fondo', 'CONFIGURACION', '-', DATOS_DE_FONDO, OCULTOS_DE_FONDO),
  LIMITE_DE_ALUMNOS_CAMBIADO: op('Cambió el límite de alumnos', 'CONFIGURACION', '-', [
    campo('limite', 'Límite de alumnos', entero, { vacio: 'Sin límite' }),
  ]),

  // --- Usuarios y contraseñas ---
  USUARIO_CREADO: op(
    'Creó una cuenta',
    'USUARIOS_Y_CONTRASENAS',
    '-',
    [campo('rol', 'Rol', roles), estado(estadoDeCuenta)],
    ['id', 'dni', 'nombres', 'apellidos'],
  ),
  USUARIO_DESACTIVADO: op('Desactivó una cuenta', 'USUARIOS_Y_CONTRASENAS', '-', [estado(estadoDeCuenta)]),
  USUARIO_REACTIVADO: op('Reactivó una cuenta', 'USUARIOS_Y_CONTRASENAS', '-', [estado(estadoDeCuenta)]),
  USUARIO_CLAVE_RESTABLECIDA: op('Restableció una contraseña', 'USUARIOS_Y_CONTRASENAS', '-'),
  USUARIO_CLAVE_CAMBIADA: op('Cambió su contraseña', 'USUARIOS_Y_CONTRASENAS', '-'),
  QR_ENTRENADOR_REGENERADO: op('Cambió el QR de un entrenador', 'USUARIOS_Y_CONTRASENAS', 'PANTALLA', [
    campo('generadoEn', 'QR generado', instante),
  ]),
  ENTRENADOR_FOTO_ACTUALIZADA: op('Cambió la foto de un entrenador', 'USUARIOS_Y_CONTRASENAS', '-', [
    campo('tieneFoto', 'Foto', siNo),
    campo('origen', 'Desde', palabra({ PROPIA: 'Su propio carnet', PERSONAL: 'Carnets de entrenadores' })),
  ]),

  // --- Consultas y descargas ---
  FICHA_CONSULTADA: op('Un entrenador vio la ficha de un alumno que no es de sus clases', 'CONSULTAS_Y_DESCARGAS', '-'),
  REPORTE_INSCRIPCIONES_EN_LINEA_DESCARGADO: op('Descargó «Inscripciones en línea»', 'CONSULTAS_Y_DESCARGAS', '-', [
    campo('desde', 'Desde', fecha),
    campo('hasta', 'Hasta', fecha),
    campo('cantidad', 'Cantidad', entero),
  ]),
  CARNETS_DESCARGADOS: op('Descargó los carnets', 'CONSULTAS_Y_DESCARGAS', '-', [
    campo('alumnos', 'Alumnos', entero),
    campo('entrenadores', 'Entrenadores', entero),
    campo('parte', 'Parte', entero),
    campo('partes', 'De cuántas partes', entero),
  ]),
  AUDITORIA_DESCARGADA: op('Descargó la auditoría', 'CONSULTAS_Y_DESCARGAS', '-', [
    campo('desde', 'Desde', fecha),
    campo('hasta', 'Hasta', fecha),
    campo('tipo', 'Tipo', palabra(Object.fromEntries(TIPOS_DE_AUDITORIA.map((t) => [t.valor, t.nombre]))), {
      opcional: true,
    }),
    referencia('quien', 'Quién', 'persona', quienDelFiltro, { opcional: true }),
    referencia('alumnoId', 'Alumno', 'alumno', referido('alumno'), { opcional: true }),
    campo('cantidad', 'Operaciones', entero),
  ]),
  DATOS_ANTERIORES_CONSULTADOS: op(
    'Vio los datos anteriores de un alumno',
    'CONSULTAS_Y_DESCARGAS',
    '-',
    [campo('editadoEn', 'Fecha de la edición', instante)],
    ['auditoriaId'],
  ),
};

/** Un `Map`: `__proto__` o `constructor` guardados como operación no son del catálogo. */
export const CATALOGO: ReadonlyMap<string, Operacion> = new Map(Object.entries(OPERACIONES));

export const NOMBRE_DE_OPERACION_DESCONOCIDA = 'Operación sin descripción';

/** Todas las operaciones del catálogo (lo que no está aquí es del tipo «Otras»). */
export const ACCIONES_DEL_CATALOGO: readonly string[] = [...CATALOGO.keys()];

/** Las operaciones de un tipo del catálogo. */
export function accionesDelTipo(tipo: Operacion['tipo']): string[] {
  return ACCIONES_DEL_CATALOGO.filter((accion) => CATALOGO.get(accion)?.tipo === tipo);
}
