import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  exigirRutasDePagos,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import { instantaneaConArchivos } from '../../utilidades/escenario-pagos-007b';
import { exigirRutaDe023a, registrar } from '../../utilidades/escenario-recepcion-023';
import {
  type AppConAlmacen,
  archivosBajo,
  crearAppConAlmacen,
  exigirAlmacen,
} from '../../utilidades/inscripciones-005b';
import { leerPagos } from '../../utilidades/pagos';
import { crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 17 (prueba obligatoria, DR-11; DR-1 de 007; R2-1 de la 007b): si el alumno de la solicitud todavía es cliente (sin cuenta) y ya existe un usuario de la academia con su DNI,
// el registro responde 409 `DNI_DEL_PERSONAL` sin escribir (su aprobación respondería siempre ese 409). Con un alumno que ya tiene cuenta, o con el DNI de un usuario de otra academia, el
// criterio no aplica. El comprobante público no cambia.

describe('el DNI del personal al registrar el comprobante desde recepción (criterio 17)', () => {
  let ctx: AppConAlmacen;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppConAlmacen({ ahora: AHORA_007 });
  });
  beforeEach(async () => {
    exigirAlmacen(ctx);
    ctx.reloj.fijar(AHORA_007);
    ctx.vaciarAlmacen();
    e = await crearEscenarioDePagos();
    exigirRutasDePagos(ctx.app);
    exigirRutaDe023a(ctx.app);
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it.each([['ENTRENADOR'], ['SECRETARIA'], ['ADMIN'], ['ALUMNO']] as const)(
    'con un %s de la academia con el DNI del cliente, el registro responde 409 DNI_DEL_PERSONAL sin escribir, sin archivo y sin auditar',
    async (rol) => {
      const cliente = await sembrarCobrable(e);
      await crearUsuarioDePrueba({ academiaId: e.A.id, rol, dni: cliente.dni });
      const antes = await instantaneaConArchivos(ctx, e);

      const respuesta = await registrar(ctx, cookies.secretaria, cliente.solicitudId);

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'DNI_DEL_PERSONAL']);
      expect(await instantaneaConArchivos(ctx, e)).toBe(antes);
      expect(await leerPagos(e.A.id)).toEqual([]);
      expect(archivosBajo(ctx.raiz)).toEqual([]);
    },
  );

  it('el DNI de un usuario de otra academia no cuenta: el registro se acepta (201)', async () => {
    const cliente = await sembrarCobrable(e);
    await crearUsuarioDePrueba({ academiaId: e.B.id, rol: 'ENTRENADOR', dni: cliente.dni });

    const respuesta = await registrar(ctx, cookies.secretaria, cliente.solicitudId);

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(await leerPagos(e.A.id)).toHaveLength(1);
  });

  it('un alumno que ya tiene su cuenta no es un cliente: el criterio no aplica y el registro se acepta (201)', async () => {
    const cliente = await sembrarCobrable(e, { estadoAlumno: 'ALUMNO_ACTIVO' });
    await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ALUMNO', dni: cliente.dni });

    const respuesta = await registrar(ctx, cookies.secretaria, cliente.solicitudId);

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(await leerPagos(e.A.id)).toHaveLength(1);
  });
});
