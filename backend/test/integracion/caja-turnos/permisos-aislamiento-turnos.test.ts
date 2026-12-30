// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 047a (spec 047-carnets, criterio 2 y «Pruebas protegidas existentes que cambian»; D-44 punto 2 y D-45 punto 11, aprobada por Bryan el 30/12/2026): la matriz suma `MI_CARNET_DE_ENTRENADOR` (solo `ENTRENADOR: 'PROPIO'`), de 30 a 31 filas. No se quitó ni se cambió nada más.
// Actualizada por la 036a (spec 036-auditoria-avanzada, criterio 3 y «Pruebas protegidas existentes que cambian»; D-42 punto 6, aprobada por Bryan el 27/12/2026): la matriz suma `VER_AUDITORIA` (solo `ADMIN: 'TODO'`), de 29 a 30 filas. No se quitó ni se cambió nada más.
import { randomUUID } from 'node:crypto';
import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  AYER,
  type AppCaja,
  type CajaDePrueba,
  codigoDe,
  cookiesDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  cuerpoApertura,
  cuerpoCierre,
  cuerpoEgreso,
  type EscenarioCaja,
  instantaneaDeCaja,
  rutaCaja,
} from '../../utilidades/caja';
import {
  crearCajaCerradaDePrueba,
  cuerpoAjuste,
  exigirRutaDeAjustes,
  rutaAjusteDeCaja,
  rutaReaperturaEliminada,
} from '../../utilidades/caja-turnos';
import { insertarAuditoria } from '../../utilidades/datos';
import { AHORA_PRUEBAS, rutasRegistradas } from '../../utilidades/usuarios';

// Criterio 7 (crítico, sección 2.1, D-39 punto 5): la matriz cambia REABRIR_CAJA por `AJUSTAR_CAJA: { ADMIN: 'TODO' }` (mismo número de filas). POST /api/cajas/{id}/ajustes (AJUSTAR_CAJA) responde al ADMIN y
//   403 SIN_PERMISO a SECRETARIA, ENTRENADOR y ALUMNO, aunque el id o el cuerpo sean inválidos, sin escribir ni auditar. POST /api/cajas/{id}/reapertura deja de existir: responde 404 NO_ENCONTRADO a cualquier
//   rol con sesión, igual que PATCH en esa dirección, sin escribir ni auditar. Las demás rutas de la caja conservan su permiso (criterio 7 de 006, en `caja/permisos`).
// Criterio 9 (crítico, D-23): aislamiento. Un ajuste, egreso o cierre sobre el id de una caja de B responde el 404 de siempre; un ajuste con cajaCorregidaId de una caja cerrada de B responde igual que con un id que no existe
//   (en `ajuste-registrar`); abrir en A no cuenta ninguna caja de B y un cobro en A nunca usa una caja de B (en `apertura-por-persona` y `caja-propia-cobros`); un cuerpo con `academiaId`, `abiertaPor`, `usuarioId`, `metodo`
//   (en el ajuste) o cualquier campo fuera del contrato responde 400 sin escribir. Las filas y la auditoría de B no cambian.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];

