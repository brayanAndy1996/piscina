// spec: 019-pagos-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { codigoDe } from '../../utilidades/caja';
import { sembrarPagoExterno } from '../../utilidades/pagos-entrenadores';
import {
  type AppPagos,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  type EscenarioPagosEntrenadores,
  exigirRutasDePagosEntrenadores,
  instantaneaDeLasDos,
  type RespuestaPagos,
  RUTA_MIS_PAGOS,
  RUTA_PAGOS,
} from '../../utilidades/pagos-entrenadores-api';
import {
  actualizarUsuario,
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
} from '../../utilidades/usuarios';

// Criterio 4 (crítico, sección 2.1; mismo mecanismo que el criterio 50 de 006b): `/pagos-entrenadores` y `/mis-pagos` van en `PREFIJOS_SIN_HEAD`:
// `HEAD` responde 404 NO_ENCONTRADO y `PATCH`, `PUT` y `DELETE` sobre esas direcciones responden 404 como una ruta inexistente, con la sesión de
// cualquier rol (también ENTRENADOR y ALUMNO, que en el GET reciben 403), con ids que existen, que no existen y que no son UUID, con consulta, con
// barra final y con mayúsculas en la dirección.
//   - HEAD: las cabeceras del JSON de error de siempre (`Content-Type: application/json`, `Cache-Control: no-store`) y sin cuerpo.
//   - Sin efectos: no escribe y no audita.
//   - Sin sesión, con el cambio de contraseña pendiente o con la academia suspendida: HEAD responde lo mismo que PATCH en esa dirección.
//   - El GET de las rutas no cambia (control).

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];

