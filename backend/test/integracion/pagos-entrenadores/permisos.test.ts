// spec: 019-pagos-entrenadores (pruebas protegidas)
import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { codigoDe, type Objeto } from '../../utilidades/caja';
import { insertarAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { sembrarPagoExterno } from '../../utilidades/pagos-entrenadores';
import {
  ACCION_PAGO_ANULADO,
  ACCION_PAGO_REGISTRADO,
  type AppPagos,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  cuerpoAnulacion,
  cuerpoPagoExterno,
  type EscenarioPagosEntrenadores,
  exigirRutasDePagosEntrenadores,
  instantaneaDeLasDos,
  RUTA_MIS_PAGOS,
  RUTA_PAGOS,
  rutaAnulacion,
} from '../../utilidades/pagos-entrenadores-api';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  actualizarUsuario,
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
} from '../../utilidades/usuarios';

// Criterio 4 (crítico, sección 2.1, D-29): dadas sesiones válidas de cada rol de A:
//   - GET /api/pagos-entrenadores, POST /api/pagos-entrenadores y POST /api/pagos-entrenadores/{id}/anulacion (permiso REGISTRAR_PAGOS_ENTRENADORES,
//     solo ADMIN: 'TODO') responden al ADMIN y 403 SIN_PERMISO a SECRETARIA, ENTRENADOR y ALUMNO (DR-1);
//   - GET /api/mis-pagos (permiso VER_PAGOS_RECIBIDOS, solo ENTRENADOR: 'PROPIO') responde al ENTRENADOR y 403 SIN_PERMISO a ADMIN, SECRETARIA y ALUMNO.
// Orden: sesión -> academia activa -> cambio obligatorio -> permiso -> cuerpo y parámetros -> recurso (el de 002). Sin sesión, o con solo la cookie del
// Superadmin, 401 NO_AUTENTICADO (D-29). Un 401 o un 403 no escribe ni audita. La matriz no cambia: ya tiene las dos filas.
// Los 405/404 de `HEAD`, `PATCH`, `PUT` y `DELETE` están en `head-metodos.test.ts`.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES_DE_A: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];

interface Preparada {
  ruta: string;
  cuerpo?: Objeto;
}

interface RutaDelContrato {
  nombre: string;
  metodo: 'get' | 'post';
  /** Los roles que sí pasan el permiso. */
  roles: readonly Rol[];
  exito: 200 | 201;
  /** El rol que usa la prueba del cambio de contraseña pendiente (uno que sí tiene el permiso). */
  rolDelPermiso: 'ADMIN' | 'ENTRENADOR';
  preparar: () => Promise<Preparada>;
  /** La acción que una escritura exitosa deja en la auditoría. */
  accion?: string;
}

