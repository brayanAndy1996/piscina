// Spec 036, criterio 20 (plan §T11): llena la auditoría de la base de carga de la 026 con años de registros para medir la consulta. Se corre después de
// `npm run carga:preparar`, contra la misma base (`DATABASE_URL_CARGA`), sin estadísticas de `auditoria` (desactiva su autovacuum antes de escribir).
// Uso: tsx backend/carga/registros-auditoria.ts [--por-academia 500000] [--academias 2] [--anios 5] [--ahora ISO]
//
// Además de los registros repartidos al azar entre las operaciones del catálogo (con actores y objetos reales de la academia), deja los dos casos que más cuestan:
// una persona con 100 000 registros en los últimos doce meses y un alumno con 1 000 objetos registrados. Sus ids se escriben al terminar.
import process from 'node:process';
import { parseArgs } from 'node:util';
import { crearClienteDelDueno, enAcademia, enPlataforma } from '../src/cli/conexion';
import { CATALOGO } from '../src/modulos/consulta-auditoria/dominio/catalogo';
import { ErrorDeEntornoDeCarga, leerEntornoDeCarga } from './entorno-carga';

/** La persona «cajera» de la carga: la de este apellido y sus 100 000 registros (se guarda también en la base para que la medición la encuentre). */
export const APELLIDO_DE_LA_PERSONA_PESADA = 'Zz Carga Auditoria';
export const APELLIDO_DEL_ALUMNO_PESADO = 'Zz Objetos Carga';
export const REGISTROS_DE_LA_PERSONA_PESADA = 100_000;
export const OBJETOS_DEL_ALUMNO_PESADO = 1_000;

const LOTE = 20_000;

/** De qué trata cada operación: la tabla de la que sale el objeto. */
function entidadDe(accion: string): string {
  if (accion === 'CAJA_ABIERTA' || accion === 'CAJA_CERRADA') return 'caja';
  if (accion.startsWith('CAJA_')) return 'movimiento_caja';
  if (accion.startsWith('PAGO_ENTRENADOR')) return 'pago_entrenador';
  if (accion.startsWith('PAGO_')) return 'pago';
  if (accion === 'MATRICULA_MONTO_AJUSTADO') return 'cobro';
  if (accion.startsWith('CLASE_PARTICULAR') || accion === 'ASISTENCIA_PARTICULAR_REGISTRADA') return 'clase_particular';
  if (accion.startsWith('ASISTENCIA_ENTRENADOR')) return 'asistencia_entrenador';
  if (accion.startsWith('ASISTENCIA_')) return 'asistencia';
  if (accion.startsWith('PLAN_')) return 'plan';
  if (accion.startsWith('CLASE_')) return 'clase';
  if (accion.startsWith('CIERRE_') || accion.startsWith('RECUPERACION_A') || accion === 'RECUPERACION_CAMBIADA') {
    return 'cierre';
  }
  if (accion.startsWith('USUARIO_') || accion.startsWith('QR_ENTRENADOR')) return 'usuario';
  if (accion.startsWith('SOLICITUD_')) return 'solicitud_inscripcion';
  if (accion.startsWith('CONFIGURACION') || accion.startsWith('LOGO_') || accion.startsWith('QR_YAPE'))
    return 'configuracion';
  if (accion.startsWith('CUPOS_')) return 'cupos_por_hora';
  if (accion.startsWith('REPORTE_')) return 'reporte';
  if (accion.startsWith('MULTIMEDIA')) return 'multimedia';
  if (accion.startsWith('EVALUACION')) return 'propuesta_evaluacion';
  if (accion.startsWith('COMENTARIO')) return 'comentario_alumno';
  if (accion.startsWith('CONSENTIMIENTO')) return 'consentimientos';
  if (accion.startsWith('MATRICULA_') || accion.startsWith('CLASES_EXTRA') || accion === 'RENOVACION_REGISTRADA') {
    return 'matricula';
  }
  return 'alumno';
}

