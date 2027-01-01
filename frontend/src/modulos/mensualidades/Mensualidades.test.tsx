import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { periodoDeMeses } from '@aquagestion/contratos';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  archivoDePrueba,
  error,
  llamadas,
  type Manejador,
  mostrar,
  peticiones,
  sesionDe,
  simularApi,
  simularUrlLocal,
} from '../../pruebas-api';
import { Rutas } from '../../rutas/Rutas';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';

// Spec 010a, criterio 20: la sección «Mensualidad» de `/panel/alumnos/{id}` y el diálogo «Renovar» (mes, plan y clases con sus cupos y la marca
// «Su horario», cotización, efectivo con el aviso de la caja, comprobante de Yape o transferencia, los 409 con sus textos y una clave de
// idempotencia por diálogo abierto). La API se simula; el monto siempre sale de ella.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RUTA_CARNET = `GET /api/alumnos/${ID_ALUMNO}/carnet`;
const RUTA_OFERTA = `GET /api/alumnos/${ID_ALUMNO}/renovacion`;
const RUTA_OFERTA_DIC = `GET /api/alumnos/${ID_ALUMNO}/renovacion?mes=2026-12&meses=1`;
const RUTA_OFERTA_NOV = `GET /api/alumnos/${ID_ALUMNO}/renovacion?mes=2026-11&meses=1`;
const RUTA_COTIZACION = `POST /api/alumnos/${ID_ALUMNO}/renovacion/cotizacion`;
const RUTA_EFECTIVO = `POST /api/alumnos/${ID_ALUMNO}/renovacion/efectivo`;
const RUTA_COMPROBANTE = `PUT /api/alumnos/${ID_ALUMNO}/renovacion/comprobante`;

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f71';
const PLAN3 = 'b1111111-1111-4111-8111-111111111111';
const PLAN2 = 'b2222222-2222-4222-8222-222222222222';
const C_LUN = 'c1111111-1111-4111-8111-111111111111';
const C_MIE = 'c2222222-2222-4222-8222-222222222222';
const C_VIE = 'c3333333-3333-4333-8333-333333333333';
const MATRICULA = 'd1111111-1111-4111-8111-111111111111';
const PAGO = 'f1111111-1111-4111-8111-111111111111';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
// 26/11/2026 10:00 en Lima: la ventana de renovación (del 26 al 30) ya está abierta.
const AHORA = new Date('2026-11-26T15:00:00.000Z');

const CLASES_DEL_MES = [
  { id: C_LUN, diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
  { id: C_MIE, diaSemana: 3, horaInicio: '18:00', horaFin: '19:00' },
  { id: C_VIE, diaSemana: 5, horaInicio: '18:00', horaFin: '19:00' },
];
const HORARIO_DEL_MES = [1, 3, 5].map((diaSemana) => ({ diaSemana, horaInicio: '18:00' }));

function hora(diaSemana: number, horaInicio: string, cuposRestantes: number, conPrioridad = false) {
  const horaFin = `${String(Number(horaInicio.slice(0, 2)) + 1).padStart(2, '0')}:00`;
  return { diaSemana, horaInicio, horaFin, cuposRestantes, conPrioridad, mesesSinCupo: [] as string[] };
}

function plan(id: string, nombre: string, veces: number, porMes: number, precio: string, dias: number[]) {
  return {
    id,
    nombre,
    vecesPorSemana: veces,
    clasesPorMes: porMes,
    duracionMinutos: 60,
    precio,
    diasPermitidos: dias,
    franjasPermitidas: ['18:00', '19:00'],
    nivelesAplicables: ['BASICO'],
    meses: ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03'],
  };
}

function oferta(extra: Record<string, unknown> = {}) {
  return {
    alumno: {
      id: ID_ALUMNO,
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      nivel: 'BASICO',
      estado: 'ALUMNO_ACTIVO',
    },
    mesesPermitidos: ['2026-12'],
    mes: '2026-12',
    pagadoHasta: null,
    proximoInicio: null,
    mensualidadActual: { mes: '2026-11', plan: { id: PLAN3, nombre: 'Plan 3 veces' }, clases: CLASES_DEL_MES },
    planes: [
      plan(PLAN2, 'Plan 2 veces', 2, 8, '90.00', [1, 2, 3, 4, 5]),
      plan(PLAN3, 'Plan 3 veces', 3, 12, '120.00', [1, 2, 3, 4, 5]),
    ],
    horas: [
      hora(1, '18:00', 1, true),
      hora(2, '18:00', 5),
      hora(3, '18:00', 3, true),
      hora(3, '19:00', 0),
      hora(5, '18:00', 12, true),
    ],
    ...extra,
  };
}

function cotizacion(extra: Record<string, unknown> = {}) {
  return {
    cotizacion: {
      periodo: periodoDeMeses('2026-12'),
      fechaInicio: '2026-12-01',
      fechaFin: '2026-12-31',
      clasesRestantes: 13,
      clasesTotales: 12,
      clasesPorMes: 12,
      precioPlan: '120.00',
      monto: '120.00',
      ...extra,
    },
  };
}

function pago(extra: Record<string, unknown> = {}) {
  return {
    id: PAGO,
    estado: 'CONFIRMADO',
    metodo: 'EFECTIVO',
    concepto: 'MENSUALIDAD',
    monto: '120.00',
    registradoEn: '2026-11-26T15:00:00.000Z',
    verificadoEn: '2026-11-26T15:00:00.000Z',
    numeroOperacion: null,
    fechaOperacion: null,
    motivoRechazo: null,
    numeroTicket: 9,
    ...extra,
  };
}

function respuestaRenovacion(
  extra: { renovacion?: Record<string, unknown>; pago?: Record<string, unknown>; repetida?: boolean } = {},
) {
  return {
    renovacion: {
      matriculaId: MATRICULA,
      periodo: periodoDeMeses('2026-12'),
      estado: 'VIGENTE',
      plan: { id: PLAN3, nombre: 'Plan 3 veces' },
      clases: CLASES_DEL_MES,
      fechaInicio: '2026-12-01',
      fechaFin: '2026-12-31',
      clasesTotales: 12,
      total: '120.00',
      conPrioridad: HORARIO_DEL_MES,
      ...extra.renovacion,
    },
    pago: pago(extra.pago),
    repetida: extra.repetida ?? false,
  };
}

function caja(extra: Record<string, unknown> = {}) {
  const cero = '0.00';
  return {
    id: ID_CAJA,
    fecha: '2026-11-26',
    estado: 'ABIERTA',
    deOtroDia: false,
    montoInicial: '100.00',
    abiertaPor: { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' },
    abiertaEn: '2026-11-26T13:00:00.000Z',
    resumen: {
      ingresos: { efectivo: cero, yape: cero, transferencia: cero },
      egresos: { efectivo: cero },
      esperado: { efectivo: '100.00', yape: cero, transferencia: cero },
      ultimoMovimiento: 0,
    },
    movimientos: [],
    cierres: [],
    ...extra,
  };
}

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

interface Opciones {
  rol?: 'ADMIN' | 'SECRETARIA';
  oferta?: Record<string, unknown>;
  caja?: unknown;
  extra?: Record<string, Manejador>;
}

/** Un servidor con el carnet, la oferta (sin mes y con diciembre), la cotización de 120.00 y la caja de hoy abierta. */
function servidor({
  rol = 'SECRETARIA',
  oferta: ofertaActual = oferta(),
  caja: cajaActual = caja(),
  extra = {},
}: Opciones = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [`GET /api/alumnos/${ID_ALUMNO}/asistencias?mes=2026-11`]: () => ({
      estado: 200,
      cuerpo: { mes: '2026-11', matricula: null, registros: [] },
    }),
    [RUTA_OFERTA]: () => ({ estado: 200, cuerpo: ofertaActual }),
    [RUTA_OFERTA_DIC]: () => ({ estado: 200, cuerpo: ofertaActual }),
    [RUTA_COTIZACION]: () => ({ estado: 200, cuerpo: cotizacion() }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: cajaActual } }),
    ...extra,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  simularUrlLocal();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});