describe('criterio 4: permisos de las rutas de los pagos a entrenadores', () => {
  let ctx: AppPagos;
  let e: EscenarioPagosEntrenadores;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppPagosEntrenadores();
  });
  beforeEach(async () => {
    exigirRutasDePagosEntrenadores(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDePagosEntrenadores();
    cookies = cookiesDePagos(e);
    // Auditoría previa en A: "no audita nada" tiene que poder verse.
    await insertarAuditoria(e.A.id, 'ACCION_PREVIA_A');
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const RUTAS: RutaDelContrato[] = [
    {
      nombre: 'GET /api/pagos-entrenadores',
      metodo: 'get',
      roles: ['admin'],
      exito: 200,
      rolDelPermiso: 'ADMIN',
      preparar: () => Promise.resolve({ ruta: RUTA_PAGOS }),
    },
    {
      nombre: 'POST /api/pagos-entrenadores',
      metodo: 'post',
      roles: ['admin'],
      exito: 201,
      rolDelPermiso: 'ADMIN',
      accion: ACCION_PAGO_REGISTRADO,
      preparar: () => Promise.resolve({ ruta: RUTA_PAGOS, cuerpo: cuerpoPagoExterno(e.e1.id) }),
    },
    {
      nombre: 'POST /api/pagos-entrenadores/{id}/anulacion',
      metodo: 'post',
      roles: ['admin'],
      exito: 200,
      rolDelPermiso: 'ADMIN',
      accion: ACCION_PAGO_ANULADO,
      preparar: async () => {
        const pago = await sembrarPagoExterno(e.A.id, e.e1.id, e.adminA.id);
        return { ruta: rutaAnulacion(pago.id), cuerpo: cuerpoAnulacion() };
      },
    },
    {
      nombre: 'GET /api/mis-pagos',
      metodo: 'get',
      roles: ['entrenador'],
      exito: 200,
      rolDelPermiso: 'ENTRENADOR',
      preparar: () => Promise.resolve({ ruta: RUTA_MIS_PAGOS }),
    },
  ];
  const INDICES = RUTAS.map((_, indice) => indice);
  const ESCRITURAS = [1, 2];

  /** Envía la petición ya preparada, con la cookie y, si se indica, otro cuerpo. */
  const enviarPreparada = (
    ruta: RutaDelContrato,
    preparada: Preparada,
    cookie: string | undefined,
    cuerpo?: unknown,
  ) =>
    ruta.metodo === 'get'
      ? ctx.http.get(preparada.ruta, cookie)
      : ctx.http.post(preparada.ruta, cookie, cuerpo === undefined ? preparada.cuerpo : cuerpo);
  const enviar = async (ruta: RutaDelContrato, cookie: string | undefined, cuerpo?: unknown) =>
    enviarPreparada(ruta, await ruta.preparar(), cookie, cuerpo);
  const estado = () => instantaneaDeLasDos(e);

  describe('cada rol de A', () => {
    const CASOS = INDICES.flatMap((indice) => ROLES_DE_A.map((rol) => ({ indice, rol })));

    it.each(CASOS)(
      'criterio 4: la ruta $indice, con el rol $rol: si el permiso lo deja pasar responde con éxito y Cache-Control: no-store; si no, 403 SIN_PERMISO sin escribir ni auditar nada y sin datos',
      async ({ indice, rol }) => {
        const ruta = RUTAS[indice] as RutaDelContrato;
        const pasa = ruta.roles.includes(rol);
        const preparada = await ruta.preparar();
        const antes = await estado();

        const respuesta = await enviarPreparada(ruta, preparada, cookies[rol]);

        expect(respuesta.cacheControl).toBe('no-store');
        if (pasa) {
          expect(respuesta.status, `${ruta.nombre} (${rol}): ${respuesta.texto}`).toBe(ruta.exito);
          return;
        }
        expect(respuesta.status, `${ruta.nombre} (${rol}): ${respuesta.texto}`).toBe(403);
        expect(codigoDe(respuesta)).toBe('SIN_PERMISO');
        expect(respuesta.texto).not.toMatch(/"pagoEntrenador"|"pagos"|"monto"|"concepto"/);
        expect(await estado()).toEqual(antes);
      },
    );

    it.each(ESCRITURAS)(
      'criterio 4: la escritura %# deja una auditoría con su acción cuando la hace el ADMIN',
      async (indice) => {
        const ruta = RUTAS[indice] as RutaDelContrato;

        const respuesta = await enviar(ruta, cookies.admin);

        expect(respuesta.status, `${ruta.nombre}: ${respuesta.texto}`).toBe(ruta.exito);
        expect(await leerAuditoriaDeAcademia(e.A.id, ruta.accion)).toHaveLength(1);
      },
    );

    it.each(ESCRITURAS)(
      'criterio 4: el permiso se comprueba antes que el cuerpo (ruta %#): con un cuerpo inválido, un rol sin permiso responde 403 y el ADMIN 400',
      async (indice) => {
        const ruta = RUTAS[indice] as RutaDelContrato;
        const preparada = await ruta.preparar();
        const antes = await estado();

        for (const rol of ROLES_DE_A) {
          const respuesta = await ctx.http.post(preparada.ruta, cookies[rol], { academiaId: e.B.id });
          if (ruta.roles.includes(rol)) {
            expect(respuesta.status, `${ruta.nombre} ${rol}`).toBe(400);
            expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
          } else {
            expect(respuesta.status, `${ruta.nombre} ${rol}`).toBe(403);
            expect(codigoDe(respuesta)).toBe('SIN_PERMISO');
          }
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 4: el permiso se comprueba antes que el recurso: anular un pago que no existe responde 403 a la SECRETARIA, al ENTRENADOR y al ALUMNO y 404 al ADMIN', async () => {
      const ruta = rutaAnulacion('00000000-0000-4000-8000-000000000019');
      const antes = await estado();

      for (const rol of ROLES_DE_A) {
        const respuesta = await ctx.http.post(ruta, cookies[rol], cuerpoAnulacion());
        const esperado = rol === 'admin' ? [404, 'NO_ENCONTRADO'] : [403, 'SIN_PERMISO'];

        expect([respuesta.status, codigoDe(respuesta)], `${rol}: ${respuesta.texto}`).toEqual(esperado);
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 4: el rol se lee de la base en cada petición: un ADMIN que pasa a SECRETARIA pierde al instante el permiso de registrar y de listar', async () => {
      const antes = await ctx.http.get(RUTA_PAGOS, cookies.admin2);
      await actualizarUsuario(e.A.id, e.adminA2.id, { rol: 'SECRETARIA' });

      const lectura = await ctx.http.get(RUTA_PAGOS, cookies.admin2);
      const escritura = await ctx.http.post(RUTA_PAGOS, cookies.admin2, cuerpoPagoExterno(e.e1.id));

      expect(antes.status).toBe(200);
      for (const respuesta of [lectura, escritura]) {
        expect(respuesta.status, respuesta.texto).toBe(403);
        expect(codigoDe(respuesta)).toBe('SIN_PERMISO');
      }
    });
  });

  describe('sin sesión', () => {
    it.each(INDICES)(
      'criterio 4: la ruta %#, sin sesión, responde 401 NO_AUTENTICADO y no escribe nada, ni con un cuerpo inválido',
      async (indice) => {
        const ruta = RUTAS[indice] as RutaDelContrato;
        const preparada = await ruta.preparar();
        const antes = await estado();

        const valido = await enviarPreparada(ruta, preparada, undefined);
        const invalido = await enviarPreparada(ruta, preparada, undefined, ruta.metodo === 'post' ? {} : undefined);

        for (const respuesta of [valido, invalido]) {
          expect(respuesta.status, `${ruta.nombre}: ${respuesta.texto}`).toBe(401);
          expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 4: una cookie con un token que no es válido responde 401 NO_AUTENTICADO en las cuatro rutas', async () => {
      for (const ruta of RUTAS) {
        const respuesta = await enviar(ruta, 'aq_sesion=no-es-un-token');

        expect(respuesta.status, ruta.nombre).toBe(401);
        expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
      }
    });
  });

  describe('cambio de contraseña pendiente', () => {
    it.each(INDICES)(
      'criterio 4: la ruta %#, con quien tiene el permiso y el cambio pendiente, responde 403 CAMBIO_DE_CLAVE_OBLIGATORIO y no escribe nada',
      async (indice) => {
        const ruta = RUTAS[indice] as RutaDelContrato;
        const pendiente = await crearUsuarioDePrueba({
          academiaId: e.A.id,
          rol: ruta.rolDelPermiso,
          debeCambiarClave: true,
        });
        const cookie = cookieDeUsuario(pendiente, AHORA_PRUEBAS);
        const preparada = await ruta.preparar();
        const antes = await estado();

        const respuestas = [
          await enviarPreparada(ruta, preparada, cookie),
          await enviarPreparada(ruta, preparada, cookie, ruta.metodo === 'post' ? {} : undefined),
        ];

        for (const respuesta of respuestas) {
          expect(respuesta.status, `${ruta.nombre}: ${respuesta.texto}`).toBe(403);
          expect(codigoDe(respuesta)).toBe('CAMBIO_DE_CLAVE_OBLIGATORIO');
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 4: el cambio pendiente se comprueba antes que el permiso: una secretaria con el cambio pendiente recibe CAMBIO_DE_CLAVE_OBLIGATORIO en las cuatro rutas', async () => {
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });

      for (const ruta of RUTAS) {
        const respuesta = await enviar(ruta, cookies.secretaria);

        expect(respuesta.status, ruta.nombre).toBe(403);
        expect(codigoDe(respuesta)).toBe('CAMBIO_DE_CLAVE_OBLIGATORIO');
      }
    });
  });

  describe('academia suspendida', () => {
    it('criterio 4: con A suspendida, las cuatro rutas responden 403 ACADEMIA_SUSPENDIDA a quien tiene el permiso y no se escribe nada; B sigue sirviendo', async () => {
      const preparadas: Preparada[] = [];
      for (const ruta of RUTAS) preparadas.push(await ruta.preparar());
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');
      const antes = await estado();

      for (const [indice, ruta] of RUTAS.entries()) {
        const cookie = ruta.rolDelPermiso === 'ADMIN' ? cookies.admin : cookies.entrenador;
        const respuesta = await enviarPreparada(ruta, preparadas[indice] as Preparada, cookie);

        expect(respuesta.status, `${ruta.nombre}: ${respuesta.texto}`).toBe(403);
        expect(codigoDe(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
      }
      const deB = await ctx.http.get(RUTA_PAGOS, cookies.adminB);
      expect(deB.status).toBe(200);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 4: la academia suspendida se comprueba antes que el cambio pendiente y que el permiso', async () => {
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });

      for (const cookie of [cookies.secretaria, cookies.alumno]) {
        for (const ruta of RUTAS) {
          const respuesta = await enviar(ruta, cookie);

          expect(respuesta.status, ruta.nombre).toBe(403);
          expect(codigoDe(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
        }
      }
    });
  });

  describe('Superadmin (D-29)', () => {
    it.each(INDICES)(
      'criterio 4: la ruta %#, con la sesión de plataforma del Superadmin (aq_plataforma), responde 401 NO_AUTENTICADO y no escribe nada',
      async (indice) => {
        const ruta = RUTAS[indice] as RutaDelContrato;
        const cookie = cookieDeSesion(e.superadmin, AHORA_PRUEBAS);
        const preparada = await ruta.preparar();
        const antes = await estado();

        const respuesta = await enviarPreparada(ruta, preparada, cookie);

        expect(respuesta.status, `${ruta.nombre}: ${respuesta.texto}`).toBe(401);
        expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
        expect(respuesta.texto).not.toMatch(/"pagoEntrenador"|"pagos"/);
        expect(await estado()).toEqual(antes);
      },
    );
  });

  describe('la matriz', () => {
    // Las filas ya existen (la matriz no cambia): se leen como un registro de texto.
    const matriz = MATRIZ_PERMISOS as Readonly<Record<string, unknown>>;

    it('criterio 4: REGISTRAR_PAGOS_ENTRENADORES es solo de ADMIN y VER_PAGOS_RECIBIDOS, solo del ENTRENADOR con alcance PROPIO (la API y la web leen la misma matriz)', () => {
      expect(matriz['REGISTRAR_PAGOS_ENTRENADORES']).toEqual({ ADMIN: 'TODO' });
      expect(matriz['VER_PAGOS_RECIBIDOS']).toEqual({ ENTRENADOR: 'PROPIO' });
    });
  });
});
