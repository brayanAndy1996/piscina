// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 4; D-43 punto 10): el seguimiento ya no trae `esProporcional`. Solo cambian los datos simulados.
// Actualizada por la 039b (spec 039-cobro, criterio 18): el seguimiento y la cotización traen `periodo` en lugar de `mes`. Solo cambian los datos simulados.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, simularApi, simularUrlLocal } from '../../pruebas-api';
import { ConfirmacionInscripcion } from '../inscripcion/ConfirmacionInscripcion';

// Spec 023b, criterio 27 (crítico, D-08, D-34 P6): donde se muestra el WhatsApp de la academia (el seguimiento, criterio 28, y la confirmación de la inscripción,
// criterio 29) hay un enlace «Escribir por WhatsApp al {celular}» a `https://wa.me/51{9 dígitos}?text={mensaje}`, con el mensaje en `encodeURIComponent`: «Hola, les
// escribo por la solicitud {código} de {nombre}, por {monto}.», donde {nombre} es `nombres` de la vista de seguimiento y {monto} el total a pagar
// con el formato de la web («S/ 42.00»). Nunca lleva el DNI, el enlace de seguimiento, el token ni datos de salud. Abre en otra pestaña con
// `rel="noopener noreferrer"`. El sistema no envía nada por WhatsApp. La API se simula; la consulta que trae el dato la prueba el backend (criterio 26).
// Actualizada por el lote 037b (specs/037-ajustes-inscripcion-y-panel, cambio 5, criterio 5.3; D-43 P2, P13 y DT-5, aprobados por Bryan el 22/12/2026): cambian el texto del
// botón y el del mensaje, y sin `whatsappComprobantes` se usa el teléfono de la academia solo si es un celular (con un fijo no hay WhatsApp). Lo que el enlace no puede
// llevar (DNI, enlace de seguimiento, token ni datos de salud) se comprueba igual que antes.

const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';
const ENLACE_DE_SEGUIMIENTO = `/a/delfines/solicitud/${TOKEN}`;
const POST_CONSULTA = 'POST /api/a/delfines/solicitudes/consulta';
const WHATSAPP = '955512345';
// 24/11/2026 10:00 en Lima; la solicitud se creó el 20/11.
const AHORA = new Date('2026-11-24T15:00:00.000Z');
const ENLACE = /Escribir por WhatsApp al 955512345/;
/** El teléfono de la academia: un celular (el de siempre) y un fijo. */
const CELULAR_DE_LA_ACADEMIA = '987654321';
const FIJO_DE_LA_ACADEMIA = '(01) 445-5667';

const BASE = {
  codigo: 'AQ-7F3K9X',
  creadaEn: '2026-11-20T15:00:00.000Z',
  nombres: 'Lucía',
  plan: { nombre: 'Plan 3 veces' },
  clases: [{ nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
  periodo: { desde: '2026-11', hasta: '2026-11', cantidad: 1 },
  clasesTotales: 5,
  monto: '88.00',
};
const PENDIENTE = { ...BASE, estado: 'PENDIENTE_PAGO', reservaVenceEn: '2026-11-25T14:00:00.000Z', fotoCargada: true };
const RECHAZADA = {
  ...BASE,
  estado: 'PAGO_RECHAZADO',
  fotoCargada: true,
  rechazo: { motivo: 'La imagen no se lee', rechazadoEn: '2026-11-24T16:00:00.000Z' },
  pagableHasta: '2026-12-01T04:59:59.999Z',
};
const EN_VERIFICACION = {
  ...BASE,
  estado: 'EN_VERIFICACION',
  fotoCargada: true,
  pago: { metodo: 'YAPE', monto: '88.00', fechaOperacion: '2026-11-24', enviadoEn: '2026-11-24T15:00:00.000Z' },
};

const mensajeEsperado = (codigo: string, nombre: string, monto: string) =>
  `Hola, les escribo por la solicitud ${codigo} de ${nombre}, por ${monto}.`;
const hrefEsperado = (mensaje: string, numero = WHATSAPP) =>
  `https://wa.me/51${numero}?text=${encodeURIComponent(mensaje)}`;

function servidor(
  solicitud: Record<string, unknown>,
  datosDePago: Record<string, string> | null,
  telefono: string = CELULAR_DE_LA_ACADEMIA,
) {
  return simularApi({
    'GET /api/a/delfines': () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: 'Academia de Natación Los Delfines', telefono },
    }),
    [POST_CONSULTA]: () => ({
      estado: 200,
      cuerpo: {
        solicitud,
        academia: {
          nombre: 'Academia de Natación Los Delfines',
          telefono,
          ...(datosDePago ? { datosDePago } : {}),
        },
      },
    }),
  });
}

