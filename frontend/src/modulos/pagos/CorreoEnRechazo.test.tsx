import { screen, waitFor, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  error,
  llamadas,
  type Manejador,
  mostrar,
  rutaActual,
  sesionDe,
  simularApi,
  simularUrlLocal,
} from '../../pruebas-api';

// Spec 028, criterios 11 y 13 (D-37): el texto del diálogo de rechazar un pago depende de `GET /api/salud/correo`. Con el correo activo dice lo que
// decía antes; apagado, caído, con un cuerpo inválido o mientras carga, no promete ningún correo. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const P_SOL = 'a1111111-1111-4111-8111-111111111111';
const P_REN = 'a2222222-2222-4222-8222-222222222222';
const P_CLASE = 'a3333333-3333-4333-8333-333333333333';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
// 26/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-26T15:00:00.000Z');

const GET_CORREO = 'GET /api/salud/correo';

const BASE = {
  metodo: 'YAPE',
  monto: '88.00',
  fechaOperacion: '2026-11-25',
  enviadoEn: '2026-11-25T14:30:00.000Z',
  mesTerminado: false,
};

const DE_SOLICITUD = {
  ...BASE,
  id: P_SOL,
  numeroOperacion: 'AB991',
  solicitud: { id: 'b1111111-1111-4111-8111-111111111111', codigo: 'AQ-7F3K9X' },
  cliente: { nombres: 'Mario', apellidos: 'Rojas Díaz', dni: '71234567' },
  periodo: periodoDeMeses('2026-11'),
};

const RENOVACION = {
  ...BASE,
  id: P_REN,
  numeroOperacion: 'YP-778899',
  solicitud: null,
  cliente: { nombres: 'Sofía', apellidos: 'León Barrios', dni: '30000003' },
  periodo: periodoDeMeses('2026-12'),
};

const DE_CLASE = {
  ...BASE,
  id: P_CLASE,
  numeroOperacion: 'YP-445566',
  solicitud: null,
  cliente: { nombres: 'Valeria Andrea', apellidos: 'Mendoza Salas', dni: '20000001' },
  periodo: periodoDeMeses('2026-12'),
  claseParticular: {
    id: 'b2222222-2222-4222-8222-222222222222',
    fecha: '2026-12-15',
    horaInicio: '10:00',
    horaFin: '11:00',
    entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' },
  },
};

const TEXTOS = {
  inscripcionActivo:
    'El cliente verá este motivo en su seguimiento y en el correo que le enviamos. Se libera el cupo, y puede enviar otro comprobante mientras el mes siga abierto.',
  inscripcionApagado:
    'El cliente verá este motivo en su seguimiento. Se libera el cupo, y puede enviar otro comprobante mientras el mes siga abierto.',
  renovacionActivo:
    'La renovación queda cancelada y se libera el cupo. El motivo va en el correo que le enviamos al alumno (y a su apoderado, si es menor), y se puede registrar otra renovación del mismo mes.',
  renovacionApagado:
    'La renovación queda cancelada y se libera el cupo. Avísale al alumno el motivo. Se puede registrar otra renovación del mismo mes.',
  clase:
    'La clase vuelve a «Por cobrar» con este motivo y se puede cobrar otra vez, en efectivo o con otro comprobante. No se envía ningún correo.',
} as const;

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

