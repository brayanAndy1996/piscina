// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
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
import { camposConError, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  type AppConAlmacen,
  archivosBajo,
  crearAppConAlmacen,
  exigirAlmacen,
} from '../../utilidades/inscripciones-005b';
import { leerPagos } from '../../utilidades/pagos';

// Criterio 9 (crítico, RNF-12, D-04): `fechaOperacion` no puede ser posterior a hoy en Lima ni anterior al día en Lima en que se creó la solicitud; si no, 400 `SOLICITUD_INVALIDA` con el campo `fechaOperacion`. Los bordes se prueban con el reloj inyectable en 23:59:59 y
// 00:00:00 de Lima, con el proceso en otra zona horaria (`TZ=UTC` y `TZ=Asia/Tokyo`).
// Lecturas estrictas elegidas: (1) «hoy en Lima» es el día de Lima del reloj inyectable al leer la solicitud, sin depender de la zona del proceso ni de la base; (2) «el día en Lima en que se creó la solicitud» es el de `solicitudes_inscripcion.creado_en`, también en Lima: una solicitud
// creada el 10/11 a las 22:00 de Lima (el 11/11 en UTC) admite el 10/11 y no el 9/11, y una creada el 11/11 a las 00:00:00.000 de Lima (05:00 UTC) no admite el 10/11; (3) el 400 de la fecha no deja pago, archivo ni auditoría; (4) las pruebas de la solicitud de cada borde usan
// su propia solicitud porque un registro correcto la deja EN_VERIFICACION.

const ZONA_ORIGINAL = process.env['TZ'];

