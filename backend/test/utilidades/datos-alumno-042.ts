// spec: 042-edicion-datos-alumno (pruebas protegidas)
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type request from 'supertest';
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from './datos';
import {
  type AppInscripciones,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  type EscenarioInscripcion,
  exigirTablasDeInscripcion,
  filaValida,
  insertarFila,
  type OpcionesAppInscripciones,
} from './inscripciones';
import {
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  dniInventado,
  pedir,
  type RolUsuario,
  rutasRegistradas,
  type UsuarioDePrueba,
} from './usuarios';

/**
 * Utilidades compartidas de las pruebas protegidas de la 042 (edición de los datos del alumno). Solo usan SQL, HTTP y los contratos públicos.
 * No crean clases de horario: la matrícula que siembran va sin ellas.
 *
 * ESCENARIO Y APLICACIÓN
 *   AHORA_042: Date (11/11/2026 10:00 de Lima) · HOY_042 = '2026-11-11' · FECHA_DE_MAYOR · FECHA_DE_MENOR · CLAVE_ELEGIDA
 *   crearEscenario042(): Promise<EscenarioInscripcion>          vacía la base; academias A y B, AD, S, entrenador, alumno, superadmin y plan
 *                                                               (crearEscenarioDePagos() de escenario-pagos.ts también sirve: lo extiende)
 *   crearApp042(opciones?: OpcionesAppInscripciones): Promise<AppInscripciones>      { app, reloj, http }, reloj en AHORA_042, sin límites
 *   cookie042(usuario: {id, academiaId, rol}, ahora = AHORA_042): string             sesión firmada de cualquier usuario (o de `x.cuenta`)
 *
 * SEMBRAR UN ALUMNO COMPLETO (alumno, cuenta, ficha, apoderado si toca, solicitud, matrícula y consentimientos)
 *   sembrarAlumno042(e, opciones?: OpcionesAlumno042): Promise<AlumnoSembrado042>
 *     academia: 'A' | 'B' · dni · nombres · apellidos · fechaNacimiento · estado ('ALUMNO_ACTIVO' por defecto) · menor (fecha y apoderado de menor)
 *     apoderado (por defecto = menor) · sinFicha · sinDatosOpcionales (correo, dirección y grado en null) · usoDeImagen (por defecto true)
 *     cuenta: 'lista' (clave CLAVE_ELEGIDA) | 'inicial' (clave = DNI, cambio pendiente) | 'ninguna' · clave (de la cuenta 'lista')
 *     solicitud: 'ninguna' (sin solicitud, matrícula ni consentimientos) · plan (por defecto, el de la academia)
 *   Variantes: menor `{ menor: true }`; mayor `{}`; sin ficha `{ sinFicha: true }`; vencido `{ estado: 'ALUMNO_VENCIDO' }`;
 *     inactivo `{ estado: 'INACTIVO' }`; contraseña inicial `{ cuenta: 'inicial' }`; CLIENTE `{ estado: 'CLIENTE' }` (sin cuenta ni QR, solicitud
 *     pendiente); CLIENTE sin solicitud `{ estado: 'CLIENTE', solicitud: 'ninguna' }`.
 *   AlumnoSembrado042: { academiaId, id, dni, estado, datos: { alumno, fichaMedica, apoderado } (en la forma del GET), cuenta: UsuarioDePrueba|null,
 *     qrToken, solicitudId, matriculaId, codigo, tokenSeguimiento }
 *   respuestaEsperada(x, hoy = HOY_042): el cuerpo del GET de un alumno recién sembrado, sin `version`
 *
 * LEER Y ESCRIBIR POR HTTP (todas fallan con «Falta la funcionalidad de la 042» si las dos rutas no están registradas)
 *   rutaDatos(alumnoId): string · exigirRutasDeDatos(app): void
 *   pedirDatos(app, alumnoId, cookie?): request.Test                                 GET  /api/alumnos/{id}/datos
 *   enviarDatos(app, alumnoId, cuerpo, cookie?): request.Test                        PUT  /api/alumnos/{id}/datos
 *   leerDatos(app, alumnoId, cookie): Promise<DatosLeidos042>                        GET que exige 200
 *   cuerpoDesde(leidos, cambios?: CambiosDelCuerpo042): CuerpoDeEdicion042           el PUT completo a partir de la lectura, con cambios parciales
 *     cambios: { version?, alumno?: parcial, fichaMedica?: parcial, apoderado?: parcial | null, confirmacionDelApoderado?: { version } }
 *   cuerpoValido(cambios?): CuerpoDeEdicion042                                       un cuerpo bien formado sin leer antes (rechazos)
 *   editarDatos(app, alumnoId, cookie, cambios): Promise<Response>                   leerDatos + cuerpoDesde + enviarDatos
 *   cargarContratos042(): Promise<{ datosDelAlumnoSchema, editarDatosAlumnoSchema }>
 *
 * COMPROBAR QUE NADA CAMBIÓ
 *   fotoDeDatos(academiaId): Promise<Record<TablaDeLaFoto, string[]>>   cada fila en JSON con su `xmin`: detecta también reescribir lo mismo
 *     (usuarios, alumnos, fichas_medicas, apoderados, consentimientos, solicitudes_inscripcion, matriculas, pagos, asistencias, auditoria y
 *     cambios_datos_alumno, vacía mientras la tabla no exista)
 *   filasDelAlumno(academiaId, alumnoId): Promise<{ alumno, ficha, apoderado, cuenta }>   cada una con `xmin`, o `undefined`
 *   auditoriaDeEdiciones(academiaId): Promise<FilaAuditoria[]>                              acción ALUMNO_DATOS_EDITADOS
 */

