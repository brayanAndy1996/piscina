import { screen, waitFor, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archivoDePrueba, type Manejador, mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';

// spec 021b, criterio 84 (pruebas no protegidas): el `IconoResultado` aparece en el resultado de la renovación cobrada en efectivo (criterio 74),
// dentro del mismo recuadro que el único `p role="status"`, decorativo y sin cambiar su texto; no aparece cuando la renovación queda en
// verificación (Yape o transferencia) ni antes de cobrar. Los textos y los flujos los fijan `Mensualidades.test.tsx` y `RenovarConCodigo.test.tsx`.

const PLAN3 = 'b1111111-1111-4111-8111-111111111111';
const PLAN2 = 'b2222222-2222-4222-8222-222222222222';
const C_LUN = 'c1111111-1111-4111-8111-111111111111';
const C_MIE = 'c2222222-2222-4222-8222-222222222222';
const C_VIE = 'c3333333-3333-4333-8333-333333333333';
const MATRICULA = 'd1111111-1111-4111-8111-111111111111';
const PAGO = 'f1111111-1111-4111-8111-111111111111';
const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f71';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
const RUTA_EFECTIVO = `POST /api/alumnos/${ID_ALUMNO}/renovacion/efectivo`;
const RUTA_COMPROBANTE = `PUT /api/alumnos/${ID_ALUMNO}/renovacion/comprobante`;
// 26/11/2026 10:00 en Lima: la ventana de renovación ya está abierta.
const AHORA = new Date('2026-11-26T15:00:00.000Z');

const CLASES_DEL_MES = [
  { id: C_LUN, diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
  { id: C_MIE, diaSemana: 3, horaInicio: '18:00', horaFin: '19:00' },
  { id: C_VIE, diaSemana: 5, horaInicio: '18:00', horaFin: '19:00' },
];
const HORARIO_DEL_MES = [1, 3, 5].map((diaSemana) => ({ diaSemana, horaInicio: '18:00' }));

function plan(id: string, nombre: string, veces: number, porMes: number, precio: string) {
  return {
    id,
    nombre,
    vecesPorSemana: veces,
    clasesPorMes: porMes,
    duracionMinutos: 60,
    precio,
    diasPermitidos: [1, 2, 3, 4, 5],
    franjasPermitidas: ['18:00', '19:00'],
    nivelesAplicables: ['BASICO'],
    meses: ['2026-12'],
  };
}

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
  pagadoHasta: null,
  proximoInicio: null,
  mensualidadActual: { mes: '2026-11', plan: { id: PLAN3, nombre: 'Plan 3 veces' }, clases: CLASES_DEL_MES },
  planes: [plan(PLAN2, 'Plan 2 veces', 2, 8, '90.00'), plan(PLAN3, 'Plan 3 veces', 3, 12, '120.00')],
  horas: [
    { diaSemana: 1, horaInicio: '18:00', horaFin: '19:00', cuposRestantes: 1, conPrioridad: true, mesesSinCupo: [] },
    { diaSemana: 3, horaInicio: '18:00', horaFin: '19:00', cuposRestantes: 3, conPrioridad: true, mesesSinCupo: [] },
    { diaSemana: 5, horaInicio: '18:00', horaFin: '19:00', cuposRestantes: 12, conPrioridad: true, mesesSinCupo: [] },
  ],
};

const COTIZACION = {
  cotizacion: {
    periodo: periodoDeMeses('2026-12'),
    fechaInicio: '2026-12-01',
    fechaFin: '2026-12-31',
    clasesRestantes: 13,
    clasesTotales: 12,
    clasesPorMes: 12,
    precioPlan: '120.00',
    monto: '120.00',
  },
};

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

function respuesta(extra: { renovacion?: Record<string, unknown>; pago?: Record<string, unknown> } = {}) {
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
    repetida: false,
  };
}

const CAJA = {
  id: ID_CAJA,
  fecha: '2026-11-26',
  estado: 'ABIERTA',
  deOtroDia: false,
  montoInicial: '100.00',
  abiertaPor: { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' },
  abiertaEn: '2026-11-26T13:00:00.000Z',
  resumen: {
    ingresos: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
    egresos: { efectivo: '0.00' },
    esperado: { efectivo: '100.00', yape: '0.00', transferencia: '0.00' },
    ultimoMovimiento: 0,
  },
  movimientos: [],
  cierres: [],
};

function servidor(extra: Record<string, Manejador>) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    [`GET /api/alumnos/${ID_ALUMNO}/carnet`]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [`GET /api/alumnos/${ID_ALUMNO}/asistencias?mes=2026-11`]: () => ({
      estado: 200,
      cuerpo: { mes: '2026-11', matricula: null, registros: [] },
    }),
    [`GET /api/alumnos/${ID_ALUMNO}/renovacion`]: () => ({ estado: 200, cuerpo: OFERTA }),
    [`GET /api/alumnos/${ID_ALUMNO}/renovacion?mes=2026-12&meses=1`]: () => ({ estado: 200, cuerpo: OFERTA }),
    [`POST /api/alumnos/${ID_ALUMNO}/renovacion/cotizacion`]: () => ({ estado: 200, cuerpo: COTIZACION }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: CAJA } }),
    ...extra,
  });
}

