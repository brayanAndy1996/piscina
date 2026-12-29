import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';
import { carnetDePrueba } from '../carnet/pruebas-carnet';
import { misFotos, RUTA_MIS_FOTOS } from '../multimedia/pruebas-multimedia';

// spec 021c, criterios 94 y 117 (pruebas no protegidas): los accesos «Mi asistencia» y «Mi nivel» del menú del alumno. Solo el Alumno los ve,
// nunca llevan `aria-current`, llevan a `/panel#mi-asistencia` y `/panel#mi-nivel` y, cuando la sección está dibujada, el foco pasa a su
// contenedor (desde `/panel` y desde otra página, cada toque lo repite). La vista de la sección bajo `scroll-padding` se prueba con un
// navegador real en `e2e/pruebas/diseno.spec.ts`. La API se simula.

type Rol = 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO';

const CLASE = { horaInicio: '18:00', horaFin: '19:00' };
const PANEL = {
  hoy: '2026-11-26',
  mesEnCurso: '2026-11',
  alumno: {
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    dni: '45678912',
    nivel: 'BASICO',
    edad: 11,
    estado: 'ALUMNO_ACTIVO',
  },
  mensualidad: {
    estado: 'AL_DIA',
    actual: {
      mes: '2026-11',
      plan: { nombre: 'Plan 12 clases' },
      clases: [{ diaSemana: 2, horaInicio: '18:00', horaFin: '19:00' }],
      clasesUsadas: 5,
      clasesTotales: 12,
      clasesRestantes: 7,
      desde: '2026-11-01',
      hasta: '2026-11-30',
    },
    siguiente: null,
    pagadoHasta: null,
    proximoInicio: null,
  },
  mesesDeAsistencia: ['2026-11'],
};

function servidor(rol: Rol = 'ALUMNO', rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    'GET /api/mi-panel': () => ({ estado: 200, cuerpo: PANEL }),
    'GET /api/mi-panel/asistencias?mes=2026-11': () => ({
      estado: 200,
      cuerpo: { mes: '2026-11', matricula: null, registros: [{ tipo: 'FALTA', fecha: '2026-11-10', clase: CLASE }] },
    }),
    'GET /api/mi-panel/progreso': () => ({
      estado: 200,
      cuerpo: {
        mesEnCurso: '2026-11',
        nivel: 'BASICO',
        estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
        evaluaciones: [],
      },
    }),
    'GET /api/mi-panel/cierres': () => ({ estado: 200, cuerpo: { hoy: '2026-11-26', cierres: [] } }),
    'GET /api/mi-panel/clases-recuperables': () => ({
      estado: 200,
      cuerpo: { hoy: '2026-11-26', claseRecuperables: [] },
    }),
    'GET /api/mi-panel/recuperaciones-agendadas': () => ({
      estado: 200,
      cuerpo: { hoy: '2026-11-26', recuperaciones: [] },
    }),
    [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos({ multimedia: [] }) }),
    'GET /api/mi-carnet': () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    ...rutas,
  });
}

function menuDeOpciones() {
  return screen.getByRole('navigation', { name: 'Opciones' });
}

