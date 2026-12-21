import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { crearAlumnoDeCaja, type Objeto } from '../../utilidades/caja';
import { aplicarEnMatricula, type CodigoSembrado, sembrarDescuento } from '../../utilidades/escenario-descuentos';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import {
  type AppReportes,
  AHORA_033,
  crearAppReportes,
  cuerpoJson,
  ingreso,
  rutaDe,
  sembrarCajasDe,
} from '../../utilidades/reportes';
import { exigirRutasDe033b } from '../../utilidades/reportes-033b';

// Spec 033b, criterios 29 y 30 (pruebas obligatorias no protegidas, contra PostgreSQL real): R9 «Uso de descuentos» contra R1 y contra los códigos de la 015. Un uso es un ingreso con
// código cuyo pago está confirmado, con la fecha de la caja en que entró (P6). En el mismo instante, `totales` de R9 es igual a `descuentos` de R1 con el mismo rango y, con un rango que
// cubre todos los cobros, `montoDescontado` y `usos` de cada código son `montoDescontado` y `usosConfirmados` de `GET /api/descuentos`. Una matrícula reservada o con el pago en
// verificación no es un uso (en la pantalla de códigos sí cuenta como «uso», y aparte como «confirmado»). Un código desactivado o vencido sigue en R9; un ajuste del administrador es la base.

