// spec: 043-pagos-pendientes (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { sembrarCobro } from '../../utilidades/cobros';
import type { AlumnoDeAsistencia, EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, rutaCarnet } from '../../utilidades/escenario-carnet';
import { llenarClase, type Objeto, sembrarSolicitud } from '../../utilidades/inscripciones';
import {
  cookieDeAlumno,
  deudor,
  DIA_13,
  DIA_16,
  DIA_PAGO,
  ir,
  irConCaja,
  pagarEnEfectivo,
  prepararB,
  RUTA_APARTE,
  RUTA_MI_CUENTA,
  rutaCuenta,
  seleccion,
} from './utilidades-b';

// Criterios 18 y 19 (prueba obligatoria): las lecturas de la cuenta (`mi-cuenta` y la ficha) y las listas «Por empezar» y «Por reactivar»
// (HU-11, F2 de la 039).

describe('las lecturas de la cuenta (criterio 18)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararB(ctx);
    ana = await deudor(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function miCuenta(): Promise<Objeto> {
    const r = await ctx.http.get(RUTA_MI_CUENTA, { cookie: cookieDeAlumno(ctx, ana) });
    expect(r.status, r.texto).toBe(200);
    return r.body as Objeto;
  }

  async function ficha(cookie: string, alumnoId = ana.alumnoId): Promise<Objeto> {
    const r = await ctx.http.get(rutaCuenta(alumnoId), { cookie });
    expect(r.status, r.texto).toBe(200);
    return r.body as Objeto;
  }

  it('mi-cuenta da solo estado, días, pagado hasta, pago recibido y el contacto, sin ids ni montos', async () => {
    ir(ctx, esc, DIA_13);

    expect(await miCuenta()).toEqual({
      hoy: DIA_13,
      estado: 'POR_BLOQUEAR',
      diasParaBloqueo: 3,
      pagadoHasta: '2026-11-30',
      pagoRecibido: false,
      contacto: { telefono: null, whatsapp: null },
    });
  });

  it('el contacto son el teléfono y el WhatsApp de la academia, y `pagoRecibido` es true cuando ya se puede reactivar', async () => {
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);
    const cambio = await ctx.http.enviar('PATCH', '/api/configuracion', {
      cookie: cookies.admin,
      cuerpo: { telefono: '01 555 1234', whatsappComprobantes: '987654321' },
    });
    expect(cambio.status, cambio.texto).toBe(200);

    const bloqueada = await miCuenta();
    expect([bloqueada['estado'], bloqueada['pagoRecibido']]).toEqual(['BLOQUEADA', false]);
    expect(bloqueada['contacto']).toEqual({ telefono: '01 555 1234', whatsapp: '987654321' });

    expect((await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc))).status).toBe(201);

    const pagada = await miCuenta();
    expect([pagada['estado'], pagada['pagoRecibido'], pagada['pagadoHasta']]).toEqual([
      'BLOQUEADA',
      true,
      '2026-12-31',
    ]);
    expect(Object.keys(pagada).sort()).toEqual(Object.keys(bloqueada).sort());
  });

  it('la ficha da estado, fechas y si se puede reactivar', async () => {
    let cookies = ir(ctx, esc, DIA_13);
    expect(await ficha(cookies.secretaria)).toEqual({
      hoy: DIA_13,
      estado: 'POR_BLOQUEAR',
      diasParaBloqueo: 3,
      pagadoHasta: '2026-11-30',
      proximoInicio: null,
      bloqueaEl: DIA_16,
      bloqueadaDesde: null,
      puedeReactivar: false,
    });

    cookies = await irConCaja(ctx, esc, DIA_PAGO);
    const bloqueada = await ficha(cookies.secretaria);
    expect([bloqueada['estado'], bloqueada['bloqueadaDesde'], bloqueada['puedeReactivar']]).toEqual([
      'BLOQUEADA',
      DIA_16,
      false,
    ]);

    const enero = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: '2027-01' }));
    expect(enero.status, enero.texto).toBe(201);
    const pagada = await ficha(cookies.secretaria);
    expect([
      pagada['estado'],
      pagada['bloqueadaDesde'],
      pagada['puedeReactivar'],
      pagada['pagadoHasta'],
      pagada['proximoInicio'],
    ]).toEqual(['BLOQUEADA', DIA_16, true, '2026-11-30', '2027-01-01']);
    expect((await miCuenta())['pagoRecibido']).toBe(true);
  });

  it('un alumno que no existe o un CLIENTE es el 404 de la 008', async () => {
    const cookies = ir(ctx, esc, DIA_13);
    const cliente = await sembrarSolicitud(esc.e.A.id, { planId: esc.e.plan.id, claseIds: [esc.e.lunes.id] });
    const de008 = await ctx.http.get(rutaCarnet(randomUUID()), { cookie: cookies.secretaria });
    expect(de008.status).toBe(404);

    for (const id of [randomUUID(), cliente.alumnoId]) {
      const r = await ctx.http.get(rutaCuenta(id), { cookie: cookies.secretaria });
      expect([r.status, r.body], r.texto).toEqual([404, de008.body]);
    }
    // La premisa: la ruta existe.
    await ficha(cookies.secretaria);
  });
});

