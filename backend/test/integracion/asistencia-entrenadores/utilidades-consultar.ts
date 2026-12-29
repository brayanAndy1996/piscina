// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { crearCajaDePrueba } from '../../utilidades/caja';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import { type EstadoClase, sembrarClase } from '../../utilidades/escenario-clases-particulares';
import type { Objeto } from '../../utilidades/inscripciones';
import { rutasRegistradas, type UsuarioDePrueba } from '../../utilidades/usuarios';
import { type Clase, enLima, type Escenario035, filaDeAsistencia, filaDeFalta, insertar } from './utilidades';

/**
 * Utilidades de las pruebas protegidas de la 035b (R6 «Asistencia de entrenadores» y «Mi asistencia», criterios 23 a 28). Como las de la 035a, solo
 * usan SQL, HTTP y los contratos públicos: no importan nada de la implementación.
 *
 * Lo que `spec.md` no fija y estas pruebas fijan: los nombres de las claves de las dos respuestas (`CLAVES_*`), siguiendo los de la 034
 * (`porEntrenador`, `totales`, `filtros`, `generadoEn`, `alcance`) y los de la asistencia de la 035a (`horaLlegada`, `estadoLlegada`, `metodo`).
 */

export const RUTA_R6 = '/api/reportes/asistencia-entrenadores';
export const RUTA_R6_XLSX = `${RUTA_R6}/xlsx`;
export const RUTA_R6_PDF = `${RUTA_R6}/pdf`;
export const RUTAS_R6 = [RUTA_R6, RUTA_R6_XLSX, RUTA_R6_PDF] as const;
export const RUTA_MI_ASISTENCIA = '/api/mi-horario/mi-asistencia';

export const CLAVES_R6 = [
  'alcance',
  'desde',
  'filtros',
  'generadoEn',
  'hasta',
  'porEntrenador',
  'registros',
  'reporte',
  'totales',
];
export const CLAVES_DE_CIFRAS = ['dictadas', 'faltas', 'faltasReemplazadas', 'particulares', 'reemplazos', 'tardanzas'];
export const CLAVES_DE_POR_ENTRENADOR = [...CLAVES_DE_CIFRAS, 'entrenador'].sort();
export const CLAVES_DEL_REGISTRO = [
  'clase',
  'entrenador',
  'estadoLlegada',
  'fecha',
  'horaFin',
  'horaInicio',
  'horaLlegada',
  'metodo',
  'reemplazadoPor',
  'resultado',
];
export const CLAVES_DE_PERSONA = ['apellidos', 'nombres'];

export const SIN_CIFRAS = {
  dictadas: 0,
  reemplazos: 0,
  tardanzas: 0,
  faltas: 0,
  faltasReemplazadas: 0,
  particulares: 0,
};

/** Sin esto, el 404 de una ruta que no existe (o el 401 del guardia global) haría pasar pruebas por casualidad. */
export function exigirRutas035b(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  const faltan = [...RUTAS_R6, RUTA_MI_ASISTENCIA]
    .map((ruta) => `GET ${ruta}`)
    .filter((ruta) => !registradas.includes(ruta));
  expect(faltan, 'Falta la funcionalidad de la 035b: estas rutas no están registradas').toEqual([]);
}

// ---------------------------------------------------------------------------------------------------------------------
// Las respuestas
// ---------------------------------------------------------------------------------------------------------------------

export interface PersonaDeR6 {
  nombres: string;
  apellidos: string;
}

export interface RegistroDeR6 {
  fecha: string;
  clase: { id: string; nivel: string };
  horaInicio: string;
  horaFin: string;
  entrenador: PersonaDeR6;
  resultado: string;
  horaLlegada: string | null;
  estadoLlegada: string | null;
  metodo: string | null;
  reemplazadoPor: PersonaDeR6 | null;
}

export interface CifrasDeR6 {
  dictadas: number;
  reemplazos: number;
  tardanzas: number;
  faltas: number;
  faltasReemplazadas: number;
  particulares: number;
}

