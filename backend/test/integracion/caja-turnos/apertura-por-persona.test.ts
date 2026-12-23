// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 040 (spec 040-cierre-caja, criterio 15 y P-1): «otro monto» de la clave repetida pasa de un céntimo más a diez céntimos más ("100.10").
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_ABIERTA,
  AYER,
  type AppCaja,
  cajaDe,
  cerrarCajaDePrueba,
  codigoDe,
  cookiesDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  cuerpoApertura,
  cuerpoCierre,
  detallesDe,
  enLima,
  type EscenarioCaja,
  exigirRutasDeCaja,
  HOY,
  instantaneaDeCaja,
  leerCajas,
  rutaCaja,
} from '../../utilidades/caja';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterios 10, 11 y 13 (críticos, D-39 puntos 1 y 2, HU-25, RN-17; regla de idempotencia de CLAUDE.md): cada persona abre la suya.
//  10. S1 y S2 (sin caja abierta) envían POST /api/cajas y las dos responden 201 con su caja (`abiertaPor` es quien la abrió); queda un CAJA_ABIERTA por
//      caja. El administrador puede abrir la suya mientras las dos siguen abiertas.
//  11. Con la caja de hoy de S1 abierta, otra apertura de S1 (otra clave) responde 409 CAJA_YA_ABIERTA con { cajaId, fecha } de SU caja. Con una caja de S1 abierta
//      desde un día anterior, 409 CAJA_PENDIENTE_DE_CIERRE con esa caja: primero la cierra (tardío). Las cajas abiertas de otras personas nunca impiden abrir.
//      CAJA_DEL_DIA_CERRADA deja de existir: con su caja de hoy ya cerrada, S1 abre otra y responde 201 con la misma fecha. Ningún 409 escribe ni audita.
//  13. Doble clic como el criterio 16 de 006. Si S1 abrió con la clave K y S2 envía una apertura con K (aunque el monto sea el mismo), 409 CLAVE_YA_USADA sin
//      escribir: la clave es de la caja de S1.
// Las aperturas simultáneas están en `apertura-carreras-por-persona.test.ts`.

