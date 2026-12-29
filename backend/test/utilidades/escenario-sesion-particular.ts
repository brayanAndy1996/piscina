// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): las asistencias y faltas sembradas llevan `nivel` y `hora_inicio`. No cambia lo que comprueban las pruebas que la usan.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import { enLima } from './caja';
import type { AppCarnet } from './escenario-carnet';
import type { EscenarioDeAsistencia } from './escenario-asistencia';
import {
  type ClaseSembrada,
  exigirFuncionalidadDe016,
  type OpcionesDeClase,
  type PersonaSembrada,
  RUTA_CLASES,
  sembrarClase,
  sinIndefinidos,
} from './escenario-clases-particulares';
import { prepararEscenarioDe009b } from './escenario-faltas';
import { crearAlumnoSolo, insertarFila, filaValida, type Objeto, type RespuestaApi } from './inscripciones';
import { dniInventado, rutasRegistradas } from './usuarios';
import { crearEntrenadorDePrueba } from './planes-clases';
import { ejecutarTransaccion } from './pagos';
import type { UsuarioDePrueba } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 016b (clases particulares: asistencia de la sesión y panel del entrenador). Solo usan SQL, HTTP y los contratos públicos de `spec.md` y
 * `plan.md`: no importan nada de la implementación de la 016b, que no existe cuando se escriben. Reutilizan las utilidades de la 016a (clases, personas, pagos y caja) y el escenario
 * de la 009b (A y B con sus usuarios, el plan, las clases grupales, la caja de hoy y la tabla de faltas), al que suman un segundo entrenador de A y uno de B.
 *
 * La clase de las pruebas de la ventana es la del martes 1/12/2026 de 19:00 a 20:00 de Lima (la última hora del día, que en UTC ya es el 2/12): sus instantes de borde son
 * `2026-12-01T23:59:59.999Z` (18:59:59.999), `2026-12-02T00:00:00.000Z` (19:00), `00:10:59.999Z` (19:10:59.999), `00:11:00.000Z` (19:11) y `01:00:00.000Z` (20:00).
 * Todas las lecturas filtran por `academia_id` y fijan el contexto de la academia: sirven con un dueño superusuario (CI) y con uno que no lo es (nube).
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas, acciones y constantes
// ---------------------------------------------------------------------------------------------------------------------

export const rutaAsistenciaDeClase = (id: string): string => `${RUTA_CLASES}/${id}/asistencia`;
export const RUTA_MIS_CLASES_PARTICULARES = '/api/mi-horario/clases-particulares';
export const RUTA_MI_HORARIO = '/api/mi-horario';
export const rutaMiAlumno = (alumnoId: string): string => `/api/mis-alumnos/${alumnoId}`;
export const rutaMiAsistenciaDeAlumno = (alumnoId: string, mes?: string): string =>
  `/api/mis-alumnos/${alumnoId}/asistencias${mes === undefined ? '' : `?mes=${mes}`}`;
export const ACCION_ASISTENCIA_PARTICULAR = 'ASISTENCIA_PARTICULAR_REGISTRADA';

/** La clase de las pruebas de la ventana: el martes 1/12/2026 de 19:00 a 20:00 de Lima. */
export const DIA_DE_LA_SESION = '2026-12-01';
export const HORA_DE_LA_SESION = '19:00';
/** El inicio de esa clase (19:00 de Lima = 00:00 UTC del 2/12). */
export const INICIO_DE_LA_SESION = enLima(DIA_DE_LA_SESION, HORA_DE_LA_SESION);
export const MOTIVO_POSTERIOR = 'La secretaria no estaba en la entrada';

const RUTAS_DE_LA_016B: readonly RegExp[] = [
  /^POST \/api\/clases-particulares\/:\w+\/asistencia$/,
  /^GET \/api\/clases-particulares\/por-registrar$/,
  /^GET \/api\/mi-horario\/clases-particulares$/,
];