/** El ícono de éxito: el círculo que rebota (`animate-pop`), decorativo, con el check que se dibuja. */
function iconoDeExito(dentroDe: HTMLElement) {
  return dentroDe.querySelector<HTMLElement>('span[aria-hidden="true"].animate-pop');
}

async function abrirDialogo() {
  mostrar(`/panel/alumnos/${ID_ALUMNO}`);
  const usuario = userEvent.setup();
  const seccion = await screen.findByRole('region', { name: 'Mensualidad' });
  await usuario.click(await within(seccion).findByRole('button', { name: 'Renovar' }));
  const dialogo = await screen.findByRole('dialog', { name: 'Renovar la mensualidad' });
  const cotizada = await within(dialogo).findByRole('region', { name: 'Cotización' });
  await within(cotizada).findByText('S/ 120.00', { selector: 'span' });
  return { usuario, dialogo };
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

describe('renovar en efectivo (criterios 74 y 84)', () => {
  it('el resultado trae el check de éxito en el recuadro del único status, sin cambiar su texto, y solo después de cobrar', async () => {
    servidor({ [RUTA_EFECTIVO]: () => ({ estado: 201, cuerpo: respuesta() }) });
    const { usuario, dialogo } = await abrirDialogo();

    // Antes de cobrar no hay ícono de resultado.
    expect(iconoDeExito(dialogo)).toBeNull();
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 120.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);

    const resultado = await screen.findByRole('dialog', { name: 'Renovación registrada' });
    const estados = within(resultado).getAllByRole('status');
    expect(estados).toHaveLength(1);
    const estado = estados[0]!;
    expect(estado).toHaveTextContent('Se cobró S/ 120.00 en efectivo a Lucía Fernanda Prado Quispe. Ticket N.º 9.');

    const icono = iconoDeExito(resultado);
    expect(icono).not.toBeNull();
    // Decorativo: oculto para los lectores, con su check, y fuera del `p` del resultado (el texto del `status` no cambia).
    expect(icono).toHaveAttribute('aria-hidden', 'true');
    expect(icono!.querySelector('svg path.animate-trazo')).not.toBeNull();
    expect(icono!.textContent).toBe('');
    expect(estado.contains(icono)).toBe(false);
    expect(estado.querySelector('[aria-hidden]')).toBeNull();
    // Al lado: el ícono y el texto comparten el recuadro del resultado.
    expect(icono!.parentElement).toBe(estado.parentElement);
    // Ningún `img`, `alert` ni `status` más por el ícono.
    expect(within(resultado).queryAllByRole('img')).toEqual([]);
    expect(within(resultado).queryAllByRole('alert')).toEqual([]);
    expect(resultado.querySelectorAll('.animate-sacudir')).toHaveLength(0);
  });
});

describe('renovar con comprobante (criterios 74 y 84)', () => {
  it('«Enviado a verificación» no trae el check de éxito y conserva su único status', async () => {
    servidor({
      [RUTA_COMPROBANTE]: () => ({
        estado: 201,
        cuerpo: respuesta({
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
    });
    const { usuario, dialogo } = await abrirDialogo();
    await usuario.selectOptions(within(dialogo).getByLabelText('Método de pago'), 'YAPE');
    await usuario.type(within(dialogo).getByLabelText('Número de operación'), 'YP-778899');
    await usuario.upload(
      within(dialogo).getByLabelText(/Imagen del comprobante/),
      archivoDePrueba('comprobante.png', 'image/png', 200),
    );
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));

    const resultado = await screen.findByRole('dialog', { name: 'Renovación enviada a verificación' });
    const estados = within(resultado).getAllByRole('status');
    expect(estados).toHaveLength(1);
    expect(estados[0]).toHaveTextContent(
      'Se envió a verificación el pago de S/ 120.00 de Lucía Fernanda Prado Quispe.',
    );
    expect(iconoDeExito(resultado)).toBeNull();
    expect(resultado.querySelector('svg path.animate-trazo')).toBeNull();
    expect(
      resultado.querySelectorAll('[aria-hidden="true"].animate-pop, [aria-hidden="true"].animate-sacudir'),
    ).toHaveLength(0);
  });
});