describe('permisos del ajuste y reapertura eliminada (criterio 7)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cajaAdmin: CajaDePrueba;
  let corregida: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    corregida = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });
    cajaAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id);
    await insertarAuditoria(e.A.id, 'ACCION_PREVIA_A');
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function estado() {
    return {
      cajasA: await instantaneaDeCaja(e.A.id),
      cajasB: await instantaneaDeCaja(e.B.id),
      auditoriaA: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
      auditoriaB: JSON.stringify(await leerAuditoriaDeAcademia(e.B.id)),
    };
  }

  it('criterio 7: la matriz cambia REABRIR_CAJA por AJUSTAR_CAJA (solo ADMIN: TODO) y conserva el mismo número de filas', () => {
    const matriz = MATRIZ_PERMISOS as Readonly<Record<string, unknown>>;

    expect(matriz['AJUSTAR_CAJA']).toEqual({ ADMIN: 'TODO' });
    expect(Object.keys(matriz)).not.toContain('REABRIR_CAJA');
    expect(matriz['ABRIR_CERRAR_CAJA']).toEqual({ ADMIN: 'TODO', SECRETARIA: 'TODO' });
    // Historia 041a (criterio 1): la matriz suma APROBAR_PROPUESTAS (de 28 a 29).
    // Historia 036a (criterio 3): la matriz suma VER_AUDITORIA (de 29 a 30).
    expect(Object.keys(matriz)).toHaveLength(31);
  });

  it('criterio 7: el ADMIN registra un ajuste (201) y deja su auditoría', async () => {
    exigirRutaDeAjustes(ctx.app);

    const respuesta = await ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), cookies.admin, cuerpoAjuste(corregida.id));

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(respuesta.cacheControl).toBe('no-store');
    expect(await leerAuditoriaDeAcademia(e.A.id, 'CAJA_AJUSTE_REGISTRADO')).toHaveLength(1);
  });

  describe('el ajuste, rol por rol', () => {
    it.each(['secretaria', 'entrenador', 'alumno'] as Rol[])(
      'criterio 7: %s recibe 403 SIN_PERMISO en el ajuste, con un cuerpo válido, con uno inválido, con un id inválido o con el de una caja ajena, sin escribir ni auditar',
      async (rol) => {
        exigirRutaDeAjustes(ctx.app);
        const antes = await estado();
        const envios = [
          ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), cookies[rol], cuerpoAjuste(corregida.id)),
          ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), cookies[rol], { academiaId: e.B.id }),
          ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), cookies[rol], {}),
          ctx.http.post(rutaAjusteDeCaja('no-es-un-uuid'), cookies[rol], cuerpoAjuste(corregida.id)),
          ctx.http.post(rutaAjusteDeCaja(randomUUID()), cookies[rol], cuerpoAjuste(randomUUID())),
        ];

        for (const respuesta of await Promise.all(envios)) {
          expect(respuesta.status, respuesta.texto).toBe(403);
          expect(codigoDe(respuesta)).toBe('SIN_PERMISO');
          expect(respuesta.cacheControl).toBe('no-store');
          expect(respuesta.texto).not.toMatch(/"caja":|"movimiento":|"movimientos":|"montoInicial"|"resumen"/);
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 7: sin sesión, el ajuste responde 401 NO_AUTENTICADO, ni con un cuerpo inválido, y no escribe nada', async () => {
      exigirRutaDeAjustes(ctx.app);
      const antes = await estado();

      const valido = await ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), undefined, cuerpoAjuste(corregida.id));
      const invalido = await ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), undefined, {});
      const conTokenFalso = await ctx.http.post(
        rutaAjusteDeCaja(cajaAdmin.id),
        'aq_sesion=no-es-un-token',
        cuerpoAjuste(corregida.id),
      );

      for (const respuesta of [valido, invalido, conTokenFalso]) {
        expect(respuesta.status, respuesta.texto).toBe(401);
        expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 7: el permiso se comprueba antes que el cuerpo: con un cuerpo inválido el ADMIN recibe 400 y la SECRETARIA 403', async () => {
      exigirRutaDeAjustes(ctx.app);

      const delAdmin = await ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), cookies.admin, { academiaId: e.B.id });
      const deLaSecretaria = await ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), cookies.secretaria, {
        academiaId: e.B.id,
      });

      expect([delAdmin.status, codigoDe(delAdmin)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect([deLaSecretaria.status, codigoDe(deLaSecretaria)]).toEqual([403, 'SIN_PERMISO']);
    });
  });

  describe('la reapertura ya no existe', () => {
    it.each(ROLES)(
      'criterio 7: POST /api/cajas/{id}/reapertura responde 404 NO_ENCONTRADO al rol %s (también al administrador), sin escribir ni auditar',
      async (rol) => {
        const antes = await estado();

        const respuesta = await ctx.http.post(rutaReaperturaEliminada(corregida.id), cookies[rol], {
          motivo: 'Se cerró por error a mediodía',
        });

        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
        expect(await estado()).toEqual(antes);
      },
    );

    it.each(ROLES)(
      'criterio 7: PATCH /api/cajas/{id}/reapertura responde 404 al rol %s, sin escribir ni auditar',
      async (rol) => {
        const antes = await estado();

        const respuesta = await ctx.http.patch(rutaReaperturaEliminada(corregida.id), cookies[rol], {
          motivo: 'Se cerró por error a mediodía',
        });

        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 7: la ruta ya no está registrada, y sí lo está la del ajuste', () => {
      const rutas = rutasRegistradas(ctx.app).map(([metodo, ruta]) => `${metodo} ${ruta}`);

      expect(rutas.filter((ruta) => /^[A-Z]+ \/api\/cajas\/:\w+\/reapertura$/.test(ruta))).toEqual([]);
      expect(rutas.some((ruta) => /^POST \/api\/cajas\/:\w+\/ajustes$/.test(ruta))).toBe(true);
    });
  });
});

