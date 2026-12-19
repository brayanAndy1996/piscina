// spec: 030-caja-por-turnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  crearCajaDePrueba,
  cuerpoEgreso,
  enLima,
  instantaneaDeCaja,
  leerMovimientos,
  rutaCaja,
} from '../../utilidades/caja';
import {
  cuerpoAjuste,
  crearCajaCerradaDePrueba,
  egresoEnCajaAbiertaImitado,
  rutaAjusteDeCaja,
} from '../../utilidades/caja-turnos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  detallesDeRespuesta,
  type EscenarioPagos,
  exigirRutasDePagos,
  instantaneaDeLaAcademia,
} from '../../utilidades/escenario-pagos';
import { exigirRutasDe007b, rutaAprobacion, sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import { type AppInscripciones, crearAppInscripciones } from '../../utilidades/inscripciones';
import { obtenerBaseDatos } from '../../utilidades/modulos';
import { codigoDeError, detallesDeError, estadoDeError } from '../../utilidades/caja';
import { exigirRutaDeAjustes } from '../../utilidades/caja-turnos';

// Criterio 16 (crítico, RN-17, RNF-12; criterio 20 de 006): la caja de otro día, por persona. Con la caja de S1 abierta desde el 30/11 y la de S2 abierta el 1/12: a las
// `2026-12-01T05:00:00Z` (00:00 del 1/12 en Lima), un cobro, egreso, ajuste o pago desde caja de S1 responde 409 CAJA_DE_OTRO_DIA con { cajaId, fecha } de la caja de S1, sin
// escribir; los de S2 se aceptan. A las `2026-12-01T04:59:59.999Z`, los de S1 se aceptan. Igual con el proceso en TZ=Asia/Tokyo.
// (El «cobro» es la aprobación de un Yape de un mes que ya terminó, que la 007b permite; el «ajuste», el del administrador cuya caja es de otro día; el «pago desde caja»,
// `registrarEgresoEnCajaAbierta`, la interfaz que usa la 019.)

const ZONA_ORIGINAL = process.env['TZ'];
const CAJA_S1 = '2026-11-30';
const CAJA_S2 = '2026-12-01';
const DOCE_DE_LA_NOCHE_EN_LIMA = new Date('2026-12-01T05:00:00.000Z');
const UN_MILISEGUNDO_ANTES = new Date('2026-12-01T04:59:59.999Z');

describe.each(['UTC', 'Asia/Tokyo'])(
  'la caja de otro día, por persona, con el proceso en TZ=%s (criterio 16)',
  (zona) => {
    let ctx: AppInscripciones;
    let e: EscenarioPagos;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppInscripciones();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      ctx.reloj.fijar(AHORA_007);
      e = await crearEscenarioDePagos();
      exigirRutasDePagos(ctx.app);
      exigirRutasDe007b(ctx.app);
    });
    afterAll(async () => {
      await ctx?.http.cerrar();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    /** La caja de S1 (abierta el 30/11), la de S2 y la del segundo administrador (abiertas el 1/12 a las 00:00) y la del administrador (abierta el 30/11). */
    async function abrirLasCajas() {
      return {
        s1: await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: CAJA_S1, monto_inicial: '100.00' }),
        s2: await crearCajaDePrueba(e.A.id, e.secretariaA2.id, {
          fecha: CAJA_S2,
          abierta_en: enLima(CAJA_S2, '00:00'),
          monto_inicial: '100.00',
        }),
        admin: await crearCajaDePrueba(e.A.id, e.adminA.id, { fecha: CAJA_S1, monto_inicial: '100.00' }),
        admin2: await crearCajaDePrueba(e.A.id, e.adminA2.id, {
          fecha: CAJA_S2,
          abierta_en: enLima(CAJA_S2, '00:00'),
          monto_inicial: '100.00',
        }),
      };
    }

    const aprobar = (pagoId: string, cookie: string) => ctx.http.post(rutaAprobacion(pagoId), {}, { cookie });
    const egreso = (cajaId: string, cookie: string) =>
      ctx.http.post(rutaCaja(cajaId, '/egresos'), cuerpoEgreso({ monto: '10.00' }), { cookie });
    const ajuste = (cajaId: string, corregida: string, cookie: string) =>
      ctx.http.post(rutaAjusteDeCaja(cajaId), cuerpoAjuste(corregida), { cookie });

    describe('a las 00:00 del 1 de diciembre en Lima', () => {
      it('criterio 16: la aprobación de un Yape en la caja de S1 responde 409 CAJA_DE_OTRO_DIA con { cajaId, fecha } de la caja de S1, sin escribir; la de S2 se acepta en su caja', async () => {
        const cajas = await abrirLasCajas();
        const cliente = await sembrarEnVerificacion(e);
        const cookies = cookiesDePagos(e, DOCE_DE_LA_NOCHE_EN_LIMA);
        ctx.reloj.fijar(DOCE_DE_LA_NOCHE_EN_LIMA);
        const antes = await instantaneaDeLaAcademia(e.A.id);

        const deS1 = await aprobar(cliente.pagoId, cookies.secretaria);

        expect(deS1.status, deS1.texto).toBe(409);
        expect(codigoDeRespuesta(deS1)).toBe('CAJA_DE_OTRO_DIA');
        expect(detallesDeRespuesta(deS1)).toEqual({ cajaId: cajas.s1.id, fecha: CAJA_S1 });
        expect(await instantaneaDeLaAcademia(e.A.id)).toBe(antes);

        const deS2 = await aprobar(cliente.pagoId, cookies.secretaria2);

        expect(deS2.status, deS2.texto).toBe(200);
        expect((await leerMovimientos(e.A.id))[0]).toMatchObject({
          caja_id: cajas.s2.id,
          registrado_por: e.secretariaA2.id,
        });
      });

      it('criterio 16: el egreso en la caja de S1 responde 409 CAJA_DE_OTRO_DIA con { cajaId, fecha } y no escribe ni audita; el de S2 en la suya se acepta', async () => {
        const cajas = await abrirLasCajas();
        const cookies = cookiesDePagos(e, DOCE_DE_LA_NOCHE_EN_LIMA);
        ctx.reloj.fijar(DOCE_DE_LA_NOCHE_EN_LIMA);
        const antes = {
          cajas: await instantaneaDeCaja(e.A.id),
          auditoria: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
        };

        const deS1 = await egreso(cajas.s1.id, cookies.secretaria);

        expect(deS1.status, deS1.texto).toBe(409);
        expect(codigoDeRespuesta(deS1)).toBe('CAJA_DE_OTRO_DIA');
        expect(detallesDeRespuesta(deS1)).toEqual({ cajaId: cajas.s1.id, fecha: CAJA_S1 });
        expect(await instantaneaDeCaja(e.A.id)).toBe(antes.cajas);
        expect(JSON.stringify(await leerAuditoriaDeAcademia(e.A.id))).toBe(antes.auditoria);

        const deS2 = await egreso(cajas.s2.id, cookies.secretaria2);

        expect(deS2.status, deS2.texto).toBe(201);
      });

      it('criterio 16: el ajuste del administrador cuya caja es del 30/11 responde 409 CAJA_DE_OTRO_DIA sin escribir; el del administrador con caja del 1/12 se acepta', async () => {
        exigirRutaDeAjustes(ctx.app);
        // La caja cerrada que el ajuste corrige se crea antes: así S1 todavía no tiene otra abierta.
        const corregida = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: '2026-11-20' });
        const cajas = await abrirLasCajas();
        const cookies = cookiesDePagos(e, DOCE_DE_LA_NOCHE_EN_LIMA);
        ctx.reloj.fijar(DOCE_DE_LA_NOCHE_EN_LIMA);
        const antes = await instantaneaDeCaja(e.A.id);

        const deAdmin = await ajuste(cajas.admin.id, corregida.id, cookies.admin);

        expect(deAdmin.status, deAdmin.texto).toBe(409);
        expect(codigoDeRespuesta(deAdmin)).toBe('CAJA_DE_OTRO_DIA');
        expect(detallesDeRespuesta(deAdmin)).toEqual({ cajaId: cajas.admin.id, fecha: CAJA_S1 });
        expect(await instantaneaDeCaja(e.A.id)).toBe(antes);

        const deAdmin2 = await ajuste(cajas.admin2.id, corregida.id, cookies.admin2);

        expect(deAdmin2.status, deAdmin2.texto).toBe(201);
      });

      it('criterio 16: el pago desde caja (registrarEgresoEnCajaAbierta) con la caja de S1 lanza CAJA_DE_OTRO_DIA con { cajaId, fecha } sin insertar; con la de S2 se acepta', async () => {
        const cajas = await abrirLasCajas();
        const baseDatos = await obtenerBaseDatos(ctx.app);

        const deS1 = await egresoEnCajaAbiertaImitado(baseDatos, {
          academiaId: e.A.id,
          actorId: e.secretariaA.id,
          ahora: DOCE_DE_LA_NOCHE_EN_LIMA,
        });

        expect(deS1.ok).toBe(false);
        if (!deS1.ok) {
          expect([estadoDeError(deS1.error), codigoDeError(deS1.error)]).toEqual([409, 'CAJA_DE_OTRO_DIA']);
          expect(detallesDeError(deS1.error)).toEqual({ cajaId: cajas.s1.id, fecha: CAJA_S1 });
        }
        expect(await leerMovimientos(e.A.id)).toHaveLength(0);

        const deS2 = await egresoEnCajaAbiertaImitado(baseDatos, {
          academiaId: e.A.id,
          actorId: e.secretariaA2.id,
          ahora: DOCE_DE_LA_NOCHE_EN_LIMA,
        });

        expect(deS2.ok, JSON.stringify(deS2)).toBe(true);
        expect((await leerMovimientos(e.A.id))[0]).toMatchObject({ caja_id: cajas.s2.id });
      });
    });

    describe('un milisegundo antes de la medianoche de Lima', () => {
      it('criterio 16: a las 23:59:59.999 del 30/11 en Lima, la aprobación, el egreso y el ajuste de la caja del 30/11 se aceptan', async () => {
        exigirRutaDeAjustes(ctx.app);
        const corregida = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: '2026-11-20' });
        const cajas = await abrirLasCajas();
        const cliente = await sembrarEnVerificacion(e);
        const cookies = cookiesDePagos(e, UN_MILISEGUNDO_ANTES);
        ctx.reloj.fijar(UN_MILISEGUNDO_ANTES);

        const aprobada = await aprobar(cliente.pagoId, cookies.secretaria);
        const conEgreso = await egreso(cajas.s1.id, cookies.secretaria);
        const conAjuste = await ajuste(cajas.admin.id, corregida.id, cookies.admin);

        expect(aprobada.status, aprobada.texto).toBe(200);
        expect(conEgreso.status, conEgreso.texto).toBe(201);
        expect(conAjuste.status, conAjuste.texto).toBe(201);
        expect((await leerMovimientos(e.A.id)).map((m) => m.caja_id).sort()).toEqual(
          [cajas.s1.id, cajas.s1.id, cajas.admin.id].sort(),
        );
      });

      it('criterio 16: a las 23:59:59.999 del 30/11 en Lima el pago desde caja de la caja de S1 se acepta', async () => {
        const cajas = await abrirLasCajas();
        const baseDatos = await obtenerBaseDatos(ctx.app);

        const resultado = await egresoEnCajaAbiertaImitado(baseDatos, {
          academiaId: e.A.id,
          actorId: e.secretariaA.id,
          egreso: { claveIdempotencia: randomUUID() },
          ahora: UN_MILISEGUNDO_ANTES,
        });

        expect(resultado.ok, JSON.stringify(resultado)).toBe(true);
        expect((await leerMovimientos(e.A.id))[0]).toMatchObject({ caja_id: cajas.s1.id });
      });
    });
  },
);
