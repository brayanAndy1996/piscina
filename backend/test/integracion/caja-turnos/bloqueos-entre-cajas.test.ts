// spec: 030-caja-por-turnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { codigoDeErrorDeBase } from '../../../src/infraestructura/prisma';
import {
  type AppCaja,
  type CajaDePrueba,
  cobroImitado,
  codigoDe,
  codigoDeError,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  cuerpoCierre,
  cuerpoEgreso,
  estadoDeError,
  ingresoDeEjemplo,
  leerCajas,
  leerMovimientos,
  retenerCaja,
  rutaCaja,
} from '../../utilidades/caja';
import {
  crearCajaCerradaDePrueba,
  cuerpoAjuste,
  exigirRutaDeAjustes,
  rutaAjusteDeCaja,
} from '../../utilidades/caja-turnos';
import {
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
} from '../../utilidades/escenario-pagos';
import { conRetencion, retenerClases } from '../../utilidades/inscripciones';
import { abrirRetenedor, conLimite, esperarEspera, observar } from '../../utilidades/planes-clases';

// Criterio 21 (crítico, regla de carreras de CLAUDE.md): cajas distintas no se esperan ni se interbloquean.
//   - Un cobro de S2 mientras se cierra la caja de S1 (la prueba retiene la fila de la caja de S1): el cobro de S2 no espera y entra a la caja de S2; el cierre de S1 no responde
//     CAJA_CAMBIO por ese cobro.
//   - Un cobro de S1 contra el cierre de su propia caja: el criterio 33 de 006, con la caja de S1 (en `cierre-carreras.test.ts`).
//   - La prueba del orden de bloqueos (criterio 26 de 006) con dos personas y sus cajas, más el ajuste: todas terminan, nunca 40P01 ni 500.

interface Resultado {
  nombre: string;
  status: number;
  codigo: string | undefined;
  sqlstate: string | null;
}

