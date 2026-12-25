// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { alumnoCon, type Escenario039c, irA, M, prepararEscenario039c, renovar, type Titular } from './escenario';

// Spec 039, criterio 48 (crítico, sección 2.1, D-14, D-29): renovar varios meses y cambiar el horario en adelante, `ADMIN` y `SECRETARIA`; liberar, solo `ADMIN`. El alumno y el apoderado, el entrenador y el
// Superadmin no.

type Quien = 'admin' | 'secretaria' | 'entrenador' | 'alumno' | 'superadmin' | 'sinSesion' | 'secretariaB' | 'adminB';

interface Operacion {
  nombre: string;
  permitidos: Partial<Record<Quien, number>>;
  enviar: (cookie: string | undefined) => Promise<RespuestaApi>;
}

describe('039c, permisos', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;
  let alumno: Titular;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    cookies = await irA(ctx, esc, '2026-12-28');
    // Ningún cobro sin la caja propia abierta (D-39): `irA` abre la de la secretaria; la del administrador se abre aquí.
    await crearCajaDePrueba(A(), esc.e.adminA.id, { fecha: '2026-12-28', monto_inicial: '100.00' });
    alumno = await alumnoCon(esc, { pagados: [M, '2027-01'], clases: [esc.martes07] });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  function cookieDe(quien: Quien): string | undefined {
    const ahora = ctx.reloj.ahora();
    if (quien === 'sinSesion') return undefined;
    if (quien === 'superadmin') return cookieDeSesion(esc.e.superadmin, ahora);
    return cookies[quien];
  }

  /** El estado y el código esperado de quien no puede. */
  const NEGADOS: Partial<Record<Quien, [number, string]>> = {
    entrenador: [403, 'SIN_PERMISO'],
    alumno: [403, 'SIN_PERMISO'],
    superadmin: [401, 'NO_AUTENTICADO'],
    sinSesion: [401, 'NO_AUTENTICADO'],
  };

  const operaciones: () => Operacion[] = () => [
    {
      nombre: 'renovar varios meses en efectivo',
      permitidos: { admin: 201, secretaria: 201 },
      enviar: (cookie) => renovar(ctx, esc, cookie, alumno.alumnoId, { mes: '2027-02', meses: 3 }),
    },
    {
      nombre: 'renovar varios meses con un Yape',
      permitidos: { admin: 201, secretaria: 201 },
      enviar: (cookie) => renovar(ctx, esc, cookie, alumno.alumnoId, { mes: '2027-02', meses: 2, via: 'YAPE' }),
    },
    {
      nombre: 'cambiar el horario en adelante',
      permitidos: { admin: 200, secretaria: 200 },
      enviar: (cookie) =>
        cambiarHorario(ctx, cookie, alumno.matriculaIds[0] as string, [esc.lunes07.id], {
          aplicarA: 'DESDE_ESTE_MES',
        }),
    },
    {
      nombre: 'liberar meses',
      permitidos: { admin: 200 },
      enviar: (cookie) =>
        ctx.http.post(
          `/api/alumnos/${alumno.alumnoId}/meses-pagados/liberacion`,
          { desde: '2027-01', motivo: 'Se retira de la academia' },
          { cookie },
        ),
    },
  ];

  const NOMBRES = [
    'renovar varios meses en efectivo',
    'renovar varios meses con un Yape',
    'cambiar el horario en adelante',
    'liberar meses',
  ];

  describe.each(NOMBRES)('%s', (nombre) => {
    const operacion = () => operaciones().find((o) => o.nombre === nombre) as Operacion;

    it.each(['admin', 'secretaria'] as const)('%s', async (quien) => {
      const esperado = operacion().permitidos[quien] ?? 403;

      const respuesta = await operacion().enviar(cookieDe(quien));

      expect(respuesta.status, respuesta.texto).toBe(esperado);
      if (esperado === 403) expect(respuesta.body?.['codigo']).toBe('SIN_PERMISO');
    });

    it.each(Object.keys(NEGADOS) as Quien[])('%s no puede, y no se escribe nada', async (quien) => {
      const antes = await instantaneaDeLaAcademia(A());

      const respuesta = await operacion().enviar(cookieDe(quien));

      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual(NEGADOS[quien]);
      expect(await instantaneaDeLaAcademia(A())).toBe(antes);
    });

    it.each(['secretariaB', 'adminB'] as const)('%s (otra academia) no toca nada de A', async (quien) => {
      const antes = await instantaneaDeLaAcademia(A());

      const respuesta = await operacion().enviar(cookieDe(quien));

      expect([403, 404], respuesta.texto).toContain(respuesta.status);
      expect(await instantaneaDeLaAcademia(A())).toBe(antes);
    });
  });
});
