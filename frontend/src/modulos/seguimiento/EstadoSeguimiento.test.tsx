import { screen, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { mostrar, simularApi, simularUrlLocal } from '../../pruebas-api';
import { ESTILO_BOTON } from '../../componentes/ui';
import { ESTADO_EN_PALABRAS } from '../../lib/estado-solicitud';
import { PRESENTACION_ESTADO } from './presentacion-estado';

// Spec 021d, criterio 158 (pruebas no protegidas; criterios 141 y 144, DT-64 y DT-65): la tarjeta de la solicitud en cada estado. La insignia lleva el color de
// `ESTADO_EN_PALABRAS` y un ícono decorativo dentro, y su texto propio es el del estado; el latido es solo de «Comprobante en revisión»; el borde superior es del color
// del estado; la vista reducida no tiene saludo y empieza por el estado; y el token no aparece en el texto, en los atributos ni en el título.
// Actualizada por el lote 037b (specs/037-ajustes-inscripcion-y-panel, criterio 5.2): el estado va primero y luego el monto, la reserva, el código y el plan.

const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';
const POST_CONSULTA = 'POST /api/a/delfines/solicitudes/consulta';

const BASE = {
  codigo: 'AQ-7F3K9X',
  creadaEn: '2026-11-20T15:00:00.000Z',
  plan: { nombre: 'Plan 3 veces' },
  clases: [{ nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
  periodo: periodoDeMeses('2026-11'),
  clasesTotales: 5,
  monto: '88.00',
};

const SOLICITUDES: Record<string, Record<string, unknown>> = {
  PENDIENTE_PAGO: {
    ...BASE,
    estado: 'PENDIENTE_PAGO',
    nombres: 'Lucía',
    reservaVenceEn: '2026-11-25T14:00:00.000Z',
    fotoCargada: false,
  },
  EN_VERIFICACION: {
    ...BASE,
    estado: 'EN_VERIFICACION',
    nombres: 'Lucía',
    fotoCargada: true,
    pago: { metodo: 'YAPE', monto: '88.00', fechaOperacion: '2026-11-24', enviadoEn: '2026-11-24T15:00:00.000Z' },
  },
  CONFIRMADA: {
    ...BASE,
    estado: 'CONFIRMADA',
    nombres: 'Lucía',
    pago: { metodo: 'EFECTIVO', monto: '88.00', confirmadoEn: '2026-11-24T15:00:00.000Z', numeroTicket: 5 },
  },
  PAGO_RECHAZADO: {
    ...BASE,
    estado: 'PAGO_RECHAZADO',
    nombres: 'Lucía',
    fotoCargada: true,
    rechazo: { motivo: 'La imagen no se lee', rechazadoEn: '2026-11-24T16:00:00.000Z' },
    pagableHasta: '2026-12-01T04:59:59.999Z',
  },
  // La vista reducida: sin nombre, sin foto y sin vencimiento.
  VENCIDA: { ...BASE, estado: 'VENCIDA' },
  CANCELADA: { ...BASE, estado: 'CANCELADA' },
};

const ESTADOS = ['PENDIENTE_PAGO', 'EN_VERIFICACION', 'CONFIRMADA', 'PAGO_RECHAZADO', 'VENCIDA', 'CANCELADA'] as const;

/** El icono que se espera dentro de la insignia de cada estado (el de `lucide`, por su clase) o `null` si no lleva ícono. */
const ICONO_DE: Record<(typeof ESTADOS)[number], string | null> = {
  PENDIENTE_PAGO: 'lucide-clock',
  EN_VERIFICACION: null,
  CONFIRMADA: 'lucide-check',
  PAGO_RECHAZADO: 'lucide-triangle-alert',
  VENCIDA: 'lucide-calendar-x',
  CANCELADA: 'lucide-x',
};

/** El color del borde superior del estado, por su clase (`border-t-<color>`). */
const BORDE_DE: Record<(typeof ESTADOS)[number], string> = {
  PENDIENTE_PAGO: 'border-t-atencion',
  EN_VERIFICACION: 'border-t-informacion',
  CONFIRMADA: 'border-t-exito',
  PAGO_RECHAZADO: 'border-t-atencion',
  VENCIDA: 'border-t-pizarra',
  CANCELADA: 'border-t-pizarra',
};

const CLASE_DE_COLOR: Record<'ambar' | 'gris' | 'verde' | 'azul', string> = {
  ambar: 'bg-atencion-fondo',
  gris: 'bg-hundido',
  verde: 'bg-exito-fondo',
  azul: 'bg-informacion-fondo',
};

function servidor(estado: (typeof ESTADOS)[number]) {
  return simularApi({
    'GET /api/a/delfines': () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: 'Academia de Natación Los Delfines', telefono: '987654321' },
    }),
    [POST_CONSULTA]: () => ({
      estado: 200,
      cuerpo: {
        solicitud: SOLICITUDES[estado],
        academia: { nombre: 'Academia de Natación Los Delfines', telefono: '987654321' },
      },
    }),
  });
}

