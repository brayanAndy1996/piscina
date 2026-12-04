// spec: 016-clases-particulares (pruebas protegidas)
import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from './sembrar-evaluaciones';

// Sembrador de la E2E de las clases particulares (historia 016, criterio 42). Escribe por SQL, como dueño de las tablas, en la base de pruebas (nunca la de
// desarrollo) y no depende de la semilla: una academia propia con nombre único por corrida, un administrador y una secretaria (ambos con clave inicial igual
// al DNI y cambio obligatorio), un entrenador activo y una persona ya registrada como CLIENTE (DR-1: la clase particular no registra a nadie; una persona que
// llenó el formulario y nunca pagó una mensualidad también puede tomarla). No crea ninguna caja: la academia nace sin cajas viejas y es la secretaria quien abre
// la de hoy. Cada escritura corre con `app.academia_id` de la academia, y lo que se lee de vuelta filtra siempre por `academia_id` (en la CI el dueño de la base
// es superusuario y no pasa por la seguridad a nivel de fila).

export interface DatosDeLasClasesParticulares {
  nombreCorto: string;
  nombreAcademia: string;
  academiaId: string;
  administrador: { dni: string; nombres: string; apellidos: string };
  secretaria: { dni: string; nombres: string; apellidos: string };
  entrenador: { dni: string; nombres: string; apellidos: string };
  persona: { dni: string; nombres: string; apellidos: string };
}

function urlDelDueno(): string {
  const url = process.env['DATABASE_URL_PRUEBAS'];
  if (!url) throw new Error('Falta DATABASE_URL_PRUEBAS: las pruebas E2E usan solo la base de pruebas.');
  return url;
}

/** Siembra la academia de la corrida y devuelve lo que la prueba necesita. */
export async function sembrarClasesParticulares(): Promise<DatosDeLasClasesParticulares> {
  const sufijo = randomBytes(4).toString('hex');
  const nombreCorto = `e2e-${sufijo}`;
  const nombreAcademia = `Academia E2E ${nombreCorto}`;

  const dnis = new Set<string>();
  const dniUnico = () => {
    let dni = dniInventado();
    while (dnis.has(dni)) dni = dniInventado();
    dnis.add(dni);
    return dni;
  };
  const administrador = { dni: dniUnico(), nombres: 'Ana', apellidos: 'Castillo Vega' };
  const secretaria = { dni: dniUnico(), nombres: 'Rosa', apellidos: 'Quispe Mamani' };
  const entrenador = { dni: dniUnico(), nombres: 'Ernesto', apellidos: 'Valdivia Soto' };
  const persona = { dni: dniUnico(), nombres: 'Lucía', apellidos: 'Herrera Campos' };
  const hashes = {
    administrador: await hash(administrador.dni),
    secretaria: await hash(secretaria.dni),
    entrenador: await hash(entrenador.dni),
  };

  // La academia es de la plataforma; el resto es de la academia.
  const cliente = new pg.Client({ connectionString: urlDelDueno() });
  await cliente.connect();
  let academiaId: string;
  try {
    await cliente.query('BEGIN');
    await cliente.query("SELECT set_config('app.plataforma', 'si', true)");
    const academia = await cliente.query<{ id: string }>(
      'INSERT INTO academias (nombre, nombre_corto) VALUES ($1, $2) RETURNING id::text AS id',
      [nombreAcademia, nombreCorto],
    );
    const id = academia.rows[0]?.id;
    if (!id) throw new Error('No se pudo crear la academia de la E2E.');
    academiaId = id;
    await cliente.query('COMMIT');
  } catch (error) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await cliente.end().catch(() => undefined);
  }

  await conLaAcademia(academiaId, async (tx) => {
    const usuario = async (
      datos: { dni: string; nombres: string; apellidos: string },
      rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR',
      claveHash: string,
    ) =>
      tx.query(
        `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
         VALUES ($1::uuid, $2, $3, $4, $5::rol_usuario, $6, true)`,
        [academiaId, datos.dni, datos.nombres, datos.apellidos, rol, claveHash],
      );
    await usuario(administrador, 'ADMIN', hashes.administrador);
    await usuario(secretaria, 'SECRETARIA', hashes.secretaria);
    await usuario(entrenador, 'ENTRENADOR', hashes.entrenador);

    // La persona de la clase: un cliente (llenó el formulario, nunca pagó una mensualidad). Mayor de edad, sin usuario ni carnet.
    await tx.query(
      `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado)
       VALUES ($1::uuid, $2, $3, $4, '1995-05-15'::date, '987654321', 'BASICO', 'CLIENTE')`,
      [academiaId, persona.dni, persona.nombres, persona.apellidos],
    );
  });

  return { nombreCorto, nombreAcademia, academiaId, administrador, secretaria, entrenador, persona };
}

