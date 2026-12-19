// spec: 030-caja-por-turnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AYER,
  type CajaDePrueba,
  cajaDe,
  cookiesDeCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  cuerpoCierre,
  type EscenarioCaja,
  instantaneaDeCaja,
  leerCajas,
  leerCierres,
  leerMovimientos,
  movimientoDe,
  rutaCaja,
} from '../../utilidades/caja';
import { type AppHistorial, crearAppHistorial, rutaPdf } from '../../utilidades/caja-historial';
import {
  crearCajaCerradaDePrueba,
  cuerpoAjuste,
  exigirRutaDeAjustes,
  rutaAjusteDeCaja,
} from '../../utilidades/caja-turnos';
import { extraerTextoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 28 (crítico, sección 4.3): con la caja del administrador con S/ 100.00 iniciales, un ajuste INGRESO de S/ 20.00 y uno EGRESO de S/ 5.50, el resumen da ingresos en efectivo "20.00", egresos
//   "5.50" y esperado en efectivo "114.50"; el cierre guarda esos valores y el PDF lista los dos movimientos como "Ajuste" con su motivo y la caja que corrigen. `calcularResumen` no cambia.
// Criterio 29 (crítico, RN-22): los movimientos siguen sin editarse ni borrarse. Un ajuste equivocado se corrige con otro ajuste en sentido contrario; no hay ruta para cambiar ni borrar un ajuste.

describe('el ajuste en el resumen, el cierre y el PDF (criterios 28 y 29)', () => {
  let ctx: AppHistorial;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cajaAdmin: CajaDePrueba;
  let corregida: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppHistorial();
  });
  beforeEach(async () => {
    exigirRutaDeAjustes(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    corregida = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });
    cajaAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '100.00' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const publicar = (ruta: string, cookie: string, cuerpo: unknown) => ctx.http.enviar('POST', ruta, cookie, cuerpo);
  const ingreso = () =>
    publicar(
      rutaAjusteDeCaja(cajaAdmin.id),
      cookies.admin,
      cuerpoAjuste(corregida.id, { tipo: 'INGRESO', monto: '20.00', motivo: 'Faltó registrar un sobre' }),
    );
  const egreso = () =>
    publicar(
      rutaAjusteDeCaja(cajaAdmin.id),
      cookies.admin,
      cuerpoAjuste(corregida.id, { tipo: 'EGRESO', monto: '5.50', motivo: 'Se cobró de más a un alumno' }),
    );

  describe('criterio 28', () => {
    it('criterio 28: con un ingreso de 20.00 y un egreso de 5.50, el resumen da ingresos en efectivo "20.00", egresos "5.50" y esperado en efectivo "114.50"', async () => {
      await ingreso();
      const segunda = await egreso();

      expect(segunda.status, segunda.texto).toBe(201);
      const resumen = cajaDe(segunda).resumen;
      expect(resumen.ingresos).toEqual({ efectivo: '20.00', yape: '0.00', transferencia: '0.00' });
      expect(resumen.egresos).toEqual({ efectivo: '5.50' });
      expect(resumen.esperado).toEqual({ efectivo: '114.50', yape: '0.00', transferencia: '0.00' });
      expect(resumen.ultimoMovimiento).toBe(2);
      const actual = await ctx.http.get('/api/cajas/actual', cookies.admin);
      expect(cajaDe(actual).resumen).toEqual(resumen);
    });

    it('criterio 28: el cierre guarda esos valores (ingresos, egresos y esperado) y cuadra con S/ 114.50 declarados', async () => {
      await ingreso();
      await egreso();

      const cierre = await publicar(
        rutaCaja(cajaAdmin.id, '/cierre'),
        cookies.admin,
        cuerpoCierre({ montoDeclarado: '114.50', ultimoMovimientoVisto: 2 }),
      );

      expect(cierre.status, cierre.texto).toBe(200);
      const delCierre = cajaDe(cierre).cierres[0];
      expect(delCierre).toMatchObject({
        montoInicial: '100.00',
        ingresos: { efectivo: '20.00', yape: '0.00', transferencia: '0.00' },
        egresos: { efectivo: '5.50' },
        esperado: { efectivo: '114.50', yape: '0.00', transferencia: '0.00' },
        montoDeclarado: '114.50',
        diferencia: '0.00',
        resultado: 'CUADRA',
        movimientosHasta: 2,
      });
      const fila = (await leerCierres(e.A.id)).find((c) => c.caja_id === cajaAdmin.id);
      expect(fila).toMatchObject({
        ingresos_efectivo: '20.00',
        egresos_efectivo: '5.50',
        esperado_efectivo: '114.50',
        monto_declarado: '114.50',
        diferencia: '0.00',
      });
    });

    it('criterio 28: declarar sin contar el ajuste (S/ 100.00) da un faltante de S/ 14.50 y exige la observación', async () => {
      await ingreso();
      await egreso();

      const sinExplicar = await publicar(
        rutaCaja(cajaAdmin.id, '/cierre'),
        cookies.admin,
        cuerpoCierre({ montoDeclarado: '100.00', ultimoMovimientoVisto: 2 }),
      );
      const explicado = await publicar(
        rutaCaja(cajaAdmin.id, '/cierre'),
        cookies.admin,
        cuerpoCierre({ montoDeclarado: '100.00', ultimoMovimientoVisto: 2, observacion: 'No conté el ajuste' }),
      );

      expect(sinExplicar.status, sinExplicar.texto).toBe(400);
      expect(explicado.status, explicado.texto).toBe(200);
      expect(cajaDe(explicado).cierres[0]).toMatchObject({ diferencia: '-14.50', resultado: 'FALTANTE' });
    });

    it('criterio 28: el PDF del cierre lista los dos movimientos como «Ajuste», con su motivo y la caja que corrigen', async () => {
      await ingreso();
      await egreso();
      await publicar(
        rutaCaja(cajaAdmin.id, '/cierre'),
        cookies.admin,
        cuerpoCierre({ montoDeclarado: '114.50', ultimoMovimientoVisto: 2 }),
      );

      const respuesta = await ctx.http.get(rutaPdf(cajaAdmin.id, 1), cookies.admin);

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      expect(tieneFormaDePdf(respuesta.cuerpo)).toBe(true);
      const { texto } = extraerTextoPdf(respuesta.cuerpo);
      expect((texto.match(/Ajuste/g) ?? []).length, `el PDF no lista dos ajustes:\n${texto}`).toBeGreaterThanOrEqual(2);
      expect(texto).toContain('Faltó registrar un sobre');
      expect(texto).toContain('Se cobró de más a un alumno');
      expect(texto, 'la caja que corrigen: su fecha').toMatch(/2026-11-10|10\/11\/2026/);
      expect(texto, 'la caja que corrigen: la persona que la abrió').toContain('Benites');
      expect(texto, 'nunca un DNI').not.toContain(e.secretariaA.dni);
    });
  });

  describe('criterio 29: los movimientos siguen sin editarse ni borrarse', () => {
    it.each([
      ['PATCH', '/api/cajas/{caja}/ajustes/{movimiento}'],
      ['PUT', '/api/cajas/{caja}/ajustes/{movimiento}'],
      ['DELETE', '/api/cajas/{caja}/ajustes/{movimiento}'],
      ['PATCH', '/api/cajas/{caja}/ajustes'],
      ['PUT', '/api/cajas/{caja}/ajustes'],
      ['DELETE', '/api/cajas/{caja}/ajustes'],
      ['PATCH', '/api/movimientos-caja/{movimiento}'],
      ['DELETE', '/api/movimientos-caja/{movimiento}'],
    ] as const)('criterio 29: %s %s responde 404 y no toca nada', async (metodo, plantilla) => {
      const registrado = movimientoDe(await ingreso());
      const antes = {
        movimientos: JSON.stringify(await leerMovimientos(e.A.id)),
        cajas: await instantaneaDeCaja(e.A.id),
      };
      const direccion = plantilla.replace('{caja}', cajaAdmin.id).replace('{movimiento}', registrado.id);

      const respuesta = await ctx.http.enviar(metodo, direccion, cookies.admin, { monto: '1.00', motivo: 'Cambiado' });

      expect(respuesta.status, `${metodo} ${direccion}: ${respuesta.texto}`).toBe(404);
      expect(JSON.stringify(await leerMovimientos(e.A.id))).toBe(antes.movimientos);
      expect(await instantaneaDeCaja(e.A.id)).toBe(antes.cajas);
    });

    it('criterio 29: un ajuste equivocado se corrige con otro ajuste en sentido contrario: el esperado vuelve a lo que era y quedan los dos movimientos', async () => {
      const mal = await ingreso();
      expect(mal.status, mal.texto).toBe(201);
      const contrario = await publicar(
        rutaAjusteDeCaja(cajaAdmin.id),
        cookies.admin,
        cuerpoAjuste(corregida.id, { tipo: 'EGRESO', monto: '20.00', motivo: 'Anula el ajuste anterior' }),
      );

      expect(contrario.status, contrario.texto).toBe(201);
      expect(cajaDe(contrario).resumen.esperado.efectivo).toBe('100.00');
      expect(cajaDe(contrario).movimientos).toHaveLength(2);
      expect((await leerCajas(e.A.id)).find((c) => c.id === corregida.id)?.estado).toBe('CERRADA');
    });
  });
});
