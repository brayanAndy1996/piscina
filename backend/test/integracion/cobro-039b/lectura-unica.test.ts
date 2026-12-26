// Actualizada por la 039c (spec 039-cobro, criterios 28 a 30; D-43 puntos 6 y 7, aprobada por Bryan el 23/12/2026): las inscripciones en línea son para enero. No cambia lo que comprueba.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { sembrarPagoPendiente, sembrarPagoRechazado } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import { datosDeComprobante, subirComprobante } from '../../utilidades/escenario-pagos-007b';
import { registrarComprobante } from '../../utilidades/escenario-recepcion-023';
import { cuerpoEfectivoRenovacion, renovarEnEfectivo } from '../../utilidades/escenario-renovacion';
import { cuerpoInscripcion, leerSolicitudes, type Objeto, rutaPublica } from '../../utilidades/inscripciones';
import { AHORA, type Escenario039b, HOY, irA, prepararEscenario039b, sembrarC3 } from './escenario';

// Spec 039, criterio 27 (prueba obligatoria no protegida): un pago se une con su solicitud y sus meses por `cobro_id`, en una fila por pago, y se sabe si fue en línea (la solicitud sin `registrada_por` y el pago
// sin `registrado_por`). Es lo que necesita la 044; la ruta y el reporte son suyos. La lectura corre como la app, con la academia en el contexto (RLS).

const LECTURA = `
  SELECT p.id::text AS pago_id, c.id::text AS cobro_id, c.meses::int AS meses, s.codigo,
         coalesce(s.id IS NOT NULL AND s.registrada_por IS NULL AND p.registrado_por IS NULL, false) AS en_linea,
         (SELECT count(*)::int FROM matriculas m WHERE m.academia_id = c.academia_id AND m.cobro_id = c.id) AS matriculas
    FROM pagos p
    JOIN cobros c ON c.academia_id = p.academia_id AND c.id = p.cobro_id
    LEFT JOIN solicitudes_inscripcion s ON s.academia_id = c.academia_id AND s.id = c.solicitud_id
   WHERE p.academia_id = $1::uuid`;

interface Fila {
  pago_id: string;
  cobro_id: string;
  meses: number;
  codigo: string | null;
  en_linea: boolean;
  matriculas: number;
}

describe('039b, criterio 27: la lectura única de un pago con su solicitud y sus meses', () => {
  let ctx: AppCarnet;
  let esc: Escenario039b;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ ahora: AHORA });
  });
  beforeEach(async () => {
    esc = await prepararEscenario039b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const leer = async (): Promise<Fila[]> =>
    (await ejecutarComo('app', LECTURA, [esc.e.A.id], { academiaId: esc.e.A.id })).rows as Fila[];

  /** Una inscripción por la API (pública o desde recepción), con el código, el token y el total. */
  async function inscribir(cookie?: string) {
    const respuesta = await ctx.http.post(
      rutaPublica('academia-a', '/inscripcion'),
      // El 28/12 el mes en curso solo se inscribe en recepción (039, criterio 30): la inscripción en línea es para enero.
      await cuerpoInscripcion(esc.e, {
        ahora: ctx.reloj.ahora(),
        ...(cookie === undefined ? { sobre: { inscripcion: { mes: '2027-01' } } } : {}),
      }),
      cookie === undefined ? {} : { cookie },
    );
    expect(respuesta.status, respuesta.texto).toBe(201);
    const solicitud = respuesta.body?.['solicitud'] as Objeto;
    const codigo = solicitud['codigo'] as string;
    const id = (await leerSolicitudes(esc.e.A.id)).find((s) => s.codigo === codigo)?.id as string;
    return {
      id,
      codigo,
      token: solicitud['token'] as string,
      total: (solicitud['cotizacion'] as Objeto)['monto'] as string,
    };
  }

  it('una fila por pago: en línea solo lo que la persona hizo sola, con todos sus meses', async () => {
    const cookies = await irA(ctx, esc);
    const comprobante = (total: string) => datosDeComprobante({ monto: total, fechaOperacion: HOY });

    // 1. Se inscribe en línea y sube su Yape: en línea.
    const enLinea = await inscribir();
    const subido = await subirComprobante(ctx, 'academia-a', {
      token: enLinea.token,
      datos: comprobante(enLinea.total),
    });
    expect(subido.status, subido.texto).toBe(201);
    // 2. La inscribe recepción y cobra en efectivo.
    const enRecepcion = await inscribir(cookies.secretaria);
    const cobrado = await ctx.http.post(rutaCobro(enRecepcion.id), cuerpoCobro(enRecepcion.total), {
      cookie: cookies.secretaria,
    });
    expect(cobrado.status, cobrado.texto).toBe(201);
    // 3. Se inscribe en línea, pero el comprobante lo registra recepción.
    const mixta = await inscribir();
    const registrado = await registrarComprobante(ctx, mixta.id, {
      cookie: cookies.secretaria,
      datos: comprobante(mixta.total),
    });
    expect(registrado.status, registrado.texto).toBe(201);
    // 4. Un cobro de tres meses en línea, rechazado y vuelto a enviar: dos pagos, dos filas, cada una con sus tres meses.
    const c3 = await sembrarC3(esc);
    await sembrarPagoRechazado(c3, esc.e.secretariaA.id);
    const otraVez = await subirComprobante(ctx, 'academia-a', { token: c3.token, datos: comprobante('300.00') });
    expect(otraVez.status, otraVez.texto).toBeLessThan(300);
    // 5. Una renovación de recepción: sin solicitud.
    const renovado = await sembrarC3(esc, { conSolicitud: false, estado: 'VIGENTE', estadoAlumno: 'ALUMNO_ACTIVO' });
    await sembrarPagoPendiente(renovado);
    const nuevo = await renovarEnEfectivo(
      ctx,
      cookies.secretaria,
      renovado.alumnoId,
      cuerpoEfectivoRenovacion({ mes: '2026-12', planId: esc.plan100.id, claseIds: [esc.martes07.id] }, '100.00'),
    );
    expect(nuevo.status, nuevo.texto).toBe(201);

    const filas = await leer();

    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT count(*)::int AS n FROM pagos WHERE academia_id = $1::uuid AND cobro_id IS NOT NULL',
      [esc.e.A.id],
      { academiaId: esc.e.A.id },
    );
    expect(filas).toHaveLength((rows[0] as { n: number }).n);
    expect(new Set(filas.map((fila) => fila.pago_id)).size).toBe(filas.length);
    expect(filas.every((fila) => fila.matriculas === fila.meses)).toBe(true);
    const de = (codigo: string) => filas.filter((fila) => fila.codigo === codigo).map((fila) => fila.en_linea);
    expect(de(enLinea.codigo)).toEqual([true]);
    expect(de(enRecepcion.codigo)).toEqual([false]);
    expect(de(mixta.codigo)).toEqual([false]);
    expect(de(c3.codigo)).toEqual([true, true]);
    expect(filas.filter((fila) => fila.cobro_id === c3.cobroId).map((fila) => fila.meses)).toEqual([3, 3]);
    expect(filas.filter((fila) => fila.codigo === null).every((fila) => !fila.en_linea)).toBe(true);
    expect(filas.filter((fila) => fila.codigo === null)).toHaveLength(2);
  });
});
