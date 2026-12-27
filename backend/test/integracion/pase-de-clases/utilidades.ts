// spec: 045-clases-extra (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { sembrarCobro } from '../../utilidades/cobros';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import { cuerpoHabilitacion, habilitarApi } from '../../utilidades/escenario-recuperables';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';
import { rutasRegistradas } from '../../utilidades/usuarios';
import {
  ABRIL,
  type AlumnoExtra,
  alumnoDeMarzo,
  enLima,
  type Escenario045,
  lmv,
  type OpcionesDeAlumnoExtra,
  prepararEscenarioDe045,
} from '../clases-extra/utilidades';

/**
 * Utilidades de las pruebas protegidas de la 045b (pase de clases al mes siguiente y avisos en pantalla, criterios 25 a 32). Solo SQL, HTTP y los contratos públicos de `specs/045-clases-extra/spec.md`: no importan nada de la implementación.
 * Reutilizan el escenario de la 045a (A y B con sus usuarios, el plan, las clases con cupo 20 y la caja).
 *
 * Fechas: el mes de origen es marzo de 2027 y el mes en curso, abril (el 1 de abril es jueves). El «ahora» por defecto de estas pruebas es el 01/04 a las 10:00 de Lima.
 */

export const VIE2_ABR = '2027-04-02';
export const LUN5_ABR = '2027-04-05';
export const MAR6_ABR = '2027-04-06';
export const MIE7_ABR = '2027-04-07';
export const VIE16_ABR = '2027-04-16';
export const LUN19_ABR = '2027-04-19';
export const VIE30_ABR = '2027-04-30';
export const SAB1_MAY = '2027-05-01';

export const AHORA_ABRIL = enLima('2027-04-01', '10:00');

export const RUTA_POR_COMPLETAR = '/api/clases-por-completar';
export const RUTA_POR_PROGRAMAR = '/api/mi-panel/clases-por-programar';

const RUTAS_DE_LA_045B: readonly string[] = [`GET ${RUTA_POR_COMPLETAR}`, `GET ${RUTA_POR_PROGRAMAR}`];

/** Falla con un mensaje claro si alguna de las dos lecturas de la 045b no existe (sin ella, el 401 del guardia global o el 404 darían falsos positivos). */
export function exigirRutasDe045b(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const ruta of RUTAS_DE_LA_045B) {
    if (!registradas.includes(ruta)) {
      throw new Error(`Falta la funcionalidad de la 045b: la ruta ${ruta} no está registrada.`);
    }
  }
}

export async function prepararEscenarioDe045b(
  ctx: AppCarnet,
  opciones: { rutasDeAvisos?: boolean } = {},
): Promise<Escenario045> {
  if (opciones.rutasDeAvisos) exigirRutasDe045b(ctx.app);
  return prepararEscenarioDe045(ctx);
}

// ---------------------------------------------------------------------------------------------------------------------
// Alumnos con marzo cerrado y, si pagó, abril
// ---------------------------------------------------------------------------------------------------------------------

/** Deja la matrícula de marzo `FINALIZADA` y al alumno `ALUMNO_VENCIDO` (lo que hace el cierre de mes con quien no renovó). */
export async function cerrarMarzo(a: AlumnoExtra): Promise<void> {
  await ejecutarComo(
    'propietario',
    `UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [a.academiaId, a.matriculaId],
    { academiaId: a.academiaId },
  );
  await ejecutarComo(
    'propietario',
    `UPDATE alumnos SET estado = 'ALUMNO_VENCIDO'::estado_alumno WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [a.academiaId, a.alumnoId],
    { academiaId: a.academiaId },
  );
}

/** Un alumno con marzo ya cerrado: 12 clases y, por defecto, 9 usadas (3 no usadas). */
export async function alumnoConMarzoCerrado(esc: Escenario045, o: OpcionesDeAlumnoExtra = {}): Promise<AlumnoExtra> {
  const a = await alumnoDeMarzo(esc, { usadas: 9, ...o });
  await cerrarMarzo(a);
  return a;
}

/** La mensualidad de abril `VIGENTE` (pagada) del alumno, con 12 clases y su horario (por defecto, lunes, miércoles y viernes a las 18:00). Devuelve su id. */
export async function pagarAbril(
  esc: Escenario045,
  a: AlumnoExtra,
  opciones: { usadas?: number; claseIds?: readonly string[] } = {},
): Promise<string> {
  const esB = a.academiaId === esc.e.B.id;
  const cobro = await sembrarCobro({
    academiaId: a.academiaId,
    planId: esB ? esc.e.planB.id : esc.e.plan.id,
    claseIds: opciones.claseIds ?? (esB ? [esc.e.lunesB.id, esc.e.miercolesB.id, esc.e.viernesB.id] : lmv(esc)),
    desde: ABRIL,
    meses: 1,
    conSolicitud: false,
    estado: 'VIGENTE',
    estadoAlumno: 'ALUMNO_ACTIVO',
    clasesTotales: 12,
    precioPlan: '120.00',
    creadoEn: enLima('2027-03-25', '10:00'),
    alumnoId: a.alumnoId,
    dni: a.dni,
  });
  const matriculaId = cobro.matriculaIds[0] as string;
  await ejecutarComo(
    'propietario',
    `UPDATE matriculas SET clases_usadas = $3::smallint WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [a.academiaId, matriculaId, opciones.usadas ?? 0],
    { academiaId: a.academiaId },
  );
  await ejecutarComo(
    'propietario',
    `UPDATE alumnos SET estado = 'ALUMNO_ACTIVO'::estado_alumno WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [a.academiaId, a.alumnoId],
    { academiaId: a.academiaId },
  );
  return matriculaId;
}

/** El pase (la habilitación de la 018a): por defecto, 2 clases hasta el 30/04/2027. */
export const pasar = (
  ctx: Pick<AppCarnet, 'http'>,
  cookie: string | undefined,
  alumnoId: string,
  sobre: Objeto = {},
): Promise<RespuestaApi> =>
  habilitarApi(ctx, cookie, alumnoId, cuerpoHabilitacion({ cantidad: 2, fechaLimite: VIE30_ABR, ...sobre }));

/** El cuerpo de un 200 de una lectura de avisos. */
export function cuerpo200(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): Objeto {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as Objeto;
}
