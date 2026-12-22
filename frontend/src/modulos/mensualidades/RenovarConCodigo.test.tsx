import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';

// Spec 015, criterios 24 y 35: el diálogo «Renovar» con el código de descuento: «Aplicar» cotiza con el código, el total y las líneas salen de la API, el
// efectivo y el comprobante llevan el total con descuento y el código, y cada motivo de rechazo tiene su mensaje. La API se simula.

const RUTA_CARNET = `GET /api/alumnos/${ID_ALUMNO}/carnet`;
const RUTA_OFERTA = `GET /api/alumnos/${ID_ALUMNO}/renovacion`;
const RUTA_OFERTA_DIC = `GET /api/alumnos/${ID_ALUMNO}/renovacion?mes=2026-12`;
const RUTA_COTIZACION = `POST /api/alumnos/${ID_ALUMNO}/renovacion/cotizacion`;
const RUTA_EFECTIVO = `POST /api/alumnos/${ID_ALUMNO}/renovacion/efectivo`;

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f71';
const PLAN3 = 'b1111111-1111-4111-8111-111111111111';
const C_LUN = 'c1111111-1111-4111-8111-111111111111';
const C_MIE = 'c2222222-2222-4222-8222-222222222222';
const C_VIE = 'c3333333-3333-4333-8333-333333333333';
const MATRICULA = 'd1111111-1111-4111-8111-111111111111';
const PAGO = 'f1111111-1111-4111-8111-111111111111';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
// 26/11/2026 10:00 en Lima: la ventana de renovación (del 26 al 30) ya está abierta.
const AHORA = new Date('2026-11-26T15:00:00.000Z');

const HORARIO = { horaFin: '19:00', nivel: 'BASICO' } as const;
const CLASES_DEL_MES = [
  { id: C_LUN, diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
  { id: C_MIE, diaSemana: 3, horaInicio: '18:00', horaFin: '19:00' },
  { id: C_VIE, diaSemana: 5, horaInicio: '18:00', horaFin: '19:00' },
];

const DESCUENTO = {
  codigo: 'BECA20',
  tipo: 'MONTO_FIJO',
  valor: '20.00',
  totalSinDescuento: '120.00',
  montoDescontado: '20.00',
  total: '100.00',
};

const OFERTA = {
  alumno: {
    id: ID_ALUMNO,
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    nivel: 'BASICO',
    estado: 'ALUMNO_ACTIVO',
  },
  mesesPermitidos: ['2026-12'],
  mes: '2026-12',
  ventana: { desde: '2026-11-26', hasta: '2026-11-30' },
  mensualidadActual: { mes: '2026-11', plan: { id: PLAN3, nombre: 'Plan 3 veces' }, clases: CLASES_DEL_MES },
  planes: [
    {
      id: PLAN3,
      nombre: 'Plan 3 veces',
      vecesPorSemana: 3,
      clasesPorMes: 12,
      duracionMinutos: 60,
      precio: '120.00',
      diasPermitidos: [1, 2, 3, 4, 5],
      franjasPermitidas: ['18:00', '19:00'],
      nivelesAplicables: ['BASICO'],
    },
  ],
  clases: [
    { id: C_LUN, ...HORARIO, diaSemana: 1, horaInicio: '18:00', cuposRestantes: 3, conPrioridad: true },
    { id: C_MIE, ...HORARIO, diaSemana: 3, horaInicio: '18:00', cuposRestantes: 3, conPrioridad: true },
    { id: C_VIE, ...HORARIO, diaSemana: 5, horaInicio: '18:00', cuposRestantes: 3, conPrioridad: true },
  ],
};

const COTIZACION = {
  mes: '2026-12',
  fechaInicio: '2026-12-01',
  fechaFin: '2026-12-31',
  clasesRestantes: 13,
  clasesTotales: 12,
  clasesPorMes: 12,
  precioPlan: '120.00',
  monto: '120.00',
  esProporcional: false,
};

function respuestaRenovacion(conDescuento: boolean) {
  return {
    renovacion: {
      matriculaId: MATRICULA,
      mes: '2026-12',
      estado: 'VIGENTE',
      plan: { id: PLAN3, nombre: 'Plan 3 veces' },
      clases: CLASES_DEL_MES,
      fechaInicio: '2026-12-01',
      fechaFin: '2026-12-31',
      clasesTotales: 12,
      total: conDescuento ? '100.00' : '120.00',
      conPrioridad: [C_LUN, C_MIE, C_VIE],
      ...(conDescuento ? { descuento: DESCUENTO } : {}),
    },
    pago: {
      id: PAGO,
      estado: 'CONFIRMADO',
      metodo: 'EFECTIVO',
      concepto: 'MENSUALIDAD',
      monto: conDescuento ? '100.00' : '120.00',
      registradoEn: '2026-11-26T15:00:00.000Z',
      verificadoEn: '2026-11-26T15:00:00.000Z',
      numeroOperacion: null,
      fechaOperacion: null,
      motivoRechazo: null,
      numeroTicket: 9,
    },
    repetida: false,
  };
}

function caja() {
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
  };
}

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