describe('«Por empezar» y «Por reactivar» (criterio 19)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararB(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** Un alumno de A con solo esos meses futuros pagados (sin cuenta: la lista no la necesita). */
  async function conMeses(nombres: string, apellidos: string, ...meses: { anio: number; mes: number }[]) {
    let alumnoId: string | undefined;
    for (const desde of meses) {
      const cobro = await sembrarCobro({
        academiaId: esc.e.A.id,
        planId: esc.e.plan.id,
        claseIds: [esc.e.lunes.id],
        desde,
        meses: 1,
        conSolicitud: false,
        estado: 'VIGENTE',
        nombres,
        apellidos,
        ...(alumnoId ? { alumnoId } : {}),
      });
      alumnoId = cobro.alumnoId;
    }
    return alumnoId as string;
  }

  interface Lista {
    elementos: unknown[];
    hayMas: unknown;
  }

  /** Cada lista es un objeto con una sola colección y su `hayMas` (el contrato no nombra la colección). */
  function listaDe(cuerpo: Objeto, nombre: 'porEmpezar' | 'porReactivar'): Lista {
    const lista = cuerpo[nombre] as Objeto | undefined;
    expect(lista, `falta \`${nombre}\``).toBeTypeOf('object');
    const colecciones = Object.values(lista as Objeto).filter(Array.isArray);
    expect(colecciones, `\`${nombre}\` trae una colección`).toHaveLength(1);
    return { elementos: colecciones[0] as unknown[], hayMas: (lista as Objeto)['hayMas'] };
  }

  async function aparte(cookie: string): Promise<{ porEmpezar: Lista; porReactivar: Lista }> {
    const r = await ctx.http.get(RUTA_APARTE, { cookie });
    expect(r.status, r.texto).toBe(200);
    return {
      porEmpezar: listaDe(r.body as Objeto, 'porEmpezar'),
      porReactivar: listaDe(r.body as Objeto, 'porReactivar'),
    };
  }

  const texto = (lista: Lista) => lista.elementos.map((e) => JSON.stringify(e));
  const ordenDe = (lista: Lista, marcas: readonly string[]) =>
    texto(lista).map((elemento) => marcas.find((marca) => elemento.includes(marca)));

  const ENE = { anio: 2027, mes: 1 };
  const MAR = { anio: 2027, mes: 3 };

  it('«Por empezar»: quien solo tiene meses futuros, por apellidos y nombres, con nivel, plan y fecha de inicio', async () => {
    await conMeses('Zoila', 'Zevallos Qq', ENE);
    await conMeses('Berta', 'Mora Qq', MAR);
    await conMeses('Ana', 'Mora Qq', ENE);
    await conMeses('Luz', 'Arana Qq', ENE);
    // No entran: con noviembre sigue «Vencido» en diciembre, y sin ningún mes por empezar no hay nada que mostrar.
    const vencida = await deudor(ctx, esc, { nombres: 'Vera', apellidos: 'Vencida Qq' });
    const cookies = ir(ctx, esc, DIA_PAGO);

    const { porEmpezar, porReactivar } = await aparte(cookies.secretaria);

    expect(porEmpezar.hayMas).toBe(false);
    expect(ordenDe(porEmpezar, ['Luz', 'Ana', 'Berta', 'Zoila'])).toEqual(['Luz', 'Ana', 'Berta', 'Zoila']);
    for (const [i, inicio] of ['2027-01-01', '2027-01-01', '2027-03-01', '2027-01-01'].entries()) {
      const elemento = texto(porEmpezar)[i] as string;
      for (const dato of ['Qq', 'BASICO', 'Plan 3 por semana', inicio]) expect(elemento).toContain(dato);
    }
    expect(JSON.stringify(porEmpezar.elementos)).not.toContain(vencida.alumnoId);
    expect(porReactivar).toEqual({ elementos: [], hayMas: false });
  });

  it('«Por reactivar»: solo los bloqueados que ya pagaron, por apellidos y nombres, hasta que se reactivan', async () => {
    const zoe = await deudor(ctx, esc, { nombres: 'Zoe', apellidos: 'Zapata Rr' });
    const abel = await deudor(ctx, esc, { nombres: 'Abel', apellidos: 'Abanto Rr' });
    const sinPagar = await deudor(ctx, esc, { nombres: 'Sara', apellidos: 'Sinpagar Rr' });
    const aTiempo = await deudor(ctx, esc, { nombres: 'Tito', apellidos: 'Atiempo Rr' });
    let cookies = await irConCaja(ctx, esc, '2026-12-10');
    expect((await pagarEnEfectivo(ctx, cookies.secretaria, aTiempo.alumnoId, seleccion(esc))).status).toBe(201);
    cookies = await irConCaja(ctx, esc, DIA_PAGO);
    for (const alumno of [zoe, abel]) {
      expect((await pagarEnEfectivo(ctx, cookies.secretaria, alumno.alumnoId, seleccion(esc))).status).toBe(201);
    }

    const antes = await aparte(cookies.secretaria);

    expect(antes.porReactivar.hayMas).toBe(false);
    expect(ordenDe(antes.porReactivar, ['Abel', 'Zoe'])).toEqual(['Abel', 'Zoe']);
    expect(JSON.stringify(antes.porReactivar.elementos)).not.toContain(sinPagar.alumnoId);
    expect(JSON.stringify(antes.porReactivar.elementos)).not.toContain(aTiempo.alumnoId);

    const r = await ctx.http.post(`/api/alumnos/${abel.alumnoId}/cuenta/reactivacion`, undefined, {
      cookie: cookies.secretaria,
    });
    expect(r.status, r.texto).toBe(200);
    expect(ordenDe((await aparte(cookies.secretaria)).porReactivar, ['Abel', 'Zoe'])).toEqual(['Zoe']);
  });

  it('con enero y marzo pagados, en febrero sigue como «Vencido» con su próximo mes y no se repite en «Por empezar»', async () => {
    await conMeses('Huecos', 'Entremeses Ss', ENE, MAR);
    const cookies = ir(ctx, esc, '2027-02-10');

    const { porEmpezar } = await aparte(cookies.secretaria);
    const listado = await ctx.http.get('/api/mensualidades?estado=VENCIDO', { cookie: cookies.secretaria });

    expect(JSON.stringify(porEmpezar.elementos)).not.toContain('Entremeses');
    expect(listado.status, listado.texto).toBe(200);
    const filas = (listado.body?.['alumnos'] as Objeto[]).filter((f) => f['apellidos'] === 'Entremeses Ss');
    expect(filas.map((f) => f['proximoInicio'])).toEqual(['2027-03-01']);
  });

  it('como mucho 500 por lista, con `hayMas`', async () => {
    await llenarClase(esc.e.A.id, esc.e.lunes.id, esc.e.plan.id, 501, { mes: ENE });
    const activados = await ejecutarComo(
      'propietario',
      `UPDATE alumnos SET estado = 'ALUMNO_ACTIVO' WHERE academia_id = $1::uuid AND estado = 'CLIENTE'
          AND EXISTS (SELECT 1 FROM matriculas m WHERE m.academia_id = alumnos.academia_id AND m.alumno_id = alumnos.id AND m.anio = 2027)`,
      [esc.e.A.id],
      { academiaId: esc.e.A.id },
    );
    expect(activados.rowCount).toBe(501);
    const cookies = ir(ctx, esc, DIA_PAGO);

    const { porEmpezar } = await aparte(cookies.secretaria);

    expect([porEmpezar.elementos.length, porEmpezar.hayMas]).toEqual([500, true]);
  });
});
