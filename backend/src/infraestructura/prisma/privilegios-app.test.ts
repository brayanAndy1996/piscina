// spec: 001-academias-aislamiento (pruebas protegidas)
// Actualizada por la 047a (spec 047-carnets, criterio 1 y «Pruebas protegidas existentes que cambian»; D-44 punto 2, aprobada por Bryan el 30/12/2026): la lista exacta suma `fotos_entrenadores` (SELECT, INSERT y UPDATE solo de `clave`, `version`, `actualizado_en` y `actualizado_por`), sin DELETE. No se quitó ni se cambió nada más.
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 36 y 37; D-43): la app suma `UPDATE` de `multimedia.resuelta_por`, `resuelta_en` y `motivo_rechazo` (aprobar y rechazar fotos). No se quitó ni se cambió nada más.
// Actualizada por la 039b (spec 039-cobro, criterios 15 y 17, aprobada por Bryan): suma `cobros` (SELECT, INSERT y UPDATE solo de `monto_ajustado`, `motivo_ajuste`, `ajustado_por`, `ajustado_en` y `actualizado_en`, sin DELETE) y `matriculas` pierde el `UPDATE` de las cuatro columnas del ajuste. No se cambió nada más.
// Actualizada por la 039a (spec 039-cobro, criterios 6 y 7; D-43 puntos 10, 11 y 13, aprobada por Bryan el 23/12/2026): salen `descuentos` y las tres columnas del descuento de `matriculas`; entran `ajustado_por` y `ajustado_en`.
// Actualizada por la 038a, ronda 1 (spec 038-cupo-por-hora, criterio 13 b y «Cambios al modelo de datos»; DT-15): la app suma `UPDATE` de `matricula_horarios.nivel_desde`, como el de `nivel`. No se quitó ni se cambió nada más.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 1 y 2; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (SELECT, INSERT, DELETE y UPDATE solo de `nivel`) reemplaza a `matricula_clases` y se suma SELECT en la vista `horarios_con_clase`. No se quitó ni se cambió nada más.
// Actualizada por el lote 037a (spec 037-ajustes-inscripcion-y-panel, criterios 7.2 y 7.3; D-43, punto 18): la lista exacta suma `planes` con `DELETE` (un plan sin matrículas se elimina). No se quitó ni se cambió nada más.
// Actualizada por la 031 (spec 031-inscripcion-anticipada, entrega 031a, criterios 1 y 3 y A3; aprobado por Bryan el 19/12/2026): la lista exacta suma el UPDATE de `clases.vigencia_inicio` y `clases.vigencia_fin`. No se quitó ni se cambió nada más.
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 1 y «Pruebas protegidas existentes que cambian»; D-39): la lista exacta de `cierres_caja` pierde el UPDATE de `reabierto_por`, `reabierto_en` y `motivo_reapertura`. No se cambió nada más.
// Actualizada por la 007 (spec 007-pagos, criterio 2 y «Pruebas protegidas anteriores que amplía la 007a»): la lista exacta suma `pagos` (SELECT, INSERT y
// UPDATE solo de `estado`, `verificado_por`, `verificado_en`, `motivo_rechazo`, `numero_ticket` y `actualizado_en`), el UPDATE de `alumnos.estado` y
// `alumnos.usuario_id` y el de `matriculas.monto_ajustado` y `matriculas.motivo_ajuste`. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 008 (spec 008-carnet-qr, criterio 1): la lista exacta suma el UPDATE de `alumnos.qr_token`, `alumnos.qr_generado_en` y `alumnos.qr_clave_idempotencia`. No se quitó ni se cambió nada más.
// Actualizada por la 009 (spec 009-asistencia, criterio 1 e «Impacto en especificaciones anteriores»; cambio aprobado por Bryan el 25/11/2026): la lista exacta suma `asistencias` (SELECT e INSERT, sin UPDATE ni DELETE) y el UPDATE de `matriculas.clases_usadas`. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 009b (spec 009-asistencia, criterio 22): la lista exacta suma `inasistencias` (SELECT, INSERT y UPDATE solo de `asistencia_id` y `cubierta_en`, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 010c (spec 010-mensualidades, criterio 34 y A2, aprobado por Bryan el 26/11/2026): la lista exacta suma `matricula_clases` con `DELETE` (el cambio de horario borra las clases que salen; es la segunda excepción a «sin DELETE», junto a `apoderados`). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 013 (spec 013-evaluaciones-nivel, criterios 1 y 2 y A2, aprobado por Bryan el 29/11/2026): la lista exacta suma `evaluaciones` (SELECT, INSERT y UPDATE solo de `nivel_crol`, `nivel_espalda`, `nivel_pecho`, `nivel_mariposa`, `resistencia`, `respiracion`, `tiempo_25m_cs`, `tiempo_50m_cs`, `observaciones` y `actualizado_en`, sin DELETE) y `solicitudes_cambio_nivel` (SELECT, INSERT y UPDATE solo de `estado`, `resuelta_por`, `resuelta_en`, `motivo_rechazo` y `actualizado_en`, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 014 (spec 014-multimedia, criterios 1 y 2 y A2, aprobado por Bryan el 30/11/2026): la lista exacta suma `multimedia` (SELECT, INSERT y UPDATE solo de `estado`, `eliminada_en`, `eliminada_por`, `archivos_borrados_en` y `actualizado_en`, sin DELETE). `consentimientos` no cambia (SELECT e INSERT). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 015 (spec 015-codigos-descuento, criterios 1 y 2 y A1, aprobado por Bryan el 30/11/2026): la lista exacta suma `descuentos` (SELECT, INSERT y UPDATE solo de `descripcion`, `tipo`, `valor`, `fecha_inicio`, `fecha_fin`, `usos_maximos`, `usos_por_alumno`, `plan_ids`, `activo` y `actualizado_en`, sin DELETE; nunca `codigo`, `academia_id` ni `creado_por`) y el UPDATE de `matriculas.descuento_id`, `matriculas.descuento_tipo` y `matriculas.descuento_valor`. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 016 (spec 016-clases-particulares, criterio 1 y A1, aprobado por Bryan el 30/11/2026): la lista exacta suma `clases_particulares` (SELECT, INSERT y UPDATE solo de `alumno_id`, `entrenador_id`, `fecha`, `hora_inicio`, `duracion_minutos`, `precio`, `estado`, `autorizada_por`, `autorizada_en`, `cancelada_por`, `cancelada_en`, `motivo_cancelacion` y `actualizado_en`, sin DELETE; nunca `academia_id`, `creado_por`, `creado_en` ni `clave_idempotencia`). Los privilegios de `pagos` no cambian. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 017a (spec 017-dias-cierre-recuperacion, criterio 1 y A1, aprobado por Bryan el 04/12/2026): la lista exacta suma `cierres` (SELECT, INSERT y UPDATE solo de `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`, sin DELETE). `recuperaciones_cierre` y sus privilegios entran con la 017b, que crea esa tabla. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 017b (spec 017-dias-cierre-recuperacion, criterio 23 y A1, aprobado por Bryan el 04/12/2026): la lista exacta suma `recuperaciones_cierre` (SELECT, INSERT y UPDATE solo de `fecha`, `hora_inicio`, `hora_fin`, `actualizado_por` y `actualizado_en`, sin DELETE; nunca `academia_id`, `cierre_id`, `clase_id`, `asignada_por` ni `asignada_en`). La 017b no crea tipos nuevos. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 017b, ronda 1 (spec 017-dias-cierre-recuperacion, criterio 42, M-2 y A8, aprobado por Bryan el 05/12/2026): la lista exacta suma `recuperaciones_cierre|vigente|UPDATE`. Nada se quitó.
// Actualizada por la 018a (spec 018-clases-recuperables, criterio 1 y A1, aprobado por Bryan el 05/12/2026): la lista exacta suma `clases_recuperables` (SELECT, INSERT y UPDATE solo de `usadas`, `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`, sin DELETE; nunca `cantidad`, `fecha_limite`, `academia_id` ni `motivo`). `recuperaciones_agendadas` entra con la 018b. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 018b (spec 018-clases-recuperables, criterio 19 y A1 segunda parte, aprobado por Bryan el 05/12/2026): la lista exacta suma `recuperaciones_agendadas` (SELECT, INSERT y UPDATE solo de `estado`, `asistencia_id`, `cancelada_por`, `cancelada_en`, `motivo_cancelacion` y `actualizado_en`, sin DELETE; nunca `academia_id`, `clase_recuperable_id`, `alumno_id`, `clase_id`, `fecha`, `agendada_por` ni `agendada_en`). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 019 (spec 019-pagos-entrenadores, criterio 2; A1 (019), aprobado por Bryan el 07/12/2026): la lista exacta suma `pagos_entrenadores` (SELECT, INSERT y UPDATE solo de `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`, sin DELETE; nunca `monto`, `entrenador_id`, `periodo`, `academia_id`, `fecha_pago`, `concepto`, `origen` ni `movimiento_caja_id`). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 022a (spec 022-logo-academia, criterios 1 y 2; A1 (022a), aprobado por Bryan el 17/12/2026): la lista exacta suma `logos_academia` (SELECT, INSERT y UPDATE de la tabla entera, columna null, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 031b (spec 031-inscripcion-anticipada, criterio 14; A1 (031b), aprobado por Bryan el 20/12/2026): la lista exacta suma `aperturas_inscripcion` (SELECT e INSERT de la tabla entera, UPDATE solo de `abre_el`, `actualizado_por` y `actualizado_en`, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 039c (spec 039-cobro, criterio 41; D-43 punto 6, aprobada por Bryan el 23/12/2026): la migración borra `aperturas_inscripcion` y con ella sus privilegios. No cambia nada más.
// Actualizada por el lote 037b (specs/037-ajustes-inscripcion-y-panel, cambio 6, criterio 6.1; D-43 punto 12 y «Pruebas protegidas que cambian», aprobado por Bryan el 22/12/2026): la lista exacta suma `qrs_yape_academia` (SELECT, INSERT y UPDATE de la tabla entera, columna null, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): la lista exacta suma `cupos_por_hora` (SELECT, INSERT y UPDATE solo de `cupo`, `actualizado_por` y `actualizado_en`, sin DELETE) y quita el UPDATE de `clases.aforo`. No se quitó ni se cambió nada más.
// Actualizada por la 042 (edición de los datos del alumno, spec 042-edicion-datos-alumno, criterios 1 y 2; D-43 punto 14): la lista exacta suma el UPDATE de `alumnos.dni` y de `usuarios.dni`, `nombres` y `apellidos`, y `cambios_datos_alumno` (INSERT de la tabla y SELECT solo de `id`, `academia_id`, `auditoria_id`, `alumno_id` y `creado_en`). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 10 y 11; D-43, P6 y P7, aprobada por Bryan el 22/12/2026): la lista exacta suma `propuestas_evaluacion` (SELECT, INSERT y UPDATE solo de `estado`, `resuelta_por`, `resuelta_en`, `motivo_rechazo` y `actualizado_en`) y `comentarios_alumno` (lo mismo más `anulada_por`, `anulada_en` y `motivo_anulacion`), sin DELETE. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 043a (spec 043-pagos-pendientes, criterio 13 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 26/12/2026): la lista exacta suma `bloqueos_cuenta` (SELECT, INSERT y UPDATE solo de `reactivada_en` y `reactivada_por`, sin DELETE). No se quitó ni se cambió nada más.
// Actualizada por la 043b (spec 043-pagos-pendientes, criterio 22 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 26/12/2026): la lista exacta suma `permisos_sin_pago` y `asistencias_sin_pago` (SELECT, INSERT y UPDATE solo de las columnas que cambian; sin DELETE). No se quitó ni se cambió nada más.
// Actualizada por la 035a (spec 035-asistencia-entrenadores, criterio 1 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 27/12/2026): la lista exacta suma `qr_entrenadores` (SELECT, INSERT y UPDATE solo de `token`, `generado_en` y `clave_idempotencia`), `asistencias_entrenador` (SELECT, INSERT y UPDATE solo de las tres columnas de la anulación) y `faltas_entrenador` (SELECT e INSERT), sin DELETE. No se quitó ni se cambió nada más.
// Actualizada por la 036b (spec 036-auditoria-avanzada, criterio 22 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 27/12/2026): la lista exacta suma el SELECT de `cambios_datos_alumno.valores_antes_visibles` y `valores_despues_visibles` (columnas calculadas sin datos de salud; las originales siguen sin lectura). No se quitó ni se cambió nada más.
// Actualizada por la 048a (spec 048-apariencia-academia, criterios 7, 9 y 20; D-48): la lista exacta suma `apariencias_academia` (SELECT, INSERT y UPDATE de la tabla entera, columna null, sin DELETE). No se quitó ni se cambió nada más.
// Actualizada por la 048b (spec 048-apariencia-academia, criterios 21 y 28; D-48): la lista exacta suma `fondos_academia` (SELECT, INSERT y UPDATE de la tabla entera, columna null, sin DELETE). No se quitó ni se cambió nada más.
// Actualizada por la 049 (spec 049-limite-alumnos, criterio 5 d; D-47): la lista exacta suma `limites_alumnos` (SELECT e INSERT de la tabla, y UPDATE solo de `limite` y `actualizado_en`; sin DELETE). No se quitó ni se cambió nada más.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cargarFuncionalidad } from '../../../test/utilidades/ronda3';