describe('aislamiento entre academias en la caja de cada persona (criterio 9)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cajaAdmin: CajaDePrueba;
  let corregida: CajaDePrueba;
  let deB: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    corregida = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });
    cajaAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id);
    deB = await crearCajaDePrueba(e.B.id, e.adminB.id);
    await crearCajaDePrueba(e.B.id, e.secretariaB.id);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function estado() {
    return {
      cajasA: await instantaneaDeCaja(e.A.id),
      cajasB: await instantaneaDeCaja(e.B.id),
      auditoriaA: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
      auditoriaB: JSON.stringify(await leerAuditoriaDeAcademia(e.B.id)),
    };
  }

  it('criterio 9: un ajuste, un egreso y un cierre sobre el id de una caja de B responden el 404 de siempre (el mismo cuerpo que un id inexistente), sin escribir en A ni en B', async () => {
    exigirRutaDeAjustes(ctx.app);
    const antes = await estado();

    const ajeno = [
      await ctx.http.post(rutaAjusteDeCaja(deB.id), cookies.admin, cuerpoAjuste(corregida.id)),
      await ctx.http.post(rutaCaja(deB.id, '/egresos'), cookies.admin, cuerpoEgreso()),
      await ctx.http.post(rutaCaja(deB.id, '/cierre'), cookies.admin, cuerpoCierre()),
    ];
    const inexistente = [
      await ctx.http.post(rutaAjusteDeCaja(randomUUID()), cookies.admin, cuerpoAjuste(corregida.id)),
      await ctx.http.post(rutaCaja(randomUUID(), '/egresos'), cookies.admin, cuerpoEgreso()),
      await ctx.http.post(rutaCaja(randomUUID(), '/cierre'), cookies.admin, cuerpoCierre()),
    ];

    for (const [i, respuesta] of ajeno.entries()) {
      expect(respuesta.status, respuesta.texto).toBe(404);
      expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
      expect(respuesta.body).toEqual(inexistente[i]?.body);
    }
    expect(await estado()).toEqual(antes);
  });

  it('criterio 9: el ADMIN de B no toca las cajas de A: ajuste, egreso y cierre sobre la caja del administrador de A responden 404 sin escribir', async () => {
    exigirRutaDeAjustes(ctx.app);
    const antes = await estado();

    const respuestas = [
      await ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), cookies.adminB, cuerpoAjuste(corregida.id)),
      await ctx.http.post(rutaCaja(cajaAdmin.id, '/egresos'), cookies.adminB, cuerpoEgreso()),
      await ctx.http.post(rutaCaja(cajaAdmin.id, '/cierre'), cookies.adminB, cuerpoCierre()),
    ];

    for (const respuesta of respuestas) expect(respuesta.status, respuesta.texto).toBe(404);
    expect(await estado()).toEqual(antes);
  });

  it.each([
    ['academiaId', { academiaId: randomUUID() }],
    ['abiertaPor', { abiertaPor: randomUUID() }],
    ['usuarioId', { usuarioId: randomUUID() }],
    ['un campo fuera del contrato', { cualquiera: 'x' }],
  ] as [string, Record<string, unknown>][])(
    'criterio 9: un cuerpo con %s responde 400 SOLICITUD_INVALIDA en la apertura, el egreso, el cierre y el ajuste, sin escribir en A ni en B',
    async (_nombre, sobre) => {
      exigirRutaDeAjustes(ctx.app);
      const antes = await estado();

      const respuestas = [
        await ctx.http.post('/api/cajas', cookies.secretaria2, cuerpoApertura(sobre)),
        await ctx.http.post(rutaCaja(cajaAdmin.id, '/egresos'), cookies.admin, cuerpoEgreso(sobre)),
        await ctx.http.post(rutaCaja(cajaAdmin.id, '/cierre'), cookies.admin, cuerpoCierre(sobre)),
        await ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), cookies.admin, cuerpoAjuste(corregida.id, sobre)),
      ];

      for (const respuesta of respuestas) {
        expect(respuesta.status, respuesta.texto).toBe(400);
        expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
      }
      expect(await estado()).toEqual(antes);
    },
  );

  it('criterio 9: el método en el cuerpo del ajuste (y del egreso) es un campo de más: 400 sin escribir', async () => {
    exigirRutaDeAjustes(ctx.app);
    const antes = await estado();

    const ajuste = await ctx.http.post(
      rutaAjusteDeCaja(cajaAdmin.id),
      cookies.admin,
      cuerpoAjuste(corregida.id, { metodo: 'YAPE' }),
    );
    const egreso = await ctx.http.post(
      rutaCaja(cajaAdmin.id, '/egresos'),
      cookies.admin,
      cuerpoEgreso({ metodo: 'YAPE' }),
    );

    expect(ajuste.status, ajuste.texto).toBe(400);
    expect(egreso.status, egreso.texto).toBe(400);
    expect(await estado()).toEqual(antes);
  });

  it('criterio 9: el detalle, la lista y /actual de A nunca traen una caja de B', async () => {
    const lista = await ctx.http.get('/api/cajas', cookies.admin);
    const detalle = await ctx.http.get(`/api/cajas/${deB.id}`, cookies.admin);
    const actual = await ctx.http.get('/api/cajas/actual', cookies.secretaria);

    expect(lista.texto).not.toContain(deB.id);
    expect(detalle.status, detalle.texto).toBe(404);
    expect(actual.body).toEqual({ caja: null });
  });
});
