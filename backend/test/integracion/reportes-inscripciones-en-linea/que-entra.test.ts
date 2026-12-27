// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { cerrarCajaDePrueba, enLima } from '../../utilidades/caja';
import { sembrarClase } from '../../utilidades/escenario-clases-particulares';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { rutaAprobacion, sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import { AHORA_033 } from '../../utilidades/reportes';
import {
  abrirCaja044,
  abrirLibro044,
  type App044,
  type CajaSembrada,
  color,
  crearApp044,
  exigirRutasDe044,
  filaDeOperacion,
  filaPorNumero,
  imagen,
  imagenesDeFila,
  type InscripcionSembrada,
  mismoColor,
  numerosDe,
  numerosEsperados,
  reporteDe,
  rutaJson,
  rutaXlsx,
  sembrarInscripciones,
  textoDeFilaDeOperacion,
} from './utilidades';

// Criterio 5 (crítico; D-43 punto 21, RN-04, P-1): la tabla de casos, a la h. Solo salen a, b y c; al aprobar d, aparece en la lectura siguiente.
// Criterio 7 (crítico; D-43 punto 6): un pago de varios meses es una fila, con su monto pagado y su periodo; liberar meses no la cambia ni la quita.
// Casos límite: la caja cerrada después o corregida con un ajuste no cambia ninguna fila; la misma persona que se inscribe y paga dos veces sale dos veces.

describe('044: qué entra y cuánto suma cada fila (criterios 5 y 7)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let caja: CajaSembrada;
  let academia: { academiaId: string; planId: string };

  beforeAll(async () => {
    ctx = await crearApp044();
  });
  beforeEach(async () => {
    exigirRutasDe044(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    ctx.almacen.restablecer();
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    caja = await abrirCaja044(e.A.id, e.adminA.id, '2026-11-11');
    academia = { academiaId: e.A.id, planId: e.plan.id };
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const leer = async (consulta?: string) => reporteDe(await ctx.http.get(rutaJson(consulta), cookies.admin));
  const libro = async (consulta?: string) => abrirLibro044(await ctx.http.get(rutaXlsx(consulta), cookies.admin));

  it('criterio 5: de la tabla de casos solo salen a (lo subió la persona), b (lo registró recepción) y c (una vez, con el segundo voucher); al aprobar d, aparece en la lectura siguiente', async () => {
    const recepcion = e.secretariaA.id;
    const [a, b, c, , , , f] = await sembrarInscripciones(
      academia,
      [
        { nombres: 'Caso', apellidos: 'A Persona', caja, voucher: await imagen(0) },
        { nombres: 'Caso', apellidos: 'B Recepcion', caja, enviadoPor: recepcion, voucher: await imagen(1) },
        {
          nombres: 'Caso',
          apellidos: 'C Dos Comprobantes',
          caja,
          rechazadoAntes: { voucher: await imagen(8) },
          voucher: await imagen(2),
        },
        { nombres: 'Caso', apellidos: 'D Rechazado', situacion: 'RECHAZADA', rechazadoPor: recepcion },
        { nombres: 'Caso', apellidos: 'E Vencida', situacion: 'VENCIDA' },
        { nombres: 'Caso', apellidos: 'E Cancelada', situacion: 'CANCELADA' },
        { nombres: 'Caso', apellidos: 'F Efectivo', caja, metodo: 'EFECTIVO' },
        { nombres: 'Caso', apellidos: 'G Recepcion Yape', caja, registradaPor: recepcion, enviadoPor: recepcion },
        { nombres: 'Caso', apellidos: 'G Recepcion Persona', caja, registradaPor: recepcion },
      ],
      ctx.almacen,
    );
    // h: una renovación por Yape (de quien se inscribió en efectivo) y una clase particular por Yape.
    await sembrarInscripciones(academia, [
      { alumnoId: (f as InscripcionSembrada).alumnoId, caja, renovacion: true, mes: { anio: 2026, mes: 12 } },
    ]);
    await sembrarClase({ e }, { estado: 'PAGADA', metodo: 'YAPE' });
    const d = await sembrarEnVerificacion(e, { nombres: 'Caso', apellidos: 'D En Verificacion' });
    const sembradas = [a, b, c] as InscripcionSembrada[];

    const antes = await leer();

    expect(numerosDe(antes)).toEqual(numerosEsperados(sembradas));
    expect(antes.totales.cantidad).toBe(3);
    const [deA, deB, deC] = sembradas.map((s) => filaPorNumero(antes, s.numeroOperacion));
    expect(deA?.comprobantePor).toBe('PERSONA');
    expect(deB?.comprobantePor).toBe('RECEPCION');
    expect(deC?.comprobantePor).toBe('PERSONA');
    expect(antes.inscripciones.map((x) => x.numeroOperacion)).not.toContain((c as InscripcionSembrada).numeroRechazado);
    const excel = await libro();
    expect(textoDeFilaDeOperacion(excel.hoja, (a as InscripcionSembrada).numeroOperacion)).toContain('La persona');
    expect(textoDeFilaDeOperacion(excel.hoja, (b as InscripcionSembrada).numeroOperacion)).toContain('Recepción');
    const deLaC = await imagenesDeFila(excel, filaDeOperacion(excel.hoja, (c as InscripcionSembrada).numeroOperacion));
    expect(deLaC).toHaveLength(1);
    expect(mismoColor(deLaC[0]!.color, color(2)), 'el voucher del pago aprobado, no el rechazado').toBe(true);

    const aprobacion = await ctx.http.enviar('POST', rutaAprobacion(d.pagoId), cookies.admin, {});
    expect(aprobacion.status, aprobacion.texto.slice(0, 300)).toBe(200);
    const despues = await leer();

    expect(numerosDe(despues)).toEqual([...numerosEsperados(sembradas), d.numeroOperacion].sort());
    expect(filaPorNumero(despues, d.numeroOperacion).fecha).toBe('2026-11-11');
  });

  it('criterio 7: tres meses (enero a marzo) por S/ 300 son una fila con S/ 300, su periodo y su día de caja; un ajuste muestra lo pagado; liberar meses no la cambia', async () => {
    const [tres, ajustada] = (await sembrarInscripciones(academia, [
      { caja, mes: { anio: 2027, mes: 1 }, meses: 3, montoAjustado: '300' },
      { caja, montoAjustado: '80' },
    ])) as [InscripcionSembrada, InscripcionSembrada];

    const antes = await leer();

    expect(antes.inscripciones).toHaveLength(2);
    const fila = filaPorNumero(antes, tres.numeroOperacion);
    expect([fila.monto, fila.fecha, fila.periodo]).toEqual([
      '300.00',
      '2026-11-11',
      { desde: '2027-01', hasta: '2027-03', cantidad: 3 },
    ]);
    expect(filaPorNumero(antes, ajustada.numeroOperacion).monto).toBe('80.00');
    expect(antes.totales).toEqual({ cantidad: 2, yape: '380.00', transferencia: '0.00', monto: '380.00' });
    const excel = await libro();
    expect(textoDeFilaDeOperacion(excel.hoja, tres.numeroOperacion)).toMatch(/enero a marzo de 2027/i);

    const { rowCount } = await ejecutarComo(
      'propietario',
      `UPDATE matriculas SET estado = 'CANCELADA'::estado_matricula, actualizado_en = $3::timestamptz
        WHERE academia_id = $1::uuid AND cobro_id = $2::uuid AND mes IN (2, 3)`,
      [e.A.id, tres.cobroId, AHORA_033],
      { academiaId: e.A.id },
    );
    expect(rowCount).toBe(2);
    const despues = await leer();

    expect(despues.inscripciones).toEqual(antes.inscripciones);
    expect(despues.totales).toEqual(antes.totales);
  });

  it('casos límite: cerrar la caja después y corregirla con un ajuste no cambia ninguna fila, y el ajuste no es una inscripción', async () => {
    const [una] = (await sembrarInscripciones(academia, [{ caja }])) as [InscripcionSembrada];
    const antes = await leer();

    await cerrarCajaDePrueba(e.A.id, caja.id, e.adminA.id, { cerradoEn: enLima('2026-11-11', '09:55') });
    const otra = await abrirCaja044(e.A.id, e.adminA2.id, '2026-11-11');
    await ejecutarComo(
      'propietario',
      `INSERT INTO movimientos_caja (id, academia_id, caja_id, numero, tipo, concepto, metodo, monto, descripcion, clave_idempotencia,
                                     caja_corregida_id, registrado_por, registrado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 1, 'INGRESO', 'AJUSTE', 'EFECTIVO', 15, 'Ajuste de prueba', $4::uuid, $5::uuid, $6::uuid, $7::timestamptz)`,
      [randomUUID(), e.A.id, otra.id, randomUUID(), caja.id, e.adminA2.id, enLima('2026-11-11', '09:58')],
      { academiaId: e.A.id },
    );
    const despues = await leer();

    expect(numerosDe(despues)).toEqual([una.numeroOperacion]);
    expect(despues.inscripciones).toEqual(antes.inscripciones);
    expect(despues.totales).toEqual(antes.totales);
  });

  it('casos límite: la misma persona que se inscribe en línea dos veces y paga las dos sale en dos filas', async () => {
    const [primera] = (await sembrarInscripciones(academia, [{ caja, nombres: 'Dos', apellidos: 'Veces' }])) as [
      InscripcionSembrada,
    ];
    const [segunda] = (await sembrarInscripciones(academia, [
      { caja, alumnoId: primera.alumnoId, mes: { anio: 2026, mes: 12 } },
    ])) as [InscripcionSembrada];

    const reporte = await leer();

    expect(numerosDe(reporte)).toEqual(numerosEsperados([primera, segunda]));
    expect(reporte.totales.cantidad).toBe(2);
  });
});