async function verSolicitud(estado: (typeof ESTADOS)[number]) {
  servidor(estado);
  mostrar(`/a/delfines/solicitud/${TOKEN}`);
  return screen.findByRole('article', { name: 'Tu solicitud' });
}

/** La insignia del estado dentro de la tarjeta: el `span` con el texto propio del estado. */
function insigniaDe(tarjeta: HTMLElement, titulo: string): HTMLElement {
  const candidatos = [...tarjeta.querySelectorAll('span')].filter((span) =>
    [...span.childNodes].some((nodo) => nodo.nodeType === Node.TEXT_NODE && nodo.textContent === titulo),
  );
  expect(candidatos, `la insignia «${titulo}»`).toHaveLength(1);
  return candidatos[0] as HTMLElement;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.title = 'AquaGestión';
  simularUrlLocal();
});

describe('presentacion-estado (criterio 141, DT-64)', () => {
  it('cubre los seis estados y cada uno tiene un borde superior de 4 px', () => {
    expect(Object.keys(PRESENTACION_ESTADO).sort()).toEqual([...ESTADOS].sort());
    for (const estado of ESTADOS) {
      expect(PRESENTACION_ESTADO[estado].borde).toContain('border-t-4');
      expect(PRESENTACION_ESTADO[estado].borde).toContain(BORDE_DE[estado]);
    }
  });

  it('solo «Comprobante en revisión» no lleva ícono (lleva el latido) y los demás sí', () => {
    for (const estado of ESTADOS) {
      expect(PRESENTACION_ESTADO[estado].icono === null, estado).toBe(estado === 'EN_VERIFICACION');
    }
  });

  it('`ESTADO_EN_PALABRAS` no cambia: el texto y el color de cada insignia siguen donde estaban', () => {
    expect(
      Object.fromEntries(
        ESTADOS.map((estado) => [estado, [ESTADO_EN_PALABRAS[estado].titulo, ESTADO_EN_PALABRAS[estado].color]]),
      ),
    ).toEqual({
      PENDIENTE_PAGO: ['Pendiente de pago', 'ambar'],
      EN_VERIFICACION: ['Comprobante en revisión', 'azul'],
      CONFIRMADA: ['Pago confirmado', 'verde'],
      PAGO_RECHAZADO: ['Pago rechazado', 'ambar'],
      VENCIDA: ['Vencida', 'gris'],
      CANCELADA: ['Cancelada', 'gris'],
    });
  });
});

