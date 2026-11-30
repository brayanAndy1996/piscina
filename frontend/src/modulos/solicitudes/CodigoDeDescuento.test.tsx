import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// Spec 015, criterio 35: en el panel de solicitudes, «Aplicar código» y «Quitar código» (PUT y DELETE …/descuento) en las solicitudes que esperan el
// pago, las líneas del descuento y el diálogo del cobro con el total con descuento. La web no calcula el descuento: muestra lo que responde la API.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const S1 = 'a1111111-1111-4111-8111-111111111111';
const S2 = 'a2222222-2222-4222-8222-222222222222';
const S3 = 'a3333333-3333-4333-8333-333333333333';
const PLAN = 'b1111111-1111-4111-8111-111111111111';
const CLASE = 'c1111111-1111-4111-8111-111111111111';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
// 24/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-24T15:00:00.000Z');

const DESCUENTO = {
  codigo: 'VERANO10',
  tipo: 'PORCENTAJE',
  valor: '10.00',
  totalSinDescuento: '88.00',
  montoDescontado: '9.00',
  total: '79.00',
};

function solicitud(extra: Record<string, unknown> = {}) {
  return {
    id: S1,
    codigo: 'AQ-7F3K9X',
    estado: 'PENDIENTE_PAGO',
    creadaEn: '2026-11-24T14:00:00.000Z',
    reservaVenceEn: '2026-11-25T14:00:00.000Z',
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    dni: '45678912',
    telefono: '987654321',
    menorDeEdad: false,
    plan: { id: PLAN, nombre: 'Plan 3 veces' },
    clases: [{ id: CLASE, nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
    mes: '2026-11',
    clasesTotales: 5,
    monto: '88.00',
    ajuste: null,
    pago: null,
    ...extra,
  };
}

const SIN_CODIGO = solicitud();
const CON_CODIGO = solicitud({ monto: '79.00', descuento: DESCUENTO });
const RECHAZADA = solicitud({
  id: S2,
  codigo: 'AQ-2B4C6D',
  estado: 'PAGO_RECHAZADO',
  reservaVenceEn: null,
  pago: {
    id: 'f1111111-1111-4111-8111-111111111111',
    metodo: 'YAPE',
    estado: 'RECHAZADO',
    monto: '88.00',
    registradoEn: '2026-11-24T15:00:00.000Z',
    verificadoEn: '2026-11-24T16:00:00.000Z',
    numeroOperacion: '12345',
    fechaOperacion: '2026-11-24',
    motivoRechazo: 'Foto ilegible',
    numeroTicket: null,
  },
});
const EN_REVISION = solicitud({ id: S3, codigo: 'AQ-3C5D7E', estado: 'EN_VERIFICACION', reservaVenceEn: null });

const MI_ACADEMIA = {
  academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null },
};

function caja() {
  const cero = '0.00';
  return {
    id: ID_CAJA,
    fecha: '2026-11-24',
    estado: 'ABIERTA',
    deOtroDia: false,
    montoInicial: '100.00',
    abiertaPor: { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' },
    abiertaEn: '2026-11-24T13:00:00.000Z',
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

type Fila = Record<string, unknown> & { id: string };

/** Un servidor con estado: el `PUT` pone el descuento y el `DELETE` lo quita, como la API (el monto y el `descuento` salen del servidor). */
function servidor(
  inicial: Fila[] = [SIN_CODIGO],
  extra: Record<string, Manejador> = {},
  rol: 'ADMIN' | 'SECRETARIA' = 'SECRETARIA',
) {
  const estado = { solicitudes: inicial };
  const api = simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: MI_ACADEMIA }),
    'GET /api/solicitudes?estado=ACTIVAS': () => ({ estado: 200, cuerpo: { solicitudes: estado.solicitudes } }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: caja() } }),
    [`PUT /api/solicitudes/${S1}/descuento`]: () => {
      estado.solicitudes = estado.solicitudes.map((s) => (s.id === S1 ? CON_CODIGO : s));
      return { estado: 200, cuerpo: { solicitud: CON_CODIGO } };
    },
    [`DELETE /api/solicitudes/${S1}/descuento`]: () => {
      estado.solicitudes = estado.solicitudes.map((s) => (s.id === S1 ? SIN_CODIGO : s));
      return { estado: 200, cuerpo: { solicitud: SIN_CODIGO } };
    },
    ...extra,
  });
  return { api, estado };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});

afterEach(() => {
  vi.useRealTimers();
});

const tarjeta = (codigo: string) => screen.findByRole('article', { name: `Solicitud ${codigo}` });

