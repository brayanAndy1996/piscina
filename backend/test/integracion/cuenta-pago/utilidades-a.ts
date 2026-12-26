// spec: 043-pagos-pendientes (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarAlumno } from '../../utilidades/escenario-carnet';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';
import { alumnoCon, type Escenario039c, type OpcionesDeTitular, type Titular } from '../cobro-039c/escenario';

/**
 * Utilidades de las pruebas de la 043a (criterios 1 a 5 y 13) sobre el escenario de la 039c: academias A y B, plan de S/ 100 de una vez por semana y las clases del lunes y el martes a las 07:00. El estado de una cuenta se observa por los contratos públicos:
 * `GET /api/mi-cuenta` (el alumno) y `GET /api/mi-panel`, que con la cuenta bloqueada es 403 `CUENTA_BLOQUEADA_POR_PAGO` (criterio 6). Solo SQL, HTTP y contratos.
 */

export type EstadoDeCuenta = 'BLOQUEADA' | 'SIN_AVISO' | 'EN_REVISION' | 'RENUEVA' | 'POR_BLOQUEAR';

export interface CuentaDeAlumno {
  usuarioId: string;
  academiaId: string;
}

export type Alumna = Titular & CuentaDeAlumno;

/** Le da a un alumno sembrado su cuenta `ALUMNO` (la del DNI), como la que crea el primer pago confirmado. */
export async function darCuenta(academiaId: string, alumnoId: string, dni: string): Promise<CuentaDeAlumno> {
  const usuario = await crearUsuarioDePrueba({ academiaId, rol: 'ALUMNO', dni });
  await cambiarAlumno(academiaId, alumnoId, { usuario_id: usuario.id });
  return { usuarioId: usuario.id, academiaId };
}

/** Un alumno de A con esos meses pagados y su cuenta. */
export async function alumnaCon(
  esc: Escenario039c,
  pagados: readonly string[],
  opciones: Omit<OpcionesDeTitular, 'pagados'> = {},
): Promise<Alumna> {
  const titular = await alumnoCon(esc, { pagados, ...opciones });
  const cuenta = await darCuenta(opciones.academiaId ?? esc.e.A.id, titular.alumnoId, titular.dni);
  return { ...titular, ...cuenta };
}

/** Fija el reloj en el día y la hora de Lima (`HH:MM` o `HH:MM:SS.mmm`). */
export function fijar(ctx: AppCarnet, dia: string, hora = '10:00'): void {
  ctx.reloj.fijar(enLima(dia, hora));
}

/** La sesión de la cuenta, firmada en el instante del reloj de la prueba. */
export const cookieDeCuenta = (ctx: AppCarnet, cuenta: CuentaDeAlumno): string =>
  cookieDeUsuario({ id: cuenta.usuarioId, academiaId: cuenta.academiaId, rol: 'ALUMNO' }, ctx.reloj.ahora());

export const miCuenta = (ctx: AppCarnet, cuenta: CuentaDeAlumno) =>
  ctx.http.get('/api/mi-cuenta', { cookie: cookieDeCuenta(ctx, cuenta) });

export const miPanel = (ctx: AppCarnet, cuenta: CuentaDeAlumno) =>
  ctx.http.get('/api/mi-panel', { cookie: cookieDeCuenta(ctx, cuenta) });

export const fichaDeCuenta = (ctx: AppCarnet, cookie: string, alumnoId: string) =>
  ctx.http.get(`/api/alumnos/${alumnoId}/cuenta`, { cookie });

export const cuerpo200 = (respuesta: RespuestaApi): Objeto => {
  expect(respuesta.status, `HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 400)}`).toBe(200);
  return respuesta.body as Objeto;
};

const diaDeLima = (instante: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(instante);

/**
 * El estado de la cuenta en el instante del reloj: `mi-cuenta` da `estado` y `diasParaBloqueo`, y el panel responde 200 o, solo si está bloqueada, 403 `CUENTA_BLOQUEADA_POR_PAGO`. Devuelve el cuerpo de `mi-cuenta`.
 */
export async function comprobarCuenta(
  ctx: AppCarnet,
  cuenta: CuentaDeAlumno,
  estado: EstadoDeCuenta,
  dias: number | null = null,
): Promise<Objeto> {
  const cuando = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(ctx.reloj.ahora());
  const respuesta = await miCuenta(ctx, cuenta);
  expect(respuesta.status, `${cuando}: mi-cuenta ${respuesta.texto.slice(0, 300)}`).toBe(200);
  const cuerpo = respuesta.body as Objeto;
  expect([cuerpo['estado'], cuerpo['diasParaBloqueo'] ?? null], `${cuando}: estado y días`).toEqual([estado, dias]);
  expect(cuerpo['hoy'], `${cuando}: hoy de Lima`).toBe(diaDeLima(ctx.reloj.ahora()));
  const panel = await miPanel(ctx, cuenta);
  expect([panel.status, panel.body?.['codigo'] ?? null], `${cuando}: acceso al panel`).toEqual(
    estado === 'BLOQUEADA' ? [403, 'CUENTA_BLOQUEADA_POR_PAGO'] : [200, null],
  );
  return cuerpo;
}

export interface FilaDeBloqueo {
  alumno_id: string;
  reactivada_en: Date | null;
}

export async function bloqueosDe(academiaId: string): Promise<FilaDeBloqueo[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT alumno_id::text AS alumno_id, reactivada_en FROM bloqueos_cuenta WHERE academia_id = $1::uuid ORDER BY creado_en, id',
    [academiaId],
    { academiaId },
  );
  return rows as FilaDeBloqueo[];
}

/** Guarda, como dueño, un bloqueo abierto (el que deja un pago de una cuenta bloqueada). Devuelve su id. */
export async function sembrarBloqueo(
  academiaId: string,
  alumnoId: string,
  datos: { desde?: string; pagadoHasta?: string | null } = {},
): Promise<string> {
  const id = randomUUID();
  await ejecutarComo(
    'propietario',
    `INSERT INTO bloqueos_cuenta (id, academia_id, alumno_id, bloqueada_desde, pagado_hasta, creado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, TIMESTAMPTZ '2027-02-20 10:00:00-05')`,
    [
      id,
      academiaId,
      alumnoId,
      datos.desde ?? '2027-02-16',
      datos.pagadoHasta === undefined ? '2027-01-31' : datos.pagadoHasta,
    ],
    { academiaId },
  );
  return id;
}

/** Cierra, como dueño, un bloqueo abierto. */
export async function cerrarBloqueo(
  academiaId: string,
  bloqueoId: string,
  usuarioId: string,
  cuando = '2027-02-25T15:00:00.000Z',
): Promise<void> {
  await ejecutarComo(
    'propietario',
    'UPDATE bloqueos_cuenta SET reactivada_en = $3, reactivada_por = $4::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
    [academiaId, bloqueoId, cuando, usuarioId],
    { academiaId },
  );
}

/** «Liberar meses» (039c) por la API, desde `desde` (`AAAA-MM`). */
export async function liberar(ctx: AppCarnet, cookie: string, alumnoId: string, desde: string): Promise<void> {
  const respuesta = await ctx.http.post(
    `/api/alumnos/${alumnoId}/meses-pagados/liberacion`,
    { desde, motivo: 'Se retira de la academia' },
    { cookie },
  );
  expect(respuesta.status, `liberar desde ${desde}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
}