/** Cuántas veces sale cada operación respecto de las demás: las de todos los días, más. */
const PESOS: Readonly<Record<string, number>> = {
  CAJA_INGRESO_REGISTRADO: 25,
  PAGO_REGISTRADO: 20,
  PAGO_APROBADO: 10,
  PAGO_COMPROBANTE_REGISTRADO: 10,
  RENOVACION_REGISTRADA: 10,
  CAJA_ABIERTA: 6,
  CAJA_CERRADA: 6,
  MATRICULA_HORARIO_CAMBIADO: 5,
};

const DATOS: Readonly<Record<string, string>> = {
  MATRICULA_HORARIO_CAMBIADO: JSON.stringify({
    horario: [{ diaSemana: 1, horaInicio: '18:00', nivel: 'BASICO' }],
  }),
  CAJA_INGRESO_REGISTRADO: JSON.stringify({ numero: 1, concepto: 'MENSUALIDAD', metodo: 'EFECTIVO', monto: '120.00' }),
  PAGO_REGISTRADO: JSON.stringify({ metodo: 'EFECTIVO', monto: '120.00', concepto: 'MENSUALIDAD', numeroTicket: 1 }),
};

async function principal(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      'por-academia': { type: 'string', default: '500000' },
      academias: { type: 'string', default: '2' },
      anios: { type: 'string', default: '5' },
      ahora: { type: 'string' },
    },
    strict: true,
  });
  const porAcademia = Number(values['por-academia']);
  const cuantasAcademias = Number(values.academias);
  const anios = Number(values.anios);
  const ahora = values.ahora === undefined ? new Date() : new Date(values.ahora);
  if (![porAcademia, cuantasAcademias, anios].every((n) => Number.isSafeInteger(n) && n > 0)) {
    console.error('--por-academia, --academias y --anios son enteros mayores que cero.');
    return 2;
  }
  const entorno = leerEntornoDeCarga();
  const cliente = crearClienteDelDueno(entorno.urlCarga, { max: 2 });
  try {
    await cliente.$executeRawUnsafe('ALTER TABLE auditoria SET (autovacuum_enabled = false)');
    const academias = await enPlataforma(
      cliente,
      (tx) => tx.$queryRaw<{ id: string; nombre_corto: string }[]>`
        SELECT id::text AS id, nombre_corto FROM academias ORDER BY nombre_corto LIMIT ${cuantasAcademias}`,
    );
    if (academias.length < cuantasAcademias) {
      console.error('No hay tantas academias: prepara la base de carga primero.');
      return 2;
    }
    for (const academia of academias) {
      await llenar(cliente, academia.id, porAcademia, anios, ahora);
      console.log(`${academia.nombre_corto}: ${porAcademia} registros y los casos pesados.`);
    }
    return 0;
  } finally {
    await cliente.$disconnect();
  }
}

type Cliente = ReturnType<typeof crearClienteDelDueno>;

