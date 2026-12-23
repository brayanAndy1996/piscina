// spec: 042-edicion-datos-alumno (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import { cuerpoDesde, enviarDatos, leerDatos } from './datos-alumno-042';
import { type ClienteInscripciones, type Objeto, rutaPublica } from './inscripciones';
import type { Retenedor } from './planes-clases';

/**
 * Lo que comparten las pruebas del DNI y la cuenta de la 042 (criterios 12 a 20): enviar un cambio, ingresar, retener para las carreras
 * deterministas y comprobar que ningún DNI quedó repetido ni desalineado. Solo usa SQL, HTTP y los contratos públicos.
 */

export interface Resp {
  status: number;
  body: Objeto;
  texto: string;
}

export const resumen = (r: Resp): [number, unknown] => [r.status, r.body['codigo']];
export const detalles = (r: Resp): unknown => r.body['detalles'];

/** El `PUT` como promesa de verdad (supertest es perezoso y no tiene `finally`). */
export async function putDatos(
  app: NestExpressApplication,
  alumnoId: string,
  cuerpo: unknown,
  cookie: string,
): Promise<Resp> {
  const r = await enviarDatos(app, alumnoId, cuerpo, cookie);
  return { status: r.status, body: (r.body ?? {}) as Objeto, texto: r.text ?? JSON.stringify(r.body) };
}

/** Lee ahora (antes de cualquier retención) y devuelve quien envía, más tarde, el cambio de DNI de esa lectura. */
export async function prepararCambioDeDni(
  app: NestExpressApplication,
  alumnoId: string,
  cookie: string,
  dni: string,
): Promise<() => Promise<Resp>> {
  const cuerpo = cuerpoDesde(await leerDatos(app, alumnoId, cookie), { alumno: { dni } });
  return () => putDatos(app, alumnoId, cuerpo, cookie);
}

/** Cambia el DNI y exige 200. */
export async function cambiarDni(
  app: NestExpressApplication,
  alumnoId: string,
  cookie: string,
  dni: string,
): Promise<Resp> {
  const respuesta = await (await prepararCambioDeDni(app, alumnoId, cookie, dni))();
  expect(respuesta.status, `PUT del DNI: ${respuesta.texto}`).toBe(200);
  return respuesta;
}

// ---------------------------------------------------------------------------------------------------------------------
// Sesión
// ---------------------------------------------------------------------------------------------------------------------

export function ingresar(http: ClienteInscripciones, dni: string, clave: string, nombreCorto = 'academia-a') {
  return http.post(rutaPublica(nombreCorto, '/sesion'), { usuario: dni, clave });
}

/** El valor para la cabecera `Cookie` de una respuesta de ingreso. */
export function cookieDelIngreso(respuesta: { headers: Headers; status: number; texto: string }): string {
  expect(respuesta.status, `ingreso: ${respuesta.texto}`).toBe(200);
  const cookie = respuesta.headers.get('set-cookie')?.split(';')[0];
  expect(cookie, 'el ingreso no devolvió la cookie').toMatch(/^aq_sesion=./);
  return cookie as string;
}

export const debeCambiarEn = (respuesta: { body: Objeto | null }): unknown =>
  (respuesta.body?.['usuario'] as Objeto | undefined)?.['debeCambiarClave'];

// ---------------------------------------------------------------------------------------------------------------------
// Retenciones para `conRetencion`
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Deja leer y bloquear filas de `alumnos` y `usuarios`, pero nadie puede escribirlas: cada operación llega hasta su primera escritura
 * con todos sus bloqueos tomados. No depende de cómo bloquee la implementación.
 */
export async function retenerEscrituras(retenedor: Retenedor): Promise<void> {
  await retenedor.consultar('LOCK TABLE public.alumnos, public.usuarios IN SHARE MODE');
}

/** El bloqueo consultivo de un DNI, documentado en `docs/arquitectura.md` (007, DT-16). */
export function retenerDni(academiaId: string, dni: string) {
  return async (retenedor: Retenedor): Promise<void> => {
    await retenedor.consultar('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1::text, 0))', [
      `inscripcion-dni:${academiaId}:${dni}`,
    ]);
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Coherencia
// ---------------------------------------------------------------------------------------------------------------------

/** Ningún alumno con un DNI y su cuenta con otro, y ningún DNI en dos personas (alumnos y personal) de la academia. */
export async function exigirDnisCoherentes(academiaId: string): Promise<void> {
  const desalineados = await ejecutarComo(
    'propietario',
    `SELECT a.dni AS alumno, u.dni AS cuenta FROM alumnos a
       JOIN usuarios u ON u.academia_id = a.academia_id AND u.id = a.usuario_id
      WHERE a.academia_id = $1::uuid AND a.dni <> u.dni`,
    [academiaId],
    { academiaId },
  );
  expect(desalineados.rows, 'un alumno y su cuenta tienen DNI distintos').toEqual([]);
  const repetidos = await ejecutarComo(
    'propietario',
    `SELECT dni, count(*)::int AS personas FROM (
        SELECT dni FROM alumnos WHERE academia_id = $1::uuid
        UNION ALL
        SELECT u.dni FROM usuarios u WHERE u.academia_id = $1::uuid
           AND NOT EXISTS (SELECT 1 FROM alumnos a WHERE a.academia_id = u.academia_id AND a.usuario_id = u.id)
     ) t GROUP BY dni HAVING count(*) > 1`,
    [academiaId],
    { academiaId },
  );
  expect(repetidos.rows, 'dos personas con el mismo DNI').toEqual([]);
}
