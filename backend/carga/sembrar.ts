// El punto de entrada es el lanzador (`npm run carga:preparar` o `carga:correr`), que aplica antes las guardas de seguridad de la carga
// (base `*_carga`, confirmación, NODE_ENV, sin datos ajenos): no se ejecuta este archivo directamente.
// Siembra de la base de carga (spec 026, criterios 11 a 16, 19 y 21; DT-2 y DT-3). Escribe por SQL, como el dueño, pero siempre con el contexto de la
// academia de cada fila (`enAcademia`) y el de la plataforma para crear las academias (`enPlataforma`), con la seguridad por fila, las
// restricciones y los disparadores activos: nada de `session_replication_role`, `DISABLE TRIGGER` ni `NO FORCE ROW LEVEL SECURITY`.
// Toda fila cumple los CHECK y las llaves de la base, así que los datos se escriben en el orden de la vida real (por ejemplo, los movimientos de
// la caja mientras está abierta y solo después el cierre; las clases de una matrícula antes de finalizarla).
// Con una clave aleatoria y un solo hash argon2 para todas las cuentas inventadas (DT-3).
// Uso: tsx backend/carga/sembrar.ts [--semilla N] [--ahora ISO] [--academias N] [--alumnos N] [--meses-historia N] [--mes-anterior-abierto] [--estado carpeta]
import { contenidoQr, DENOMINACIONES, type Desglose } from '@aquagestion/contratos';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { crearClienteDelDueno, enAcademia, enPlataforma } from '../src/cli/conexion';
import { Decimal } from '../src/infraestructura/prisma';
import type { ClienteTransaccion } from '../src/infraestructura/prisma';
import { hashearClave } from '../src/infraestructura/seguridad/claves';
import { calcularDiferencia, calcularResumen } from '../src/modulos/caja/dominio/esperado';
import { ErrorDeEntornoDeCarga, leerEntornoDeCarga } from './entorno-carga';
import {
  ACADEMIAS_POR_DEFECTO,
  ALUMNOS_POR_DEFECTO,
  type AcademiaGenerada,
  type AlumnoGenerado,
  clasesDelMes,
  claveDeClase,
  diaDeCobro,
  ErrorDeCapacidad,
  entero,
  generarSiembra,
  multimediaVencidaDeLaAcademia,
  type MesDelCalendario,
  MESES_DE_HISTORIA_POR_DEFECTO,
  PLANES,
  problemasDeParametros,
  rngDe,
  SEMILLA_POR_DEFECTO,
  sumarMeses,
  textoDeFecha,
  TOLERANCIA_DE_PUNTUALIDAD_MINUTOS,
  type ParametrosDeSiembra,
  type SiembraGenerada,
} from './generador';

type Tx = ClienteTransaccion;

/** Quién recibe el efectivo en los cierres de la carga (spec 040, criterio 28): nombres inventados, sin usar el generador aleatorio. */
const RECEPTORES_DE_CARGA = ['Carmen Salazar', 'Jorge Paredes', 'Milagros Rojas'] as const;

/** Las monedas y billetes de un monto múltiplo de S/ 0.10, con los más grandes primero. */
function desgloseDeCarga(monto: Decimal): Desglose {
  let restante = BigInt(monto.times(100).toFixed(0));
  const cantidades = [...DENOMINACIONES].reverse().map(({ clave, centimos }) => {
    const cantidad = restante / BigInt(centimos);
    restante -= cantidad * BigInt(centimos);
    return [clave, Number(cantidad)] as const;
  });
  return Object.fromEntries(cantidades) as Desglose;
}

/** Cuántas filas lleva como mucho cada transacción de asistencias o faltas: cada una tiene que terminar dentro del límite de 5 s de Prisma. */
const FILAS_POR_TRANSACCION = 1500;

export const VERSION_DEL_MANIFIESTO = 1;

// ---------------------------------------------------------------------------------------------------------------------------------
// Lo que la siembra deja para k6 y para la verificación
// ---------------------------------------------------------------------------------------------------------------------------------

export interface AlumnoDelManifiesto {
  readonly id: string;
  readonly dni: string;
  readonly apellidos: string;
  readonly nombres: string;
  /** El contenido del QR tal como lo lee la cámara (`AQ1:` y el token). */
  readonly qr: string;
  readonly nivel: string;
  readonly clases: readonly string[];
  readonly enFranjaPico: boolean;
  readonly mensualidad: 'VIGENTE' | 'VENCIDA' | 'EN_VERIFICACION';
  readonly debeCambiarClave: boolean;
}

export interface CuentaDelManifiesto {
  readonly dni: string;
  readonly rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR';
}

export interface AcademiaDelManifiesto {
  readonly nombreCorto: string;
  readonly id: string;
  readonly apellidosMaternos: readonly string[];
  readonly cuentas: readonly CuentaDelManifiesto[];
  readonly alumnos: readonly AlumnoDelManifiesto[];
  /** El DNI del entrenador de cada clase (id de la clase → DNI), para que k6 sepa qué entrenador sube la multimedia de qué alumno (026b). */
  readonly entrenadorDeClase: Readonly<Record<string, string>>;
}

export interface Manifiesto {
  readonly version: number;
  readonly generadoEn: string;
  readonly semilla: number;
  readonly ahora: string;
  readonly hoy: string;
  readonly mesesDeHistoria: number;
  readonly franjaPico: { readonly diaSemana: number; readonly hora: number; readonly fecha: string } | null;
  /** La clave de todas las cuentas sembradas: al azar en cada siembra, solo vive aquí (criterio 7). */
  readonly claveDeCarga: string;
  /** `true` si la siembra dejó las matrículas del mes anterior sin finalizar (`--mes-anterior-abierto`, 026b: para medir el cierre de mes). */
  readonly mesAnteriorAbierto: boolean;
  /** La fecha (Lima) de la última corrida que escaneó QR sobre esta siembra; `null` si ninguna (casos límite de `--sin-sembrar`). */
  readonly ultimaCorridaConQr: string | null;
  readonly academias: readonly AcademiaDelManifiesto[];
}

export interface Resumen {
  readonly version: number;
  /** Las filas que la siembra escribió: academia (nombre corto) → tabla → cantidad. */
  readonly tablas: Record<string, Record<string, number>>;
  readonly pasos: readonly { readonly paso: string; readonly segundos: number }[];
}

export interface ResultadoDeSiembra {
  readonly manifiesto: Manifiesto;
  readonly resumen: Resumen;
}

export const NOMBRE_DEL_MANIFIESTO = 'manifiesto.json';
export const NOMBRE_DEL_RESUMEN = 'resumen.json';

// ---------------------------------------------------------------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------------------------------------------------------------

function porLotes<T>(lista: readonly T[], tamano: number): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < lista.length; i += tamano) lotes.push(lista.slice(i, i + tamano));
  return lotes;
}

function sumarDias(fecha: string, dias: number): string {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  const f = new Date(Date.UTC(anio, mes - 1, dia + dias));
  return textoDeFecha(f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate());
}

function esDomingo(fecha: string): boolean {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() === 0;
}

function fechasHabiles(desde: string, hasta: string): string[] {
  const fechas: string[] = [];
  for (let fecha = desde; fecha <= hasta; fecha = sumarDias(fecha, 1)) {
    if (!esDomingo(fecha)) fechas.push(fecha);
  }
  return fechas;
}

function primerDia(mes: MesDelCalendario): string {
  return textoDeFecha(mes.anio, mes.mes, 1);
}

function ultimoDia(mes: MesDelCalendario): string {
  return textoDeFecha(mes.anio, mes.mes, new Date(Date.UTC(mes.anio, mes.mes, 0)).getUTCDate());
}

function horaTexto(hora: number): string {
  return `${String(hora).padStart(2, '0')}:00:00`;
}

/** Un token de QR de 32 bytes del generador con semilla, en base64url (43 caracteres, criterio 19 y plan). */
function tokenDeQr(semilla: number, indiceDeAcademia: number, indiceDeAlumno: number): string {
  const rng = rngDe(semilla, 'qr', indiceDeAcademia, indiceDeAlumno);
  return Buffer.from(Array.from({ length: 32 }, () => Math.floor(rng() * 256))).toString('base64url');
}

class Cuenta {
  readonly tablas: Record<string, Record<string, number>> = {};
  sumar(academia: string, tabla: string, filas: number): void {
    const propia = (this.tablas[academia] ??= {});
    propia[tabla] = (propia[tabla] ?? 0) + filas;
  }
}