export interface ClasePagadaSembrada {
  id: string;
  fecha: string;
  horaInicio: string;
  duracionMinutos: number;
}

/**
 * Siembra una clase particular `PAGADA` (016b, criterio 42): la persona y el entrenador de la academia, a la fecha y hora de Lima que se pida, con su pago en efectivo
 * confirmado y su ingreso en la caja. Es lo que dejaría el cobro de la 016a, sin pasar por la web: la E2E del registro posterior empieza con la clase ya pagada. La
 * caja es una sola por academia, abierta ayer (la primera vez que hace falta) y no se usa para nada más. Las escrituras corren en una sola transacción porque los
 * triggers diferidos exigen que la clase, su pago y su movimiento de caja concuerden al confirmar.
 */
export async function sembrarClasePagada(
  datos: DatosDeLasClasesParticulares,
  clase: { fecha: string; horaInicio: string; duracionMinutos: number; precio?: string },
): Promise<ClasePagadaSembrada> {
  return sembrarClase(datos, clase, null);
}

/**
 * Siembra una clase particular ya `REALIZADA` (016b, criterio 42, A6): lo mismo que `sembrarClasePagada` y, en la misma transacción, su asistencia `PARTICULAR`
 * (manual, sin matrícula ni clase grupal, con `clase_particular_id`) a la hora de llegada que se pida y el paso a `REALIZADA`. Sirve para la clase de mañana que el
 * entrenador ve como «Realizada» a cualquier hora del día: no depende del reloj, porque la clase ni siquiera ha empezado. Los triggers diferidos de la clase (pago
 * coherente y asistencia coherente) se comprueban al COMMIT, que corre con `app.academia_id` fijado por `conLaAcademia`, como exige la migración
 * `20261204120000_triggers_clase_particular_sin_contexto`.
 */
export async function sembrarClaseRealizada(
  datos: DatosDeLasClasesParticulares,
  clase: { fecha: string; horaInicio: string; duracionMinutos: number; precio?: string; horaDeLlegada: string },
): Promise<ClasePagadaSembrada> {
  return sembrarClase(datos, clase, clase.horaDeLlegada);
}

