import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { periodoDeMeses } from '@aquagestion/contratos';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ESTILO_BOTON } from '../../componentes/ui';
import { error, simularApi } from '../../pruebas-api';
import { ConfirmacionInscripcion, type EstadoDeLaFoto } from './ConfirmacionInscripcion';

// Spec 021d, criterio 158 (pruebas no protegidas; criterio 137, DT-63): la confirmación de la inscripción. El `IconoResultado` de éxito va arriba, decorativo y fuera
// del `h1`; «Tu código» es una tarjeta destacada con el código en un solo elemento (`font-mono`, `tabular-nums`); y la pantalla no suma ningún `status` ni `alert` nuevo
// (solo los de hoy: la foto y los avisos de copiar).

const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';
const SOLICITUD = {
  codigo: 'AQ-7F3K9X',
  token: TOKEN,
  enlace: `/a/delfines/solicitud/${TOKEN}`,
  estado: 'PENDIENTE_PAGO' as const,
  reservaVenceEn: '2026-11-21T20:30:00.000Z',
  cotizacion: {
    periodo: periodoDeMeses('2026-11'),
    fechaInicio: '2026-11-18',
    fechaFin: '2026-11-30',
    clasesRestantes: 5,
    clasesTotales: 5,
    clasesPorMes: 12,
    precioPlan: '210.00',
    monto: '88.00',
  },
};

function mostrarConfirmacion(foto: EstadoDeLaFoto = null) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/a/delfines/inscripcion']}>
        <Routes>
          <Route
            path="/a/:nombreCorto/inscripcion"
            element={<ConfirmacionInscripcion solicitud={SOLICITUD} telefono="987654321" foto={foto} />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // Un cliente sin sesión: la confirmación pública, sin el enlace de recepción.
  simularApi({ 'GET /api/sesion': () => error('NO_AUTENTICADO', 401) });
});