// Criterio 102 (ataque ronda 3, O3; complementa los criterios 2, 80 y 81), precision P-20: `privilegios-app.ts` (aqui) y
// `scripts/lib/rol-app.mjs` exportan, con los mismos nombres y el mismo contenido, `PRIVILEGIOS_APP` (la lista permitida del
// criterio 2; `columna: null` es toda la tabla y el privilegio va en mayusculas) y `privilegiosDeMas(efectivos)`, que devuelve un
// texto por cada privilegio efectivo que no esta permitido (con la tabla, el privilegio y, si es de columna, la columna) y `[]`
// si todo esta permitido. Un efectivo `(t, null, p)` se permite si `(t, null, p)` esta en la lista; uno `(t, c, p)`, si esta
// `(t, null, p)` o `(t, c, p)`. Un privilegio que falta no lo rechaza esta funcion.

interface PrivilegioApp {
  readonly tabla: string;
  readonly columna: string | null;
  readonly privilegio: string;
}
interface Modulo {
  PRIVILEGIOS_APP: readonly PrivilegioApp[];
  readonly privilegiosDeMas: (efectivos: readonly PrivilegioApp[]) => string[];
}

const clave = (p: PrivilegioApp): string => `${p.tabla}|${p.columna ?? '*'}|${p.privilegio}`;
const efectivo = (tabla: string, columna: string | null, privilegio: string): PrivilegioApp => ({
  tabla,
  columna,
  privilegio,
});