/** Falla con un mensaje claro si la migración de la 016b no está aplicada (la columna `asistencias.clase_particular_id`). */
export async function exigirModeloDeAsistenciaParticular(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                     WHERE a.attrelid = 'public.asistencias'::regclass AND a.attname = 'clase_particular_id' AND NOT a.attisdropped) AS columna`,
  );
  if (!(rows[0] as { columna: boolean }).columna) {
    throw new Error(
      'Falta la funcionalidad de la 016b: la migración de la asistencia de las clases particulares (`asistencias.clase_particular_id`) no está aplicada.',
    );
  }
}

/**
 * Falla con un mensaje claro si la migración de la 016b no está aplicada o, con `app`, si alguna de las tres rutas nuevas no está registrada. Evita que una prueba pase por casualidad
 * con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global).
 */
export async function exigirFuncionalidadDe016b(app?: NestExpressApplication): Promise<void> {
  await exigirModeloDeAsistenciaParticular();
  if (app === undefined) return;
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_016B) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 016b: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

export interface Escenario016b extends EscenarioDeAsistencia {
  /** Un segundo entrenador activo de A (sin clases grupales). */
  entrenadorA2: UsuarioDePrueba;
  /** Un entrenador activo de B. */
  entrenadorB: UsuarioDePrueba;
}

/**
 * El escenario de la 009b (A y B con sus usuarios, el plan, las clases grupales de los lunes, martes, miércoles y viernes, la caja de hoy abierta y la tabla de faltas), la comprobación
 * de que la 016a y la 016b existen (tabla, columna y rutas) y un segundo entrenador de A y uno de B. El reloj queda en `AHORA_007` (miércoles 11/11/2026, 10:00 de Lima).
 */
export async function prepararEscenarioDe016b(ctx: AppCarnet): Promise<Escenario016b> {
  await exigirFuncionalidadDe016();
  await exigirFuncionalidadDe016b();
  const esc = await prepararEscenarioDe009b(ctx);
  await exigirFuncionalidadDe016(ctx.app);
  await exigirFuncionalidadDe016b(ctx.app);
  return {
    ...esc,
    entrenadorA2: await crearEntrenadorDePrueba(esc.e.A.id, { nombres: 'Rafael', apellidos: 'Montes' }),
    entrenadorB: await crearEntrenadorDePrueba(esc.e.B.id, { nombres: 'Sonia', apellidos: 'Paredes' }),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Clases con su asistencia sembradas (como dueño)
// ---------------------------------------------------------------------------------------------------------------------

/** Los tipos de columna de `asistencias` para armar un `INSERT` directo (las de la 009 y la de la 016b). */
const TIPO_DE_COLUMNA_DE_ASISTENCIA: Readonly<Record<string, string>> = {
  id: 'uuid',
  academia_id: 'uuid',
  alumno_id: 'uuid',
  matricula_id: 'uuid',
  clase_id: 'uuid',
  clase_particular_id: 'uuid',
  nivel: 'nivel_natacion',
  hora_inicio: 'time',
  fecha: 'date',
  llegada_en: 'timestamptz',
  registrado_en: 'timestamptz',
  metodo: 'metodo_asistencia',
  tipo: 'tipo_asistencia',
  estado_llegada: 'estado_llegada',
  registrado_por: 'uuid',
  registro_posterior: 'boolean',
  motivo: 'text',
  clave_idempotencia: 'uuid',
};

export type Columnas = Record<string, unknown>;
export type Paso = { sql: string; valores?: unknown[] };

/** El `INSERT` de una fila de `asistencias` con cualquier valor (también inválido). */
export function sqlInsertarAsistenciaDeClase(academiaId: string, columnas: Columnas): Paso {
  const todas: Columnas = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => {
    const tipo = TIPO_DE_COLUMNA_DE_ASISTENCIA[nombre];
    if (tipo === undefined) throw new Error(`Columna desconocida en la utilidad de pruebas de la 016b: ${nombre}`);
    return `$${i + 1}::${tipo}`;
  });
  return {
    sql: `INSERT INTO asistencias (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
    valores: Object.values(todas),
  };
}

/** Lo mínimo de una clase para armar su asistencia. */
export type ClaseParaAsistencia = Pick<ClaseSembrada, 'id' | 'academiaId' | 'alumnoId' | 'fecha' | 'horaInicio'>;

/**
 * Una fila de `asistencias` válida de una clase particular: `PARTICULAR`, `MANUAL`, sin matrícula ni clase grupal, con la llegada cinco minutos después del inicio (puntual), `registrado_en`
 * igual a la llegada y una clave nueva. `sobre` cambia o agrega columnas (`undefined` quita la columna).
 */