export interface RespuestaR6 {
  reporte: string;
  desde: string;
  hasta: string;
  generadoEn: string;
  alcance: string;
  filtros: Objeto | null;
  porEntrenador: (CifrasDeR6 & { entrenador: PersonaDeR6 })[];
  registros: RegistroDeR6[];
  totales: CifrasDeR6;
}

export interface MiRegistro {
  fecha: string;
  clase: { id: string; nivel: string };
  horaInicio: string;
  horaFin: string;
  resultado: string;
  horaLlegada: string | null;
  estadoLlegada: string | null;
  reemplazada: boolean;
}

export interface MiAsistencia {
  mes: string;
  registros: MiRegistro[];
  totales: CifrasDeR6;
}

export interface Respuesta035b {
  status: number;
  body: Objeto | null;
  texto: string;
  cacheControl: string | null;
}

export type Lector = (ruta: string, cookie: string) => Promise<Respuesta035b>;

/** La aplicación de las pruebas de marcar (`AppCarnet`) recibe la cookie en un objeto. */
export const lectorDeCarnet =
  (ctx: Pick<AppCarnet, 'http'>): Lector =>
  (ruta, cookie) =>
    ctx.http.get(ruta, { cookie });

export async function cuerpoDe<T>(leer: Lector, ruta: string, cookie: string): Promise<T> {
  const respuesta = await leer(ruta, cookie);
  expect(respuesta.status, `${ruta}: HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(200);
  expect(respuesta.cacheControl, ruta).toContain('no-store');
  return respuesta.body as unknown as T;
}

export const rutaR6 = (consulta = ''): string => `${RUTA_R6}${consulta}`;
export const rutaMia = (mes: string, resto = ''): string => `${RUTA_MI_ASISTENCIA}?mes=${mes}${resto}`;

/** `apellidos fecha hora resultado llegada puntualidad método quién-reemplazó`, ordenadas: el orden de los registros no está fijado. */
export const lineasDeR6 = (respuesta: Pick<RespuestaR6, 'registros'>): string[] =>
  respuesta.registros
    .map((r) =>
      [
        r.entrenador.apellidos,
        r.fecha,
        r.horaInicio,
        r.resultado,
        r.horaLlegada ?? '-',
        r.estadoLlegada ?? '-',
        r.metodo ?? '-',
        r.reemplazadoPor?.apellidos ?? '-',
      ].join(' '),
    )
    .sort();

/** `fecha hora resultado llegada puntualidad [reemplazada]`, ordenadas. */
export const lineasMias = (respuesta: Pick<MiAsistencia, 'registros'>): string[] =>
  respuesta.registros
    .map((r) =>
      [
        r.fecha,
        r.horaInicio,
        r.resultado,
        r.horaLlegada ?? '-',
        r.estadoLlegada ?? '-',
        r.reemplazada ? 'reemplazada' : '-',
      ].join(' '),
    )
    .sort();

const textoDeCifras = (c: CifrasDeR6): string =>
  `dictadas=${c.dictadas} reemplazos=${c.reemplazos} tardanzas=${c.tardanzas} faltas=${c.faltas} reemplazadas=${c.faltasReemplazadas} particulares=${c.particulares}`;

export const cifrasPorEntrenador = (respuesta: RespuestaR6): string[] =>
  respuesta.porEntrenador.map((fila) => `${fila.entrenador.apellidos} ${textoDeCifras(fila)}`).sort();

/** Las cifras de «Por entrenador» y «totales» salen de los registros de la misma respuesta (las particulares, aparte). */
export function exigirCifrasCoherentes(respuesta: RespuestaR6): void {
  const contar = (registros: readonly RegistroDeR6[]) => ({
    dictadas: registros.filter((r) => r.resultado === 'DICTADA').length,
    reemplazos: registros.filter((r) => r.resultado === 'REEMPLAZO').length,
    tardanzas: registros.filter((r) => r.resultado === 'DICTADA' && r.estadoLlegada === 'TARDE').length,
    faltas: registros.filter((r) => r.resultado === 'FALTA').length,
    faltasReemplazadas: registros.filter((r) => r.resultado === 'FALTA' && r.reemplazadoPor !== null).length,
  });
  for (const fila of respuesta.porEntrenador) {
    const suyos = respuesta.registros.filter((r) => r.entrenador.apellidos === fila.entrenador.apellidos);
    expect(fila, `cifras de ${fila.entrenador.apellidos}`).toMatchObject(contar(suyos));
  }
  for (const registro of respuesta.registros) {
    expect(
      respuesta.porEntrenador.map((f) => f.entrenador.apellidos),
      'cada persona con registros tiene su fila en «Por entrenador»',
    ).toContain(registro.entrenador.apellidos);
  }
  expect(respuesta.totales, 'totales').toEqual({
    ...contar(respuesta.registros),
    particulares: respuesta.porEntrenador.reduce((suma, fila) => suma + fila.particulares, 0),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Siembras directas (lo que R6 y «Mi asistencia» leen: las filas registradas)
// ---------------------------------------------------------------------------------------------------------------------

export async function sembrarDictada(
  esc: Escenario035,
  clase: Clase,
  fecha: string,
  sobre: { llegada?: string; tarde?: boolean; motivo?: string; entrenadorId?: string } = {},
): Promise<string> {
  const id = randomUUID();
  const llegada = enLima(fecha, sobre.llegada ?? clase.horaInicio);
  await insertar('propietario', 'asistencias_entrenador', clase.academiaId, {
    ...filaDeAsistencia(esc, clase, {
      id,
      fecha,
      entrenador_id: sobre.entrenadorId ?? clase.entrenadorId,
      llegada_en: llegada,
      registrado_en: llegada,
      estado_llegada: sobre.tarde ? 'TARDE' : 'PUNTUAL',
      metodo: sobre.motivo === undefined ? 'QR' : 'MANUAL',
      motivo: sobre.motivo,
    }),
  });
  return id;
}

export async function sembrarReemplazo(
  esc: Escenario035,
  clase: Clase,
  fecha: string,
  quien: UsuarioDePrueba,
  motivo = 'Cubrió la clase',
): Promise<string> {
  const id = randomUUID();
  const llegada = enLima(fecha, clase.horaInicio);
  await insertar('propietario', 'asistencias_entrenador', clase.academiaId, {
    ...filaDeAsistencia(esc, clase, {
      id,
      fecha,
      entrenador_id: quien.id,
      tipo: 'REEMPLAZO',
      llegada_en: llegada,
      registrado_en: llegada,
      estado_llegada: undefined,
      metodo: 'MANUAL',
      motivo,
    }),
  });
  return id;
}

export async function sembrarFaltaDe(clase: Clase, fecha: string, sobre: Objeto = {}): Promise<void> {
  await insertar(
    'propietario',
    'faltas_entrenador',
    clase.academiaId,
    filaDeFalta(clase, { fecha, registrada_en: enLima(fecha, clase.horaFin), ...sobre }),
  );
}

export const anulada = (esc: Escenario035, fecha: string, motivo: string) => ({
  anulada_en: enLima(fecha, '21:00'),
  anulada_por: esc.secretaria.id,
  motivo_anulacion: motivo,
});

/**
 * Una clase particular de A con su pago, como la siembra de la 016 (`sembrarClase`): `REALIZADA` cuenta en R6 y en R10; los demás estados, no.
 */
export async function sembrarParticularDe016(
  esc: Escenario035,
  entrenadorId: string,
  fecha: string,
  hora: string,
  estado: EstadoClase = 'REALIZADA',
): Promise<void> {
  const sembradora = {
    e: {
      A: esc.A,
      B: esc.B,
      adminA: esc.admin,
      adminB: esc.adminB,
      secretariaA: esc.secretaria,
      secretariaB: esc.secretariaB,
      entrenadorA: esc.e1,
      lunesB: { entrenador_id: esc.e1B.id },
    },
  } as unknown as Parameters<typeof sembrarClase>[0];
  await sembrarClase(sembradora, { entrenadorId, fecha, horaInicio: hora, estado });
}

/** La caja abierta que necesita el pago de una particular (una vez por escenario). */
export async function abrirCaja035(esc: Escenario035): Promise<void> {
  await crearCajaDePrueba(esc.A.id, esc.secretaria.id);
}