/** La lista del criterio 2, escrita aqui de forma independiente. */
const LISTA_DEL_CRITERIO_2: PrivilegioApp[] = [
  efectivo('academias', null, 'SELECT'),
  efectivo('academias', null, 'INSERT'),
  ...['estado', 'motivo_suspension', 'suspendida_en', 'actualizada_en'].map((c) => efectivo('academias', c, 'UPDATE')),
  efectivo('superadmins', null, 'SELECT'),
  ...['intentos_fallidos', 'bloqueado_hasta', 'ultimo_acceso', 'version_token', 'actualizado_en'].map((c) =>
    efectivo('superadmins', c, 'UPDATE'),
  ),
  efectivo('auditoria', null, 'SELECT'),
  efectivo('auditoria', null, 'INSERT'),
  efectivo('auditoria_plataforma', null, 'SELECT'),
  efectivo('auditoria_plataforma', null, 'INSERT'),
  efectivo('configuraciones', null, 'SELECT'),
  efectivo('configuraciones', null, 'INSERT'),
  efectivo('configuraciones', null, 'UPDATE'),
  // Historia 002, criterio 2: la lista exacta suma los privilegios de `usuarios` (no se quita nada de lo anterior).
  efectivo('usuarios', null, 'SELECT'),
  efectivo('usuarios', null, 'INSERT'),
  ...[
    'clave_hash',
    'debe_cambiar_clave',
    'estado',
    'version_token',
    'intentos_fallidos',
    'bloqueado_hasta',
    'ultimo_acceso',
    'actualizado_en',
  ].map((c) => efectivo('usuarios', c, 'UPDATE')),
  // Historia 004, criterio 2: la lista exacta suma los privilegios de `planes` y `clases` (no se quita nada de lo anterior).
  efectivo('planes', null, 'SELECT'),
  efectivo('planes', null, 'INSERT'),
  // Lote 037a, criterio 7.3 (D-43, 18): un plan sin matrículas se elimina.
  efectivo('planes', null, 'DELETE'),
  ...[
    'nombre',
    'veces_por_semana',
    'clases_por_mes',
    'duracion_minutos',
    'precio',
    'dias_permitidos',
    'franjas_permitidas',
    'niveles_aplicables',
    'vigencia_inicio',
    'vigencia_fin',
    'activo',
    'actualizado_en',
  ].map((c) => efectivo('planes', c, 'UPDATE')),
  efectivo('clases', null, 'SELECT'),
  efectivo('clases', null, 'INSERT'),
  ...['entrenador_id', 'activo', 'actualizado_en', 'vigencia_inicio', 'vigencia_fin'].map((c) =>
    efectivo('clases', c, 'UPDATE'),
  ),
  // Historia 038b, criterio 16: el cupo por hora (sin DELETE; `clases` pierde `aforo`).
  efectivo('cupos_por_hora', null, 'SELECT'),
  efectivo('cupos_por_hora', null, 'INSERT'),
  ...['cupo', 'actualizado_por', 'actualizado_en'].map((c) => efectivo('cupos_por_hora', c, 'UPDATE')),
  // Historia 005, criterio 2: la lista exacta suma los privilegios de las siete tablas de la inscripción (no se quita nada de lo anterior).
  // `apoderados` es la única tabla con DELETE. En `apoderados` y `fichas_medicas` el rol no tiene UPDATE sobre `creado_en` (P4).
  efectivo('alumnos', null, 'SELECT'),
  efectivo('alumnos', null, 'INSERT'),
  ...[
    'nombres',
    'apellidos',
    'fecha_nacimiento',
    'telefono',
    'correo',
    'direccion',
    'grado_colegio',
    'nivel',
    'foto_clave',
    'actualizado_en',
    'estado',
    'usuario_id',
    'qr_token',
    'qr_generado_en',
    'qr_clave_idempotencia',
  ].map((c) => efectivo('alumnos', c, 'UPDATE')),
  efectivo('apoderados', null, 'SELECT'),
  efectivo('apoderados', null, 'INSERT'),
  efectivo('apoderados', null, 'DELETE'),
  ...['nombres', 'apellidos', 'dni', 'telefono', 'parentesco', 'correo', 'actualizado_en'].map((c) =>
    efectivo('apoderados', c, 'UPDATE'),
  ),
  efectivo('fichas_medicas', null, 'SELECT'),
  efectivo('fichas_medicas', null, 'INSERT'),
  ...[
    'tipo_sangre',
    'enfermedades',
    'alergias',
    'medicamentos',
    'seguro',
    'contacto_emergencia_nombre',
    'contacto_emergencia_telefono',
    'actualizado_en',
  ].map((c) => efectivo('fichas_medicas', c, 'UPDATE')),
  efectivo('consentimientos', null, 'SELECT'),
  efectivo('consentimientos', null, 'INSERT'),
  efectivo('solicitudes_inscripcion', null, 'SELECT'),
  efectivo('solicitudes_inscripcion', null, 'INSERT'),
  ...['estado', 'actualizado_en'].map((c) => efectivo('solicitudes_inscripcion', c, 'UPDATE')),
  efectivo('matriculas', null, 'SELECT'),
  efectivo('matriculas', null, 'INSERT'),
  ...['estado', 'reserva_vence_en', 'actualizado_en', 'clases_usadas'].map((c) => efectivo('matriculas', c, 'UPDATE')),
  // Historia 039b, criterio 15: el cobro (sin DELETE; solo cambian el ajuste, quién, cuándo y `actualizado_en`).
  efectivo('cobros', null, 'SELECT'),
  efectivo('cobros', null, 'INSERT'),
  ...['monto_ajustado', 'motivo_ajuste', 'ajustado_por', 'ajustado_en', 'actualizado_en'].map((c) =>
    efectivo('cobros', c, 'UPDATE'),
  ),
  efectivo('matricula_horarios', null, 'SELECT'),
  efectivo('matricula_horarios', null, 'DELETE'),
  efectivo('matricula_horarios', null, 'INSERT'),
  efectivo('matricula_horarios', 'nivel', 'UPDATE'),
  efectivo('matricula_horarios', 'nivel_desde', 'UPDATE'),
  // Historia 038a, criterio 2: la vista con la clase unida (`security_invoker`): solo lectura.
  efectivo('horarios_con_clase', null, 'SELECT'),
  // Historia 006, criterio 2: la lista exacta suma los privilegios de las tres tablas de la caja (no se quita nada de lo anterior).
  // `movimientos_caja` no tiene UPDATE (los movimientos no cambian) y ninguna de las tres tiene DELETE.
  efectivo('cajas', null, 'SELECT'),
  efectivo('cajas', null, 'INSERT'),
  ...['estado', 'actualizado_en'].map((c) => efectivo('cajas', c, 'UPDATE')),
  efectivo('movimientos_caja', null, 'SELECT'),
  efectivo('movimientos_caja', null, 'INSERT'),
  efectivo('cierres_caja', null, 'SELECT'),
  efectivo('cierres_caja', null, 'INSERT'),
  // Historia 030 (criterio 1; D-39): la reapertura se elimina y la app pierde el UPDATE de `reabierto_por`, `reabierto_en` y `motivo_reapertura` (las columnas se quedan con su historia).
  // Historia 007, criterio 2: la lista exacta suma `pagos` (sin DELETE; el monto, el método, el número de operación, el comprobante, la fecha de
  // operación, el cobro y el alumno de un pago no cambian).
  efectivo('pagos', null, 'SELECT'),
  efectivo('pagos', null, 'INSERT'),
  ...['estado', 'verificado_por', 'verificado_en', 'motivo_rechazo', 'numero_ticket', 'actualizado_en'].map((c) =>
    efectivo('pagos', c, 'UPDATE'),
  ),
  // Historia 009, criterio 1: la lista exacta suma `asistencias` (una asistencia no cambia ni se borra: sin UPDATE ni DELETE).
  efectivo('asistencias', null, 'SELECT'),
  efectivo('asistencias', null, 'INSERT'),
  // Historia 009b, criterio 22: la lista exacta suma `inasistencias` (una falta no se borra ni se corrige: solo se cubre, una vez, con la asistencia del día).
  efectivo('inasistencias', null, 'SELECT'),
  efectivo('inasistencias', null, 'INSERT'),
  ...['asistencia_id', 'cubierta_en'].map((c) => efectivo('inasistencias', c, 'UPDATE')),
  // Historia 013, criterios 1 y 2: la lista exacta suma `evaluaciones` (la evaluación se crea y se corrige: SELECT, INSERT y UPDATE solo de sus nueve campos y de `actualizado_en`; quién, a quién y de qué mes no cambian; sin DELETE) y
  // `solicitudes_cambio_nivel` (la recomendación se crea y se resuelve una vez: SELECT, INSERT y UPDATE solo de la resolución; sin DELETE).
  efectivo('evaluaciones', null, 'SELECT'),
  efectivo('evaluaciones', null, 'INSERT'),
  ...[
    'nivel_crol',
    'nivel_espalda',
    'nivel_pecho',
    'nivel_mariposa',
    'resistencia',
    'respiracion',
    'tiempo_25m_cs',
    'tiempo_50m_cs',
    'observaciones',
    'actualizado_en',
  ].map((c) => efectivo('evaluaciones', c, 'UPDATE')),
  efectivo('solicitudes_cambio_nivel', null, 'SELECT'),
  efectivo('solicitudes_cambio_nivel', null, 'INSERT'),
  ...['estado', 'resuelta_por', 'resuelta_en', 'motivo_rechazo', 'actualizado_en'].map((c) =>
    efectivo('solicitudes_cambio_nivel', c, 'UPDATE'),
  ),
  // Historia 014, criterios 1 y 2: la lista exacta suma `multimedia` (la foto se reserva, se confirma, se borra y se limpia: SELECT, INSERT y UPDATE solo del estado, de quién y cuándo la eliminó, de cuándo se borraron sus archivos y de `actualizado_en`; sin DELETE).
  efectivo('multimedia', null, 'SELECT'),
  efectivo('multimedia', null, 'INSERT'),
  ...['estado', 'eliminada_en', 'eliminada_por', 'archivos_borrados_en', 'actualizado_en'].map((c) =>
    efectivo('multimedia', c, 'UPDATE'),
  ),
  // Historia 041b, criterio 36: aprobar y rechazar una foto escriben quién, cuándo y el motivo.
  ...['resuelta_por', 'resuelta_en', 'motivo_rechazo'].map((c) => efectivo('multimedia', c, 'UPDATE')),
  // Historia 016, criterio 1: la lista exacta suma `clases_particulares` (la clase se crea, se edita mientras está creada, se autoriza, se reprograma, se cobra y se cancela, pero su academia, quién la creó, cuándo y su clave de idempotencia no cambian: SELECT, INSERT y UPDATE solo de las
  // columnas editables y de `actualizado_en`; sin DELETE: una clase se cancela, no se borra). Los privilegios de `pagos` no cambian.
  efectivo('clases_particulares', null, 'SELECT'),
  efectivo('clases_particulares', null, 'INSERT'),
  ...[
    'alumno_id',
    'entrenador_id',
    'fecha',
    'hora_inicio',
    'duracion_minutos',
    'precio',
    'estado',
    'autorizada_por',
    'autorizada_en',
    'cancelada_por',
    'cancelada_en',
    'motivo_cancelacion',
    'actualizado_en',
  ].map((c) => efectivo('clases_particulares', c, 'UPDATE')),
  // Historia 017a, criterio 1: la lista exacta suma `cierres` (un cierre se registra y se anula, pero su fecha, su franja, su motivo, su academia, quién lo registró y su clave no cambian: SELECT, INSERT y UPDATE solo de `estado` y las columnas de la anulación; sin DELETE).
  efectivo('cierres', null, 'SELECT'),
  efectivo('cierres', null, 'INSERT'),
  ...['estado', 'anulado_por', 'anulado_en', 'motivo_anulacion', 'actualizado_en'].map((c) =>
    efectivo('cierres', c, 'UPDATE'),
  ),
  // Historia 017b, criterio 23: la lista exacta suma `recuperaciones_cierre` (una recuperación se asigna y se cambia de fecha y hora, pero su cierre, su clase, su academia y quién la asignó no cambian: SELECT, INSERT y UPDATE solo de `fecha`, `hora_inicio`, `hora_fin`, `actualizado_por` y `actualizado_en`; sin DELETE).
  efectivo('recuperaciones_cierre', null, 'SELECT'),
  efectivo('recuperaciones_cierre', null, 'INSERT'),
  ...['fecha', 'hora_inicio', 'hora_fin', 'actualizado_por', 'actualizado_en', 'vigente'].map((c) =>
    efectivo('recuperaciones_cierre', c, 'UPDATE'),
  ),
  // Historia 018a, criterio 1: la lista exacta suma `clases_recuperables` (una habilitación se crea, sube su `usadas` de uno en uno y se anula, pero su cantidad, su fecha límite, su motivo, su academia, su matrícula de origen y quién la autorizó no cambian: SELECT, INSERT y UPDATE solo de `usadas`, `estado` y las columnas de la anulación; sin DELETE).
  efectivo('clases_recuperables', null, 'SELECT'),
  efectivo('clases_recuperables', null, 'INSERT'),
  ...['usadas', 'estado', 'anulado_por', 'anulado_en', 'motivo_anulacion', 'actualizado_en'].map((c) =>
    efectivo('clases_recuperables', c, 'UPDATE'),
  ),
  // Historia 018b, criterio 19: la lista exacta suma `recuperaciones_agendadas` (una agendada se crea, se cancela o recibe su asistencia, pero su habilitación, su alumno, su clase, su fecha y quién la agendó no cambian: SELECT, INSERT y UPDATE solo de `estado`, `asistencia_id` y las columnas de la cancelación; sin DELETE).
  efectivo('recuperaciones_agendadas', null, 'SELECT'),
  efectivo('recuperaciones_agendadas', null, 'INSERT'),
  ...['estado', 'asistencia_id', 'cancelada_por', 'cancelada_en', 'motivo_cancelacion', 'actualizado_en'].map((c) =>
    efectivo('recuperaciones_agendadas', c, 'UPDATE'),
  ),
  // Historia 019, criterio 2: la lista exacta suma `pagos_entrenadores` (un pago se crea y se anula, pero su monto, su entrenador, su periodo, su fecha, su concepto, su origen, su movimiento de caja y su academia no cambian: SELECT, INSERT y UPDATE solo de `estado` y las columnas de la anulación; sin DELETE).
  efectivo('pagos_entrenadores', null, 'SELECT'),
  efectivo('pagos_entrenadores', null, 'INSERT'),
  ...['estado', 'anulado_por', 'anulado_en', 'motivo_anulacion', 'actualizado_en'].map((c) =>
    efectivo('pagos_entrenadores', c, 'UPDATE'),
  ),
  // Historia 022a, criterios 1 y 2: la lista exacta suma `logos_academia` (una fila por academia que se crea y se actualiza; la app no la borra: SELECT, INSERT y UPDATE de la tabla entera, sin DELETE).
  efectivo('logos_academia', null, 'SELECT'),
  efectivo('logos_academia', null, 'INSERT'),
  efectivo('logos_academia', null, 'UPDATE'),
  // Lote 037b, criterio 6.1: `qrs_yape_academia`, con los privilegios de `logos_academia` (una fila por academia que se crea y se actualiza; la app no la borra).
  efectivo('qrs_yape_academia', null, 'SELECT'),
  efectivo('qrs_yape_academia', null, 'INSERT'),
  efectivo('qrs_yape_academia', null, 'UPDATE'),
  // Historia 042, criterio 1: el DNI de un alumno y el DNI, los nombres y los apellidos de su cuenta (dos triggers los limitan).
  efectivo('alumnos', 'dni', 'UPDATE'),
  ...['dni', 'nombres', 'apellidos'].map((c) => efectivo('usuarios', c, 'UPDATE')),
  // Historia 042, criterio 2: `cambios_datos_alumno` (la app escribe los valores anteriores y nuevos y no los puede leer).
  efectivo('cambios_datos_alumno', null, 'INSERT'),
  // Historia 036b, criterio 22: además lee las dos columnas calculadas sin datos de salud.
  ...[
    'id',
    'academia_id',
    'auditoria_id',
    'alumno_id',
    'creado_en',
    'valores_antes_visibles',
    'valores_despues_visibles',
  ].map((c) => efectivo('cambios_datos_alumno', c, 'SELECT')),
  // Historia 041a, criterios 10 y 11: `propuestas_evaluacion` y `comentarios_alumno` (se crean y se resuelven: SELECT, INSERT y UPDATE solo del estado, la resolución (y la anulación del comentario) y `actualizado_en`; sin DELETE).
  efectivo('propuestas_evaluacion', null, 'SELECT'),
  efectivo('propuestas_evaluacion', null, 'INSERT'),
  ...['estado', 'resuelta_por', 'resuelta_en', 'motivo_rechazo', 'actualizado_en'].map((c) =>
    efectivo('propuestas_evaluacion', c, 'UPDATE'),
  ),
  efectivo('comentarios_alumno', null, 'SELECT'),
  efectivo('comentarios_alumno', null, 'INSERT'),
  ...[
    'estado',
    'resuelta_por',
    'resuelta_en',
    'motivo_rechazo',
    'anulada_por',
    'anulada_en',
    'motivo_anulacion',
    'actualizado_en',
  ].map((c) => efectivo('comentarios_alumno', c, 'UPDATE')),
  // Historia 043a, criterio 13: `bloqueos_cuenta` (un bloqueo se guarda y se cierra una vez: SELECT, INSERT y UPDATE solo de las columnas del cierre; sin DELETE).
  efectivo('bloqueos_cuenta', null, 'SELECT'),
  efectivo('bloqueos_cuenta', null, 'INSERT'),
  ...['reactivada_en', 'reactivada_por'].map((c) => efectivo('bloqueos_cuenta', c, 'UPDATE')),
  // Historia 043b, criterio 22: `permisos_sin_pago` (cambian el tope, lo usado, quién lo concedió o retiró y cuándo; nunca el alumno ni el mes) y `asistencias_sin_pago` (solo el aviso y el descuento). Sin DELETE.
  efectivo('permisos_sin_pago', null, 'SELECT'),
  efectivo('permisos_sin_pago', null, 'INSERT'),
  ...['tope', 'usadas', 'concedido_por', 'concedido_en', 'retirado_por', 'retirado_en', 'actualizado_en'].map((c) =>
    efectivo('permisos_sin_pago', c, 'UPDATE'),
  ),
  efectivo('asistencias_sin_pago', null, 'SELECT'),
  efectivo('asistencias_sin_pago', null, 'INSERT'),
  ...['avisado_por', 'avisado_en', 'matricula_id', 'descontada_en'].map((c) =>
    efectivo('asistencias_sin_pago', c, 'UPDATE'),
  ),
  // Historia 035a, criterio 1: `qr_entrenadores` (se regenera el token), `asistencias_entrenador` (solo se anula) y `faltas_entrenador` (solo se inserta). Sin `DELETE`.
  efectivo('qr_entrenadores', null, 'SELECT'),
  efectivo('qr_entrenadores', null, 'INSERT'),
  ...['token', 'generado_en', 'clave_idempotencia'].map((c) => efectivo('qr_entrenadores', c, 'UPDATE')),
  efectivo('asistencias_entrenador', null, 'SELECT'),
  efectivo('asistencias_entrenador', null, 'INSERT'),
  ...['anulada_en', 'anulada_por', 'motivo_anulacion'].map((c) => efectivo('asistencias_entrenador', c, 'UPDATE')),
  efectivo('faltas_entrenador', null, 'SELECT'),
  efectivo('faltas_entrenador', null, 'INSERT'),
  // Historia 047a, criterio 1: `fotos_entrenadores` (se reemplaza la foto; nunca el entrenador ni la academia). Sin `DELETE`.
  efectivo('fotos_entrenadores', null, 'SELECT'),
  efectivo('fotos_entrenadores', null, 'INSERT'),
  ...['clave', 'version', 'actualizado_en', 'actualizado_por'].map((c) => efectivo('fotos_entrenadores', c, 'UPDATE')),
  // Historia 048a, criterio 9: `apariencias_academia` (una fila por academia que se crea y se actualiza; SELECT, INSERT y UPDATE de la tabla entera, sin DELETE).
  efectivo('apariencias_academia', null, 'SELECT'),
  efectivo('apariencias_academia', null, 'INSERT'),
  efectivo('apariencias_academia', null, 'UPDATE'),
  // Historia 048b, criterio 21: `fondos_academia` (una fila por academia y forma que se crea y se actualiza; SELECT, INSERT y UPDATE de la tabla entera, sin DELETE).
  efectivo('fondos_academia', null, 'SELECT'),
  efectivo('fondos_academia', null, 'INSERT'),
  efectivo('fondos_academia', null, 'UPDATE'),
  // Historia 049, criterio 5 d: `limites_alumnos` (una fila por academia; SELECT, INSERT y UPDATE solo de `limite` y `actualizado_en`, sin DELETE).
  efectivo('limites_alumnos', null, 'SELECT'),
  efectivo('limites_alumnos', null, 'INSERT'),
  efectivo('limites_alumnos', 'limite', 'UPDATE'),
  efectivo('limites_alumnos', 'actualizado_en', 'UPDATE'),
];

