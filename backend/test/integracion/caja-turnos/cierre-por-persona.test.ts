// spec: 030-caja-por-turnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_CERRADA,
  ACCION_CAJA_ABIERTA,
  type AppCaja,
  AYER,
  cajaDe,
  codigoDe,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoApertura,
  cuerpoCierre,
  cuerpoEgreso,
  type EscenarioCaja,
  exigirRutasDeCaja,
  instantaneaDeCaja,
  leerCajas,
  leerCierres,
  leerMovimientos,
  rutaCaja,
} from '../../utilidades/caja';
import {
  cuerpoAjuste,
  crearCajaCerradaDePrueba,
  exigirRutaDeAjustes,
  rutaAjusteDeCaja,
  rutaReaperturaEliminada,
} from '../../utilidades/caja-turnos';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 23 (crítico, HU-27, D-39 punto 6; P1 aprobada por Bryan): quién cierra cada caja. S1 cierra la suya como el criterio 29 de 006. S2 sobre la caja de S1: 404 NO_ENCONTRADO sin escribir.
//   Un ADMIN de A puede cerrar la caja abierta de otra persona (por ejemplo, la de una secretaria que se fue sin cerrar), contando el efectivo: responde 200, `cerrado_por` es el administrador
//   y `CAJA_CERRADA` lo audita. Un ADMIN de B: 404. El resto del cierre (criterios 29 a 34 de 006) no cambia.
// Criterio 24 (crítico, D-39 punto 5): una caja cerrada no vuelve a abrirse. Después del cierre de C: un egreso, cobro o ajuste en C responde CAJA_CERRADA (o SIN_CAJA_ABIERTA por la interfaz) sin
//   escribir; POST /api/cajas/{C}/reapertura responde 404; una apertura crea una caja nueva, con otro id, sin tocar C ni su cierre; un reintento del cierre con su clave responde 200 con C CERRADA.

