// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el pago desde caja sale de la caja abierta del administrador que paga, así que la caja de las pruebas la abre el administrador. Lo demás no cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conFilaRetenida } from '../../utilidades/carreras';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { leerPagosEntrenadores, sembrarPagoExterno } from '../../utilidades/pagos-entrenadores';
import {
  ACCION_PAGO_ANULADO,
  ACCION_PAGO_REGISTRADO,
  type AppPagos,
  anularPago,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  cuerpoPagoDesdeCaja,
  cuerpoPagoExterno,
  type EscenarioPagosEntrenadores,
  exigirRutasDePagosEntrenadores,
  instantaneaDeLasDos,
  registrarPago,
  type RespuestaPagos,
} from '../../utilidades/pagos-entrenadores-api';
import {
  AHORA_PRUEBAS,
  CLAVE_COMUN,
  contarAuditoria,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  leerUsuario,
} from '../../utilidades/usuarios';

// Criterio 7 (crítico, DT-5 de 002; DT-8): registrar (externo y desde caja) y anular llaman a `bloquearActorVigente` como primera sentencia de su
// transacción; al registrar, con el entrenador como `objetivoId`. Carrera determinista, como la del criterio 9 de 006: la prueba desactiva al ADMIN X
// (`estado = 'INACTIVO'`, `version_token + 1`) en una transacción sin confirmar; X envía un pago externo, un pago desde caja y una anulación válidos,
// que pasan el middleware y quedan esperando; la prueba confirma. Los tres responden 401 NO_AUTENTICADO sin escribir ni auditar. Lo mismo si solo sube
// `version_token`. Sin tiempos ni esperas fijas: el límite de seguridad de `carreras.ts` solo evita que una prueba se cuelgue.
// Control (DT-8): con la fila del entrenador retenida sin cambiarla, el registro también espera (la toma en la misma sentencia que la del actor) y,
// al liberarla, se acepta.

type Enviar = (cookie: string) => Promise<RespuestaPagos>;

interface Peticion {
  nombre: string;
  /** Prepara las filas que la petición necesita y devuelve cómo enviarla. */
  preparar: (e: EscenarioPagosEntrenadores, ctx: AppPagos, actorId: string) => Promise<Enviar>;
  accion: string;
  /** El estado con el que responde si se acepta. */
  exito: 200 | 201;
  /** Qué cambia si la petición se acepta, para el caso de control. */
  comprobarExito: (e: EscenarioPagosEntrenadores) => Promise<void>;
}

const PETICIONES: Peticion[] = [
  {
    nombre: 'POST /api/pagos-entrenadores (externo)',
    preparar: (e, ctx) => Promise.resolve((cookie) => registrarPago(ctx, cookie, cuerpoPagoExterno(e.e1.id))),
    accion: ACCION_PAGO_REGISTRADO,
    exito: 201,
    comprobarExito: async (e) => {
      expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(1);
    },
  },
  {
    nombre: 'POST /api/pagos-entrenadores (desde caja)',
    preparar: async (e, ctx, actorId) => {
      await crearCajaDePrueba(e.A.id, actorId, { monto_inicial: '500.00' });
      return (cookie) => registrarPago(ctx, cookie, cuerpoPagoDesdeCaja(e.e1.id));
    },
    accion: ACCION_PAGO_REGISTRADO,
    exito: 201,
    comprobarExito: async (e) => {
      const pagos = await leerPagosEntrenadores(e.A.id);
      expect(pagos).toHaveLength(1);
      expect(pagos[0]?.origen).toBe('DESDE_CAJA');
    },
  },
  {
    nombre: 'POST /api/pagos-entrenadores/{id}/anulacion',
    preparar: async (e, ctx) => {
      const pago = await sembrarPagoExterno(e.A.id, e.e1.id, e.adminA.id);
      return (cookie) => anularPago(ctx, cookie, pago.id);
    },
    accion: ACCION_PAGO_ANULADO,
    exito: 200,
    comprobarExito: async (e) => {
      expect((await leerPagosEntrenadores(e.A.id))[0]?.estado).toBe('ANULADO');
    },
  },
];