export function filaDeAsistenciaDeClase(clase: ClaseParaAsistencia, usuarioId: string, sobre: Columnas = {}): Columnas {
  const llegada = enLima(clase.fecha, sumarMinutos(clase.horaInicio, 5));
  return sinIndefinidos({
    id: randomUUID(),
    alumno_id: clase.alumnoId,
    matricula_id: null,
    clase_id: null,
    clase_particular_id: clase.id,
    fecha: clase.fecha,
    llegada_en: llegada,
    registrado_en: llegada,
    metodo: 'MANUAL',
    tipo: 'PARTICULAR',
    estado_llegada: 'PUNTUAL',
    registrado_por: usuarioId,
    registro_posterior: false,
    motivo: null,
    clave_idempotencia: randomUUID(),
    ...sobre,
  });
}

/** `HH:MM` más `minutos` (sin pasar de la medianoche), como `HH:MM:00.000`. */
function sumarMinutos(hora: string, minutos: number): string {
  const [h, m] = hora.split(':').map(Number) as [number, number];
  const total = h * 60 + m + minutos;
  const dos = (n: number): string => String(n).padStart(2, '0');
  return `${dos(Math.floor(total / 60))}:${dos(total % 60)}:00.000`;
}

/** El paso que pasa una clase a `REALIZADA`. */
export const pasoARealizada = (
  academiaId: string,
  claseId: string,
  instante: Date = enLima('2026-11-11', '10:00'),
): Paso => ({
  sql: `UPDATE clases_particulares SET estado = 'REALIZADA'::estado_clase_particular, actualizado_en = $3::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
  valores: [academiaId, claseId, instante.toISOString()],
});

export interface OpcionesDeClaseRealizada extends Omit<OpcionesDeClase, 'estado'> {
  /** Cuándo llegó (por defecto, cinco minutos después del inicio de la clase). */
  llegada?: Date;
  estadoLlegada?: 'PUNTUAL' | 'TARDE';
  /** Un registro posterior: con el `motivo` y `registro_posterior` verdadero. */
  motivo?: string;
  /** Quién la registró (por defecto, la secretaria de la academia). */
  registradoPor?: string;
  claveDeLaAsistencia?: string;
}

export interface ClaseRealizadaSembrada extends ClaseSembrada {
  asistenciaId: string;
}

/**
 * Siembra una clase `REALIZADA` con su asistencia: la clase nace `PAGADA` (con su pago confirmado y su ingreso en la caja abierta) y, en una transacción, recibe su asistencia y pasa a
 * `REALIZADA` (las restricciones diferidas se comprueban al confirmar).
 */
export async function sembrarClaseRealizada(
  esc: Pick<Escenario016b, 'e'> & { entrenadorB?: UsuarioDePrueba },
  opciones: OpcionesDeClaseRealizada = {},
): Promise<ClaseRealizadaSembrada> {
  const { llegada, estadoLlegada, motivo, registradoPor, claveDeLaAsistencia, ...deLaClase } = opciones;
  const clase = await sembrarClase(esc, { ...deLaClase, estado: 'PAGADA' });
  const usuarioId = registradoPor ?? (clase.academiaId === esc.e.A.id ? esc.e.secretariaA.id : esc.e.secretariaB.id);
  const fila = filaDeAsistenciaDeClase(clase, usuarioId, {
    ...(llegada === undefined ? {} : { llegada_en: llegada, registrado_en: llegada }),
    ...(estadoLlegada === undefined ? {} : { estado_llegada: estadoLlegada }),
    ...(motivo === undefined ? {} : { motivo, registro_posterior: true }),
    ...(claveDeLaAsistencia === undefined ? {} : { clave_idempotencia: claveDeLaAsistencia }),
  });
  await ejecutarTransaccion('propietario', { academiaId: clase.academiaId }, [
    sqlInsertarAsistenciaDeClase(clase.academiaId, fila),
    pasoARealizada(clase.academiaId, clase.id),
  ]);
  return { ...clase, estado: 'REALIZADA', asistenciaId: fila['id'] as string };
}

export interface FilaAsistenciaDeClase {
  id: string;
  alumno_id: string;
  matricula_id: string | null;
  clase_id: string | null;
  clase_particular_id: string | null;
  fecha: string;
  llegada_en: Date;
  registrado_en: Date;
  metodo: string;
  tipo: string;
  estado_llegada: string;
  registrado_por: string;
  registro_posterior: boolean;
  motivo: string | null;
  clave_idempotencia: string;
}

const COLUMNAS_ASISTENCIA = `id, alumno_id, matricula_id, clase_id, clase_particular_id, fecha::text AS fecha, llegada_en, registrado_en, metodo::text AS metodo, tipo::text AS tipo,
  estado_llegada::text AS estado_llegada, registrado_por, registro_posterior, motivo, clave_idempotencia`;

/** Todas las asistencias de la academia, de la más antigua a la más nueva (con la columna de la clase particular). */
export async function leerAsistenciasConClase(academiaId: string): Promise<FilaAsistenciaDeClase[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_ASISTENCIA} FROM asistencias WHERE academia_id = $1::uuid ORDER BY llegada_en, id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaAsistenciaDeClase[];
}

/** Las asistencias de clases particulares de la academia (las que llevan `clase_particular_id`). */
export async function leerAsistenciasDeClases(academiaId: string): Promise<FilaAsistenciaDeClase[]> {
  return (await leerAsistenciasConClase(academiaId)).filter((fila) => fila.clase_particular_id !== null);
}

export async function leerAsistenciaDeClase(academiaId: string, claseId: string): Promise<FilaAsistenciaDeClase[]> {
  return (await leerAsistenciasDeClases(academiaId)).filter((fila) => fila.clase_particular_id === claseId);
}

// ---------------------------------------------------------------------------------------------------------------------
// Personas con datos que el entrenador no puede ver
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesDePersonaConDatos {
  /** Un número para que los textos únicos de cada persona no se confundan. */
  n: number;
  nombres?: string;
  apellidos?: string;
  fechaNacimiento?: string;
  nivel?: string;
  estado?: PersonaSembrada['estado'];
  /** La ficha médica: sus tres textos del aviso (`alergias`, `enfermedades`, `medicamentos`) y el seguro. `null` = sin ficha médica. Por omisión, con los tres textos. */
  ficha?: {
    alergias?: string | null;
    enfermedades?: string | null;
    medicamentos?: string | null;
    seguro?: string | null;
  } | null;
  conApoderado?: boolean;
}

export interface PersonaConDatos extends PersonaSembrada {
  fechaNacimiento: string;
  /** Los textos únicos sembrados (teléfono, correo, dirección, ficha médica, contacto de emergencia y apoderado) que ninguna respuesta del entrenador puede traer. */
  textos: string[];
}

/** Una persona de la academia (un cliente por defecto) con textos únicos en el teléfono, el correo, la dirección, la ficha médica y el apoderado. Sembrada como dueño. */
export async function sembrarPersonaConDatos(
  academiaId: string,
  opciones: OpcionesDePersonaConDatos,
): Promise<PersonaConDatos> {
  const { n } = opciones;
  const dni = dniInventado();
  const nombres = opciones.nombres ?? `Persona${n}`;
  const apellidos = opciones.apellidos ?? `Apellido${n}Zq`;
  const estado = opciones.estado ?? 'CLIENTE';
  const fechaNacimiento = opciones.fechaNacimiento ?? '2000-01-15';
  const telefono = `TEL-PERSONA-UNICO-${n}`;
  const correo = `persona.unica${n}@ejemplo.invalid`;
  const direccion = `Jr. Direccion Unica ${n} Zq`;
  const id = await crearAlumnoSolo(academiaId, {
    dni,
    nombres,
    apellidos,
    estado,
    nivel: opciones.nivel ?? 'BASICO',
    fecha_nacimiento: fechaNacimiento,
    telefono,
    correo,
    direccion,
  });
  const textos = [telefono, correo, direccion];
  const ficha =
    opciones.ficha === undefined
      ? {
          alergias: `ALERGIA-UNICA-${n}`,
          enfermedades: `ENFERMEDAD-UNICA-${n}`,
          medicamentos: `MEDICAMENTO-UNICO-${n}`,
        }
      : opciones.ficha;
  if (ficha !== null) {
    const seguro = ficha.seguro === undefined ? `SEGURO-UNICO-${n}` : ficha.seguro;
    await insertarFila('propietario', 'fichas_medicas', academiaId, {
      ...(await filaValida('fichas_medicas', { alumnoId: id })),
      contacto_emergencia_nombre: `CONTACTO-EMERGENCIA-UNICO-${n}`,
      contacto_emergencia_telefono: `TEL-EMERGENCIA-UNICO-${n}`,
      alergias: ficha.alergias ?? null,
      enfermedades: ficha.enfermedades ?? null,
      medicamentos: ficha.medicamentos ?? null,
      seguro,
    });
    textos.push(
      `CONTACTO-EMERGENCIA-UNICO-${n}`,
      `TEL-EMERGENCIA-UNICO-${n}`,
      ...[ficha.alergias, ficha.enfermedades, ficha.medicamentos, seguro].filter(
        (t): t is string => typeof t === 'string' && t.trim() !== '',
      ),
    );
  }
  if (opciones.conApoderado) {
    const apoderado = {
      nombres: `ApodNombre${n}Zq`,
      apellidos: `ApodApellido${n}Zq`,
      dni: dniInventado(),
      telefono: `TEL-APODERADO-UNICO-${n}`,
    };
    await insertarFila('propietario', 'apoderados', academiaId, {
      ...(await filaValida('apoderados', { alumnoId: id })),
      ...apoderado,
    });
    textos.push(...Object.values(apoderado));
  }
  return { id, academiaId, dni, nombres, apellidos, estado, fechaNacimiento, textos };
}

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones y respuestas
// ---------------------------------------------------------------------------------------------------------------------

type Cliente = Pick<AppCarnet, 'http'>;

/** Un cuerpo válido de `registrarAsistenciaParticularSchema` con una clave nueva; `sobre` cambia o agrega campos (`undefined` quita el campo). */
export const cuerpoAsistenciaParticular = (sobre: Objeto = {}): Objeto =>
  sinIndefinidos({ claveIdempotencia: randomUUID(), ...sobre });

export const registrarAsistenciaApi = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown = cuerpoAsistenciaParticular(),
): Promise<RespuestaApi> => ctx.http.post(rutaAsistenciaDeClase(id), cuerpo, { cookie });

export const misClasesParticularesApi = (
  ctx: Cliente,
  cookie: string | undefined,
  consulta = '',
): Promise<RespuestaApi> => ctx.http.get(`${RUTA_MIS_CLASES_PARTICULARES}${consulta}`, { cookie });

/** Las claves de la respuesta 201 o 200 del registro, ordenadas. */
export const CLAVES_DEL_REGISTRO = ['asistencia', 'claseParticular'];
/** Las claves de `asistencia` en esa respuesta, ordenadas. */
export const CLAVES_DE_LA_ASISTENCIA_PARTICULAR = ['estadoLlegada', 'fecha', 'horaLlegada', 'registroPosterior'];

export interface AsistenciaParticularApi {
  fecha: string;
  horaLlegada: string;
  estadoLlegada: 'PUNTUAL' | 'TARDE';
  registroPosterior: boolean;
}

/** La `asistencia` de una respuesta `{ claseParticular, asistencia }` (falla con el cuerpo recibido si no viene). */
export function asistenciaDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): AsistenciaParticularApi {
  const asistencia = respuesta.body?.['asistencia'];
  expect(
    asistencia,
    `la respuesta (HTTP ${respuesta.status}) no trae "asistencia": ${respuesta.texto.slice(0, 400)}`,
  ).toBeTruthy();
  return asistencia as AsistenciaParticularApi;
}

/** Las claves de `GET /api/mi-horario/clases-particulares`, de cada clase y de cada persona, ordenadas. */
export const CLAVES_DE_MIS_CLASES = ['clasesParticulares', 'hoy'];
export const CLAVES_DE_MI_CLASE = ['alumno', 'estado', 'fecha', 'horaFin', 'horaInicio', 'id'];
export const CLAVES_DE_LA_PERSONA_DE_MI_CLASE = ['apellidos', 'avisoMedico', 'edad', 'nivel', 'nombres'];

export interface MiClaseParticularApi {
  id: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  estado: string;
  alumno: { nombres: string; apellidos: string; edad: number; nivel: string; avisoMedico: boolean };
}

export interface MisClasesParticularesApi {
  hoy: string;
  clasesParticulares: MiClaseParticularApi[];
}

/** El cuerpo de una respuesta 200 de «mis clases particulares» (falla con el estado y el cuerpo recibidos si no lo es). */
export function misClasesDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): MisClasesParticularesApi {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as MisClasesParticularesApi;
}
