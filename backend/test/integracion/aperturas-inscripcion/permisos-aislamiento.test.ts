// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 22 y 24; D-43 punto 9, aprobada por Bryan el 22/12/2026): la ocupación y la prioridad son por día y hora y el formulario trae `horas` (0 sin lugar).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACCION_APERTURA,
  aperturaDe,
  aperturasDe,
  conAbreEl,
  instantaneaDeAperturas,
  leerAperturas,
  pedirAperturas,
  programarApertura,
  rutaApertura,
  RUTA_APERTURAS,
  sembrarApertura,
  T10_DIC,
} from '../../utilidades/aperturas-inscripcion';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cuposDe,
  type EscenarioMesSiguiente,
  mesesDe,
  pedirFormulario,
  pedirMeses,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { DICIEMBRE, sembrarTitulares } from '../../utilidades/escenario-renovacion';
import { codigoDe } from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { AHORA_PRUEBAS, cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';
import { T18_DIC } from '../../utilidades/vigencia-clases';

// Criterio 22 (crítico, D-23, D-27): con A y B, el mismo mes y el mismo `abre_el`: la apertura de A no abre nada en B (el 10/12, `/a/{B}/inscripcion/meses` solo trae diciembre); `GET` y `PUT` de las aperturas solo leen y escriben filas de A; las reservas de prioridad y la ocupación de M+1 solo cuentan matrículas de A; `?academiaId=` no cambia nada.
// Criterio 23 (crítico, sección 2.1, D-29): `GET` y `PUT /api/inscripciones/aperturas…` exigen `CONFIGURAR_PLANES_HORARIOS_AFORO` (`ADMIN`): `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403; sin sesión, 401; clave pendiente de cambio, la respuesta de la 002; el Superadmin no entra (D-29). `HEAD` sobre esas rutas responde 404. Sin filas nuevas en la matriz.
// Lecturas elegidas: (1) los permisos se prueban con un cuerpo válido y con uno inválido: el permiso se comprueba antes que el cuerpo (como en la 004 y en la 031a); (2) la apertura de A y la de B se siembran por separado: «el mismo mes y el mismo `abre_el`» es enero con el 10/12 en A, y la de B es otra (el 20/12) o ninguna, así que cada academia se abre con su propia fecha; (3) «sin filas
// nuevas en la matriz» se prueba en `packages/contratos` (la matriz no suma permisos); aquí solo se comprueba que el ADMIN pasa y los demás roles no.

describe('permisos y aislamiento de las aperturas (criterios 22 y 23)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    cookies = en(ctx, esc, T18_DIC);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const B = () => esc.e.B.id;
  const instantanea = () => instantaneaDeAperturas([A(), B()]);
  const VALIDO = conAbreEl('2026-12-20');
  const INVALIDO = { abreEl: 'no es una fecha' };

  describe('criterio 23: permisos', () => {
    it('criterio 23: el ADMIN lee (200) y programa (200) las aperturas', async () => {
      const lectura = await pedirAperturas(ctx, cookies.admin);
      const escritura = await programarApertura(ctx, cookies.admin, '2027-01', VALIDO);

      expect(lectura.status, lectura.texto).toBe(200);
      expect(escritura.status, escritura.texto).toBe(200);
    });

    it.each(['secretaria', 'entrenador', 'alumno'] as const)(
      'criterio 23: %s recibe 403 SIN_PERMISO al leer y al programar (también con un cuerpo inválido) y no cambia nada',
      async (rol) => {
        const antes = await instantanea();

        const lectura = await pedirAperturas(ctx, cookies[rol]);
        const valido = await programarApertura(ctx, cookies[rol], '2027-01', VALIDO);
        const invalido = await programarApertura(ctx, cookies[rol], '2027-01', INVALIDO);
        const mesMalo = await programarApertura(ctx, cookies[rol], '2026-12', VALIDO);

        for (const respuesta of [lectura, valido, invalido, mesMalo]) {
          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([403, 'SIN_PERMISO']);
        }
        expect(await instantanea()).toBe(antes);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_APERTURA)).toEqual([]);
      },
    );

    it('criterio 23: sin sesión (o con un token que no vale) responde 401 NO_AUTENTICADO y no cambia nada', async () => {
      const antes = await instantanea();

      const respuestas = [
        await pedirAperturas(ctx),
        await pedirAperturas(ctx, 'aq_sesion=no-es-un-token'),
        await programarApertura(ctx, undefined, '2027-01', VALIDO),
        await programarApertura(ctx, 'aq_sesion=no-es-un-token', '2027-01', VALIDO),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([401, 'NO_AUTENTICADO']);
      }
      expect(await instantanea()).toBe(antes);
    });

    it('criterio 23: la sesión de plataforma del Superadmin no entra (D-29): 401 NO_AUTENTICADO y no cambia nada', async () => {
      const antes = await instantanea();
      const cookie = cookieDeSesion(esc.e.superadmin, AHORA_PRUEBAS);

      const lectura = await pedirAperturas(ctx, cookie);
      const escritura = await programarApertura(ctx, cookie, '2027-01', VALIDO);

      for (const respuesta of [lectura, escritura]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([401, 'NO_AUTENTICADO']);
      }
      expect(await instantanea()).toBe(antes);
    });

    it('criterio 23: un ADMIN con el cambio de contraseña pendiente recibe 403 CAMBIO_DE_CLAVE_OBLIGATORIO al leer y al programar, y no cambia nada', async () => {
      const pendiente = await crearUsuarioDePrueba({ academiaId: A(), rol: 'ADMIN', debeCambiarClave: true });
      const cookie = cookieDeUsuario(pendiente, T18_DIC);
      const antes = await instantanea();

      const lectura = await pedirAperturas(ctx, cookie);
      const escritura = await programarApertura(ctx, cookie, '2027-01', VALIDO);

      for (const respuesta of [lectura, escritura]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
      }
      expect(await instantanea()).toBe(antes);
    });

    it.each([RUTA_APERTURAS, rutaApertura('2027-01')])(
      'criterio 23: HEAD %s responde 404 (ni con la sesión del administrador)',
      async (ruta) => {
        const respuesta = await ctx.http.enviar('HEAD', ruta, { cookie: cookies.admin });

        expect(respuesta.status).toBe(404);
      },
    );

    it('criterio 23: las rutas aceptan solo sus métodos: POST y DELETE sobre las aperturas responden 404 y no escriben', async () => {
      const antes = await instantanea();

      const post = await ctx.http.enviar('POST', rutaApertura('2027-01'), { cookie: cookies.admin, cuerpo: VALIDO });
      const eliminar = await ctx.http.enviar('DELETE', rutaApertura('2027-01'), { cookie: cookies.admin });
      const patch = await ctx.http.enviar('PATCH', rutaApertura('2027-01'), { cookie: cookies.admin, cuerpo: VALIDO });

      expect([post.status, eliminar.status, patch.status]).toEqual([404, 404, 404]);
      expect(await instantanea()).toBe(antes);
    });
  });

  describe('criterio 22: aislamiento entre academias', () => {
    it('criterio 22: la apertura de A no abre nada en B: el 10/12, `/a/academia-b/inscripcion/meses` solo trae diciembre y el de A, diciembre y enero', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
      en(ctx, esc, T10_DIC);

      const deA = mesesDe(await pedirMeses(ctx, 'academia-a'));
      const deB = mesesDe(await pedirMeses(ctx, 'academia-b'));

      expect(deA.meses.map((m) => m.mes)).toEqual(['2026-12', '2027-01']);
      expect(deA.aperturaMesSiguiente).toBeNull();
      expect(deB.meses.map((m) => m.mes)).toEqual(['2026-12']);
      expect(deB.aperturaMesSiguiente).toBe('2026-12-27');
    });

    it('criterio 22: la apertura de B (el mismo mes, otra fecha) tampoco abre A: el 10/12 A está abierta por la suya y B no; el 20/12 las dos, cada una por su fecha', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
      await sembrarApertura(B(), '2027-01', '2026-12-20', esc.e.adminB.id);
      en(ctx, esc, T10_DIC);
      const el10 = [mesesDe(await pedirMeses(ctx, 'academia-a')), mesesDe(await pedirMeses(ctx, 'academia-b'))];
      en(ctx, esc, new Date('2026-12-20T15:00:00.000Z'));
      const el20 = [mesesDe(await pedirMeses(ctx, 'academia-a')), mesesDe(await pedirMeses(ctx, 'academia-b'))];

      expect(el10.map((r) => r.meses.map((m) => m.mes))).toEqual([['2026-12', '2027-01'], ['2026-12']]);
      expect(el20.map((r) => r.meses.map((m) => m.mes))).toEqual([
        ['2026-12', '2027-01'],
        ['2026-12', '2027-01'],
      ]);
    });

    it('criterio 22: el GET del administrador de cada academia solo ve su propia apertura', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
      await sembrarApertura(B(), '2027-01', '2026-12-05', esc.e.adminB.id);

      const deA = aperturasDe(await pedirAperturas(ctx, cookies.admin));
      const deB = aperturasDe(await pedirAperturas(ctx, cookies.adminB));

      expect(deA.meses[0]).toMatchObject({ mes: '2027-01', abreEl: '2026-12-10' });
      expect(deB.meses[0]).toMatchObject({ mes: '2027-01', abreEl: '2026-12-05' });
    });

    it('criterio 22: el PUT del administrador de A solo escribe la fila de A: la de B queda igual y su auditoría, vacía (también con ?academiaId= de B)', async () => {
      await sembrarApertura(B(), '2027-01', '2026-12-05', esc.e.adminB.id);
      const deBAntes = JSON.stringify(await leerAperturas(B()));

      const directa = await programarApertura(ctx, cookies.admin, '2027-01', conAbreEl('2026-12-20'));
      const conParametro = await programarApertura(
        ctx,
        cookies.admin,
        '2027-01',
        conAbreEl('2026-12-22'),
        `?academiaId=${B()}`,
      );

      expect(directa.status, directa.texto).toBe(200);
      expect(conParametro.status, conParametro.texto).toBe(200);
      expect((await leerAperturas(A())).map((f) => [f.mes, f.abre_el])).toEqual([[1, '2026-12-22']]);
      expect(JSON.stringify(await leerAperturas(B()))).toBe(deBAntes);
      expect(await leerAuditoriaDeAcademia(B(), ACCION_APERTURA)).toEqual([]);
      expect((await leerAuditoriaDeAcademia(A(), ACCION_APERTURA)).length).toBe(2);
    });

    it('criterio 22: el PUT del administrador de B solo escribe la fila de B', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
      const deAAntes = JSON.stringify(await leerAperturas(A()));

      const respuesta = await programarApertura(
        ctx,
        cookies.adminB,
        '2027-01',
        conAbreEl('2026-12-25'),
        `?academiaId=${A()}`,
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(JSON.stringify(await leerAperturas(A()))).toBe(deAAntes);
      expect(await aperturaDe(B(), '2027-01')).toMatchObject({
        abre_el: '2026-12-25',
        actualizado_por: esc.e.adminB.id,
      });
      expect(await leerAuditoriaDeAcademia(A(), ACCION_APERTURA)).toEqual([]);
    });

    it('criterio 22: `?academiaId=` no cambia el GET (ni la academia ni la apertura que se ve)', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
      await sembrarApertura(B(), '2027-01', '2026-12-05', esc.e.adminB.id);

      const directa = await pedirAperturas(ctx, cookies.admin);
      const conParametro = await pedirAperturas(ctx, cookies.admin, `?academiaId=${B()}`);

      expect(conParametro.status, conParametro.texto).toBe(200);
      expect(conParametro.body).toEqual(directa.body);
    });

    it('criterio 22: `?academiaId=` tampoco cambia los meses de inscripción públicos', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
      en(ctx, esc, T10_DIC);

      const deB = await ctx.http.get(`/api/a/academia-b/inscripcion/meses?academiaId=${A()}`);

      expect(mesesDe(deB).meses.map((m) => m.mes)).toEqual(['2026-12']);
    });

    it('criterio 22: la ocupación y las reservas de prioridad de M+1 solo cuentan matrículas de A: los 20 titulares de diciembre de la clase igual de B no restan cupos a c de A (enero abierto por la apertura de A)', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
      await sembrarTitulares(B(), esc.planUnDiaB.id, 20, { claseIds: [esc.cB.id], mes: DICIEMBRE });
      en(ctx, esc, T10_DIC);

      const formulario = await pedirFormulario(ctx, '?mes=2027-01', 'academia-a');

      expect(cuposDe(formulario, esc.c.id), 'c de A: 20 − 0 − 0').toBe(20);
      expect(formulario.texto).not.toContain(esc.cB.id);
    });

    it('criterio 22: los titulares de diciembre de A apartan lugares solo en A: con enero abierto en las dos academias, B muestra su clase igual con los 20 cupos', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
      await sembrarApertura(B(), '2027-01', '2026-12-10', esc.e.adminB.id);
      await sembrarTitulares(A(), esc.planUnDia.id, 20, { claseIds: [esc.c.id], mes: DICIEMBRE });
      en(ctx, esc, T10_DIC);

      const deA = await pedirFormulario(ctx, '?mes=2027-01', 'academia-a');
      const deB = await pedirFormulario(ctx, '?mes=2027-01', 'academia-b');

      expect(cuposDe(deA, esc.c.id), 'los 20 lugares de c de A están apartados').toBe(0);
      expect(cuposDe(deB, esc.cB.id), 'cB de B sigue con 20').toBe(20);
    });
  });
});
