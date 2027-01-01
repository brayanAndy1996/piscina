// spec: 001-academias-aislamiento (pruebas protegidas)
// Actualizada por la 047a (spec 047-carnets, criterio 1 y «Pruebas protegidas existentes que cambian»; D-44 punto 2, aprobada por Bryan el 30/12/2026): la lista exacta suma `fotos_entrenadores` (SELECT, INSERT y UPDATE solo de `clave`, `version`, `actualizado_en` y `actualizado_por`), sin DELETE. No se quitó ni se cambió nada más.
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 36 y 37; D-43): la lista exacta de `PRIVILEGIOS_APP` suma `UPDATE` de `multimedia.resuelta_por`, `resuelta_en` y `motivo_rechazo` (aprobar y rechazar fotos). No se quitó ni se cambió nada más.
// Actualizada por la 039b (spec 039-cobro, criterios 15 y 17, aprobada por Bryan): suma `cobros` (SELECT, INSERT y UPDATE solo de `monto_ajustado`, `motivo_ajuste`, `ajustado_por`, `ajustado_en` y `actualizado_en`, sin DELETE) y `matriculas` pierde el `UPDATE` de las cuatro columnas del ajuste. No se cambió nada más.
// Actualizada por la 039a (spec 039-cobro, criterios 6 y 7; D-43 puntos 10, 11 y 13, aprobada por Bryan el 23/12/2026): salen `descuentos` y las tres columnas del descuento de `matriculas`; entran `ajustado_por` y `ajustado_en`.
// Actualizada por la 038a, ronda 1 (spec 038-cupo-por-hora, criterio 13 b y «Cambios al modelo de datos»; DT-15): la app suma `UPDATE` de `matricula_horarios.nivel_desde`, como el de `nivel`. No se quitó ni se cambió nada más.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 1 y 2; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (SELECT, INSERT, DELETE y UPDATE solo de `nivel`) reemplaza a `matricula_clases` y se suma SELECT en la vista `horarios_con_clase`. No se quitó ni se cambió nada más.
// Actualizada por el lote 037a (spec 037-ajustes-inscripcion-y-panel, criterios 7.2 y 7.3; D-43, punto 18): la lista exacta suma `planes` con `DELETE` (un plan sin matrículas se elimina). No se quitó ni se cambió nada más.
// Actualizada por la 031 (spec 031-inscripcion-anticipada, entrega 031a, criterios 1 y 3 y A3; aprobado por Bryan el 19/12/2026): la lista exacta de `PRIVILEGIOS_APP` suma el UPDATE de `clases.vigencia_inicio` y `clases.vigencia_fin`. No se quitó ni se cambió nada más.
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 1 y «Pruebas protegidas existentes que cambian»; D-39): `cierres_caja` pierde el UPDATE de `reabierto_por`, `reabierto_en` y `motivo_reapertura`. No se cambió nada más.
// Actualizada por la 007 (spec 007-pagos, criterio 2 y «Pruebas protegidas anteriores que amplía la 007a»): la lista exacta de `PRIVILEGIOS_APP` suma `pagos` (SELECT, INSERT y UPDATE solo de `estado`, `verificado_por`, `verificado_en`, `motivo_rechazo`, `numero_ticket` y `actualizado_en`), `alumnos.estado`, `alumnos.usuario_id`, `matriculas.monto_ajustado` y `matriculas.motivo_ajuste`. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 008 (spec 008-carnet-qr, criterio 1): la lista exacta suma `alumnos.qr_token`, `alumnos.qr_generado_en` y `alumnos.qr_clave_idempotencia` (UPDATE). No se quitó ni se cambió nada más.
// Actualizada por la 009 (spec 009-asistencia, criterio 1 e «Impacto en especificaciones anteriores»; cambio aprobado por Bryan el 25/11/2026): la lista exacta suma `asistencias` (SELECT e INSERT) y `matriculas.clases_usadas` (UPDATE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 009b (spec 009-asistencia, criterio 22): la lista exacta suma `inasistencias` (SELECT, INSERT y UPDATE de `asistencia_id` y `cubierta_en`). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 010c (spec 010-mensualidades, criterio 34 y A2, aprobado por Bryan el 26/11/2026): la lista exacta de `PRIVILEGIOS_APP` suma `matricula_clases` con `DELETE` (el cambio de horario borra las clases que salen; segunda excepción a «sin DELETE», junto a `apoderados`). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 013 (spec 013-evaluaciones-nivel, criterios 1 y 2 y A2, aprobado por Bryan el 29/11/2026): la lista exacta de `PRIVILEGIOS_APP` suma `evaluaciones` (SELECT, INSERT y UPDATE de los nueve campos de la evaluación y `actualizado_en`, sin DELETE) y `solicitudes_cambio_nivel` (SELECT, INSERT y UPDATE de `estado`, `resuelta_por`, `resuelta_en`, `motivo_rechazo` y `actualizado_en`, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 014 (spec 014-multimedia, criterios 1 y 2 y A2, aprobado por Bryan el 30/11/2026): la lista exacta de `PRIVILEGIOS_APP` suma `multimedia` (SELECT, INSERT y UPDATE de `estado`, `eliminada_en`, `eliminada_por`, `archivos_borrados_en` y `actualizado_en`, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 015 (spec 015-codigos-descuento, criterios 1 y 2 y A1, aprobado por Bryan el 30/11/2026): la lista exacta de `PRIVILEGIOS_APP` suma `descuentos` (SELECT, INSERT y UPDATE de `descripcion`, `tipo`, `valor`, `fecha_inicio`, `fecha_fin`, `usos_maximos`, `usos_por_alumno`, `plan_ids`, `activo` y `actualizado_en`, sin DELETE) y el UPDATE de `matriculas.descuento_id`, `matriculas.descuento_tipo` y `matriculas.descuento_valor`. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 016 (spec 016-clases-particulares, criterio 1 y A1, aprobado por Bryan el 30/11/2026): la lista exacta de `PRIVILEGIOS_APP` suma `clases_particulares` (SELECT, INSERT y UPDATE de `alumno_id`, `entrenador_id`, `fecha`, `hora_inicio`, `duracion_minutos`, `precio`, `estado`, `autorizada_por`, `autorizada_en`, `cancelada_por`, `cancelada_en`, `motivo_cancelacion` y `actualizado_en`, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 017a (spec 017-dias-cierre-recuperacion, criterio 1 y A1, aprobado por Bryan el 04/12/2026): la lista exacta suma `cierres` (SELECT, INSERT y UPDATE solo de `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`, sin DELETE). `recuperaciones_cierre` y sus privilegios entran con la 017b, que crea esa tabla. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 017b (spec 017-dias-cierre-recuperacion, criterio 23 y A1, aprobado por Bryan el 04/12/2026): la lista exacta suma `recuperaciones_cierre` (SELECT, INSERT y UPDATE solo de `fecha`, `hora_inicio`, `hora_fin`, `actualizado_por` y `actualizado_en`, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 017b, ronda 1 (spec 017-dias-cierre-recuperacion, criterio 42, M-2 y A8, aprobado por Bryan el 05/12/2026): la lista exacta suma `recuperaciones_cierre|vigente|UPDATE`. Nada se quitó.
// Actualizada por la 018a (spec 018-clases-recuperables, criterio 1 y A1, aprobado por Bryan el 05/12/2026): la lista exacta suma `clases_recuperables` (SELECT, INSERT y UPDATE solo de `usadas`, `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`, sin DELETE). `recuperaciones_agendadas` entra con la 018b. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 018b (spec 018-clases-recuperables, criterio 19 y A1 segunda parte, aprobado por Bryan el 05/12/2026): la lista exacta suma `recuperaciones_agendadas` (SELECT, INSERT y UPDATE solo de `estado`, `asistencia_id`, `cancelada_por`, `cancelada_en`, `motivo_cancelacion` y `actualizado_en`, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 019 (spec 019-pagos-entrenadores, criterio 2; A1 (019), aprobado por Bryan el 07/12/2026): la lista exacta suma `pagos_entrenadores` (SELECT, INSERT y UPDATE solo de `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 022a (spec 022-logo-academia, criterios 1 y 2; A1 (022a), aprobado por Bryan el 17/12/2026): la lista exacta suma `logos_academia` (SELECT, INSERT y UPDATE de la tabla entera, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 031b (spec 031-inscripcion-anticipada, criterio 14; A1 (031b), aprobado por Bryan el 20/12/2026): la lista exacta suma `aperturas_inscripcion` (SELECT e INSERT de la tabla entera, UPDATE solo de `abre_el`, `actualizado_por` y `actualizado_en`, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 039c (spec 039-cobro, criterio 41; D-43 punto 6, aprobada por Bryan el 23/12/2026): la migración borra `aperturas_inscripcion` y con ella sus privilegios. No cambia nada más.
// Actualizada por el lote 037b (specs/037-ajustes-inscripcion-y-panel, cambio 6, criterio 6.1; D-43 punto 12 y «Pruebas protegidas que cambian», aprobado por Bryan el 22/12/2026): la lista exacta suma `qrs_yape_academia` (SELECT, INSERT y UPDATE de la tabla entera, sin DELETE). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 042 (edición de los datos del alumno, spec 042-edicion-datos-alumno, criterios 1 y 2; D-43 punto 14): la lista exacta suma el UPDATE de `alumnos.dni` y de `usuarios.dni`, `nombres` y `apellidos`, y `cambios_datos_alumno` (INSERT de la tabla y SELECT solo de `id`, `academia_id`, `auditoria_id`, `alumno_id` y `creado_en`). No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 036b (spec 036-auditoria-avanzada, criterio 22 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 27/12/2026): la lista exacta suma el SELECT de `cambios_datos_alumno.valores_antes_visibles` y `valores_despues_visibles` (columnas calculadas sin datos de salud; las originales siguen sin lectura). No se quitó ni se cambió nada más.
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 10 y 11; D-43, P6 y P7, aprobada por Bryan el 22/12/2026): la lista exacta de `PRIVILEGIOS_APP` suma `propuestas_evaluacion` (SELECT, INSERT y UPDATE de `estado`, `resuelta_por`, `resuelta_en`, `motivo_rechazo` y `actualizado_en`) y `comentarios_alumno` (lo mismo más `anulada_por`, `anulada_en` y `motivo_anulacion`), sin DELETE. No se quitó ni se cambió nada de lo anterior.
// Pruebas unitarias de la ronda 3 del ataque sobre `scripts/lib/rol-app.mjs` (solo modulos `node:*`) y las sentencias del hook de
// sesion:
//  - Criterio 103, precision P-19: `problemasDeConfiguracionApp({ rolconfig, bases })` con `rolconfig: string[] | null` (de
//    `pg_roles`) y `bases: string[]` (nombres de las bases con filas de `pg_db_role_setting` para el rol): `[]` si `rolconfig` es
//    nulo o vacio y `bases` esta vacia; si no, un problema con `ALTER ROLE aquagestion_app RESET ALL;` y uno por base con
//    `ALTER ROLE aquagestion_app IN DATABASE <base> RESET ALL;`.
//  - Criterio 102, precision P-20: `PRIVILEGIOS_APP` y `privilegiosDeMas` (la comparacion con la lista de la API esta en
//    backend/src/infraestructura/prisma/privilegios-app.test.ts).
//  - Criterio 104, precision P-22: `verificadorScram(clave, { sal, iteraciones })` devuelve
//    `SCRAM-SHA-256$<iteraciones>:<sal en base64>$<StoredKey en base64>:<ServerKey en base64>` (por defecto 4096 iteraciones y 16
//    bytes de sal aleatoria) y lanza un error que no contiene la clave si esta tiene caracteres fuera de U+0020 a U+007E. Las
//    sentencias que fijan una contrasena (`sentenciaCrearRolApp` y `sentenciaCrearRol` del hook) la envian como verificador, nunca
//    en claro: el texto no contiene la contrasena, ni escapada ni codificada como en la URL; con caracteres fuera de ASCII
//    imprimible el paso falla nombrando la variable (DATABASE_URL_APP o DATABASE_URL) sin mostrar la contrasena.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): la lista exacta suma `cupos_por_hora` (SELECT, INSERT y UPDATE solo de `cupo`, `actualizado_por` y `actualizado_en`, sin DELETE) y quita el UPDATE de `clases.aforo`. No se quitó ni se cambió nada más.
// Actualizada por la 043a (spec 043-pagos-pendientes, criterio 13 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 26/12/2026): la lista exacta suma `bloqueos_cuenta` (SELECT, INSERT y UPDATE solo de `reactivada_en` y `reactivada_por`, sin DELETE). No se quitó ni se cambió nada más.
// Actualizada por la 043b (spec 043-pagos-pendientes, criterio 22 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 26/12/2026): la lista exacta suma `permisos_sin_pago` y `asistencias_sin_pago` (SELECT, INSERT y UPDATE solo de las columnas que cambian; sin DELETE). No se quitó ni se cambió nada más.
// Actualizada por la 035a (spec 035-asistencia-entrenadores, criterio 1 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 27/12/2026): la lista exacta suma `qr_entrenadores` (SELECT, INSERT y UPDATE solo de `token`, `generado_en` y `clave_idempotencia`), `asistencias_entrenador` (SELECT, INSERT y UPDATE solo de las tres columnas de la anulación) y `faltas_entrenador` (SELECT e INSERT), sin DELETE. No se quitó ni se cambió nada más.
// Actualizada por la 048a (spec 048-apariencia-academia, criterios 7, 9 y 20; D-48): la lista exacta suma `apariencias_academia` (SELECT, INSERT y UPDATE de la tabla entera, sin DELETE). No se quitó ni se cambió nada más.
// Actualizada por la 048b (spec 048-apariencia-academia, criterios 21 y 28; D-48): la lista exacta suma `fondos_academia` (SELECT, INSERT y UPDATE de la tabla entera, sin DELETE). No se quitó ni se cambió nada más.
// Actualizada por la 049 (spec 049-limite-alumnos, criterio 5 d; D-47): la lista exacta suma `limites_alumnos` (SELECT e INSERT de la tabla, y UPDATE solo de `limite` y `actualizado_en`; sin DELETE). No se quitó ni se cambió nada más.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  cargarEvaluacionRolApp,
  cargarUtilidadesEntorno,
  sentenciaCrearRol,
  sentenciaCrearRolApp,
} from '../../.claude/hooks/preparar-sesion.mjs';