async function esperarMenu() {
  await screen.findByRole('navigation', { name: 'Menú principal' });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('quién ve los accesos (criterio 94)', () => {
  it('el Alumno ve, en este orden, «Mi carnet», «Mi asistencia» y «Mi nivel», con sus direcciones', async () => {
    servidor();
    mostrar('/panel');
    await esperarMenu();
    const enlaces = within(menuDeOpciones()).getAllByRole('link');
    expect(enlaces.map((e) => e.getAttribute('href'))).toEqual([
      '/panel/mi-carnet',
      '/panel#mi-asistencia',
      '/panel#mi-nivel',
    ]);
    expect(enlaces.map((e) => e.textContent)).toEqual([
      expect.stringContaining('Mi carnet'),
      expect.stringContaining('Mi asistencia'),
      expect.stringContaining('Mi nivel'),
    ]);
    // Los nombres accesibles llevan la «a» y la «n» en minúscula, así que no encajan con /Asistencia/ ni con /Nivel/.
    expect(screen.getByRole('link', { name: 'Mi asistencia' })).toBe(enlaces[1]);
    expect(screen.getByRole('link', { name: 'Mi nivel' })).toBe(enlaces[2]);
    expect(screen.queryByRole('link', { name: /Asistencia/ })).not.toBeInTheDocument();
  });

  it('el texto corto de la barra del celular está contenido en el nombre accesible', async () => {
    servidor();
    mostrar('/panel');
    await esperarMenu();
    const asistencia = screen.getByRole('link', { name: 'Mi asistencia' });
    const nivel = screen.getByRole('link', { name: 'Mi nivel' });
    expect(within(asistencia).getByText('Asistencia', { selector: '[aria-hidden="true"]' })).toBeInTheDocument();
    expect(within(nivel).getByText('Nivel', { selector: '[aria-hidden="true"]' })).toBeInTheDocument();
    expect(asistencia.textContent).toContain('Asistencia');
    expect(nivel.textContent).toContain('Nivel');
  });

  it.each(['ADMIN', 'SECRETARIA', 'ENTRENADOR'] as const)(
    'el rol %s no ve «Mi asistencia» ni «Mi nivel»',
    async (rol) => {
      servidor(rol);
      mostrar('/panel');
      await esperarMenu();
      expect(screen.queryByRole('link', { name: 'Mi asistencia' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Mi nivel' })).not.toBeInTheDocument();
      for (const enlace of within(menuDeOpciones()).getAllByRole('link')) {
        expect(enlace.getAttribute('href')).not.toMatch(/#mi-/);
      }
    },
  );
});

describe('sin estado activo (criterio 94)', () => {
  it('en /panel solo «Inicio» lleva aria-current="page"; ni «Mi asistencia» ni «Mi nivel» ni «Mi carnet» lo llevan', async () => {
    servidor();
    mostrar('/panel');
    await esperarMenu();
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
    for (const enlace of within(menuDeOpciones()).getAllByRole('link')) {
      expect(enlace).not.toHaveAttribute('aria-current');
    }
  });

  it('con el ancla en la dirección (/panel#mi-asistencia) tampoco la llevan y «Inicio» sigue siendo la página actual', async () => {
    servidor();
    mostrar('/panel#mi-asistencia');
    await esperarMenu();
    for (const enlace of within(menuDeOpciones()).getAllByRole('link')) {
      expect(enlace).not.toHaveAttribute('aria-current');
    }
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
  });

  it('en «Mi carnet» lleva aria-current solo su opción', async () => {
    servidor();
    mostrar('/panel/mi-carnet');
    await esperarMenu();
    expect(screen.getByRole('link', { name: 'Mi carnet' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Mi asistencia' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Mi nivel' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current');
  });
});

describe('el foco pasa a la sección (criterios 94 y 117)', () => {
  it('los contenedores de las secciones tienen su id y tabindex -1 y no muestran anillo', async () => {
    servidor();
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mi asistencia' });
    for (const id of ['mi-asistencia', 'mi-nivel']) {
      const contenedor = document.getElementById(id)!;
      expect(contenedor, id).toBeInTheDocument();
      expect(contenedor).toHaveAttribute('tabindex', '-1');
      expect(contenedor).toHaveClass('outline-none');
    }
    expect(document.getElementById('mi-asistencia')).toContainElement(
      screen.getByRole('region', { name: 'Mi asistencia' }),
    );
    expect(document.getElementById('mi-nivel')!.textContent).toContain('Mi progreso');
  });

  it('desde /panel, «Mi asistencia» deja el foco en #mi-asistencia y «Mi nivel» en #mi-nivel', async () => {
    const usuario = userEvent.setup();
    servidor();
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mi asistencia' });
    await usuario.click(screen.getByRole('link', { name: 'Mi asistencia' }));
    await waitFor(() => expect(document.getElementById('mi-asistencia')).toHaveFocus());
    expect(rutaActual()).toBe('/panel');
    await usuario.click(screen.getByRole('link', { name: 'Mi nivel' }));
    await waitFor(() => expect(document.getElementById('mi-nivel')).toHaveFocus());
    expect(document.getElementById('mi-asistencia')).not.toHaveFocus();
  });

  it('cada toque lo repite: si el foco se fue a otra parte, tocar de nuevo vuelve a llevarlo a la sección', async () => {
    const usuario = userEvent.setup();
    servidor();
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mi asistencia' });
    const acceso = screen.getByRole('link', { name: 'Mi asistencia' });
    await usuario.click(acceso);
    await waitFor(() => expect(document.getElementById('mi-asistencia')).toHaveFocus());
    await usuario.click(screen.getByRole('link', { name: 'Mi nivel' }));
    await waitFor(() => expect(document.getElementById('mi-nivel')).toHaveFocus());
    await usuario.click(acceso);
    await waitFor(() => expect(document.getElementById('mi-asistencia')).toHaveFocus());
    // Tocar dos veces seguidas el mismo acceso: se vuelve a llevar a la sección aunque el foco ya la hubiera dejado.
    await usuario.click(screen.getByRole('link', { name: 'Mi nivel' }));
    await waitFor(() => expect(document.getElementById('mi-nivel')).toHaveFocus());
    document.getElementById('mi-nivel')!.blur();
    await usuario.click(screen.getByRole('link', { name: 'Mi nivel' }));
    await waitFor(() => expect(document.getElementById('mi-nivel')).toHaveFocus());
  });

  it('desde /panel/mi-carnet, tocar «Mi asistencia» o «Mi nivel» lleva a /panel y deja el foco en la sección', async () => {
    const usuario = userEvent.setup();
    servidor();
    mostrar('/panel/mi-carnet');
    await screen.findByRole('heading', { level: 1, name: 'Mi carnet' });
    await usuario.click(screen.getByRole('link', { name: 'Mi asistencia' }));
    await waitFor(() => expect(rutaActual()).toBe('/panel'));
    await waitFor(() => expect(document.getElementById('mi-asistencia')).toHaveFocus());

    await usuario.click(screen.getByRole('link', { name: 'Mi carnet' }));
    await screen.findByRole('heading', { level: 1, name: 'Mi carnet' });
    await usuario.click(screen.getByRole('link', { name: 'Mi nivel' }));
    await waitFor(() => expect(rutaActual()).toBe('/panel'));
    await waitFor(() => expect(document.getElementById('mi-nivel')).toHaveFocus());
  });

  it('con la dirección /panel#mi-nivel el foco llega cuando la sección aparece, aunque el panel tarde', async () => {
    let responder: () => void = () => undefined;
    servidor('ALUMNO', {
      'GET /api/mi-panel': () =>
        new Promise((resolver) => {
          responder = () => resolver({ estado: 200, cuerpo: PANEL });
        }),
    });
    mostrar('/panel#mi-nivel');
    await screen.findByText('Cargando tu panel…');
    expect(document.getElementById('mi-nivel')).toBeNull();
    responder();
    await waitFor(() => expect(document.getElementById('mi-nivel')).toHaveFocus());
  });

  it('sin ancla en la dirección, el foco no se mueve a ninguna sección', async () => {
    servidor();
    mostrar('/panel');
    await screen.findByRole('region', { name: 'Mi asistencia' });
    await new Promise((resolver) => setTimeout(resolver, 30));
    expect(document.getElementById('mi-asistencia')).not.toHaveFocus();
    expect(document.getElementById('mi-nivel')).not.toHaveFocus();
  });

  it('con el panel en error (404) no pasa nada: ni foco en una sección ni alerta nueva', async () => {
    const usuario = userEvent.setup();
    servidor('ALUMNO', { 'GET /api/mi-panel': () => error('NO_ENCONTRADO', 404) });
    mostrar('/panel');
    await screen.findByRole('alert');
    await usuario.click(screen.getByRole('link', { name: 'Mi asistencia' }));
    await new Promise((resolver) => setTimeout(resolver, 30));
    expect(document.getElementById('mi-asistencia')).toBeNull();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});
