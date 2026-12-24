import { screen, waitFor, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import userEvent from '@testing-library/user-event';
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

// Spec 023a, criterios 20 y 21: «Registrar Yape o transferencia» en `/panel/solicitudes`: el botón con su nombre accesible, el diálogo con el total ya
// escrito, la fecha de hoy (mínima, el día de la solicitud), la imagen y la clave de idempotencia que se conserva en los reintentos; el resultado
// con «Verificar ahora» y los errores de la API. La API se simula; las reglas del servidor las prueban las pruebas de integración del backend.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const S1 = 'a1111111-1111-4111-8111-111111111111';
const S2 = 'a2222222-2222-4222-8222-222222222222';
const S3 = 'a3333333-3333-4333-8333-333333333333';
const PLAN = 'b1111111-1111-4111-8111-111111111111';
const CLASE = 'c1111111-1111-4111-8111-111111111111';
const PAGO = 'f1111111-1111-4111-8111-111111111111';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RUTA = `PUT /api/solicitudes/${S1}/comprobante`;
// 24/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-24T15:00:00.000Z');

function solicitud(extra: Record<string, unknown> = {}) {
  return {
    id: S1,
    codigo: 'AQ-7F3K9X',
    estado: 'PENDIENTE_PAGO',
    // 20/11/2026 10:00 en Lima: la fecha de la operación no puede ser anterior a este día.
    creadaEn: '2026-11-20T15:00:00.000Z',
    reservaVenceEn: '2026-11-25T14:00:00.000Z',
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    dni: '45678912',
    telefono: '987654321',
    menorDeEdad: false,
    plan: { id: PLAN, nombre: 'Plan 3 veces' },
    clases: [{ id: CLASE, nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
    periodo: periodoDeMeses('2026-11'),
    clasesTotales: 5,
    monto: '88.00',
    ajuste: null,
    pago: null,
    ...extra,
  };
}

function pagoDelPanel(extra: Record<string, unknown> = {}) {
  return {
    id: PAGO,
    metodo: 'YAPE',
    estado: 'PENDIENTE_VERIFICACION',
    monto: '88.00',
    registradoEn: '2026-11-24T15:00:00.000Z',
    verificadoEn: null,
    numeroOperacion: 'YP778899',
    fechaOperacion: '2026-11-24',
    motivoRechazo: null,
    numeroTicket: null,
    ...extra,
  };
}

function pago(extra: Record<string, unknown> = {}) {
  return { ...pagoDelPanel(), concepto: 'INSCRIPCION', ...extra };
}

const EN_REVISION = solicitud({ estado: 'EN_VERIFICACION', reservaVenceEn: null, pago: pagoDelPanel() });

interface Opciones {
  rol?: 'ADMIN' | 'SECRETARIA';
  solicitudes?: unknown[];
  extra?: Record<string, Manejador>;
}

/** Un servidor con la lista y, por defecto, un registro que sale bien. */
function servidor({ rol = 'SECRETARIA', solicitudes = [solicitud()], extra = {} }: Opciones = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/solicitudes?estado=ACTIVAS': () => ({ estado: 200, cuerpo: { solicitudes } }),
    [RUTA]: () => ({ estado: 201, cuerpo: { pago: pago(), solicitud: EN_REVISION } }),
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

const tarjeta = (codigo: string) => screen.findByRole('article', { name: `Solicitud ${codigo}` });
const NOMBRE_DEL_BOTON = 'Registrar el Yape o la transferencia de la solicitud AQ-7F3K9X';

async function abrirRegistro(opciones: Parameters<typeof userEvent.setup>[0] = {}) {
  const usuario = userEvent.setup(opciones);
  await usuario.click(await screen.findByRole('button', { name: NOMBRE_DEL_BOTON }));
  const dialogo = await screen.findByRole('dialog', { name: 'Registrar Yape o transferencia: AQ-7F3K9X' });
  return { usuario, dialogo };
}

async function llenar(usuario: ReturnType<typeof userEvent.setup>, dialogo: HTMLElement, numero = 'YP-778899') {
  await usuario.type(within(dialogo).getByLabelText('Número de operación'), numero);
  await usuario.upload(
    within(dialogo).getByLabelText(/Imagen del comprobante/),
    archivoDePrueba('comprobante.png', 'image/png', 200),
  );
}

describe('el botón «Registrar Yape o transferencia» (criterio 20)', () => {
  it('está en las tarjetas por pagar o rechazadas, con su nombre accesible, y no se confunde con el cobro en efectivo', async () => {
    servidor({
      solicitudes: [
        solicitud(),
        solicitud({ id: S2, codigo: 'AQ-2B4C6D', estado: 'PAGO_RECHAZADO', reservaVenceEn: null }),
        solicitud({ id: S3, codigo: 'AQ-9Z8Y7X', estado: 'EN_VERIFICACION', reservaVenceEn: null }),
      ],
    });
    mostrar('/panel/solicitudes');
    const primera = within(await tarjeta('AQ-7F3K9X'));
    const boton = primera.getByRole('button', { name: NOMBRE_DEL_BOTON });
    expect(boton).toHaveTextContent('Registrar el Yape o la transferencia');
    // El nombre del botón nuevo no contiene el del cobro en efectivo (lo busca la E2E de la 015 por coincidencia parcial).
    expect(boton.getAttribute('aria-label')).not.toContain('Cobrar en efectivo la solicitud');
    expect(primera.getAllByRole('button', { name: /Cobrar en efectivo la solicitud AQ-7F3K9X/ })).toHaveLength(1);
    const rechazada = within(await tarjeta('AQ-2B4C6D'));
    expect(
      rechazada.getByRole('button', { name: 'Registrar el Yape o la transferencia de la solicitud AQ-2B4C6D' }),
    ).toBeInTheDocument();
    // Con el comprobante en revisión no se registra otro: se verifica en la bandeja.
    const enRevision = within(await tarjeta('AQ-9Z8Y7X'));
    expect(enRevision.queryByRole('button', { name: /Registrar el Yape/ })).not.toBeInTheDocument();
  });

  it('la introducción dice que se cobra en efectivo o se registra el comprobante, que queda en «Pagos por verificar» (criterio 21)', async () => {
    servidor();
    mostrar('/panel/solicitudes');
    await tarjeta('AQ-7F3K9X');
    const introduccion = screen.getByText(/Lo que enviaron los clientes desde el formulario/);
    expect(introduccion).toHaveTextContent(/cobra en efectivo/);
    expect(introduccion).toHaveTextContent(/registra el comprobante de Yape o transferencia/);
    expect(introduccion).toHaveTextContent(/«Pagos por verificar»/);
  });
});

describe('el diálogo (criterio 20)', () => {
  it('muestra el código, el nombre y el total; pide el método, el número, el monto con el total ya escrito, la fecha y la imagen; no pide la caja', async () => {
    const api = servidor();
    mostrar('/panel/solicitudes');
    const { dialogo } = await abrirRegistro();
    expect(within(dialogo).getByText('Lucía Fernanda Prado Quispe')).toBeInTheDocument();
    expect(within(dialogo).getByText('S/ 88.00', { selector: 'span' })).toBeInTheDocument();
    const metodo = within(dialogo).getByLabelText('Método de pago');
    expect(
      within(metodo)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Yape', 'Transferencia bancaria']);
    expect(within(dialogo).getByLabelText('Monto pagado (S/)')).toHaveValue('88.00');
    const fecha = within(dialogo).getByLabelText('Fecha de la operación');
    expect(fecha).toHaveValue('2026-11-24');
    expect(fecha).toHaveAttribute('min', '2026-11-20');
    expect(fecha).toHaveAttribute('max', '2026-11-24');
    expect(within(dialogo).getByLabelText(/Imagen del comprobante/)).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: /^Registrar/ })).toBeEnabled();
    expect(within(dialogo).queryByText(/Abre tu caja/)).not.toBeInTheDocument();
    expect(llamadas(api, 'GET /api/cajas/actual')).toHaveLength(0);
  });

  it('sin número ni imagen avisa en cada campo y no envía nada', async () => {
    const api = servidor();
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    expect(await within(dialogo).findByText('Escribe el número de operación.')).toBeInTheDocument();
    expect(within(dialogo).getByText('Elige la imagen del comprobante.')).toBeInTheDocument();
    expect(peticiones(api, RUTA)).toHaveLength(0);
  });

  it('una fecha anterior al día de la solicitud o posterior a hoy se avisa antes de enviar', async () => {
    const api = servidor();
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();
    await llenar(usuario, dialogo);
    const fecha = within(dialogo).getByLabelText('Fecha de la operación');
    fireFecha(fecha, '2026-11-19');
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    expect(
      await within(dialogo).findByText('La fecha de la operación no puede ser anterior al 20/11/2026.'),
    ).toBeInTheDocument();
    fireFecha(fecha, '2026-11-25');
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    expect(
      await within(dialogo).findByText('La fecha de la operación no puede ser posterior a hoy.'),
    ).toBeInTheDocument();
    expect(peticiones(api, RUTA)).toHaveLength(0);
  });

  it('un archivo que no es JPG ni PNG se avisa antes de enviar', async () => {
    const api = servidor();
    mostrar('/panel/solicitudes');
    // El selector de archivos filtra por `accept`: se desactiva para probar el aviso propio.
    const { usuario, dialogo } = await abrirRegistro({ applyAccept: false });
    await usuario.upload(
      within(dialogo).getByLabelText(/Imagen del comprobante/),
      archivoDePrueba('comprobante.pdf', 'application/pdf', 200),
    );
    expect(await within(dialogo).findByText('La foto debe ser un archivo JPG o PNG.')).toBeInTheDocument();
    expect(peticiones(api, RUTA)).toHaveLength(0);
  });
});

/** Cambia la fecha de un campo de tipo `date` como lo haría el navegador. */
function fireFecha(campo: HTMLElement, valor: string) {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  proto?.set?.call(campo, valor);
  campo.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('el envío (criterios 1, 20 y 22)', () => {
  it('manda la imagen con los datos en X-Pago-Datos una sola vez aunque se haga doble clic, y ofrece «Verificar ahora»', async () => {
    const api = servidor();
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();
    await llenar(usuario, dialogo);
    await usuario.dblClick(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    const resultado = await screen.findByRole('dialog', { name: 'Comprobante de la solicitud AQ-7F3K9X' });
    expect(within(resultado).getByRole('status')).toHaveTextContent(
      'Comprobante registrado. Queda en Pagos por verificar.',
    );
    expect(within(resultado).getByRole('link', { name: 'Verificar ahora' })).toHaveAttribute('href', '/panel/pagos');
    const enviadas = peticiones(api, RUTA);
    expect(enviadas).toHaveLength(1);
    const cabeceras = enviadas[0]?.headers as Record<string, string>;
    expect(cabeceras['Content-Type']).toBe('image/png');
    expect(JSON.parse(cabeceras['X-Pago-Datos'] ?? '{}')).toEqual({
      claveIdempotencia: expect.stringMatching(UUID) as unknown,
      metodo: 'YAPE',
      numeroOperacion: 'YP-778899',
      monto: '88.00',
      fechaOperacion: '2026-11-24',
    });
    expect(enviadas[0]?.body).toBeInstanceOf(File);
    // Nada de la academia, el estado ni quien registra viaja en los datos (criterio 5).
    expect(Object.keys(JSON.parse(cabeceras['X-Pago-Datos'] ?? '{}') as object).sort()).toEqual([
      'claveIdempotencia',
      'fechaOperacion',
      'metodo',
      'monto',
      'numeroOperacion',
    ]);
  });

  it('con transferencia lleva ese método; vuelve a pedir la lista de solicitudes al terminar', async () => {
    const api = servidor();
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();
    await usuario.selectOptions(within(dialogo).getByLabelText('Método de pago'), 'TRANSFERENCIA');
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    await screen.findByRole('dialog', { name: 'Comprobante de la solicitud AQ-7F3K9X' });
    const cabeceras = peticiones(api, RUTA)[0]?.headers as Record<string, string>;
    expect(JSON.parse(cabeceras['X-Pago-Datos'] ?? '{}')).toMatchObject({ metodo: 'TRANSFERENCIA' });
    await waitFor(() => expect(llamadas(api, 'GET /api/solicitudes?estado=ACTIVAS').length).toBeGreaterThanOrEqual(2));
  });

  it('un reintento tras una falla lleva la misma clave de idempotencia', async () => {
    let intentos = 0;
    const api = servidor({
      extra: {
        [RUTA]: () =>
          ++intentos === 1
            ? error('ERROR_INTERNO', 500)
            : { estado: 200, cuerpo: { pago: pago(), solicitud: EN_REVISION } },
      },
    });
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    await within(dialogo).findByRole('alert');
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    const resultado = await screen.findByRole('dialog', { name: 'Comprobante de la solicitud AQ-7F3K9X' });
    // El 200 es el reintento de la misma clave: se dice que no se registró otra vez.
    expect(within(resultado).getByText(/no se registró otra vez/)).toBeInTheDocument();
    const claves = peticiones(api, RUTA).map(
      (p) =>
        (JSON.parse((p.headers as Record<string, string>)['X-Pago-Datos'] ?? '{}') as { claveIdempotencia: string })
          .claveIdempotencia,
    );
    expect(claves).toHaveLength(2);
    expect(claves[0]).toMatch(UUID);
    expect(claves[1]).toBe(claves[0]);
  });
});

describe('los errores de la API (criterio 20)', () => {
  it('un número de operación ya usado se muestra en su campo y no cierra el diálogo', async () => {
    servidor({ extra: { [RUTA]: () => error('NUMERO_OPERACION_YA_USADO', 409) } });
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    expect(
      await within(dialogo).findByText('Ese número de operación ya se registró. Revisa el número del comprobante.'),
    ).toBeInTheDocument();
    expect(within(dialogo).queryByText(/Comprobante registrado/)).not.toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: /^Registrar/ })).toBeEnabled();
  });

  it('un monto distinto (MONTO_DISTINTO) muestra el total actual en el monto y el siguiente envío lo lleva', async () => {
    let intentos = 0;
    const api = servidor({
      extra: {
        [RUTA]: () =>
          ++intentos === 1
            ? error('MONTO_DISTINTO', 409, { total: '70.00' })
            : { estado: 201, cuerpo: { pago: pago({ monto: '70.00' }), solicitud: EN_REVISION } },
      },
    });
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    expect(await within(dialogo).findByText(/ahora es S\/ 70\.00/)).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Monto pagado (S/)')).toHaveValue('70.00');
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    await screen.findByRole('dialog', { name: 'Comprobante de la solicitud AQ-7F3K9X' });
    const datos = peticiones(api, RUTA).map(
      (p) => JSON.parse((p.headers as Record<string, string>)['X-Pago-Datos'] ?? '{}') as { monto: string },
    );
    expect(datos.map((d) => d.monto)).toEqual(['88.00', '70.00']);
  });

  it('una fecha de la operación rechazada por la API (400) se muestra en su campo', async () => {
    servidor({
      extra: {
        [RUTA]: () =>
          error('SOLICITUD_INVALIDA', 400, {
            errores: [{ campo: 'fechaOperacion', mensaje: 'La fecha de la operación no es válida.' }],
          }),
      },
    });
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    expect(await within(dialogo).findByText('La fecha de la operación no es válida.')).toBeInTheDocument();
  });

  it.each([
    ['SOLICITUD_NO_COBRABLE', { estado: 'VENCIDA' }, /venció la reserva/],
    ['SOLICITUD_NO_COBRABLE', { estado: 'CANCELADA' }, /se canceló/],
    ['SOLICITUD_YA_PAGADA', undefined, /ya está pagada/],
    ['PAGO_EN_VERIFICACION', undefined, /Ya hay un comprobante en revisión/],
    ['SIN_CUPO', undefined, /Ya no hay cupo/],
    ['DNI_DEL_PERSONAL', undefined, /usuario de la academia con el DNI/],
    ['CLAVE_YA_USADA', undefined, /otros datos/],
  ])('%s %j se explica y el diálogo no deja volver a enviar', async (codigo, detalles, texto) => {
    servidor({ extra: { [RUTA]: () => error(codigo, 409, detalles) } });
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(texto);
    expect(within(dialogo).getByRole('button', { name: /^Registrar/ })).toBeDisabled();
    expect(within(dialogo).getByRole('button', { name: 'Cerrar' })).toBeEnabled();
  });

  it('una imagen que la API no acepta (IMAGEN_NO_VALIDA) y una de más de 5 MB (413) se explican', async () => {
    let intentos = 0;
    servidor({
      extra: { [RUTA]: () => (++intentos === 1 ? error('IMAGEN_NO_VALIDA', 400) : error('CARGA_EXCESIVA', 413)) },
    });
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();
    await llenar(usuario, dialogo);
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(/No pudimos usar esa imagen/);
    await usuario.click(within(dialogo).getByRole('button', { name: /^Registrar/ }));
    await waitFor(() => expect(within(dialogo).getByRole('alert')).toHaveTextContent(/pesa más de 5 MB/));
  });
});

// Lote 037b, criterio 6.10 (specs/037-ajustes-inscripcion-y-panel): «Mostrar QR de Yape» en los diálogos de cobro con Yape elegido.
describe('«Mostrar QR de Yape» (037b, criterio 6.10)', () => {
  /** La API simulada más la imagen (`GET /api/qr-yape`), que no es JSON; sin QR, la ruta simulada responde 404. */
  function conQr() {
    const api = servidor();
    const simulado = vi.fn((url: string, opciones?: RequestInit) => {
      if (url !== '/api/qr-yape') return api(url, opciones);
      return Promise.resolve(new Response('png', { status: 200, headers: { 'Content-Type': 'image/png' } }));
    });
    vi.stubGlobal('fetch', simulado);
    return simulado;
  }
  const pedidos = (api: ReturnType<typeof conQr>) => api.mock.calls.filter(([url]) => url === '/api/qr-yape');

  it('pide la imagen una sola vez, la abre grande y Escape cierra solo esa pantalla', async () => {
    const api = conQr();
    mostrar('/panel/solicitudes');
    const { usuario, dialogo } = await abrirRegistro();

    const boton = await within(dialogo).findByRole('button', { name: 'Mostrar QR de Yape' });
    await usuario.click(boton);
    const pantalla = screen.getByRole('dialog', { name: 'QR de Yape' });
    expect(within(pantalla).getByRole('img', { name: 'Código QR de Yape de la academia' })).toBeInTheDocument();
    expect(within(pantalla).getByRole('button', { name: 'Cerrar el QR' })).toHaveFocus();
    await usuario.tab();
    expect(within(pantalla).getByRole('button', { name: 'Cerrar el QR' })).toHaveFocus();

    await usuario.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'QR de Yape' })).not.toBeInTheDocument();
    expect(dialogo).toBeInTheDocument();
    expect(boton).toHaveFocus();

    // Cambiar a transferencia lo quita y volver a Yape no lo pide de nuevo.
    await usuario.selectOptions(within(dialogo).getByLabelText('Método de pago'), 'TRANSFERENCIA');
    expect(within(dialogo).queryByRole('button', { name: 'Mostrar QR de Yape' })).not.toBeInTheDocument();
    await usuario.selectOptions(within(dialogo).getByLabelText('Método de pago'), 'YAPE');
    expect(within(dialogo).getByRole('button', { name: 'Mostrar QR de Yape' })).toBeInTheDocument();
    expect(pedidos(api)).toHaveLength(1);
  });

  it('sin QR (404) no muestra nada, ni un error', async () => {
    const api = servidor();
    mostrar('/panel/solicitudes');
    const { dialogo } = await abrirRegistro();

    await waitFor(() => expect(api.mock.calls.some(([url]) => url === '/api/qr-yape')).toBe(true));
    expect(within(dialogo).queryByRole('button', { name: 'Mostrar QR de Yape' })).not.toBeInTheDocument();
    expect(within(dialogo).queryByRole('alert')).not.toBeInTheDocument();
  });
});