/** La cotización: con un código responde el descuento de `DESCUENTO`; sin él, solo la cotización de S/ 120.00. */
const cotizacionConCodigo: Manejador = (cuerpo) => {
  const { codigoDescuento } = cuerpo as { codigoDescuento?: string };
  return {
    estado: 200,
    cuerpo: codigoDescuento ? { cotizacion: COTIZACION, descuento: DESCUENTO } : { cotizacion: COTIZACION },
  };
};

function servidor(extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [`GET /api/alumnos/${ID_ALUMNO}/asistencias?mes=2026-11`]: () => ({
      estado: 200,
      cuerpo: { mes: '2026-11', matricula: null, registros: [] },
    }),
    [RUTA_OFERTA]: () => ({ estado: 200, cuerpo: OFERTA }),
    [RUTA_OFERTA_DIC]: () => ({ estado: 200, cuerpo: OFERTA }),
    [RUTA_COTIZACION]: cotizacionConCodigo,
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: caja() } }),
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

async function abrirDialogo() {
  const usuario = userEvent.setup();
  const seccion = await screen.findByRole('region', { name: 'Mensualidad' });
  await usuario.click(await within(seccion).findByRole('button', { name: 'Renovar' }));
  const dialogo = await screen.findByRole('dialog', { name: 'Renovar la mensualidad' });
  const cotizada = await within(dialogo).findByRole('region', { name: 'Cotización' });
  await within(cotizada).findByText('S/ 120.00', { selector: 'span' });
  return { usuario, dialogo };
}

async function aplicar(usuario: ReturnType<typeof userEvent.setup>, dialogo: HTMLElement, texto: string) {
  await usuario.type(within(dialogo).getByLabelText('Código de descuento'), texto);
  await usuario.click(within(dialogo).getByRole('button', { name: 'Aplicar' }));
}

// Lote 037b, criterio 6.10: el QR en la renovación se pide solo al elegir Yape.
describe('«Renovar»: «Mostrar QR de Yape» (037b)', () => {
  it('no lo pide en efectivo; al elegir Yape lo pide una vez y lo ofrece', async () => {
    const api = servidor();
    const simulado = vi.fn((url: string, opciones?: RequestInit) => {
      if (url !== '/api/qr-yape') return api(url, opciones);
      return Promise.resolve(new Response('png', { status: 200, headers: { 'Content-Type': 'image/png' } }));
    });
    vi.stubGlobal('fetch', simulado);
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    const pedidos = () => simulado.mock.calls.filter(([url]) => url === '/api/qr-yape');
    expect(pedidos()).toHaveLength(0);

    await usuario.selectOptions(within(dialogo).getByLabelText('Método de pago'), 'YAPE');
    expect(await within(dialogo).findByRole('button', { name: 'Mostrar QR de Yape' })).toBeInTheDocument();
    expect(pedidos()).toHaveLength(1);
  });
});

