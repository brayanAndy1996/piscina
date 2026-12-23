// spec: 040-cierre-caja (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppCaja,
  type CajaDePrueba,
  camposConError,
  codigoDe,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoCierre,
  type EscenarioCaja,
  exigirRutasDeCaja,
  instantaneaDeCaja,
  mensajeDelCampo,
  rutaCaja,
} from '../../utilidades/caja';
import { desglose, leerCierresConDesglose, ultimoCierreDe } from '../../utilidades/cierre-040-c';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 12 (crítico, sección 2.1, D-23, D-29, D-39): S1 cierra la suya; otra secretaria sobre la de S1, 404; el administrador, la de
// cualquiera de A con las mismas reglas (desglose, tres métodos y quién recibió); un ADMIN de B, 404; ENTRENADOR y ALUMNO, 403. Una caja
// cerrada no se reabre y nada de su cierre se corrige. (El Superadmin, sin la ruta, ya lo cubre `permisos.test.ts`.)

describe('quién puede cerrar la caja, con los tres métodos (criterio 12)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let caja: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    const alumno = await crearAlumnoDeCaja(e.A.id);
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { monto: '88.00', metodo: 'YAPE' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** Un cuerpo que cuadra: S/ 100 en efectivo, S/ 88 de Yape y sin transferencia. */
  const cuerpo = (sobre: Record<string, unknown> = {}): Record<string, unknown> =>
    cuerpoCierre({
      claveIdempotencia: randomUUID(),
      desglose: desglose({ billete100: 1 }),
      declaradoYape: '88',
      declaradoTransferencia: '0',
      recibidoPor: 'Rosa Alvarez',
      ultimoMovimientoVisto: 1,
      ...sobre,
    });
  const cerrar = (cuerpoEnviado: unknown, cookie: string, id = caja.id) =>
    ctx.http.post(rutaCaja(id, '/cierre'), cookie, cuerpoEnviado);
  const estado = async () => ({
    A: await instantaneaDeCaja(e.A.id),
    B: await instantaneaDeCaja(e.B.id),
    auditoria: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
  });

  it('criterio 12: el administrador cierra la caja de S1 declarando los tres métodos y quién recibió: queda a su nombre como quien cerró', async () => {
    const respuesta = await cerrar(cuerpo({ recibidoPor: 'Pedro Ibarra' }), cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(ultimoCierreDe(respuesta)).toMatchObject({
      cerradoPor: { id: e.adminA.id },
      resultado: 'CUADRA',
      declaradoYape: '88.00',
      recibidoPor: 'Pedro Ibarra',
    });
    expect(await leerCierresConDesglose(e.A.id)).toMatchObject([
      { cerrado_por: e.adminA.id, recibido_por: 'Pedro Ibarra', declarado_yape: '88.00' },
    ]);
  });

  describe('criterio 12: el administrador tiene las mismas reglas', () => {
    it.each([
      ['sin desglose', { desglose: undefined }, 'desglose'],
      ['sin el Yape declarado', { declaradoYape: undefined }, 'declaradoYape'],
      ['sin la transferencia declarada', { declaradoTransferencia: undefined }, 'declaradoTransferencia'],
      ['sin quién recibió', { recibidoPor: undefined }, 'recibidoPor'],
      ['con Yape de menos y sin observación', { declaradoYape: '80' }, 'observacion'],
    ] as const)('criterio 12: %s responde 400 en su campo sin escribir ni auditar', async (_nombre, sobre, campo) => {
      const antes = await estado();
      const enviado = cuerpo(sobre);
      for (const [clave, valor] of Object.entries(enviado)) if (valor === undefined) delete enviado[clave];

      const respuesta = await cerrar(enviado, cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
      expect(camposConError(respuesta)).toContain(campo);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 12: con la diferencia solo en Yape, el mensaje de la observación es el de siempre', async () => {
      const respuesta = await cerrar(cuerpo({ declaradoYape: '80' }), cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(mensajeDelCampo(respuesta, 'observacion')).toBe('Explica la diferencia (sobrante o faltante)');
    });
  });

  it.each([
    ['otra secretaria de A', 'secretaria2', 404, 'NO_ENCONTRADO'],
    ['el administrador de B', 'adminB', 404, 'NO_ENCONTRADO'],
    ['la secretaria de B', 'secretariaB', 404, 'NO_ENCONTRADO'],
    ['el entrenador de A', 'entrenador', 403, 'NO_AUTORIZADO'],
    ['el alumno de A', 'alumno', 403, 'NO_AUTORIZADO'],
  ] as const)(
    'criterio 12: %s (cookie %s), con un cuerpo válido, recibe %i sin escribir ni auditar',
    async (_nombre, quien, status, codigo) => {
      const antes = await estado();

      const respuesta = await cerrar(cuerpo(), cookies[quien]);

      expect(respuesta.status, respuesta.texto).toBe(status);
      if (status === 404) expect(codigoDe(respuesta)).toBe(codigo);
      expect(await estado()).toEqual(antes);
    },
  );

  describe('criterio 12: nada del cierre de una caja cerrada se corrige', () => {
    async function cerrada(): Promise<Record<string, unknown>> {
      const enviado = cuerpo();
      const respuesta = await cerrar(enviado, cookies.secretaria);
      expect(respuesta.status, respuesta.texto).toBe(200);
      return enviado;
    }

    it.each([
      ['otro Yape declarado', { declaradoYape: '80', observacion: 'Corrección' }],
      ['otro conteo', { desglose: desglose({ billete50: 1 }), observacion: 'Corrección' }],
      ['otro nombre de quien recibió', { recibidoPor: 'Pedro Ibarra' }],
    ] as const)(
      'criterio 12: un envío nuevo con %s responde 409 CAJA_CERRADA y lo guardado no cambia',
      async (_nombre, sobre) => {
        await cerrada();
        const antes = await estado();

        for (const cookie of [cookies.secretaria, cookies.admin]) {
          const respuesta = await cerrar(cuerpo(sobre), cookie);
          expect(respuesta.status, respuesta.texto).toBe(409);
          expect(codigoDe(respuesta)).toBe('CAJA_CERRADA');
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 12: no hay ruta para corregir ni reabrir un cierre (404) y nada cambia', async () => {
      await cerrada();
      const antes = await estado();

      for (const sufijo of ['/cierre', '/cierres/1']) {
        for (const metodo of ['put', 'patch'] as const) {
          const respuesta = await ctx.http[metodo](rutaCaja(caja.id, sufijo), cookies.admin, cuerpo());
          expect(respuesta.status, `${metodo} ${sufijo}: ${respuesta.texto}`).toBe(404);
        }
        const borrado = await ctx.http.delete(rutaCaja(caja.id, sufijo), cookies.admin);
        expect(borrado.status, `delete ${sufijo}: ${borrado.texto}`).toBe(404);
      }
      const reapertura = await ctx.http.post(rutaCaja(caja.id, '/reapertura'), cookies.admin, {
        motivo: 'Me equivoqué',
      });
      expect(reapertura.status, reapertura.texto).toBe(404);
      expect(await estado()).toEqual(antes);
    });
  });
});