describe('apertura por persona (criterios 10, 11 y 13)', () => {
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

  const abrir = (cuerpo: unknown, cookie = cookies.secretaria) => ctx.http.post('/api/cajas', cookie, cuerpo);
  const auditorias = () => leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_ABIERTA);
  async function estado() {
    return {
      cajas: await instantaneaDeCaja(e.A.id),
      cajasB: await instantaneaDeCaja(e.B.id),
      auditoria: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
    };
  }

  describe('criterio 10: cada persona abre la suya', () => {
    it('criterio 10: S1 y S2 abren cada una su caja: las dos responden 201, con quién la abrió, y quedan dos cajas ABIERTA y un CAJA_ABIERTA por caja', async () => {
      const deS1 = await abrir(cuerpoApertura({ montoInicial: '100.00' }), cookies.secretaria);
      const deS2 = await abrir(cuerpoApertura({ montoInicial: '50.00' }), cookies.secretaria2);

      expect(deS1.status, deS1.texto).toBe(201);
      expect(deS2.status, deS2.texto).toBe(201);
      expect(cajaDe(deS1).abiertaPor).toMatchObject({ id: e.secretariaA.id });
      expect(cajaDe(deS2).abiertaPor).toMatchObject({ id: e.secretariaA2.id });
      expect(cajaDe(deS1).id).not.toBe(cajaDe(deS2).id);
      const filas = await leerCajas(e.A.id);
      expect(filas.map((caja) => [caja.abierta_por, caja.estado, caja.fecha]).sort()).toEqual(
        [
          [e.secretariaA.id, 'ABIERTA', HOY],
          [e.secretariaA2.id, 'ABIERTA', HOY],
        ].sort(),
      );
      const auditadas = await auditorias();
      expect(auditadas).toHaveLength(2);
      expect(auditadas.map((fila) => fila.entidad_id).sort()).toEqual([cajaDe(deS1).id, cajaDe(deS2).id].sort());
      expect(auditadas.map((fila) => fila.actor_id).sort()).toEqual([e.secretariaA.id, e.secretariaA2.id].sort());
    });

    it('criterio 10: el administrador abre la suya mientras las dos de las secretarias siguen abiertas', async () => {
      await abrir(cuerpoApertura(), cookies.secretaria);
      await abrir(cuerpoApertura(), cookies.secretaria2);

      const deAdmin = await abrir(cuerpoApertura({ montoInicial: '0' }), cookies.admin);

      expect(deAdmin.status, deAdmin.texto).toBe(201);
      expect(cajaDe(deAdmin).abiertaPor).toMatchObject({ id: e.adminA.id });
      expect((await leerCajas(e.A.id)).filter((caja) => caja.estado === 'ABIERTA')).toHaveLength(3);
      expect(await auditorias()).toHaveLength(3);
    });

    it('criterio 10: lo demás de la apertura es el de 006: 201, no-store, fecha de hoy en Lima y el monto con dos decimales', async () => {
      const respuesta = await abrir({ claveIdempotencia: randomUUID(), montoInicial: '150.5' }, cookies.secretaria2);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(cajaDe(respuesta)).toMatchObject({
        estado: 'ABIERTA',
        fecha: HOY,
        montoInicial: '150.50',
        deOtroDia: false,
      });
    });
  });

  describe('criterio 11: una abierta por persona', () => {
    it('criterio 11: con la caja de hoy de S1 abierta, otra apertura de S1 responde 409 CAJA_YA_ABIERTA con { cajaId, fecha } de SU caja, aunque otras personas tengan la suya abierta, y no escribe ni audita', async () => {
      const deS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
      await crearCajaDePrueba(e.A.id, e.adminA.id);
      const antes = await estado();

      const respuesta = await abrir(cuerpoApertura({ montoInicial: '5.00' }), cookies.secretaria);

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDe(respuesta)).toBe('CAJA_YA_ABIERTA');
      expect(detallesDe(respuesta)).toEqual({ cajaId: deS1.id, fecha: HOY });
      expect(await estado()).toEqual(antes);
    });

    it.each([
      ['de ayer', AYER],
      ['de hace una semana', '2026-11-04'],
      ['del mes pasado', '2026-10-15'],
    ])(
      'criterio 11: con una caja de S1 abierta %s, abrir la de hoy responde 409 CAJA_PENDIENTE_DE_CIERRE con esa caja y no escribe ni audita',
      async (_nombre, fecha) => {
        const pendiente = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha });
        await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
        const antes = await estado();

        const respuesta = await abrir(cuerpoApertura(), cookies.secretaria);

        expect(respuesta.status, respuesta.texto).toBe(409);
        expect(codigoDe(respuesta)).toBe('CAJA_PENDIENTE_DE_CIERRE');
        expect(detallesDe(respuesta)).toEqual({ cajaId: pendiente.id, fecha });
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 11: primero cierra la pendiente (cierre tardío) y entonces abre la de hoy: 201', async () => {
      const pendiente = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER });
      expect((await abrir(cuerpoApertura())).status).toBe(409);

      const cierre = await ctx.http.post(
        rutaCaja(pendiente.id, '/cierre'),
        cookies.secretaria,
        cuerpoCierre({ montoDeclarado: '100.00', ultimoMovimientoVisto: 0 }),
      );
      expect(cierre.status, cierre.texto).toBe(200);
      expect(cajaDe(cierre).cierres[0]).toMatchObject({ tardio: true });

      const nueva = await abrir(cuerpoApertura());
      expect(nueva.status, nueva.texto).toBe(201);
      expect(cajaDe(nueva).fecha).toBe(HOY);
    });

    it('criterio 11: las cajas abiertas de otras personas, de hoy o pendientes de otro día, nunca impiden abrir; tampoco las de B', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA2.id, { fecha: AYER });
      await crearCajaDePrueba(e.A.id, e.adminA.id);
      await crearCajaDePrueba(e.B.id, e.secretariaB.id);
      await crearCajaDePrueba(e.B.id, e.adminB.id, { fecha: AYER });

      const respuesta = await abrir(cuerpoApertura(), cookies.secretaria);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(cajaDe(respuesta).abiertaPor).toMatchObject({ id: e.secretariaA.id });
    });

    it('criterio 11: CAJA_DEL_DIA_CERRADA deja de existir: con su caja de hoy ya cerrada, S1 abre otra y responde 201 con la misma fecha y otro id', async () => {
      const cerrada = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      await cerrarCajaDePrueba(e.A.id, cerrada.id, e.secretariaA.id, { cerradoEn: enLima(HOY, '09:30') });

      const respuesta = await abrir(cuerpoApertura({ montoInicial: '30.00' }));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(cajaDe(respuesta).fecha).toBe(HOY);
      expect(cajaDe(respuesta).id).not.toBe(cerrada.id);
      const filas = await leerCajas(e.A.id);
      expect(filas.map((caja) => [caja.fecha, caja.estado]).sort()).toEqual([
        [HOY, 'ABIERTA'],
        [HOY, 'CERRADA'],
      ]);
    });

    it('criterio 11: el mismo usuario puede abrir varias cajas el mismo día, una después de otra', async () => {
      for (const monto of ['10.00', '20.00', '30.00']) {
        const abierta = await abrir(cuerpoApertura({ montoInicial: monto }));
        expect(abierta.status, abierta.texto).toBe(201);
        const cierre = await ctx.http.post(
          rutaCaja(cajaDe(abierta).id, '/cierre'),
          cookies.secretaria,
          cuerpoCierre({ montoDeclarado: monto, ultimoMovimientoVisto: 0 }),
        );
        expect(cierre.status, cierre.texto).toBe(200);
      }

      const filas = await leerCajas(e.A.id);
      expect(filas).toHaveLength(3);
      expect(new Set(filas.map((caja) => caja.fecha))).toEqual(new Set([HOY]));
      expect(filas.every((caja) => caja.estado === 'CERRADA')).toBe(true);
    });
  });

  describe('criterio 13: la clave de la apertura es de la caja de quien la abrió', () => {
    it('criterio 13: el doble clic de S1 (misma clave y monto) responde 200 con su misma caja, sin otra fila ni otra auditoría', async () => {
      const cuerpo = cuerpoApertura({ montoInicial: '120' });
      const primera = await abrir(cuerpo);
      expect(primera.status, primera.texto).toBe(201);
      const antes = await estado();

      const repetida = await abrir(cuerpo);

      expect(repetida.status, repetida.texto).toBe(200);
      expect(cajaDe(repetida)).toEqual(cajaDe(primera));
      expect(await estado()).toEqual(antes);
    });

    it.each([
      ['otra secretaria', 'secretaria2'],
      ['el administrador', 'admin'],
    ] as const)(
      'criterio 13: si S1 abrió con la clave K y %s envía una apertura con K y el mismo monto, responde 409 CLAVE_YA_USADA sin escribir ni auditar',
      async (_nombre, cookie) => {
        const cuerpo = cuerpoApertura({ montoInicial: '100.00' });
        const primera = await abrir(cuerpo, cookies.secretaria);
        expect(primera.status, primera.texto).toBe(201);
        const antes = await estado();

        const ajena = await abrir(cuerpo, cookies[cookie]);

        expect(ajena.status, ajena.texto).toBe(409);
        expect(codigoDe(ajena)).toBe('CLAVE_YA_USADA');
        expect(ajena.texto, 'no devuelve la caja de S1').not.toContain(cajaDe(primera).id);
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 13: la misma clave con otro monto sigue siendo 409 CLAVE_YA_USADA y la clave gana sobre CAJA_YA_ABIERTA', async () => {
      const clave = randomUUID();
      await abrir({ claveIdempotencia: clave, montoInicial: '100.00' });

      const otroMonto = await abrir({ claveIdempotencia: clave, montoInicial: '100.10' });

      expect(otroMonto.status, otroMonto.texto).toBe(409);
      expect(codigoDe(otroMonto)).toBe('CLAVE_YA_USADA');
    });

    it('criterio 13: aunque la caja ya esté cerrada, el reintento de S1 con su clave responde 200 con la caja cerrada (no abre otra)', async () => {
      const cuerpo = cuerpoApertura({ montoInicial: '100.00' });
      const caja = cajaDe(await abrir(cuerpo));
      await cerrarCajaDePrueba(e.A.id, caja.id, e.secretariaA.id);

      const repetida = await abrir(cuerpo);

      expect(repetida.status, repetida.texto).toBe(200);
      expect(cajaDe(repetida)).toMatchObject({ id: caja.id, estado: 'CERRADA' });
      expect(await leerCajas(e.A.id)).toHaveLength(1);
    });
  });
});