describe('«Renovar» con código de descuento (criterios 24 y 35)', () => {
  it('ofrece el campo del código con «Aplicar» una vez elegido el plan y el horario, sin mandar nada si no se usa', async () => {
    const api = servidor({
      [RUTA_EFECTIVO]: () => ({ estado: 201, cuerpo: respuestaRenovacion(false) }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    expect(within(dialogo).getByRole('heading', { name: 'Código de descuento (opcional)' })).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Aplicar' })).toBeInTheDocument();
    await usuario.click(await within(dialogo).findByRole('button', { name: 'Cobrar S/ 120.00' }));
    await screen.findByRole('dialog', { name: 'Renovación registrada' });
    expect(llamadas(api, RUTA_EFECTIVO)).toEqual([
      expect.not.objectContaining({ codigoDescuento: expect.anything() as unknown }),
    ]);
    for (const pedido of llamadas(api, RUTA_COTIZACION)) {
      expect(pedido).toEqual({ mes: '2026-12', planId: PLAN3, claseIds: [C_LUN, C_MIE, C_VIE] });
    }
  });

  it('«Aplicar» cotiza con el código y muestra el total y las líneas de la API', async () => {
    const api = servidor();
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await aplicar(usuario, dialogo, 'beca-20');

    expect(await within(dialogo).findByText(/aplicado\./)).toHaveTextContent('Código BECA20 aplicado.');
    expect(llamadas(api, RUTA_COTIZACION)[1]).toEqual({
      mes: '2026-12',
      planId: PLAN3,
      claseIds: [C_LUN, C_MIE, C_VIE],
      codigoDescuento: 'beca-20',
    });
    const cotizada = within(within(dialogo).getByRole('region', { name: 'Cotización' }));
    expect(cotizada.getByText('S/ 100.00', { selector: 'span' })).toBeInTheDocument();
    const lineas = within(cotizada.getByLabelText('Descuento aplicado'));
    expect(lineas.getByText('Precio').nextElementSibling).toHaveTextContent('S/ 120.00');
    expect(lineas.getByText('Descuento BECA20 (S/ 20.00)').nextElementSibling).toHaveTextContent('−S/ 20.00');
    expect(within(dialogo).getByRole('button', { name: 'Cobrar S/ 100.00' })).toBeInTheDocument();
  });

  it('cobra en efectivo el total con descuento, con el código normalizado, y la confirmación muestra las líneas', async () => {
    const api = servidor({
      [RUTA_EFECTIVO]: () => ({ estado: 201, cuerpo: respuestaRenovacion(true) }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await aplicar(usuario, dialogo, 'beca-20');
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 100.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);

    const resultado = await screen.findByRole('dialog', { name: 'Renovación registrada' });
    expect(within(resultado).getByText(/Se cobró S\/ 100\.00 en efectivo/)).toBeInTheDocument();
    expect(within(resultado).getByLabelText('Descuento aplicado')).toBeInTheDocument();
    expect(llamadas(api, RUTA_EFECTIVO)).toEqual([
      expect.objectContaining({
        mes: '2026-12',
        planId: PLAN3,
        claseIds: [C_LUN, C_MIE, C_VIE],
        montoMostrado: '100.00',
        codigoDescuento: 'BECA20',
      }),
    ]);
  });

  it('«Quitar» vuelve al total sin descuento y el cobro ya no lleva el código', async () => {
    const api = servidor({
      [RUTA_EFECTIVO]: () => ({ estado: 201, cuerpo: respuestaRenovacion(false) }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await aplicar(usuario, dialogo, 'BECA20');
    await usuario.click(await within(dialogo).findByRole('button', { name: 'Quitar' }));
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 120.00' });
    expect(within(dialogo).queryByLabelText('Descuento aplicado')).not.toBeInTheDocument();
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);
    await screen.findByRole('dialog', { name: 'Renovación registrada' });
    expect(llamadas(api, RUTA_EFECTIVO)).toEqual([
      expect.not.objectContaining({ codigoDescuento: expect.anything() as unknown }),
    ]);
  });

  it.each([
    ['NO_EXISTE', 'Ese código no existe. Revisa que esté bien escrito.'],
    ['NO_VIGENTE', 'Ese código está fuera de su fecha de vigencia.'],
    ['NO_APLICA_AL_PLAN', 'Ese código no aplica al plan elegido.'],
    ['AGOTADO', 'Ese código ya no tiene usos disponibles.'],
    ['LIMITE_DEL_ALUMNO', 'Este alumno ya usó ese código el máximo de veces.'],
  ])('si la API responde %s, el motivo sale junto al campo y el total sigue sin descuento', async (motivo, mensaje) => {
    servidor({
      [RUTA_COTIZACION]: (cuerpo) =>
        (cuerpo as { codigoDescuento?: string }).codigoDescuento
          ? error('DESCUENTO_NO_APLICABLE', 409, { motivo })
          : { estado: 200, cuerpo: { cotizacion: COTIZACION } },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await aplicar(usuario, dialogo, 'MALO1234');
    expect(await within(dialogo).findByText(mensaje)).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Código de descuento')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialogo).getByRole('button', { name: 'Cobrar S/ 120.00' })).toBeInTheDocument();
  });

  it('si el código deja de aplicar al registrar, lo quita, avisa junto al campo y vuelve al total sin descuento', async () => {
    servidor({
      [RUTA_EFECTIVO]: () => error('DESCUENTO_NO_APLICABLE', 409, { motivo: 'AGOTADO' }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const { usuario, dialogo } = await abrirDialogo();
    await aplicar(usuario, dialogo, 'BECA20');
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 100.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);

    expect(
      await within(dialogo).findByText(
        'Ese código ya no tiene usos disponibles. Quitamos el código: revisa el total antes de cobrar.',
      ),
    ).toBeInTheDocument();
    expect(await within(dialogo).findByRole('button', { name: 'Cobrar S/ 120.00' })).toBeInTheDocument();
    expect(within(dialogo).queryByLabelText('Descuento aplicado')).not.toBeInTheDocument();
  });
});