describe('Tarjeta de la solicitud en cada estado (criterio 141)', () => {
  it.each(ESTADOS)(
    '%s: la insignia es un `span` con el texto exacto del estado, el color del estado y el ícono decorativo que le toca',
    async (estado) => {
      const tarjeta = await verSolicitud(estado);
      const { titulo, color } = ESTADO_EN_PALABRAS[estado];
      const insignia = insigniaDe(tarjeta, titulo);
      expect(insignia.tagName).toBe('SPAN');
      expect(insignia).toHaveClass(CLASE_DE_COLOR[color], 'rounded-full');
      // El texto propio de la insignia (sin contar el ícono ni el punto) es exactamente el del estado.
      const textoPropio = [...insignia.childNodes]
        .filter((nodo) => nodo.nodeType === Node.TEXT_NODE)
        .map((nodo) => nodo.textContent)
        .join('');
      expect(textoPropio).toBe(titulo);
      expect(insignia.textContent).toBe(titulo);
      expect(within(tarjeta).getAllByText(titulo)).toHaveLength(1);

      const iconos = insignia.querySelectorAll('svg');
      const esperado = ICONO_DE[estado];
      if (esperado === null) {
        expect(iconos).toHaveLength(0);
      } else {
        expect(iconos).toHaveLength(1);
        expect(iconos[0]).toHaveClass(esperado);
        expect(iconos[0]).toHaveAttribute('aria-hidden', 'true');
      }
    },
  );

  it.each(ESTADOS)('%s: el borde superior de la tarjeta es de 4 px y del color del estado', async (estado) => {
    const tarjeta = await verSolicitud(estado);
    expect(tarjeta.tagName).toBe('ARTICLE');
    expect(tarjeta).toHaveClass('tarjeta', 'border-t-4', BORDE_DE[estado]);
    // Ningún otro color de borde superior.
    for (const otro of new Set(Object.values(BORDE_DE))) {
      if (otro !== BORDE_DE[estado]) expect(tarjeta).not.toHaveClass(otro);
    }
  });

  it.each(ESTADOS)(
    '%s: el latido (el punto que late dentro de la insignia) existe solo en «Comprobante en revisión»',
    async (estado) => {
      const tarjeta = await verSolicitud(estado);
      const latidos = tarjeta.querySelectorAll('.animate-latido');
      expect(latidos).toHaveLength(estado === 'EN_VERIFICACION' ? 1 : 0);
      for (const latido of latidos) {
        expect(latido).toHaveAttribute('aria-hidden', 'true');
        expect(latido.textContent).toBe('');
        expect(insigniaDe(tarjeta, 'Comprobante en revisión').contains(latido)).toBe(true);
      }
      // El resto de los íconos de la tarjeta son decorativos y sin texto.
      for (const decorativo of tarjeta.querySelectorAll('svg')) {
        expect(decorativo).toHaveAttribute('aria-hidden', 'true');
      }
    },
  );

  it('«Hola, {nombre}» solo se muestra con nombre y el código está en un solo elemento `font-mono`', async () => {
    const tarjeta = await verSolicitud('PENDIENTE_PAGO');
    expect(within(tarjeta).getByText('Hola, Lucía')).toBeInTheDocument();
    const codigo = within(tarjeta).getByText('AQ-7F3K9X');
    expect(codigo).toHaveClass('font-mono', 'tabular-nums');
    expect(within(tarjeta).getByText('Código de la solicitud')).toBeInTheDocument();
  });

  it('«Pago confirmado» ofrece «Ingresar con mi DNI» como enlace con el aspecto del botón primario y el mismo `href`', async () => {
    const tarjeta = await verSolicitud('CONFIRMADA');
    const enlace = within(tarjeta).getByRole('link', { name: 'Ingresar con mi DNI' });
    expect(enlace).toHaveAttribute('href', '/a/delfines/ingresar');
    expect(enlace.className).toBe(ESTILO_BOTON.primario);
  });

  it.each(['PENDIENTE_PAGO', 'EN_VERIFICACION', 'PAGO_RECHAZADO', 'VENCIDA', 'CANCELADA'] as const)(
    '%s no ofrece «Ingresar con mi DNI»',
    async (estado) => {
      await verSolicitud(estado);
      expect(screen.queryByRole('link', { name: 'Ingresar con mi DNI' })).not.toBeInTheDocument();
    },
  );

  it('los datos siguen en su `dl` y cada `dt` tiene su `dd`', async () => {
    const tarjeta = await verSolicitud('PENDIENTE_PAGO');
    const dl = tarjeta.querySelector('dl') as HTMLElement;
    expect(dl).not.toBeNull();
    const terminos = [...dl.querySelectorAll('dt')].map((dt) => dt.textContent);
    expect(terminos).toEqual([
      'Monto',
      'Reserva hasta',
      'Código de la solicitud',
      'Plan',
      'Días y horas',
      'Mes',
      'Clases',
    ]);
    expect(dl.querySelectorAll('dd')).toHaveLength(terminos.length);
    expect(dl).toHaveClass('tabular-nums');
  });
});

