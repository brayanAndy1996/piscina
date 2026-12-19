// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioMesSiguiente, prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { DICIEMBRE, sembrarTitulares } from '../../utilidades/escenario-renovacion';
import { codigoDe, detallesDe } from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { AHORA_PRUEBAS, cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';
import { crearPlanDeVigencia, instantaneaDeVigencia, leerVigencia, T18_DIC } from '../../utilidades/vigencia-clases';

// Criterio 10 (crítico, sección 2.1, D-23, D-29): editar la vigencia exige `CONFIGURAR_PLANES_HORARIOS_AFORO` (`ADMIN`): `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403; sin sesión, 401; el Superadmin no entra (D-29). Con A y B: un `PATCH` sobre una clase de B responde 404 `NO_ENCONTRADO` sin
// tocarla; los meses con ocupación de una clase de A solo cuentan matrículas, agendadas y autorizadas de A; el trigger del criterio 1 no ve clases de B (lo prueba `modelo-check-trigger.test.ts`).
// Lecturas elegidas: (1) los permisos se prueban con el cuerpo de la vigencia (`{ vigenciaInicio: '2027-01' }`): el permiso se comprueba antes que el cuerpo (como en la 004 y la 024) y un rol sin permiso recibe 403 también con un cuerpo inválido; (2) «solo cuentan los de A»: A y B tienen la misma clase (sábado 10:00, aforo 20) y la ocupación de
// diciembre está solo en una de las dos: la clase de la otra academia acepta el mismo cambio (200) y la que tiene ocupación lo rechaza (409 con `meses` `['2026-12']`); (3) `?academiaId=` no cambia nada: ni la academia de la sesión ni la clase que se toca; (4) con «ahora» el 18/12/2026.

describe('permisos y aislamiento del PATCH de la vigencia (criterio 10)', () => {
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
  const patch = (claseId: string, cuerpo: Record<string, unknown>, cookie?: string, consulta = '') =>
    ctx.http.enviar('PATCH', `/api/clases/${claseId}${consulta}`, { cookie, cuerpo });
  const instantanea = () => instantaneaDeVigencia([A(), B()]);
  const VIGENCIA = { vigenciaInicio: '2027-01' };

  describe('permisos', () => {
    it('criterio 10: el ADMIN edita la vigencia (200) y queda en la clase', async () => {
      const respuesta = await patch(esc.c.id, VIGENCIA, cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await leerVigencia(A(), esc.c.id)).toEqual({ vigencia_inicio: '2027-01-01', vigencia_fin: null });
    });

    it.each(['secretaria', 'entrenador', 'alumno'] as const)(
      'criterio 10: %s recibe 403 SIN_PERMISO (también con un cuerpo de vigencia inválido) y no cambia nada',
      async (rol) => {
        const antes = await instantanea();

        const valido = await patch(esc.c.id, VIGENCIA, cookies[rol]);
        const invalido = await patch(esc.c.id, { vigenciaInicio: 'no es un mes' }, cookies[rol]);

        for (const respuesta of [valido, invalido]) {
          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([403, 'SIN_PERMISO']);
        }
        expect(await instantanea()).toBe(antes);
      },
    );

    it('criterio 10: sin sesión (o con un token que no vale) responde 401 NO_AUTENTICADO y no cambia nada', async () => {
      const antes = await instantanea();

      const sinSesion = await patch(esc.c.id, VIGENCIA);
      const tokenMalo = await patch(esc.c.id, VIGENCIA, 'aq_sesion=no-es-un-token');

      for (const respuesta of [sinSesion, tokenMalo]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([401, 'NO_AUTENTICADO']);
      }
      expect(await instantanea()).toBe(antes);
    });

    it('criterio 10: la sesión de plataforma del Superadmin no entra (D-29): 401 NO_AUTENTICADO y no cambia nada', async () => {
      const antes = await instantanea();

      const respuesta = await patch(esc.c.id, VIGENCIA, cookieDeSesion(esc.e.superadmin, AHORA_PRUEBAS));

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([401, 'NO_AUTENTICADO']);
      expect(await instantanea()).toBe(antes);
    });

    it('criterio 10: un ADMIN con el cambio de contraseña pendiente recibe 403 CAMBIO_DE_CLAVE_OBLIGATORIO y no cambia nada', async () => {
      const pendiente = await crearUsuarioDePrueba({ academiaId: A(), rol: 'ADMIN', debeCambiarClave: true });
      const antes = await instantanea();

      const respuesta = await patch(esc.c.id, VIGENCIA, cookieDeUsuario(pendiente, T18_DIC));

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
      expect(await instantanea()).toBe(antes);
    });
  });

  describe('aislamiento entre academias', () => {
    it('criterio 10: el ADMIN de A que edita la vigencia de una clase de B recibe 404 NO_ENCONTRADO y la clase de B no cambia (tampoco con ?academiaId=)', async () => {
      const antes = await instantanea();

      const directa = await patch(esc.cB.id, VIGENCIA, cookies.admin);
      const conParametro = await patch(esc.cB.id, VIGENCIA, cookies.admin, `?academiaId=${B()}`);

      for (const respuesta of [directa, conParametro]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      }
      expect(await instantanea()).toBe(antes);
      expect(await leerVigencia(B(), esc.cB.id)).toEqual({ vigencia_inicio: null, vigencia_fin: null });
    });

    it('criterio 10: el ADMIN de B que edita la vigencia de una clase de A recibe 404 NO_ENCONTRADO y la clase de A no cambia', async () => {
      const antes = await instantanea();

      const respuesta = await patch(esc.c.id, VIGENCIA, cookies.adminB, `?academiaId=${A()}`);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(await instantanea()).toBe(antes);
    });

    it('criterio 10: la ocupación de diciembre de B no cuenta para la clase igual de A: A cambia su vigencia (200) y B, con sus 2 matrículas de diciembre, recibe 409 con meses [2026-12]', async () => {
      const planB = esc.planUnDiaB;
      await sembrarTitulares(B(), planB.id, 2, { claseIds: [esc.cB.id], mes: DICIEMBRE });

      const deA = await patch(esc.c.id, VIGENCIA, cookies.admin);
      const deB = await patch(esc.cB.id, VIGENCIA, cookies.adminB);

      expect(deA.status, deA.texto).toBe(200);
      expect([deB.status, codigoDe(deB)], deB.texto).toEqual([409, 'VIGENCIA_CON_INSCRITOS']);
      expect(detallesDe(deB)['meses']).toEqual(['2026-12']);
      expect(await leerVigencia(B(), esc.cB.id)).toEqual({ vigencia_inicio: null, vigencia_fin: null });
    });

    it('criterio 10: la ocupación de diciembre de A no cuenta para la clase igual de B: B cambia su vigencia (200) y A, con sus 2 matrículas de diciembre, recibe 409 con meses [2026-12]', async () => {
      const plan = await crearPlanDeVigencia(A());
      await sembrarTitulares(A(), plan.id, 2, { claseIds: [esc.c.id], mes: DICIEMBRE });

      const deB = await patch(esc.cB.id, VIGENCIA, cookies.adminB);
      const deA = await patch(esc.c.id, VIGENCIA, cookies.admin);

      expect(deB.status, deB.texto).toBe(200);
      expect([deA.status, codigoDe(deA)], deA.texto).toEqual([409, 'VIGENCIA_CON_INSCRITOS']);
      expect(detallesDe(deA)['meses']).toEqual(['2026-12']);
    });

    it('criterio 10: la auditoría del cambio queda en la academia de quien lo hizo y no en la otra', async () => {
      const respuesta = await patch(esc.c.id, VIGENCIA, cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerAuditoriaDeAcademia(A(), 'CLASE_ACTUALIZADA')).map((fila) => fila.entidad_id)).toEqual([
        esc.c.id,
      ]);
      expect(await leerAuditoriaDeAcademia(B(), 'CLASE_ACTUALIZADA')).toEqual([]);
    });
  });
});