class Cronometro {
  readonly pasos: { paso: string; segundos: number }[] = [];
  constructor(private readonly registrar: (texto: string) => void) {}
  async medir<T>(paso: string, trabajo: () => Promise<T>): Promise<T> {
    const inicio = performance.now();
    try {
      return await trabajo();
    } finally {
      const segundos = Math.round((performance.now() - inicio) / 10) / 100;
      this.pasos.push({ paso, segundos });
      this.registrar(`  ${paso}: ${segundos.toFixed(2)} s`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Escritura de una academia
// ---------------------------------------------------------------------------------------------------------------------------------

interface Contexto {
  readonly cliente: ReturnType<typeof crearClienteDelDueno>;
  readonly siembra: SiembraGenerada;
  readonly claveHash: string;
  readonly claveDeCarga: string;
  readonly ahoraIso: string;
  readonly cuenta: Cuenta;
  readonly cronometro: Cronometro;
  /** Deja `VIGENTE` las matrículas del mes anterior (el cierre de mes las finaliza). */
  readonly mesAnteriorAbierto: boolean;
}

interface MatriculaEscrita {
  readonly id: string;
  readonly alumno: AlumnoGenerado;
  readonly mes: MesDelCalendario;
}

interface PagoPorEscribir {
  readonly id: string;
  readonly alumnoId: string;
  readonly matriculaId: string;
  readonly fecha: string;
  readonly minutoDeRegistro: number;
  readonly minutoDeVerificacion: number;
  readonly metodo: 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA';
  readonly monto: string;
  readonly numeroDeOperacion: string;
  readonly registradoPor: string;
  readonly ticket: number;
  readonly claveDeIdempotencia: string;
}

interface EgresoPorEscribir {
  readonly id: string;
  readonly fecha: string;
  readonly minuto: number;
  readonly monto: string;
  readonly descripcion: string;
  readonly registradoPor: string;
}

const DESCRIPCIONES_DE_EGRESO = [
  'Útiles de limpieza',
  'Cloro y reactivos',
  'Pasaje del entrenador',
  'Fotocopias',
  'Botiquín',
];

async function sembrarAcademia(
  contexto: Contexto,
  academia: AcademiaGenerada,
  academiaId: string,
): Promise<AcademiaDelManifiesto> {
  const { cliente, siembra, claveHash, ahoraIso, cuenta, cronometro, mesAnteriorAbierto } = contexto;
  const { semilla } = siembra.parametros;
  const nombre = academia.nombreCorto;
  const etiqueta = (paso: string) => `${nombre} · ${paso}`;
  const escribir = <T>(trabajo: (tx: Tx) => Promise<T>) => enAcademia(cliente, academiaId, trabajo);
  const mesActual = siembra.mesActual;
  const mesesDeHistoria = siembra.parametros.mesesDeHistoria;
  const hoy = siembra.hoy;
  const ayer = sumarDias(hoy, -1);
  // Las cajas arrancan el primer día del mes más antiguo (al menos el mes anterior, para los cobros de fin de mes).
  const inicioDeCajas = primerDia(sumarMeses(mesActual, -Math.max(mesesDeHistoria, 1)));

  // --- Usuarios: el personal y la cuenta de cada alumno ---------------------------------------------------------------------------
  const idAdmin = randomUUID();
  const idsSecretarias = academia.personal.secretarias.map(() => randomUUID());
  const idsEntrenadores = academia.personal.entrenadores.map(() => randomUUID());
  const idsUsuariosAlumnos = academia.alumnos.map(() => randomUUID());
  await cronometro.medir(etiqueta('usuarios'), async () => {
    const filas = [
      { id: idAdmin, persona: academia.personal.admin, rol: 'ADMIN', debe: false },
      ...academia.personal.secretarias.map((persona, i) => ({
        id: idsSecretarias[i] as string,
        persona,
        rol: 'SECRETARIA',
        debe: false,
      })),
      ...academia.personal.entrenadores.map((persona, i) => ({
        id: idsEntrenadores[i] as string,
        persona,
        rol: 'ENTRENADOR',
        debe: false,
      })),
      ...academia.alumnos.map((alumno, i) => ({
        id: idsUsuariosAlumnos[i] as string,
        persona: alumno,
        rol: 'ALUMNO',
        debe: alumno.debeCambiarClave,
      })),
    ];
    for (const lote of porLotes(filas, 1000)) {
      const n = await escribir(
        (tx) =>
          tx.$executeRaw`
          INSERT INTO usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave, estado, version_token,
                                intentos_fallidos, creado_en, actualizado_en)
          SELECT u.id, ${academiaId}::uuid, u.dni, u.nombres, u.apellidos, u.rol::rol_usuario, ${claveHash}, u.debe, 'ACTIVO'::estado_usuario,
                 0, 0, ${ahoraIso}::timestamptz, ${ahoraIso}::timestamptz
            FROM unnest(${lote.map((f) => f.id)}::uuid[], ${lote.map((f) => f.persona.dni)}::text[], ${lote.map((f) => f.persona.nombres)}::text[],
                        ${lote.map((f) => f.persona.apellidos)}::text[], ${lote.map((f) => f.rol)}::text[], ${lote.map((f) => f.debe)}::boolean[])
                 AS u(id, dni, nombres, apellidos, rol, debe)`,
      );
      cuenta.sumar(nombre, 'usuarios', n);
    }
  });

  // --- Planes y clases ---------------------------------------------------------------------------------------------------------------
  const idsPlanes = PLANES.map(() => randomUUID());
  const idsClases = academia.clases.map(() => randomUUID());
  const idDeClase = new Map(
    academia.clases.map((clase, i) => [claveDeClase(clase.nivel, clase.diaSemana, clase.hora), idsClases[i] as string]),
  );
  await cronometro.medir(etiqueta('planes y clases'), async () => {
    const franjas = Array.from({ length: 12 }, (_, i) => horaTexto(8 + i));
    const n1 = await escribir(
      (tx) =>
        tx.$executeRaw`
        INSERT INTO planes (id, academia_id, nombre, veces_por_semana, clases_por_mes, duracion_minutos, precio, dias_permitidos,
                            franjas_permitidas, niveles_aplicables, activo, creado_en, actualizado_en)
        SELECT p.id, ${academiaId}::uuid, p.nombre, p.veces::smallint, p.clases::smallint, 60, p.precio::numeric(10,2),
               ARRAY[1,2,3,4,5,6]::smallint[], ${franjas}::time(0)[], ARRAY['BASICO','INTERMEDIO','AVANZADO']::text[]::nivel_natacion[], true,
               ${ahoraIso}::timestamptz, ${ahoraIso}::timestamptz
          FROM unnest(${idsPlanes}::uuid[], ${PLANES.map((p) => p.nombre)}::text[], ${PLANES.map((p) => p.vecesPorSemana)}::int[],
                      ${PLANES.map((p) => p.clasesPorMes)}::int[], ${PLANES.map((p) => p.precio)}::text[]) AS p(id, nombre, veces, clases, precio)`,
    );
    cuenta.sumar(nombre, 'planes', n1);
    for (const lote of porLotes(
      academia.clases.map((clase, i) => ({ clase, id: idsClases[i] as string })),
      1000,
    )) {
      const n2 = await escribir(
        (tx) =>
          tx.$executeRaw`
          INSERT INTO clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, activo, creado_en, actualizado_en)
          SELECT c.id, ${academiaId}::uuid, c.nivel::nivel_natacion, c.dia::smallint, c.inicio::time(0), c.fin::time(0), c.entrenador, true,
                 ${ahoraIso}::timestamptz, ${ahoraIso}::timestamptz
            FROM unnest(${lote.map((f) => f.id)}::uuid[], ${lote.map((f) => f.clase.nivel)}::text[], ${lote.map((f) => f.clase.diaSemana)}::int[],
                        ${lote.map((f) => horaTexto(f.clase.hora))}::text[], ${lote.map((f) => horaTexto(f.clase.hora + 1))}::text[],
                        ${lote.map((f) => idsEntrenadores[f.clase.entrenador] as string)}::uuid[])
                 AS c(id, nivel, dia, inicio, fin, entrenador)`,
      );
      cuenta.sumar(nombre, 'clases', n2);
    }
    const n3 = await escribir(
      (tx) =>
        tx.$executeRaw`
        INSERT INTO cupos_por_hora (academia_id, hora_inicio, cupo, actualizado_por, creado_en, actualizado_en)
        SELECT ${academiaId}::uuid, c.hora::time(0), c.cupo::smallint, ${idAdmin}::uuid, ${ahoraIso}::timestamptz, ${ahoraIso}::timestamptz
          FROM unnest(${academia.cupos.map((fila) => horaTexto(fila.hora))}::text[], ${academia.cupos.map((fila) => fila.cupo)}::int[]) AS c(hora, cupo)`,
    );
    cuenta.sumar(nombre, 'cupos_por_hora', n3);
  });

  // --- Alumnos, fichas médicas y apoderados -----------------------------------------------------------------------------------------
  const idsAlumnos = academia.alumnos.map(() => randomUUID());
  const tokens = academia.alumnos.map((alumno) => tokenDeQr(semilla, academia.indice, alumno.indice));
  const tiposDeSangre = [
    'O_POSITIVO',
    'A_POSITIVO',
    'B_POSITIVO',
    'O_NEGATIVO',
    'AB_POSITIVO',
    'A_NEGATIVO',
    'NO_SABE',
  ];
  await cronometro.medir(etiqueta('alumnos'), async () => {
    for (const lote of porLotes(academia.alumnos, 1000)) {
      await escribir(async (tx) => {
        const filas = lote.map((alumno) => ({ alumno, id: idsAlumnos[alumno.indice] as string }));
        const alumnos = await tx.$executeRaw`
          INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, correo, nivel, estado, usuario_id,
                               qr_token, qr_generado_en, creado_en, actualizado_en)
          SELECT a.id, ${academiaId}::uuid, a.dni, a.nombres, a.apellidos, a.nacimiento::date, a.telefono, a.correo, a.nivel::nivel_natacion,
                 a.estado::estado_alumno, a.usuario, a.qr, ${ahoraIso}::timestamptz, ${ahoraIso}::timestamptz, ${ahoraIso}::timestamptz
            FROM unnest(${filas.map((f) => f.id)}::uuid[], ${filas.map((f) => f.alumno.dni)}::text[], ${filas.map((f) => f.alumno.nombres)}::text[],
                        ${filas.map((f) => f.alumno.apellidos)}::text[], ${filas.map((f) => f.alumno.fechaNacimiento)}::text[],
                        ${filas.map((f) => f.alumno.telefono)}::text[], ${filas.map((f) => f.alumno.correo)}::text[],
                        ${filas.map((f) => f.alumno.nivel)}::text[],
                        ${filas.map((f) => (f.alumno.situacion === 'VIGENTE' ? 'ALUMNO_ACTIVO' : 'ALUMNO_VENCIDO'))}::text[],
                        ${filas.map((f) => idsUsuariosAlumnos[f.alumno.indice] as string)}::uuid[],
                        ${filas.map((f) => tokens[f.alumno.indice] as string)}::text[])
                 AS a(id, dni, nombres, apellidos, nacimiento, telefono, correo, nivel, estado, usuario, qr)`;
        cuenta.sumar(nombre, 'alumnos', alumnos);
        const fichas = await tx.$executeRaw`
          INSERT INTO fichas_medicas (alumno_id, academia_id, tipo_sangre, contacto_emergencia_nombre, contacto_emergencia_telefono, creado_en,
                                      actualizado_en)
          SELECT f.id, ${academiaId}::uuid, f.sangre::tipo_sangre, 'Contacto de carga', f.telefono, ${ahoraIso}::timestamptz, ${ahoraIso}::timestamptz
            FROM unnest(${filas.map((f) => f.id)}::uuid[], ${filas.map((f) => tiposDeSangre[f.alumno.indice % tiposDeSangre.length] as string)}::text[],
                        ${filas.map((f) => f.alumno.telefono)}::text[]) AS f(id, sangre, telefono)`;
        cuenta.sumar(nombre, 'fichas_medicas', fichas);
        const conApoderado = filas.filter((f) => f.alumno.apoderado !== null);
        if (conApoderado.length > 0) {
          const apoderados = await tx.$executeRaw`
            INSERT INTO apoderados (alumno_id, academia_id, nombres, apellidos, dni, telefono, parentesco, creado_en, actualizado_en)
            SELECT a.id, ${academiaId}::uuid, a.nombres, a.apellidos, a.dni, a.telefono, a.parentesco::parentesco, ${ahoraIso}::timestamptz,
                   ${ahoraIso}::timestamptz
              FROM unnest(${conApoderado.map((f) => f.id)}::uuid[], ${conApoderado.map((f) => f.alumno.apoderado?.nombres ?? '')}::text[],
                          ${conApoderado.map((f) => f.alumno.apoderado?.apellidos ?? '')}::text[], ${conApoderado.map((f) => f.alumno.apoderado?.dni ?? '')}::text[],
                          ${conApoderado.map((f) => f.alumno.apoderado?.telefono ?? '')}::text[],
                          ${conApoderado.map((f) => f.alumno.apoderado?.parentesco ?? 'OTRO_APODERADO')}::text[])
                   AS a(id, nombres, apellidos, dni, telefono, parentesco)`;
          cuenta.sumar(nombre, 'apoderados', apoderados);
        }
      });
    }
  });

  // --- Matrículas, sus clases, asistencias y faltas (un mes por transacción) -----------------------------------------------------------
  const matriculasEscritas: MatriculaEscrita[] = [];
  const asistencias: {
    id: string;
    alumno: string;
    matricula: string;
    clase: string;
    fecha: string;
    hora: number;
    minutos: number;
    metodo: string;
    registradoPor: string;
  }[] = [];
  const faltas: { id: string; alumno: string; matricula: string; clase: string; fecha: string; hora: number }[] = [];

  const planeadas: { mes: MesDelCalendario; alumno: AlumnoGenerado; estado: 'FINALIZADA' | 'VIGENTE' | 'RESERVADA' }[] =
    [];
  for (let h = mesesDeHistoria; h >= 1; h -= 1) {
    const mes = sumarMeses(mesActual, -h);
    for (const alumno of academia.alumnos) {
      if (alumno.mesesDeHistoria >= h) planeadas.push({ mes, alumno, estado: 'FINALIZADA' });
    }
  }
  for (const alumno of academia.alumnos) {
    if (alumno.situacion === 'VIGENTE') planeadas.push({ mes: mesActual, alumno, estado: 'VIGENTE' });
    else if (alumno.situacion === 'PENDIENTE') planeadas.push({ mes: mesActual, alumno, estado: 'RESERVADA' });
  }

  const porMes = new Map<string, typeof planeadas>();
  for (const p of planeadas) {
    const clave = `${p.mes.anio}-${String(p.mes.mes).padStart(2, '0')}`;
    porMes.set(clave, [...(porMes.get(clave) ?? []), p]);
  }

  await cronometro.medir(etiqueta('matrículas, asistencias y faltas'), async () => {
    for (const [claveDelMes, delMes] of [...porMes.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const filas = delMes.map((p) => {
        const plan = PLANES[p.alumno.plan];
        if (!plan) throw new Error('Plan inexistente.');
        const esActual = p.mes.anio === mesActual.anio && p.mes.mes === mesActual.mes;
        const clases =
          p.estado === 'RESERVADA'
            ? []
            : clasesDelMes(semilla, academia.indice, p.alumno, p.mes, {
                clasesTotales: plan.clasesPorMes,
                ...(esActual ? { antesDe: hoy, dejarUna: p.alumno.enFranjaPico } : {}),
              });
        return {
          id: randomUUID(),
          ...p,
          plan,
          clases,
          usadas: clases.filter((clase) => clase.asistio).length,
        };
      });
      for (const lote of porLotes(filas, 1000)) {
        await escribir(async (tx) => {
          // La matrícula nace el primer día de su mes (00:05 de Lima): las clases de hoy empiezan después de crearla y cuentan como incluidas (DT-14 de 009).
          // 039b: cada matrícula lleva su cobro de un mes, en la misma sentencia (un cobro sin sus matrículas no se puede confirmar).
          const n = await tx.$executeRaw`
            WITH f AS MATERIALIZED (
              SELECT m.*, gen_random_uuid() AS cobro_id,
                     LEAST(${ahoraIso}::timestamptz, (m.inicio || ' 05:05:00+00')::timestamptz) AS creado
                FROM unnest(${lote.map((f) => f.id)}::uuid[], ${lote.map((f) => idsAlumnos[f.alumno.indice] as string)}::uuid[],
                            ${lote.map((f) => idsPlanes[f.alumno.plan] as string)}::uuid[], ${lote.map((f) => f.mes.anio)}::int[],
                            ${lote.map((f) => f.mes.mes)}::int[], ${lote.map((f) => primerDia(f.mes))}::text[], ${lote.map((f) => ultimoDia(f.mes))}::text[],
                            ${lote.map((f) => f.plan.clasesPorMes)}::int[], ${lote.map((f) => f.usadas)}::int[], ${lote.map((f) => f.plan.precio)}::text[],
                            ${lote.map((f) => f.estado)}::text[])
                     AS m(id, alumno, plan, anio, mes, inicio, fin, clases, usadas, precio, estado)),
            c AS (
              INSERT INTO cobros (id, academia_id, alumno_id, plan_id, anio, mes, meses, precio_plan, monto_calculado, creado_en, actualizado_en)
              SELECT f.cobro_id, ${academiaId}::uuid, f.alumno, f.plan, f.anio::smallint, f.mes::smallint, 1, f.precio::numeric(10,2),
                     ceil(f.precio::numeric(10,2)), f.creado, ${ahoraIso}::timestamptz
                FROM f
              RETURNING id)
            INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales,
                                    clases_usadas, estado, creado_en, actualizado_en)
            SELECT f.id, ${academiaId}::uuid, f.alumno, f.plan, f.cobro_id, f.anio::smallint, f.mes::smallint, f.inicio::date, f.fin::date,
                   f.clases::smallint, f.usadas::smallint, CASE f.estado WHEN 'RESERVADA' THEN 'RESERVADA' ELSE 'VIGENTE' END::estado_matricula,
                   f.creado, ${ahoraIso}::timestamptz
              FROM f`;
          cuenta.sumar(nombre, 'cobros', n);
          cuenta.sumar(nombre, 'matriculas', n);
          const delasClases = lote.flatMap((f) =>
            f.alumno.dias.map((dia) => ({
              matricula: f.id,
              clase: idDeClase.get(claveDeClase(f.alumno.nivel, dia, f.alumno.hora)) as string,
            })),
          );
          // Las de meses cerrados nacen vigentes y se finalizan después de escribir su horario (el disparador del horario de la matrícula).
          const nc = await tx.$executeRaw`
            INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
            SELECT ${academiaId}::uuid, c.matricula, k.dia_semana, k.hora_inicio, k.nivel
              FROM unnest(${delasClases.map((c) => c.matricula)}::uuid[], ${delasClases.map((c) => c.clase)}::uuid[]) AS c(matricula, clase)
              JOIN clases k ON k.academia_id = ${academiaId}::uuid AND k.id = c.clase`;
          cuenta.sumar(nombre, 'matricula_horarios', nc);
          const mesAnterior = sumarMeses(mesActual, -1);
          const finalizadas = lote
            .filter(
              (f) =>
                f.estado === 'FINALIZADA' &&
                !(mesAnteriorAbierto && f.mes.anio === mesAnterior.anio && f.mes.mes === mesAnterior.mes),
            )
            .map((f) => f.id);
          if (finalizadas.length > 0) {
            await tx.$executeRaw`
              UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula, actualizado_en = ${ahoraIso}::timestamptz
               WHERE academia_id = ${academiaId}::uuid AND id = ANY(${finalizadas}::uuid[])`;
          }
        });
      }
      for (const f of filas) {
        matriculasEscritas.push({ id: f.id, alumno: f.alumno, mes: f.mes });
        for (const [i, clase] of f.clases.entries()) {
          const claseId = idDeClase.get(claveDeClase(f.alumno.nivel, clase.diaSemana, f.alumno.hora)) as string;
          const base = {
            alumno: idsAlumnos[f.alumno.indice] as string,
            matricula: f.id,
            clase: claseId,
            fecha: clase.fecha,
            hora: f.alumno.hora,
          };
          const rng = rngDe(semilla, 'registro', academia.indice, f.alumno.indice, claveDelMes, i);
          if (clase.asistio) {
            asistencias.push({
              id: randomUUID(),
              ...base,
              minutos: clase.minutosDeLlegada,
              metodo: rng() < 0.9 ? 'QR' : 'MANUAL',
              registradoPor: idsSecretarias[Math.floor(rng() * idsSecretarias.length)] as string,
            });
          } else {
            faltas.push({ id: randomUUID(), ...base });
          }
        }
      }
    }
  });

  await cronometro.medir(etiqueta('asistencias'), async () => {
    for (const lote of porLotes(asistencias, FILAS_POR_TRANSACCION)) {
      const n = await escribir(
        (tx) =>
          tx.$executeRaw`
          INSERT INTO asistencias (id, academia_id, alumno_id, matricula_id, clase_id, nivel, hora_inicio, fecha, llegada_en, registrado_en, metodo, tipo,
                                   estado_llegada, registrado_por, registro_posterior, clave_idempotencia)
          SELECT a.id, ${academiaId}::uuid, a.alumno, a.matricula, a.clase, k.nivel, k.hora_inicio, a.fecha::date,
                 ((a.fecha::date + make_interval(hours => a.hora, mins => a.minutos))::timestamp AT TIME ZONE 'America/Lima'),
                 ((a.fecha::date + make_interval(hours => a.hora, mins => a.minutos))::timestamp AT TIME ZONE 'America/Lima'),
                 a.metodo::metodo_asistencia, 'NORMAL'::tipo_asistencia,
                 (CASE WHEN a.minutos <= ${TOLERANCIA_DE_PUNTUALIDAD_MINUTOS} THEN 'PUNTUAL' ELSE 'TARDE' END)::estado_llegada,
                 a.registrado_por, false, gen_random_uuid()
            FROM unnest(${lote.map((a) => a.id)}::uuid[], ${lote.map((a) => a.alumno)}::uuid[], ${lote.map((a) => a.matricula)}::uuid[],
                        ${lote.map((a) => a.clase)}::uuid[], ${lote.map((a) => a.fecha)}::text[], ${lote.map((a) => a.hora)}::int[],
                        ${lote.map((a) => a.minutos)}::int[], ${lote.map((a) => a.metodo)}::text[], ${lote.map((a) => a.registradoPor)}::uuid[])
                 AS a(id, alumno, matricula, clase, fecha, hora, minutos, metodo, registrado_por)
            JOIN clases k ON k.academia_id = ${academiaId}::uuid AND k.id = a.clase`,
      );
      cuenta.sumar(nombre, 'asistencias', n);
    }
  });

  await cronometro.medir(etiqueta('faltas'), async () => {
    for (const lote of porLotes(faltas, FILAS_POR_TRANSACCION)) {
      const n = await escribir(
        (tx) =>
          tx.$executeRaw`
          INSERT INTO inasistencias (id, academia_id, alumno_id, matricula_id, clase_id, nivel, hora_inicio, fecha, registrada_en)
          SELECT f.id, ${academiaId}::uuid, f.alumno, f.matricula, f.clase, k.nivel, k.hora_inicio, f.fecha::date,
                 ((f.fecha::date + make_interval(hours => f.hora + 1, mins => 5))::timestamp AT TIME ZONE 'America/Lima')
            FROM unnest(${lote.map((f) => f.id)}::uuid[], ${lote.map((f) => f.alumno)}::uuid[], ${lote.map((f) => f.matricula)}::uuid[],
                        ${lote.map((f) => f.clase)}::uuid[], ${lote.map((f) => f.fecha)}::text[], ${lote.map((f) => f.hora)}::int[])
                 AS f(id, alumno, matricula, clase, fecha, hora)
            JOIN clases k ON k.academia_id = ${academiaId}::uuid AND k.id = f.clase`,
      );
      cuenta.sumar(nombre, 'inasistencias', n);
    }
  });

  // --- Cobros, cajas, cierres y auditoría ---------------------------------------------------------------------------------------------
  await cronometro.medir(etiqueta('pagos, cajas y auditoría'), async () => {
    const rng = rngDe(semilla, 'dinero', academia.indice);
    const confirmados: Omit<PagoPorEscribir, 'ticket'>[] = [];
    let numeroDeOperacion = 700_000_000;
    const pagable = matriculasEscritas.filter(
      (m) => !(m.mes.anio === mesActual.anio && m.mes.mes === mesActual.mes && m.alumno.situacion === 'PENDIENTE'),
    );
    for (const m of pagable) {
      const plan = PLANES[m.alumno.plan];
      if (!plan) continue;
      const fecha = diaDeCobro(semilla, academia.indice, m.alumno.indice, m.mes, { desde: inicioDeCajas, hasta: ayer });
      const metodo = rng() < 0.4 ? 'EFECTIVO' : rng() < 0.75 ? 'YAPE' : 'TRANSFERENCIA';
      const minutoDeRegistro = entero(rng, 9 * 60, 17 * 60);
      const demora = metodo === 'EFECTIVO' ? 0 : entero(rng, 5, 180);
      numeroDeOperacion += 1;
      confirmados.push({
        id: randomUUID(),
        alumnoId: idsAlumnos[m.alumno.indice] as string,
        matriculaId: m.id,
        fecha,
        minutoDeRegistro,
        minutoDeVerificacion: minutoDeRegistro + demora,
        metodo,
        monto: plan.precio,
        numeroDeOperacion: metodo === 'EFECTIVO' ? '' : String(numeroDeOperacion),
        registradoPor: idsSecretarias[Math.floor(rng() * idsSecretarias.length)] as string,
        claveDeIdempotencia: randomUUID(),
      });
    }
    // Los tickets siguen el orden en que se confirmó cada pago.
    confirmados.sort(
      (a, b) =>
        a.fecha.localeCompare(b.fecha) || a.minutoDeVerificacion - b.minutoDeVerificacion || a.id.localeCompare(b.id),
    );
    const pagos: PagoPorEscribir[] = confirmados.map((p, i) => ({ ...p, ticket: i + 1 }));

    // Un egreso menor en efectivo en alrededor del 40 % de los días.
    const dias = fechasHabiles(inicioDeCajas, ayer);
    const egresos: EgresoPorEscribir[] = [];
    for (const fecha of dias) {
      if (rng() < 0.4) {
        egresos.push({
          id: randomUUID(),
          fecha,
          minuto: entero(rng, 10 * 60, 16 * 60),
          monto: `${entero(rng, 5, 45)}.00`,
          descripcion: DESCRIPCIONES_DE_EGRESO[entero(rng, 0, DESCRIPCIONES_DE_EGRESO.length - 1)] as string,
          registradoPor: idsSecretarias[0] as string,
        });
      }
    }

    const mesDe = (fecha: string) => fecha.slice(0, 7);
    const mesesConCaja = [...new Set(dias.map(mesDe))].sort();
    for (const claveDelMes of mesesConCaja) {
      const diasDelMes = dias.filter((fecha) => mesDe(fecha) === claveDelMes);
      // Cada persona tiene su caja (030, D-39): una por día y por secretaria que cobra ese día, y siempre la de la primera secretaria (la de los egresos), aunque ese
      // día nadie cobre. Cada movimiento va a la caja de quien lo registra (la base lo exige).
      const cajasDelMes = new Map<string, { id: string; fecha: string; usuario: string }>();
      const cajaDe = (fecha: string, usuario: string): string => {
        const clave = `${fecha}|${usuario}`;
        let caja = cajasDelMes.get(clave);
        if (!caja) {
          caja = { id: randomUUID(), fecha, usuario };
          cajasDelMes.set(clave, caja);
        }
        return caja.id;
      };
      for (const fecha of diasDelMes) cajaDe(fecha, idsSecretarias[0] as string);
      const pagosDelMes = pagos.filter((p) => mesDe(p.fecha) === claveDelMes);
      const egresosDelMes = egresos.filter((e) => mesDe(e.fecha) === claveDelMes);
      type Movimiento = {
        id: string;
        caja: string;
        numero: number;
        tipo: 'INGRESO' | 'EGRESO';
        metodo: string;
        monto: string;
        alumno: string;
        pago: string;
        descripcion: string;
        registradoPor: string;
        minuto: number;
        fecha: string;
      };
      const movimientos: Movimiento[] = [];
      const montoInicial = new Map<string, string>();
      for (const fecha of diasDelMes) {
        const delDia: Omit<Movimiento, 'numero'>[] = [
          ...pagosDelMes
            .filter((p) => p.fecha === fecha)
            .map((p) => ({
              id: randomUUID(),
              caja: cajaDe(fecha, p.registradoPor),
              tipo: 'INGRESO' as const,
              metodo: p.metodo,
              monto: p.monto,
              alumno: p.alumnoId,
              pago: p.id,
              descripcion: '',
              registradoPor: p.registradoPor,
              minuto: p.minutoDeVerificacion,
              fecha,
            })),
          ...egresosDelMes
            .filter((e) => e.fecha === fecha)
            .map((e) => ({
              id: e.id,
              caja: cajaDe(fecha, e.registradoPor),
              tipo: 'EGRESO' as const,
              metodo: 'EFECTIVO',
              monto: e.monto,
              alumno: '',
              pago: '',
              descripcion: e.descripcion,
              registradoPor: e.registradoPor,
              minuto: e.minuto,
              fecha,
            })),
        ].sort((a, b) => a.minuto - b.minuto || a.id.localeCompare(b.id));
        // El número de cada movimiento es el de su caja (1, 2, 3…).
        const porCaja = new Map<string, number>();
        for (const m of delDia) {
          const numero = (porCaja.get(m.caja) ?? 0) + 1;
          porCaja.set(m.caja, numero);
          movimientos.push({ ...m, numero });
        }
      }
      for (const caja of cajasDelMes.values()) {
        montoInicial.set(caja.id, ['50.00', '100.00', '150.00'][entero(rng, 0, 2)] as string);
      }
      // El cierre de cada caja con las mismas cuentas que hace la API (`calcularResumen` y `calcularDiferencia`).
      const cierres = [...cajasDelMes.values()].map((cajaDelDia, indice) => {
        const { fecha } = cajaDelDia;
        const delDia = movimientos.filter((m) => m.caja === cajaDelDia.id);
        const inicial = new Decimal(montoInicial.get(cajaDelDia.id) as string);
        const resumen = calcularResumen({
          montoInicial: inicial,
          movimientos: delDia.map((m) => ({
            tipo: m.tipo,
            metodo: m.metodo as 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA',
            monto: new Decimal(m.monto),
          })),
        });
        const desvio = rng() < 0.08 ? new Decimal(entero(rng, -8, 8)) : new Decimal(0);
        // En efectivo no hay monedas de menos de S/ 0.10 (spec 040): lo contado se baja al múltiplo.
        const declarado = Decimal.max(resumen.esperado.efectivo.plus(desvio), new Decimal(0)).toDecimalPlaces(
          1,
          Decimal.ROUND_DOWN,
        );
        const { diferencia } = calcularDiferencia(declarado, resumen.esperado.efectivo);
        return {
          id: randomUUID(),
          caja: cajaDelDia.id,
          fecha,
          inicial: inicial.toFixed(2),
          movimientosHasta: delDia.length,
          efectivo: resumen.ingresos.efectivo.toFixed(2),
          yape: resumen.ingresos.yape.toFixed(2),
          transferencia: resumen.ingresos.transferencia.toFixed(2),
          egresos: resumen.egresos.efectivo.toFixed(2),
          esperado: resumen.esperado.efectivo.toFixed(2),
          declarado: declarado.toFixed(2),
          diferencia: diferencia.toFixed(2),
          desglose: desgloseDeCarga(declarado),
          recibidoPor: RECEPTORES_DE_CARGA[indice % RECEPTORES_DE_CARGA.length] as string,
          observacion: diferencia.isZero() ? '' : 'Diferencia de la caja de carga',
          secretaria: cajaDelDia.usuario,
        };
      });

      // Una transacción por mes. Los pagos van primero (la llave del movimiento hacia el pago es diferida y el disparador diferido comprueba al
      // confirmar que cada pago confirmado tiene su movimiento). Después, caja por caja y en el orden de la vida real: se abre la caja (el índice
      // único deja una sola abierta por persona), se registran sus movimientos (el disparador exige la caja abierta y que el movimiento sea de quien la abrió) y se
      // cierra; los cierres se escriben al final.
      const movimientosPorCaja = new Map<string, Movimiento[]>();
      for (const m of movimientos) movimientosPorCaja.set(m.caja, [...(movimientosPorCaja.get(m.caja) ?? []), m]);
      await escribir(async (tx) => {
        for (const lote of porLotes(pagosDelMes, 1200)) {
          const n2 = await tx.$executeRaw`
            INSERT INTO pagos (id, academia_id, alumno_id, cobro_id, concepto, metodo, estado, monto, numero_operacion,
                               numero_operacion_normalizado, fecha_operacion, comprobante_clave, registrado_por, verificado_por, registrado_en,
                               verificado_en, numero_ticket, clave_idempotencia, creado_en, actualizado_en)
            SELECT p.id, ${academiaId}::uuid, p.alumno,
                   (SELECT mt.cobro_id FROM matriculas mt WHERE mt.academia_id = ${academiaId}::uuid AND mt.id = p.matricula),
                   'MENSUALIDAD'::concepto_movimiento_caja, p.metodo::metodo_pago,
                   'CONFIRMADO'::estado_pago, p.monto::numeric(10,2), NULLIF(p.operacion, ''), NULLIF(p.operacion, ''),
                   CASE WHEN p.operacion = '' THEN NULL ELSE p.fecha::date END,
                   CASE WHEN p.operacion = '' THEN NULL ELSE 'academias/' || ${academiaId}::text || '/pagos/' || p.id::text || '/comprobante-carga.jpg' END,
                   p.registrado_por, p.registrado_por,
                   ((p.fecha::date + make_interval(mins => p.registro))::timestamp AT TIME ZONE 'America/Lima'),
                   ((p.fecha::date + make_interval(mins => p.verificacion))::timestamp AT TIME ZONE 'America/Lima'),
                   p.ticket, p.clave,
                   ((p.fecha::date + make_interval(mins => p.registro))::timestamp AT TIME ZONE 'America/Lima'),
                   ((p.fecha::date + make_interval(mins => p.verificacion))::timestamp AT TIME ZONE 'America/Lima')
              FROM unnest(${lote.map((p) => p.id)}::uuid[], ${lote.map((p) => p.alumnoId)}::uuid[], ${lote.map((p) => p.matriculaId)}::uuid[],
                          ${lote.map((p) => p.metodo)}::text[], ${lote.map((p) => p.monto)}::text[], ${lote.map((p) => p.numeroDeOperacion)}::text[],
                          ${lote.map((p) => p.fecha)}::text[], ${lote.map((p) => p.registradoPor)}::uuid[], ${lote.map((p) => p.minutoDeRegistro)}::int[],
                          ${lote.map((p) => p.minutoDeVerificacion)}::int[], ${lote.map((p) => p.ticket)}::int[], ${lote.map((p) => p.claveDeIdempotencia)}::uuid[])
                   AS p(id, alumno, matricula, metodo, monto, operacion, fecha, registrado_por, registro, verificacion, ticket, clave)`;
          cuenta.sumar(nombre, 'pagos', n2);
        }
        for (const c of cierres) {
          const nCaja = await tx.$executeRaw`
            INSERT INTO cajas (id, academia_id, fecha, estado, monto_inicial, abierta_por, abierta_en, clave_idempotencia, creado_en, actualizado_en)
            VALUES (${c.caja}::uuid, ${academiaId}::uuid, ${c.fecha}::date, 'ABIERTA'::estado_caja, ${c.inicial}::numeric(10,2),
                    ${c.secretaria}::uuid, ((${c.fecha}::date + make_interval(hours => 8))::timestamp AT TIME ZONE 'America/Lima'), gen_random_uuid(),
                    ((${c.fecha}::date + make_interval(hours => 8))::timestamp AT TIME ZONE 'America/Lima'),
                    ((${c.fecha}::date + make_interval(hours => 8))::timestamp AT TIME ZONE 'America/Lima'))`;
          cuenta.sumar(nombre, 'cajas', nCaja);
          const delDia = movimientosPorCaja.get(c.caja) ?? [];
          if (delDia.length > 0) {
            const n3 = await tx.$executeRaw`
              INSERT INTO movimientos_caja (id, academia_id, caja_id, numero, tipo, concepto, metodo, monto, descripcion, alumno_id, pago_id,
                                            registrado_por, registrado_en, clave_idempotencia)
              SELECT m.id, ${academiaId}::uuid, m.caja, m.numero, m.tipo::tipo_movimiento_caja,
                     (CASE m.tipo WHEN 'INGRESO' THEN 'MENSUALIDAD' ELSE 'EGRESO_MENOR' END)::concepto_movimiento_caja, m.metodo::metodo_pago,
                     m.monto::numeric(10,2), NULLIF(m.descripcion, ''), NULLIF(m.alumno, '')::uuid, NULLIF(m.pago, '')::uuid, m.registrado_por,
                     ((m.fecha::date + make_interval(mins => m.minuto))::timestamp AT TIME ZONE 'America/Lima'),
                     CASE m.tipo WHEN 'EGRESO' THEN gen_random_uuid() ELSE NULL END
                FROM unnest(${delDia.map((m) => m.id)}::uuid[], ${delDia.map((m) => m.caja)}::uuid[], ${delDia.map((m) => m.numero)}::int[],
                            ${delDia.map((m) => m.tipo)}::text[], ${delDia.map((m) => m.metodo)}::text[], ${delDia.map((m) => m.monto)}::text[],
                            ${delDia.map((m) => m.descripcion)}::text[], ${delDia.map((m) => m.alumno)}::text[], ${delDia.map((m) => m.pago)}::text[],
                            ${delDia.map((m) => m.registradoPor)}::uuid[], ${delDia.map((m) => m.minuto)}::int[], ${delDia.map((m) => m.fecha)}::text[])
                     AS m(id, caja, numero, tipo, metodo, monto, descripcion, alumno, pago, registrado_por, minuto, fecha)`;
            cuenta.sumar(nombre, 'movimientos_caja', n3);
          }
          await tx.$executeRaw`
            UPDATE cajas SET estado = 'CERRADA'::estado_caja WHERE academia_id = ${academiaId}::uuid AND id = ${c.caja}::uuid`;
        }
        const n4 = await tx.$executeRaw`
          INSERT INTO cierres_caja (id, academia_id, caja_id, numero, movimientos_hasta, monto_inicial, ingresos_efectivo, ingresos_yape,
                                    ingresos_transferencia, egresos_efectivo, esperado_efectivo, monto_declarado, diferencia, observacion, tardio,
                                    cerrado_por, cerrado_en, clave_idempotencia, creado_en, moneda_010, moneda_020, moneda_050, moneda_1,
                                    moneda_2, moneda_5, billete_10, billete_20, billete_50, billete_100, billete_200, declarado_yape,
                                    declarado_transferencia, diferencia_yape, diferencia_transferencia, recibido_por)
          SELECT c.id, ${academiaId}::uuid, c.caja, 1, c.hasta, c.inicial::numeric(12,2), c.efectivo::numeric(12,2), c.yape::numeric(12,2),
                 c.transferencia::numeric(12,2), c.egresos::numeric(12,2), c.esperado::numeric(12,2), c.declarado::numeric(12,2),
                 c.diferencia::numeric(12,2), NULLIF(c.observacion, ''), false, c.secretaria,
                 ((c.fecha::date + make_interval(hours => 20, mins => 30))::timestamp AT TIME ZONE 'America/Lima'), gen_random_uuid(),
                 ((c.fecha::date + make_interval(hours => 20, mins => 30))::timestamp AT TIME ZONE 'America/Lima'),
                 c.moneda010, c.moneda020, c.moneda050, c.moneda1, c.moneda2, c.moneda5, c.billete10, c.billete20, c.billete50, c.billete100,
                 c.billete200, c.yape::numeric(12,2), c.transferencia::numeric(12,2), 0, 0, c.recibido_por
            FROM unnest(${cierres.map((c) => c.id)}::uuid[], ${cierres.map((c) => c.caja)}::uuid[], ${cierres.map((c) => c.movimientosHasta)}::int[],
                        ${cierres.map((c) => c.inicial)}::text[], ${cierres.map((c) => c.efectivo)}::text[], ${cierres.map((c) => c.yape)}::text[],
                        ${cierres.map((c) => c.transferencia)}::text[], ${cierres.map((c) => c.egresos)}::text[], ${cierres.map((c) => c.esperado)}::text[],
                        ${cierres.map((c) => c.declarado)}::text[], ${cierres.map((c) => c.diferencia)}::text[], ${cierres.map((c) => c.observacion)}::text[],
                        ${cierres.map((c) => c.secretaria)}::uuid[], ${cierres.map((c) => c.fecha)}::text[],
                        ${cierres.map((c) => c.desglose.moneda010)}::int[], ${cierres.map((c) => c.desglose.moneda020)}::int[],
                        ${cierres.map((c) => c.desglose.moneda050)}::int[], ${cierres.map((c) => c.desglose.moneda1)}::int[],
                        ${cierres.map((c) => c.desglose.moneda2)}::int[], ${cierres.map((c) => c.desglose.moneda5)}::int[],
                        ${cierres.map((c) => c.desglose.billete10)}::int[], ${cierres.map((c) => c.desglose.billete20)}::int[],
                        ${cierres.map((c) => c.desglose.billete50)}::int[], ${cierres.map((c) => c.desglose.billete100)}::int[],
                        ${cierres.map((c) => c.desglose.billete200)}::int[], ${cierres.map((c) => c.recibidoPor)}::text[])
                 AS c(id, caja, hasta, inicial, efectivo, yape, transferencia, egresos, esperado, declarado, diferencia, observacion, secretaria, fecha,
                      moneda010, moneda020, moneda050, moneda1, moneda2, moneda5, billete10, billete20, billete50, billete100, billete200, recibido_por)`;
        cuenta.sumar(nombre, 'cierres_caja', n4);

        // Auditoría (RN-22): un registro por cada pago, por la apertura y el cierre de cada caja y por cada egreso.
        const entradas: {
          accion: string;
          entidad: string;
          entidadId: string;
          actor: string;
          fecha: string;
          minuto: number;
          datos: string;
        }[] = [
          ...pagosDelMes.flatMap((p) => [
            {
              accion: 'PAGO_REGISTRADO',
              entidad: 'pago',
              entidadId: p.id,
              actor: p.registradoPor,
              fecha: p.fecha,
              minuto: p.minutoDeRegistro,
              datos: JSON.stringify({ metodo: p.metodo, monto: p.monto }),
            },
            ...(p.metodo === 'EFECTIVO'
              ? []
              : [
                  {
                    accion: 'PAGO_APROBADO',
                    entidad: 'pago',
                    entidadId: p.id,
                    actor: p.registradoPor,
                    fecha: p.fecha,
                    minuto: p.minutoDeVerificacion,
                    datos: JSON.stringify({ metodo: p.metodo, monto: p.monto }),
                  },
                ]),
          ]),
          ...cierres.flatMap((c) => [
            {
              accion: 'CAJA_ABIERTA',
              entidad: 'caja',
              entidadId: c.caja,
              actor: c.secretaria,
              fecha: c.fecha,
              minuto: 8 * 60,
              datos: JSON.stringify({ fecha: c.fecha, montoInicial: c.inicial }),
            },
            {
              accion: 'CAJA_CERRADA',
              entidad: 'caja',
              entidadId: c.caja,
              actor: c.secretaria,
              fecha: c.fecha,
              minuto: 20 * 60 + 30,
              datos: JSON.stringify({ esperado: c.esperado, declarado: c.declarado }),
            },
          ]),
          ...egresosDelMes.map((e) => ({
            accion: 'CAJA_EGRESO_REGISTRADO',
            entidad: 'movimiento',
            entidadId: e.id,
            actor: e.registradoPor,
            fecha: e.fecha,
            minuto: e.minuto,
            datos: JSON.stringify({ monto: e.monto }),
          })),
        ];
        for (const lote of porLotes(entradas, 1500)) {
          const n5 = await tx.$executeRaw`
            INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, datos_despues)
            SELECT gen_random_uuid(), ${academiaId}::uuid, ((a.fecha::date + make_interval(mins => a.minuto))::timestamp AT TIME ZONE 'America/Lima'),
                   'USUARIO'::tipo_actor, a.actor, a.accion, a.entidad, a.entidad_id, a.datos::jsonb
              FROM unnest(${lote.map((a) => a.accion)}::text[], ${lote.map((a) => a.entidad)}::text[], ${lote.map((a) => a.entidadId)}::text[],
                          ${lote.map((a) => a.actor)}::uuid[], ${lote.map((a) => a.fecha)}::text[], ${lote.map((a) => a.minuto)}::int[],
                          ${lote.map((a) => a.datos)}::text[]) AS a(accion, entidad, entidad_id, actor, fecha, minuto, datos)`;
          cuenta.sumar(nombre, 'auditoria', n5);
        }
      });
    }

    // El 5 % con el pago del mes en verificación: un Yape pendiente por cada alumno con la matrícula reservada.
    const pendientes = matriculasEscritas.filter(
      (m) => m.mes.anio === mesActual.anio && m.mes.mes === mesActual.mes && m.alumno.situacion === 'PENDIENTE',
    );
    if (pendientes.length > 0) {
      await escribir(async (tx) => {
        const filas = pendientes.map((m, i) => ({
          id: randomUUID(),
          alumno: idsAlumnos[m.alumno.indice] as string,
          matricula: m.id,
          precio: (PLANES[m.alumno.plan] ?? PLANES[0])?.precio ?? '100.00',
          operacion: String(900_000_000 + i + 1),
          minuto: entero(rng, 15 * 60, 19 * 60),
          registradoPor: idsSecretarias[i % idsSecretarias.length] as string,
        }));
        const n = await tx.$executeRaw`
          INSERT INTO pagos (id, academia_id, alumno_id, cobro_id, concepto, metodo, estado, monto, numero_operacion, numero_operacion_normalizado,
                             fecha_operacion, comprobante_clave, registrado_por, registrado_en, clave_idempotencia, creado_en, actualizado_en)
          SELECT p.id, ${academiaId}::uuid, p.alumno,
                 (SELECT mt.cobro_id FROM matriculas mt WHERE mt.academia_id = ${academiaId}::uuid AND mt.id = p.matricula),
                 'MENSUALIDAD'::concepto_movimiento_caja, 'YAPE'::metodo_pago,
                 'PENDIENTE_VERIFICACION'::estado_pago, p.precio::numeric(10,2), p.operacion, p.operacion, ${ayer}::date,
                 'academias/' || ${academiaId}::text || '/pagos/' || p.id::text || '/comprobante-carga.jpg', p.registrado_por,
                 ((${ayer}::date + make_interval(mins => p.minuto))::timestamp AT TIME ZONE 'America/Lima'), gen_random_uuid(),
                 ((${ayer}::date + make_interval(mins => p.minuto))::timestamp AT TIME ZONE 'America/Lima'),
                 ((${ayer}::date + make_interval(mins => p.minuto))::timestamp AT TIME ZONE 'America/Lima')
            FROM unnest(${filas.map((f) => f.id)}::uuid[], ${filas.map((f) => f.alumno)}::uuid[], ${filas.map((f) => f.matricula)}::uuid[],
                        ${filas.map((f) => f.precio)}::text[], ${filas.map((f) => f.operacion)}::text[], ${filas.map((f) => f.minuto)}::int[],
                        ${filas.map((f) => f.registradoPor)}::uuid[]) AS p(id, alumno, matricula, precio, operacion, minuto, registrado_por)`;
        cuenta.sumar(nombre, 'pagos', n);
        const na = await tx.$executeRaw`
          INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, datos_despues)
          SELECT gen_random_uuid(), ${academiaId}::uuid, ((${ayer}::date + make_interval(mins => p.minuto))::timestamp AT TIME ZONE 'America/Lima'),
                 'USUARIO'::tipo_actor, p.registrado_por, 'PAGO_COMPROBANTE_REGISTRADO', 'pago', p.id::text,
                 jsonb_build_object('metodo', 'YAPE', 'monto', p.precio)
            FROM unnest(${filas.map((f) => f.id)}::uuid[], ${filas.map((f) => f.precio)}::text[], ${filas.map((f) => f.minuto)}::int[],
                        ${filas.map((f) => f.registradoPor)}::uuid[]) AS p(id, precio, minuto, registrado_por)`;
        cuenta.sumar(nombre, 'auditoria', na);
      });
    }
  });

  // --- Multimedia vencida (026b, criterio 37) -----------------------------------------------------------------------------------------
  // Para que la limpieza de multimedia tenga trabajo en `tareas`: fotos `SUBIENDO` cuya subida venció hace más de un mes y fotos `ELIMINADA` con sus archivos
  // sin borrar, todas del mes anterior (no cuentan para el límite mensual de las subidas de k6) y de alumnos de la academia, subidas por sus entrenadores.
  // Los estados solo avanzan (disparador de la tabla, también para el dueño): nacen `SUBIENDO` y las eliminadas pasan por `VISIBLE` (aprobadas por el administrador, 041b). Sus archivos no existen
  // en el almacén de la siembra: `tareas` los crea en el almacén de su corrida antes de limpiar.
  await cronometro.medir(etiqueta('multimedia vencida'), async () => {
    const { subiendo, eliminadas } = multimediaVencidaDeLaAcademia(academia.alumnos.length);
    const anterior = sumarMeses(mesActual, -1);
    const dia = primerDia(anterior);
    const autores = idsEntrenadores.length > 0 ? idsEntrenadores : [idAdmin];
    const filas = Array.from({ length: subiendo + eliminadas }, (_, i) => ({
      id: randomUUID(),
      alumno: idsAlumnos[i % idsAlumnos.length] as string,
      autor: autores[i % autores.length] as string,
      archivo: randomUUID(),
      miniatura: randomUUID(),
      eliminada: i >= subiendo,
      minuto: 8 * 60 + i,
    }));
    await escribir(async (tx) => {
      const n = await tx.$executeRaw`
        INSERT INTO multimedia (id, academia_id, alumno_id, subido_por, tipo, anio, mes, estado, archivo_clave, miniatura_clave, ancho, alto,
                                clave_idempotencia, creado_en, actualizado_en)
        SELECT m.id, ${academiaId}::uuid, m.alumno, m.autor, 'FOTO'::tipo_multimedia, ${anterior.anio}::smallint, ${anterior.mes}::smallint,
               'SUBIENDO'::estado_multimedia,
               'academias/' || ${academiaId}::text || '/alumnos/' || m.alumno::text || '/multimedia/' || m.archivo::text || '.jpg',
               'academias/' || ${academiaId}::text || '/alumnos/' || m.alumno::text || '/multimedia/' || m.miniatura::text || '-min.jpg',
               1200, 900, gen_random_uuid(),
               ((${dia}::date + make_interval(mins => m.minuto))::timestamp AT TIME ZONE 'America/Lima'),
               ((${dia}::date + make_interval(mins => m.minuto))::timestamp AT TIME ZONE 'America/Lima')
          FROM unnest(${filas.map((f) => f.id)}::uuid[], ${filas.map((f) => f.alumno)}::uuid[], ${filas.map((f) => f.autor)}::uuid[],
                      ${filas.map((f) => f.archivo)}::uuid[], ${filas.map((f) => f.miniatura)}::uuid[], ${filas.map((f) => f.minuto)}::int[])
               AS m(id, alumno, autor, archivo, miniatura, minuto)`;
      cuenta.sumar(nombre, 'multimedia', n);
      const deLasEliminadas = filas.filter((f) => f.eliminada);
      if (deLasEliminadas.length > 0) {
        const ids = deLasEliminadas.map((f) => f.id);
        await tx.$executeRaw`
          UPDATE multimedia SET estado = 'VISIBLE'::estado_multimedia, resuelta_por = ${idAdmin}::uuid, resuelta_en = creado_en + interval '1 minute',
                                actualizado_en = creado_en + interval '1 minute'
           WHERE academia_id = ${academiaId}::uuid AND id = ANY(${ids}::uuid[])`;
        await tx.$executeRaw`
          UPDATE multimedia SET estado = 'ELIMINADA'::estado_multimedia, eliminada_en = creado_en + interval '1 day', eliminada_por = subido_por,
                                actualizado_en = creado_en + interval '1 day'
           WHERE academia_id = ${academiaId}::uuid AND id = ANY(${ids}::uuid[])`;
      }
    });
  });

  // --- Lo que k6 necesita de cada alumno ---------------------------------------------------------------------------------------------
  const alumnosDelManifiesto: AlumnoDelManifiesto[] = academia.alumnos.map((alumno) => ({
    id: idsAlumnos[alumno.indice] as string,
    dni: alumno.dni,
    apellidos: alumno.apellidos,
    nombres: alumno.nombres,
    qr: contenidoQr(tokens[alumno.indice] as string),
    nivel: alumno.nivel,
    clases: alumno.dias.map((dia) => idDeClase.get(claveDeClase(alumno.nivel, dia, alumno.hora)) as string),
    enFranjaPico: alumno.enFranjaPico,
    mensualidad:
      alumno.situacion === 'VIGENTE' ? 'VIGENTE' : alumno.situacion === 'VENCIDO' ? 'VENCIDA' : 'EN_VERIFICACION',
    debeCambiarClave: alumno.debeCambiarClave,
  }));
  return {
    nombreCorto: nombre,
    id: academiaId,
    apellidosMaternos: academia.apellidosMaternos,
    cuentas: [
      { dni: academia.personal.admin.dni, rol: 'ADMIN' },
      ...academia.personal.secretarias.map((p) => ({ dni: p.dni, rol: 'SECRETARIA' as const })),
      ...academia.personal.entrenadores.map((p) => ({ dni: p.dni, rol: 'ENTRENADOR' as const })),
    ],
    alumnos: alumnosDelManifiesto,
    entrenadorDeClase: Object.fromEntries(
      academia.clases.map((clase, i) => [
        idsClases[i] as string,
        academia.personal.entrenadores[clase.entrenador]?.dni as string,
      ]),
    ),
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// La siembra completa
// ---------------------------------------------------------------------------------------------------------------------------------

export interface OpcionesDeSiembra {
  readonly parametros: ParametrosDeSiembra;
  /** La conexión del dueño a la base de carga (no se imprime). */
  readonly urlCarga: string;
  /** La carpeta donde se escriben el manifiesto y el resumen (`resultados-carga/estado`). */
  readonly carpetaDeEstado: string;
  readonly registrar?: (texto: string) => void;
  /** `--mes-anterior-abierto` (026b): las matrículas del mes anterior quedan `VIGENTE`. */
  readonly mesAnteriorAbierto?: boolean;
}

/** Siembra la base de carga y escribe el manifiesto y el resumen. La base ya debe estar migrada y vacía (`carga:preparar`). */
export async function sembrar(opciones: OpcionesDeSiembra): Promise<ResultadoDeSiembra> {
  const registrar = opciones.registrar ?? ((texto: string) => console.log(texto));
  const siembra = generarSiembra(opciones.parametros);
  const cronometro = new Cronometro(registrar);
  const cuenta = new Cuenta();
  const claveDeCarga = randomBytes(15).toString('base64url');
  const ahoraIso = opciones.parametros.ahora.toISOString();
  const cliente = crearClienteDelDueno(opciones.urlCarga, { max: 6 });
  try {
    const claveHash = await cronometro.medir('hash de la clave (argon2, uno solo)', () => hashearClave(claveDeCarga));
    const mesAnteriorAbierto = opciones.mesAnteriorAbierto === true;
    const contexto: Contexto = {
      cliente,
      siembra,
      claveHash,
      claveDeCarga,
      ahoraIso,
      cuenta,
      cronometro,
      mesAnteriorAbierto,
    };
    const idsDeAcademias = await cronometro.medir('academias', () =>
      enPlataforma(cliente, async (tx) => {
        const ids: string[] = [];
        for (const academia of siembra.academias) {
          const filas = await tx.$queryRaw<{ id: string }[]>`
            INSERT INTO academias (id, nombre, nombre_corto, estado, creada_en, actualizada_en)
            VALUES (gen_random_uuid(), ${academia.nombre}, ${academia.nombreCorto}, 'ACTIVA'::estado_academia, ${ahoraIso}::timestamptz,
                    ${ahoraIso}::timestamptz)
            RETURNING id::text AS id`;
          const id = filas[0]?.id;
          if (!id) throw new Error('No se pudo crear una academia de carga.');
          ids.push(id);
        }
        return ids;
      }),
    );
    const resultados = await cronometro.medir('academias en paralelo (todo lo demás)', () =>
      Promise.allSettled(
        siembra.academias.map((academia, i) => sembrarAcademia(contexto, academia, idsDeAcademias[i] as string)),
      ),
    );
    const fallo = resultados.find((r) => r.status === 'rejected');
    if (fallo?.status === 'rejected')
      throw fallo.reason instanceof Error ? fallo.reason : new Error(String(fallo.reason));
    const academias = resultados
      .map((r) => (r.status === 'fulfilled' ? r.value : undefined))
      .filter((a): a is AcademiaDelManifiesto => a !== undefined);
    const manifiesto: Manifiesto = {
      version: VERSION_DEL_MANIFIESTO,
      generadoEn: new Date().toISOString(),
      semilla: opciones.parametros.semilla,
      ahora: ahoraIso,
      hoy: siembra.hoy,
      mesesDeHistoria: opciones.parametros.mesesDeHistoria,
      franjaPico: siembra.franjaPico,
      claveDeCarga,
      mesAnteriorAbierto,
      ultimaCorridaConQr: null,
      academias,
    };
    const resumen: Resumen = { version: VERSION_DEL_MANIFIESTO, tablas: cuenta.tablas, pasos: cronometro.pasos };
    fs.mkdirSync(opciones.carpetaDeEstado, { recursive: true });
    fs.writeFileSync(path.join(opciones.carpetaDeEstado, NOMBRE_DEL_MANIFIESTO), JSON.stringify(manifiesto));
    fs.writeFileSync(path.join(opciones.carpetaDeEstado, NOMBRE_DEL_RESUMEN), JSON.stringify(resumen, null, 1));
    return { manifiesto, resumen };
  } finally {
    await cliente.$disconnect();
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Línea de comandos
// ---------------------------------------------------------------------------------------------------------------------------------

function entreros(valor: string | undefined, porDefecto: number): number {
  return valor === undefined ? porDefecto : Number(valor);
}

export async function principal(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      semilla: { type: 'string' },
      ahora: { type: 'string' },
      academias: { type: 'string' },
      alumnos: { type: 'string' },
      'meses-historia': { type: 'string' },
      'mes-anterior-abierto': { type: 'boolean', default: false },
      estado: { type: 'string' },
    },
    strict: true,
  });
  const parametros: ParametrosDeSiembra = {
    semilla: entreros(values.semilla, SEMILLA_POR_DEFECTO),
    ahora: values.ahora === undefined ? new Date() : new Date(values.ahora),
    academias: entreros(values.academias, ACADEMIAS_POR_DEFECTO),
    alumnos: entreros(values.alumnos, ALUMNOS_POR_DEFECTO),
    mesesDeHistoria: entreros(values['meses-historia'], MESES_DE_HISTORIA_POR_DEFECTO),
  };
  const problemas = problemasDeParametros(parametros);
  if (problemas.length > 0) {
    console.error(problemas.join('\n'));
    return 2;
  }
  try {
    const entorno = leerEntornoDeCarga();
    const inicio = performance.now();
    const franja = generarSiembra(parametros).franjaPico;
    console.log(
      franja
        ? `Franja pico: día ${franja.diaSemana} a las ${String(franja.hora).padStart(2, '0')}:00 (Lima).`
        : 'Sin franja pico: hoy no hay clases en curso (domingo o fuera de 08:00 a 19:40 de Lima); el escenario de QR no podrá correr.',
    );
    const { resumen } = await sembrar({
      parametros,
      urlCarga: entorno.urlCarga,
      carpetaDeEstado: path.resolve(values.estado ?? path.join('resultados-carga', 'estado')),
      mesAnteriorAbierto: values['mes-anterior-abierto'],
    });
    const total = Object.values(resumen.tablas).reduce(
      (suma, tablas) => suma + Object.values(tablas).reduce((a, b) => a + b, 0),
      0,
    );
    console.log(`Siembra terminada: ${total} filas en ${((performance.now() - inicio) / 1000).toFixed(1)} s.`);
    return 0;
  } catch (error) {
    if (error instanceof ErrorDeEntornoDeCarga || error instanceof ErrorDeCapacidad) {
      console.error(error.message);
      return 2;
    }
    console.error('La siembra falló:', error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (require.main === module) {
  principal(process.argv.slice(2)).then(
    (codigo) => {
      process.exitCode = codigo;
    },
    (error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