/** Lo que el enlace puede o no llevar: ni el token, ni el enlace de seguimiento, ni la dirección de la página, ni un DNI. */
function sinDatosDeLaPersona(href: string) {
  expect(href).not.toContain(TOKEN);
  expect(href).not.toContain('/a/delfines');
  expect(href).not.toContain('solicitud/');
  expect(decodeURIComponent(href)).not.toContain(TOKEN);
  expect(decodeURIComponent(href)).not.toMatch(/\bDNI\b/i);
  // Los únicos números largos de la dirección son el 51 y el celular de la academia.
  expect(href.replace('https://wa.me/51955512345', '')).not.toMatch(/\d{8,}/);
}

function esDeOtraPestana(enlace: HTMLElement) {
  expect(enlace.getAttribute('target')).toBe('_blank');
  expect((enlace.getAttribute('rel') ?? '').split(/\s+/).filter(Boolean).sort()).toEqual(['noopener', 'noreferrer']);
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

describe('enlace a WhatsApp en el seguimiento (criterio 27)', () => {
  it('PENDIENTE_PAGO: «Escribir por WhatsApp al {celular}» va a wa.me con el 51, el celular y el mensaje exacto, y abre en otra pestaña con noopener noreferrer', async () => {
    servidor(PENDIENTE, { yapeNumero: '987654321', whatsappComprobantes: WHATSAPP });
    mostrar(ENLACE_DE_SEGUIMIENTO);

    const enlace = await screen.findByRole('link', { name: ENLACE });

    expect(enlace.getAttribute('href')).toBe(hrefEsperado(mensajeEsperado('AQ-7F3K9X', 'Lucía', 'S/ 88.00')));
    expect(enlace.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/51[0-9]{9}\?text=/);
    expect(new URL(enlace.getAttribute('href') ?? '').searchParams.get('text')).toBe(
      'Hola, les escribo por la solicitud AQ-7F3K9X de Lucía, por S/ 88.00.',
    );
    esDeOtraPestana(enlace);
    sinDatosDeLaPersona(enlace.getAttribute('href') ?? '');
  });

  it('PAGO_RECHAZADO: también hay enlace, con el mismo mensaje', async () => {
    servidor(RECHAZADA, { whatsappComprobantes: WHATSAPP });
    mostrar(ENLACE_DE_SEGUIMIENTO);

    const enlace = await screen.findByRole('link', { name: ENLACE });

    expect(enlace.getAttribute('href')).toBe(hrefEsperado(mensajeEsperado('AQ-7F3K9X', 'Lucía', 'S/ 88.00')));
    esDeOtraPestana(enlace);
  });

  it('el monto es el total a pagar (con el descuento si lo hay) en el formato de la web, con coma de millares, y el nombre y los signos del mensaje viajan codificados', async () => {
    servidor(
      { ...PENDIENTE, nombres: 'Ana & Luz #1?', codigo: 'AQ-2H4J6R', monto: '1200.00' },
      { whatsappComprobantes: WHATSAPP },
    );
    mostrar(ENLACE_DE_SEGUIMIENTO);

    const enlace = await screen.findByRole('link', { name: ENLACE });
    const href = enlace.getAttribute('href') ?? '';

    expect(href).toBe(hrefEsperado(mensajeEsperado('AQ-2H4J6R', 'Ana & Luz #1?', 'S/ 1,200.00')));
    // Un solo parámetro `text`: ni `&`, ni `#`, ni `?` del nombre quedan sueltos en la dirección.
    const texto = href.slice(href.indexOf('?text=') + '?text='.length);
    expect(texto).not.toMatch(/[&#? ]/);
    expect([...new URL(href).searchParams.keys()]).toEqual(['text']);
    expect(new URL(href).hash).toBe('');
  });

  it('el mensaje usa solo el primer nombre que trae la vista (nombres) y nunca los apellidos', async () => {
    servidor({ ...PENDIENTE, nombres: 'María' }, { whatsappComprobantes: WHATSAPP });
    mostrar(ENLACE_DE_SEGUIMIENTO);

    const enlace = await screen.findByRole('link', { name: ENLACE });
    const mensaje = new URL(enlace.getAttribute('href') ?? '').searchParams.get('text') ?? '';

    expect(mensaje).toBe(mensajeEsperado('AQ-7F3K9X', 'María', 'S/ 88.00'));
    expect(mensaje).not.toMatch(/Mendoza|Salas|apellid/i);
  });

  it('la dirección no lleva el celular de la academia con otro prefijo: el 51 va delante de los 9 dígitos', async () => {
    servidor(PENDIENTE, { whatsappComprobantes: '966698765' });
    mostrar(ENLACE_DE_SEGUIMIENTO);

    const enlace = await screen.findByRole('link', { name: /Escribir por WhatsApp al 966698765/ });

    expect(enlace.getAttribute('href')?.startsWith('https://wa.me/51966698765?text=')).toBe(true);
  });

  it('sin whatsappComprobantes y con un teléfono fijo en la academia no se muestra nada de WhatsApp, aunque haya otros datos de pago; se ofrece llamar (037b, P2)', async () => {
    servidor(PENDIENTE, { yapeNumero: '987654321', yapeTitular: 'Academia Los Delfines SAC' }, FIJO_DE_LA_ACADEMIA);
    const api = mostrar(ENLACE_DE_SEGUIMIENTO);

    await screen.findByRole('region', { name: 'Pagar con Yape o transferencia' });

    expect(screen.queryByRole('link', { name: /WhatsApp/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/WhatsApp/i)).not.toBeInTheDocument();
    expect(document.querySelector('a[href*="wa.me"]')).toBeNull();
    expect(api.container.textContent).toContain(`¿Dudas o ya pagaste? Llama a la academia al ${FIJO_DE_LA_ACADEMIA}.`);
  });

  it('sin whatsappComprobantes y con un celular como teléfono de la academia, el enlace va a ese número, con el mismo mensaje (037b, P2)', async () => {
    servidor(PENDIENTE, { yapeNumero: '987654321' }, CELULAR_DE_LA_ACADEMIA);
    mostrar(ENLACE_DE_SEGUIMIENTO);

    const enlace = await screen.findByRole('link', { name: /Escribir por WhatsApp al 987654321/ });
    const href = enlace.getAttribute('href') ?? '';

    expect(href).toBe(hrefEsperado(mensajeEsperado('AQ-7F3K9X', 'Lucía', 'S/ 88.00'), CELULAR_DE_LA_ACADEMIA));
    esDeOtraPestana(enlace);
    expect(decodeURIComponent(href)).not.toContain(TOKEN);
    expect(decodeURIComponent(href)).not.toMatch(/\bDNI\b|solicitud\/|\/a\/delfines/i);
  });

  it('con el comprobante en revisión no hay enlace, aunque la respuesta traiga el dato', async () => {
    servidor(EN_VERIFICACION, { whatsappComprobantes: WHATSAPP });
    const api = mostrar(ENLACE_DE_SEGUIMIENTO);

    await waitFor(() => expect(api.container.textContent).toContain('AQ-7F3K9X'));

    expect(screen.queryByRole('link', { name: /WhatsApp/i })).not.toBeInTheDocument();
    expect(document.querySelector('a[href*="wa.me"]')).toBeNull();
  });

  it('el sistema no envía nada por WhatsApp: la página solo habla con su propia API y no guarda el número ni el mensaje en el navegador', async () => {
    const api = servidor(PENDIENTE, { whatsappComprobantes: WHATSAPP });
    mostrar(ENLACE_DE_SEGUIMIENTO);
    await screen.findByRole('link', { name: ENLACE });

    for (const [url] of api.mock.calls) {
      expect(String(url).startsWith('/api/')).toBe(true);
      expect(String(url)).not.toMatch(/wa\.me|whatsapp/i);
    }
    expect(JSON.stringify({ ...localStorage })).not.toContain(WHATSAPP);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(WHATSAPP);
  });
});

describe('enlace a WhatsApp en la confirmación de la inscripción (criterios 27 y 29)', () => {
  const SOLICITUD = {
    codigo: 'AQ-7F3K9X',
    token: TOKEN,
    enlace: ENLACE_DE_SEGUIMIENTO,
    estado: 'PENDIENTE_PAGO' as const,
    reservaVenceEn: '2026-11-21T20:30:00.000Z',
    cotizacion: {
      periodo: { desde: '2026-11', hasta: '2026-11', cantidad: 1 },
      fechaInicio: '2026-11-18',
      fechaFin: '2026-11-30',
      clasesRestantes: 5,
      clasesTotales: 5,
      clasesPorMes: 12,
      precioPlan: '210.00',
      monto: '88.00',
    },
  };

  function mostrarConfirmacion() {
    return render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/a/delfines/inscripcion']}>
          <Routes>
            <Route
              path="/a/:nombreCorto/inscripcion"
              element={<ConfirmacionInscripcion solicitud={SOLICITUD} telefono={null} />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('consulta con el token que ya tiene y muestra el mismo enlace: mensaje exacto, otra pestaña, noopener noreferrer, sin token en la dirección', async () => {
    const api = simularApi({
      'GET /api/sesion': () => error('NO_AUTENTICADO', 401),
      [POST_CONSULTA]: () => ({
        estado: 200,
        cuerpo: {
          solicitud: PENDIENTE,
          academia: {
            nombre: 'Academia de Natación Los Delfines',
            telefono: null,
            datosDePago: { yapeNumero: '987654321', whatsappComprobantes: WHATSAPP },
          },
        },
      }),
    });
    mostrarConfirmacion();

    const enlace = await screen.findByRole('link', { name: ENLACE });

    expect(llamadas(api, POST_CONSULTA)).toEqual([{ token: TOKEN }]);
    expect(enlace.getAttribute('href')).toBe(hrefEsperado(mensajeEsperado('AQ-7F3K9X', 'Lucía', 'S/ 88.00')));
    esDeOtraPestana(enlace);
    sinDatosDeLaPersona(enlace.getAttribute('href') ?? '');
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN);
  });

  it('sin WhatsApp en la respuesta, o si la consulta falla, la confirmación se ve como hoy y no hay enlace', async () => {
    simularApi({
      'GET /api/sesion': () => error('NO_AUTENTICADO', 401),
      [POST_CONSULTA]: () => ({
        estado: 200,
        cuerpo: {
          solicitud: PENDIENTE,
          academia: {
            nombre: 'Academia de Natación Los Delfines',
            telefono: null,
            datosDePago: { yapeNumero: '987654321' },
          },
        },
      }),
    });
    const { unmount } = mostrarConfirmacion();
    await waitFor(() => expect(screen.getByText('AQ-7F3K9X')).toBeInTheDocument());
    await new Promise((resolver) => setTimeout(resolver, 50));
    expect(screen.queryByRole('link', { name: /WhatsApp/i })).not.toBeInTheDocument();
    unmount();

    const api = simularApi({
      'GET /api/sesion': () => error('NO_AUTENTICADO', 401),
      [POST_CONSULTA]: () => error('ERROR_INTERNO', 500),
    });
    mostrarConfirmacion();
    await waitFor(() => expect(llamadas(api, POST_CONSULTA)).toHaveLength(1));
    await new Promise((resolver) => setTimeout(resolver, 50));
    expect(screen.getByText('AQ-7F3K9X')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /WhatsApp/i })).not.toBeInTheDocument();
  });
});