describe.each(['UTC', 'Asia/Tokyo'])(
  'la fecha de la operación del registro por recepción, con el proceso en TZ=%s (criterio 9)',
  (zona) => {
    let ctx: AppConAlmacen;
    let e: EscenarioPagos;
    let cookies: ReturnType<typeof cookiesDePagos>;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppConAlmacen({ ahora: AHORA_007 });
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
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
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const registrarEn = (instante: Date, solicitudId: string, fechaOperacion: string): Promise<RespuestaApi> => {
      ctx.reloj.fijar(instante);
      return registrar(ctx, cookiesDePagos(e, instante).secretaria, solicitudId, { fechaOperacion });
    };

    /** La respuesta es el 400 de la fecha y esa solicitud no dejó pago ni archivo (otras solicitudes del mismo caso pueden tener el suyo). */
    async function fechaMala(
      respuesta: RespuestaApi,
      descripcion: string,
      solicitud: { matriculaId: string },
    ): Promise<void> {
      expect([respuesta.status, codigoDeRespuesta(respuesta)], `${descripcion}: ${respuesta.texto}`).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect(camposConError(respuesta), descripcion).toContain('fechaOperacion');
      const pagos = await leerPagos(e.A.id);
      expect(
        pagos.filter((p) => p.matricula_id === solicitud.matriculaId),
        `${descripcion}: dejó un pago`,
      ).toEqual([]);
      expect(archivosBajo(ctx.raiz), `${descripcion}: dejó un archivo sin pago`).toHaveLength(pagos.length);
    }

    it('hoy en Lima y el día en que se creó la solicitud se aceptan; mañana, el día anterior a su creación y fechas lejanas responden 400 con el campo fechaOperacion', async () => {
      const creada = enLima('2026-11-10', '10:00');
      const buenas = ['2026-11-11', '2026-11-10'];
      const malas = ['2026-11-12', '2026-12-31', '2026-11-09', '2026-01-01', '2025-11-11'];

      for (const fecha of malas) {
        const cliente = await sembrarCobrable(e, { creadaEn: creada });
        const antes = await instantaneaConArchivos(ctx, e);
        await fechaMala(await registrarEn(AHORA_007, cliente.solicitudId, fecha), fecha, cliente);
        expect(await instantaneaConArchivos(ctx, e), `${fecha}: cambió algo`).toBe(antes);
      }
      for (const fecha of buenas) {
        const cliente = await sembrarCobrable(e, { creadaEn: creada });
        const respuesta = await registrarEn(AHORA_007, cliente.solicitudId, fecha);
        expect(respuesta.status, `${fecha}: ${respuesta.texto}`).toBe(201);
      }
    });

    it('«hoy» es el día de Lima: a las 23:59:59.999 del 11/11 en Lima el 12/11 es mañana (400); a las 00:00:00.000 del 12/11 es hoy (201)', async () => {
      const una = await sembrarCobrable(e);
      const otra = await sembrarCobrable(e);

      const ultimo = await registrarEn(new Date('2026-11-12T04:59:59.999Z'), una.solicitudId, '2026-11-12');
      const medianoche = await registrarEn(new Date('2026-11-12T05:00:00.000Z'), otra.solicitudId, '2026-11-12');

      await fechaMala(ultimo, '23:59:59.999 de Lima con el 12/11', una);
      expect(medianoche.status, medianoche.texto).toBe(201);
    });

    it('a las 23:59:59.999 del 11/11 en Lima, hoy (11/11) se acepta, y a las 00:00:00.000 del 12/11 el 11/11 (ayer, pero el día en que se creó la solicitud) también', async () => {
      const una = await sembrarCobrable(e);
      const otra = await sembrarCobrable(e);

      const ultimo = await registrarEn(new Date('2026-11-12T04:59:59.999Z'), una.solicitudId, '2026-11-11');
      const medianoche = await registrarEn(new Date('2026-11-12T05:00:00.000Z'), otra.solicitudId, '2026-11-11');

      expect(ultimo.status, ultimo.texto).toBe(201);
      expect(medianoche.status, medianoche.texto).toBe(201);
    });

    it('«el día en que se creó» es el de Lima y no el de UTC: una solicitud creada el 10/11 a las 22:00 de Lima (el 11/11 en UTC) admite el 10/11 y no el 9/11', async () => {
      const creada = enLima('2026-11-10', '22:00');
      expect(creada.toISOString().slice(0, 10)).toBe('2026-11-11');
      const mala = await sembrarCobrable(e, { creadaEn: creada });
      const buena = await sembrarCobrable(e, { creadaEn: creada });

      const delDiaAnterior = await registrarEn(AHORA_007, mala.solicitudId, '2026-11-09');
      const delDia = await registrarEn(AHORA_007, buena.solicitudId, '2026-11-10');

      await fechaMala(delDiaAnterior, 'el 9/11 con una solicitud creada el 10/11 a las 22:00 de Lima', mala);
      expect(delDia.status, delDia.texto).toBe(201);
    });

    it('el borde de la creación: creada el 10/11 a las 23:59:59.999 de Lima admite el 10/11 y no el 9/11; creada el 11/11 a las 00:00:00.000 de Lima ya no admite el 10/11 y sí el 11/11', async () => {
      const ultimoDelDia = new Date('2026-11-11T04:59:59.999Z');
      const primeroDelDia = new Date('2026-11-11T05:00:00.000Z');
      const aceptada = await sembrarCobrable(e, { creadaEn: ultimoDelDia });
      const rechazada = await sembrarCobrable(e, { creadaEn: ultimoDelDia });
      const delPrimero = await sembrarCobrable(e, { creadaEn: primeroDelDia });
      const delPrimeroBuena = await sembrarCobrable(e, { creadaEn: primeroDelDia });

      const a = await registrarEn(AHORA_007, aceptada.solicitudId, '2026-11-10');
      const b = await registrarEn(AHORA_007, rechazada.solicitudId, '2026-11-09');
      const c = await registrarEn(AHORA_007, delPrimero.solicitudId, '2026-11-10');
      const d = await registrarEn(AHORA_007, delPrimeroBuena.solicitudId, '2026-11-11');

      expect(a.status, a.texto).toBe(201);
      await fechaMala(b, '9/11 con una solicitud creada el 10/11 a las 23:59:59.999', rechazada);
      expect([c.status, codigoDeRespuesta(c)], c.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(c)).toContain('fechaOperacion');
      expect(d.status, d.texto).toBe(201);
    });

    it('una fecha mala es 400 aunque el monto y el número también estén mal: la fecha se decide en la lectura corta, antes que el monto, y sin guardar archivo', async () => {
      const cliente = await sembrarCobrable(e);
      ctx.reloj.fijar(AHORA_007);

      const respuesta = await registrar(ctx, cookies.secretaria, cliente.solicitudId, {
        fechaOperacion: '2026-11-12',
        monto: '1.00',
      });

      await fechaMala(respuesta, 'fecha mala y monto malo', cliente);
    });
  },
);
