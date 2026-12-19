// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el pago desde caja sale de la caja abierta del administrador que paga, así que la caja de las pruebas la abre el administrador y la secretaria ya no ve la caja de él
// (`GET /api/cajas/actual` es la caja de quien pide). Lo demás no cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type CajaDePrueba, cajaDe, crearCajaDePrueba, HOY, IP_LOCAL, leerMovimientos } from '../../utilidades/caja';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { crearEntrenadorDePrueba, leerPagosEntrenadores } from '../../utilidades/pagos-entrenadores';
import {
  ACCION_PAGO_REGISTRADO,
  type AppPagos,
  CLAVES_DE_PAGO_ENTRENADOR,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  cuerpoPagoDesdeCaja,
  type EscenarioPagosEntrenadores,
  exigirRutasDePagosEntrenadores,
  pagoDe,
  registrarPago,
  sembrarIngresoEnCaja,
} from '../../utilidades/pagos-entrenadores-api';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 12 (crítico, HU-39: «se crea automáticamente un egreso en la caja abierta del día»; RN-35, RN-22, HU-26): dada la caja abierta de hoy C de A, con
// efectivo disponible S/ 500.00, cuando el ADMIN envía el pago del criterio 8 con origen DESDE_CAJA, sin `fechaPago` y con monto '300.00', entonces, en una
// sola transacción:
//   - inserta en C un movimiento EGRESO, PAGO_ENTRENADOR, EFECTIVO, de 300.00, con la descripción de DT-7 (con E1 «Mario» «Castro Vega»:
//     'Pago a entrenador: Mario Castro Vega (11/2026)'), `comprobante` nulo, `clave_idempotencia` igual al id del pago (DT-6), `registrado_por` el administrador
//     y el siguiente `numero` de C;
//   - inserta el pago con `fecha_pago` igual a la fecha de C y `movimiento_caja_id` ese movimiento;
//   - registra CAJA_EGRESO_REGISTRADO (criterio 17 de 006, con su `datosDespues`) y PAGO_ENTRENADOR_REGISTRADO con origen 'DESDE_CAJA' y el `movimientoCajaId`.
// Responde 201 con `movimientoCaja: { cajaId, fecha, numero }`. Después, GET /api/cajas/actual (para el ADMIN y para la SECRETARIA) muestra el movimiento con
// concepto 'PAGO_ENTRENADOR', la descripción y alumno null, y el resumen con egresos.efectivo 300.00 más alto y esperado.efectivo en '200.00'; Yape y
// transferencia no cambian. Casos límite: «Pago desde caja a las 19:30 de Lima» (en UTC ya es el día siguiente: la caja sigue siendo de hoy y `fechaPago` es la
// de Lima) y «Nombre muy largo del entrenador» (la descripción del egreso se corta a 200 caracteres sin partir un carácter, DT-7).
// Lecturas estrictas elegidas: (1) C trae un ingreso en efectivo de S/ 100.00 (n.º 1) y uno por Yape de S/ 80.00 (n.º 2) y empieza con S/ 400.00, así que el
// efectivo disponible es S/ 500.00 y el egreso es el n.º 3; (2) del corte de DT-7 solo se exige lo que dice el criterio y los casos límite: como mucho 200
// unidades de texto, el prefijo y el periodo al final, y ningún carácter partido; (3) el `periodo` de la auditoría se acepta como `2026-11` o `2026-11-01`.