async function llenar(cliente: Cliente, academiaId: string, total: number, anios: number, ahora: Date): Promise<void> {
  const acciones: string[] = [];
  for (const accion of CATALOGO.keys()) {
    for (let i = 0; i < (PESOS[accion] ?? 1); i += 1) acciones.push(accion);
  }
  const entidades = [...new Set(acciones.map(entidadDe))];

  // La persona pesada (una secretaria) y el alumno pesado (con 1 000 comentarios, además de lo que ya tiene).
  const { pesada, alumnoPesado, comentarios } = await enAcademia(cliente, academiaId, async (tx) => {
    const [secretaria] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM usuarios WHERE academia_id = ${academiaId}::uuid AND rol = 'SECRETARIA'::rol_usuario ORDER BY dni LIMIT 1`;
    const [entrenador] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM usuarios WHERE academia_id = ${academiaId}::uuid AND rol = 'ENTRENADOR'::rol_usuario ORDER BY dni LIMIT 1`;
    const [alumno] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM alumnos WHERE academia_id = ${academiaId}::uuid AND estado = 'ALUMNO_ACTIVO'::estado_alumno ORDER BY dni LIMIT 1`;
    await tx.$executeRaw`
      UPDATE usuarios SET apellidos = ${APELLIDO_DE_LA_PERSONA_PESADA} WHERE academia_id = ${academiaId}::uuid AND id = ${secretaria!.id}::uuid`;
    await tx.$executeRaw`
      UPDATE alumnos SET apellidos = ${APELLIDO_DEL_ALUMNO_PESADO} WHERE academia_id = ${academiaId}::uuid AND id = ${alumno!.id}::uuid`;
    const nuevos = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO comentarios_alumno (id, academia_id, alumno_id, entrenador_id, texto, estado, clave_idempotencia, creado_en, actualizado_en)
      SELECT gen_random_uuid(), ${academiaId}::uuid, ${alumno!.id}::uuid, ${entrenador!.id}::uuid, 'Comentario de la carga', 'PENDIENTE'::estado_propuesta,
             gen_random_uuid(), now(), now()
        FROM generate_series(1, ${OBJETOS_DEL_ALUMNO_PESADO}::int)
      RETURNING id::text AS id`;
    return { pesada: secretaria!.id, alumnoPesado: alumno!.id, comentarios: nuevos.map((fila) => fila.id) };
  });

  const objetos: string[] = [];
  const actores = await enAcademia(cliente, academiaId, async (tx) => {
    for (const entidad of entidades) {
      const ids = await idsDe(tx, academiaId, entidad);
      // Cada fila del arreglo: «entidad|id».
      for (const id of ids) objetos.push(`${entidad}|${id}`);
    }
    const personal = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM usuarios WHERE academia_id = ${academiaId}::uuid AND rol <> 'ALUMNO'::rol_usuario`;
    return personal.map((fila) => fila.id);
  });
  const porEntidad = new Map<string, string[]>();
  for (const objeto of objetos) {
    const [entidad = '', id = ''] = objeto.split('|');
    porEntidad.set(entidad, [...(porEntidad.get(entidad) ?? []), id]);
  }

  const desde = new Date(ahora.getTime() - anios * 365 * 24 * 3600 * 1000);
  const datos = acciones.map((accion) => DATOS[accion] ?? null);
  const entidadesDeAcciones = acciones.map(entidadDe);
  const listas = entidades.map((entidad) => porEntidad.get(entidad) ?? []);
  const maximo = Math.max(1, ...listas.map((lista) => lista.length));
  // Una matriz rectangular (entidad × posición) para elegir un objeto real de la entidad de cada operación.
  const matriz = listas.map((lista) =>
    Array.from({ length: maximo }, (_, i) => (lista.length === 0 ? '' : (lista[i % lista.length] as string))),
  );
  const planas = matriz.flat();

  for (let hecho = 0; hecho < total; hecho += LOTE) {
    const lote = Math.min(LOTE, total - hecho);
    await enAcademia(cliente, academiaId, async (tx) => {
      await tx.$executeRaw`
        INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, datos_despues, ip)
        SELECT gen_random_uuid(), ${academiaId}::uuid, ${desde}::timestamptz + r.instante * (${ahora}::timestamptz - ${desde}::timestamptz),
               CASE WHEN r.quien < 0.04 THEN 'PUBLICO' WHEN r.quien < 0.045 THEN 'SISTEMA' WHEN r.quien < 0.046 THEN 'SUPERADMIN' ELSE 'USUARIO' END::tipo_actor,
               CASE WHEN r.quien < 0.045 THEN NULL ELSE (${actores}::uuid[])[1 + floor(r.persona * ${actores.length}::int)::int] END,
               (${acciones}::text[])[r.k], (${entidadesDeAcciones}::text[])[r.k],
               (${planas}::text[])[(array_position(${entidades}::text[], (${entidadesDeAcciones}::text[])[r.k]) - 1) * ${maximo}::int
                                   + 1 + floor(r.objeto * ${maximo}::int)::int],
               (${datos}::text[])[r.k]::jsonb, '192.0.2.10'::inet
          FROM (SELECT 1 + floor(random() * ${acciones.length}::int)::int AS k, random() AS instante, random() AS quien, random() AS persona,
                       random() AS objeto FROM generate_series(1, ${lote}::int)) AS r`;
    });
  }

  // Los 100 000 de una sola persona, todos en los últimos doce meses, y un registro por cada objeto del alumno pesado.
  const haceUnAnio = new Date(ahora.getTime() - 365 * 24 * 3600 * 1000);
  for (let hecho = 0; hecho < REGISTROS_DE_LA_PERSONA_PESADA; hecho += LOTE) {
    await enAcademia(cliente, academiaId, async (tx) => {
      await tx.$executeRaw`
        INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, datos_despues, ip)
        SELECT gen_random_uuid(), ${academiaId}::uuid, ${haceUnAnio}::timestamptz + random() * (${ahora}::timestamptz - ${haceUnAnio}::timestamptz),
               'USUARIO'::tipo_actor, ${pesada}::uuid, 'PAGO_REGISTRADO', 'pago', (${porEntidad.get('pago') ?? ['x']}::text[])[1 + g % ${(porEntidad.get('pago') ?? ['x']).length}::int],
               ${DATOS['PAGO_REGISTRADO']}::jsonb, '192.0.2.10'::inet
          FROM generate_series(1, ${LOTE}::int) AS g`;
    });
  }
  await enAcademia(cliente, academiaId, async (tx) => {
    await tx.$executeRaw`
      INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, motivo)
      SELECT gen_random_uuid(), ${academiaId}::uuid, ${haceUnAnio}::timestamptz + random() * (${ahora}::timestamptz - ${haceUnAnio}::timestamptz),
             'USUARIO'::tipo_actor, ${actores[0]!}::uuid, 'COMENTARIO_ANULADO', 'comentario_alumno', c.id, 'Motivo de la carga'
        FROM unnest(${comentarios}::text[]) AS c(id)`;
  });
  console.log(`  persona pesada: ${pesada}; alumno pesado: ${alumnoPesado}`);
}

/** Hasta 3 000 objetos reales de una tabla (lo que se usa como `entidad_id`). */
async function idsDe(
  tx: Parameters<Parameters<typeof enAcademia>[2]>[0],
  academiaId: string,
  entidad: string,
): Promise<string[]> {
  const tablas: Record<string, () => Promise<{ id: string }[]>> = {
    alumno: () => tx.$queryRaw`SELECT id::text AS id FROM alumnos WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    usuario: () => tx.$queryRaw`SELECT id::text AS id FROM usuarios WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    caja: () => tx.$queryRaw`SELECT id::text AS id FROM cajas WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    movimiento_caja: () =>
      tx.$queryRaw`SELECT id::text AS id FROM movimientos_caja WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    pago: () => tx.$queryRaw`SELECT id::text AS id FROM pagos WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    cobro: () => tx.$queryRaw`SELECT id::text AS id FROM cobros WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    matricula: () =>
      tx.$queryRaw`SELECT id::text AS id FROM matriculas WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    solicitud_inscripcion: () =>
      tx.$queryRaw`SELECT id::text AS id FROM solicitudes_inscripcion WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    asistencia: () =>
      tx.$queryRaw`SELECT id::text AS id FROM asistencias WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    plan: () => tx.$queryRaw`SELECT id::text AS id FROM planes WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    clase: () => tx.$queryRaw`SELECT id::text AS id FROM clases WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    cierre: () => tx.$queryRaw`SELECT id::text AS id FROM cierres WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    multimedia: () =>
      tx.$queryRaw`SELECT id::text AS id FROM multimedia WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
    consentimientos: () =>
      tx.$queryRaw`SELECT id::text AS id FROM consentimientos WHERE academia_id = ${academiaId}::uuid LIMIT 3000`,
  };
  const consulta = tablas[entidad];
  return consulta === undefined ? [] : (await consulta()).map((fila) => fila.id);
}

if (require.main === module) {
  principal(process.argv.slice(2)).then(
    (codigo) => {
      process.exitCode = codigo;
    },
    (error: unknown) => {
      if (error instanceof ErrorDeEntornoDeCarga) console.error(error.message);
      else console.error('La carga de la auditoría falló:', error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
}