async function sembrarClase(
  datos: DatosDeLasClasesParticulares,
  clase: { fecha: string; horaInicio: string; duracionMinutos: number; precio?: string },
  horaDeLlegada: string | null,
): Promise<ClasePagadaSembrada> {
  const precio = clase.precio ?? '50';
  const { academiaId } = datos;
  return conLaAcademia(academiaId, async (tx) => {
    const idDe = async (dni: string) => {
      const filas = await tx.query<{ id: string }>(
        'SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = $2',
        [academiaId, dni],
      );
      const id = filas.rows[0]?.id;
      if (!id) throw new Error('No se encontró al usuario de la E2E.');
      return id;
    };
    const secretariaId = await idDe(datos.secretaria.dni);
    const entrenadorId = await idDe(datos.entrenador.dni);
    const personas = await tx.query<{ id: string }>(
      'SELECT id::text AS id FROM alumnos WHERE academia_id = $1::uuid AND dni = $2',
      [academiaId, datos.persona.dni],
    );
    const alumnoId = personas.rows[0]?.id;
    if (!alumnoId) throw new Error('No se encontró a la persona de la E2E.');

    // La clase nace autorizada y pasa a pagada al final, con su pago ya confirmado (el trigger del pago exige una clase autorizada y su precio).
    const insertada = await tx.query<{ id: string }>(
      `INSERT INTO clases_particulares (academia_id, alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, creado_por, creado_en,
                                        autorizada_por, autorizada_en, clave_idempotencia, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::date, $5::time, $6::int, $7::numeric, 'AUTORIZADA', $8::uuid, now() - interval '3 days',
               $8::uuid, now() - interval '2 days', $9::uuid, now())
       RETURNING id::text AS id`,
      [
        academiaId,
        alumnoId,
        entrenadorId,
        clase.fecha,
        clase.horaInicio,
        clase.duracionMinutos,
        precio,
        secretariaId,
        randomUUID(),
      ],
    );
    const claseId = insertada.rows[0]?.id;
    if (!claseId) throw new Error('No se pudo sembrar la clase particular.');

    const caja = await tx.query<{ id: string }>(
      `SELECT id::text AS id FROM cajas WHERE academia_id = $1::uuid ORDER BY abierta_en LIMIT 1`,
      [academiaId],
    );
    let cajaId = caja.rows[0]?.id;
    if (!cajaId) {
      const nueva = await tx.query<{ id: string }>(
        `INSERT INTO cajas (academia_id, fecha, estado, monto_inicial, abierta_por, abierta_en, clave_idempotencia)
         VALUES ($1::uuid, ((now() AT TIME ZONE 'America/Lima')::date - 1), 'ABIERTA', 0, $2::uuid,
                 (((now() AT TIME ZONE 'America/Lima')::date - 1) + TIME '08:00') AT TIME ZONE 'America/Lima', $3::uuid)
         RETURNING id::text AS id`,
        [academiaId, secretariaId, randomUUID()],
      );
      cajaId = nueva.rows[0]?.id;
    }
    if (!cajaId) throw new Error('No se pudo sembrar la caja.');

    const numeroDeTicket = await tx.query<{ siguiente: number }>(
      'SELECT coalesce(max(numero_ticket), 0)::int + 1 AS siguiente FROM pagos WHERE academia_id = $1::uuid',
      [academiaId],
    );
    const pago = await tx.query<{ id: string }>(
      `INSERT INTO pagos (academia_id, alumno_id, clase_particular_id, concepto, metodo, estado, monto, registrado_por, verificado_por, registrado_en, verificado_en,
                          numero_ticket, clave_idempotencia)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'CLASE_PARTICULAR', 'EFECTIVO', 'CONFIRMADO', $4::numeric, $5::uuid, $5::uuid, now() - interval '1 day',
               now() - interval '1 day', $6::int, $7::uuid)
       RETURNING id::text AS id`,
      [academiaId, alumnoId, claseId, precio, secretariaId, numeroDeTicket.rows[0]?.siguiente ?? 1, randomUUID()],
    );
    const pagoId = pago.rows[0]?.id;
    if (!pagoId) throw new Error('No se pudo sembrar el pago de la clase.');
    const numeroDeMovimiento = await tx.query<{ siguiente: number }>(
      'SELECT coalesce(max(numero), 0)::int + 1 AS siguiente FROM movimientos_caja WHERE academia_id = $1::uuid AND caja_id = $2::uuid',
      [academiaId, cajaId],
    );
    await tx.query(
      `INSERT INTO movimientos_caja (academia_id, caja_id, numero, tipo, concepto, metodo, monto, alumno_id, pago_id, registrado_por, registrado_en)
       VALUES ($1::uuid, $2::uuid, $3::int, 'INGRESO', 'CLASE_PARTICULAR', 'EFECTIVO', $4::numeric, $5::uuid, $6::uuid, $7::uuid, now() - interval '1 day')`,
      [academiaId, cajaId, numeroDeMovimiento.rows[0]?.siguiente ?? 1, precio, alumnoId, pagoId, secretariaId],
    );
    await tx.query(
      `UPDATE clases_particulares SET estado = 'PAGADA', actualizado_en = now() WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [academiaId, claseId],
    );
    if (horaDeLlegada !== null) {
      // La asistencia de una clase particular no tiene matrícula ni clase grupal (`asistencias_particular_coherente`); la hora de llegada es de Lima y `registrado_en` no puede ser anterior a `llegada_en` (`asistencias_registro_despues`), así que se anota en el mismo instante.
      await tx.query(
        `INSERT INTO asistencias (academia_id, alumno_id, clase_particular_id, fecha, llegada_en, registrado_en, metodo, tipo, estado_llegada, registrado_por,
                                  registro_posterior, clave_idempotencia)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::date, (($4::date + $5::time) AT TIME ZONE 'America/Lima'), (($4::date + $5::time) AT TIME ZONE 'America/Lima'), 'MANUAL', 'PARTICULAR', 'PUNTUAL', $6::uuid,
                 false, $7::uuid)`,
        [academiaId, alumnoId, claseId, clase.fecha, horaDeLlegada, secretariaId, randomUUID()],
      );
      await tx.query(
        `UPDATE clases_particulares SET estado = 'REALIZADA', actualizado_en = now() WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [academiaId, claseId],
      );
    }
    return { id: claseId, fecha: clase.fecha, horaInicio: clase.horaInicio, duracionMinutos: clase.duracionMinutos };
  });
}