async function cargarDeLaApi(): Promise<Modulo> {
  return cargarFuncionalidad<Modulo>('infraestructura/prisma/privilegios-app.ts', [
    'PRIVILEGIOS_APP',
    'privilegiosDeMas',
  ]);
}

async function cargarDeLosScripts(): Promise<Modulo> {
  const ruta = path.resolve(__dirname, '..', '..', '..', '..', 'scripts', 'lib', 'rol-app.mjs');
  const modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Partial<Modulo>;
  if (modulo.PRIVILEGIOS_APP === undefined || typeof modulo.privilegiosDeMas !== 'function') {
    throw new Error(
      'Falta la funcionalidad de la 001 (criterio 102): scripts/lib/rol-app.mjs no exporta PRIVILEGIOS_APP y privilegiosDeMas.',
    );
  }
  return modulo as Modulo;
}

describe('criterio 102 (P-20): PRIVILEGIOS_APP', () => {
  it('criterio 102: la lista de la API es exactamente la del criterio 2', async () => {
    const { PRIVILEGIOS_APP } = await cargarDeLaApi();

    expect(PRIVILEGIOS_APP.map(clave).sort()).toEqual(LISTA_DEL_CRITERIO_2.map(clave).sort());
  });

  it('criterio 102: cada elemento tiene tabla, columna (texto o null) y privilegio en mayusculas', async () => {
    const { PRIVILEGIOS_APP } = await cargarDeLaApi();

    for (const elemento of PRIVILEGIOS_APP) {
      expect(typeof elemento.tabla).toBe('string');
      expect(elemento.columna === null || typeof elemento.columna === 'string').toBe(true);
      expect(elemento.privilegio).toBe(elemento.privilegio.toUpperCase());
    }
  });

  it('criterio 102: ninguna entrada concede DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    const { PRIVILEGIOS_APP } = await cargarDeLaApi();

    // Historia 005: la excepción es DELETE sobre `apoderados` (se borra al apoderado de quien vuelve a inscribirse como mayor). Historia 010c (A2): también DELETE sobre `matricula_clases`. Lote 037a (criterio 7.3): también DELETE sobre `planes`.
    expect(
      PRIVILEGIOS_APP.filter((p) => ['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'].includes(p.privilegio))
        .map(clave)
        .sort(),
    ).toEqual(['apoderados|*|DELETE', 'matricula_horarios|*|DELETE', 'planes|*|DELETE']);
  });

  it('criterio 102: la lista de la API y la de scripts/lib/rol-app.mjs son iguales', async () => {
    const api = await cargarDeLaApi();
    const scripts = await cargarDeLosScripts();

    expect(scripts.PRIVILEGIOS_APP.map(clave).sort()).toEqual(api.PRIVILEGIOS_APP.map(clave).sort());
    expect(scripts.PRIVILEGIOS_APP.length).toBe(api.PRIVILEGIOS_APP.length);
  });

  it('criterio 102: privilegiosDeMas de la API y la de los scripts dan el mismo resultado para las mismas entradas', async () => {
    const api = await cargarDeLaApi();
    const scripts = await cargarDeLosScripts();
    const casos: PrivilegioApp[][] = [
      [],
      [...LISTA_DEL_CRITERIO_2],
      [efectivo('auditoria', null, 'TRUNCATE')],
      [efectivo('academias', 'nombre_corto', 'UPDATE'), efectivo('superadmins', null, 'REFERENCES')],
    ];

    for (const caso of casos) {
      expect(scripts.privilegiosDeMas(caso).length).toBe(api.privilegiosDeMas(caso).length);
    }
  });
});