describe('«Aplicar código» y «Quitar código» en las solicitudes (criterio 35)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)(
    '%s ve «Aplicar código» en una solicitud sin código y no ve «Quitar código»',
    async (rol) => {
      servidor([SIN_CODIGO], {}, rol);
      mostrar('/panel/solicitudes');
      const fila = await tarjeta('AQ-7F3K9X');
      expect(
        within(fila).getByRole('button', { name: 'Aplicar un código a la solicitud AQ-7F3K9X' }),
      ).toBeInTheDocument();
      expect(within(fila).queryByRole('button', { name: /Quitar el código/ })).not.toBeInTheDocument();
      expect(within(fila).queryByLabelText('Descuento aplicado')).not.toBeInTheDocument();
    },
  );

  it('una solicitud con código muestra precio, descuento y total, y ofrece cambiar o quitar el código', async () => {
    servidor([CON_CODIGO]);
    mostrar('/panel/solicitudes');
    const fila = await tarjeta('AQ-7F3K9X');
    const lineas = within(within(fila).getByLabelText('Descuento aplicado'));
    expect(lineas.getByText('Precio').nextElementSibling).toHaveTextContent('S/ 88.00');
    expect(lineas.getByText('Descuento VERANO10 (10 %)').nextElementSibling).toHaveTextContent('−S/ 9.00');
    expect(lineas.getByText('Total').nextElementSibling).toHaveTextContent('S/ 79.00');
    expect(
      within(fila).getByRole('button', { name: 'Quitar el código de la solicitud AQ-7F3K9X' }),
    ).toBeInTheDocument();
    expect(
      within(fila).getByRole('button', { name: 'Aplicar un código a la solicitud AQ-7F3K9X' }),
    ).toBeInTheDocument();
  });

  it('también está en una solicitud con el pago rechazado, y no en una con el comprobante en revisión', async () => {
    servidor([RECHAZADA], {
      'GET /api/solicitudes?estado=ACTIVAS': () => ({ estado: 200, cuerpo: { solicitudes: [RECHAZADA, EN_REVISION] } }),
    });
    mostrar('/panel/solicitudes');
    const rechazada = await tarjeta('AQ-2B4C6D');
    expect(within(rechazada).getByRole('button', { name: /Aplicar un código/ })).toBeInTheDocument();
    const enRevision = await tarjeta('AQ-3C5D7E');
    expect(within(enRevision).queryByRole('button', { name: /código/ })).not.toBeInTheDocument();
  });

  it('aplica el código con PUT, avisa el total que responde la API y muestra las líneas', async () => {
    const { api } = servidor();
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Aplicar un código a la solicitud AQ-7F3K9X' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Aplicar un código a la solicitud AQ-7F3K9X' });
    expect(within(dialogo).getByText('S/ 88.00')).toBeInTheDocument();
    await usuario.type(within(dialogo).getByLabelText('Código de descuento'), 'verano-10');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Aplicar código' }));

    expect(
      await screen.findByText('Código VERANO10 aplicado a la solicitud AQ-7F3K9X. El total es S/ 79.00.'),
    ).toBeInTheDocument();
    expect(llamadas(api, `PUT /api/solicitudes/${S1}/descuento`)).toEqual([{ codigo: 'verano-10' }]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const fila = await tarjeta('AQ-7F3K9X');
    expect(await within(fila).findByLabelText('Descuento aplicado')).toBeInTheDocument();
  });

  it.each([
    ['NO_EXISTE', 'Ese código no existe. Revisa que esté bien escrito.'],
    ['NO_VIGENTE', 'Ese código está fuera de su fecha de vigencia.'],
    ['NO_APLICA_AL_PLAN', 'Ese código no aplica al plan elegido.'],
    ['AGOTADO', 'Ese código ya no tiene usos disponibles.'],
    ['LIMITE_DEL_ALUMNO', 'Este alumno ya usó ese código el máximo de veces.'],
  ])('si la API responde %s, el motivo sale junto al campo y el diálogo sigue abierto', async (motivo, mensaje) => {
    servidor([SIN_CODIGO], {
      [`PUT /api/solicitudes/${S1}/descuento`]: () => error('DESCUENTO_NO_APLICABLE', 409, { motivo }),
    });
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Aplicar un código a la solicitud AQ-7F3K9X' }));
    const dialogo = await screen.findByRole('dialog');
    await usuario.type(within(dialogo).getByLabelText('Código de descuento'), 'MALO1234');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Aplicar código' }));
    expect(await within(dialogo).findByText(mensaje)).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Código de descuento')).toHaveAttribute('aria-invalid', 'true');
  });

  it('un código vacío no pide nada', async () => {
    const { api } = servidor();
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Aplicar un código a la solicitud AQ-7F3K9X' }));
    await usuario.click(await screen.findByRole('button', { name: 'Aplicar código' }));
    expect(await screen.findByText('Escribe el código.')).toBeInTheDocument();
    expect(llamadas(api, `PUT /api/solicitudes/${S1}/descuento`)).toHaveLength(0);
  });

  it('si la solicitud ya no admite códigos (SOLICITUD_NO_AJUSTABLE), lo dice y solo deja cerrar', async () => {
    servidor([SIN_CODIGO], {
      [`PUT /api/solicitudes/${S1}/descuento`]: () => error('SOLICITUD_NO_AJUSTABLE', 409, { estado: 'CONFIRMADA' }),
    });
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Aplicar un código a la solicitud AQ-7F3K9X' }));
    const dialogo = await screen.findByRole('dialog');
    await usuario.type(within(dialogo).getByLabelText('Código de descuento'), 'VERANO10');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Aplicar código' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(
      'Esta solicitud ya no admite cambiar el código: ya no está esperando el pago.',
    );
    expect(within(dialogo).getByRole('button', { name: 'Aplicar código' })).toBeDisabled();
    expect(within(dialogo).getByRole('button', { name: 'Cerrar' })).toBeEnabled();
  });

  it('con un código ya aplicado, el diálogo avisa que el nuevo lo reemplaza', async () => {
    servidor([CON_CODIGO]);
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Aplicar un código a la solicitud AQ-7F3K9X' }));
    const dialogo = await screen.findByRole('dialog');
    expect(within(dialogo).getByText(/El código nuevo reemplaza a VERANO10/)).toBeInTheDocument();
    expect(within(dialogo).getByText('S/ 79.00')).toBeInTheDocument();
  });

  it('«Quitar código» pide confirmar, manda DELETE y la lista vuelve al total sin descuento', async () => {
    const { api } = servidor([CON_CODIGO]);
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Quitar el código de la solicitud AQ-7F3K9X' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Quitar el código de la solicitud AQ-7F3K9X' });
    expect(within(dialogo).getByText(/El total pasará de S\/ 79\.00 a S\/ 88\.00/)).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Quitar código' }));

    expect(
      await screen.findByText('Se quitó el código de la solicitud AQ-7F3K9X. El total es S/ 88.00.'),
    ).toBeInTheDocument();
    expect(llamadas(api, `DELETE /api/solicitudes/${S1}/descuento`)).toHaveLength(1);
    const fila = await tarjeta('AQ-7F3K9X');
    expect(within(fila).queryByLabelText('Descuento aplicado')).not.toBeInTheDocument();
    expect(within(fila).getByText('S/ 88.00')).toBeInTheDocument();
  });
});