export const AHORA_042 = AHORA_PRUEBAS;
export const HOY_042 = '2026-11-11';
export const FECHA_DE_MAYOR = '1995-05-20';
export const FECHA_DE_MENOR = '2014-03-10';
export const CLAVE_ELEGIDA = 'Clave-Elegida-2026';
export const ACCION_DATOS_EDITADOS = 'ALUMNO_DATOS_EDITADOS';

export type EstadoDeAlumno042 = 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO' | 'CLIENTE';

export interface DatosPersonales042 {
  dni: string;
  nombres: string;
  apellidos: string;
  fechaNacimiento: string;
  telefono: string;
  correo: string | null;
  direccion: string | null;
  gradoColegio: string | null;
}
export interface FichaMedica042 {
  tipoSangre: string | null;
  enfermedades: string | null;
  alergias: string | null;
  medicamentos: string | null;
  seguro: string | null;
  contactoEmergencia: { nombre: string; telefono: string } | null;
}
export interface Apoderado042 {
  nombres: string;
  apellidos: string;
  dni: string;
  telefono: string;
  parentesco: string;
  correo: string | null;
}
export interface DatosLeidos042 {
  hoy: string;
  version: string;
  alumno: DatosPersonales042 & { id: string; estado: string };
  fichaMedica: FichaMedica042;
  apoderado: Apoderado042 | null;
  cuenta: { debeCambiarClave: boolean } | null;
}
export interface CuerpoDeEdicion042 {
  version: string;
  alumno: DatosPersonales042;
  fichaMedica: FichaMedica042;
  apoderado: Apoderado042 | null;
  confirmacionDelApoderado?: { version: string };
}
export interface CambiosDelCuerpo042 {
  version?: string;
  alumno?: Partial<DatosPersonales042>;
  fichaMedica?: Partial<FichaMedica042>;
  apoderado?: Partial<Apoderado042> | null;
  confirmacionDelApoderado?: { version: string };
}

export interface OpcionesAlumno042 {
  academia?: 'A' | 'B';
  dni?: string;
  nombres?: string;
  apellidos?: string;
  fechaNacimiento?: string;
  estado?: EstadoDeAlumno042;
  menor?: boolean;
  apoderado?: boolean;
  sinFicha?: boolean;
  sinDatosOpcionales?: boolean;
  usoDeImagen?: boolean;
  cuenta?: 'lista' | 'inicial' | 'ninguna';
  clave?: string;
  solicitud?: 'ninguna';
}