describe('Confirmación de la inscripción: el check de éxito (criterio 137)', () => {
  it('el `IconoResultado` de éxito es decorativo, no tiene texto y está fuera del `h1`', () => {
    const { container } = mostrarConfirmacion();
    const titulo = screen.getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' });
    expect(titulo.textContent).toBe('Tu solicitud quedó registrada');
    expect(titulo.querySelector('span, svg')).toBeNull();

    const iconos = container.querySelectorAll('span[aria-hidden="true"].animate-pop');
    expect(iconos).toHaveLength(1);
    const icono = iconos[0] as HTMLElement;
    expect(icono.textContent).toBe('');
    expect(titulo.contains(icono)).toBe(false);
    expect(icono.contains(titulo)).toBe(false);
    // El check se dibuja con el trazo animado y es un solo dibujo.
    expect(icono.querySelectorAll('svg')).toHaveLength(1);
    expect(icono.querySelector('.animate-trazo')).not.toBeNull();
    // Va antes del título, arriba.
    expect(icono.compareDocumentPosition(titulo)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('no suma un `img` ni un nombre accesible para el check: el texto del `h1` lleva el significado', () => {
    const { container } = mostrarConfirmacion();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    const icono = container.querySelector('span[aria-hidden="true"].animate-pop') as HTMLElement;
    expect(icono).not.toHaveAttribute('aria-label');
    expect(icono).not.toHaveAttribute('role');
    expect(icono.querySelector('title')).toBeNull();
  });
});

describe('Confirmación de la inscripción: «Tu código» (criterio 137)', () => {
  it('es una tarjeta destacada con el código en un solo elemento, grande, `font-mono` y `tabular-nums`', () => {
    mostrarConfirmacion();
    const tarjeta = screen.getByRole('region', { name: 'Tu código' });
    expect(tarjeta).toHaveClass('destacada');
    const codigo = within(tarjeta).getByText('AQ-7F3K9X', { exact: true });
    expect(codigo.textContent).toBe('AQ-7F3K9X');
    expect(codigo).toHaveClass('font-mono', 'tabular-nums');
    expect(codigo.className).toMatch(/text-(2xl|3xl|4xl)/);
    // El código está una sola vez en toda la pantalla (el enlace lleva el token, no el código).
    expect(screen.getAllByText('AQ-7F3K9X')).toHaveLength(1);
    expect(within(tarjeta).getByRole('button', { name: 'Copiar código' })).toBeInTheDocument();
  });

  it('«Tu enlace» conserva el enlace completo en un solo elemento, «Copiar enlace» y el botón secundario al seguimiento', () => {
    mostrarConfirmacion();
    const tarjeta = screen.getByRole('region', { name: 'Tu enlace' });
    expect(within(tarjeta).getByText(`${window.location.origin}${SOLICITUD.enlace}`)).toHaveClass('break-all');
    expect(within(tarjeta).getByRole('button', { name: 'Copiar enlace' })).toBeInTheDocument();
    const ver = within(tarjeta).getByRole('link', { name: 'Ver el seguimiento de mi solicitud' });
    expect(ver).toHaveAttribute('href', SOLICITUD.enlace);
    expect(ver.className).toBe(ESTILO_BOTON.secundario);
  });

  it('el token aparece solo donde aparecía: en el enlace completo y en el `href` de «Ver el seguimiento», y en ningún atributo `title` ni `aria-label`', () => {
    const { container } = mostrarConfirmacion();
    const conToken = [...container.querySelectorAll('*')].filter((e) =>
      [...e.attributes].some((atributo) => atributo.value.includes(TOKEN)),
    );
    expect(conToken.map((e) => `${e.tagName.toLowerCase()}[href]`)).toEqual(['a[href]']);
    for (const elemento of container.querySelectorAll('[title], [aria-label]')) {
      expect(elemento.getAttribute('title') ?? '').not.toContain(TOKEN);
      expect(elemento.getAttribute('aria-label') ?? '').not.toContain(TOKEN);
    }
    expect(document.title).not.toContain(TOKEN);
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
  });
});

describe('Confirmación de la inscripción: ningún `status` ni `alert` nuevo (criterio 137)', () => {
  // Los de hoy: el `Aviso` de guardar el código es un `status`; la foto suma un `status` (subiendo o cargada) o un `alert` (fallida); copiar suma un `status`.
  const AVISO_DE_GUARDAR = /Guarda tu código y tu enlace\./;

  it('sin foto ni copiado solo está el `status` del aviso de guardar el código y ningún `alert`', () => {
    mostrarConfirmacion(null);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(AVISO_DE_GUARDAR);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });

  it.each([
    ['subiendo', 'Subiendo tu foto…'],
    ['cargada', 'Foto cargada.'],
  ] as const)('con la foto %s suma un solo `status` con «%s» y ningún `alert`', (foto, texto) => {
    mostrarConfirmacion(foto);
    // Lote 037b, criterio 5.1: el estado de la foto va arriba y el aviso de guardar, junto al código.
    const estados = screen.getAllByRole('status');
    expect(estados).toHaveLength(2);
    expect(estados[0]).toHaveTextContent(texto);
    expect(estados[1]).toHaveTextContent(AVISO_DE_GUARDAR);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });

  it('con la foto fallida suma un solo `alert` con el texto de hoy y ningún `status` más', () => {
    mostrarConfirmacion('fallo');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Tu solicitud quedó creada, pero no pudimos subir la foto. Puedes subirla desde el enlace de seguimiento.',
    );
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(AVISO_DE_GUARDAR);
    // La solicitud sí quedó registrada: el check y el código siguen a la vista.
    expect(screen.getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' })).toBeInTheDocument();
    expect(screen.getByText('AQ-7F3K9X')).toBeInTheDocument();
    expect(document.querySelector('span[aria-hidden="true"].animate-pop')).not.toBeNull();
  });

  it('copiar el código suma un solo «Copiado» con `role="status"` y copiar con fallo, «No se pudo copiar…» (los de hoy)', async () => {
    const usuario = userEvent.setup();
    mostrarConfirmacion();
    const escribirTexto = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: escribirTexto }, configurable: true });
    await usuario.click(screen.getByRole('button', { name: 'Copiar código' }));
    const copiado = await screen.findByText('Copiado');
    expect(copiado).toHaveAttribute('role', 'status');
    expect(escribirTexto).toHaveBeenCalledWith('AQ-7F3K9X');
    expect(screen.getAllByRole('status')).toHaveLength(2);

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('no')) },
      configurable: true,
    });
    await usuario.click(screen.getByRole('button', { name: 'Copiar enlace' }));
    const fallo = await screen.findByText('No se pudo copiar. Selecciona el texto y cópialo.');
    expect(fallo).toHaveAttribute('role', 'status');
    expect(screen.getAllByRole('status')).toHaveLength(3);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });
});

describe('Confirmación de la inscripción: lo demás sigue como hoy', () => {
  it('el `Aviso` de guardar el código, el monto y la reserva siguen a la vista y el título es el único `h1`', () => {
    mostrarConfirmacion();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/Guarda tu código y tu enlace\./)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Monto a pagar' })).toBeInTheDocument();
    expect(
      screen.getByText(
        /Tu cupo queda reservado 24 horas o hasta fin de mes, lo que ocurra primero: hasta el 21\/11\/2026 15:30 \(hora de Lima\)/,
      ),
    ).toBeInTheDocument();
  });

  it('un cliente sin sesión no ve el enlace de recepción', async () => {
    mostrarConfirmacion();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Recepción' })).not.toBeInTheDocument());
  });
});
