// spec: 006-caja (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 8 y «Pruebas protegidas existentes que cambian»; D-39): la carrera suma el ajuste (401 NO_AUTENTICADO sin escribir ni auditar) y deja de usar la reapertura; cada petición
// se prueba sobre la caja del propio actor X (el egreso y el ajuste son de la caja propia; el cierre de la propia caja). Lo que comprueba la prueba no cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conFilaRetenida } from '../../utilidades/carreras';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_ABIERTA,
  ACCION_CAJA_CERRADA,
  ACCION_CAJA_EGRESO,
  ACCION_CAJA_AJUSTE,
  type AppCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  cuerpoApertura,
  cuerpoCierre,
  cuerpoEgreso,
  type EscenarioCaja,
  exigirRutasDeCaja,
  instantaneaDeCaja,
  leerCajas,
  leerCierres,
  leerMovimientos,
  type RespuestaCaja,
  rutaCaja,
} from '../../utilidades/caja';
import { crearCajaCerradaDePrueba, cuerpoAjuste, rutaAjusteDeCaja } from '../../utilidades/caja-turnos';
import {
  AHORA_PRUEBAS,
  CLAVE_COMUN,
  contarAuditoria,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  leerUsuario,
  type RolUsuario,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 9 (crítico, DT-5 de 002): la apertura, el egreso, el cierre y el ajuste (desde la 030, en lugar de la reapertura) llaman a `bloquearActorVigente` como primera sentencia
// de su `conAcademia`. Carrera determinista, como la del criterio 7 de 004: la prueba desactiva a la SECRETARIA X (`estado = 'INACTIVO'`,
// `version_token + 1`) en una transacción sin confirmar; X envía una apertura, un egreso y un cierre válidos, que pasan el middleware y quedan
// esperando; la prueba confirma. Entonces los tres responden 401 NO_AUTENTICADO, sin crear ni cambiar filas ni auditar. Lo mismo con el ADMIN
// que ajusta, y si solo sube `version_token`. Sin tiempos ni esperas fijas: el límite de seguridad de `carreras.ts` solo evita que una prueba
// se cuelgue.

interface Peticion {
  nombre: string;
  /** El rol de X. */
  rol: RolUsuario;
  /** Prepara las filas que la petición necesita. */
  preparar: (e: EscenarioCaja, x: UsuarioDePrueba) => Promise<void>;
  enviar: (ctx: AppCaja, cookie: string, e: EscenarioCaja, x: UsuarioDePrueba) => Promise<RespuestaCaja>;
  accion: string;
  /** Qué cambia si la petición se acepta, para el caso de control. */
  comprobarExito: (e: EscenarioCaja) => Promise<void>;
}

/** La caja abierta de hoy de X (cada persona opera con la suya, 030). */
const unaCajaAbierta = async (e: EscenarioCaja, x: UsuarioDePrueba) => {
  await crearCajaDePrueba(e.A.id, x.id, { monto_inicial: '100.00' });
};
const idDeLaCaja = async (e: EscenarioCaja, x: UsuarioDePrueba) =>
  (await leerCajas(e.A.id)).find((caja) => caja.abierta_por === x.id)?.id ?? '';

const PETICIONES: Peticion[] = [
  {
    nombre: 'POST /api/cajas',
    rol: 'SECRETARIA',
    preparar: () => Promise.resolve(),
    enviar: (ctx, cookie) => ctx.http.post('/api/cajas', cookie, cuerpoApertura()),
    accion: ACCION_CAJA_ABIERTA,
    comprobarExito: async (e) => {
      expect(await leerCajas(e.A.id)).toHaveLength(1);
    },
  },
  {
    nombre: 'POST /api/cajas/{id}/egresos',
    rol: 'SECRETARIA',
    preparar: unaCajaAbierta,
    enviar: async (ctx, cookie, e, x) =>
      ctx.http.post(rutaCaja(await idDeLaCaja(e, x), '/egresos'), cookie, cuerpoEgreso()),
    accion: ACCION_CAJA_EGRESO,
    comprobarExito: async (e) => {
      expect(await leerMovimientos(e.A.id)).toHaveLength(1);
    },
  },
  {
    nombre: 'POST /api/cajas/{id}/cierre',
    rol: 'SECRETARIA',
    preparar: unaCajaAbierta,
    enviar: async (ctx, cookie, e, x) =>
      ctx.http.post(rutaCaja(await idDeLaCaja(e, x), '/cierre'), cookie, cuerpoCierre()),
    accion: ACCION_CAJA_CERRADA,
    comprobarExito: async (e) => {
      expect((await leerCajas(e.A.id))[0]?.estado).toBe('CERRADA');
      expect(await leerCierres(e.A.id)).toHaveLength(1);
    },
  },
  {
    nombre: 'POST /api/cajas/{id}/ajustes',
    rol: 'ADMIN',
    // La caja cerrada que corrige se crea antes de abrir la de X, y es de otra persona (del administrador de la escena).
    preparar: async (e, x) => {
      await crearCajaCerradaDePrueba(e.A.id, e.adminA.id, { fecha: '2026-11-10' });
      await unaCajaAbierta(e, x);
    },
    enviar: async (ctx, cookie, e, x) => {
      const corregida = (await leerCajas(e.A.id)).find((caja) => caja.estado === 'CERRADA');
      return ctx.http.post(rutaAjusteDeCaja(await idDeLaCaja(e, x)), cookie, cuerpoAjuste(corregida?.id ?? ''));
    },
    accion: ACCION_CAJA_AJUSTE,
    comprobarExito: async (e) => {
      expect(await leerMovimientos(e.A.id)).toHaveLength(1);
    },
  },
];

describe('criterio 9: quien pide sigue vigente dentro de la transacción de la caja', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function instantanea() {
    return {
      cajasA: await instantaneaDeCaja(e.A.id),
      cajasB: await instantaneaDeCaja(e.B.id),
      auditoriaA: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
      auditoriaB: JSON.stringify(await leerAuditoriaDeAcademia(e.B.id)),
    };
  }

  describe('X deja de estar vigente mientras la petición espera: 401 NO_AUTENTICADO y no se escribe nada', () => {
    const CASOS = PETICIONES.flatMap((peticion, indice) =>
      [
        { cambio: 'desactivar' as const, estado: 'INACTIVO' },
        { cambio: 'solo-version' as const, estado: 'ACTIVO' },
      ].map((cambio) => ({ indice, nombre: peticion.nombre, ...cambio })),
    );

    it.each(CASOS)(
      'criterio 9 ($nombre, $cambio): X envía una petición válida, espera el bloqueo y al confirmar la prueba responde 401; no se crea ni cambia ninguna fila y no hay auditoría',
      async ({ indice, cambio, estado }) => {
        const peticion = PETICIONES[indice] as Peticion;
        const x = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: peticion.rol, clave: CLAVE_COMUN });
        const cookieX = cookieDeUsuario(x, AHORA_PRUEBAS);
        await peticion.preparar(e, x);
        const antes = await instantanea();
        const versionAntes = (await leerUsuario(e.A.id, x.id))?.version_token ?? 0;

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: e.A.id,
          actorId: x.id,
          cambio,
          liberar: 'COMMIT',
          enviar: () => peticion.enviar(ctx, cookieX, e, x),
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
        expect(await instantanea(), 'ninguna fila de la caja ni la auditoría cambia, en A ni en B').toEqual(antes);
        expect(await leerAuditoriaDeAcademia(e.A.id, peticion.accion)).toHaveLength(0);
        expect(await contarAuditoria(e.A.id)).toBe(0);
      },
    );
  });

  describe('control: la prueba bloquea la fila sin cambiarla y hace ROLLBACK', () => {
    it.each(PETICIONES.map((peticion, indice) => ({ indice, nombre: peticion.nombre })))(
      'criterio 9 (control, $nombre): la petición espera el bloqueo de la fila del actor y, al liberarlo, tiene éxito y registra una sola auditoría',
      async ({ indice }) => {
        const peticion = PETICIONES[indice] as Peticion;
        const x = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: peticion.rol, clave: CLAVE_COMUN });
        const cookieX = cookieDeUsuario(x, AHORA_PRUEBAS);
        await peticion.preparar(e, x);

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: e.A.id,
          actorId: x.id,
          cambio: 'bloquear-sin-cambiar',
          liberar: 'ROLLBACK',
          enviar: () => peticion.enviar(ctx, cookieX, e, x),
        });

        expect
          .soft(
            esperoElBloqueo,
            `${peticion.nombre} debía pasar por el bloqueo de la fila del actor (bloquearActorVigente)`,
          )
          .toBe(true);
        expect.soft(resultado.status, `${peticion.nombre}: ${resultado.texto}`).toBeLessThan(300);
        expect(resultado.status).toBeGreaterThanOrEqual(200);
        await peticion.comprobarExito(e);
        expect(await leerAuditoriaDeAcademia(e.A.id, peticion.accion)).toHaveLength(1);
        expect((await leerUsuario(e.A.id, x.id))?.estado).toBe('ACTIVO');
      },
    );
  });
});