describe('HEAD, PATCH, PUT y DELETE no existen en las rutas de los pagos a entrenadores (criterio 4)', () => {
  let ctx: AppPagos;
  let e: EscenarioPagosEntrenadores;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let existe: string;
  let deB: string;

  beforeAll(async () => {
    ctx = await crearAppPagosEntrenadores();
  });
  beforeEach(async () => {
    exigirRutasDePagosEntrenadores(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDePagosEntrenadores();
    cookies = cookiesDePagos(e);
    existe = (await sembrarPagoExterno(e.A.id, e.e1.id, e.adminA.id)).id;
    deB = (await sembrarPagoExterno(e.B.id, e.entrenadorB.id, e.adminB.id)).id;
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** Las direcciones de las tres rutas: con ids que existen, que no existen y que no son válidos; con consulta, barra final y mayúsculas. */
  const direcciones = (): string[] => [
    RUTA_PAGOS,
    `${RUTA_PAGOS}?x=1`,
    `${RUTA_PAGOS}?entrenadorId=${e.e1.id}`,
    `${RUTA_PAGOS}?academiaId=${e.B.id}`,
    `${RUTA_PAGOS}/`,
    '/api/Pagos-Entrenadores',
    '/api/PAGOS-ENTRENADORES/',
    `${RUTA_PAGOS}/${existe}`,
    `${RUTA_PAGOS}/${randomUUID()}`,
    `${RUTA_PAGOS}/${deB}`,
    `${RUTA_PAGOS}/${existe}/anulacion`,
    `${RUTA_PAGOS}/${existe}/anulacion?x=1`,
    `${RUTA_PAGOS}/${existe}/anulacion/`,
    `${RUTA_PAGOS}/${randomUUID()}/anulacion`,
    `${RUTA_PAGOS}/no-es-un-uuid/anulacion`,
    `${RUTA_PAGOS}/${deB}/anulacion`,
    `${RUTA_PAGOS}/${existe.toUpperCase()}/ANULACION`,
    RUTA_MIS_PAGOS,
    `${RUTA_MIS_PAGOS}?x=1`,
    `${RUTA_MIS_PAGOS}?entrenadorId=${e.e1.id}`,
    `${RUTA_MIS_PAGOS}/`,
    '/api/Mis-Pagos',
    '/api/MIS-PAGOS/',
    `${RUTA_MIS_PAGOS}/${existe}`,
  ];

  const head = (ruta: string, cookie?: string) => ctx.http.enviar('HEAD', ruta, cookie);
  const estado = () => instantaneaDeLasDos(e);

  /** Lo que un `HEAD` no cumple de la spec (vacío si todo está bien), para listar todas las direcciones que fallan. */
  function problemasDelHead(direccion: string, r: RespuestaPagos): string[] {
    const problemas: string[] = [];
    if (r.status !== 404) problemas.push(`respondió ${r.status} y no 404`);
    if (!(r.headers.get('content-type') ?? '').includes('application/json'))
      problemas.push(`Content-Type ${String(r.headers.get('content-type'))} y no application/json`);
    if (r.cacheControl !== 'no-store') problemas.push(`Cache-Control ${String(r.cacheControl)} y no no-store`);
    if (r.cuerpo.length !== 0) problemas.push(`trae cuerpo de ${r.cuerpo.length} bytes`);
    return problemas.map((problema) => `HEAD ${direccion}: ${problema}`);
  }

  describe('HEAD: 404 NO_ENCONTRADO con la sesión de cualquier rol', () => {
    it.each(ROLES)(
      'criterio 4: HEAD sobre las rutas con la sesión de %s responde 404 con el JSON de error de siempre y sin cuerpo, con ids que existen, que no existen y que no son válidos, con consulta, barra final y mayúsculas, y sin escribir ni auditar',
      async (rol) => {
        const antes = await estado();
        const problemas: string[] = [];

        for (const direccion of direcciones()) {
          problemas.push(...problemasDelHead(direccion, await head(direccion, cookies[rol])));
        }

        expect(problemas.join('\n')).toBe('');
        expect(await estado(), 'un HEAD no escribe ni audita').toEqual(antes);
      },
    );

    it('criterio 4: el 404 de HEAD es el mismo que el de PATCH sobre la misma dirección: mismo estado y mismas cabeceras (el JSON NO_ENCONTRADO de siempre)', async () => {
      for (const direccion of direcciones()) {
        const delHead = await head(direccion, cookies.admin);
        const delPatch = await ctx.http.enviar('PATCH', direccion, cookies.admin, {});

        expect(delPatch.status, `PATCH ${direccion}`).toBe(404);
        expect(codigoDe(delPatch)).toBe('NO_ENCONTRADO');
        expect(delHead.status, `HEAD ${direccion}`).toBe(delPatch.status);
        expect(delHead.headers.get('content-type'), `HEAD ${direccion}`).toBe(delPatch.headers.get('content-type'));
        expect(delHead.cacheControl, `HEAD ${direccion}`).toBe(delPatch.cacheControl);
      }
    });
  });

  describe('PATCH, PUT y DELETE: 404 NO_ENCONTRADO como una ruta inexistente', () => {
    it.each(ROLES)(
      'criterio 4: PATCH, PUT y DELETE sobre las rutas con la sesión de %s responden 404 NO_ENCONTRADO y no tocan nada',
      async (rol) => {
        const antes = await estado();
        const problemas: string[] = [];

        for (const direccion of direcciones()) {
          for (const metodo of ['PATCH', 'PUT', 'DELETE'] as const) {
            const respuesta = await ctx.http.enviar(
              metodo,
              direccion,
              cookies[rol],
              metodo === 'DELETE' ? undefined : { monto: '1.00', estado: 'ANULADO', motivo: 'Cambiado a la fuerza' },
            );
            if (respuesta.status !== 404 || codigoDe(respuesta) !== 'NO_ENCONTRADO') {
              problemas.push(`${metodo} ${direccion}: respondió ${respuesta.status} ${String(codigoDe(respuesta))}`);
            }
          }
        }

        expect(problemas.join('\n')).toBe('');
        expect(await estado(), 'ningún método de más escribe ni audita').toEqual(antes);
      },
    );
  });

  describe('sin sesión, con el cambio de contraseña pendiente o con la academia suspendida: lo mismo que PATCH', () => {
    /** Una dirección de cada ruta (la primera y la última de su grupo) para comparar con `PATCH`. */
    const representantes = () => {
      const todas = direcciones();
      return [todas[0], todas[10], todas[17], todas[23]] as string[];
    };

    async function compararConPatch(cookie: string | undefined, estadoEsperado: number, codigoEsperado: string) {
      const problemas: string[] = [];
      for (const direccion of representantes()) {
        const delHead = await head(direccion, cookie);
        const delPatch = await ctx.http.enviar('PATCH', direccion, cookie, {});

        if (delPatch.status !== estadoEsperado || codigoDe(delPatch) !== codigoEsperado)
          problemas.push(`PATCH ${direccion}: respondió ${delPatch.status} ${String(codigoDe(delPatch))}`);
        if (delHead.status !== delPatch.status)
          problemas.push(`HEAD ${direccion}: respondió ${delHead.status} y PATCH ${delPatch.status}`);
        if (delHead.headers.get('content-type') !== delPatch.headers.get('content-type'))
          problemas.push(`HEAD ${direccion}: Content-Type distinto del de PATCH`);
        if (delHead.cacheControl !== delPatch.cacheControl)
          problemas.push(`HEAD ${direccion}: Cache-Control distinto del de PATCH`);
        if (delHead.cuerpo.length !== 0) problemas.push(`HEAD ${direccion}: trae cuerpo`);
      }
      return problemas;
    }

    it('criterio 4: sin sesión, HEAD responde lo mismo que PATCH (401 NO_AUTENTICADO) en las tres rutas', async () => {
      const antes = await estado();

      const problemas = await compararConPatch(undefined, 401, 'NO_AUTENTICADO');

      expect(problemas.join('\n')).toBe('');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 4: con el cambio de contraseña pendiente, HEAD responde lo mismo que PATCH (403 CAMBIO_DE_CLAVE_OBLIGATORIO) en las tres rutas', async () => {
      const pendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', debeCambiarClave: true });
      const antes = await estado();

      const problemas = await compararConPatch(
        cookieDeUsuario(pendiente, AHORA_PRUEBAS),
        403,
        'CAMBIO_DE_CLAVE_OBLIGATORIO',
      );

      expect(problemas.join('\n')).toBe('');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 4: con la academia suspendida, HEAD responde lo mismo que PATCH (403 ACADEMIA_SUSPENDIDA) en las tres rutas, también para quien además tiene el cambio pendiente', async () => {
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      const antes = await estado();

      const delAdmin = await compararConPatch(cookies.admin, 403, 'ACADEMIA_SUSPENDIDA');
      const delaSecretaria = await compararConPatch(cookies.secretaria, 403, 'ACADEMIA_SUSPENDIDA');

      expect(delAdmin.join('\n')).toBe('');
      expect(delaSecretaria.join('\n')).toBe('');
      expect(await estado()).toEqual(antes);
    });
  });

  describe('el GET de las rutas no cambia (control)', () => {
    it('control: el GET del listado y el de mis pagos siguen respondiendo 200 a su rol y 403 SIN_PERMISO a los demás', async () => {
      const listado = await ctx.http.get(RUTA_PAGOS, cookies.admin);
      const misPagos = await ctx.http.get(RUTA_MIS_PAGOS, cookies.entrenador);

      for (const respuesta of [listado, misPagos]) {
        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
        expect(respuesta.cacheControl).toBe('no-store');
      }
      for (const rol of ['secretaria', 'entrenador', 'alumno'] as const) {
        expect(codigoDe(await ctx.http.get(RUTA_PAGOS, cookies[rol])), `GET listado como ${rol}`).toBe('SIN_PERMISO');
      }
      for (const rol of ['admin', 'secretaria', 'alumno'] as const) {
        expect(codigoDe(await ctx.http.get(RUTA_MIS_PAGOS, cookies[rol])), `GET mis pagos como ${rol}`).toBe(
          'SIN_PERMISO',
        );
      }
    });
  });
});