const carpetaScripts = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUTA_MODULO = path.join(carpetaScripts, 'lib', 'rol-app.mjs');

/** Carga una exportacion de scripts/lib/rol-app.mjs; si falta, la prueba falla con un mensaje claro. */
async function cargar(nombre) {
  const modulo = await import(/* @vite-ignore */ pathToFileURL(RUTA_MODULO).href);
  if (modulo[nombre] === undefined) {
    throw new Error(`Falta la funcionalidad de la 001 (ronda 3): scripts/lib/rol-app.mjs no exporta ${nombre}.`);
  }
  return modulo[nombre];
}

beforeAll(async () => {
  await cargarUtilidadesEntorno();
  await cargarEvaluacionRolApp();
});

const comoTexto = (problema) => (typeof problema === 'string' ? problema : JSON.stringify(problema));

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 103 (P-19)
// ---------------------------------------------------------------------------------------------------------------------

describe('criterio 103 (P-19): problemasDeConfiguracionApp', () => {
  it.each([
    ['rolconfig nulo y sin bases', { rolconfig: null, bases: [] }],
    ['rolconfig vacio y sin bases', { rolconfig: [], bases: [] }],
  ])('criterio 103: %s no devuelve ningun problema', async (_nombre, fila) => {
    const problemasDeConfiguracionApp = await cargar('problemasDeConfiguracionApp');

    expect(problemasDeConfiguracionApp(fila)).toEqual([]);
  });

  it('criterio 103: un rolconfig con valores devuelve un problema con ALTER ROLE aquagestion_app RESET ALL;', async () => {
    const problemasDeConfiguracionApp = await cargar('problemasDeConfiguracionApp');

    const problemas = problemasDeConfiguracionApp({ rolconfig: ['statement_timeout=1min'], bases: [] });

    expect(problemas.length).toBeGreaterThan(0);
    expect(problemas.map(comoTexto).join('\n')).toContain('ALTER ROLE aquagestion_app RESET ALL;');
  });

  it('criterio 103: una base con valores propios devuelve un problema con ALTER ROLE aquagestion_app IN DATABASE <base> RESET ALL;', async () => {
    const problemasDeConfiguracionApp = await cargar('problemasDeConfiguracionApp');

    const problemas = problemasDeConfiguracionApp({ rolconfig: null, bases: ['aquagestion_pruebas'] });

    expect(problemas.length).toBeGreaterThan(0);
    expect(problemas.map(comoTexto).join('\n')).toContain(
      'ALTER ROLE aquagestion_app IN DATABASE aquagestion_pruebas RESET ALL;',
    );
  });

  it('criterio 103: devuelve un problema por cada base', async () => {
    const problemasDeConfiguracionApp = await cargar('problemasDeConfiguracionApp');

    const problemas = problemasDeConfiguracionApp({
      rolconfig: [],
      bases: ['aquagestion', 'aquagestion_pruebas', 'otra_base'],
    });

    const texto = problemas.map(comoTexto).join('\n');
    for (const base of ['aquagestion', 'aquagestion_pruebas', 'otra_base']) {
      expect(texto).toContain(`ALTER ROLE aquagestion_app IN DATABASE ${base} RESET ALL;`);
    }
    expect(problemas.filter((problema) => comoTexto(problema).includes('IN DATABASE'))).toHaveLength(3);
  });

  it('criterio 103: con rolconfig y bases devuelve los dos tipos de problema', async () => {
    const problemasDeConfiguracionApp = await cargar('problemasDeConfiguracionApp');

    const texto = problemasDeConfiguracionApp({ rolconfig: ['row_security=off'], bases: ['aquagestion'] })
      .map(comoTexto)
      .join('\n');

    expect(texto).toContain('ALTER ROLE aquagestion_app RESET ALL;');
    expect(texto).toContain('ALTER ROLE aquagestion_app IN DATABASE aquagestion RESET ALL;');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 102 (P-20), lado de los scripts
// ---------------------------------------------------------------------------------------------------------------------

describe('criterio 102 (P-20): PRIVILEGIOS_APP y privilegiosDeMas en scripts/lib/rol-app.mjs', () => {
  const clave = (p) => `${p.tabla}|${p.columna ?? '*'}|${p.privilegio}`;
  const efectivo = (tabla, columna, privilegio) => ({ tabla, columna, privilegio });

  it('criterio 102: PRIVILEGIOS_APP es exactamente la lista del criterio 2', async () => {
    const PRIVILEGIOS_APP = await cargar('PRIVILEGIOS_APP');

    const esperada = [
      'academias|*|SELECT',
      'academias|*|INSERT',
      'academias|estado|UPDATE',
      'academias|motivo_suspension|UPDATE',
      'academias|suspendida_en|UPDATE',
      'academias|actualizada_en|UPDATE',
      'superadmins|*|SELECT',
      'superadmins|intentos_fallidos|UPDATE',
      'superadmins|bloqueado_hasta|UPDATE',
      'superadmins|ultimo_acceso|UPDATE',
      'superadmins|version_token|UPDATE',
      'superadmins|actualizado_en|UPDATE',
      'auditoria|*|SELECT',
      'auditoria|*|INSERT',
      'auditoria_plataforma|*|SELECT',
      'auditoria_plataforma|*|INSERT',
      'configuraciones|*|SELECT',
      'configuraciones|*|INSERT',
      'configuraciones|*|UPDATE',
      // Historia 002, criterio 2: se suman los privilegios de `usuarios` (no se quita nada de lo anterior).
      'usuarios|*|SELECT',
      'usuarios|*|INSERT',
      'usuarios|clave_hash|UPDATE',
      'usuarios|debe_cambiar_clave|UPDATE',
      'usuarios|estado|UPDATE',
      'usuarios|version_token|UPDATE',
      'usuarios|intentos_fallidos|UPDATE',
      'usuarios|bloqueado_hasta|UPDATE',
      'usuarios|ultimo_acceso|UPDATE',
      'usuarios|actualizado_en|UPDATE',
      // Historia 004, criterio 2: se suman los privilegios de `planes` y `clases` (no se quita nada de lo anterior).
      'planes|*|SELECT',
      'planes|*|INSERT',
      // Lote 037a, criterio 7.3 (D-43, 18): un plan sin matrículas se elimina.
      'planes|*|DELETE',
      'planes|nombre|UPDATE',
      'planes|veces_por_semana|UPDATE',
      'planes|clases_por_mes|UPDATE',
      'planes|duracion_minutos|UPDATE',
      'planes|precio|UPDATE',
      'planes|dias_permitidos|UPDATE',
      'planes|franjas_permitidas|UPDATE',
      'planes|niveles_aplicables|UPDATE',
      'planes|vigencia_inicio|UPDATE',
      'planes|vigencia_fin|UPDATE',
      'planes|activo|UPDATE',
      'planes|actualizado_en|UPDATE',
      'clases|*|SELECT',
      'clases|*|INSERT',
      'clases|entrenador_id|UPDATE',
      'clases|activo|UPDATE',
      'clases|actualizado_en|UPDATE',
      'clases|vigencia_inicio|UPDATE',
      'clases|vigencia_fin|UPDATE',
      // Historia 038b, criterio 16: el cupo por hora (sin DELETE; `clases` pierde `aforo`).
      'cupos_por_hora|*|SELECT',
      'cupos_por_hora|*|INSERT',
      'cupos_por_hora|cupo|UPDATE',
      'cupos_por_hora|actualizado_por|UPDATE',
      'cupos_por_hora|actualizado_en|UPDATE',
      // Historia 005, criterio 2: se suman los privilegios de las siete tablas de la inscripción (no se quita nada de lo anterior).
      // `apoderados` es la única tabla con DELETE. El rol no tiene UPDATE sobre `creado_en` de `apoderados` ni de `fichas_medicas` (P4).
      'alumnos|*|SELECT',
      'alumnos|*|INSERT',
      'alumnos|nombres|UPDATE',
      'alumnos|apellidos|UPDATE',
      'alumnos|fecha_nacimiento|UPDATE',
      'alumnos|telefono|UPDATE',
      'alumnos|correo|UPDATE',
      'alumnos|direccion|UPDATE',
      'alumnos|grado_colegio|UPDATE',
      'alumnos|nivel|UPDATE',
      'alumnos|foto_clave|UPDATE',
      'alumnos|actualizado_en|UPDATE',
      // Historia 007, criterio 2: la confirmación del pago pasa al alumno a `ALUMNO_ACTIVO` con su cuenta.
      'alumnos|estado|UPDATE',
      'alumnos|usuario_id|UPDATE',
      // Historia 008, criterio 1: el QR del carnet (token, fecha y clave de idempotencia de la regeneración).
      'alumnos|qr_token|UPDATE',
      'alumnos|qr_generado_en|UPDATE',
      'alumnos|qr_clave_idempotencia|UPDATE',
      'apoderados|*|SELECT',
      'apoderados|*|INSERT',
      'apoderados|*|DELETE',
      'apoderados|nombres|UPDATE',
      'apoderados|apellidos|UPDATE',
      'apoderados|dni|UPDATE',
      'apoderados|telefono|UPDATE',
      'apoderados|parentesco|UPDATE',
      'apoderados|correo|UPDATE',
      'apoderados|actualizado_en|UPDATE',
      'fichas_medicas|*|SELECT',
      'fichas_medicas|*|INSERT',
      'fichas_medicas|tipo_sangre|UPDATE',
      'fichas_medicas|enfermedades|UPDATE',
      'fichas_medicas|alergias|UPDATE',
      'fichas_medicas|medicamentos|UPDATE',
      'fichas_medicas|seguro|UPDATE',
      'fichas_medicas|contacto_emergencia_nombre|UPDATE',
      'fichas_medicas|contacto_emergencia_telefono|UPDATE',
      'fichas_medicas|actualizado_en|UPDATE',
      'consentimientos|*|SELECT',
      'consentimientos|*|INSERT',
      'solicitudes_inscripcion|*|SELECT',
      'solicitudes_inscripcion|*|INSERT',
      'solicitudes_inscripcion|estado|UPDATE',
      'solicitudes_inscripcion|actualizado_en|UPDATE',
      // Historia 039b, criterio 15: el cobro (sin DELETE; solo cambian el ajuste, quién, cuándo y `actualizado_en`).
      'cobros|*|SELECT',
      'cobros|*|INSERT',
      'cobros|monto_ajustado|UPDATE',
      'cobros|motivo_ajuste|UPDATE',
      'cobros|ajustado_por|UPDATE',
      'cobros|ajustado_en|UPDATE',
      'cobros|actualizado_en|UPDATE',
      'matriculas|*|SELECT',
      'matriculas|*|INSERT',
      'matriculas|estado|UPDATE',
      'matriculas|reserva_vence_en|UPDATE',
      'matriculas|actualizado_en|UPDATE',
      // Historia 009, criterio 1: cada asistencia descuenta una clase de la matrícula.
      'matriculas|clases_usadas|UPDATE',
      'matricula_horarios|*|SELECT',
      'matricula_horarios|*|INSERT',
      // Historia 010c, criterio 34 (A2): el cambio de horario borra los días y horas que salen.
      'matricula_horarios|*|DELETE',
      'matricula_horarios|nivel|UPDATE',
      'matricula_horarios|nivel_desde|UPDATE',
      // Historia 038a, criterio 2: la vista con la clase unida (`security_invoker`): solo lectura.
      'horarios_con_clase|*|SELECT',
      // Historia 006, criterio 2: se suman los privilegios de las tres tablas de la caja (no se quita nada de lo anterior).
      // `movimientos_caja` no tiene UPDATE (los movimientos no cambian) y ninguna de las tres tiene DELETE.
      'cajas|*|SELECT',
      'cajas|*|INSERT',
      'cajas|estado|UPDATE',
      'cajas|actualizado_en|UPDATE',
      'movimientos_caja|*|SELECT',
      'movimientos_caja|*|INSERT',
      'cierres_caja|*|SELECT',
      'cierres_caja|*|INSERT',
      // Historia 030 (criterio 1; D-39): sin UPDATE de las columnas de la reapertura (la reapertura se eliminó; las columnas se quedan).
      // Historia 007, criterio 2: `pagos` (sin DELETE; solo cambian al resolverse el estado, quién y cuándo, el motivo y el ticket).
      'pagos|*|SELECT',
      'pagos|*|INSERT',
      'pagos|estado|UPDATE',
      'pagos|verificado_por|UPDATE',
      'pagos|verificado_en|UPDATE',
      'pagos|motivo_rechazo|UPDATE',
      'pagos|numero_ticket|UPDATE',
      'pagos|actualizado_en|UPDATE',
      // Historia 009, criterio 1: `asistencias` (una asistencia no cambia ni se borra: sin UPDATE ni DELETE).
      'asistencias|*|SELECT',
      'asistencias|*|INSERT',
      // Historia 009b, criterio 22: `inasistencias` (una falta no se borra: solo se cubre una vez con `asistencia_id` y `cubierta_en`).
      'inasistencias|*|SELECT',
      'inasistencias|*|INSERT',
      'inasistencias|asistencia_id|UPDATE',
      'inasistencias|cubierta_en|UPDATE',
      // Historia 013, criterios 1 y 2: `evaluaciones` (se crea y se corrige: UPDATE solo de sus nueve campos y de `actualizado_en`) y `solicitudes_cambio_nivel` (se crea y se resuelve una vez: UPDATE solo de la resolución). Ninguna tiene DELETE.
      'evaluaciones|*|SELECT',
      'evaluaciones|*|INSERT',
      'evaluaciones|nivel_crol|UPDATE',
      'evaluaciones|nivel_espalda|UPDATE',
      'evaluaciones|nivel_pecho|UPDATE',
      'evaluaciones|nivel_mariposa|UPDATE',
      'evaluaciones|resistencia|UPDATE',
      'evaluaciones|respiracion|UPDATE',
      'evaluaciones|tiempo_25m_cs|UPDATE',
      'evaluaciones|tiempo_50m_cs|UPDATE',
      'evaluaciones|observaciones|UPDATE',
      'evaluaciones|actualizado_en|UPDATE',
      'solicitudes_cambio_nivel|*|SELECT',
      'solicitudes_cambio_nivel|*|INSERT',
      'solicitudes_cambio_nivel|estado|UPDATE',
      'solicitudes_cambio_nivel|resuelta_por|UPDATE',
      'solicitudes_cambio_nivel|resuelta_en|UPDATE',
      'solicitudes_cambio_nivel|motivo_rechazo|UPDATE',
      'solicitudes_cambio_nivel|actualizado_en|UPDATE',
      // Historia 014, criterios 1 y 2: `multimedia` (se reserva, se confirma, se borra y se limpia: UPDATE solo del estado, de quién y cuándo la eliminó, de cuándo se borraron sus archivos y de `actualizado_en`). Sin DELETE.
      'multimedia|*|SELECT',
      'multimedia|*|INSERT',
      'multimedia|estado|UPDATE',
      'multimedia|eliminada_en|UPDATE',
      'multimedia|eliminada_por|UPDATE',
      'multimedia|archivos_borrados_en|UPDATE',
      'multimedia|actualizado_en|UPDATE',
      // Historia 041b, criterio 36: quién aprobó o rechazó una foto, cuándo y por qué.
      'multimedia|resuelta_por|UPDATE',
      'multimedia|resuelta_en|UPDATE',
      'multimedia|motivo_rechazo|UPDATE',
      // Historia 016, criterio 1: `clases_particulares` (se crea, se edita mientras está creada, se autoriza, se reprograma, se cobra y se cancela, sin cambiar su academia, quién la creó, cuándo ni su clave; sin DELETE).
      'clases_particulares|*|SELECT',
      'clases_particulares|*|INSERT',
      'clases_particulares|alumno_id|UPDATE',
      'clases_particulares|entrenador_id|UPDATE',
      'clases_particulares|fecha|UPDATE',
      'clases_particulares|hora_inicio|UPDATE',
      'clases_particulares|duracion_minutos|UPDATE',
      'clases_particulares|precio|UPDATE',
      'clases_particulares|estado|UPDATE',
      'clases_particulares|autorizada_por|UPDATE',
      'clases_particulares|autorizada_en|UPDATE',
      'clases_particulares|cancelada_por|UPDATE',
      'clases_particulares|cancelada_en|UPDATE',
      'clases_particulares|motivo_cancelacion|UPDATE',
      'clases_particulares|actualizado_en|UPDATE',
      // Historia 017a, criterio 1: `cierres` (se registra y se anula, sin cambiar su fecha, su franja, su motivo ni su academia; sin DELETE).
      'cierres|*|SELECT',
      'cierres|*|INSERT',
      'cierres|estado|UPDATE',
      'cierres|anulado_por|UPDATE',
      'cierres|anulado_en|UPDATE',
      'cierres|motivo_anulacion|UPDATE',
      'cierres|actualizado_en|UPDATE',
      // Historia 017b, criterio 23: `recuperaciones_cierre` (se asigna y se cambia de fecha y hora, sin cambiar su cierre, su clase ni su academia; sin DELETE).
      'recuperaciones_cierre|*|SELECT',
      'recuperaciones_cierre|*|INSERT',
      'recuperaciones_cierre|fecha|UPDATE',
      'recuperaciones_cierre|hora_inicio|UPDATE',
      'recuperaciones_cierre|hora_fin|UPDATE',
      'recuperaciones_cierre|actualizado_por|UPDATE',
      'recuperaciones_cierre|actualizado_en|UPDATE',
      'recuperaciones_cierre|vigente|UPDATE',
      // Historia 018a, criterio 1: `clases_recuperables` (se crea, sube su `usadas` de uno en uno y se anula, sin cambiar su cantidad, su fecha límite, su motivo ni su academia; sin DELETE).
      'clases_recuperables|*|SELECT',
      'clases_recuperables|*|INSERT',
      'clases_recuperables|usadas|UPDATE',
      'clases_recuperables|estado|UPDATE',
      'clases_recuperables|anulado_por|UPDATE',
      'clases_recuperables|anulado_en|UPDATE',
      'clases_recuperables|motivo_anulacion|UPDATE',
      'clases_recuperables|actualizado_en|UPDATE',
      // Historia 018b, criterio 19: `recuperaciones_agendadas` (se crea, se cancela o recibe su asistencia, sin cambiar su habilitación, su alumno, su clase ni su fecha; sin DELETE).
      'recuperaciones_agendadas|*|SELECT',
      'recuperaciones_agendadas|*|INSERT',
      'recuperaciones_agendadas|estado|UPDATE',
      'recuperaciones_agendadas|asistencia_id|UPDATE',
      'recuperaciones_agendadas|cancelada_por|UPDATE',
      'recuperaciones_agendadas|cancelada_en|UPDATE',
      'recuperaciones_agendadas|motivo_cancelacion|UPDATE',
      'recuperaciones_agendadas|actualizado_en|UPDATE',
      // Historia 019, criterio 2: `pagos_entrenadores` (se crea y se anula, sin cambiar su monto, su entrenador, su periodo, su fecha, su concepto, su origen, su movimiento de caja ni su academia; sin DELETE).
      'pagos_entrenadores|*|SELECT',
      'pagos_entrenadores|*|INSERT',
      'pagos_entrenadores|estado|UPDATE',
      'pagos_entrenadores|anulado_por|UPDATE',
      'pagos_entrenadores|anulado_en|UPDATE',
      'pagos_entrenadores|motivo_anulacion|UPDATE',
      'pagos_entrenadores|actualizado_en|UPDATE',
      // Historia 022a, criterios 1 y 2: `logos_academia` (una fila por academia que se crea y se actualiza; SELECT, INSERT y UPDATE de la tabla entera, sin DELETE).
      'logos_academia|*|SELECT',
      'logos_academia|*|INSERT',
      'logos_academia|*|UPDATE',
      // Lote 037b, criterio 6.1: `qrs_yape_academia`, con los privilegios de `logos_academia`.
      'qrs_yape_academia|*|SELECT',
      'qrs_yape_academia|*|INSERT',
      'qrs_yape_academia|*|UPDATE',
      // Historia 042, criterio 1: el DNI de un alumno y el DNI, los nombres y los apellidos de su cuenta.
      'alumnos|dni|UPDATE',
      'usuarios|dni|UPDATE',
      'usuarios|nombres|UPDATE',
      'usuarios|apellidos|UPDATE',
      // Historia 042, criterio 2: `cambios_datos_alumno` (INSERT, y SELECT solo de las columnas sin valores).
      'cambios_datos_alumno|*|INSERT',
      'cambios_datos_alumno|id|SELECT',
      'cambios_datos_alumno|academia_id|SELECT',
      'cambios_datos_alumno|auditoria_id|SELECT',
      'cambios_datos_alumno|alumno_id|SELECT',
      'cambios_datos_alumno|creado_en|SELECT',
      // Historia 036b, criterio 22: las dos columnas calculadas sin datos de salud.
      'cambios_datos_alumno|valores_antes_visibles|SELECT',
      'cambios_datos_alumno|valores_despues_visibles|SELECT',
      // Historia 041a, criterios 10 y 11: `propuestas_evaluacion` y `comentarios_alumno` (se crean y se resuelven; sin DELETE).
      'propuestas_evaluacion|*|SELECT',
      'propuestas_evaluacion|*|INSERT',
      'propuestas_evaluacion|estado|UPDATE',
      'propuestas_evaluacion|resuelta_por|UPDATE',
      'propuestas_evaluacion|resuelta_en|UPDATE',
      'propuestas_evaluacion|motivo_rechazo|UPDATE',
      'propuestas_evaluacion|actualizado_en|UPDATE',
      'comentarios_alumno|*|SELECT',
      'comentarios_alumno|*|INSERT',
      'comentarios_alumno|estado|UPDATE',
      'comentarios_alumno|resuelta_por|UPDATE',
      'comentarios_alumno|resuelta_en|UPDATE',
      'comentarios_alumno|motivo_rechazo|UPDATE',
      'comentarios_alumno|anulada_por|UPDATE',
      'comentarios_alumno|anulada_en|UPDATE',
      'comentarios_alumno|motivo_anulacion|UPDATE',
      'comentarios_alumno|actualizado_en|UPDATE',
      // Historia 043a, criterio 13: `bloqueos_cuenta` (se guarda y se cierra una vez; sin DELETE).
      'bloqueos_cuenta|*|SELECT',
      'bloqueos_cuenta|*|INSERT',
      'bloqueos_cuenta|reactivada_en|UPDATE',
      'bloqueos_cuenta|reactivada_por|UPDATE',
      // Historia 043b, criterio 22: `permisos_sin_pago` y `asistencias_sin_pago` (sin DELETE).
      'permisos_sin_pago|*|SELECT',
      'permisos_sin_pago|*|INSERT',
      'permisos_sin_pago|tope|UPDATE',
      'permisos_sin_pago|usadas|UPDATE',
      'permisos_sin_pago|concedido_por|UPDATE',
      'permisos_sin_pago|concedido_en|UPDATE',
      'permisos_sin_pago|retirado_por|UPDATE',
      'permisos_sin_pago|retirado_en|UPDATE',
      'permisos_sin_pago|actualizado_en|UPDATE',
      'asistencias_sin_pago|*|SELECT',
      'asistencias_sin_pago|*|INSERT',
      'asistencias_sin_pago|avisado_por|UPDATE',
      'asistencias_sin_pago|avisado_en|UPDATE',
      'asistencias_sin_pago|matricula_id|UPDATE',
      'asistencias_sin_pago|descontada_en|UPDATE',
      // Historia 035a, criterio 1: `qr_entrenadores`, `asistencias_entrenador` y `faltas_entrenador` (sin DELETE).
      'qr_entrenadores|*|SELECT',
      'qr_entrenadores|*|INSERT',
      'qr_entrenadores|token|UPDATE',
      'qr_entrenadores|generado_en|UPDATE',
      'qr_entrenadores|clave_idempotencia|UPDATE',
      'asistencias_entrenador|*|SELECT',
      'asistencias_entrenador|*|INSERT',
      'asistencias_entrenador|anulada_en|UPDATE',
      'asistencias_entrenador|anulada_por|UPDATE',
      'asistencias_entrenador|motivo_anulacion|UPDATE',
      'faltas_entrenador|*|SELECT',
      'faltas_entrenador|*|INSERT',
      // Historia 047a, criterio 1: `fotos_entrenadores` (sin DELETE).
      'fotos_entrenadores|*|SELECT',
      'fotos_entrenadores|*|INSERT',
      'fotos_entrenadores|clave|UPDATE',
      'fotos_entrenadores|version|UPDATE',
      'fotos_entrenadores|actualizado_en|UPDATE',
      'fotos_entrenadores|actualizado_por|UPDATE',
      // Historia 048a, criterio 9: `apariencias_academia` (SELECT, INSERT y UPDATE de la tabla entera, sin DELETE).
      'apariencias_academia|*|SELECT',
      'apariencias_academia|*|INSERT',
      'apariencias_academia|*|UPDATE',
      // Historia 048b, criterio 21: `fondos_academia` (SELECT, INSERT y UPDATE de la tabla entera, sin DELETE).
      'fondos_academia|*|SELECT',
      'fondos_academia|*|INSERT',
      'fondos_academia|*|UPDATE',
      // Historia 049, criterio 5 d: `limites_alumnos` (UPDATE solo de `limite` y `actualizado_en`, sin DELETE).
      'limites_alumnos|*|SELECT',
      'limites_alumnos|*|INSERT',
      'limites_alumnos|limite|UPDATE',
      'limites_alumnos|actualizado_en|UPDATE',
    ];
    expect([...PRIVILEGIOS_APP].map(clave).sort()).toEqual([...esperada].sort());
  });

  it('criterio 102: privilegiosDeMas no informa nada con los privilegios del criterio 2 y uno por cada privilegio de mas', async () => {
    const PRIVILEGIOS_APP = await cargar('PRIVILEGIOS_APP');
    const privilegiosDeMas = await cargar('privilegiosDeMas');

    expect(privilegiosDeMas([...PRIVILEGIOS_APP])).toEqual([]);
    const textos = privilegiosDeMas([
      ...PRIVILEGIOS_APP,
      efectivo('auditoria', null, 'TRUNCATE'),
      efectivo('academias', 'nombre_corto', 'UPDATE'),
    ]);
    expect(textos).toHaveLength(2);
    expect(textos[0]).toContain('auditoria');
    expect(textos[0]).toContain('TRUNCATE');
    expect(textos[1]).toContain('nombre_corto');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 104 (P-22)
// ---------------------------------------------------------------------------------------------------------------------

/** El verificador SCRAM-SHA-256 recalculado con las formulas de RFC 5802 y RFC 7677 (PostgreSQL usa HMAC-SHA-256 y PBKDF2). */
function verificadorEsperado(clave, sal, iteraciones) {
  const salted = pbkdf2Sync(clave, sal, iteraciones, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', salted).update('Server Key').digest();
  return `SCRAM-SHA-256$${iteraciones}:${sal.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

const FORMATO = /^SCRAM-SHA-256\$(\d+):([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2}):([A-Za-z0-9+/]+={0,2})$/;

/** Contrasenas con comillas, `$$`, barras invertidas y signos que se escapan en una URL. */
const CLAVES_HOSTILES = [
  'a\'b\\c$$d"e;--',
  "'; DROP ROLE postgres; --",
  'Clave con espacios y %20 y ñ'.replace('ñ', 'n'),
  'p@ss:w/rd?x=1&y=2#frag',
  'barra\\invertida\\\\doble',
  '$$cuerpo$$',
  "comilla''doble",
];

describe('criterio 104 (P-22): verificadorScram', () => {
  it('criterio 104: devuelve SCRAM-SHA-256$4096:<sal>$<StoredKey>:<ServerKey> con la sal y las claves en base64', async () => {
    const verificadorScram = await cargar('verificadorScram');

    const verificador = verificadorScram('una-clave-de-prueba');

    const partes = FORMATO.exec(verificador);
    expect(partes, verificador).not.toBeNull();
    expect(partes[1]).toBe('4096');
    expect(Buffer.from(partes[2], 'base64')).toHaveLength(16);
    expect(Buffer.from(partes[3], 'base64')).toHaveLength(32);
    expect(Buffer.from(partes[4], 'base64')).toHaveLength(32);
  });

  it('criterio 104: con una sal dada, los valores coinciden con los recalculados con las formulas de RFC 5802', async () => {
    const verificadorScram = await cargar('verificadorScram');
    const sal = Buffer.from('0123456789abcdef', 'utf8');

    for (const clave of ['pencil', 'una-clave-de-prueba', ...CLAVES_HOSTILES]) {
      expect(verificadorScram(clave, { sal }), clave).toBe(verificadorEsperado(clave, sal, 4096));
    }
  });

  it('criterio 104: con las iteraciones indicadas, las usa en el texto y en el calculo', async () => {
    const verificadorScram = await cargar('verificadorScram');
    const sal = randomBytes(16);

    expect(verificadorScram('otra-clave-1234', { sal, iteraciones: 5000 })).toBe(
      verificadorEsperado('otra-clave-1234', sal, 5000),
    );
    expect(verificadorScram('otra-clave-1234', { sal, iteraciones: 5000 })).toMatch(/^SCRAM-SHA-256\$5000:/);
  });

  it('criterio 104: acepta una sal de otra longitud (se usa tal cual)', async () => {
    const verificadorScram = await cargar('verificadorScram');
    const sal = randomBytes(24);

    expect(verificadorScram('clave-de-prueba', { sal })).toBe(verificadorEsperado('clave-de-prueba', sal, 4096));
  });

  it('criterio 104: sin sal indicada usa una sal aleatoria distinta en cada llamada', async () => {
    const verificadorScram = await cargar('verificadorScram');

    const uno = verificadorScram('misma-clave-1234');
    const otro = verificadorScram('misma-clave-1234');

    expect(uno).not.toBe(otro);
    expect(FORMATO.exec(uno)?.[2]).not.toBe(FORMATO.exec(otro)?.[2]);
  });

  it('criterio 104: el verificador no contiene la clave ni sus formas escapadas', async () => {
    const verificadorScram = await cargar('verificadorScram');

    for (const clave of CLAVES_HOSTILES) {
      const verificador = verificadorScram(clave);
      expect(verificador).not.toContain(clave);
      expect(verificador).not.toContain(encodeURIComponent(clave));
    }
  });

  it('criterio 104: acepta todo el ASCII imprimible, de U+0020 a U+007E', async () => {
    const verificadorScram = await cargar('verificadorScram');
    let todo = '';
    for (let codigo = 0x20; codigo <= 0x7e; codigo++) todo += String.fromCharCode(codigo);

    expect(() => verificadorScram(todo)).not.toThrow();
    expect(FORMATO.test(verificadorScram(todo))).toBe(true);
    expect(() => verificadorScram(' ')).not.toThrow();
  });

  it.each([
    ['una letra con tilde', 'contraseña-1234'],
    ['una letra con acento', 'clavé-1234'],
    ['el simbolo del euro', 'clave€1234'],
    ['un emoji', 'clave😀1234'],
    ['un espacio duro (U+00A0)', 'clave 1234'],
    ['un tabulador', 'clave\t1234'],
    ['un salto de linea', 'clave\n1234'],
    ['un retorno de carro', 'clave\r1234'],
    ['el caracter nulo', 'clave\u00001234'],
    ['el caracter DEL (U+007F)', 'clave\u007f1234'],
    ['un caracter de control (U+001F)', 'clave\u001f1234'],
    ['letras cirilicas', 'пароль-1234'],
  ])('criterio 104: una clave con %s lanza un error que no contiene la clave', async (_nombre, clave) => {
    const verificadorScram = await cargar('verificadorScram');

    let error;
    try {
      verificadorScram(clave);
    } catch (causa) {
      error = causa;
    }

    expect(error, 'debia lanzar').toBeInstanceOf(Error);
    expect(error.message).not.toContain(clave);
    expect(error.message).not.toContain(encodeURIComponent(clave));
    expect(String(error.stack ?? '')).not.toContain(clave);
  });
});

describe('criterio 104: las sentencias del hook envian el verificador y nunca la contrasena', () => {
  it.each([
    ['sentenciaCrearRolApp (rol de la API)', () => sentenciaCrearRolApp],
    ['sentenciaCrearRol (rol del dueno)', () => sentenciaCrearRol],
  ])(
    'criterio 104: %s lleva PASSWORD con un verificador SCRAM-SHA-256$4096: y no la contrasena',
    async (_nombre, obtener) => {
      const sentencia = obtener();

      for (const clave of ['clave-sencilla-1234', ...CLAVES_HOSTILES]) {
        const sql = sentencia('aquagestion_x', clave);

        expect(sql, clave).toMatch(/PASSWORD 'SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+'/);
        expect(sql).not.toContain(clave);
        expect(sql).not.toContain(clave.replaceAll("'", "''"));
        expect(sql).not.toContain(encodeURIComponent(clave));
      }
    },
  );

  it('criterio 104: el rol de la API conserva todos los atributos negativos del criterio 1', async () => {
    const sql = sentenciaCrearRolApp('aquagestion_app', 'clave-de-prueba-1234');

    expect(sql).toMatch(
      /CREATE ROLE "aquagestion_app" LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT\b/,
    );
    expect(sql).not.toMatch(/(?<!NO)(SUPERUSER|BYPASSRLS|CREATEDB|CREATEROLE|REPLICATION)/);
  });

  it('criterio 104: el rol del dueno conserva LOGIN y CREATEDB y sigue sin ser superusuario', async () => {
    const sql = sentenciaCrearRol('aquagestion', 'clave-de-prueba-1234');

    expect(sql).toMatch(/CREATE ROLE "aquagestion" LOGIN CREATEDB NOSUPERUSER\b/);
  });

  it('criterio 104: el verificador de la sentencia se puede recalcular con la misma sal (la sal va en el propio texto)', async () => {
    const clave = 'clave-que-se-recalcula-1';
    const sql = sentenciaCrearRolApp('aquagestion_app', clave);

    const [, iteraciones, sal] = /SCRAM-SHA-256\$(\d+):([A-Za-z0-9+/=]+)\$/.exec(sql) ?? [];

    expect(iteraciones).toBe('4096');
    expect(sql).toContain(verificadorEsperado(clave, Buffer.from(sal, 'base64'), 4096));
  });

  it('criterio 104: una contrasena fuera de ASCII imprimible hace fallar el paso del rol de la API nombrando DATABASE_URL_APP sin mostrar la clave', async () => {
    const clave = 'contraseña-secreta-1234';

    let error;
    try {
      sentenciaCrearRolApp('aquagestion_app', clave);
    } catch (causa) {
      error = causa;
    }

    expect(error, 'debia fallar').toBeInstanceOf(Error);
    expect(error.message).toContain('DATABASE_URL_APP');
    expect(error.message).not.toContain(clave);
    expect(error.message).not.toContain(encodeURIComponent(clave));
  });

  it('criterio 104: una contrasena fuera de ASCII imprimible hace fallar el paso del rol del dueno nombrando DATABASE_URL sin mostrar la clave', async () => {
    const clave = 'contraseña-secreta-1234';

    let error;
    try {
      sentenciaCrearRol('aquagestion', clave);
    } catch (causa) {
      error = causa;
    }

    expect(error, 'debia fallar').toBeInstanceOf(Error);
    expect(error.message).toMatch(/DATABASE_URL\b/);
    expect(error.message).not.toMatch(/DATABASE_URL_APP/);
    expect(error.message).not.toContain(clave);
    expect(error.message).not.toContain(encodeURIComponent(clave));
  });
});