function servidor(correo: Manejador | null, extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/pagos/pendientes': () => ({ estado: 200, cuerpo: { pagos: [DE_SOLICITUD, RENOVACION, DE_CLASE] } }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: caja() } }),
    ...(correo ? { [GET_CORREO]: correo } : {}),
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

const ACTIVO: Manejador = () => ({ estado: 200, cuerpo: { activo: true } });
const APAGADO: Manejador = () => ({ estado: 200, cuerpo: { activo: false } });

type Tipo = 'inscripcion' | 'renovacion' | 'clase';

const ABRIR: Record<Tipo, { tarjeta: string; boton: string; dialogo: string }> = {
  inscripcion: {
    tarjeta: 'Pago de la solicitud AQ-7F3K9X',
    boton: 'Rechazar el pago de la solicitud AQ-7F3K9X',
    dialogo: 'Rechazar el pago: AQ-7F3K9X',
  },
  renovacion: {
    tarjeta: 'Pago de la renovación de diciembre de 2026 de Sofía León Barrios',
    boton: 'Rechazar el pago de la renovación de diciembre de 2026 de Sofía León Barrios',
    dialogo: 'Rechazar el pago: Renovación de diciembre de 2026',
  },
  clase: {
    tarjeta: 'Pago de la clase particular del 15/12/2026 de Valeria Andrea Mendoza Salas',
    boton: 'Rechazar el pago de la clase particular del 15/12/2026 de Valeria Andrea Mendoza Salas',
    dialogo: 'Rechazar el pago: Clase particular · 15/12/2026, 10:00 a 11:00',
  },
};

async function abrirDialogo(tipo: Tipo, usuario = userEvent.setup()) {
  const { tarjeta, boton, dialogo } = ABRIR[tipo];
  await usuario.click(
    within(await screen.findByRole('article', { name: tarjeta })).getByRole('button', { name: boton }),
  );
  return { usuario, dialogo: await screen.findByRole('dialog', { name: dialogo }) };
}

/** Espera a que la consulta del estado haya terminado (cualquiera sea su resultado). */
async function esperarLaConsulta(api: ReturnType<typeof simularApi>) {
  await waitFor(() => expect(llamadas(api, GET_CORREO)).toHaveLength(1));
  await new Promise((resolver) => setTimeout(resolver, 20));
}

describe('con el correo activo (criterio 13)', () => {
  it('la inscripción dice que el cliente lo verá en su seguimiento y en el correo', async () => {
    servidor(ACTIVO);
    mostrar('/panel/pagos');
    const { dialogo } = await abrirDialogo('inscripcion');
    expect(await within(dialogo).findByText(TEXTOS.inscripcionActivo)).toBeInTheDocument();
  });

  it('la renovación dice que el motivo va en el correo al alumno y a su apoderado', async () => {
    servidor(ACTIVO);
    mostrar('/panel/pagos');
    const { dialogo } = await abrirDialogo('renovacion');
    expect(await within(dialogo).findByText(TEXTOS.renovacionActivo)).toBeInTheDocument();
  });

  it('la clase particular no cambia: no se envía ningún correo', async () => {
    servidor(ACTIVO);
    mostrar('/panel/pagos');
    const { dialogo } = await abrirDialogo('clase');
    expect(within(dialogo).getByText(TEXTOS.clase)).toBeInTheDocument();
  });
});

const SIN_CORREO: ReadonlyArray<[string, Manejador]> = [
  ['el correo apagado (activo: false)', APAGADO],
  ['la ruta no existe (404)', () => error('NO_ENCONTRADO', 404)],
  ['la API falla (500)', () => error('ERROR_INTERNO', 500)],
  ['responde 401', () => error('NO_AUTENTICADO', 401)],
  ['el cuerpo no cumple el esquema (activo como texto)', () => ({ estado: 200, cuerpo: { activo: 'true' } })],
  ['el cuerpo no trae activo', () => ({ estado: 200, cuerpo: {} })],
  ['la respuesta tarda y todavía no llegó', () => new Promise(() => undefined)],
];

describe.each(SIN_CORREO)('sin correo: %s (criterios 11 y 13)', (_nombre, manejador) => {
  it('la inscripción no promete el correo', async () => {
    const api = servidor(manejador);
    mostrar('/panel/pagos');
    const { dialogo } = await abrirDialogo('inscripcion');
    await esperarLaConsulta(api);
    expect(within(dialogo).getByText(TEXTOS.inscripcionApagado)).toBeInTheDocument();
    expect(within(dialogo).queryByText(/correo/)).not.toBeInTheDocument();
  });

  it('la renovación pide avisar al alumno y no promete el correo', async () => {
    const api = servidor(manejador);
    mostrar('/panel/pagos');
    const { dialogo } = await abrirDialogo('renovacion');
    await esperarLaConsulta(api);
    expect(within(dialogo).getByText(TEXTOS.renovacionApagado)).toBeInTheDocument();
    expect(within(dialogo).queryByText(/correo/)).not.toBeInTheDocument();
  });

  it('la clase particular queda igual', async () => {
    const api = servidor(manejador);
    mostrar('/panel/pagos');
    const { dialogo } = await abrirDialogo('clase');
    await esperarLaConsulta(api);
    expect(within(dialogo).getByText(TEXTOS.clase)).toBeInTheDocument();
  });
});

describe('la consulta del estado del correo', () => {
  it('el rechazo no espera a la consulta: con la respuesta pendiente se envía igual', async () => {
    const api = servidor(() => new Promise(() => undefined), {
      [`POST /api/pagos/${P_SOL}/rechazo`]: () => ({
        estado: 200,
        cuerpo: {
          pago: {
            id: P_SOL,
            estado: 'RECHAZADO',
            metodo: 'YAPE',
            concepto: 'MENSUALIDAD',
            monto: '88.00',
            registradoEn: '2026-11-25T14:30:00.000Z',
            verificadoEn: null,
            numeroOperacion: 'AB991',
            fechaOperacion: '2026-11-25',
            motivoRechazo: 'No se lee',
            numeroTicket: null,
          },
        },
      }),
    });
    mostrar('/panel/pagos');
    const { usuario, dialogo } = await abrirDialogo('inscripcion');
    await usuario.type(within(dialogo).getByLabelText('Motivo del rechazo'), 'No se lee');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Rechazar el pago' }));
    await waitFor(() => expect(llamadas(api, `POST /api/pagos/${P_SOL}/rechazo`)).toEqual([{ motivo: 'No se lee' }]));
  });

  it('se pide una sola vez aunque se abran varios diálogos', async () => {
    const api = servidor(ACTIVO);
    mostrar('/panel/pagos');
    const usuario = userEvent.setup();
    const primero = await abrirDialogo('renovacion', usuario);
    await within(primero.dialogo).findByText(TEXTOS.renovacionActivo);
    await usuario.click(within(primero.dialogo).getByRole('button', { name: 'Volver' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const segundo = await abrirDialogo('inscripcion', usuario);
    expect(within(segundo.dialogo).getByText(TEXTOS.inscripcionActivo)).toBeInTheDocument();
    expect(llamadas(api, GET_CORREO)).toHaveLength(1);
  });

  it('un 401 de la consulta no cierra la sesión ni muestra una alerta', async () => {
    const api = servidor(() => error('NO_AUTENTICADO', 401));
    mostrar('/panel/pagos');
    const { dialogo } = await abrirDialogo('inscripcion');
    await esperarLaConsulta(api);
    expect(rutaActual()).toBe('/panel/pagos');
    expect(within(dialogo).queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: ABRIR.inscripcion.dialogo })).toBeInTheDocument();
    expect(screen.queryByText(/Ingresa|inicia sesión|sesión venció|sesión terminó/i)).not.toBeInTheDocument();
    expect(llamadas(api, 'GET /api/sesion')).toHaveLength(1);
  });
});