describe('el cierre de la caja de cada persona (criterios 23 y 24)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const cerrar = (cajaId: string, cookie: string, cuerpo: unknown = cuerpoCierre()) =>
    ctx.http.post(rutaCaja(cajaId, '/cierre'), cookie, cuerpo);
  const auditorias = (accion = ACCION_CAJA_CERRADA) => leerAuditoriaDeAcademia(e.A.id, accion);
  async function estado() {
    return {
      cajasA: await instantaneaDeCaja(e.A.id),
      cajasB: await instantaneaDeCaja(e.B.id),
      auditoriaA: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
      auditoriaB: JSON.stringify(await leerAuditoriaDeAcademia(e.B.id)),
    };
  }

  describe('criterio 23: quién cierra cada caja', () => {
    it('criterio 23: S1 cierra la suya con el cierre de 006: 200 con la caja CERRADA, su cierre (cerrado por S1) y un CAJA_CERRADA; la caja de S2 sigue abierta', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
      const deS2 = await crearCajaDePrueba(e.A.id, e.secretariaA2.id, { monto_inicial: '50.00' });

      const respuesta = await cerrar(deS1.id, cookies.secretaria, cuerpoCierre({ montoDeclarado: '100.00' }));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(cajaDe(respuesta)).toMatchObject({ id: deS1.id, estado: 'CERRADA' });
      expect(cajaDe(respuesta).cierres[0]).toMatchObject({
        numero: 1,
        cerradoPor: { id: e.secretariaA.id },
        tardio: false,
      });
      const cajas = await leerCajas(e.A.id);
      expect(cajas.find((caja) => caja.id === deS2.id)?.estado).toBe('ABIERTA');
      const auditadas = await auditorias();
      expect(auditadas).toHaveLength(1);
      expect(auditadas[0]).toMatchObject({ entidad_id: deS1.id, actor_id: e.secretariaA.id });
    });

    it('criterio 23: el cierre de S1 no incluye lo que S2 registró en su caja (cada caja cuadra solo lo suyo)', async () => {
      const alumno = await crearAlumnoDeCaja(e.A.id);
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
      const deS2 = await crearCajaDePrueba(e.A.id, e.secretariaA2.id, { monto_inicial: '50.00' });
      await crearIngresoDePrueba(e.A.id, deS1.id, e.secretariaA.id, alumno.id, { monto: '42.00' });
      await crearEgresoDePrueba(e.A.id, deS2.id, e.secretariaA2.id, { monto: '10.00' });

      const respuesta = await cerrar(
        deS1.id,
        cookies.secretaria,
        cuerpoCierre({ montoDeclarado: '142.00', ultimoMovimientoVisto: 1 }),
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      const cierre = cajaDe(respuesta).cierres[0];
      expect(cierre?.esperado.efectivo).toBe('142.00');
      expect(cierre?.egresos.efectivo).toBe('0.00');
      expect(cierre?.movimientosHasta).toBe(1);
      expect(cierre?.diferencia).toBe('0.00');
    });

    it('criterio 23: S2 sobre la caja de S1 responde 404 NO_ENCONTRADO (el mismo cuerpo que un id inexistente) sin escribir ni auditar', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
      const antes = await estado();

      const ajena = await cerrar(deS1.id, cookies.secretaria2);
      const inexistente = await cerrar(randomUUID(), cookies.secretaria2);

      expect(ajena.status, ajena.texto).toBe(404);
      expect(codigoDe(ajena)).toBe('NO_ENCONTRADO');
      expect(ajena.body).toEqual(inexistente.body);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 23: un ADMIN de A cierra la caja abierta de otra persona, contando el efectivo: 200, cerrado por el administrador, y CAJA_CERRADA lo audita con él como actor', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
      await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '0.00' });

      const respuesta = await cerrar(deS1.id, cookies.admin, cuerpoCierre({ montoDeclarado: '100.00' }));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(cajaDe(respuesta)).toMatchObject({ id: deS1.id, estado: 'CERRADA', abiertaPor: { id: e.secretariaA.id } });
      expect(cajaDe(respuesta).cierres[0]).toMatchObject({ cerradoPor: { id: e.adminA.id } });
      expect((await leerCierres(e.A.id))[0]).toMatchObject({ caja_id: deS1.id, cerrado_por: e.adminA.id });
      const auditadas = await auditorias();
      expect(auditadas).toHaveLength(1);
      expect(auditadas[0]).toMatchObject({ entidad_id: deS1.id, actor_id: e.adminA.id });
    });

    it('criterio 23: el administrador cierra la caja de una secretaria que se fue sin cerrar el día anterior (cierre tardío) y el cierre exige la diferencia explicada como siempre', async () => {
      const pendiente = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER, monto_inicial: '100.00' });

      const sinExplicar = await cerrar(pendiente.id, cookies.admin, cuerpoCierre({ montoDeclarado: '90.00' }));
      expect(sinExplicar.status, sinExplicar.texto).toBe(400);
      const conExplicacion = await cerrar(
        pendiente.id,
        cookies.admin,
        cuerpoCierre({ montoDeclarado: '90.00', observacion: 'Faltaron S/ 10 al contar' }),
      );

      expect(conExplicacion.status, conExplicacion.texto).toBe(200);
      expect(cajaDe(conExplicacion).cierres[0]).toMatchObject({
        tardio: true,
        resultado: 'FALTANTE',
        cerradoPor: { id: e.adminA.id },
      });
    });

    it('criterio 23: el segundo administrador también cierra la caja de otra persona; ninguna secretaria cierra la de otra', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      const deAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id);

      const porAdmin2 = await cerrar(deAdmin.id, cookies.admin2);
      const porS2 = await cerrar(deS1.id, cookies.secretaria2);

      expect(porAdmin2.status, porAdmin2.texto).toBe(200);
      expect(porS2.status, porS2.texto).toBe(404);
      expect((await leerCajas(e.A.id)).find((caja) => caja.id === deS1.id)?.estado).toBe('ABIERTA');
    });

    it('criterio 23: un ADMIN de B sobre la caja de A responde 404 NO_ENCONTRADO sin escribir, aunque B tenga su caja', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      await crearCajaDePrueba(e.B.id, e.adminB.id);
      const antes = await estado();

      const respuesta = await cerrar(deS1.id, cookies.adminB);

      expect(respuesta.status, respuesta.texto).toBe(404);
      expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 23: el doble clic de S1 en su cierre (misma clave y monto) responde 200 sin otro cierre; y el cierre con la clave de otra caja, 409 CLAVE_YA_USADA (criterio 34 de 006)', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      const deS2 = await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
      const cuerpo = cuerpoCierre({ montoDeclarado: '100.00' });
      const primera = await cerrar(deS1.id, cookies.secretaria, cuerpo);
      expect(primera.status, primera.texto).toBe(200);

      const repetida = await cerrar(deS1.id, cookies.secretaria, cuerpo);
      const conClaveAjena = await cerrar(deS2.id, cookies.secretaria2, cuerpo);

      expect(repetida.status, repetida.texto).toBe(200);
      expect(await leerCierres(e.A.id)).toHaveLength(1);
      expect(conClaveAjena.status, conClaveAjena.texto).toBe(409);
      expect(codigoDe(conClaveAjena)).toBe('CLAVE_YA_USADA');
    });
  });

  describe('criterio 24: una caja cerrada no vuelve a abrirse', () => {
    it('criterio 24: después del cierre de C, un egreso en C responde 409 CAJA_CERRADA sin escribir ni auditar', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      await cerrar(caja.id, cookies.secretaria, cuerpoCierre({ montoDeclarado: '100.00' }));
      const antes = await estado();

      const respuesta = await ctx.http.post(rutaCaja(caja.id, '/egresos'), cookies.secretaria, cuerpoEgreso());

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDe(respuesta)).toBe('CAJA_CERRADA');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 24: un ajuste en una caja cerrada (la del administrador, ya cerrada) responde 409 CAJA_CERRADA sin escribir', async () => {
      exigirRutaDeAjustes(ctx.app);
      const corregida = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });
      const deAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id);
      await cerrar(deAdmin.id, cookies.admin, cuerpoCierre({ montoDeclarado: '100.00' }));
      const antes = await estado();

      const respuesta = await ctx.http.post(rutaAjusteDeCaja(deAdmin.id), cookies.admin, cuerpoAjuste(corregida.id));

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDe(respuesta)).toBe('CAJA_CERRADA');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 24: POST /api/cajas/{C}/reapertura responde 404 al administrador y a la secretaria, y la caja sigue CERRADA con su cierre', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      await cerrar(caja.id, cookies.secretaria, cuerpoCierre({ montoDeclarado: '100.00' }));
      const antes = await estado();

      for (const cookie of [cookies.admin, cookies.secretaria]) {
        const respuesta = await ctx.http.post(rutaReaperturaEliminada(caja.id), cookie, {
          motivo: 'Se cerró por error a mediodía',
        });
        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
      }

      expect(await estado()).toEqual(antes);
      expect((await leerCajas(e.A.id))[0]?.estado).toBe('CERRADA');
    });

    it('criterio 24: una apertura posterior crea una caja nueva con otro id, sin tocar C ni su cierre', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      await cerrar(caja.id, cookies.secretaria, cuerpoCierre({ montoDeclarado: '100.00' }));
      const cierresAntes = JSON.stringify(await leerCierres(e.A.id));

      const nueva = await ctx.http.post('/api/cajas', cookies.secretaria, cuerpoApertura({ montoInicial: '20.00' }));

      expect(nueva.status, nueva.texto).toBe(201);
      expect(cajaDe(nueva).id).not.toBe(caja.id);
      const cajas = await leerCajas(e.A.id);
      expect(cajas.find((c) => c.id === caja.id)?.estado).toBe('CERRADA');
      expect(cajas.find((c) => c.id === cajaDe(nueva).id)?.estado).toBe('ABIERTA');
      expect(JSON.stringify(await leerCierres(e.A.id))).toBe(cierresAntes);
      expect(await auditorias(ACCION_CAJA_ABIERTA)).toHaveLength(1);
    });

    it('criterio 24: un reintento del cierre con su clave responde 200 con C CERRADA (sin otro cierre)', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      const cuerpo = cuerpoCierre({ montoDeclarado: '100.00' });
      await cerrar(caja.id, cookies.secretaria, cuerpo);
      await ctx.http.post('/api/cajas', cookies.secretaria, cuerpoApertura());

      const repetido = await cerrar(caja.id, cookies.secretaria, cuerpo);

      expect(repetido.status, repetido.texto).toBe(200);
      expect(cajaDe(repetido)).toMatchObject({ id: caja.id, estado: 'CERRADA' });
      expect(await leerCierres(e.A.id)).toHaveLength(1);
    });

    it('criterio 24: una caja cerrada de otra persona tampoco recibe nada: un egreso del administrador en ella responde 404 (no es suya) sin escribir', async () => {
      const cerrada = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });
      const antes = await estado();

      const respuesta = await ctx.http.post(rutaCaja(cerrada.id, '/egresos'), cookies.admin, cuerpoEgreso());

      expect(respuesta.status, respuesta.texto).toBe(404);
      expect(await estado()).toEqual(antes);
      expect(await leerMovimientos(e.A.id)).toHaveLength(0);
    });
  });
});
