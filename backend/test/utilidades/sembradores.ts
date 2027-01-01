// spec: 001-academias-aislamiento (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 15): se suma el sembrador de `public.cobros`, para que la prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 039a (spec 039-cobro, criterios 1 y 6; D-43 puntos 10 y 11): las matrículas se siembran sin las columnas que borra la migración (`es_proporcional`, `clases_por_mes_plan` y las del descuento) y sale el sembrador de `public.descuentos`, tabla que desaparece.
// Actualizada por la 007 (spec 007-pagos, criterios 1 y 5 y «Pruebas protegidas anteriores que amplía la 007a»): el sembrador de `movimientos_caja` crea, en la misma
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`; las asistencias y faltas sembradas llevan `nivel` y `hora_inicio`; sin domingo y con las horas de 06:00 a 20:00. No cambia lo que comprueban las pruebas que la usan.
// transacción, el pago `CONFIRMADO` de su ingreso (la base lo exige desde la 007) y se suma el sembrador de `public.pagos`. No se quitó ni se cambió nada más.
// Actualizada por la 009 (spec 009-asistencia, criterio 1 y «Impacto en especificaciones anteriores»): se suma el sembrador de `public.asistencias`, para que la prueba de RLS de todas las tablas (criterio 133 de la 001) la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 009b (spec 009-asistencia, criterio 22): se suma el sembrador de `public.inasistencias`, para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 013 (spec 013-evaluaciones-nivel, criterios 1 y 2 y A2, aprobado por Bryan el 29/11/2026): se suman los sembradores de `public.evaluaciones` y `public.solicitudes_cambio_nivel`, para que la misma prueba de RLS de todas las tablas las cubra. No se quitó ni se cambió nada más.
// Actualizada por la 014 (spec 014-multimedia, criterios 1 y 2 y A2, aprobado por Bryan el 30/11/2026): se suma el sembrador de `public.multimedia`, para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 015 (spec 015-codigos-descuento, criterios 1 y 2 y A1, aprobado por Bryan el 30/11/2026): se suma el sembrador de `public.descuentos`, para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 016 (spec 016-clases-particulares, criterio 1 y A1, aprobado por Bryan el 30/11/2026): se suma el sembrador de `public.clases_particulares`, para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 017a (spec 017-dias-cierre-recuperacion, criterio 1 y A1, aprobado por Bryan el 04/12/2026): se suma el sembrador de `public.cierres`, para que la misma prueba de RLS de todas las tablas la cubra. `public.recuperaciones_cierre` entra con la 017b. No se quitó ni se cambió nada más.
// Actualizada por la 017b (spec 017-dias-cierre-recuperacion, criterio 23 y A1, aprobado por Bryan el 04/12/2026): se suma el sembrador de `public.recuperaciones_cierre`, para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 018a (spec 018-clases-recuperables, criterio 1 y A1, aprobado por Bryan el 05/12/2026): se suma el sembrador de `public.clases_recuperables`, para que la misma prueba de RLS de todas las tablas la cubra. `public.recuperaciones_agendadas` entra con la 018b. No se quitó ni se cambió nada más.
// Actualizada por la 018b (spec 018-clases-recuperables, criterio 19 y A1 segunda parte, aprobado por Bryan el 05/12/2026): se suma el sembrador de `public.recuperaciones_agendadas`, para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 019 (spec 019-pagos-entrenadores, criterio 2; A1 (019), aprobado por Bryan el 07/12/2026): se suma el sembrador de `public.pagos_entrenadores` (un pago externo a un entrenador nuevo), para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 022a (spec 022-logo-academia, criterios 1 y 2; A1 (022a), aprobado por Bryan el 17/12/2026): se suma el sembrador de `public.logos_academia` (una fila con logo vigente), para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 031b (spec 031-inscripcion-anticipada, criterio 14; A1 (031b), aprobado por Bryan el 20/12/2026): se suma el sembrador de `public.aperturas_inscripcion`, que delega en `sembrarAperturaDeCatalogo` de `aperturas-inscripcion.ts`, para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada de lo anterior.
// Actualizada por la 039c (spec 039-cobro, criterio 41; D-43 punto 6): sale el sembrador de `public.aperturas_inscripcion`, tabla que la migración borra.
// Actualizada por la 037b (spec 037-ajustes-inscripcion-y-panel, criterio 6.1; D-43 punto 12, aprobado por Bryan el 22/12/2026): se suma el sembrador de `public.qrs_yape_academia` (una fila con QR vigente), para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): suma el sembrador de `public.cupos_por_hora` y las clases sembradas a mano ya no dependen de `aforo`. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 042 (edición de los datos del alumno, spec 042-edicion-datos-alumno, criterio 2; D-43 punto 14): se suma el sembrador de `public.cambios_datos_alumno` (una entrada de auditoría y su fila de historial), para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 040 (spec 040-cierre-caja, «Cambios al modelo de datos»): el cierre que siembra `public.cierres_caja` llena las columnas nuevas. No se quitó ni se cambió nada más.
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 10 y 11; D-43, P6 y P7, aprobada por Bryan el 22/12/2026): se suman los sembradores de `public.propuestas_evaluacion` y `public.comentarios_alumno`, para que la misma prueba de RLS de todas las tablas las cubra. No se quitó ni se cambió nada más.
// Actualizada por la 043a (spec 043-pagos-pendientes, criterio 13 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 26/12/2026): se suma el sembrador de `public.bloqueos_cuenta`, para que la prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 043b (spec 043-pagos-pendientes, criterio 22 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 26/12/2026): se suman los sembradores de `public.permisos_sin_pago` y `public.asistencias_sin_pago`, para que la prueba de RLS de todas las tablas las cubra. No se quitó ni se cambió nada más.
// Actualizada por la 035a (spec 035-asistencia-entrenadores, criterio 1 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 27/12/2026): se suman los sembradores de `public.qr_entrenadores`, `public.asistencias_entrenador` y `public.faltas_entrenador`, para que la prueba de RLS de todas las tablas las cubra. No se quitó ni se cambió nada más.
// Actualizada por la 047a (spec 047-carnets, criterios 1 y 6 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 30/12/2026; D-44 punto 2): se suma el sembrador de `public.fotos_entrenadores`, para que la prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 048a (spec 048-apariencia-academia, criterios 7, 9 y 20; D-48): se suma el sembrador de `public.apariencias_academia` (una fila con los dos colores), para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 048b (spec 048-apariencia-academia, criterios 21 y 28; D-48): se suma el sembrador de `public.fondos_academia` (la imagen de escritorio, con una versión nueva en cada llamada), para que la misma prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
// Actualizada por la 049 (spec 049-limite-alumnos, criterio 5 d; D-47): se suma el sembrador de `public.limites_alumnos`, para que la prueba de RLS de todas las tablas la cubra. No se quitó ni se cambió nada más.
import { randomBytes, randomUUID } from 'node:crypto';
import { ejecutarComo } from './base-datos';
import { ejecutarTransaccion, filaPagoValida, insertarPago, sentenciasDelPagoDeSoporte } from './pagos';
import { crearAlumnoSolo, filaValida, insertarFila, sembrarSolicitud } from './inscripciones';
import { insertarClase, insertarPlan } from './planes-clases';
import { insertarHorariosDeClases, sqlHoraDeSesion, sqlNivelDeSesion } from './horarios';
import { asegurarCupo, hayColumnaAforo } from './cupos-por-hora';

/** 038b (criterio 16): `clases.aforo` desaparece; mientras exista (antes de la migración) las inserciones a mano la llenan. */
const columnaAforo = async () =>
  (await hayColumnaAforo()) ? { columna: ', aforo', valor: ', 30' } : { columna: '', valor: '' };

/**
 * Sembradores por tabla de academia (criterio 133, precision P-33). La prueba de ejecucion de `rls-todas-las-tablas.test.ts`
 * descubre en el catalogo TODA tabla con `academia_id` y exige un sembrador en `SEMBRADORES_POR_TABLA`; si falta, falla nombrando la
 * tabla (como la lista del criterio 10).
 *
 * Un sembrador inserta al menos una fila de esa academia, corre como dueno con el contexto de esa academia (sirve con un dueno
 * superusuario o no: con `FORCE ROW LEVEL SECURITY` el dueno tambien pasa por las politicas) y crea, si las necesita, las filas padre
 * de la MISMA academia. Para una tabla particionada o una particion sirve el sembrador de la tabla padre (la fila cae en la
 * particion). Clave del registro: `'esquema.tabla'`.
 *
 * Cada historia que agregue una tabla con `academia_id` agrega aqui su sembrador, en sus pruebas protegidas.
 */
export type Sembrador = (academiaId: string) => Promise<void>;

/** 043b: un permiso de febrero de 2027 con una clase usada. Parámetros: id, academia, alumno y quién lo concedió. */
const SQL_PERMISO_SIN_PAGO = `INSERT INTO public.permisos_sin_pago (id, academia_id, alumno_id, anio, mes, tope, usadas, concedido_por, concedido_en, actualizado_en)
  VALUES ($1::uuid, $2::uuid, $3::uuid, 2027, 2, 4, 1, $4::uuid, TIMESTAMPTZ '2027-02-01 10:00:00-05', TIMESTAMPTZ '2027-02-01 10:00:00-05')`;

/** Una clave de `configuraciones` que cumple el CHECK (`^[a-z][a-z0-9_]{0,63}$`) y no se repite. */
const claveAleatoria = (): string => `sembrada_${randomBytes(8).toString('hex')}`;

/**
 * Historia 005: un plan y una clase inactiva de la academia (la inactiva no entra en los índices únicos del bloque, así que ninguna
 * llamada choca con otra) y un cliente con su solicitud, su matrícula, sus clases y sus consentimientos. Cada llamada crea todo nuevo.
 */
async function sembrarClienteConSolicitud(academiaId: string) {
  const entrenadorId = randomUUID();
  const dni = String(10_000_000 + (randomBytes(4).readUInt32BE(0) % 89_999_999));
  await ejecutarComo(
    'propietario',
    `INSERT INTO public.usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3, 'Entrenador', 'Sembrado', 'ENTRENADOR', 'no-es-un-hash-real', now(), now())`,
    [entrenadorId, academiaId, dni],
    { academiaId },
  );
  const planId = await insertarPlan('propietario', academiaId, {
    nombre: `sembrado_${randomBytes(8).toString('hex')}`,
  });
  const claseId = await insertarClase('propietario', academiaId, entrenadorId, { activo: false });
  return sembrarSolicitud(academiaId, { planId, claseIds: [claseId], conApoderado: true });
}

/** Un usuario nuevo de la academia (la caja lo necesita para `abierta_por`, `registrado_por` y `cerrado_por`), con un DNI distinto. */
async function sembrarUsuarioDeCaja(academiaId: string): Promise<string> {
  const id = randomUUID();
  const dni = String(10_000_000 + (randomBytes(4).readUInt32BE(0) % 89_999_999));
  await ejecutarComo(
    'propietario',
    `INSERT INTO public.usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3, 'Secretaria', 'Sembrada', 'SECRETARIA', 'no-es-un-hash-real', now(), now())`,
    [id, academiaId, dni],
    { academiaId },
  );
  return id;
}

/** Historia 013: un entrenador nuevo de la academia (las evaluaciones y las recomendaciones de cambio de nivel lo necesitan como `entrenador_id`), con un DNI distinto. */
async function sembrarEntrenadorDeEvaluaciones(academiaId: string): Promise<string> {
  const id = randomUUID();
  const dni = String(10_000_000 + (randomBytes(4).readUInt32BE(0) % 89_999_999));
  await ejecutarComo(
    'propietario',
    `INSERT INTO public.usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3, 'Entrenador', 'Evaluador', 'ENTRENADOR', 'no-es-un-hash-real', now(), now())`,
    [id, academiaId, dni],
    { academiaId },
  );
  return id;
}

/** 035a: un entrenador y una clase nuevos (inactiva, para no chocar con los únicos del bloque) de la academia. */
async function sembrarEntrenadorConClase(academiaId: string): Promise<{ entrenadorId: string; claseId: string }> {
  const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
  const claseId = await insertarClase('propietario', academiaId, entrenadorId, { activo: false });
  return { entrenadorId, claseId };
}

let contadorDeRecuperaciones = 0;
let contadorDeAgendadas = 0;
let contadorDeCajas = 0;
let contadorDeCupos = 0;
const diaBaseDeCajas = Math.floor(Math.random() * 9_000);

/**
 * Historia 006: una caja nueva de la academia (siempre `CERRADA` y con un día distinto en cada llamada: la base exige una sola caja
 * abierta y una sola por fecha en cada academia, así que ninguna llamada choca con otra). El día se cuenta desde 2000-01-01 y
 * `abierta_en` es las 09:00 de ese día en Lima (el `CHECK` de la fecha de Lima).
 */
async function sembrarCaja(academiaId: string, estado: 'ABIERTA' | 'CERRADA' = 'CERRADA') {
  contadorDeCajas += 1;
  const dias = diaBaseDeCajas + contadorDeCajas;
  const usuarioId = await sembrarUsuarioDeCaja(academiaId);
  const cajaId = randomUUID();
  await ejecutarComo(
    'propietario',
    `INSERT INTO public.cajas (id, academia_id, fecha, estado, monto_inicial, abierta_por, abierta_en, clave_idempotencia, creado_en,
                              actualizado_en)
     VALUES ($1::uuid, $2::uuid, (DATE '2000-01-01' + $3::int), $4::estado_caja, 0, $5::uuid,
             ((DATE '2000-01-01' + $3::int) + TIME '09:00') AT TIME ZONE 'America/Lima', $6::uuid, now(), now())`,
    [cajaId, academiaId, dias, estado, usuarioId, randomUUID()],
    { academiaId },
  );
  return { cajaId, usuarioId };
}

export const SEMBRADORES_POR_TABLA: Readonly<Record<string, Sembrador>> = {
  // hoy: 'public.auditoria', 'public.configuraciones', (historia 002) 'public.usuarios', (historia 004) 'public.planes' y 'public.clases',
  // (historia 005) las siete tablas de la inscripción y (historia 006) las tres tablas de la caja.
  'public.auditoria': async (academiaId) => {
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.auditoria (id, academia_id, fecha_hora, actor_tipo, accion, entidad)
       VALUES ($1::uuid, $2::uuid, now(), 'SISTEMA', 'SEMBRADA_PARA_RLS', 'prueba')`,
      [randomUUID(), academiaId],
      { academiaId },
    );
  },
  'public.configuraciones': async (academiaId) => {
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.configuraciones (academia_id, clave, valor, actualizado_en)
       VALUES ($1::uuid, $2, '{}'::jsonb, now())`,
      [academiaId, claveAleatoria()],
      { academiaId },
    );
  },
  // Historia 002 (criterio 1: las pruebas de catalogo de la 001 siguen pasando con la tabla nueva). Cada llamada crea un usuario
  // nuevo de la misma academia, con un DNI distinto de 8 digitos.
  'public.usuarios': async (academiaId) => {
    const dni = String(10_000_000 + (randomBytes(4).readUInt32BE(0) % 89_999_999));
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3, 'Sembrado', 'Para RLS', 'ALUMNO', 'no-es-un-hash-real', now(), now())`,
      [randomUUID(), academiaId, dni],
      { academiaId },
    );
  },
  // Historia 004 (criterio 1: las pruebas de catalogo de la 001 siguen pasando con las tablas nuevas). Cada llamada crea un plan nuevo
  // con un nombre distinto (el indice unico es sobre `lower(nombre)` de la academia).
  'public.planes': async (academiaId) => {
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.planes (id, academia_id, nombre, veces_por_semana, clases_por_mes, precio, dias_permitidos,
                                 franjas_permitidas, niveles_aplicables, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3, 1, 4, 40.00, ARRAY[1]::smallint[], ARRAY['08:00']::time(0)[],
               ARRAY['BASICO']::nivel_natacion[], now(), now())`,
      [randomUUID(), academiaId, `sembrado_${randomBytes(8).toString('hex')}`],
      { academiaId },
    );
  },
  // Historia 004. Cada llamada crea un entrenador nuevo de la misma academia (la llave foranea compuesta lo exige, con un DNI distinto de
  // 8 digitos) y una clase inactiva suya: una clase inactiva no entra en los indices unicos parciales del bloque, asi que ninguna llamada
  // choca con otra aunque caiga en el mismo dia, hora y nivel.
  'public.clases': async (academiaId) => {
    const entrenadorId = randomUUID();
    const dni = String(10_000_000 + (randomBytes(4).readUInt32BE(0) % 89_999_999));
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3, 'Entrenador', 'Sembrado', 'ENTRENADOR', 'no-es-un-hash-real', now(), now())`,
      [entrenadorId, academiaId, dni],
      { academiaId },
    );
    const aforo = await columnaAforo();
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id${aforo.columna}, activo,
                                  creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, 'BASICO', 1, '08:00', '09:00', $3::uuid${aforo.valor}, false, now(), now())`,
      [randomUUID(), academiaId, entrenadorId],
      { academiaId },
    );
  },
  // Historia 005 (criterio 1: las pruebas de catálogo de la 001 siguen pasando con las siete tablas nuevas).
  // Historia 038 (criterio 16: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Una fila por academia y hora: cada
  // llamada escribe la siguiente hora (o deja la que ya estaba).
  'public.cupos_por_hora': async (academiaId) => {
    const hora = 6 + (contadorDeCupos++ % 15);
    await sembrarUsuarioDeCaja(academiaId);
    await asegurarCupo(academiaId, `${String(hora).padStart(2, '0')}:00`);
  },
  'public.alumnos': async (academiaId) => {
    await crearAlumnoSolo(academiaId);
  },
  'public.apoderados': async (academiaId) => {
    const alumnoId = await crearAlumnoSolo(academiaId);
    await insertarFila('propietario', 'apoderados', academiaId, await filaValida('apoderados', { alumnoId }));
  },
  'public.fichas_medicas': async (academiaId) => {
    const alumnoId = await crearAlumnoSolo(academiaId);
    await insertarFila('propietario', 'fichas_medicas', academiaId, await filaValida('fichas_medicas', { alumnoId }));
  },
  'public.consentimientos': async (academiaId) => {
    await sembrarClienteConSolicitud(academiaId);
  },
  'public.solicitudes_inscripcion': async (academiaId) => {
    await sembrarClienteConSolicitud(academiaId);
  },
  'public.matriculas': async (academiaId) => {
    await sembrarClienteConSolicitud(academiaId);
  },
  // Historia 039b (criterio 15: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). La matrícula sembrada nace con su cobro.
  'public.cobros': async (academiaId) => {
    await sembrarClienteConSolicitud(academiaId);
  },
  'public.matricula_horarios': async (academiaId) => {
    await sembrarClienteConSolicitud(academiaId);
  },
  // Historia 006 (criterio 1: las pruebas de catálogo de la 001 siguen pasando con las tres tablas nuevas). Cada llamada crea una caja
  // nueva (cerrada, de un día distinto) y lo que cuelga de ella.
  'public.cajas': async (academiaId) => {
    await sembrarCaja(academiaId);
  },
  // Un ingreso en una caja que se abre, se usa y se cierra enseguida: la base no deja insertar en una caja cerrada ni tener dos abiertas.
  'public.movimientos_caja': async (academiaId) => {
    const { cajaId, usuarioId } = await sembrarCaja(academiaId, 'ABIERTA');
    const alumnoId = await crearAlumnoSolo(academiaId);
    const pagoId = randomUUID();
    await ejecutarTransaccion('propietario', { academiaId }, [
      {
        sql: `INSERT INTO public.movimientos_caja (id, academia_id, caja_id, numero, tipo, concepto, metodo, monto, alumno_id, pago_id,
                                                 registrado_por, registrado_en)
              VALUES ($1::uuid, $2::uuid, $3::uuid, 1, 'INGRESO', 'INSCRIPCION', 'EFECTIVO', 42.00, $4::uuid, $5::uuid, $6::uuid, now())`,
        valores: [randomUUID(), academiaId, cajaId, alumnoId, pagoId, usuarioId],
      },
      ...sentenciasDelPagoDeSoporte({
        academiaId,
        pagoId,
        alumnoId,
        metodo: 'EFECTIVO',
        monto: '42.00',
        concepto: 'INSCRIPCION',
        usuarioId,
        registradoEn: new Date(),
      }),
    ]);
    await ejecutarComo(
      'propietario',
      "UPDATE public.cajas SET estado = 'CERRADA' WHERE academia_id = $1::uuid AND id = $2::uuid",
      [academiaId, cajaId],
      { academiaId },
    );
  },
  // Historia 007 (criterio 1: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Un Yape pendiente de verificación de un cliente
  // con su solicitud y su matrícula (lo mismo que el sembrador de `solicitudes_inscripcion`, más el pago).
  'public.pagos': async (academiaId) => {
    const cliente = await sembrarClienteConSolicitud(academiaId);
    await insertarPago(
      'propietario',
      academiaId,
      filaPagoValida(academiaId, { alumnoId: cliente.alumnoId, matriculaId: cliente.matriculaId }),
    );
  },
  // Historia 009 (criterio 1: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Una asistencia por QR de un alumno con su matrícula y la
  // clase de esa matrícula (la de `sembrarClienteConSolicitud`), registrada por una secretaria nueva. Cada llamada crea todo nuevo: el alumno es distinto, así
  // que ninguna choca con «una por día» ni con la clave de idempotencia.
  'public.asistencias': async (academiaId) => {
    const cliente = await sembrarClienteConSolicitud(academiaId);
    const usuarioId = await sembrarUsuarioDeCaja(academiaId);
    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT clase_id FROM public.horarios_con_clase WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
      [academiaId, cliente.matriculaId],
      { academiaId },
    );
    const claseId = (rows[0] as { clase_id: string }).clase_id;
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.asistencias (id, academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, tipo,
                                      estado_llegada, registrado_por, registro_posterior, motivo, clave_idempotencia, nivel, hora_inicio)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, DATE '2026-11-16', TIMESTAMPTZ '2026-11-16 18:05:00-05',
               TIMESTAMPTZ '2026-11-16 18:05:00-05', 'QR', 'NORMAL', 'PUNTUAL', $6::uuid, false, NULL, $7::uuid,
               ${sqlNivelDeSesion('$5')}, ${sqlHoraDeSesion('$5', "'2026-11-16'")})`,
      [randomUUID(), academiaId, cliente.alumnoId, cliente.matriculaId, claseId, usuarioId, randomUUID()],
      { academiaId },
    );
  },
  // Historia 009b (criterio 22: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Una falta sin cubrir de un alumno con su matrícula y la clase
  // de esa matrícula (la de `sembrarClienteConSolicitud`). Cada llamada crea todo nuevo: el alumno es distinto, así que ninguna choca con `inasistencias_una_por_clase_key`.
  'public.inasistencias': async (academiaId) => {
    const cliente = await sembrarClienteConSolicitud(academiaId);
    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT clase_id FROM public.horarios_con_clase WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
      [academiaId, cliente.matriculaId],
      { academiaId },
    );
    const claseId = (rows[0] as { clase_id: string }).clase_id;
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.inasistencias (id, academia_id, alumno_id, matricula_id, clase_id, fecha, registrada_en, asistencia_id, cubierta_en, nivel, hora_inicio)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, DATE '2026-11-16', TIMESTAMPTZ '2026-11-16 19:05:00-05', NULL, NULL,
               ${sqlNivelDeSesion('$5')}, ${sqlHoraDeSesion('$5', "'2026-11-16'")})`,
      [randomUUID(), academiaId, cliente.alumnoId, cliente.matriculaId, claseId],
      { academiaId },
    );
  },
  // Historia 013 (criterios 1 y 2: las pruebas de catálogo de la 001 siguen pasando con las tablas nuevas). Una evaluación de noviembre de un alumno (el de `sembrarClienteConSolicitud`) hecha por un entrenador nuevo de la misma academia. Cada llamada
  // crea todo nuevo: el alumno y el entrenador son distintos, así que ninguna choca con `evaluaciones_alumno_mes_entrenador_key`.
  'public.evaluaciones': async (academiaId) => {
    const cliente = await sembrarClienteConSolicitud(academiaId);
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.evaluaciones (id, academia_id, alumno_id, entrenador_id, anio, mes, nivel_crol, nivel_espalda, nivel_pecho, nivel_mariposa, resistencia,
                                       respiracion, tiempo_25m_cs, tiempo_50m_cs, observaciones, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 2026, 11, 'INTERMEDIO', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'Evaluación sembrada',
               TIMESTAMPTZ '2026-11-10 10:00:00-05', TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [randomUUID(), academiaId, cliente.alumnoId, entrenadorId],
      { academiaId },
    );
  },
  // Historia 013 (criterios 1 y 2). Una recomendación de cambio de nivel `PENDIENTE` de un alumno (el de `sembrarClienteConSolicitud`, nuevo en cada llamada: ninguna choca con
  // `solicitudes_cambio_nivel_una_pendiente_key`) hecha por un entrenador nuevo de la misma academia.
  'public.solicitudes_cambio_nivel': async (academiaId) => {
    const cliente = await sembrarClienteConSolicitud(academiaId);
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.solicitudes_cambio_nivel (id, academia_id, alumno_id, entrenador_id, nivel_actual, nivel_propuesto, motivo, estado, resuelta_por, resuelta_en,
                                                    motivo_rechazo, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'BASICO', 'INTERMEDIO', 'Recomendación sembrada', 'PENDIENTE', NULL, NULL, NULL,
               TIMESTAMPTZ '2026-11-10 10:00:00-05', TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [randomUUID(), academiaId, cliente.alumnoId, entrenadorId],
      { academiaId },
    );
  },
  // Historia 014 (criterios 1 y 2: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Una foto `SUBIENDO` (el estado en que nace toda fila, la base no deja insertar otro) de un alumno (el de `sembrarClienteConSolicitud`, nuevo en cada
  // llamada) subida por un entrenador nuevo de la misma academia, con sus dos claves de la academia y del alumno y una clave de idempotencia propia.
  'public.multimedia': async (academiaId) => {
    const cliente = await sembrarClienteConSolicitud(academiaId);
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    const sufijo = randomUUID();
    const carpeta = `academias/${academiaId}/alumnos/${cliente.alumnoId}/multimedia`;
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.multimedia (id, academia_id, alumno_id, subido_por, tipo, anio, mes, estado, archivo_clave, miniatura_clave, ancho, alto, clave_idempotencia,
                                      creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'FOTO'::tipo_multimedia, 2026, 11, 'SUBIENDO'::estado_multimedia, $5, $6, 800, 600, $7::uuid,
               TIMESTAMPTZ '2026-11-10 10:00:00-05', TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [
        randomUUID(),
        academiaId,
        cliente.alumnoId,
        entrenadorId,
        `${carpeta}/foto-${sufijo}.jpg`,
        `${carpeta}/miniatura-${sufijo}.jpg`,
        randomUUID(),
      ],
      { academiaId },
    );
  },
  // Historia 016 (criterio 1: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Una clase particular `CREADA` de la academia (una persona nueva, un entrenador nuevo y un usuario nuevo que la crea, todos de la misma academia), con una clave de
  // idempotencia distinta en cada llamada (ninguna choca con `clases_particulares_academia_id_clave_idempotencia_key`).
  'public.clases_particulares': async (academiaId) => {
    const alumnoId = await crearAlumnoSolo(academiaId);
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    const creadoPor = await sembrarUsuarioDeCaja(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.clases_particulares (id, academia_id, alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, creado_por, creado_en,
                                               clave_idempotencia, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, DATE '2027-01-15', TIME '10:00', 60, 50, 'CREADA'::estado_clase_particular, $5::uuid,
               TIMESTAMPTZ '2026-11-10 10:00:00-05', $6::uuid, TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [randomUUID(), academiaId, alumnoId, entrenadorId, creadoPor, randomUUID()],
      { academiaId },
    );
  },
  // Historia 017a (criterio 1: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Un cierre `VIGENTE` de todo el día de la academia, registrado por un usuario nuevo de la misma academia, en una fecha distinta en cada llamada
  // (el día siguiente al último cierre sembrado: dos cierres vigentes no se cruzan) y con una clave de idempotencia distinta (ninguna choca con `cierres_academia_id_clave_idempotencia_key`).
  'public.cierres': async (academiaId) => {
    const registradoPor = await sembrarUsuarioDeCaja(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, detalle, estado, registrado_por, registrado_en,
                                   clave_idempotencia, actualizado_en)
       VALUES ($1::uuid, $2::uuid, DATE '2040-01-01' + (SELECT count(*)::int FROM public.cierres WHERE academia_id = $2::uuid), true, NULL, NULL,
               'FERIADO'::motivo_cierre, NULL, 'VIGENTE'::estado_cierre, $3::uuid, TIMESTAMPTZ '2026-11-10 10:00:00-05', $4::uuid,
               TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [randomUUID(), academiaId, registradoPor, randomUUID()],
      { academiaId },
    );
  },
  // Historia 017b (criterio 23: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Cada llamada crea un entrenador y una clase activa nuevos (`AVANZADO`, un día y una hora distintos en cada llamada: no hay dos clases activas del mismo nivel en el mismo bloque), un
  // cierre `VIGENTE` de la hora de esa clase en una fecha de enero de 2041 (el día ISO de la clase, distinta en cada llamada: dos cierres vigentes no se cruzan) y su recuperación tres días después, una hora más tarde (el mismo mes, otro día de la semana y fuera de todo cierre).
  'public.recuperaciones_cierre': async (academiaId) => {
    const n = contadorDeRecuperaciones++;
    // 038a (criterio 14): ni la clase ni su recuperación (tres días después) caen en domingo.
    const fechasDelCierre = Array.from({ length: 35 }, (_, i) => new Date(Date.UTC(2041, 0, 1 + i))).filter(
      (fecha) => ![0, 4].includes(fecha.getUTCDay()),
    );
    const fechaDelCierre = fechasDelCierre[n % 25] as Date;
    const dia = ((fechaDelCierre.getUTCDay() + 6) % 7) + 1;
    const hora = 8 + (n % 11);
    const dos = (v: number) => String(v).padStart(2, '0');
    const texto = (fecha: Date) => fecha.toISOString().slice(0, 10);
    const fechaDeLaRecuperacion = new Date(fechaDelCierre.getTime() + 3 * 24 * 60 * 60 * 1000);
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    const registradoPor = await sembrarUsuarioDeCaja(academiaId);
    const claseId = randomUUID();
    const cierreId = randomUUID();
    const aforo = await columnaAforo();
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id${aforo.columna}, activo, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, 'AVANZADO', $3::smallint, $4::time, $5::time, $6::uuid${aforo.valor}, true, now(), now())`,
      [claseId, academiaId, dia, `${dos(hora)}:00`, `${dos(hora + 1)}:00`, entrenadorId],
      { academiaId },
    );
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, detalle, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::date, false, $4::time(0), $5::time(0), 'MANTENIMIENTO'::motivo_cierre, NULL, 'VIGENTE'::estado_cierre, $6::uuid,
               TIMESTAMPTZ '2026-11-10 10:00:00-05', $7::uuid, TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [
        cierreId,
        academiaId,
        texto(fechaDelCierre),
        `${dos(hora)}:00`,
        `${dos(hora + 1)}:00`,
        registradoPor,
        randomUUID(),
      ],
      { academiaId },
    );
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.recuperaciones_cierre (id, academia_id, cierre_id, clase_id, fecha, hora_inicio, hora_fin, asignada_por, asignada_en, actualizado_por, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, $6::time(0), $7::time(0), $8::uuid, TIMESTAMPTZ '2026-11-10 11:00:00-05', $8::uuid,
               TIMESTAMPTZ '2026-11-10 11:00:00-05')`,
      [
        randomUUID(),
        academiaId,
        cierreId,
        claseId,
        texto(fechaDeLaRecuperacion),
        `${dos(hora + 1)}:00`,
        `${dos(hora + 2)}:00`,
        registradoPor,
      ],
      { academiaId },
    );
  },
  // Historia 018a (criterio 1: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Cada llamada crea un alumno nuevo con su matrícula de octubre de 2026 `FINALIZADA` (12 clases, 8 usadas: 4 no usadas), con una clase inactiva y un plan nuevos, y una
  // habilitación `VIGENTE` de 2 clases de esa matrícula, autorizada el 10/11/2026 por un usuario nuevo de la misma academia, con fecha límite el 30/11/2026 y una clave de idempotencia distinta (ninguna choca con `clases_recuperables_academia_id_clave_idempotencia_key`
  // ni con `clases_recuperables_una_por_matricula_key`: la matrícula es nueva en cada llamada). La matrícula se siembra `VIGENTE` con su clase y pasa a `FINALIZADA` después (010c, criterio 34: las clases de una matrícula cerrada no se insertan).
  'public.clases_recuperables': async (academiaId) => {
    const alumnoId = await crearAlumnoSolo(academiaId);
    const autorizadoPor = await sembrarUsuarioDeCaja(academiaId);
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    const planId = await insertarPlan('propietario', academiaId, {
      nombre: `sembrado_${randomBytes(8).toString('hex')}`,
    });
    const claseId = await insertarClase('propietario', academiaId, entrenadorId, { activo: false });
    const matriculaId = randomUUID();
    await insertarFila('propietario', 'matriculas', academiaId, {
      ...(await filaValida('matriculas', { alumnoId, planId })),
      id: matriculaId,
      anio: 2026,
      mes: 10,
      fecha_inicio: '2026-10-01',
      fecha_fin: '2026-10-31',
      clases_totales: 12,
      clases_usadas: 8,
      precio_plan: '120.00',
      monto_calculado: '120.00',
      estado: 'VIGENTE',
    });
    await insertarHorariosDeClases(academiaId, matriculaId, [claseId]);
    await ejecutarComo(
      'propietario',
      `UPDATE public.matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [academiaId, matriculaId],
      { academiaId },
    );
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.clases_recuperables (id, academia_id, alumno_id, matricula_origen_id, cantidad, usadas, fecha_limite, motivo, estado, autorizado_por, autorizado_en,
                                               clave_idempotencia, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 2, 0, DATE '2026-11-30', 'Sembrada para la prueba', 'VIGENTE'::estado_clase_recuperable, $5::uuid,
               TIMESTAMPTZ '2026-11-10 10:00:00-05', $6::uuid, TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [randomUUID(), academiaId, alumnoId, matriculaId, autorizadoPor, randomUUID()],
      { academiaId },
    );
  },
  // Historia 018b, criterio 19 (las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Cada llamada crea un alumno nuevo con su matrícula de octubre de 2026 `FINALIZADA` (12 clases, 8 usadas), una habilitación `VIGENTE` de 2 clases de esa matrícula con fecha límite el
  // 31/1/2041, un entrenador y una clase `BASICO` activa nuevos (un día y una hora distintos en cada llamada: ninguna choca con `clases_nivel_bloque_activo_key` ni con la clase `AVANZADO` de `recuperaciones_cierre`) y una recuperación `AGENDADA` en la primera fecha de enero de 2041 que cae en el día
  // de esa clase (el día ISO de la fecha es el `dia_semana` de la clase), agendada el 10/11/2026 por un usuario nuevo de la misma academia.
  'public.recuperaciones_agendadas': async (academiaId) => {
    const n = contadorDeAgendadas++;
    // 038a (criterio 14): de lunes a sábado.
    const dia = 1 + (n % 6);
    // A8 de la 018b, aprobado por Bryan el 2026-12-06: la hora empieza en 08:00.
    const hora = 8 + (Math.floor(n / 6) % 12);
    const dos = (v: number) => String(v).padStart(2, '0');
    let fecha = new Date(Date.UTC(2041, 0, 1));
    while (((fecha.getUTCDay() + 6) % 7) + 1 !== dia) fecha = new Date(fecha.getTime() + 24 * 60 * 60 * 1000);
    const alumnoId = await crearAlumnoSolo(academiaId);
    const autorizadoPor = await sembrarUsuarioDeCaja(academiaId);
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    const planId = await insertarPlan('propietario', academiaId, {
      nombre: `sembrado_${randomBytes(8).toString('hex')}`,
    });
    const claseInactivaId = await insertarClase('propietario', academiaId, entrenadorId, { activo: false });
    const matriculaId = randomUUID();
    await insertarFila('propietario', 'matriculas', academiaId, {
      ...(await filaValida('matriculas', { alumnoId, planId })),
      id: matriculaId,
      anio: 2026,
      mes: 10,
      fecha_inicio: '2026-10-01',
      fecha_fin: '2026-10-31',
      clases_totales: 12,
      clases_usadas: 8,
      precio_plan: '120.00',
      monto_calculado: '120.00',
      estado: 'VIGENTE',
    });
    await insertarHorariosDeClases(academiaId, matriculaId, [claseInactivaId]);
    await ejecutarComo(
      'propietario',
      `UPDATE public.matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [academiaId, matriculaId],
      { academiaId },
    );
    const habilitacionId = randomUUID();
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.clases_recuperables (id, academia_id, alumno_id, matricula_origen_id, cantidad, usadas, fecha_limite, motivo, estado, autorizado_por, autorizado_en,
                                               clave_idempotencia, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 2, 0, DATE '2041-01-31', 'Sembrada para la prueba', 'VIGENTE'::estado_clase_recuperable, $5::uuid,
               TIMESTAMPTZ '2026-11-10 10:00:00-05', $6::uuid, TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [habilitacionId, academiaId, alumnoId, matriculaId, autorizadoPor, randomUUID()],
      { academiaId },
    );
    const claseId = randomUUID();
    const aforo = await columnaAforo();
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id${aforo.columna}, activo, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, 'BASICO', $3::smallint, $4::time, $5::time, $6::uuid${aforo.valor}, true, now(), now())`,
      [claseId, academiaId, dia, `${dos(hora)}:00`, `${dos(hora + 1)}:00`, entrenadorId],
      { academiaId },
    );
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.recuperaciones_agendadas (id, academia_id, clase_recuperable_id, alumno_id, clase_id, fecha, estado, asistencia_id, agendada_por, agendada_en,
                                                    clave_idempotencia, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::date, 'AGENDADA'::estado_recuperacion_agendada, NULL, $7::uuid,
               TIMESTAMPTZ '2026-11-10 11:00:00-05', $8::uuid, TIMESTAMPTZ '2026-11-10 11:00:00-05')`,
      [
        randomUUID(),
        academiaId,
        habilitacionId,
        alumnoId,
        claseId,
        fecha.toISOString().slice(0, 10),
        autorizadoPor,
        randomUUID(),
      ],
      { academiaId },
    );
  },
  // Historia 019, criterio 2 (las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Cada llamada crea un entrenador nuevo de la academia (con su DNI) y un
  // pago externo `CANCELADO` a ese entrenador, registrado el 10/11/2026 a las 10:00 de Lima por un usuario nuevo de la misma academia: monto 1200.00, periodo 2026-11-01 y
  // fecha de pago 10/11/2026 (la de Lima de `registrado_en`), sin movimiento de caja y con una clave de idempotencia distinta. Respeta los `CHECK` y el trigger
  // `pagos_entrenadores_coherente` (el entrenador tiene rol `ENTRENADOR`; un pago externo no exige movimiento).
  'public.pagos_entrenadores': async (academiaId) => {
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    const registradoPor = await sembrarUsuarioDeCaja(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.pagos_entrenadores (id, academia_id, entrenador_id, periodo, monto, fecha_pago, concepto, origen, movimiento_caja_id, estado,
                                              registrado_por, registrado_en, anulado_por, anulado_en, motivo_anulacion, clave_idempotencia, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, DATE '2026-11-01', 1200.00, DATE '2026-11-10', 'Sueldo sembrado para la prueba', 'EXTERNO'::origen_pago_entrenador, NULL,
               'CANCELADO'::estado_pago_entrenador, $4::uuid, TIMESTAMPTZ '2026-11-10 10:00:00-05', NULL, NULL, NULL, $5::uuid, TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [randomUUID(), academiaId, entrenadorId, registradoPor, randomUUID()],
      { academiaId },
    );
  },
  // Historia 022a, criterios 1 y 2 (las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). La tabla tiene una sola fila por academia (clave primaria `academia_id`),
  // así que cada llamada deja en la academia su fila con una versión nueva: la crea o, si ya existe, la reemplaza (`ON CONFLICT`), con la clave que arma el servidor,
  // `academias/{academia_id}/logo/logo-{version}.png`, 256 x 256 px, 4096 bytes, actualizada el 10/12/2026 a las 10:00 de Lima por un usuario nuevo de la misma academia.
  // Respeta los tres `CHECK` (en bloque, clave válida y medidas válidas).
  'public.logos_academia': async (academiaId) => {
    const actualizadoPor = await sembrarUsuarioDeCaja(academiaId);
    const version = randomUUID();
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.logos_academia (academia_id, clave, version, ancho, alto, bytes, actualizado_en, actualizado_por)
       VALUES ($1::uuid, $4::text, $2::uuid, 256, 256, 4096, TIMESTAMPTZ '2026-12-10 10:00:00-05', $3::uuid)
       ON CONFLICT (academia_id) DO UPDATE
         SET clave = EXCLUDED.clave, version = EXCLUDED.version, ancho = EXCLUDED.ancho, alto = EXCLUDED.alto, bytes = EXCLUDED.bytes,
             actualizado_en = EXCLUDED.actualizado_en, actualizado_por = EXCLUDED.actualizado_por`,
      [academiaId, version, actualizadoPor, `academias/${academiaId}/logo/logo-${version}.png`],
      { academiaId },
    );
  },
  // Lote 037b, criterio 6.1: la forma de `logos_academia` más la huella `sha256`. Una fila por academia, con una versión nueva en cada llamada y la clave
  // `academias/{academia_id}/qr-yape/qr-yape-{version}.png`.
  'public.qrs_yape_academia': async (academiaId) => {
    const actualizadoPor = await sembrarUsuarioDeCaja(academiaId);
    const version = randomUUID();
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.qrs_yape_academia (academia_id, clave, version, ancho, alto, bytes, sha256, actualizado_en, actualizado_por)
       VALUES ($1::uuid, $4::text, $2::uuid, 600, 600, 4096, $5::text, TIMESTAMPTZ '2026-12-10 10:00:00-05', $3::uuid)
       ON CONFLICT (academia_id) DO UPDATE
         SET clave = EXCLUDED.clave, version = EXCLUDED.version, ancho = EXCLUDED.ancho, alto = EXCLUDED.alto, bytes = EXCLUDED.bytes,
             sha256 = EXCLUDED.sha256, actualizado_en = EXCLUDED.actualizado_en, actualizado_por = EXCLUDED.actualizado_por`,
      [
        academiaId,
        version,
        actualizadoPor,
        `academias/${academiaId}/qr-yape/qr-yape-${version}.png`,
        randomBytes(32).toString('hex'),
      ],
      { academiaId },
    );
  },
  // Un cierre vigente con todos los montos en cero (las cuentas cuadran).
  'public.cierres_caja': async (academiaId) => {
    const { cajaId, usuarioId } = await sembrarCaja(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.cierres_caja (id, academia_id, caja_id, numero, movimientos_hasta, monto_inicial, ingresos_efectivo,
                                       ingresos_yape, ingresos_transferencia, egresos_efectivo, esperado_efectivo, monto_declarado,
                                       diferencia, observacion, tardio, cerrado_por, cerrado_en, clave_idempotencia, creado_en,
                                       moneda_010, moneda_020, moneda_050, moneda_1, moneda_2, moneda_5, billete_10, billete_20,
                                       billete_50, billete_100, billete_200, declarado_yape, declarado_transferencia, diferencia_yape,
                                       diferencia_transferencia, recibido_por)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, NULL, false, $4::uuid, now(), $5::uuid, now(),
               0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 'Rosa Alvarez')`,
      [randomUUID(), academiaId, cajaId, usuarioId, randomUUID()],
      { academiaId },
    );
  },
  // Historia 042, criterio 2: cada llamada crea un alumno, su entrada de auditoría `ALUMNO_DATOS_EDITADOS` (una fila de historial por entrada) y los
  // valores anterior y nuevo de un campo inventado.
  'public.cambios_datos_alumno': async (academiaId) => {
    const alumnoId = await crearAlumnoSolo(academiaId);
    const auditoriaId = randomUUID();
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.auditoria (id, academia_id, fecha_hora, actor_tipo, accion, entidad, entidad_id)
       VALUES ($1::uuid, $2::uuid, now(), 'SISTEMA', 'ALUMNO_DATOS_EDITADOS', 'alumno', $3)`,
      [auditoriaId, academiaId, alumnoId],
      { academiaId },
    );
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.cambios_datos_alumno (id, academia_id, auditoria_id, alumno_id, valores_antes, valores_despues, creado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, '{"alumno.direccion": null}'::jsonb, '{"alumno.direccion": "Jr. Sembrado 1"}'::jsonb, now())`,
      [randomUUID(), academiaId, auditoriaId, alumnoId],
      { academiaId },
    );
  },
  // Historia 041a, criterios 10 y 11: una propuesta de evaluación `PENDIENTE` (el único estado en que nace) de un alumno y un entrenador nuevos: ninguna choca con el único parcial de las pendientes.
  'public.propuestas_evaluacion': async (academiaId) => {
    const cliente = await sembrarClienteConSolicitud(academiaId);
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.propuestas_evaluacion (id, academia_id, alumno_id, entrenador_id, anio, mes, nivel_crol, estado, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 2026, 11, 'INTERMEDIO', 'PENDIENTE',
               TIMESTAMPTZ '2026-11-10 10:00:00-05', TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [randomUUID(), academiaId, cliente.alumnoId, entrenadorId],
      { academiaId },
    );
  },
  // Historia 041a, criterio 11: un comentario `PENDIENTE` de un alumno y un entrenador nuevos, con su clave de idempotencia.
  'public.comentarios_alumno': async (academiaId) => {
    const cliente = await sembrarClienteConSolicitud(academiaId);
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.comentarios_alumno (id, academia_id, alumno_id, entrenador_id, texto, estado, clave_idempotencia, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'Comentario sembrado', 'PENDIENTE', $5::uuid,
               TIMESTAMPTZ '2026-11-10 10:00:00-05', TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [randomUUID(), academiaId, cliente.alumnoId, entrenadorId, randomUUID()],
      { academiaId },
    );
  },
  // Historia 043a, criterio 13: un bloqueo abierto de un alumno nuevo (así ninguna llamada choca con «un bloqueo abierto por alumno»).
  'public.bloqueos_cuenta': async (academiaId) => {
    const alumnoId = await crearAlumnoSolo(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.bloqueos_cuenta (id, academia_id, alumno_id, bloqueada_desde, pagado_hasta, creado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, '2027-02-16', '2027-01-31', TIMESTAMPTZ '2027-02-20 10:00:00-05')`,
      [randomUUID(), academiaId, alumnoId],
      { academiaId },
    );
  },
  // Historia 043b, criterio 22: un permiso para asistir sin pagar de un alumno nuevo (así no choca con «uno por alumno y mes»).
  'public.permisos_sin_pago': async (academiaId) => {
    const alumnoId = await crearAlumnoSolo(academiaId);
    const concedidoPor = await sembrarEntrenadorDeEvaluaciones(academiaId);
    await ejecutarComo('propietario', SQL_PERMISO_SIN_PAGO, [randomUUID(), academiaId, alumnoId, concedidoPor], {
      academiaId,
    });
  },
  // Historia 043b, criterio 22: la asistencia `SIN_PAGO` y su fila de detalle nacen en la misma transacción (al confirmar, toda `SIN_PAGO` tiene la suya).
  'public.asistencias_sin_pago': async (academiaId) => {
    const alumnoId = await crearAlumnoSolo(academiaId);
    const usuarioId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    const permisoId = randomUUID();
    const asistenciaId = randomUUID();
    await ejecutarTransaccion('propietario', { academiaId }, [
      { sql: SQL_PERMISO_SIN_PAGO, valores: [permisoId, academiaId, alumnoId, usuarioId] },
      {
        sql: `INSERT INTO public.asistencias (id, academia_id, alumno_id, nivel, hora_inicio, fecha, llegada_en, registrado_en, metodo, tipo,
                                              estado_llegada, registrado_por, clave_idempotencia)
              VALUES ($1::uuid, $2::uuid, $3::uuid, 'BASICO', '18:00', '2027-02-01', TIMESTAMPTZ '2027-02-01 18:05:00-05',
                      TIMESTAMPTZ '2027-02-01 18:05:00-05', 'QR', 'SIN_PAGO', 'PUNTUAL', $4::uuid, $5::uuid)`,
        valores: [asistenciaId, academiaId, alumnoId, usuarioId, randomUUID()],
      },
      {
        sql: `INSERT INTO public.asistencias_sin_pago (academia_id, asistencia_id, alumno_id, permiso_id)
              VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid)`,
        valores: [academiaId, asistenciaId, alumnoId, permisoId],
      },
    ]);
  },
  // Historia 035a, criterio 1: el QR de un entrenador nuevo (uno por entrenador), con un token de 43 caracteres base64url.
  'public.qr_entrenadores': async (academiaId) => {
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.qr_entrenadores (academia_id, entrenador_id, token, generado_en)
       VALUES ($1::uuid, $2::uuid, $3, TIMESTAMPTZ '2027-03-01 09:00:00-05')`,
      [academiaId, entrenadorId, randomBytes(32).toString('base64url')],
      { academiaId },
    );
  },
  // Historia 035a, criterio 1: una asistencia de titular por QR, con su clave (sin motivo ni anulación).
  'public.asistencias_entrenador': async (academiaId) => {
    const { entrenadorId, claseId } = await sembrarEntrenadorConClase(academiaId);
    const registradoPor = await sembrarUsuarioDeCaja(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.asistencias_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, tipo,
                                                  llegada_en, estado_llegada, metodo, registrado_por, registrado_en, clave_idempotencia)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, '2027-03-08', '17:00', '18:00', 'TITULAR',
               TIMESTAMPTZ '2027-03-08 16:55:00-05', 'PUNTUAL', 'QR', $5::uuid, TIMESTAMPTZ '2027-03-08 16:55:00-05', $6::uuid)`,
      [randomUUID(), academiaId, entrenadorId, claseId, registradoPor, randomUUID()],
      { academiaId },
    );
  },
  // Historia 035a, criterio 1: la falta de una sesión de un entrenador nuevo.
  'public.faltas_entrenador': async (academiaId) => {
    const { entrenadorId, claseId } = await sembrarEntrenadorConClase(academiaId);
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.faltas_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, registrada_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, '2027-03-08', '17:00', '18:00', TIMESTAMPTZ '2027-03-08 18:00:00-05')`,
      [randomUUID(), academiaId, entrenadorId, claseId],
      { academiaId },
    );
  },
  // Historia 048a, criterio 9: la apariencia de la academia (una fila por academia: cada llamada la crea o cambia sus colores).
  'public.apariencias_academia': async (academiaId) => {
    const color = () => `#${randomBytes(3).toString('hex')}`;
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.apariencias_academia (academia_id, color_botones, color_encabezados, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::text, $3::text, TIMESTAMPTZ '2026-12-30 10:00:00-05', TIMESTAMPTZ '2026-12-30 10:00:00-05')
       ON CONFLICT (academia_id) DO UPDATE
         SET color_botones = EXCLUDED.color_botones, color_encabezados = EXCLUDED.color_encabezados`,
      [academiaId, color(), color()],
      { academiaId },
    );
  },
  // Historia 047a, criterio 1: la foto de un entrenador nuevo (una por entrenador), con la clave que exige el `CHECK`, puesta por él mismo.
  'public.fotos_entrenadores': async (academiaId) => {
    const entrenadorId = await sembrarEntrenadorDeEvaluaciones(academiaId);
    const version = randomUUID();
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.fotos_entrenadores (academia_id, entrenador_id, clave, version, actualizado_en, actualizado_por)
       VALUES ($1::uuid, $2::uuid, $3, $4::uuid, TIMESTAMPTZ '2027-03-01 09:00:00-05', $2::uuid)`,
      [academiaId, entrenadorId, `academias/${academiaId}/entrenadores/${entrenadorId}/foto-${version}.jpg`, version],
      { academiaId },
    );
  },
  // Historia 048b, criterio 21: el fondo de la academia (una fila por academia y forma: cada llamada la crea o cambia su imagen).
  'public.fondos_academia': async (academiaId) => {
    const version = randomUUID();
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.fondos_academia (academia_id, forma, clave, version, ancho, alto, bytes, actualizado_en)
       VALUES ($1::uuid, 'escritorio', $2, $3, 1920, 1080, 4096, TIMESTAMPTZ '2026-12-31 10:00:00-05')
       ON CONFLICT (academia_id, forma) DO UPDATE SET clave = EXCLUDED.clave, version = EXCLUDED.version`,
      [academiaId, `academias/${academiaId}/fondos/escritorio-${version}.jpg`, version],
      { academiaId },
    );
  },
  // Historia 049, criterio 5 d: el límite de alumnos de la academia (una fila por academia: cada llamada la crea o cambia su límite).
  'public.limites_alumnos': async (academiaId) => {
    await ejecutarComo(
      'propietario',
      `INSERT INTO public.limites_alumnos (academia_id, limite, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::int, clock_timestamp(), clock_timestamp())
       ON CONFLICT (academia_id) DO UPDATE SET limite = EXCLUDED.limite, actualizado_en = EXCLUDED.actualizado_en`,
      [academiaId, 1 + (randomBytes(2).readUInt16BE() % 100_000)],
      { academiaId },
    );
  },
};