export interface AlumnoSembrado042 {
  academiaId: string;
  id: string;
  dni: string;
  estado: EstadoDeAlumno042;
  datos: { alumno: DatosPersonales042; fichaMedica: FichaMedica042; apoderado: Apoderado042 | null };
  cuenta: UsuarioDePrueba | null;
  qrToken: string | null;
  solicitudId: string | null;
  matriculaId: string | null;
  codigo: string | null;
  tokenSeguimiento: string | null;
}

export async function crearEscenario042(): Promise<EscenarioInscripcion> {
  await exigirTablasDeInscripcion();
  return crearEscenarioInscripcion();
}

export function crearApp042(opciones: OpcionesAppInscripciones = {}): Promise<AppInscripciones> {
  return crearAppInscripciones({ ahora: AHORA_042, ...opciones });
}

export function cookie042(
  usuario: { id: string; academiaId: string; rol: RolUsuario },
  ahora: Date = AHORA_042,
): string {
  return cookieDeUsuario(usuario, ahora);
}

const FICHA_VACIA: FichaMedica042 = {
  tipoSangre: null,
  enfermedades: null,
  alergias: null,
  medicamentos: null,
  seguro: null,
  contactoEmergencia: null,
};

const CODIGOS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const codigoNuevo = (): string => `AQ-${[...randomBytes(6)].map((b) => CODIGOS[b % 32]).join('')}`;