describe('criterio 7: quien pide sigue vigente dentro de la transacción de los pagos a entrenadores', () => {
  let ctx: AppPagos;
  let e: EscenarioPagosEntrenadores;

  beforeAll(async () => {
    ctx = await crearAppPagosEntrenadores();
  });
  beforeEach(async () => {
    exigirRutasDePagosEntrenadores(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDePagosEntrenadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** Un administrador más de A, que es quien pide (la prueba lo desactiva o le cierra la sesión mientras la petición espera). */
  const nuevoAdmin = () => crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', clave: CLAVE_COMUN });

  describe('X deja de estar vigente mientras la petición espera: 401 NO_AUTENTICADO y no se escribe nada', () => {
    const CASOS = PETICIONES.flatMap((peticion, indice) =>
      [
        { cambio: 'desactivar' as const, estado: 'INACTIVO' },
        { cambio: 'solo-version' as const, estado: 'ACTIVO' },
      ].map((cambio) => ({ indice, nombre: peticion.nombre, ...cambio })),
    );

    it.each(CASOS)(
      'criterio 7 ($nombre, $cambio): X envía una petición válida, espera el bloqueo y al confirmar la prueba responde 401; no se crea ni cambia ninguna fila y no hay auditoría',
      async ({ indice, cambio, estado }) => {
        const peticion = PETICIONES[indice] as Peticion;
        const x = await nuevoAdmin();
        const enviar = await peticion.preparar(e, ctx, x.id);
        const antes = await instantaneaDeLasDos(e);
        const versionAntes = (await leerUsuario(e.A.id, x.id))?.version_token ?? 0;

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: e.A.id,
          actorId: x.id,
          cambio,
          liberar: 'COMMIT',
          enviar: () => enviar(cookieDeUsuario(x, AHORA_PRUEBAS)),
        });

        expect
          .soft(
            esperoElBloqueo,
            `${peticion.nombre}: la petición debía quedar esperando el bloqueo de la fila del actor`,
          )
          .toBe(true);
        expect.soft(resultado.status, `${peticion.nombre}: ${resultado.texto}`).toBe(401);
        expect.soft(resultado.body?.['codigo']).toBe('NO_AUTENTICADO');
        const fila = await leerUsuario(e.A.id, x.id);
        expect(fila?.estado, 'X quedó como lo dejó la prueba').toBe(estado);
        expect(fila?.version_token, 'el que dejó la prueba').toBe(versionAntes + 1);
        expect(await instantaneaDeLasDos(e), 'ninguna fila de los pagos ni de la caja cambia, en A ni en B').toEqual(
          antes,
        );
        expect(await leerAuditoriaDeAcademia(e.A.id, peticion.accion)).toHaveLength(0);
        expect(await contarAuditoria(e.A.id), 'ni la auditoría de la caja').toBe(0);
      },
    );
  });

  describe('control: la prueba bloquea la fila sin cambiarla y hace ROLLBACK', () => {
    it.each(PETICIONES.map((peticion, indice) => ({ indice, nombre: peticion.nombre })))(
      'criterio 7 (control, $nombre): la petición espera el bloqueo de la fila del actor y, al liberarlo, tiene éxito y registra una sola auditoría de su acción',
      async ({ indice }) => {
        const peticion = PETICIONES[indice] as Peticion;
        const x = await nuevoAdmin();
        const enviar = await peticion.preparar(e, ctx, x.id);

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: e.A.id,
          actorId: x.id,
          cambio: 'bloquear-sin-cambiar',
          liberar: 'ROLLBACK',
          enviar: () => enviar(cookieDeUsuario(x, AHORA_PRUEBAS)),
        });

        expect
          .soft(
            esperoElBloqueo,
            `${peticion.nombre} debía pasar por el bloqueo de la fila del actor (bloquearActorVigente)`,
          )
          .toBe(true);
        expect(resultado.status, `${peticion.nombre}: ${resultado.texto}`).toBe(peticion.exito);
        await peticion.comprobarExito(e);
        expect(await leerAuditoriaDeAcademia(e.A.id, peticion.accion)).toHaveLength(1);
        expect((await leerUsuario(e.A.id, x.id))?.estado).toBe('ACTIVO');
      },
    );
  });

  describe('al registrar, el entrenador también se bloquea en la misma sentencia (DT-8)', () => {
    it.each([
      ['externo', (id: string) => cuerpoPagoExterno(id)],
      ['desde caja', (id: string) => cuerpoPagoDesdeCaja(id)],
    ])(
      'criterio 7 (control, %s): con la fila del entrenador retenida sin cambiarla, el registro espera el bloqueo y, al liberarlo, se acepta con 201',
      async (origen, cuerpo) => {
        if (origen === 'desde caja') await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: e.A.id,
          actorId: e.e1.id,
          cambio: 'bloquear-sin-cambiar',
          liberar: 'ROLLBACK',
          enviar: () => registrarPago(ctx, cookieDeUsuario(e.adminA, AHORA_PRUEBAS), cuerpo(e.e1.id)),
        });

        expect
          .soft(esperoElBloqueo, 'el registro debía esperar el bloqueo de la fila del entrenador (objetivoId)')
          .toBe(true);
        expect(resultado.status, resultado.texto).toBe(201);
        expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(1);
        expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_PAGO_REGISTRADO)).toHaveLength(1);
      },
    );
  });
});