const ZONA_ORIGINAL = process.env['TZ'];
const DESCRIPCION = 'Pago a entrenador: Mario Castro Vega (11/2026)';
/** Un sustituto alto sin su bajo, o un sustituto bajo sin su alto: un carácter partido. */
const CARACTER_PARTIDO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('criterio 12: registrar un pago desde caja', () => {
  let ctx: AppPagos;
  let e: EscenarioPagosEntrenadores;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let caja: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppPagosEntrenadores();
  });
  beforeEach(async () => {
    exigirRutasDePagosEntrenadores(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDePagosEntrenadores();
    cookies = cookiesDePagos(e);
    // El pago desde caja sale de la caja del administrador que paga (030): la abre él y los ingresos que ya tiene los registró él.
    caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '400.00' });
    await sembrarIngresoEnCaja(e.A.id, caja, e.adminA.id, '100.00', 'EFECTIVO');
    await sembrarIngresoEnCaja(e.A.id, caja, e.adminA.id, '80.00', 'YAPE');
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const pagarDesdeCaja = (sobre = {}, cookie = cookies.admin) =>
    registrarPago(ctx, cookie, cuerpoPagoDesdeCaja(e.e1.id, sobre));

  it('criterio 12: el ADMIN paga S/ 300.00 desde caja: 201 con { pagoEntrenador } DESDE_CAJA, con la fecha de la caja y movimientoCaja { cajaId, fecha, numero }', async () => {
    const respuesta = await pagarDesdeCaja();

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(respuesta.cacheControl).toBe('no-store');
    expect(Object.keys(respuesta.body ?? {})).toEqual(['pagoEntrenador']);
    const pago = pagoDe(respuesta);
    expect(Object.keys(pago).sort()).toEqual(CLAVES_DE_PAGO_ENTRENADOR);
    expect(pago).toMatchObject({
      estado: 'CANCELADO',
      origen: 'DESDE_CAJA',
      anulacion: null,
      periodo: '2026-11',
      monto: '300.00',
      fechaPago: HOY,
      concepto: 'Sueldo de noviembre',
      entrenador: { id: e.e1.id, nombres: 'Mario', apellidos: 'Castro Vega', activo: true },
      registradoPor: { id: e.adminA.id, nombres: 'Rosa', apellidos: 'Alvarez' },
    });
    expect(pago.movimientoCaja).toEqual({ cajaId: caja.id, fecha: HOY, numero: 3 });
    expect(Date.parse(pago.registradoEn)).toBe(AHORA_PRUEBAS.getTime());
    for (const dni of [e.e1.dni, e.adminA.dni]) expect(respuesta.texto, 'el DNI nunca sale').not.toContain(dni);
  });

  it('criterio 12: en la base queda el egreso PAGO_ENTRENADOR en efectivo con la descripción de DT-7, sin comprobante, con la clave igual al id del pago, y el pago que lo apunta con la fecha de la caja', async () => {
    const respuesta = await pagarDesdeCaja();

    expect(respuesta.status, respuesta.texto).toBe(201);
    const pago = pagoDe(respuesta);
    const egresos = (await leerMovimientos(e.A.id)).filter((m) => m.concepto === 'PAGO_ENTRENADOR');
    expect(egresos).toHaveLength(1);
    const egreso = egresos[0];
    expect(egreso).toMatchObject({
      caja_id: caja.id,
      numero: 3,
      tipo: 'EGRESO',
      concepto: 'PAGO_ENTRENADOR',
      metodo: 'EFECTIVO',
      monto: '300.00',
      descripcion: DESCRIPCION,
      comprobante: null,
      alumno_id: null,
      pago_id: null,
      registrado_por: e.adminA.id,
      clave_idempotencia: pago.id,
    });
    expect(egreso?.registrado_en.getTime()).toBe(AHORA_PRUEBAS.getTime());
    const filas = await leerPagosEntrenadores(e.A.id);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      id: pago.id,
      entrenador_id: e.e1.id,
      periodo: '2026-11-01',
      monto: '300.00',
      fecha_pago: HOY,
      concepto: 'Sueldo de noviembre',
      origen: 'DESDE_CAJA',
      movimiento_caja_id: egreso?.id,
      estado: 'CANCELADO',
      registrado_por: e.adminA.id,
      registrado_en: AHORA_PRUEBAS.toISOString(),
      anulado_por: null,
    });
  });

  it('criterio 12: registra CAJA_EGRESO_REGISTRADO (con su datosDespues de la 006) y PAGO_ENTRENADOR_REGISTRADO con origen DESDE_CAJA y el movimientoCajaId, cada uno una sola vez', async () => {
    const respuesta = await pagarDesdeCaja();

    expect(respuesta.status, respuesta.texto).toBe(201);
    const pago = pagoDe(respuesta);
    const egreso = (await leerMovimientos(e.A.id)).find((m) => m.concepto === 'PAGO_ENTRENADOR');
    const deLaCaja = await leerAuditoriaDeAcademia(e.A.id, 'CAJA_EGRESO_REGISTRADO');
    expect(deLaCaja).toHaveLength(1);
    expect(deLaCaja[0]).toMatchObject({
      entidad: 'movimiento_caja',
      entidad_id: egreso?.id,
      actor_tipo: 'USUARIO',
      actor_id: e.adminA.id,
    });
    expect(deLaCaja[0]?.ip).toMatch(IP_LOCAL);
    expect(deLaCaja[0]?.datos_despues).toEqual({
      cajaId: caja.id,
      numero: 3,
      descripcion: DESCRIPCION,
      monto: '300.00',
      comprobante: null,
    });
    const delPago = await leerAuditoriaDeAcademia(e.A.id, ACCION_PAGO_REGISTRADO);
    expect(delPago).toHaveLength(1);
    expect(delPago[0]).toMatchObject({
      entidad: 'pago_entrenador',
      entidad_id: pago.id,
      actor_tipo: 'USUARIO',
      actor_id: e.adminA.id,
    });
    expect(delPago[0]?.ip).toMatch(IP_LOCAL);
    const datos = delPago[0]?.datos_despues as Record<string, unknown>;
    expect(Object.keys(datos).sort()).toEqual(
      ['concepto', 'entrenadorId', 'fechaPago', 'monto', 'movimientoCajaId', 'origen', 'periodo'].sort(),
    );
    expect(datos).toMatchObject({
      entrenadorId: e.e1.id,
      fechaPago: HOY,
      concepto: 'Sueldo de noviembre',
      origen: 'DESDE_CAJA',
      movimientoCajaId: egreso?.id,
    });
    expect(String(datos['periodo'])).toMatch(/^2026-11(-01)?$/);
    expect(Number(datos['monto'])).toBe(300);
  });

  describe('la caja lo muestra: GET /api/cajas/actual', () => {
    it.each(['admin'] as const)(
      'criterio 12: para la %s (dueña de la caja, 030), el movimiento sale con concepto PAGO_ENTRENADOR, la descripción y alumno null, y el resumen sube 300.00 de egresos y baja el esperado en efectivo a 200.00 (Yape y transferencia no cambian)',
      async (rol) => {
        const antes = cajaDe(await ctx.http.get('/api/cajas/actual', cookies[rol]));
        expect(antes.resumen).toEqual({
          ingresos: { efectivo: '100.00', yape: '80.00', transferencia: '0.00' },
          egresos: { efectivo: '0.00' },
          esperado: { efectivo: '500.00', yape: '80.00', transferencia: '0.00' },
          ultimoMovimiento: 2,
        });
        expect((await pagarDesdeCaja()).status).toBe(201);

        const respuesta = await ctx.http.get('/api/cajas/actual', cookies[rol]);

        expect(respuesta.status, respuesta.texto).toBe(200);
        const despues = cajaDe(respuesta);
        expect(despues.id).toBe(caja.id);
        const movimiento = despues.movimientos.find((m) => m.concepto === 'PAGO_ENTRENADOR');
        expect(movimiento).toMatchObject({
          numero: 3,
          tipo: 'EGRESO',
          concepto: 'PAGO_ENTRENADOR',
          metodo: 'EFECTIVO',
          monto: '300.00',
          descripcion: DESCRIPCION,
          comprobante: null,
          alumno: null,
          registradoPor: { id: e.adminA.id, nombres: 'Rosa', apellidos: 'Alvarez' },
        });
        expect(despues.movimientos).toHaveLength(3);
        expect(despues.resumen).toEqual({
          ingresos: { efectivo: '100.00', yape: '80.00', transferencia: '0.00' },
          egresos: { efectivo: '300.00' },
          esperado: { efectivo: '200.00', yape: '80.00', transferencia: '0.00' },
          ultimoMovimiento: 3,
        });
      },
    );

    it('criterio 12 (030): la secretaria no ve ni el pago ni la caja del administrador: su caja de hoy es la suya y, sin ella, GET /api/cajas/actual responde { caja: null }', async () => {
      expect((await pagarDesdeCaja()).status).toBe(201);

      const respuesta = await ctx.http.get('/api/cajas/actual', cookies.secretaria);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body).toEqual({ caja: null });
      expect(respuesta.texto).not.toContain('PAGO_ENTRENADOR');
    });

    it('criterio 12: un segundo pago desde caja es el movimiento n.º 4 y cada uno resta de lo que queda de efectivo', async () => {
      const primero = await pagarDesdeCaja({ monto: '300.00' });
      const segundo = await pagarDesdeCaja({ monto: '200.00' });

      expect([primero.status, segundo.status]).toEqual([201, 201]);
      expect(pagoDe(segundo).movimientoCaja).toEqual({ cajaId: caja.id, fecha: HOY, numero: 4 });
      const despues = cajaDe(await ctx.http.get('/api/cajas/actual', cookies.admin));
      expect(despues.resumen.egresos.efectivo).toBe('500.00');
      expect(despues.resumen.esperado.efectivo).toBe('0.00');
    });
  });

  describe('la descripción del egreso (DT-7)', () => {
    it('criterio 12: lleva el periodo del pago como MM/AAAA: un adelanto de diciembre dice (12/2026) y uno de octubre, (10/2026)', async () => {
      await pagarDesdeCaja({ periodo: '2026-12', monto: '10.00' });
      await pagarDesdeCaja({ periodo: '2026-10', monto: '10.00' });

      const descripciones = (await leerMovimientos(e.A.id))
        .filter((m) => m.concepto === 'PAGO_ENTRENADOR')
        .map((m) => m.descripcion);
      expect(descripciones).toEqual([
        'Pago a entrenador: Mario Castro Vega (12/2026)',
        'Pago a entrenador: Mario Castro Vega (10/2026)',
      ]);
    });

    it('criterio 12 (casos límite): el nombre del entrenador es el del momento del pago y la descripción no cambia si después cambia de nombre', async () => {
      await pagarDesdeCaja({ monto: '10.00' });
      await ejecutarComo(
        'propietario',
        "UPDATE usuarios SET nombres = 'Mariano' WHERE academia_id = $1::uuid AND id = $2::uuid",
        [e.A.id, e.e1.id],
        { academiaId: e.A.id },
      );

      const egreso = (await leerMovimientos(e.A.id)).find((m) => m.concepto === 'PAGO_ENTRENADOR');
      expect(egreso?.descripcion).toBe(DESCRIPCION);
    });

    it.each([
      ['letras', '', 'N'.repeat(95), 'B'.repeat(95)],
      ['emojis (cada uno son dos unidades de texto)', '', '😀'.repeat(50), '😀'.repeat(50)],
      [
        'emojis con una letra delante, para que el corte caiga en la otra paridad',
        'x',
        '😀'.repeat(50),
        '😀'.repeat(49),
      ],
    ])(
      'criterio 12 (casos límite): con un nombre muy largo de %s, la descripción se corta a 200 unidades como mucho sin partir un carácter, y el pago se registra',
      async (_nombre, prefijo, nombres, apellidos) => {
        const largo = await crearEntrenadorDePrueba(e.A.id, { nombres: `${prefijo}${nombres}`, apellidos });

        const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(largo.id, { monto: '10.00' }));

        expect(respuesta.status, respuesta.texto).toBe(201);
        const egreso = (await leerMovimientos(e.A.id)).find((m) => m.concepto === 'PAGO_ENTRENADOR');
        const descripcion = egreso?.descripcion ?? '';
        expect(descripcion.length, descripcion).toBeLessThanOrEqual(200);
        expect(descripcion.startsWith('Pago a entrenador: ')).toBe(true);
        expect(descripcion.endsWith(' (11/2026)')).toBe(true);
        expect(descripcion, 'ningún carácter partido').not.toMatch(CARACTER_PARTIDO);
        expect(pagoDe(respuesta).movimientoCaja?.numero).toBe(3);
      },
    );
  });
});

