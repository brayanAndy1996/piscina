import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archivoDePrueba, type Manejador, mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// spec 021b, criterio 84 (pruebas no protegidas): el `IconoResultado` aparece en el resultado del cobro en efectivo de una clase particular
// (criterio 75), dentro del mismo recuadro que el único `p role="status"`, decorativo y sin cambiar su texto; no aparece cuando el cobro queda
// en verificación (Yape o transferencia) ni antes de cobrar. Los textos y los flujos los fija `ClasesParticulares.test.tsx`.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
const MARIO = 'e1111111-1111-4111-8111-111111111111';
const K1 = 'a1111111-1111-4111-8111-111111111111';
const PERSONA = 'b1111111-1111-4111-8111-111111111111';
const PAGO = 'f1111111-1111-4111-8111-111111111111';
const RUTA_EFECTIVO = `POST /api/clases-particulares/${K1}/pago-efectivo`;
const RUTA_COMPROBANTE = `PUT /api/clases-particulares/${K1}/comprobante`;
// 24/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-24T15:00:00.000Z');

const AUTORIZADA = {
  id: K1,
  alumno: { id: PERSONA, nombres: 'Valeria Andrea', apellidos: 'Mendoza Salas', estado: 'ALUMNO_ACTIVO' },
  entrenador: { id: MARIO, nombres: 'Mario', apellidos: 'Castro Vega' },
  fecha: '2026-12-15',
  horaInicio: '10:00',
  horaFin: '11:00',
  duracionMinutos: 60,
  precio: '50.00',
  estado: 'AUTORIZADA',
  ultimoPago: null,
  creadaEn: '2026-11-20T15:00:00.000Z',
  autorizadaEn: '2026-11-20T16:00:00.000Z',
  cancelacion: null,
};

const CAJA = {
  id: ID_CAJA,
  fecha: '2026-11-24',
  estado: 'ABIERTA',
  deOtroDia: false,
  montoInicial: '100.00',
  abiertaPor: { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' },
  abiertaEn: '2026-11-24T13:00:00.000Z',
  resumen: {
    ingresos: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
    egresos: { efectivo: '0.00' },
    esperado: { efectivo: '100.00', yape: '0.00', transferencia: '0.00' },
    ultimoMovimiento: 0,
  },
  movimientos: [],
  cierres: [],
};

function pago(extra: Record<string, unknown> = {}) {
  return {
    id: PAGO,
    estado: 'CONFIRMADO',
    metodo: 'EFECTIVO',
    concepto: 'CLASE_PARTICULAR',
    monto: '50.00',
    registradoEn: '2026-11-24T15:00:00.000Z',
    verificadoEn: '2026-11-24T15:00:00.000Z',
    numeroOperacion: null,
    fechaOperacion: null,
    motivoRechazo: null,
    numeroTicket: 9,
    ...extra,
  };
}

function servidor(extra: Record<string, Manejador>) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/clases-particulares': () => ({
      estado: 200,
      cuerpo: { desde: '2026-10-24', hasta: '2027-02-24', clasesParticulares: [AUTORIZADA], hayMas: false },
    }),
    'GET /api/clases-particulares/por-cobrar': () => ({
      estado: 200,
      cuerpo: { clasesParticulares: [AUTORIZADA], hayMas: false },
    }),
    'GET /api/clases-particulares/por-registrar': () => ({
      estado: 200,
      cuerpo: { clasesParticulares: [], hayMas: false },
    }),
    'GET /api/usuarios': () => ({ estado: 200, cuerpo: { usuarios: [] } }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: CAJA } }),
    ...extra,
  });
}

/** El ícono de éxito: el círculo que rebota (`animate-pop`), decorativo, con el check que se dibuja. */
function iconoDeExito(dentroDe: HTMLElement) {
  return dentroDe.querySelector<HTMLElement>('span[aria-hidden="true"].animate-pop');
}

async function abrirCobro() {
  mostrar('/panel/clases-particulares');
  const usuario = userEvent.setup();
  await usuario.click(await screen.findByRole('button', { name: /^Cobrar la clase de Valeria Andrea Mendoza Salas/ }));
  const dialogo = await screen.findByRole('dialog', { name: 'Cobrar la clase particular' });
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

describe('cobrar una clase particular en efectivo (criterios 75 y 84)', () => {
  it('el resultado trae el check de éxito en el recuadro del único status, sin cambiar su texto, y solo después de cobrar', async () => {
    servidor({
      [RUTA_EFECTIVO]: () => ({
        estado: 201,
        cuerpo: { pago: pago(), claseParticular: { ...AUTORIZADA, estado: 'PAGADA' } },
      }),
    });
    const { usuario, dialogo } = await abrirCobro();

    // Antes de cobrar no hay ícono de resultado.
    expect(iconoDeExito(dialogo)).toBeNull();
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 50.00' });
    await waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);

    const resultado = await screen.findByRole('dialog', { name: 'Cobro registrado' });
    const estados = within(resultado).getAllByRole('status');
    expect(estados).toHaveLength(1);
    const estado = estados[0]!;
    expect(estado).toHaveTextContent('Se cobró S/ 50.00 en efectivo a Valeria Andrea Mendoza Salas. Ticket N.º 9.');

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

describe('cobrar una clase particular con comprobante (criterios 75 y 84)', () => {
  it('«Enviado a verificación» no trae el check de éxito y conserva su único status', async () => {
    servidor({
      [RUTA_COMPROBANTE]: () => ({
        estado: 201,
        cuerpo: {
          pago: pago({
            estado: 'PENDIENTE_VERIFICACION',
            metodo: 'YAPE',
            numeroOperacion: 'YP-778899',
            numeroTicket: null,
            verificadoEn: null,
          }),
          claseParticular: AUTORIZADA,
        },
      }),
    });
    const { usuario, dialogo } = await abrirCobro();
    await usuario.selectOptions(within(dialogo).getByLabelText('Método de pago'), 'YAPE');
    await usuario.type(within(dialogo).getByLabelText('Número de operación'), 'YP-778899');
    await usuario.upload(
      within(dialogo).getByLabelText(/Imagen del comprobante/),
      archivoDePrueba('comprobante.png', 'image/png', 200),
    );
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar a verificación' }));

    const resultado = await screen.findByRole('dialog', { name: 'Cobro enviado a verificación' });
    const estados = within(resultado).getAllByRole('status');
    expect(estados).toHaveLength(1);
    expect(estados[0]).toHaveTextContent(
      'Se envió a verificación el pago de S/ 50.00 de Valeria Andrea Mendoza Salas.',
    );
    expect(iconoDeExito(resultado)).toBeNull();
    expect(resultado.querySelector('svg path.animate-trazo')).toBeNull();
    expect(
      resultado.querySelectorAll('[aria-hidden="true"].animate-pop, [aria-hidden="true"].animate-sacudir'),
    ).toHaveLength(0);
  });
});