export async function sembrarAlumno042(
  e: EscenarioInscripcion,
  opciones: OpcionesAlumno042 = {},
): Promise<AlumnoSembrado042> {
  const enB = opciones.academia === 'B';
  const academiaId = enB ? e.B.id : e.A.id;
  const planId = enB ? e.planB.id : e.plan.id;
  const estado = opciones.estado ?? 'ALUMNO_ACTIVO';
  const esCliente = estado === 'CLIENTE';
  const menor = opciones.menor ?? false;
  const conApoderado = opciones.apoderado ?? menor;
  const id = randomUUID();
  const opcional = <T>(valor: T): T | null => (opciones.sinDatosOpcionales ? null : valor);
  const alumno: DatosPersonales042 = {
    dni: opciones.dni ?? dniInventado(),
    nombres: opciones.nombres ?? 'Valeria',
    apellidos: opciones.apellidos ?? 'Mendoza Salas',
    fechaNacimiento: opciones.fechaNacimiento ?? (menor ? FECHA_DE_MENOR : FECHA_DE_MAYOR),
    telefono: '987654321',
    correo: opcional('valeria.mendoza@ejemplo.test'),
    direccion: opcional('Av. Los Pinos 123'),
    gradoColegio: opcional(menor ? 'PRIMARIA_6' : 'UNIVERSIDAD'),
  };
  const fichaMedica: FichaMedica042 = opciones.sinFicha
    ? { ...FICHA_VACIA }
    : {
        tipoSangre: 'O_POSITIVO',
        enfermedades: 'Asma leve',
        alergias: 'Penicilina',
        medicamentos: 'Salbutamol',
        seguro: 'Seguro Inventado',
        contactoEmergencia: { nombre: 'Carmen Salas Rojas', telefono: '912345678' },
      };
  const apoderado: Apoderado042 | null = conApoderado
    ? {
        nombres: 'Carmen',
        apellidos: 'Salas Rojas',
        dni: dniInventado(),
        telefono: '955123456',
        parentesco: 'MADRE',
        correo: 'carmen.salas@ejemplo.test',
      }
    : null;

  const tipoDeCuenta = opciones.cuenta ?? (esCliente ? 'ninguna' : 'lista');
  const cuenta =
    tipoDeCuenta === 'ninguna'
      ? null
      : await crearUsuarioDePrueba({
          academiaId,
          rol: 'ALUMNO',
          dni: alumno.dni,
          nombres: alumno.nombres,
          apellidos: alumno.apellidos,
          clave: tipoDeCuenta === 'inicial' ? alumno.dni : (opciones.clave ?? CLAVE_ELEGIDA),
          debeCambiarClave: tipoDeCuenta === 'inicial',
        });

  const qrToken = esCliente ? null : randomBytes(32).toString('base64url');
  const antes = new Date('2026-11-01T15:00:00.000Z');
  await ejecutarComo(
    'propietario',
    `INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, correo, direccion, grado_colegio, nivel, estado,
                          usuario_id, foto_clave, qr_token, qr_generado_en, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::date, $7, $8, $9, $10::grado_colegio, 'BASICO'::nivel_natacion, $11::estado_alumno,
             $12::uuid, $13, $14, $15::timestamptz, $16::timestamptz, $16::timestamptz)`,
    [
      id,
      academiaId,
      alumno.dni,
      alumno.nombres,
      alumno.apellidos,
      alumno.fechaNacimiento,
      alumno.telefono,
      alumno.correo,
      alumno.direccion,
      alumno.gradoColegio,
      estado,
      cuenta?.id ?? null,
      `academias/${academiaId}/alumnos/${id}/foto-${randomUUID()}.jpg`,
      qrToken,
      qrToken === null ? null : antes,
      antes,
    ],
    { academiaId },
  );
  if (!opciones.sinFicha) {
    await insertarFila('propietario', 'fichas_medicas', academiaId, {
      alumno_id: id,
      tipo_sangre: fichaMedica.tipoSangre,
      enfermedades: fichaMedica.enfermedades,
      alergias: fichaMedica.alergias,
      medicamentos: fichaMedica.medicamentos,
      seguro: fichaMedica.seguro,
      contacto_emergencia_nombre: fichaMedica.contactoEmergencia?.nombre ?? null,
      contacto_emergencia_telefono: fichaMedica.contactoEmergencia?.telefono ?? null,
      creado_en: antes,
      actualizado_en: antes,
    });
  }
  if (apoderado) {
    await insertarFila('propietario', 'apoderados', academiaId, {
      alumno_id: id,
      ...apoderado,
      creado_en: antes,
      actualizado_en: antes,
    });
  }

  let solicitudId: string | null = null;
  let matriculaId: string | null = null;
  let codigo: string | null = null;
  let tokenSeguimiento: string | null = null;
  if (opciones.solicitud !== 'ninguna') {
    solicitudId = randomUUID();
    matriculaId = randomUUID();
    codigo = codigoNuevo();
    tokenSeguimiento = randomBytes(32).toString('base64url');
    await insertarFila('propietario', 'solicitudes_inscripcion', academiaId, {
      id: solicitudId,
      alumno_id: id,
      codigo,
      token_hash: createHash('sha256').update(tokenSeguimiento).digest(),
      clave_idempotencia: randomUUID(),
      estado: esCliente ? 'PENDIENTE_PAGO' : 'CONFIRMADA',
      ip_origen: '198.51.100.9',
      creado_en: antes,
      actualizado_en: antes,
    });
    await insertarFila('propietario', 'matriculas', academiaId, {
      ...(await filaValida('matriculas', { alumnoId: id, planId })),
      id: matriculaId,
      solicitud_id: solicitudId,
      estado: esCliente ? 'RESERVADA' : 'VIGENTE',
      reserva_vence_en: esCliente ? new Date(AHORA_042.getTime() + 24 * 60 * 60 * 1000) : null,
    });
    const tipos = ['DATOS_PERSONALES', 'DESLINDE', ...((opciones.usoDeImagen ?? true) ? ['IMAGEN'] : [])];
    for (const tipo of tipos) {
      await insertarFila('propietario', 'consentimientos', academiaId, {
        ...(await filaValida('consentimientos', { alumnoId: id, solicitudId })),
        tipo,
        otorgado_por: menor ? 'APODERADO' : 'TITULAR',
        aceptado_en: antes,
      });
    }
  }
  return {
    academiaId,
    id,
    dni: alumno.dni,
    estado,
    datos: { alumno, fichaMedica, apoderado },
    cuenta,
    qrToken,
    solicitudId,
    matriculaId,
    codigo,
    tokenSeguimiento,
  };
}