export interface AsistenciaParticularLeida {
  fecha: string;
  /** La hora de llegada en Lima, «HH:MM». */
  hora_llegada: string;
  estado_llegada: string;
  metodo: string;
  tipo: string;
  registro_posterior: boolean;
  motivo: string | null;
  /** Si la asistencia no tiene matrícula ni clase grupal (la de una clase particular no las tiene). */
  sin_matricula_ni_clase: boolean;
  /** El estado actual de la clase particular de la asistencia. */
  estado_de_la_clase: string;
}

/** Las asistencias de clases particulares de la academia, con el estado de su clase, en el orden en que se registraron. Filtra siempre por `academia_id`. */
export async function leerAsistenciasParticulares(academiaId: string): Promise<AsistenciaParticularLeida[]> {
  return conLaAcademia(academiaId, async (cliente) => {
    const filas = await cliente.query<AsistenciaParticularLeida>(
      `SELECT a.fecha::text AS fecha, to_char(a.llegada_en AT TIME ZONE 'America/Lima', 'HH24:MI') AS hora_llegada, a.estado_llegada::text AS estado_llegada,
              a.metodo::text AS metodo, a.tipo::text AS tipo, a.registro_posterior, a.motivo,
              (a.matricula_id IS NULL AND a.clase_id IS NULL) AS sin_matricula_ni_clase, c.estado::text AS estado_de_la_clase
         FROM asistencias a
         JOIN clases_particulares c ON c.academia_id = a.academia_id AND c.id = a.clase_particular_id
        WHERE a.academia_id = $1::uuid
        ORDER BY a.registrado_en`,
      [academiaId],
    );
    return filas.rows;
  });
}

/** Las acciones de auditoría de la academia que nombran la asistencia de una clase particular, en orden. */
export async function leerAuditoriaDeAsistenciasParticulares(academiaId: string): Promise<string[]> {
  return conLaAcademia(academiaId, async (cliente) => {
    const filas = await cliente.query<{ accion: string }>(
      `SELECT accion FROM auditoria WHERE academia_id = $1::uuid AND accion LIKE 'ASISTENCIA_PARTICULAR%' ORDER BY fecha_hora, id`,
      [academiaId],
    );
    return filas.rows.map((fila) => fila.accion);
  });
}

export interface EstadoDeLasClasesParticulares {
  /** Las clases particulares de la academia: estado, precio y horario. */
  clases: { estado: string; precio: string; fecha: string; hora_inicio: string; duracion_minutos: number }[];
  /** Los pagos de la academia ligados a una clase particular: concepto, método, estado y monto. */
  pagos: { concepto: string; metodo: string; estado: string; monto: string }[];
  /** Los movimientos de caja de la academia: tipo, concepto, método y monto. */
  movimientos: { tipo: string; concepto: string; metodo: string; monto: string }[];
  /** Las acciones de auditoría de la academia que nombran una clase particular, en orden. */
  auditoria: string[];
}

/** Lo que quedó en la base para la academia de la corrida. Todas las consultas filtran por `academia_id`. */
export async function leerEstadoDeLasClasesParticulares(academiaId: string): Promise<EstadoDeLasClasesParticulares> {
  return conLaAcademia(academiaId, async (cliente) => {
    const clases = await cliente.query<EstadoDeLasClasesParticulares['clases'][number]>(
      `SELECT estado::text AS estado, precio::text AS precio, fecha::text AS fecha, hora_inicio::text AS hora_inicio, duracion_minutos
         FROM clases_particulares WHERE academia_id = $1::uuid ORDER BY creado_en`,
      [academiaId],
    );
    const pagos = await cliente.query<EstadoDeLasClasesParticulares['pagos'][number]>(
      `SELECT concepto::text AS concepto, metodo::text AS metodo, estado::text AS estado, monto::text AS monto
         FROM pagos WHERE academia_id = $1::uuid AND clase_particular_id IS NOT NULL ORDER BY registrado_en`,
      [academiaId],
    );
    const movimientos = await cliente.query<EstadoDeLasClasesParticulares['movimientos'][number]>(
      `SELECT tipo::text AS tipo, concepto::text AS concepto, metodo::text AS metodo, monto::text AS monto
         FROM movimientos_caja WHERE academia_id = $1::uuid ORDER BY registrado_en`,
      [academiaId],
    );
    const auditoria = await cliente.query<{ accion: string }>(
      `SELECT accion FROM auditoria WHERE academia_id = $1::uuid AND accion LIKE 'CLASE_PARTICULAR%' ORDER BY fecha_hora, id`,
      [academiaId],
    );
    return {
      clases: clases.rows,
      pagos: pagos.rows,
      movimientos: movimientos.rows,
      auditoria: auditoria.rows.map((entrada) => entrada.accion),
    };
  });
}