describe('R9 contra R1 y contra los códigos de la 015 (criterios 29 y 30)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let verano: CodigoSembrado;
  let invierno: CodigoSembrado;
  let viejo: CodigoSembrado;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
    verano = await sembrarDescuento(e.A.id, e.adminA.id, { codigo: 'VERANO26', tipo: 'PORCENTAJE', valor: '15' });
    invierno = await sembrarDescuento(e.A.id, e.adminA.id, {
      codigo: 'INVIERNO26',
      tipo: 'MONTO_FIJO',
      valor: '20.00',
    });
    // Un código ya desactivado y vencido: sus usos del rango siguen en R9 (casos límite).
    viejo = await sembrarDescuento(e.A.id, e.adminA.id, {
      codigo: 'VIEJO2026',
      tipo: 'PORCENTAJE',
      valor: '10',
      fechaInicio: '2026-01-01',
      fechaFin: '2026-06-30',
      activo: false,
    });
    await sembrarCajasDe(e.A.id, alumno, [
      {
        clave: 'AD3',
        persona: e.adminA.id,
        fecha: '2026-11-03',
        abiertaA: '08:00',
        ingresos: [ingreso('102.00', 'EFECTIVO', 'MENSUALIDAD', verano), ingreso('60.00', 'YAPE', 'MENSUALIDAD')],
        cierre: { por: e.adminA.id },
      },
      {
        clave: 'S4',
        persona: e.secretariaA.id,
        fecha: '2026-11-04',
        abiertaA: '08:00',
        ingresos: [
          ingreso('102.00', 'YAPE', 'MENSUALIDAD', verano),
          ingreso('100.00', 'EFECTIVO', 'INSCRIPCION', invierno),
          ingreso('108.00', 'TRANSFERENCIA', 'MENSUALIDAD', viejo),
        ],
        cierre: { por: e.secretariaA.id },
      },
      {
        clave: 'AD0',
        persona: e.adminA.id,
        fecha: '2026-10-20',
        abiertaA: '08:00',
        ingresos: [ingreso('100.00', 'TRANSFERENCIA', 'INSCRIPCION', invierno)],
        cierre: { por: e.adminA.id },
      },
      // Una caja que abre a las 23:59 del 31/10: su ingreso se registra a las 00:00 del 01/11 de Lima y es del 31/10, la fecha de su caja.
      {
        clave: 'AD31',
        persona: e.adminA.id,
        fecha: '2026-10-31',
        abiertaA: '23:59',
        ingresos: [ingreso('102.00', 'EFECTIVO', 'MENSUALIDAD', verano)],
        cierre: { por: e.adminA.id },
      },
    ]);
    // Un cobro con ajuste del administrador de S/ 150 y un 15 %: la base es el ajuste (D-03), 127.50 → 128 al sol entero.
    await sembrarCajasDe(e.A.id, alumno, [
      {
        clave: 'AD5',
        persona: e.adminA.id,
        fecha: '2026-11-05',
        abiertaA: '08:00',
        ingresos: [ingreso('128.00', 'EFECTIVO', 'MENSUALIDAD', verano)],
        cierre: { por: e.adminA.id },
      },
    ]);
    await ejecutarComo(
      'propietario',
      `UPDATE matriculas SET monto_ajustado = 150.00, motivo_ajuste = 'Ajuste de prueba'
        WHERE academia_id = $1::uuid AND id = (SELECT p.matricula_id FROM pagos p WHERE p.academia_id = $1::uuid AND p.monto = 128.00)`,
      [e.A.id],
      { academiaId: e.A.id },
    );
    // La 015 cuenta como «uso confirmado» las matrículas vigentes, finalizadas o reservadas con un pago confirmado: las de apoyo de las pruebas de caja están canceladas.
    await ejecutarComo(
      'propietario',
      `UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND descuento_id IS NOT NULL`,
      [e.A.id],
      { academiaId: e.A.id },
    );
    // Una reserva con el pago en verificación y el código VERANO26: es un «uso» en la pantalla de códigos, pero no en R9.
    const enVerificacion = await sembrarEnVerificacion(e, { nombres: 'Reserva', apellidos: 'En verificacion' });
    await aplicarEnMatricula(e.A.id, enVerificacion.matriculaId, verano);
  }, 120_000);
  beforeEach(() => {
    exigirRutasDe033b(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const TODO_EL_AÑO = 'desde=2026-01-01&hasta=2026-11-11';
  const leer = async (reporte: string, consulta: string, cookie = cookies.admin): Promise<Objeto> =>
    cuerpoJson(await ctx.http.get(rutaDe(reporte, undefined, consulta), cookie));

  it('los totales de R9 son los descuentos de R1 con el mismo rango, en todo el año, en noviembre y en un solo día', async () => {
    for (const consulta of [TODO_EL_AÑO, 'desde=2026-11-01&hasta=2026-11-11', 'desde=2026-11-04&hasta=2026-11-04']) {
      const r9 = await leer('descuentos', consulta);
      const r1 = await leer('ingresos', consulta);

      const totales = r9['totales'] as Objeto;
      const descuentos = r1['descuentos'] as Objeto;
      expect(totales['usos'], consulta).toBe(descuentos['cantidad']);
      expect(totales['totalSinDescuento'], consulta).toBe(descuentos['totalSinDescuento']);
      expect(totales['montoDescontado'], consulta).toBe(descuentos['montoDescontado']);
      expect(totales['totalCobrado'], consulta).toBe(descuentos['totalCobrado']);
    }
  });

  it('con un rango que cubre todos los cobros, cada código de R9 tiene los usos y el monto descontado de «usosConfirmados» y «montoDescontado» de GET /api/descuentos', async () => {
    const r9 = await leer('descuentos', TODO_EL_AÑO);
    const lista = await ctx.http.get('/api/descuentos', cookies.admin);

    expect(lista.status, lista.texto.slice(0, 300)).toBe(200);
    const deLaLista = new Map(
      (lista.body as { descuentos: Objeto[] }).descuentos.map((codigo) => [String(codigo['codigo']), codigo]),
    );
    const codigos = r9['codigos'] as Objeto[];
    expect(codigos.map((codigo) => codigo['codigo'])).toEqual(['INVIERNO26', 'VERANO26', 'VIEJO2026']);
    for (const codigo of codigos) {
      const de015 = deLaLista.get(String(codigo['codigo'])) as Objeto;
      expect(codigo['usos'], `${String(codigo['codigo'])}: usos`).toBe(de015['usosConfirmados']);
      expect(codigo['montoDescontado'], `${String(codigo['codigo'])}: monto descontado`).toBe(de015['montoDescontado']);
      expect(codigo['tipo']).toBe(de015['tipo']);
      expect(Number(codigo['valor'])).toBe(Number(de015['valor']));
    }
  });

  it('una reserva con el pago en verificación cuenta como «uso» en la pantalla de códigos y no en R9, que solo cuenta los confirmados', async () => {
    const r9 = await leer('descuentos', TODO_EL_AÑO);
    const lista = await ctx.http.get('/api/descuentos', cookies.admin);

    const verano26 = (lista.body as { descuentos: Objeto[] }).descuentos.find(
      (c) => c['codigo'] === 'VERANO26',
    ) as Objeto;
    const deR9 = (r9['codigos'] as Objeto[]).find((c) => c['codigo'] === 'VERANO26') as Objeto;
    expect(verano26['usos']).toBe(Number(verano26['usosConfirmados']) + 1);
    expect(deR9['usos']).toBe(verano26['usosConfirmados']);
    expect((r9['usos'] as Objeto[]).filter((uso) => uso['codigo'] === 'VERANO26')).toHaveLength(deR9['usos'] as number);
    expect(JSON.stringify(r9)).not.toContain('En verificacion');
  });

  it('el uso es de la fecha de la caja: el de una caja del 31/10 registrado a las 00:00 del 01/11 de Lima es del 31/10 y no del 01/11', async () => {
    const deOctubre = await leer('descuentos', 'desde=2026-10-31&hasta=2026-10-31');
    const deNoviembre = await leer('descuentos', 'desde=2026-11-01&hasta=2026-11-02');

    expect((deOctubre['usos'] as Objeto[]).map((uso) => [uso['fecha'], uso['codigo'], uso['totalCobrado']])).toEqual([
      ['2026-10-31', 'VERANO26', '102.00'],
    ]);
    expect(deNoviembre['usos']).toEqual([]);
  });

  it('un código desactivado y vencido sigue en R9 con sus usos, y la base de un ajuste del administrador es el ajuste: 150 menos el 15 % redondeado al sol es 128, se descontaron 22', async () => {
    const r9 = await leer('descuentos', TODO_EL_AÑO);
    const lista = await ctx.http.get('/api/descuentos', cookies.admin);

    const viejoDeR9 = (r9['codigos'] as Objeto[]).find((c) => c['codigo'] === 'VIEJO2026') as Objeto;
    expect(viejoDeR9).toMatchObject({ usos: 1, tipo: 'PORCENTAJE', totalCobrado: '108.00' });
    const deLaLista = (lista.body as { descuentos: Objeto[] }).descuentos.find(
      (c) => c['codigo'] === 'VIEJO2026',
    ) as Objeto;
    expect(deLaLista['activo']).toBe(false);
    const conAjuste = (r9['usos'] as Objeto[]).find((uso) => uso['totalCobrado'] === '128.00');
    expect(conAjuste).toMatchObject({ codigo: 'VERANO26', totalSinDescuento: '150.00', montoDescontado: '22.00' });
    // Cada fila cumple totalSinDescuento − totalCobrado = montoDescontado.
    for (const uso of r9['usos'] as Objeto[]) {
      const sin = Number(uso['totalSinDescuento']) * 100;
      const cobrado = Number(uso['totalCobrado']) * 100;
      expect(Math.round(sin - cobrado), `${String(uso['codigo'])} ${String(uso['fecha'])}`).toBe(
        Math.round(Number(uso['montoDescontado']) * 100),
      );
    }
  });

  it('el filtro por código (en minúsculas y con espacios) deja solo sus usos y sus totales, y los de R1 con el mismo código dicen lo mismo', async () => {
    const r9 = await leer('descuentos', `${TODO_EL_AÑO}&codigo=%20verano26%20`);
    const r1 = await leer('ingresos', `${TODO_EL_AÑO}&codigo=VERANO26`);

    expect(r9['filtros']).toEqual({ codigo: 'VERANO26' });
    expect((r9['codigos'] as Objeto[]).map((codigo) => codigo['codigo'])).toEqual(['VERANO26']);
    expect((r9['usos'] as Objeto[]).every((uso) => uso['codigo'] === 'VERANO26')).toBe(true);
    const totales = r9['totales'] as Objeto;
    const descuentos = r1['descuentos'] as Objeto;
    expect([totales['usos'], totales['montoDescontado'], totales['totalCobrado']]).toEqual([
      descuentos['cantidad'],
      descuentos['montoDescontado'],
      descuentos['totalCobrado'],
    ]);
  });

  it('los usos van por fecha de la caja, hora y número, y los totales de cada código suman sus filas', async () => {
    const r9 = await leer('descuentos', TODO_EL_AÑO);

    const fechas = (r9['usos'] as Objeto[]).map((uso) => String(uso['fecha']));
    expect(fechas).toEqual([...fechas].sort());
    for (const codigo of r9['codigos'] as Objeto[]) {
      const suyos = (r9['usos'] as Objeto[]).filter((uso) => uso['codigo'] === codigo['codigo']);
      expect(codigo['usos']).toBe(suyos.length);
      const suma = suyos.reduce((total, uso) => total + Math.round(Number(uso['montoDescontado']) * 100), 0);
      expect(Math.round(Number(codigo['montoDescontado']) * 100)).toBe(suma);
    }
  });
});