export function respuestaEsperada(x: AlumnoSembrado042, hoy: string = HOY_042): Omit<DatosLeidos042, 'version'> {
  return {
    hoy,
    alumno: { id: x.id, estado: x.estado, ...x.datos.alumno },
    fichaMedica: x.datos.fichaMedica,
    apoderado: x.datos.apoderado,
    cuenta: x.cuenta ? { debeCambiarClave: x.cuenta.dni === x.cuenta.clave } : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------------------------------------

export const rutaDatos = (alumnoId: string): string => `/api/alumnos/${alumnoId}/datos`;

/** Sin esto, una ruta inexistente daría 401 o 404 «por casualidad» y algunas pruebas pasarían sin la funcionalidad. */
export function exigirRutasDeDatos(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of [/^GET \/api\/alumnos\/:\w+\/datos$/, /^PUT \/api\/alumnos\/:\w+\/datos$/]) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 042: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

export function pedirDatos(app: NestExpressApplication, alumnoId: string, cookie?: string): request.Test {
  exigirRutasDeDatos(app);
  return pedir(app, 'get', rutaDatos(alumnoId), { cookie });
}

export function enviarDatos(
  app: NestExpressApplication,
  alumnoId: string,
  cuerpo: unknown,
  cookie?: string,
): request.Test {
  exigirRutasDeDatos(app);
  return pedir(app, 'put', rutaDatos(alumnoId), { cookie, cuerpo });
}

export async function leerDatos(
  app: NestExpressApplication,
  alumnoId: string,
  cookie: string,
): Promise<DatosLeidos042> {
  const respuesta = await pedirDatos(app, alumnoId, cookie);
  expect(respuesta.status, `GET datos: ${JSON.stringify(respuesta.body)}`).toBe(200);
  return respuesta.body as DatosLeidos042;
}

export function cuerpoDesde(leidos: DatosLeidos042, cambios: CambiosDelCuerpo042 = {}): CuerpoDeEdicion042 {
  const a = leidos.alumno;
  const apoderado =
    cambios.apoderado === undefined
      ? leidos.apoderado
      : cambios.apoderado === null
        ? null
        : ({ ...(leidos.apoderado ?? {}), ...cambios.apoderado } as Apoderado042);
  return {
    version: cambios.version ?? leidos.version,
    alumno: {
      dni: a.dni,
      nombres: a.nombres,
      apellidos: a.apellidos,
      fechaNacimiento: a.fechaNacimiento,
      telefono: a.telefono,
      correo: a.correo,
      direccion: a.direccion,
      gradoColegio: a.gradoColegio,
      ...cambios.alumno,
    },
    fichaMedica: { ...leidos.fichaMedica, ...cambios.fichaMedica },
    apoderado,
    ...(cambios.confirmacionDelApoderado ? { confirmacionDelApoderado: cambios.confirmacionDelApoderado } : {}),
  };
}

export function cuerpoValido(cambios: CambiosDelCuerpo042 = {}): CuerpoDeEdicion042 {
  return cuerpoDesde(
    {
      hoy: HOY_042,
      version: '0'.repeat(64),
      alumno: {
        id: randomUUID(),
        estado: 'ALUMNO_ACTIVO',
        dni: dniInventado(),
        nombres: 'Valeria',
        apellidos: 'Mendoza Salas',
        fechaNacimiento: FECHA_DE_MAYOR,
        telefono: '987654321',
        correo: null,
        direccion: null,
        gradoColegio: null,
      },
      fichaMedica: { ...FICHA_VACIA },
      apoderado: null,
      cuenta: null,
    },
    cambios,
  );
}

export async function editarDatos(
  app: NestExpressApplication,
  alumnoId: string,
  cookie: string,
  cambios: CambiosDelCuerpo042,
): Promise<request.Response> {
  const leidos = await leerDatos(app, alumnoId, cookie);
  return enviarDatos(app, alumnoId, cuerpoDesde(leidos, cambios), cookie);
}

export interface EsquemaPublico {
  safeParse(valor: unknown): { success: boolean; error?: unknown };
}

export async function cargarContratos042(): Promise<{
  datosDelAlumnoSchema: EsquemaPublico;
  editarDatosAlumnoSchema: EsquemaPublico;
}> {
  const modulo = (await import('@aquagestion/contratos')) as Record<string, unknown>;
  for (const nombre of ['datosDelAlumnoSchema', 'editarDatosAlumnoSchema']) {
    if (modulo[nombre] === undefined) {
      throw new Error(`Falta la funcionalidad de la 042: @aquagestion/contratos no exporta ${nombre}.`);
    }
  }
  return modulo as unknown as { datosDelAlumnoSchema: EsquemaPublico; editarDatosAlumnoSchema: EsquemaPublico };
}

// ---------------------------------------------------------------------------------------------------------------------
// Fotos de las filas
// ---------------------------------------------------------------------------------------------------------------------

export const TABLAS_DE_LA_FOTO = [
  'usuarios',
  'alumnos',
  'fichas_medicas',
  'apoderados',
  'consentimientos',
  'solicitudes_inscripcion',
  'matriculas',
  'pagos',
  'asistencias',
  'auditoria',
  'cambios_datos_alumno',
] as const;
export type TablaDeLaFoto = (typeof TABLAS_DE_LA_FOTO)[number];

async function filasCrudas(academiaId: string, tabla: string, filtro = '', parametros: unknown[] = []) {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT t.xmin::text AS xmin, pg_catalog.to_jsonb(t) AS fila FROM public.${tabla} t
      WHERE t.academia_id = $1::uuid ${filtro} ORDER BY pg_catalog.to_jsonb(t)::text`,
    [academiaId, ...parametros],
    { academiaId },
  );
  return (rows as { xmin: string; fila: Record<string, unknown> }[]).map((r) => ({ ...r.fila, xmin: r.xmin }));
}

export async function fotoDeDatos(academiaId: string): Promise<Record<TablaDeLaFoto, string[]>> {
  const foto = {} as Record<TablaDeLaFoto, string[]>;
  for (const tabla of TABLAS_DE_LA_FOTO) {
    const { rows } = await ejecutarComo('propietario', 'SELECT pg_catalog.to_regclass($1) IS NOT NULL AS existe', [
      `public.${tabla}`,
    ]);
    foto[tabla] = (rows[0] as { existe: boolean }).existe
      ? (await filasCrudas(academiaId, tabla)).map((fila) => JSON.stringify(fila))
      : [];
  }
  return foto;
}

export type FilaConXmin = Record<string, unknown> & { xmin: string };

export async function filasDelAlumno(
  academiaId: string,
  alumnoId: string,
): Promise<{
  alumno: FilaConXmin | undefined;
  ficha: FilaConXmin | undefined;
  apoderado: FilaConXmin | undefined;
  cuenta: FilaConXmin | undefined;
}> {
  const [alumno] = await filasCrudas(academiaId, 'alumnos', 'AND t.id = $2::uuid', [alumnoId]);
  const [ficha] = await filasCrudas(academiaId, 'fichas_medicas', 'AND t.alumno_id = $2::uuid', [alumnoId]);
  const [apoderado] = await filasCrudas(academiaId, 'apoderados', 'AND t.alumno_id = $2::uuid', [alumnoId]);
  const usuarioId = (alumno as Record<string, unknown> | undefined)?.['usuario_id'] as string | null | undefined;
  const [cuenta] = usuarioId ? await filasCrudas(academiaId, 'usuarios', 'AND t.id = $2::uuid', [usuarioId]) : [];
  return { alumno, ficha, apoderado, cuenta };
}

export function auditoriaDeEdiciones(academiaId: string): Promise<FilaAuditoria[]> {
  return leerAuditoriaDeAcademia(academiaId, ACCION_DATOS_EDITADOS);
}