afterEach(() => {
  vi.useRealTimers();
});

const seccion = () => screen.findByRole('region', { name: 'Mensualidad' });

async function abrirDialogo() {
  const usuario = userEvent.setup();
  await usuario.click(await within(await seccion()).findByRole('button', { name: 'Renovar' }));
  const dialogo = await screen.findByRole('dialog', { name: 'Renovar la mensualidad' });
  return { usuario, dialogo };
}

/** Espera a que el diálogo muestre la cotización y la caja ya revisada. */
async function esperarCotizacion(dialogo: HTMLElement, total = 'S/ 120.00') {
  const cotizada = await within(dialogo).findByRole('region', { name: 'Cotización' });
  await within(cotizada).findByText(total, { selector: 'span' });
}

describe('/panel/alumnos/{id}: sección «Mensualidad» (criterio 20)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)(
    'el rol %s ve el estado, la mensualidad del mes y desde qué mes se puede renovar',
    async (rol) => {
      const api = servidor({ rol });
      mostrar(`/panel/alumnos/${ID_ALUMNO}`);
      const region = await seccion();
      expect(await within(region).findByText('Activo')).toBeInTheDocument();
      expect(within(region).getByText('Mes en curso: noviembre de 2026')).toBeInTheDocument();
      expect(within(region).getByText(/Mensualidad de noviembre de 2026/)).toBeInTheDocument();
      expect(within(region).getByText('Plan 3 veces')).toBeInTheDocument();
      const clases = within(region).getByRole('list', { name: 'Clases de la mensualidad' });
      expect(
        within(clases)
          .getAllByRole('listitem')
          .map((fila) => fila.textContent),
      ).toEqual(['Lunes 18:00 a 19:00', 'Miércoles 18:00 a 19:00', 'Viernes 18:00 a 19:00']);
      expect(within(region).getByText('Se puede renovar diciembre de 2026.')).toBeInTheDocument();
      expect(within(region).queryByText(/ventana|se abre el|abierta del/i)).not.toBeInTheDocument();
      expect(within(region).getByRole('button', { name: 'Renovar' })).toBeEnabled();
      // La oferta se pide sin mes (la API decide) y sin ningún dato de la academia en la dirección.
      expect(llamadas(api, RUTA_OFERTA)).toHaveLength(1);
    },
  );

  it('sin mensualidad en el mes en curso lo dice y deja renovar el mes permitido', async () => {
    servidor({ oferta: oferta({ mensualidadActual: null }) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    expect(await within(region).findByText('No tiene mensualidad en noviembre de 2026.')).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Renovar' })).toBeEnabled();
  });

  it('sin meses por renovar lo dice y desactiva «Renovar» (039, criterio 39)', async () => {
    servidor({ oferta: oferta({ mesesPermitidos: [], mes: '2026-11', planes: [], horas: [] }) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    expect(await within(region).findByText(/No hay meses por renovar/)).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Renovar' })).toBeDisabled();
    expect(within(region).queryByText(/Pagado hasta/)).not.toBeInTheDocument();
  });

  it('dice «Pagado hasta» y el próximo mes pagado con las fechas de la API (039, criterios 46 y 51)', async () => {
    servidor({ oferta: oferta({ pagadoHasta: '2026-12-31', proximoInicio: '2027-02-01' }) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    expect(await within(region).findByText(/Pagado hasta el 31\/12\/2026\./)).toHaveTextContent(
      'Su próximo mes pagado empieza el 01/02/2027.',
    );
  });

  it('un alumno inactivo no se renueva', async () => {
    const base = oferta();
    servidor({ oferta: oferta({ alumno: { ...base.alumno, estado: 'INACTIVO' } }) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    expect(await within(region).findByText('El alumno está inactivo y no puede renovar.')).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Renovar' })).toBeDisabled();
  });

  it('si la oferta no carga, muestra el error con su reintento', async () => {
    servidor({ extra: { [RUTA_OFERTA]: () => error('ERROR_INTERNO', 500) } });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    expect(await within(region).findByText(/No pudimos cargar la mensualidad/)).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Volver a intentar' })).toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: 'Renovar' })).not.toBeInTheDocument();
  });
});

// Spec 039, criterios 39, 40 y 51: varios meses, sin ventana ni aperturas. La web ofrece meses seguidos de los que da la API y pide todos juntos.
describe('diálogo «Renovar»: varios meses (039, criterios 39, 40 y 51)', () => {
  const PERMITIDOS = ['2026-12', '2027-01', '2027-02', '2027-04'];
  const ofertaVarios = (mes = '2026-12') => oferta({ mesesPermitidos: PERMITIDOS, mes });
  const ruta = (mes: string, meses: number) => `GET /api/alumnos/${ID_ALUMNO}/renovacion?mes=${mes}&meses=${meses}`;
  const cotizado = (cuerpo: unknown) => {
    const { mes, meses } = cuerpo as { mes: string; meses: number };
    return {
      estado: 200,
      cuerpo: cotizacion({ periodo: periodoDeMeses(mes, meses), monto: `${120 * meses}.00` }),
    };
  };
  const servidorVarios = (extra: Record<string, Manejador> = {}) =>
    servidor({
      oferta: ofertaVarios(),
      extra: {
        [ruta('2026-12', 3)]: () => ({ estado: 200, cuerpo: ofertaVarios() }),
        [ruta('2027-04', 1)]: () => ({ estado: 200, cuerpo: ofertaVarios('2027-04') }),
        [RUTA_COTIZACION]: cotizado,
        ...extra,
      },
    });

  it('la sección dice desde qué mes y cuántos meses seguidos se pueden renovar', async () => {
    servidorVarios();
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    expect(
      await within(region).findByText('Se puede renovar desde diciembre de 2026, de 1 a 3 meses seguidos.'),
    ).toBeInTheDocument();
  });

  it('con tres meses pide la oferta y la cotización de la racha y cobra el total, sin calcularlo', async () => {
    const api = servidorVarios({
      [RUTA_EFECTIVO]: () => ({
        estado: 201,
        cuerpo: respuestaRenovacion({ renovacion: { periodo: periodoDeMeses('2026-12', 3), total: '360.00' } }),
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await esperarCotizacion(dialogo);
    const cantidad = within(dialogo).getByLabelText('¿Cuántos meses?');
    expect(
      within(cantidad)
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['1 mes', '2 meses', '3 meses']);
    await usuario.selectOptions(cantidad, '3');
    await esperarCotizacion(dialogo, 'S/ 360.00');
    expect(within(dialogo).getByText('3 meses · diciembre de 2026 a febrero de 2027')).toBeInTheDocument();
    expect(llamadas(api, ruta('2026-12', 3))).toHaveLength(1);
    expect(llamadas(api, RUTA_COTIZACION).at(-1)).toEqual({
      mes: '2026-12',
      meses: 3,
      planId: PLAN3,
      horario: HORARIO_DEL_MES,
    });
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 360.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);
    await screen.findByRole('dialog', { name: 'Renovación registrada' });
    expect(llamadas(api, RUTA_EFECTIVO)).toEqual([
      expect.objectContaining({ mes: '2026-12', meses: 3, montoMostrado: '360.00' }),
    ]);
  });

  it('tras cobrar, aunque la sección ya no ofrezca esos meses, muestra el resultado', async () => {
    let cobrada = false;
    const despues = (mes: string) =>
      oferta({ mesesPermitidos: ['2027-04'], mes, pagadoHasta: '2027-02-28', planes: [], horas: [] });
    const segunLoCobrado = (mes: string) => () => ({ estado: 200, cuerpo: cobrada ? despues(mes) : ofertaVarios() });
    servidorVarios({
      [RUTA_OFERTA]: segunLoCobrado('2027-04'),
      [RUTA_OFERTA_DIC]: segunLoCobrado('2026-12'),
      [ruta('2026-12', 3)]: segunLoCobrado('2026-12'),
      // Lo demás que se vuelve a pedir al cobrar tarda más que la oferta, como en el sistema real.
      [RUTA_CARNET]: async () => {
        if (cobrada) await new Promise((resolver) => setTimeout(resolver, 200));
        return { estado: 200, cuerpo: carnetDePrueba() };
      },
      [RUTA_EFECTIVO]: () => {
        cobrada = true;
        return {
          estado: 201,
          cuerpo: respuestaRenovacion({ renovacion: { periodo: periodoDeMeses('2026-12', 3), total: '360.00' } }),
        };
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await usuario.selectOptions(await within(dialogo).findByLabelText('¿Cuántos meses?'), '3');
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 360.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);
    expect(await screen.findByRole('dialog', { name: 'Renovación registrada' })).toBeInTheDocument();
  });

  it('un mes suelto después de un hueco solo deja pedir un mes', async () => {
    servidorVarios();
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await usuario.selectOptions(within(dialogo).getByLabelText('¿Desde qué mes?'), '2027-04');
    expect(await within(dialogo).findByRole('option', { name: '1 mes' })).toBeInTheDocument();
    expect(within(dialogo).queryByRole('option', { name: '2 meses' })).not.toBeInTheDocument();
  });

  it('una hora sin lugar en un mes de la racha dice en cuál', async () => {
    servidorVarios({
      [ruta('2026-12', 3)]: () => ({
        estado: 200,
        cuerpo: oferta({
          mesesPermitidos: PERMITIDOS,
          horas: [{ ...hora(1, '18:00', 0), mesesSinCupo: ['2027-02'] }, hora(3, '18:00', 2), hora(5, '18:00', 2)],
        }),
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await usuario.selectOptions(await within(dialogo).findByLabelText('¿Cuántos meses?'), '3');
    expect(await within(dialogo).findByText('Llena en febrero')).toBeInTheDocument();
  });

  it.each([
    [
      'MENSUALIDAD_YA_REGISTRADA',
      { meses: ['2027-01', '2027-02'] },
      'El alumno ya tiene la mensualidad de enero y febrero de 2027, pagada o por verificar. Actualizamos la sección.',
    ],
    [
      'PLAN_NO_DISPONIBLE',
      { meses: ['2027-02'] },
      'Ese plan no se puede elegir en febrero de 2027. Elige otro plan o menos meses.',
    ],
  ])('un 409 %s dice en qué meses', async (codigo, detalles, texto) => {
    servidorVarios({ [RUTA_EFECTIVO]: () => error(codigo, 409, detalles) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await esperarCotizacion(dialogo);
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 120.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);
    expect(await within(dialogo).findByText(texto)).toBeInTheDocument();
  });
});

// Spec 039, criterio 45 (P-4) y 51: «Liberar meses», solo del administrador.
describe('«Liberar meses» (039, criterios 45 y 51)', () => {
  const RUTA_HORARIO = `GET /api/alumnos/${ID_ALUMNO}/horario`;
  const RUTA_LIBERAR = `POST /api/alumnos/${ID_ALUMNO}/meses-pagados/liberacion`;
  const matricula = (id: string, mes: string, estado: 'VIGENTE' | 'EN_VERIFICACION' = 'VIGENTE') => ({
    id,
    mes,
    estado,
    plan: {
      id: PLAN3,
      nombre: 'Plan 3 veces',
      vecesPorSemana: 3,
      diasPermitidos: [1, 2, 3, 4, 5],
      franjasPermitidas: ['18:00', '19:00'],
    },
    clases: CLASES_DEL_MES,
    clasesTotales: 12,
    clasesUsadas: 0,
    horasDelPlan: [],
  });
  const conMesesPagados = (extra: Record<string, Manejador> = {}) => ({
    [RUTA_HORARIO]: () => ({
      estado: 200,
      cuerpo: {
        alumno: { id: ID_ALUMNO, nivel: 'BASICO' },
        matriculas: [
          matricula('d1111111-1111-4111-8111-111111111111', '2026-11'),
          matricula('d2222222-2222-4222-8222-222222222222', '2026-12'),
          matricula('d3333333-3333-4333-8333-333333333333', '2027-01'),
          matricula('d4444444-4444-4444-8444-444444444444', '2027-02', 'EN_VERIFICACION'),
        ],
      },
    }),
    ...extra,
  });
  const ofertaPagada = () => oferta({ pagadoHasta: '2027-01-31' });

  it('la secretaria no lo ve y sin meses futuros pagados tampoco el administrador', async () => {
    servidor({ rol: 'SECRETARIA', oferta: ofertaPagada(), extra: conMesesPagados() });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    expect(await screen.findByText(/Pagado hasta el 31\/01\/2027/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Liberar meses' })).not.toBeInTheDocument();
  });

  it('el administrador sin meses futuros pagados no tiene el botón', async () => {
    servidor({ rol: 'ADMIN', oferta: oferta({ pagadoHasta: '2026-11-30' }) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    expect(await screen.findByText(/Pagado hasta el 30\/11\/2026/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Liberar meses' })).not.toBeInTheDocument();
  });

  it('avisa que no devuelve dinero, pide el motivo y envía desde qué mes', async () => {
    const api = servidor({
      rol: 'ADMIN',
      oferta: ofertaPagada(),
      extra: conMesesPagados({
        [RUTA_LIBERAR]: () => ({ estado: 200, cuerpo: { mesesLiberados: ['2027-01'] } }),
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Liberar meses' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Liberar meses' });
    expect(within(dialogo).getByText(/No devuelve dinero ni cambia la caja/)).toBeInTheDocument();
    const desde = await within(dialogo).findByLabelText('Liberar desde');
    // Solo los meses pagados posteriores al mes en curso: ni el de hoy ni el que está en verificación.
    expect(
      within(desde)
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['diciembre de 2026', 'enero de 2027']);
    await usuario.selectOptions(desde, '2027-01');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Liberar meses' }));
    expect(await within(dialogo).findByText(/El motivo/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_LIBERAR)).toHaveLength(0);
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Se muda de ciudad');
    await usuario.dblClick(within(dialogo).getByRole('button', { name: 'Liberar meses' }));
    expect(await screen.findByText(/Se liberaron enero de 2027/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_LIBERAR)).toEqual([{ desde: '2027-01', motivo: 'Se muda de ciudad' }]);
  });
});

describe('las consultas de la renovación llevan la identidad de la sesión (criterio 20)', () => {
  it('la oferta y la cotización se guardan con la academia y la persona de la sesión', async () => {
    servidor();
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={[`/panel/alumnos/${ID_ALUMNO}`]}>
          <Rutas />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const usuario = userEvent.setup();
    await usuario.click(await within(await seccion()).findByRole('button', { name: 'Renovar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Renovar la mensualidad' });
    await esperarCotizacion(dialogo);
    const claves = cliente
      .getQueryCache()
      .findAll({ queryKey: ['mensualidades'] })
      .map((consulta) => consulta.queryKey);
    expect(claves.length).toBeGreaterThanOrEqual(3);
    for (const clave of claves) expect(clave.slice(0, 3)).toEqual(['mensualidades', 'delfines', ID_YO]);
  });
});

describe('diálogo «Renovar»: mes, plan, clases y cotización (criterio 20)', () => {
  it('abre con el mes siguiente, el aviso de la ventana, el plan y el horario del alumno con «Su horario» y sus cupos', async () => {
    const api = servidor();
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await esperarCotizacion(dialogo);
    expect(within(dialogo).getByLabelText('¿Desde qué mes?')).toHaveValue('2026-12');
    expect(within(dialogo).getByText(/Estás renovando desde diciembre de 2026/)).toBeInTheDocument();
    expect(within(dialogo).getByRole('radio', { name: /Plan 3 veces/ })).toBeChecked();
    expect(within(dialogo).getByRole('radio', { name: /Plan 2 veces/ })).not.toBeChecked();
    for (const dia of ['Lunes', 'Miércoles', 'Viernes']) {
      expect(within(dialogo).getByRole('checkbox', { name: dia })).toBeChecked();
    }
    // La hora es la misma para los tres días: el menor cupo y «Su horario» porque los tres son suyos.
    const suya = within(dialogo).getByRole('radio', { name: /18:00 a 19:00/ });
    expect(suya).toBeChecked();
    expect(suya).toHaveAccessibleName(/1 cupo.*Su horario/);
    // Una hora sin cupo en alguno de los días sale como llena y no se puede elegir.
    const llena = within(dialogo).getByRole('radio', { name: /19:00 a 20:00/ });
    expect(llena).toBeDisabled();
    expect(llena).toHaveAccessibleName(/Llena/);
    expect(within(dialogo).getByText('Elegiste 3 de 3.')).toBeInTheDocument();
    // La web no calcula el monto: lo pide a la API con el mes, el plan y el horario.
    expect(llamadas(api, RUTA_COTIZACION)).toEqual([
      { mes: '2026-12', meses: 1, planId: PLAN3, horario: HORARIO_DEL_MES },
    ]);
    expect(within(dialogo).getByRole('button', { name: 'Cobrar S/ 120.00' })).toBeEnabled();

    // En recepción se pueden poner horas distintas por día.
    await usuario.click(within(dialogo).getByRole('checkbox', { name: /Horas distintas por día/ }));
    const miercoles = within(dialogo).getByRole('group', { name: 'Hora del miércoles' });
    expect(within(miercoles).getByRole('radio', { name: /19:00 a 20:00/ })).toBeDisabled();
    expect(within(miercoles).getByRole('radio', { name: /18:00 a 19:00/ })).toBeChecked();
    const lunes = within(dialogo).getByRole('group', { name: 'Hora del lunes' });
    expect(within(lunes).getByRole('radio', { name: /19:00 a 20:00/ })).toBeDisabled();
  });

  it('si la hora de su horario está llena un día, abre con sus días y deja elegir otra hora', async () => {
    servidor({
      oferta: oferta({
        horas: [
          ...[1, 3, 5].map((dia) => hora(dia, '19:00', 4)),
          hora(1, '18:00', 1, true),
          hora(3, '18:00', 0, true),
          hora(5, '18:00', 12, true),
        ],
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { dialogo } = await abrirDialogo();
    expect(await within(dialogo).findByRole('radio', { name: /19:00 a 20:00/ })).toBeEnabled();
    for (const dia of ['Lunes', 'Miércoles', 'Viernes']) {
      expect(within(dialogo).getByRole('checkbox', { name: dia })).toBeChecked();
    }
    const suya = within(dialogo).getByRole('radio', { name: /18:00 a 19:00/ });
    expect(suya).toBeDisabled();
    expect(suya).not.toBeChecked();
  });

  it('cambiar de plan borra el horario y la cotización se vuelve a pedir con la elección nueva', async () => {
    const api = servidor({
      extra: {
        [RUTA_COTIZACION]: (cuerpo) => {
          const { planId } = cuerpo as { planId: string };
          return {
            estado: 200,
            cuerpo:
              planId === PLAN2
                ? cotizacion({ clasesTotales: 8, clasesPorMes: 8, precioPlan: '90.00', monto: '90.00' })
                : cotizacion(),
          };
        },
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await esperarCotizacion(dialogo);
    await usuario.click(within(dialogo).getByRole('radio', { name: /Plan 2 veces/ }));
    expect(within(dialogo).getByText('Elegiste 0 de 2.')).toBeInTheDocument();
    expect(within(dialogo).queryByRole('region', { name: 'Cotización' })).not.toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('checkbox', { name: 'Martes' }));
    await usuario.click(within(dialogo).getByRole('checkbox', { name: 'Viernes' }));
    await usuario.click(within(dialogo).getByRole('radio', { name: /18:00 a 19:00/ }));
    await esperarCotizacion(dialogo, 'S/ 90.00');
    expect(llamadas(api, RUTA_COTIZACION).at(-1)).toEqual({
      mes: '2026-12',
      meses: 1,
      planId: PLAN2,
      horario: [
        { diaSemana: 2, horaInicio: '18:00' },
        { diaSemana: 5, horaInicio: '18:00' },
      ],
    });
    expect(within(dialogo).getByRole('button', { name: 'Cobrar S/ 90.00' })).toBeInTheDocument();
  });

  it('con dos meses permitidos, elegir el mes en curso pide su oferta y muestra el monto de la API', async () => {
    const api = servidor({
      oferta: oferta({ mesesPermitidos: ['2026-11', '2026-12'] }),
      extra: {
        [RUTA_OFERTA_NOV]: () => ({
          estado: 200,
          cuerpo: oferta({ mesesPermitidos: ['2026-11', '2026-12'], mes: '2026-11', mensualidadActual: null }),
        }),
        [RUTA_COTIZACION]: (cuerpo) => {
          const { mes } = cuerpo as { mes: string };
          return {
            estado: 200,
            cuerpo:
              mes === '2026-11'
                ? cotizacion({
                    periodo: periodoDeMeses('2026-11'),
                    fechaInicio: '2026-11-26',
                    fechaFin: '2026-11-30',
                    clasesRestantes: 2,
                    clasesTotales: 2,
                    monto: '20.00',
                  })
                : cotizacion(),
          };
        },
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await esperarCotizacion(dialogo);
    await usuario.selectOptions(within(dialogo).getByLabelText('¿Desde qué mes?'), '2026-11');
    // El mes en curso no lleva el aviso del mes siguiente, y sin mensualidad actual no hay plan ni horario elegidos de antemano.
    await waitFor(() => expect(llamadas(api, RUTA_OFERTA_NOV)).toHaveLength(1));
    await waitFor(() => expect(within(dialogo).queryByText(/Cargando los planes/)).not.toBeInTheDocument());
    expect(within(dialogo).queryByText(/el mes siguiente/)).not.toBeInTheDocument();
    expect(within(dialogo).getByRole('radio', { name: /Plan 3 veces/ })).not.toBeChecked();
    await usuario.click(within(dialogo).getByRole('radio', { name: /Plan 3 veces/ }));
    for (const dia of ['Lunes', 'Miércoles', 'Viernes']) {
      await usuario.click(within(dialogo).getByRole('checkbox', { name: dia }));
    }
    await usuario.click(within(dialogo).getByRole('radio', { name: /18:00 a 19:00/ }));
    await esperarCotizacion(dialogo, 'S/ 20.00');
    expect(within(dialogo).queryByText(/proporcional/i)).not.toBeInTheDocument();
    expect(within(dialogo).getByText(/del 26\/11\/2026 al 30\/11\/2026/)).toBeInTheDocument();
  });

  it('si la cotización falla (409 SIN_CLASES_EN_EL_MES) lo explica y no deja cobrar', async () => {
    servidor({ extra: { [RUTA_COTIZACION]: () => error('SIN_CLASES_EN_EL_MES', 409) } });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { dialogo } = await abrirDialogo();
    expect(await within(dialogo).findByText(/Ya no quedan clases este mes/)).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Cobrar' })).toBeDisabled();
  });
});

describe('diálogo «Renovar»: efectivo (criterio 20)', () => {
  async function abrirYCobrar() {
    const resultado = await abrirDialogo();
    await esperarCotizacion(resultado.dialogo);
    const cobrar = await within(resultado.dialogo).findByRole('button', { name: 'Cobrar S/ 120.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    return { ...resultado, cobrar };
  }

  it('cobra una sola vez con el total mostrado y la clave del diálogo, y ofrece imprimir el ticket', async () => {
    const api = servidor({
      extra: { [RUTA_EFECTIVO]: () => ({ estado: 201, cuerpo: respuestaRenovacion() }) },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, cobrar } = await abrirYCobrar();
    await usuario.dblClick(cobrar);
    const resultado = await screen.findByRole('dialog', { name: 'Renovación registrada' });
    expect(
      within(resultado).getByText(/Se cobró S\/ 120\.00 en efectivo a Lucía Fernanda Prado Quispe\. Ticket N\.º 9\./),
    ).toBeInTheDocument();
    expect(within(resultado).getByText('diciembre de 2026')).toBeInTheDocument();
    expect(
      within(resultado).getByText('Lunes 18:00 a 19:00 · Miércoles 18:00 a 19:00 · Viernes 18:00 a 19:00'),
    ).toBeInTheDocument();
    expect(within(resultado).getByRole('link', { name: 'Imprimir ticket' })).toHaveAttribute(
      'href',
      `/panel/pagos/${PAGO}/ticket`,
    );
    const cuerpos = llamadas(api, RUTA_EFECTIVO) as Record<string, unknown>[];
    expect(cuerpos).toHaveLength(1);
    expect(cuerpos[0]).toEqual({
      claveIdempotencia: expect.stringMatching(UUID) as unknown,
      mes: '2026-12',
      meses: 1,
      planId: PLAN3,
      horario: HORARIO_DEL_MES,
      montoMostrado: '120.00',
    });
  });

  it('un 200 repetido avisa que ya estaba registrada y no se cobró otra vez', async () => {
    servidor({ extra: { [RUTA_EFECTIVO]: () => ({ estado: 200, cuerpo: respuestaRenovacion({ repetida: true }) }) } });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, cobrar } = await abrirYCobrar();
    await usuario.click(cobrar);
    const resultado = await screen.findByRole('dialog', { name: 'Renovación registrada' });
    expect(
      within(resultado).getByText(/ya estaba registrada con la misma clave: no se cobró otra vez/),
    ).toBeInTheDocument();
  });

  it('sin la caja de hoy avisa «Abre tu caja antes de cobrar» y no deja cobrar', async () => {
    const api = servidor({ caja: null });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { dialogo } = await abrirDialogo();
    await esperarCotizacion(dialogo);
    expect(await within(dialogo).findByText('Abre tu caja antes de cobrar.')).toBeInTheDocument();
    expect(within(dialogo).getByRole('link', { name: 'Ir a tu caja' })).toHaveAttribute('href', '/panel/caja');
    expect(within(dialogo).getByRole('button', { name: 'Cobrar S/ 120.00' })).toBeDisabled();
    expect(llamadas(api, RUTA_EFECTIVO)).toHaveLength(0);
  });

  it('con la caja de otro día dice de qué día es y no deja cobrar', async () => {
    servidor({ caja: caja({ fecha: '2026-11-25', deOtroDia: true }) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { dialogo } = await abrirDialogo();
    await esperarCotizacion(dialogo);
    expect(await within(dialogo).findByText(/Tu caja abierta es del 25\/11\/2026/)).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Cobrar S/ 120.00' })).toBeDisabled();
  });

  it('un 409 MONTO_CAMBIO muestra el total nuevo, no cobra hasta confirmar y reintenta con la misma clave', async () => {
    let intento = 0;
    const api = servidor({
      extra: {
        [RUTA_EFECTIVO]: () => {
          intento += 1;
          return intento === 1
            ? error('MONTO_CAMBIO', 409, { total: '130.00' })
            : {
                estado: 201,
                cuerpo: respuestaRenovacion({ pago: { monto: '130.00' }, renovacion: { total: '130.00' } }),
              };
        },
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo, cobrar } = await abrirYCobrar();
    await usuario.click(cobrar);
    expect(
      await within(dialogo).findByText(/El monto cambió desde que lo viste: ahora es S\/ 130\.00/),
    ).toBeInTheDocument();
    const otra = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 130.00' });
    expect(llamadas(api, RUTA_EFECTIVO)).toHaveLength(1);
    await waitFor(() => expect(otra).toBeEnabled());
    await usuario.click(otra);
    await screen.findByRole('dialog', { name: 'Renovación registrada' });
    const [primero, segundo] = llamadas(api, RUTA_EFECTIVO) as { claveIdempotencia: string; montoMostrado: string }[];
    expect(primero?.montoMostrado).toBe('120.00');
    expect(segundo?.montoMostrado).toBe('130.00');
    expect(segundo?.claveIdempotencia).toBe(primero?.claveIdempotencia);
  });

  it('un 409 SIN_CUPO dice qué día y hora se llenaron, quita la hora y vuelve a pedir la oferta', async () => {
    const api = servidor({
      extra: { [RUTA_EFECTIVO]: () => error('SIN_CUPO', 409, { horas: [{ diaSemana: 1, horaInicio: '18:00' }] }) },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo, cobrar } = await abrirYCobrar();
    const antes = llamadas(api, RUTA_OFERTA_DIC).length;
    await usuario.click(cobrar);
    expect(await within(dialogo).findByText('Se llenó: Lunes 18:00 a 19:00. Elige otra opción.')).toBeInTheDocument();
    expect(within(dialogo).getByText('Elegiste 3 de 3.')).toBeInTheDocument();
    expect(within(dialogo).getByRole('radio', { name: /18:00 a 19:00/ })).not.toBeChecked();
    expect(within(dialogo).getByRole('radio', { name: /18:00 a 19:00/ })).toHaveAccessibleName(/Sin cupo/);
    await waitFor(() => expect(llamadas(api, RUTA_OFERTA_DIC).length).toBeGreaterThan(antes));
    expect(within(dialogo).getByRole('button', { name: 'Cobrar' })).toBeDisabled();
  });

  it.each([
    ['MENSUALIDAD_YA_REGISTRADA', /El alumno ya tiene la mensualidad de ese mes/],
    ['CLAVE_YA_USADA', /Ese cobro ya se había registrado con otros datos/],
  ])(
    'un 409 %s se muestra con su texto y no se puede volver a enviar desde el mismo diálogo',
    async (codigo, texto) => {
      const api = servidor({ extra: { [RUTA_EFECTIVO]: () => error(codigo, 409) } });
      mostrar(`/panel/alumnos/${ID_ALUMNO}`);
      const { usuario, dialogo, cobrar } = await abrirYCobrar();
      await usuario.click(cobrar);
      expect(await within(dialogo).findByText(texto)).toBeInTheDocument();
      expect(within(dialogo).getByRole('button', { name: 'Cobrar S/ 120.00' })).toBeDisabled();
      expect(within(dialogo).getByRole('button', { name: 'Cerrar' })).toBeInTheDocument();
      expect(llamadas(api, RUTA_EFECTIVO)).toHaveLength(1);
    },
  );

  it('un 409 SIN_CAJA_ABIERTA de la API se muestra con el enlace a la caja', async () => {
    servidor({ extra: { [RUTA_EFECTIVO]: () => error('SIN_CAJA_ABIERTA', 409) } });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo, cobrar } = await abrirYCobrar();
    await usuario.click(cobrar);
    const alertas = await within(dialogo).findAllByText('Abre tu caja antes de cobrar.');
    expect(alertas.length).toBeGreaterThan(0);
    expect(within(dialogo).getByRole('link', { name: 'Ir a tu caja' })).toBeInTheDocument();
  });

  it('un 409 MES_NO_PERMITIDO nombra los meses que sí se pueden renovar', async () => {
    servidor({ extra: { [RUTA_EFECTIVO]: () => error('MES_NO_PERMITIDO', 409, { mesesPermitidos: ['2026-11'] }) } });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo, cobrar } = await abrirYCobrar();
    await usuario.click(cobrar);
    expect(await within(dialogo).findByText(/Se puede renovar desde noviembre de 2026\./)).toBeInTheDocument();
  });

  it('una clave nueva por diálogo abierto: reintentar usa la misma y reabrir genera otra', async () => {
    const respuestas = [error('ERROR_INTERNO', 500), error('ERROR_INTERNO', 500)];
    const api = servidor({
      extra: { [RUTA_EFECTIVO]: () => respuestas.shift() ?? { estado: 201, cuerpo: respuestaRenovacion() } },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const primera = await abrirYCobrar();
    await primera.usuario.click(primera.cobrar);
    await within(primera.dialogo).findByText(/No se pudo contactar al servidor/);
    await primera.usuario.click(within(primera.dialogo).getByRole('button', { name: 'Cobrar S/ 120.00' }));
    await waitFor(() => expect(llamadas(api, RUTA_EFECTIVO)).toHaveLength(2));
    await primera.usuario.click(within(primera.dialogo).getByRole('button', { name: 'Volver' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const segunda = await abrirYCobrar();
    await segunda.usuario.click(segunda.cobrar);
    await screen.findByRole('dialog', { name: 'Renovación registrada' });
    const claves = (llamadas(api, RUTA_EFECTIVO) as { claveIdempotencia: string }[]).map((c) => c.claveIdempotencia);
    expect(claves).toHaveLength(3);
    expect(claves[1]).toBe(claves[0]);
    expect(claves[2]).not.toBe(claves[0]);
  });

  it('con tres meses dice el periodo completo, las clases por mes y que las mensualidades están vigentes (039b)', async () => {
    servidor({
      extra: {
        [RUTA_EFECTIVO]: () => ({
          estado: 201,
          cuerpo: respuestaRenovacion({
            renovacion: { periodo: periodoDeMeses('2027-01', 3), fechaInicio: '2027-01-01', fechaFin: '2027-03-31' },
            pago: { monto: '300.00' },
          }),
        }),
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, cobrar } = await abrirYCobrar();
    await usuario.click(cobrar);
    const resultado = await screen.findByRole('dialog', { name: 'Renovación registrada' });
    expect(within(resultado).getByText('Meses')).toBeInTheDocument();
    expect(within(resultado).getByText('enero a marzo de 2027')).toBeInTheDocument();
    expect(resultado).toHaveTextContent('12 por mes, del 01/01/2027 al 31/03/2027');
    expect(resultado).toHaveTextContent('Las mensualidades ya están vigentes');
    expect(resultado).toHaveTextContent('S/ 300.00');
  });
});

describe('renovar desde «Acciones» de la lista de alumnos (049, criterio 20)', () => {
  it('vuelve a pedir el consumo: la cifra y el aviso quedan al día', async () => {
    let activos = 135;
    const fila = {
      id: ID_ALUMNO,
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      estado: 'ALUMNO_VENCIDO',
      nivel: 'INTERMEDIO',
      mensualidad: null,
      tieneFoto: true,
      pagoPendiente: false,
    };
    const api = servidor({
      extra: {
        'POST /api/alumnos/lista': () => ({
          estado: 200,
          cuerpo: { mes: '2026-11', pagina: 1, porPagina: 50, total: 1, clase: null, alumnos: [fila] },
        }),
        'GET /api/limite-alumnos': () => ({
          estado: 200,
          cuerpo: { limite: 150, activos, aviso: activos >= 135 ? 'CERCA' : 'NINGUNO' },
        }),
        [RUTA_EFECTIVO]: () => {
          activos = 136;
          return { estado: 201, cuerpo: respuestaRenovacion() };
        },
      },
    });
    mostrar('/panel/alumnos');
    expect(await screen.findByText('135 de 150 alumnos activos')).toBeInTheDocument();
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Acciones de Lucía Fernanda Prado Quispe' }));
    await usuario.click(screen.getByRole('menuitem', { name: 'Renovar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Renovar la mensualidad' });
    await esperarCotizacion(dialogo);
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 120.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);
    await screen.findByRole('dialog', { name: 'Renovación registrada' });
    expect(await screen.findByText('136 de 150 alumnos activos')).toBeInTheDocument();
    expect(llamadas(api, 'GET /api/limite-alumnos')).toHaveLength(2);
  });
});

describe('diálogo «Renovar»: Yape o transferencia (criterio 20)', () => {
  async function elegirMetodo(metodo: 'YAPE' | 'TRANSFERENCIA' = 'YAPE') {
    const resultado = await abrirDialogo();
    await esperarCotizacion(resultado.dialogo);
    await resultado.usuario.selectOptions(within(resultado.dialogo).getByLabelText('Método de pago'), metodo);
    return resultado;
  }

  async function llenar(usuario: ReturnType<typeof userEvent.setup>, dialogo: HTMLElement, numero = 'YP-778899') {
    await usuario.type(within(dialogo).getByLabelText('Número de operación'), numero);
    await usuario.upload(
      within(dialogo).getByLabelText(/Imagen del comprobante/),
      archivoDePrueba('comprobante.png', 'image/png', 200),
    );
  }

  it('muestra el comprobante, el número, el monto con el total ya escrito y la fecha de hoy; sin avisar de la caja', async () => {
    servidor({ caja: null });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { dialogo } = await elegirMetodo();
    expect(within(dialogo).getByLabelText('Monto pagado (S/)')).toHaveValue('120.00');
    const fecha = within(dialogo).getByLabelText('Fecha de la operación');
    expect(fecha).toHaveValue('2026-11-26');
    // La fecha de la operación va del día 1 del mes en curso a hoy, también para un mes futuro (039, criterio 39).
    expect(fecha).toHaveAttribute('min', '2026-11-01');
    expect(fecha).toHaveAttribute('max', '2026-11-26');
    expect(within(dialogo).getByLabelText(/Imagen del comprobante/)).toBeInTheDocument();
    expect(within(dialogo).queryByText(/Abre tu caja/)).not.toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Enviar a verificación' })).toBeEnabled();
  });

  it('exige el número y la imagen antes de enviar', async () => {
    const api = servidor();
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await elegirMetodo();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    expect(await within(dialogo).findByText('Escribe el número de operación.')).toBeInTheDocument();
    expect(within(dialogo).getByText('Elige la imagen del comprobante.')).toBeInTheDocument();
    expect(peticiones(api, RUTA_COMPROBANTE)).toHaveLength(0);
  });

  it('envía la imagen y los datos en X-Renovacion-Datos y deja la renovación en verificación con el enlace a la bandeja', async () => {
    const api = servidor({
      extra: {
        [RUTA_COMPROBANTE]: () => ({
          estado: 201,
          cuerpo: respuestaRenovacion({
            renovacion: { estado: 'EN_VERIFICACION' },
            pago: {
              estado: 'PENDIENTE_VERIFICACION',
              metodo: 'YAPE',
              numeroOperacion: 'YP-778899',
              verificadoEn: null,
              numeroTicket: null,
            },
          }),
        }),
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await elegirMetodo();
    await llenar(usuario, dialogo);
    const enviar = within(dialogo).getByRole('button', { name: 'Enviar a verificación' });
    await usuario.dblClick(enviar);
    const resultado = await screen.findByRole('dialog', { name: 'Renovación enviada a verificación' });
    expect(
      within(resultado).getByText(/Se envió a verificación el pago de S\/ 120\.00 de Lucía Fernanda Prado Quispe\./),
    ).toBeInTheDocument();
    expect(within(resultado).getByRole('link', { name: 'Ir a pagos por verificar' })).toHaveAttribute(
      'href',
      '/panel/pagos',
    );
    expect(within(resultado).queryByRole('link', { name: 'Imprimir ticket' })).not.toBeInTheDocument();
    const enviadas = peticiones(api, RUTA_COMPROBANTE);
    expect(enviadas).toHaveLength(1);
    const cabeceras = enviadas[0]?.headers as Record<string, string>;
    expect(cabeceras['Content-Type']).toBe('image/png');
    expect(JSON.parse(cabeceras['X-Renovacion-Datos'] ?? '{}')).toEqual({
      claveIdempotencia: expect.stringMatching(UUID) as unknown,
      mes: '2026-12',
      meses: 1,
      planId: PLAN3,
      horario: HORARIO_DEL_MES,
      metodo: 'YAPE',
      numeroOperacion: 'YP-778899',
      monto: '120.00',
      fechaOperacion: '2026-11-26',
    });
    expect(enviadas[0]?.body).toBeInstanceOf(File);
  });

  it('la transferencia viaja con su método', async () => {
    const api = servidor({
      extra: {
        [RUTA_COMPROBANTE]: () => ({
          estado: 201,
          cuerpo: respuestaRenovacion({
            renovacion: { estado: 'EN_VERIFICACION' },
            pago: { estado: 'PENDIENTE_VERIFICACION', metodo: 'TRANSFERENCIA' },
          }),
        }),
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await elegirMetodo('TRANSFERENCIA');
    await llenar(usuario, dialogo, 'TR-1');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    await screen.findByRole('dialog', { name: 'Renovación enviada a verificación' });
    const cabeceras = peticiones(api, RUTA_COMPROBANTE)[0]?.headers as Record<string, string>;
    expect(JSON.parse(cabeceras['X-Renovacion-Datos'] ?? '{}')).toMatchObject({
      metodo: 'TRANSFERENCIA',
      numeroOperacion: 'TR-1',
    });
  });

  it('un 409 NUMERO_OPERACION_YA_USADO se muestra en el campo del número', async () => {
    servidor({ extra: { [RUTA_COMPROBANTE]: () => error('NUMERO_OPERACION_YA_USADO', 409) } });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await elegirMetodo();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    expect(await within(dialogo).findByText(/Ese número de operación ya se registró/)).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Número de operación')).toHaveAttribute('aria-invalid', 'true');
  });

  it('un 409 MONTO_DISTINTO deja el total nuevo en el monto y lo avisa', async () => {
    servidor({ extra: { [RUTA_COMPROBANTE]: () => error('MONTO_DISTINTO', 409, { total: '130.00' }) } });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await elegirMetodo();
    await llenar(usuario, dialogo);
    await usuario.clear(within(dialogo).getByLabelText('Monto pagado (S/)'));
    await usuario.type(within(dialogo).getByLabelText('Monto pagado (S/)'), '100');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    expect(
      await within(dialogo).findByText(/El monto cambió desde que lo viste: ahora es S\/ 130\.00/),
    ).toBeInTheDocument();
    await waitFor(() => expect(within(dialogo).getByLabelText('Monto pagado (S/)')).toHaveValue('130.00'));
  });

  it('un 409 FECHA_OPERACION_NO_VALIDA se muestra en el campo de la fecha', async () => {
    servidor({ extra: { [RUTA_COMPROBANTE]: () => error('FECHA_OPERACION_NO_VALIDA', 409) } });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await elegirMetodo();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    expect(
      await within(dialogo).findByText(/La fecha de la operación no puede ser posterior a hoy/),
    ).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Fecha de la operación')).toHaveAttribute('aria-invalid', 'true');
  });

  it('un 400 IMAGEN_NO_VALIDA se explica y deja reintentar con otra imagen', async () => {
    servidor({ extra: { [RUTA_COMPROBANTE]: () => error('IMAGEN_NO_VALIDA', 400) } });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await elegirMetodo();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    expect(await within(dialogo).findByText(/No pudimos usar esa imagen/)).toBeInTheDocument();
    await waitFor(() => expect(within(dialogo).getByRole('button', { name: 'Enviar a verificación' })).toBeEnabled());
  });
});

describe('horarios sin entrenador en «Mensualidad» y «Renovar» (038a, criterio 12; 038b)', () => {
  const SIN_CLASE = { id: null, diaSemana: 3, horaInicio: '18:00', horaFin: '19:00' };
  const conHorarioSinClase = () =>
    oferta({
      mensualidadActual: {
        mes: '2026-11',
        plan: { id: PLAN3, nombre: 'Plan 3 veces' },
        clases: [CLASES_DEL_MES[0], SIN_CLASE, CLASES_DEL_MES[2]],
      },
    });

  it('la sección lo marca y el diálogo lo elige como los demás: ya no se pierde al renovar', async () => {
    const api = servidor({ oferta: conHorarioSinClase() });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    expect(await screen.findByText('· Sin entrenador asignado')).toBeInTheDocument();
    const { dialogo } = await abrirDialogo();
    await esperarCotizacion(dialogo);
    expect(within(dialogo).queryByText(/se puede elegir porque/)).not.toBeInTheDocument();
    expect(within(dialogo).getByText('Elegiste 3 de 3.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_COTIZACION)).toEqual([
      { mes: '2026-12', meses: 1, planId: PLAN3, horario: HORARIO_DEL_MES },
    ]);
  });
});

// 039, criterios 10, 11 y 14: «Cambiar el monto» al renovar. El monto calculado sale de la cotización; el ajuste viaja con la renovación.
describe('diálogo «Renovar»: «Cambiar el monto» (039, criterio 14)', () => {
  const conPrecio210 = (extra: Record<string, Manejador> = {}) => ({
    [RUTA_COTIZACION]: () => ({ estado: 200, cuerpo: cotizacion({ precioPlan: '210.00', monto: '210.00' }) }),
    ...extra,
  });
  const cobrada = (total: string) => respuestaRenovacion({ pago: { monto: total }, renovacion: { total } });

  async function abrirCambio(rol: 'ADMIN' | 'SECRETARIA', extra: Record<string, Manejador> = {}) {
    const api = servidor({ rol, extra: conPrecio210(extra) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await esperarCotizacion(dialogo, 'S/ 210.00');
    await within(dialogo).findByRole('button', { name: 'Cobrar S/ 210.00' });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar el monto' }));
    return { api, usuario, dialogo };
  }

  const escribir = async (
    usuario: ReturnType<typeof userEvent.setup>,
    dialogo: HTMLElement,
    monto: string,
    motivo = 'Descuento por hermanos',
  ) => {
    await usuario.type(within(dialogo).getByLabelText('Monto a cobrar (S/)'), monto);
    await usuario.type(within(dialogo).getByLabelText('Motivo del cambio'), motivo);
  };

  it.each(['ADMIN', 'SECRETARIA'] as const)(
    'el rol %s ve el precio, la rebaja y el total, y envía el ajuste con su motivo en efectivo',
    async (rol) => {
      const { api, usuario, dialogo } = await abrirCambio(rol, {
        [RUTA_EFECTIVO]: () => ({ estado: 201, cuerpo: cobrada('180.00') }),
      });
      await escribir(usuario, dialogo, '180');
      const cotizada = within(dialogo).getByRole('region', { name: 'Cotización' });
      expect(cotizada).toHaveTextContent('Precio S/ 210.00 · Rebaja S/ 30.00 · Total S/ 180.00');
      await usuario.click(within(dialogo).getByRole('button', { name: 'Cobrar S/ 180.00' }));
      await screen.findByRole('dialog', { name: 'Renovación registrada' });
      expect(llamadas(api, RUTA_EFECTIVO)).toEqual([
        expect.objectContaining({
          montoMostrado: '180.00',
          ajuste: { montoAjustado: '180', motivo: 'Descuento por hermanos' },
        }),
      ]);
    },
  );

  it('un monto mayor que el precio se muestra como recargo', async () => {
    const { usuario, dialogo } = await abrirCambio('SECRETARIA');
    await escribir(usuario, dialogo, '240', 'Clases extra acordadas');
    expect(within(dialogo).getByRole('region', { name: 'Cotización' })).toHaveTextContent(
      'Precio S/ 210.00 · Recargo S/ 30.00 · Total S/ 240.00',
    );
  });

  it('sin motivo o con un monto que no es un entero no envía nada y lo dice en el campo', async () => {
    const { api, usuario, dialogo } = await abrirCambio('SECRETARIA');
    await usuario.type(within(dialogo).getByLabelText('Monto a cobrar (S/)'), '180.50');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cobrar S/ 210.00' }));
    expect(within(dialogo).getByLabelText('Monto a cobrar (S/)')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialogo).getByLabelText('Motivo del cambio')).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, RUTA_EFECTIVO)).toHaveLength(0);
  });

  it('«No cambiar el monto» vuelve al precio y el envío no lleva ajuste', async () => {
    const { api, usuario, dialogo } = await abrirCambio('SECRETARIA', {
      [RUTA_EFECTIVO]: () => ({ estado: 201, cuerpo: cobrada('210.00') }),
    });
    await escribir(usuario, dialogo, '180');
    await usuario.click(within(dialogo).getByRole('button', { name: 'No cambiar el monto' }));
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cobrar S/ 210.00' }));
    await screen.findByRole('dialog', { name: 'Renovación registrada' });
    expect(llamadas(api, RUTA_EFECTIVO)[0]).not.toHaveProperty('ajuste');
  });

  it('al reintentar envía la misma clave y el mismo ajuste', async () => {
    let intento = 0;
    const { api, usuario, dialogo } = await abrirCambio('SECRETARIA', {
      [RUTA_EFECTIVO]: () => {
        intento += 1;
        return intento === 1 ? error('ERROR_INTERNO', 500) : { estado: 201, cuerpo: cobrada('180.00') };
      },
    });
    await escribir(usuario, dialogo, '180');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cobrar S/ 180.00' }));
    await within(dialogo).findByRole('alert');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cobrar S/ 180.00' }));
    await screen.findByRole('dialog', { name: 'Renovación registrada' });
    const [primero, segundo] = llamadas(api, RUTA_EFECTIVO);
    expect(segundo).toEqual(primero);
  });

  it('con comprobante, el monto pagado sigue al total y el ajuste viaja en la cabecera', async () => {
    const { api, usuario, dialogo } = await abrirCambio('SECRETARIA', {
      [RUTA_COMPROBANTE]: () => ({
        estado: 201,
        cuerpo: respuestaRenovacion({
          renovacion: { estado: 'EN_VERIFICACION', total: '180.00' },
          pago: {
            estado: 'PENDIENTE_VERIFICACION',
            metodo: 'YAPE',
            monto: '180.00',
            numeroOperacion: 'YP-778899',
            verificadoEn: null,
            numeroTicket: null,
          },
        }),
      }),
    });
    await escribir(usuario, dialogo, '180');
    await usuario.selectOptions(within(dialogo).getByLabelText('Método de pago'), 'YAPE');
    expect(within(dialogo).getByLabelText('Monto pagado (S/)')).toHaveValue('180.00');
    await usuario.type(within(dialogo).getByLabelText('Número de operación'), 'YP-778899');
    await usuario.upload(
      within(dialogo).getByLabelText(/Imagen del comprobante/),
      archivoDePrueba('comprobante.png', 'image/png', 200),
    );
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    await screen.findByRole('dialog', { name: 'Renovación enviada a verificación' });
    const cabeceras = peticiones(api, RUTA_COMPROBANTE)[0]?.headers as Record<string, string>;
    expect(JSON.parse(cabeceras['X-Renovacion-Datos'] ?? '{}')).toMatchObject({
      monto: '180.00',
      ajuste: { montoAjustado: '180', motivo: 'Descuento por hermanos' },
    });
  });

  it('un MONTO_DISTINTO con el total del ajuste no lo toma como precio', async () => {
    const { usuario, dialogo } = await abrirCambio('SECRETARIA', {
      [RUTA_COMPROBANTE]: () => error('MONTO_DISTINTO', 409, { total: '180.00' }),
    });
    await escribir(usuario, dialogo, '180');
    await usuario.selectOptions(within(dialogo).getByLabelText('Método de pago'), 'YAPE');
    await usuario.clear(within(dialogo).getByLabelText('Monto pagado (S/)'));
    await usuario.type(within(dialogo).getByLabelText('Monto pagado (S/)'), '170');
    await usuario.type(within(dialogo).getByLabelText('Número de operación'), 'YP-778899');
    await usuario.upload(
      within(dialogo).getByLabelText(/Imagen del comprobante/),
      archivoDePrueba('comprobante.png', 'image/png', 200),
    );
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));
    await within(dialogo).findByText(/El monto cambió desde que lo viste: ahora es S\/ 180\.00/);
    expect(within(dialogo).getByLabelText('Monto pagado (S/)')).toHaveValue('180.00');
    expect(within(dialogo).getByRole('region', { name: 'Cotización' })).toHaveTextContent(
      'Precio S/ 210.00 · Rebaja S/ 30.00 · Total S/ 180.00',
    );
  });

  it('con el monto cambiado no deja cobrar si la nueva cotización falla', async () => {
    let cotizaciones = 0;
    const { api, usuario, dialogo } = await abrirCambio('SECRETARIA', {
      [RUTA_COTIZACION]: () => {
        cotizaciones += 1;
        return cotizaciones === 1
          ? { estado: 200, cuerpo: cotizacion({ precioPlan: '210.00', monto: '210.00' }) }
          : error('ERROR_INTERNO', 500);
      },
    });
    await escribir(usuario, dialogo, '180');
    expect(within(dialogo).getByRole('button', { name: 'Cobrar S/ 180.00' })).toBeEnabled();
    // Cambiar de horario pide otra cotización, que falla.
    await usuario.click(within(dialogo).getByRole('checkbox', { name: 'Viernes' }));
    await usuario.click(within(dialogo).getByRole('checkbox', { name: 'Martes' }));
    await usuario.click(within(dialogo).getByRole('radio', { name: /18:00 a 19:00/ }));
    await waitFor(() => expect(llamadas(api, RUTA_COTIZACION)).toHaveLength(2));
    await within(dialogo).findByRole('alert');
    expect(within(dialogo).getByRole('button', { name: /^Cobrar/ })).toBeDisabled();
    expect(within(dialogo).queryByText(/S\/ 180\.00/)).not.toBeInTheDocument();
  });
});