describe.each([
  ['la API', cargarDeLaApi],
  ['scripts/lib/rol-app.mjs', cargarDeLosScripts],
])('criterio 102 (P-20): privilegiosDeMas en %s', (_nombre, cargar) => {
  it('criterio 102: sin privilegios efectivos devuelve una lista vacia', async () => {
    const { privilegiosDeMas } = await cargar();

    expect(privilegiosDeMas([])).toEqual([]);
  });

  it('criterio 102: los privilegios exactos del criterio 2 no tienen nada de mas', async () => {
    const { privilegiosDeMas } = await cargar();

    expect(privilegiosDeMas(LISTA_DEL_CRITERIO_2)).toEqual([]);
  });

  it('criterio 102: los privilegios de columna que la tabla entera ya permite no cuentan (SELECT de cada columna de academias)', async () => {
    const { privilegiosDeMas } = await cargar();

    const columnas = [
      'id',
      'nombre',
      'nombre_corto',
      'estado',
      'motivo_suspension',
      'suspendida_en',
      'creada_en',
      'actualizada_en',
    ];

    expect(privilegiosDeMas(columnas.map((c) => efectivo('academias', c, 'SELECT')))).toEqual([]);
    expect(privilegiosDeMas(columnas.map((c) => efectivo('academias', c, 'INSERT')))).toEqual([]);
  });

  it('criterio 102: UPDATE de columna sobre una tabla con UPDATE de tabla entera no cuenta (configuraciones)', async () => {
    const { privilegiosDeMas } = await cargar();

    expect(privilegiosDeMas([efectivo('configuraciones', 'valor', 'UPDATE')])).toEqual([]);
  });

  it('criterio 102: UPDATE de las columnas permitidas de academias y superadmins no cuenta', async () => {
    const { privilegiosDeMas } = await cargar();

    expect(
      privilegiosDeMas([
        efectivo('academias', 'estado', 'UPDATE'),
        efectivo('academias', 'actualizada_en', 'UPDATE'),
        efectivo('superadmins', 'ultimo_acceso', 'UPDATE'),
        efectivo('superadmins', 'version_token', 'UPDATE'),
      ]),
    ).toEqual([]);
  });

  it.each([
    ['TRUNCATE de auditoria', efectivo('auditoria', null, 'TRUNCATE'), ['auditoria', 'TRUNCATE']],
    ['DELETE de configuraciones', efectivo('configuraciones', null, 'DELETE'), ['configuraciones', 'DELETE']],
    [
      'UPDATE de auditoria_plataforma',
      efectivo('auditoria_plataforma', null, 'UPDATE'),
      ['auditoria_plataforma', 'UPDATE'],
    ],
    ['UPDATE de toda la tabla academias', efectivo('academias', null, 'UPDATE'), ['academias', 'UPDATE']],
    ['REFERENCES de superadmins', efectivo('superadmins', null, 'REFERENCES'), ['superadmins', 'REFERENCES']],
    ['TRIGGER de auditoria', efectivo('auditoria', null, 'TRIGGER'), ['auditoria', 'TRIGGER']],
    ['SELECT de _prisma_migrations', efectivo('_prisma_migrations', null, 'SELECT'), ['_prisma_migrations', 'SELECT']],
    ['UPDATE de auditoria', efectivo('auditoria', null, 'UPDATE'), ['auditoria', 'UPDATE']],
    ['SELECT de una tabla que no esta en la lista', efectivo('tabla_nueva', null, 'SELECT'), ['tabla_nueva', 'SELECT']],
    ['USAGE de una secuencia', efectivo('secuencia_nueva', null, 'USAGE'), ['secuencia_nueva', 'USAGE']],
  ])('criterio 102: %s se informa con la tabla y el privilegio', async (_nombre, privilegio, palabras) => {
    const { privilegiosDeMas } = await cargar();

    const textos = privilegiosDeMas([privilegio]);

    expect(textos).toHaveLength(1);
    for (const palabra of palabras) expect(textos[0]).toContain(palabra);
  });

  it.each([
    [
      'UPDATE (nombre_corto) de academias',
      efectivo('academias', 'nombre_corto', 'UPDATE'),
      ['academias', 'nombre_corto', 'UPDATE'],
    ],
    [
      'UPDATE (clave_hash) de superadmins',
      efectivo('superadmins', 'clave_hash', 'UPDATE'),
      ['superadmins', 'clave_hash', 'UPDATE'],
    ],
    ['UPDATE (id) de academias', efectivo('academias', 'id', 'UPDATE'), ['academias', 'id', 'UPDATE']],
    ['REFERENCES (id) de academias', efectivo('academias', 'id', 'REFERENCES'), ['academias', 'REFERENCES']],
    [
      'UPDATE (correo) de superadmins',
      efectivo('superadmins', 'correo', 'UPDATE'),
      ['superadmins', 'correo', 'UPDATE'],
    ],
    ['INSERT (id) de superadmins', efectivo('superadmins', 'id', 'INSERT'), ['superadmins', 'INSERT']],
  ])('criterio 102: %s se informa con la tabla, la columna y el privilegio', async (_nombre, privilegio, palabras) => {
    const { privilegiosDeMas } = await cargar();

    const textos = privilegiosDeMas([privilegio]);

    expect(textos).toHaveLength(1);
    for (const palabra of palabras) expect(textos[0]).toContain(palabra);
  });

  it('criterio 102: devuelve un texto por cada privilegio de mas, no solo el primero', async () => {
    const { privilegiosDeMas } = await cargar();

    const textos = privilegiosDeMas([
      ...LISTA_DEL_CRITERIO_2,
      efectivo('auditoria', null, 'TRUNCATE'),
      efectivo('configuraciones', null, 'DELETE'),
      efectivo('academias', 'nombre_corto', 'UPDATE'),
    ]);

    expect(textos).toHaveLength(3);
    expect(new Set(textos).size).toBe(3);
  });

  it('criterio 102: un privilegio que falta no se informa (solo importan los de mas)', async () => {
    const { privilegiosDeMas } = await cargar();

    expect(
      privilegiosDeMas(
        LISTA_DEL_CRITERIO_2.filter((p) => !(p.tabla === 'configuraciones' && p.privilegio === 'UPDATE')),
      ),
    ).toEqual([]);
    expect(privilegiosDeMas([efectivo('auditoria', null, 'SELECT')])).toEqual([]);
  });

  it('criterio 102: el nombre de la tabla no se confunde con otro parecido (auditoria vs auditoria_plataforma)', async () => {
    const { privilegiosDeMas } = await cargar();

    expect(privilegiosDeMas([efectivo('auditoria_plataforma', null, 'INSERT')])).toEqual([]);
    expect(privilegiosDeMas([efectivo('auditoria_plataforma_x', null, 'INSERT')])).toHaveLength(1);
  });
});