describe('Vista reducida (criterios 141 y 144)', () => {
  it.each(['VENCIDA', 'CANCELADA'] as const)(
    '%s: sin saludo, con el texto del `article` empezando por el estado y con su borde del estado',
    async (estado) => {
      const tarjeta = await verSolicitud(estado);
      expect(tarjeta.textContent?.startsWith(ESTADO_EN_PALABRAS[estado].titulo)).toBe(true);
      expect(tarjeta.textContent).not.toMatch(/Hola/);
      expect(within(tarjeta).queryByText(/Hola/)).not.toBeInTheDocument();
      expect(tarjeta).toHaveClass('border-t-pizarra');
      // Sin foto ni sección del comprobante: es solo la tarjeta.
      expect(screen.queryByRole('region', { name: /Pagar con Yape/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Foto' })).not.toBeInTheDocument();
    },
  );

  it('con nombre, el saludo va primero y antes del código', async () => {
    const conNombre = await verSolicitud('CONFIRMADA');
    expect(conNombre.textContent?.startsWith('Hola, Lucía')).toBe(true);
  });
});

describe('Vista reducida de la consulta con código y DNI (criterios 139 y 141)', () => {
  it('la consulta de una solicitud cancelada muestra la misma tarjeta: sin saludo, empezando por el estado, con su insignia con ícono y su borde', async () => {
    servidor('CANCELADA');
    const user = userEvent.setup();
    mostrar('/a/delfines/solicitud');
    expect(await screen.findByRole('heading', { level: 1, name: 'Consulta tu solicitud' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Código de la solicitud'), 'AQ-7F3K9X');
    await user.type(screen.getByLabelText('DNI'), '45678912');
    await user.click(screen.getByRole('button', { name: 'Consultar' }));

    const tarjeta = await screen.findByRole('article', { name: 'Tu solicitud' });
    expect(tarjeta.textContent?.startsWith('Cancelada')).toBe(true);
    expect(tarjeta.textContent).not.toMatch(/Hola/);
    expect(tarjeta).toHaveClass('border-t-4', 'border-t-pizarra');
    const insignia = insigniaDe(tarjeta, 'Cancelada');
    expect(insignia.querySelectorAll('svg')).toHaveLength(1);
    expect(insignia.querySelector('svg')).toHaveClass('lucide-x');
    expect(tarjeta.querySelectorAll('.animate-latido')).toHaveLength(0);
  });
});

describe('El token no se ve en la tarjeta (criterio 144)', () => {
  it.each(ESTADOS)(
    '%s: el token no está en el texto, en ningún atributo ni en el título del documento',
    async (estado) => {
      const tarjeta = await verSolicitud(estado);
      // `data-testid="ruta"` es de la prueba (muestra la dirección actual): se deja fuera de lo que mira la página.
      const pagina = document.body.cloneNode(true) as HTMLElement;
      pagina.querySelector('[data-testid="ruta"]')?.remove();
      expect(pagina.textContent).not.toContain(TOKEN);
      expect(tarjeta.textContent).not.toContain(TOKEN);
      const atributos = [...pagina.querySelectorAll('*')].flatMap((e) => [...e.attributes].map((a) => a.value));
      expect(atributos.some((valor) => valor.includes(TOKEN))).toBe(false);
      for (const e of pagina.querySelectorAll('[title], [aria-label]')) {
        expect(e.getAttribute('title') ?? '').not.toContain(TOKEN);
        expect(e.getAttribute('aria-label') ?? '').not.toContain(TOKEN);
      }
      expect(document.title).toBe('Seguimiento de tu solicitud · AquaGestión');
      expect(document.title).not.toContain(TOKEN);
      expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(TOKEN);
      expect(document.cookie).not.toContain(TOKEN);
    },
  );
});