describe('el cobro en efectivo con descuento (criterio 35)', () => {
  it('muestra el total con descuento y sus líneas, y cobra ese total como montoMostrado', async () => {
    const { api } = servidor([CON_CODIGO], {
      [`POST /api/solicitudes/${S1}/pago-efectivo`]: () => error('ERROR', 500),
    });
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Cobrar en efectivo la solicitud AQ-7F3K9X' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cobrar en efectivo: AQ-7F3K9X' });
    expect(within(dialogo).getByText('S/ 79.00', { selector: 'span' })).toBeInTheDocument();
    const lineas = within(within(dialogo).getByLabelText('Descuento aplicado'));
    expect(lineas.getByText('Descuento VERANO10 (10 %)')).toBeInTheDocument();
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 79.00' });
    await vi.waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);
    await within(dialogo).findByRole('alert');
    expect(llamadas(api, `POST /api/solicitudes/${S1}/pago-efectivo`)).toEqual([
      expect.objectContaining({ montoMostrado: '79.00' }),
    ]);
  });

  it('si el total cambia mientras el diálogo está abierto (MONTO_CAMBIO), muestra el total nuevo y oculta las líneas viejas', async () => {
    servidor([CON_CODIGO], {
      [`POST /api/solicitudes/${S1}/pago-efectivo`]: () => error('MONTO_CAMBIO', 409, { total: '88.00' }),
    });
    mostrar('/panel/solicitudes');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Cobrar en efectivo la solicitud AQ-7F3K9X' }));
    const dialogo = await screen.findByRole('dialog');
    const cobrar = await within(dialogo).findByRole('button', { name: 'Cobrar S/ 79.00' });
    await vi.waitFor(() => expect(cobrar).toBeEnabled());
    await usuario.click(cobrar);
    expect(await within(dialogo).findByRole('button', { name: 'Cobrar S/ 88.00' })).toBeInTheDocument();
    expect(within(dialogo).queryByLabelText('Descuento aplicado')).not.toBeInTheDocument();
  });
});