describe.each(['UTC', 'Asia/Tokyo'])(
  'criterio 12 (casos límite): pago desde caja a las 19:30 de Lima, con el proceso en TZ=%s',
  (zona) => {
    let ctx: AppPagos;
    let e: EscenarioPagosEntrenadores;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppPagosEntrenadores();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      exigirRutasDePagosEntrenadores(ctx.app);
      ctx.reloj.fijar(AHORA_PRUEBAS);
      e = await crearEscenarioDePagosEntrenadores();
    });
    afterAll(async () => {
      await ctx?.http.cerrar();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    it.each([
      ['a las 19:30 del 30/11 en Lima (en UTC ya es el 1/12)', '2026-11-30', '2026-12-01T00:30:00.000Z', '2026-11'],
      ['a las 23:59:59.999 del 30/11 en Lima', '2026-11-30', '2026-12-01T04:59:59.999Z', '2026-11'],
      ['a las 19:30 del 31/12 en Lima (en UTC ya es el 1/1)', '2026-12-31', '2027-01-01T00:30:00.000Z', '2026-12'],
    ])(
      'criterio 12: %s la caja sigue siendo de hoy: 201, fechaPago y la fecha del movimiento son las de Lima, y registrado_en es ese instante',
      async (_nombre, fecha, instante, periodo) => {
        const ahora = new Date(instante);
        const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { fecha, monto_inicial: '500.00' });
        ctx.reloj.fijar(ahora);

        const respuesta = await registrarPago(
          ctx,
          cookiesDePagos(e, ahora).admin,
          cuerpoPagoDesdeCaja(e.e1.id, { periodo }),
        );

        expect(respuesta.status, respuesta.texto).toBe(201);
        const pago = pagoDe(respuesta);
        expect(pago.fechaPago).toBe(fecha);
        expect(pago.movimientoCaja).toEqual({ cajaId: caja.id, fecha, numero: 1 });
        const filas = await leerPagosEntrenadores(e.A.id);
        expect(filas[0]).toMatchObject({ fecha_pago: fecha, registrado_en: ahora.toISOString() });
        const egreso = (await leerMovimientos(e.A.id))[0];
        expect(egreso?.registrado_en.getTime()).toBe(ahora.getTime());
      },
    );
  },
);