describe('cajas distintas no se esperan ni se interbloquean (criterio 21)', () => {
  let ctx: AppCaja;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let cajaS1: CajaDePrueba;
  let cajaS2: CajaDePrueba;
  let alumnoId: string;

  beforeAll(async () => {
    ctx = await crearAppCaja(AHORA_007);
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e);
    alumnoId = (await crearAlumnoDeCaja(e.A.id)).id;
    cajaS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    cajaS2 = await crearCajaDePrueba(e.A.id, e.secretariaA2.id, { monto_inicial: '100.00' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** Una transacción que imita la de un cobro: actor, clase (si se indica) y, al final, la caja de quien cobra. */
  const cobro = async (usuarioId: string, nombre = 'cobro', claseId?: string): Promise<Resultado> => {
    const resultado = await cobroImitado(await ctx.baseDatos(), {
      academiaId: e.A.id,
      actor: { id: usuarioId },
      ...(claseId === undefined ? {} : { claseId }),
      ingreso: ingresoDeEjemplo(alumnoId, usuarioId),
      ahora: AHORA_007,
    });
    if (resultado.ok) return { nombre, status: 201, codigo: undefined, sqlstate: null };
    return {
      nombre,
      status: estadoDeError(resultado.error) ?? 500,
      codigo: codigoDeError(resultado.error),
      sqlstate: codigoDeErrorDeBase(resultado.error),
    };
  };

  it('criterio 21: con la fila de la caja de S1 retenida por la prueba, el cierre de S1 espera, el cobro de S2 no espera y entra a la caja de S2, y al soltar el cierre de S1 responde 200 (no CAJA_CAMBIO)', async () => {
    const retenedor = await abrirRetenedor(e.A.id);
    try {
      await retenerCaja(e.A.id, cajaS1.id)(retenedor);
      const cierre = observar(
        ctx.http.post(
          rutaCaja(cajaS1.id, '/cierre'),
          cookies.secretaria,
          cuerpoCierre({ montoDeclarado: '100.00', ultimoMovimientoVisto: 0 }),
        ),
      );
      const espero = await esperarEspera(
        async () => (await retenedor.sesionesEsperando()) >= 1,
        [cierre],
        'el cierre de S1 ni respondió ni quedó esperando la fila de su caja.',
      );
      expect(espero, 'el cierre de S1 no esperó la fila de su caja').toBe(true);

      const delCobro = await conLimite(
        cobro(e.secretariaA2.id),
        'el cobro de S2 esperó la caja de S1 (cajas distintas no se esperan)',
      );

      expect(delCobro.status, JSON.stringify(delCobro)).toBe(201);
      expect(cierre.terminada(), 'el cierre de S1 no puede terminar mientras la prueba retiene su caja').toBe(false);
      await retenedor.liberar('COMMIT');
      const delCierre = await conLimite(cierre.resultado, 'el cierre de S1 no respondió tras soltar la caja');

      expect(delCierre.status, delCierre.texto).toBe(200);
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
    const movimientos = await leerMovimientos(e.A.id);
    expect(movimientos).toHaveLength(1);
    expect(movimientos[0]).toMatchObject({ caja_id: cajaS2.id, registrado_por: e.secretariaA2.id });
    const cajas = await leerCajas(e.A.id);
    expect(cajas.find((caja) => caja.id === cajaS1.id)?.estado).toBe('CERRADA');
    expect(cajas.find((caja) => caja.id === cajaS2.id)?.estado).toBe('ABIERTA');
  });

  it('criterio 21: lo mismo con el egreso de S2 contra el cierre de S1: ninguno espera al otro', async () => {
    const retenedor = await abrirRetenedor(e.A.id);
    try {
      await retenerCaja(e.A.id, cajaS1.id)(retenedor);
      const cierre = observar(
        ctx.http.post(
          rutaCaja(cajaS1.id, '/cierre'),
          cookies.secretaria,
          cuerpoCierre({ montoDeclarado: '100.00', ultimoMovimientoVisto: 0 }),
        ),
      );
      await esperarEspera(
        async () => (await retenedor.sesionesEsperando()) >= 1,
        [cierre],
        'el cierre no esperó la caja.',
      );

      const egreso = await conLimite(
        ctx.http.post(rutaCaja(cajaS2.id, '/egresos'), cookies.secretaria2, cuerpoEgreso({ monto: '10.00' })),
        'el egreso de S2 esperó la caja de S1',
      );

      expect(egreso.status, egreso.texto).toBe(201);
      await retenedor.liberar('COMMIT');
      expect((await conLimite(cierre.resultado, 'el cierre no respondió')).status).toBe(200);
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
  });

  describe('el orden de bloqueos con dos personas, sus cajas y el ajuste', () => {
    let cajaAdmin: CajaDePrueba;
    let corregida: CajaDePrueba;

    beforeEach(async () => {
      exigirRutaDeAjustes(ctx.app);
      // La caja cerrada que el ajuste corrige se crea con una persona sin caja abierta (el administrador 2).
      corregida = await crearCajaCerradaDePrueba(e.A.id, e.adminA2.id, { fecha: '2026-11-10' });
      cajaAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '100.00' });
    });

    const egresoS1 = async (): Promise<Resultado> => {
      const r = await ctx.http.post(
        rutaCaja(cajaS1.id, '/egresos'),
        cookies.secretaria,
        cuerpoEgreso({ monto: '10.00' }),
      );
      return { nombre: 'egreso de S1', status: r.status, codigo: codigoDe(r), sqlstate: null };
    };
    const cierreS2 = async (): Promise<Resultado> => {
      const r = await ctx.http.post(
        rutaCaja(cajaS2.id, '/cierre'),
        cookies.secretaria2,
        cuerpoCierre({ montoDeclarado: '100.00', ultimoMovimientoVisto: 0 }),
      );
      return { nombre: 'cierre de S2', status: r.status, codigo: codigoDe(r), sqlstate: null };
    };
    const ajusteAdmin = async (): Promise<Resultado> => {
      const r = await ctx.http.post(rutaAjusteDeCaja(cajaAdmin.id), cookies.admin, cuerpoAjuste(corregida.id));
      return { nombre: 'ajuste', status: r.status, codigo: codigoDe(r), sqlstate: null };
    };
    const egresoAdmin = async (): Promise<Resultado> => {
      const r = await ctx.http.post(
        rutaCaja(cajaAdmin.id, '/egresos'),
        cookies.admin,
        cuerpoEgreso({ monto: '10.00' }),
      );
      return { nombre: 'egreso del administrador', status: r.status, codigo: codigoDe(r), sqlstate: null };
    };

    function comprobar(resultados: Resultado[]): void {
      const texto = JSON.stringify(resultados);
      for (const resultado of resultados) {
        expect(resultado.sqlstate, `interbloqueo en ${resultado.nombre}: ${texto}`).not.toBe('40P01');
        expect(resultado.status, `${resultado.nombre} respondió 500: ${texto}`).toBeLessThan(500);
      }
      const por = (nombre: string) => resultados.find((r) => r.nombre === nombre) as Resultado;
      expect(por('cobro de S1').status, texto).toBe(201);
      expect([201, 409], texto).toContain(por('cobro de S2').status);
      if (por('cobro de S2').status === 409) expect(por('cobro de S2').codigo).toBe('SIN_CAJA_ABIERTA');
      expect(por('egreso de S1').status, texto).toBe(201);
      expect([200, 409], texto).toContain(por('cierre de S2').status);
      if (por('cierre de S2').status === 409) expect(por('cierre de S2').codigo).toBe('CAJA_CAMBIO');
      expect(por('ajuste').status, texto).toBe(201);
      expect(por('egreso del administrador').status, texto).toBe(201);
    }

    it('criterio 21: con la clase retenida, los cobros de S1 y S2 esperan la clase y el egreso de S1, el cierre de S2, el ajuste y el egreso del administrador (que no la tocan) terminan; al soltar, todas terminan, sin 40P01 ni 500', async () => {
      const { resultados } = await conRetencion({
        academiaId: e.A.id,
        retener: retenerClases([e.lunes.id], e.A.id),
        enviar: [
          () => cobro(e.secretariaA.id, 'cobro de S1', e.lunes.id),
          () => cobro(e.secretariaA2.id, 'cobro de S2', e.lunes.id),
          egresoS1,
          cierreS2,
          ajusteAdmin,
          egresoAdmin,
        ],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      comprobar(resultados);
      expect(await leerCajas(e.A.id)).toHaveLength(4);
    });

    it('criterio 21: con la caja de S1 retenida, solo lo que toca la caja de S1 espera; el resto termina, y al soltar todas terminan, sin 40P01 ni 500', async () => {
      const { resultados } = await conRetencion({
        academiaId: e.A.id,
        retener: retenerCaja(e.A.id, cajaS1.id),
        enviar: [
          () => cobro(e.secretariaA.id, 'cobro de S1', e.lunes.id),
          egresoS1,
          () => cobro(e.secretariaA2.id, 'cobro de S2'),
          ajusteAdmin,
        ],
        liberar: 'ROLLBACK',
        enOrden: false,
      });

      const texto = JSON.stringify(resultados);
      for (const resultado of resultados) {
        expect(resultado.sqlstate, texto).not.toBe('40P01');
        expect(resultado.status, texto).toBeLessThan(500);
      }
      expect(
        resultados.map((r) => r.status),
        texto,
      ).toEqual([201, 201, 201, 201]);
    });
  });
});
