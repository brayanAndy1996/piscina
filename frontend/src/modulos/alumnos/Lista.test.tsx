import { MutationObserver, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorDeApi } from '../../api/cliente';
import {
  archivoDePrueba,
  error,
  llamadas,
  type Manejador,
  mostrar,
  rutaActual,
  sesionDe,
  simularApi,
  simularUrlLocal,
} from '../../pruebas-api';
import { carnetDePrueba } from '../carnet/pruebas-carnet';
import { ContextoUsuario } from '../sesion/contexto';
import { DialogosDeLaFila } from './DialogosDeLaFila';
import { CLAVE_REGENERAR_QR } from './hooks';
import { CLAVE_SUBIR_FOTO_DEL_PANEL } from '../foto/hooks';

// Spec 025a, criterios 15 a 21 (pruebas no protegidas): la pantalla `/panel/alumnos` con la lista, la búsqueda, los filtros y la página en la dirección, el
// menú «Acciones» de cada fila con sus cinco diálogos y los enlaces a las secciones, y la sesión y los errores. La API se simula: la lista, los estados y el
// orden los decide el servidor.

const quitados = vi.hoisted(() => new Set<string>());

// Para probar «un rol sin REGISTRAR_INSCRIPCION_Y_COBRO» se le quita un permiso a `puede` (la API sigue decidiendo de verdad).
vi.mock('@aquagestion/contratos', async (importarOriginal) => {
  const original = await importarOriginal<typeof import('@aquagestion/contratos')>();
  return {
    ...original,
    puede: (rol: Parameters<typeof original.puede>[0], permiso: Parameters<typeof original.puede>[1]) =>
      !quitados.has(permiso) && original.puede(rol, permiso),
  };
});

const ID_LUCIA = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_MARIO = 'a2222222-2222-4222-8222-222222222222';
const ID_ANA = 'a3333333-3333-4333-8333-333333333333';
const RUTA_LISTA = 'POST /api/alumnos/lista';
const RUTA_CARNET = `GET /api/alumnos/${ID_LUCIA}/carnet`;
const RUTA_FOTO = `PUT /api/alumnos/${ID_LUCIA}/foto`;
const RUTA_QR = `POST /api/alumnos/${ID_LUCIA}/carnet/qr`;
const RUTA_OFERTA = `GET /api/alumnos/${ID_LUCIA}/renovacion`;
const RUTA_HORARIO = `GET /api/alumnos/${ID_LUCIA}/horario`;
const MATRICULA_DIC = 'd2222222-2222-4222-8222-222222222222';
const CLASE_LUN = 'c1111111-1111-4111-8111-111111111111';
const CLASE_VIE = 'c3333333-3333-4333-8333-333333333333';

const LUCIA = {
  id: ID_LUCIA,
  nombres: 'Lucía Fernanda',
  apellidos: 'Prado Quispe',
  estado: 'ALUMNO_ACTIVO',
  nivel: 'INTERMEDIO',
  mensualidad: 'AL_DIA',
  tieneFoto: true,
  pagoPendiente: false,
};
const MARIO = {
  id: ID_MARIO,
  nombres: 'Mario',
  apellidos: 'Rojas Díaz',
  estado: 'ALUMNO_VENCIDO',
  nivel: 'BASICO',
  mensualidad: null,
  tieneFoto: false,
  pagoPendiente: false,
};
const ANA = {
  id: ID_ANA,
  nombres: 'Ana',
  apellidos: 'Soto Vega',
  estado: 'INACTIVO',
  nivel: 'AVANZADO',
  mensualidad: 'POR_VENCER',
  tieneFoto: false,
  pagoPendiente: false,
};

function lista(alumnos: unknown[], extra: Record<string, unknown> = {}) {
  return { mes: '2026-11', pagina: 1, porPagina: 50, total: alumnos.length, clase: null, alumnos, ...extra };
}

function servidor(
  rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO' = 'SECRETARIA',
  rutas: Record<string, Manejador> = {},
  alumnos: unknown[] = [LUCIA, MARIO, ANA],
) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista(alumnos) }),
    ...rutas,
  });
}

function filaDe(nombre: string): HTMLElement {
  const lista = screen.getByRole('list', { name: 'Alumnos encontrados' });
  const fila = within(lista)
    .getAllByRole('listitem')
    .find((candidata) => candidata.textContent?.includes(nombre));
  if (!fila) throw new Error(`No hay fila de ${nombre}`);
  return fila;
}

async function abrirMenu(nombre: string) {
  const usuario = userEvent.setup();
  const fila = filaDe(nombre);
  await usuario.click(within(fila).getByRole('button', { name: /^Acciones de / }));
  return { usuario, fila };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  quitados.clear();
  simularUrlLocal();
});

afterEach(() => {
  quitados.clear();
  vi.useRealTimers();
});

describe('la pantalla reemplaza a «Alumnos y carnets» (criterio 15)', () => {
  it('tiene el título «Alumnos», pide la página 1 sin filtros y dibuja el formulario de búsqueda', async () => {
    const api = servidor();
    mostrar('/panel/alumnos');
    expect(await screen.findByRole('heading', { level: 1, name: 'Alumnos' })).toBeInTheDocument();
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(llamadas(api, RUTA_LISTA)).toEqual([{ pagina: 1 }]);
    const busqueda = screen.getByRole('search');
    expect(within(busqueda).getByLabelText('Buscar por DNI o nombre')).toBeInTheDocument();
    expect(within(busqueda).getByText('Escribe al menos 2 letras o los 8 dígitos del DNI.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Buscar' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Quitar búsqueda' })).not.toBeInTheDocument();
  });

  it('con el menú cerrado, cada fila tiene un solo enlace: el nombre, hacia su ficha, sin el DNI', async () => {
    servidor();
    mostrar('/panel/alumnos');
    const filas = within(await screen.findByRole('list', { name: 'Alumnos encontrados' })).getAllByRole('listitem');
    expect(filas).toHaveLength(3);
    for (const fila of filas) expect(within(fila).getAllByRole('link')).toHaveLength(1);
    const enlace = within(filas[0]!).getByRole('link');
    expect(enlace).toHaveTextContent('Prado Quispe, Lucía Fernanda');
    expect(enlace).toHaveAttribute('href', `/panel/alumnos/${ID_LUCIA}`);
    expect(within(filas[0]!).getByRole('link', { name: 'Prado Quispe, Lucía Fernanda' })).toBe(enlace);
    expect(document.body.textContent).not.toMatch(/\b\d{8}\b/);
  });

  it('la búsqueda se aplica al enviarla, va en el cuerpo y nunca en la dirección; «Quitar búsqueda» la limpia', async () => {
    const api = servidor('SECRETARIA', {
      [RUTA_LISTA]: (cuerpo) => ({
        estado: 200,
        cuerpo: (cuerpo as { texto?: string }).texto ? lista([MARIO]) : lista([LUCIA, MARIO, ANA]),
      }),
    });
    mostrar('/panel/alumnos?estado=ALUMNO_VENCIDO');
    const usuario = userEvent.setup();
    await usuario.type(await screen.findByLabelText('Buscar por DNI o nombre'), '  rojas ');
    // Escribir no busca: solo se busca al enviar.
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(1);
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    await waitFor(() =>
      expect(llamadas(api, RUTA_LISTA)).toContainEqual({ texto: 'rojas', estado: 'ALUMNO_VENCIDO', pagina: 1 }),
    );
    expect(await screen.findByText('1 alumno')).toBeInTheDocument();
    expect(rutaActual()).toBe('/panel/alumnos?estado=ALUMNO_VENCIDO');
    expect(rutaActual()).not.toContain('rojas');

    await usuario.click(screen.getByRole('button', { name: 'Quitar búsqueda' }));
    expect(screen.getByLabelText('Buscar por DNI o nombre')).toHaveValue('');
    await waitFor(() => expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ estado: 'ALUMNO_VENCIDO', pagina: 1 }));
    expect(screen.queryByRole('button', { name: 'Quitar búsqueda' })).not.toBeInTheDocument();
  });

  it('un texto de una sola letra se corrige en el campo, sin llamar a la API; vacío busca sin texto', async () => {
    const api = servidor();
    mostrar('/panel/alumnos');
    const usuario = userEvent.setup();
    await usuario.type(await screen.findByLabelText('Buscar por DNI o nombre'), 'a');
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe al menos 2 letras o los 8 dígitos del DNI.');
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(1);
    await usuario.clear(screen.getByLabelText('Buscar por DNI o nombre'));
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_LISTA).every((cuerpo) => !('texto' in (cuerpo as object)))).toBe(true);
  });

  it('un texto de solo caracteres que no se ven (espacios de ancho cero) se corrige en el campo, sin llamar a la API', async () => {
    const api = servidor();
    mostrar('/panel/alumnos');
    const usuario = userEvent.setup();
    fireEvent.change(await screen.findByLabelText('Buscar por DNI o nombre'), {
      target: { value: '\u200B\u200B\u200B' },
    });
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe al menos 2 letras o los 8 dígitos del DNI.');
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Quitar búsqueda' })).not.toBeInTheDocument();
  });

  it('los filtros y la página de la dirección van en el cuerpo; un valor desconocido se ignora', async () => {
    const api = servidor();
    mostrar('/panel/alumnos?estado=ALUMNO_VENCIDO&nivel=BASICO&mensualidad=POR_VENCER&foto=sin&pagina=2');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(llamadas(api, RUTA_LISTA)).toEqual([
      { estado: 'ALUMNO_VENCIDO', nivel: 'BASICO', mensualidad: 'POR_VENCER', conFoto: false, pagina: 2 },
    ]);
  });

  it.each([
    '?estado=CLIENTE&nivel=INEXISTENTE&mensualidad=XX&foto=quizas&pagina=0',
    '?pagina=-3&estado=&texto=ana',
    '?pagina=1.5&foto=con',
    '?pagina=10001',
  ])('una dirección manipulada (%s) no rompe la pantalla ni lleva lo desconocido a la API', async (consulta) => {
    const api = servidor();
    mostrar(`/panel/alumnos${consulta}`);
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const cuerpo = llamadas(api, RUTA_LISTA)[0] as Record<string, unknown>;
    expect(cuerpo['pagina']).toBe(1);
    expect(Object.keys(cuerpo).every((clave) => ['pagina', 'conFoto'].includes(clave))).toBe(true);
    expect(JSON.stringify(cuerpo)).not.toContain('ana');
  });
});

describe('qué muestra cada fila y el conteo (criterio 16)', () => {
  it('el nombre, el nivel, el estado del alumno, el de la mensualidad y la foto; «Sin mensualidad» en gris', async () => {
    servidor();
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const lucia = filaDe('Prado Quispe');
    expect(lucia).toHaveTextContent('Nivel Intermedio');
    expect(within(lucia).getByText('Activo')).toBeInTheDocument();
    expect(within(lucia).getByText('Al día')).toBeInTheDocument();
    expect(within(lucia).getByText('Con foto')).toBeInTheDocument();
    const mario = filaDe('Rojas Díaz');
    expect(within(mario).getByText('Vencido')).toBeInTheDocument();
    expect(within(mario).getByText('Sin mensualidad')).toBeInTheDocument();
    expect(within(mario).getByText('Foto pendiente')).toBeInTheDocument();
    const ana = filaDe('Soto Vega');
    expect(within(ana).getByText('Inactivo')).toBeInTheDocument();
    expect(within(ana).getByText('Por vencer')).toBeInTheDocument();
    expect(screen.getByText('3 alumnos')).toBeInTheDocument();
  });

  it('«1 alumno» en singular', async () => {
    servidor('SECRETARIA', {}, [LUCIA]);
    mostrar('/panel/alumnos');
    expect(await screen.findByText('1 alumno')).toBeInTheDocument();
  });

  it('sin resultados con búsqueda o filtros dice que no coinciden; sin ningún alumno, que todavía no hay', async () => {
    servidor('SECRETARIA', { [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista([]) }) });
    mostrar('/panel/alumnos?nivel=AVANZADO');
    expect(await screen.findByText('No hay alumnos que coincidan con la búsqueda y los filtros.')).toBeInTheDocument();
    expect(screen.getByText('0 alumnos')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Alumnos encontrados' })).not.toBeInTheDocument();
  });

  it('sin ningún alumno en la academia dice «Todavía no hay alumnos.»', async () => {
    servidor('SECRETARIA', { [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista([]) }) });
    mostrar('/panel/alumnos');
    expect(await screen.findByText('Todavía no hay alumnos.')).toBeInTheDocument();
    expect(screen.queryByText('No hay alumnos que coincidan con la búsqueda y los filtros.')).not.toBeInTheDocument();
  });
});

describe('filtros y páginas en la pantalla (criterio 17)', () => {
  it('los cuatro filtros son selectores con «Todos», se aplican al cambiarlos, quedan en la dirección y vuelven a la página 1', async () => {
    const api = servidor();
    mostrar('/panel/alumnos?pagina=3');
    const usuario = userEvent.setup();
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    for (const etiqueta of ['Estado', 'Nivel', 'Mensualidad', 'Foto']) {
      const selector = screen.getByLabelText(etiqueta);
      expect(selector.tagName).toBe('SELECT');
      expect(within(selector).getByRole('option', { name: 'Todos' })).toBeInTheDocument();
    }
    await usuario.selectOptions(screen.getByLabelText('Estado'), 'Vencido');
    await waitFor(() => expect(rutaActual()).toBe('/panel/alumnos?estado=ALUMNO_VENCIDO'));
    await usuario.selectOptions(screen.getByLabelText('Nivel'), 'Básico');
    await usuario.selectOptions(screen.getByLabelText('Mensualidad'), 'Sin mensualidad');
    await usuario.selectOptions(screen.getByLabelText('Foto'), 'Sin foto');
    await waitFor(() =>
      expect(rutaActual()).toBe(
        '/panel/alumnos?estado=ALUMNO_VENCIDO&nivel=BASICO&mensualidad=SIN_MENSUALIDAD&foto=sin',
      ),
    );
    await waitFor(() =>
      expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({
        estado: 'ALUMNO_VENCIDO',
        nivel: 'BASICO',
        mensualidad: 'SIN_MENSUALIDAD',
        conFoto: false,
        pagina: 1,
      }),
    );
  });

  it('«Quitar filtros» vuelve a «Todos» y deja la búsqueda; solo sale con filtros elegidos', async () => {
    const api = servidor();
    mostrar('/panel/alumnos?nivel=BASICO&pagina=2');
    const usuario = userEvent.setup();
    await usuario.type(await screen.findByLabelText('Buscar por DNI o nombre'), 'rojas');
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    await usuario.click(await screen.findByRole('button', { name: 'Quitar filtros' }));
    await waitFor(() => expect(rutaActual()).toBe('/panel/alumnos'));
    await waitFor(() => expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ texto: 'rojas', pagina: 1 }));
    expect(screen.getByLabelText('Nivel')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Quitar filtros' })).not.toBeInTheDocument();
  });

  it('«Página X de Y» con «Anterior» y «Siguiente», desactivados en los extremos; con una sola página no se muestran', async () => {
    const api = servidor('SECRETARIA', {
      [RUTA_LISTA]: (cuerpo) => {
        const { pagina } = cuerpo as { pagina: number };
        return { estado: 200, cuerpo: lista([LUCIA], { total: 121, pagina }) };
      },
    });
    mostrar('/panel/alumnos');
    const usuario = userEvent.setup();
    expect(await screen.findByText('Página 1 de 3')).toBeInTheDocument();
    expect(screen.getByText('121 alumnos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    await usuario.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText('Página 2 de 3')).toBeInTheDocument();
    expect(rutaActual()).toBe('/panel/alumnos?pagina=2');
    await usuario.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText('Página 3 de 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
    await usuario.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(await screen.findByText('Página 2 de 3')).toBeInTheDocument();
    expect(llamadas(api, RUTA_LISTA).map((cuerpo) => (cuerpo as { pagina: number }).pagina)).toEqual([1, 2, 3, 2]);
  });

  it('con una sola página no hay «Anterior» ni «Siguiente»', async () => {
    servidor();
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(screen.queryByRole('button', { name: 'Siguiente' })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Página \d+ de \d+$/)).not.toBeInTheDocument();
  });

  it('una página más allá de la última vuelve a la última que existe', async () => {
    const api = servidor('SECRETARIA', {
      [RUTA_LISTA]: (cuerpo) => {
        const { pagina } = cuerpo as { pagina: number };
        return {
          estado: 200,
          cuerpo: pagina > 2 ? lista([], { total: 70, pagina }) : lista([LUCIA], { total: 70, pagina }),
        };
      },
    });
    mostrar('/panel/alumnos?pagina=9');
    expect(await screen.findByText('Página 2 de 2')).toBeInTheDocument();
    expect(rutaActual()).toBe('/panel/alumnos?pagina=2');
    expect(llamadas(api, RUTA_LISTA).map((cuerpo) => (cuerpo as { pagina: number }).pagina)).toEqual([9, 2]);
  });

  it('mientras llega la página nueva se sigue viendo la anterior con un aviso de carga', async () => {
    let soltar: () => void = () => undefined;
    const retenida = new Promise<void>((resolver) => {
      soltar = resolver;
    });
    servidor('SECRETARIA', {
      [RUTA_LISTA]: async (cuerpo) => {
        const { nivel } = cuerpo as { nivel?: string };
        if (nivel === 'BASICO') {
          await retenida;
          return { estado: 200, cuerpo: lista([MARIO]) };
        }
        return { estado: 200, cuerpo: lista([LUCIA, MARIO]) };
      },
    });
    mostrar('/panel/alumnos');
    const usuario = userEvent.setup();
    await screen.findByText('2 alumnos');
    await usuario.selectOptions(screen.getByLabelText('Nivel'), 'Básico');
    expect(await screen.findByText('Actualizando…')).toBeInTheDocument();
    expect(filaDe('Prado Quispe')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Alumnos encontrados' }).parentElement).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await act(() => {
      soltar();
      return Promise.resolve();
    });
    expect(await screen.findByText('1 alumno')).toBeInTheDocument();
    expect(screen.queryByText('Actualizando…')).not.toBeInTheDocument();
    expect(screen.queryByText(/Prado Quispe/)).not.toBeInTheDocument();
  });

  it('un error de red al volver a pedir no borra la lista: avisa y permite volver a intentar', async () => {
    let falla = false;
    const api = servidor('SECRETARIA', {
      [RUTA_LISTA]: () => (falla ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: lista([LUCIA, MARIO]) }),
    });
    mostrar('/panel/alumnos');
    const usuario = userEvent.setup();
    await screen.findByText('2 alumnos');
    falla = true;
    await usuario.selectOptions(screen.getByLabelText('Foto'), 'Con foto');
    expect(
      await screen.findByText('No pudimos actualizar la lista. Lo que ves puede estar desactualizado.'),
    ).toBeInTheDocument();
    expect(filaDe('Prado Quispe')).toBeInTheDocument();
    falla = false;
    await usuario.click(screen.getByRole('button', { name: 'Volver a intentar' }));
    await waitFor(() =>
      expect(
        screen.queryByText('No pudimos actualizar la lista. Lo que ves puede estar desactualizado.'),
      ).not.toBeInTheDocument(),
    );
    expect(llamadas(api, RUTA_LISTA).length).toBeGreaterThanOrEqual(3);
  });
});

describe('menú «Acciones» por fila (criterio 18)', () => {
  const TODAS = [
    'Ver carnet',
    'Cambiar foto',
    'Renovar',
    'Cambiar horario',
    'Cambiar nivel',
    'Regenerar QR',
    'Ficha',
    'Progreso',
    'Mensualidad',
    'Uso de imagen',
    'Fotos',
    'Clases recuperables',
    'Asistencia',
  ];

  it('el botón se llama «Acciones de {nombres} {apellidos}», con `aria-haspopup` y `aria-expanded`', async () => {
    servidor();
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const boton = within(filaDe('Prado Quispe')).getByRole('button', {
      name: 'Acciones de Lucía Fernanda Prado Quispe',
    });
    expect(boton).toHaveTextContent('Acciones');
    expect(boton).toHaveAttribute('aria-haspopup', 'menu');
    expect(boton).toHaveAttribute('aria-expanded', 'false');
  });

  it('el administrador ve todas las opciones en su orden; los enlaces llevan a su sección de la ficha', async () => {
    servidor('ADMIN');
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { fila } = await abrirMenu('Prado Quispe');
    const opciones = within(fila).getAllByRole('menuitem');
    expect(opciones.map((opcion) => opcion.textContent)).toEqual(TODAS);
    expect(within(fila).getByRole('menuitem', { name: 'Ficha' })).toHaveAttribute(
      'href',
      `/panel/alumnos/${ID_LUCIA}#ficha`,
    );
    expect(within(fila).getByRole('menuitem', { name: 'Clases recuperables' })).toHaveAttribute(
      'href',
      `/panel/alumnos/${ID_LUCIA}#clases-recuperables`,
    );
    expect(within(fila).getByRole('menuitem', { name: 'Uso de imagen' })).toHaveAttribute(
      'href',
      `/panel/alumnos/${ID_LUCIA}#uso-de-imagen`,
    );
  });

  it('la secretaria no ve «Fotos» (solo el administrador); «Agregar foto» o «Cambiar foto» según la foto; un inactivo no ve «Renovar»', async () => {
    servidor('SECRETARIA');
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    let { usuario, fila } = await abrirMenu('Prado Quispe');
    let textos = within(fila)
      .getAllByRole('menuitem')
      .map((opcion) => opcion.textContent);
    expect(textos).toEqual(TODAS.filter((texto) => texto !== 'Fotos'));
    await usuario.keyboard('{Escape}');

    ({ usuario, fila } = await abrirMenu('Rojas Díaz'));
    textos = within(fila)
      .getAllByRole('menuitem')
      .map((opcion) => opcion.textContent);
    expect(textos).toContain('Agregar foto');
    expect(textos).not.toContain('Cambiar foto');
    await usuario.keyboard('{Escape}');

    ({ fila } = await abrirMenu('Soto Vega'));
    textos = within(fila)
      .getAllByRole('menuitem')
      .map((opcion) => opcion.textContent);
    expect(textos).not.toContain('Renovar');
    expect(textos).toContain('Regenerar QR');
  });

  it('con un rol sin REGISTRAR_INSCRIPCION_Y_COBRO no salen foto, renovar, regenerar ni sus secciones', async () => {
    quitados.add('REGISTRAR_INSCRIPCION_Y_COBRO');
    servidor('SECRETARIA');
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { fila } = await abrirMenu('Prado Quispe');
    const textos = within(fila)
      .getAllByRole('menuitem')
      .map((opcion) => opcion.textContent);
    expect(textos).toEqual([
      'Ver carnet',
      'Cambiar horario',
      'Cambiar nivel',
      'Ficha',
      'Progreso',
      'Clases recuperables',
      'Asistencia',
    ]);
  });

  it('sin MODIFICAR_HORARIO_ALUMNO, AGENDAR_RECUPERACION ni VER_REPORTES_ASISTENCIA tampoco salen esas opciones', async () => {
    quitados.add('MODIFICAR_HORARIO_ALUMNO');
    quitados.add('AGENDAR_RECUPERACION');
    servidor('ADMIN');
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { fila } = await abrirMenu('Prado Quispe');
    const textos = within(fila)
      .getAllByRole('menuitem')
      .map((opcion) => opcion.textContent);
    expect(textos).not.toContain('Cambiar horario');
    expect(textos).not.toContain('Cambiar nivel');
    expect(textos).not.toContain('Clases recuperables');
    expect(textos).toContain('Asistencia');
  });

  it('se usa con el teclado: Escape devuelve el foco al botón y un clic fuera lo cierra', async () => {
    servidor();
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { usuario, fila } = await abrirMenu('Prado Quispe');
    const boton = within(fila).getByRole('button', { name: /^Acciones de / });
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    expect(within(fila).getAllByRole('menuitem')[0]).toHaveFocus();
    await usuario.keyboard('{ArrowDown}{ArrowDown}{Escape}');
    expect(boton).toHaveFocus();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await usuario.click(boton);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await usuario.click(screen.getByRole('heading', { level: 1, name: 'Alumnos' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('los diálogos (criterio 19)', () => {
  function listaMas(rutas: Record<string, Manejador> = {}, rol: 'ADMIN' | 'SECRETARIA' = 'SECRETARIA') {
    let alumnos = [LUCIA, MARIO];
    const api = servidor(
      rol,
      {
        [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista(alumnos) }),
        ...rutas,
      },
      alumnos,
    );
    return {
      api,
      cambiarLista: (nuevos: unknown[]) => {
        alumnos = nuevos as typeof alumnos;
      },
    };
  }

  it('«Ver carnet» abre el carnet con «Descargar PDF», lo pide al abrir y devuelve el foco al botón «Acciones» al cerrar', async () => {
    const { api } = listaMas({ [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }) });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(llamadas(api, RUTA_CARNET)).toHaveLength(0);
    const { usuario, fila } = await abrirMenu('Prado Quispe');
    await usuario.click(within(fila).getByRole('menuitem', { name: 'Ver carnet' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Carnet del alumno' });
    expect(await within(dialogo).findByRole('img', { name: 'Código QR del carnet' })).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Descargar PDF' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_CARNET)).toHaveLength(1);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(filaDe('Prado Quispe')).getByRole('button', { name: /^Acciones de / })).toHaveFocus();
  });

  it('«Agregar foto» abre el diálogo de la foto; al guardarla la lista se vuelve a pedir y se avisa', async () => {
    let conFoto = false;
    const { api } = listaMas({
      [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista([{ ...LUCIA, tieneFoto: conFoto }]) }),
      [RUTA_FOTO]: () => {
        conFoto = true;
        return { estado: 204 };
      },
    });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const usuario = userEvent.setup();
    expect(within(filaDe('Prado Quispe')).getByText('Foto pendiente')).toBeInTheDocument();
    await usuario.click(within(filaDe('Prado Quispe')).getByRole('button', { name: /^Acciones de / }));
    await usuario.click(screen.getByRole('menuitem', { name: 'Agregar foto' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Agregar foto' });
    await usuario.upload(within(dialogo).getByLabelText('Elegir una foto'), archivoDePrueba('lucia.png', 'image/png'));
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar foto' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, RUTA_FOTO)).toHaveLength(1);
    expect(await screen.findByText('Se guardó la foto de Lucía Fernanda Prado Quispe.')).toHaveAttribute(
      'role',
      'status',
    );
    await waitFor(() => expect(within(filaDe('Prado Quispe')).getByText('Con foto')).toBeInTheDocument());
    expect(within(filaDe('Prado Quispe')).getByRole('button', { name: /^Acciones de / })).toHaveFocus();
  });

  it('«Renovar» pide la oferta al abrir; si no hay meses para renovar, lo dice', async () => {
    const { api } = listaMas({
      [RUTA_OFERTA]: () => ({
        estado: 200,
        cuerpo: {
          alumno: {
            id: ID_LUCIA,
            nombres: 'Lucía Fernanda',
            apellidos: 'Prado Quispe',
            nivel: 'INTERMEDIO',
            estado: 'ALUMNO_ACTIVO',
          },
          mesesPermitidos: [],
          mes: '2026-11',
          ventana: { desde: '2026-11-26', hasta: '2026-11-30' },
          mensualidadActual: null,
          planes: [],
          clases: [],
        },
      }),
    });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(llamadas(api, RUTA_OFERTA)).toHaveLength(0);
    const { usuario, fila } = await abrirMenu('Prado Quispe');
    await usuario.click(within(fila).getByRole('menuitem', { name: 'Renovar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Renovar la mensualidad' });
    expect(await within(dialogo).findByText('No hay meses para renovar ahora.')).toBeInTheDocument();
    await usuario.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(filaDe('Prado Quispe')).getByRole('button', { name: /^Acciones de / })).toHaveFocus();
  });

  it('«Renovar» con meses por renovar abre el diálogo de renovación con su oferta', async () => {
    listaMas({
      [RUTA_OFERTA]: () => ({
        estado: 200,
        cuerpo: {
          alumno: {
            id: ID_LUCIA,
            nombres: 'Lucía Fernanda',
            apellidos: 'Prado Quispe',
            nivel: 'INTERMEDIO',
            estado: 'ALUMNO_ACTIVO',
          },
          mesesPermitidos: ['2026-11'],
          mes: '2026-11',
          ventana: { desde: '2026-11-26', hasta: '2026-11-30' },
          mensualidadActual: null,
          planes: [],
          clases: [],
        },
      }),
      [`${RUTA_OFERTA}?mes=2026-11`]: () => ({
        estado: 200,
        cuerpo: {
          alumno: {
            id: ID_LUCIA,
            nombres: 'Lucía Fernanda',
            apellidos: 'Prado Quispe',
            nivel: 'INTERMEDIO',
            estado: 'ALUMNO_ACTIVO',
          },
          mesesPermitidos: ['2026-11'],
          mes: '2026-11',
          ventana: { desde: '2026-11-26', hasta: '2026-11-30' },
          mensualidadActual: null,
          planes: [],
          clases: [],
        },
      }),
    });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { usuario, fila } = await abrirMenu('Prado Quispe');
    await usuario.click(within(fila).getByRole('menuitem', { name: 'Renovar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Renovar la mensualidad' });
    expect(await within(dialogo).findByLabelText('Mes a renovar')).toBeInTheDocument();
  });

  function horario() {
    return {
      alumno: { id: ID_LUCIA, nivel: 'INTERMEDIO' },
      matriculas: [
        {
          id: MATRICULA_DIC,
          mes: '2026-12',
          estado: 'VIGENTE',
          plan: {
            id: 'b2222222-2222-4222-8222-222222222222',
            nombre: 'Plan 1 vez',
            vecesPorSemana: 1,
            diasPermitidos: [1, 5],
            franjasPermitidas: ['18:00'],
          },
          clases: [{ id: CLASE_LUN, diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
          clasesTotales: 4,
          clasesUsadas: 0,
          clasesDelPlan: [
            {
              id: CLASE_LUN,
              nivel: 'INTERMEDIO',
              diaSemana: 1,
              horaInicio: '18:00',
              horaFin: '19:00',
              cuposRestantes: 2,
              conPrioridad: false,
            },
            {
              id: CLASE_VIE,
              nivel: 'INTERMEDIO',
              diaSemana: 5,
              horaInicio: '18:00',
              horaFin: '19:00',
              cuposRestantes: 5,
              conPrioridad: false,
            },
          ],
        },
      ],
    };
  }

  it('«Cambiar horario» lista las matrículas con «Cambiar horario de {mes}», que abre el diálogo de cambio (no uno dentro de otro)', async () => {
    const { api } = listaMas({ [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: horario() }) });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(llamadas(api, RUTA_HORARIO)).toHaveLength(0);
    const { usuario, fila } = await abrirMenu('Prado Quispe');
    await usuario.click(within(fila).getByRole('menuitem', { name: 'Cambiar horario' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cambiar horario' });
    const boton = await within(dialogo).findByRole('button', { name: 'Cambiar horario de diciembre de 2026' });
    await usuario.click(boton);
    // Un solo diálogo a la vez: el de la lista se reemplaza por el del cambio.
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    const cambio = await screen.findByRole('dialog', { name: 'Cambiar horario' });
    expect(within(cambio).getByLabelText('Motivo')).toBeInTheDocument();
    await usuario.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(filaDe('Prado Quispe')).getByRole('button', { name: /^Acciones de / })).toHaveFocus();
  });

  it('«Cambiar nivel» muestra el resultado aunque la lista ya no traiga la fila (filtro por nivel); pide la lista al cerrar y avisa', async () => {
    const OPCIONES = `GET /api/alumnos/${ID_LUCIA}/cambio-de-nivel?nivel=AVANZADO`;
    const CAMBIO = `POST /api/alumnos/${ID_LUCIA}/cambio-de-nivel`;
    const { api, cambiarLista } = listaMas({
      [OPCIONES]: () => ({
        estado: 200,
        cuerpo: {
          alumno: { id: ID_LUCIA, nivel: 'INTERMEDIO' },
          nivel: 'AVANZADO',
          recomendacionPendiente: null,
          matriculas: [],
        },
      }),
      [CAMBIO]: () => {
        // Con un filtro por nivel, el alumno ya no sale en la lista.
        cambiarLista([MARIO]);
        return { estado: 200, cuerpo: { alumno: { id: ID_LUCIA, nivel: 'AVANZADO' }, matricula: null } };
      },
    });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { usuario, fila } = await abrirMenu('Prado Quispe');
    await usuario.click(within(fila).getByRole('menuitem', { name: 'Cambiar nivel' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cambiar nivel' });
    await usuario.selectOptions(within(dialogo).getByLabelText('Nivel nuevo'), 'AVANZADO');
    await within(dialogo).findByRole('region', { name: 'Clases del nivel nuevo' });
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Aprobó la evaluación');
    const antes = llamadas(api, RUTA_LISTA).length;
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar nivel' }));
    const resultado = await screen.findByRole('dialog', { name: 'Nivel cambiado' });
    expect(resultado).toHaveTextContent('de Intermedio a Avanzado');
    // La lista no se volvió a pedir mientras el resultado estaba a la vista.
    await new Promise((alcanzar) => setTimeout(alcanzar, 50));
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(antes);
    expect(screen.getByRole('dialog', { name: 'Nivel cambiado' })).toBeInTheDocument();
    await usuario.click(within(resultado).getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(llamadas(api, RUTA_LISTA).length).toBeGreaterThan(antes));
    expect(screen.getByText('Se cambió el nivel de Lucía Fernanda Prado Quispe a Avanzado.')).toBeInTheDocument();
  });

  it('«Cambiar horario» sin matrículas lo dice', async () => {
    listaMas({
      [RUTA_HORARIO]: () => ({
        estado: 200,
        cuerpo: { alumno: { id: ID_LUCIA, nivel: 'INTERMEDIO' }, matriculas: [] },
      }),
    });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { usuario, fila } = await abrirMenu('Prado Quispe');
    await usuario.click(within(fila).getByRole('menuitem', { name: 'Cambiar horario' }));
    expect(
      await screen.findByText('Este alumno no tiene una mensualidad cuyo horario se pueda cambiar.'),
    ).toBeInTheDocument();
  });

  it('cambiar el horario guarda, muestra el resultado del diálogo y al cerrarlo vuelve a pedir la lista con el aviso', async () => {
    let cambios = 0;
    const { api } = listaMas({
      [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: horario() }),
      [`POST /api/matriculas/${MATRICULA_DIC}/horario`]: () => {
        cambios += 1;
        return {
          estado: 200,
          cuerpo: {
            matricula: {
              id: MATRICULA_DIC,
              mes: '2026-12',
              clases: [{ id: CLASE_VIE, diaSemana: 5, horaInicio: '18:00', horaFin: '19:00' }],
              clasesTotales: 4,
              clasesUsadas: 0,
              ocurrenciasRestantes: 4,
            },
          },
        };
      },
    });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { usuario, fila } = await abrirMenu('Prado Quispe');
    await usuario.click(within(fila).getByRole('menuitem', { name: 'Cambiar horario' }));
    await usuario.click(await screen.findByRole('button', { name: 'Cambiar horario de diciembre de 2026' }));
    const cambio = await screen.findByRole('dialog', { name: 'Cambiar horario' });
    // Ya estaba marcada la del lunes: se pasa al viernes.
    const casillas = within(cambio).getAllByRole('checkbox');
    const viernes = casillas[casillas.length - 1]!;
    if ((casillas[0] as HTMLInputElement).checked) await usuario.click(casillas[0]!);
    await usuario.click(viernes);
    await usuario.type(within(cambio).getByLabelText('Motivo'), 'Cambió de turno');
    const antes = llamadas(api, RUTA_LISTA).length;
    await usuario.click(within(cambio).getByRole('button', { name: 'Cambiar horario' }));
    const resultado = await screen.findByRole('dialog', { name: 'Horario cambiado' });
    expect(cambios).toBe(1);
    // Con el resultado a la vista todavía no se vuelve a pedir la lista: el alumno podría salir del filtro y el diálogo desaparecer.
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(antes);
    await usuario.click(within(resultado).getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Se cambió el horario de Lucía Fernanda Prado Quispe.')).toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, RUTA_LISTA).length).toBeGreaterThan(antes));
  });

  it('«Regenerar QR» abre su diálogo y al regenerar vuelve a pedir la lista y avisa', async () => {
    const { api } = listaMas({
      [RUTA_QR]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
      [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { usuario, fila } = await abrirMenu('Prado Quispe');
    await usuario.click(within(fila).getByRole('menuitem', { name: 'Regenerar QR' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Regenerar el QR' });
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Perdió el carnet');
    const antes = llamadas(api, RUTA_LISTA).length;
    await usuario.click(within(dialogo).getByRole('button', { name: 'Regenerar el QR' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(llamadas(api, RUTA_QR)).toHaveLength(1);
    expect(screen.getByText(/Se generó un QR nuevo para Lucía Fernanda Prado Quispe/)).toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, RUTA_LISTA).length).toBeGreaterThan(antes));
    expect(within(filaDe('Prado Quispe')).getByRole('button', { name: /^Acciones de / })).toHaveFocus();
  });

  it.each([
    ['Ver carnet', RUTA_CARNET],
    ['Renovar', RUTA_OFERTA],
    ['Cambiar horario', RUTA_HORARIO],
  ])(
    'un 404 del alumno en «%s» dice que ya no está disponible, cierra el diálogo y vuelve a pedir la lista',
    async (opcion, ruta) => {
      const { api } = listaMas({ [ruta]: () => error('NO_ENCONTRADO', 404) });
      mostrar('/panel/alumnos');
      await screen.findByRole('list', { name: 'Alumnos encontrados' });
      const { usuario, fila } = await abrirMenu('Prado Quispe');
      const antes = llamadas(api, RUTA_LISTA).length;
      await usuario.click(within(fila).getByRole('menuitem', { name: opcion }));
      expect(await screen.findByText('Este alumno ya no está disponible.')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await waitFor(() => expect(llamadas(api, RUTA_LISTA).length).toBeGreaterThan(antes));
    },
  );

  it('un 404 al guardar la foto también dice que el alumno ya no está disponible', async () => {
    const { api } = listaMas({ [RUTA_FOTO]: () => error('NO_ENCONTRADO', 404) });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { usuario, fila } = await abrirMenu('Rojas Díaz');
    await usuario.click(within(fila).getByRole('menuitem', { name: 'Agregar foto' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Agregar foto' });
    await usuario.upload(within(dialogo).getByLabelText('Elegir una foto'), archivoDePrueba('mario.png', 'image/png'));
    const antes = llamadas(api, RUTA_LISTA).length;
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar foto' }));
    expect(await screen.findByText('Este alumno ya no está disponible.')).toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, RUTA_LISTA).length).toBeGreaterThan(antes));
  });
});

describe('enlaces a las secciones de la ficha (criterio 20)', () => {
  let desplazar = vi.fn();
  beforeEach(() => {
    desplazar = vi.fn();
    Element.prototype.scrollIntoView = desplazar;
  });

  it('las secciones tienen un `id` estable y el `#` lleva a la sección y enfoca su título (con `tabindex="-1"`)', async () => {
    servidor('ADMIN', { [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }) });
    mostrar(`/panel/alumnos/${ID_LUCIA}#asistencia`);
    const titulo = await screen.findByRole('heading', { level: 2, name: 'Asistencia' });
    await waitFor(() => expect(titulo).toHaveFocus());
    expect(titulo).toHaveAttribute('tabindex', '-1');
    expect(document.getElementById('asistencia')).toContainElement(titulo);
    expect(desplazar).toHaveBeenCalled();
    for (const id of [
      'ficha',
      'progreso',
      'mensualidad',
      'uso-de-imagen',
      'fotos',
      'clases-recuperables',
      'asistencia',
    ]) {
      expect(document.getElementById(id), id).not.toBeNull();
    }
  });

  it('un `#` que no es una sección no mueve nada', async () => {
    servidor('ADMIN', { [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }) });
    mostrar(`/panel/alumnos/${ID_LUCIA}#otra-cosa`);
    await screen.findByRole('heading', { level: 2, name: 'Asistencia' });
    expect(desplazar).not.toHaveBeenCalled();
  });

  it('el enlace «← Volver a la lista de alumnos» vuelve con los filtros que tenía la lista', async () => {
    servidor('SECRETARIA', { [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }) });
    mostrar('/panel/alumnos?nivel=INTERMEDIO');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('link', { name: 'Prado Quispe, Lucía Fernanda' }));
    await screen.findByRole('article', { name: 'Carnet de Lucía Fernanda Prado Quispe' });
    expect(rutaActual()).toBe(`/panel/alumnos/${ID_LUCIA}`);
    await usuario.click(screen.getByRole('link', { name: '← Volver a la lista de alumnos' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Alumnos' })).toBeInTheDocument();
    expect(rutaActual()).toBe('/panel/alumnos?nivel=INTERMEDIO');
    expect(screen.getByLabelText('Nivel')).toHaveValue('INTERMEDIO');
  });

  it('desde el menú, la sección se abre en la ficha con su `#`', async () => {
    servidor('ADMIN', { [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }) });
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const { usuario, fila } = await abrirMenu('Prado Quispe');
    await usuario.click(within(fila).getByRole('menuitem', { name: 'Asistencia' }));
    const titulo = await screen.findByRole('heading', { level: 2, name: 'Asistencia' });
    expect(rutaActual()).toBe(`/panel/alumnos/${ID_LUCIA}`);
    await waitFor(() => expect(titulo).toHaveFocus());
  });
});

describe('sesión y errores (criterio 21)', () => {
  it('un 401 en la lista lleva al ingreso como el resto del panel', async () => {
    let sesion = true;
    simularApi({
      'GET /api/sesion': () =>
        sesion ? { estado: 200, cuerpo: sesionDe('SECRETARIA') } : error('NO_AUTENTICADO', 401),
      [RUTA_LISTA]: () => {
        sesion = false;
        return error('NO_AUTENTICADO', 401);
      },
      'GET /api/mi-academia': () => ({
        estado: 200,
        cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
      }),
    });
    mostrar('/panel/alumnos');
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Alumnos' })).not.toBeInTheDocument());
    expect(screen.queryByRole('list', { name: 'Alumnos encontrados' })).not.toBeInTheDocument();
  });

  it('un 403 muestra «No tienes permiso para ver la lista de alumnos.»', async () => {
    servidor('SECRETARIA', { [RUTA_LISTA]: () => error('SIN_PERMISO', 403) });
    mostrar('/panel/alumnos');
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para ver la lista de alumnos.');
    expect(screen.queryByRole('list', { name: 'Alumnos encontrados' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Volver a intentar' })).not.toBeInTheDocument();
  });

  it('un 403 al volver de la ficha no deja la lista anterior en pantalla', async () => {
    let negada = false;
    servidor('SECRETARIA', {
      [RUTA_LISTA]: () => (negada ? error('SIN_PERMISO', 403) : { estado: 200, cuerpo: lista([LUCIA, MARIO]) }),
      [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    });
    mostrar('/panel/alumnos');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('link', { name: /Prado Quispe/ }));
    await waitFor(() => expect(rutaActual()).toBe(`/panel/alumnos/${ID_LUCIA}`));
    negada = true;
    await usuario.click(await screen.findByRole('link', { name: /Volver a la lista de alumnos/ }));
    expect(await screen.findByText('No tienes permiso para ver la lista de alumnos.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Alumnos encontrados' })).not.toBeInTheDocument();
    expect(screen.queryByText(/No pudimos actualizar la lista/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Volver a intentar' })).not.toBeInTheDocument();
  });

  it('un 401 al volver a pedir la lista no deja la lista anterior en pantalla', async () => {
    let sesion = true;
    simularApi({
      'GET /api/sesion': () =>
        sesion ? { estado: 200, cuerpo: sesionDe('SECRETARIA') } : error('NO_AUTENTICADO', 401),
      [RUTA_LISTA]: (cuerpo) => {
        if (!(cuerpo as { nivel?: string }).nivel) return { estado: 200, cuerpo: lista([LUCIA, MARIO]) };
        sesion = false;
        return error('NO_AUTENTICADO', 401);
      },
      'GET /api/mi-academia': () => ({
        estado: 200,
        cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
      }),
    });
    mostrar('/panel/alumnos');
    const usuario = userEvent.setup();
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    await usuario.selectOptions(screen.getByLabelText('Nivel'), 'Básico');
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Alumnos encontrados' })).not.toBeInTheDocument());
    expect(screen.queryByText(/No pudimos actualizar la lista/)).not.toBeInTheDocument();
  });

  it('un 400 de un filtro (dirección manipulada) vuelve a «Todos» y a la página 1', async () => {
    const api = servidor('SECRETARIA', {
      [RUTA_LISTA]: (cuerpo) =>
        (cuerpo as { nivel?: string }).nivel
          ? error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'nivel', mensaje: 'Nivel inválido.' }] })
          : { estado: 200, cuerpo: lista([LUCIA]) },
    });
    mostrar('/panel/alumnos?nivel=BASICO&pagina=4');
    expect(await screen.findByRole('list', { name: 'Alumnos encontrados' })).toBeInTheDocument();
    await waitFor(() => expect(rutaActual()).toBe('/panel/alumnos'));
    expect(screen.getByLabelText('Nivel')).toHaveValue('');
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ pagina: 1 });
  });

  it('un 400 del texto se dice en su campo, conserva los filtros y no deja la lista anterior bajo el error', async () => {
    const api = servidor('SECRETARIA', {
      [RUTA_LISTA]: (cuerpo) =>
        (cuerpo as { texto?: string }).texto
          ? error('SOLICITUD_INVALIDA', 400, {
              errores: [{ campo: 'texto', mensaje: 'La búsqueda no es válida.' }],
            })
          : { estado: 200, cuerpo: lista([LUCIA]) },
    });
    mostrar('/panel/alumnos?nivel=BASICO');
    const usuario = userEvent.setup();
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    await usuario.type(screen.getByLabelText('Buscar por DNI o nombre'), 'rojas');
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La búsqueda no es válida.');
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Alumnos encontrados' })).not.toBeInTheDocument());
    expect(screen.queryByText(/No pudimos actualizar la lista|No se pudo cargar la lista/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Volver a intentar' })).not.toBeInTheDocument();
    // Los filtros se quedan, en la pantalla y en la dirección, y no se pide otra lista.
    expect(screen.getByLabelText('Nivel')).toHaveValue('BASICO');
    expect(rutaActual()).toBe('/panel/alumnos?nivel=BASICO');
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ texto: 'rojas', nivel: 'BASICO', pagina: 1 });
    const pedidas = llamadas(api, RUTA_LISTA).length;
    // «Quitar búsqueda» devuelve la lista.
    await usuario.click(screen.getByRole('button', { name: 'Quitar búsqueda' }));
    expect(await screen.findByRole('list', { name: 'Alumnos encontrados' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ nivel: 'BASICO', pagina: 1 });
    expect(llamadas(api, RUTA_LISTA).length).toBeGreaterThan(pedidas);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('un 400 que falla en el texto y en un filtro sí vuelve a «Todos»', async () => {
    const api = servidor('SECRETARIA', {
      [RUTA_LISTA]: (cuerpo) =>
        (cuerpo as { nivel?: string }).nivel
          ? error('SOLICITUD_INVALIDA', 400, {
              errores: [
                { campo: 'texto', mensaje: 'La búsqueda no es válida.' },
                { campo: 'nivel', mensaje: 'Nivel inválido.' },
              ],
            })
          : { estado: 200, cuerpo: lista([LUCIA]) },
    });
    mostrar('/panel/alumnos?nivel=BASICO');
    await waitFor(() => expect(rutaActual()).toBe('/panel/alumnos'));
    expect(await screen.findByRole('list', { name: 'Alumnos encontrados' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nivel')).toHaveValue('');
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ pagina: 1 });
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('el rol %s no ve el acceso del menú ni la página', async (rol) => {
    const api = servidor(rol);
    mostrar('/panel/alumnos');
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Alumnos y carnets/ })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(0);
  });
});

describe('«el alumno ya no está disponible» al guardar solo mira la foto o el QR de ese alumno (criterio 19)', () => {
  const noEncontrado = () => new ErrorDeApi(404, { codigo: 'NO_ENCONTRADO', mensaje: 'No encontrado.' });

  function montar(accion: 'foto' | 'qr') {
    simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }) });
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const alNoDisponible = vi.fn();
    render(
      <QueryClientProvider client={cliente}>
        <ContextoUsuario.Provider value={sesionDe('SECRETARIA').usuario}>
          <DialogosDeLaFila
            alumnoId={ID_LUCIA}
            nombres="Lucía Fernanda"
            apellidos="Prado Quispe"
            tieneFoto={false}
            nivel="BASICO"
            accion={accion}
            alCerrar={vi.fn()}
            alHecho={vi.fn()}
            alNoDisponible={alNoDisponible}
          />
        </ContextoUsuario.Provider>
      </QueryClientProvider>,
    );
    return { cliente, alNoDisponible };
  }

  /** Una mutación que falla con un 404, con la clave y las variables dadas (como las de otro diálogo, otro alumno u otra pantalla). */
  async function fallarCon404(cliente: QueryClient, clave: readonly string[] | undefined, variables: unknown) {
    const observador = new MutationObserver<unknown, Error, unknown>(cliente, {
      ...(clave ? { mutationKey: clave } : {}),
      mutationFn: () => Promise.reject(noEncontrado()),
    });
    await act(async () => {
      await observador.mutate(variables).catch(() => undefined);
    });
  }

  it.each([
    ['foto', CLAVE_SUBIR_FOTO_DEL_PANEL, { destino: { tipo: 'alumno', id: ID_LUCIA }, imagen: new Blob() }],
    ['qr', CLAVE_REGENERAR_QR, { alumnoId: ID_LUCIA, datos: {} }],
  ] as const)('un 404 de la mutación de este alumno en «%s» avisa una sola vez', async (accion, clave, variables) => {
    const { cliente, alNoDisponible } = montar(accion);
    await fallarCon404(cliente, clave, variables);
    await waitFor(() => expect(alNoDisponible).toHaveBeenCalledTimes(1));
  });

  it.each([
    ['foto', undefined, { destino: { tipo: 'alumno', id: ID_LUCIA }, imagen: new Blob() }],
    ['qr', undefined, { alumnoId: ID_LUCIA, datos: {} }],
    ['foto', ['otra', 'mutacion'], { destino: { tipo: 'alumno', id: ID_LUCIA } }],
    ['foto', CLAVE_SUBIR_FOTO_DEL_PANEL, { destino: { tipo: 'alumno', id: ID_MARIO }, imagen: new Blob() }],
    ['foto', CLAVE_SUBIR_FOTO_DEL_PANEL, { destino: { tipo: 'solicitud', id: ID_LUCIA }, imagen: new Blob() }],
    ['qr', CLAVE_REGENERAR_QR, { alumnoId: ID_MARIO, datos: {} }],
    ['qr', CLAVE_SUBIR_FOTO_DEL_PANEL, { destino: { tipo: 'alumno', id: ID_LUCIA }, imagen: new Blob() }],
    ['foto', CLAVE_REGENERAR_QR, { alumnoId: ID_LUCIA, datos: {} }],
  ] as const)(
    'en «%s», un 404 de otra mutación (%j, %j) no avisa ni cierra el diálogo',
    async (accion, clave, variables) => {
      const { cliente, alNoDisponible } = montar(accion);
      await fallarCon404(cliente, clave, variables);
      await new Promise((resolver) => setTimeout(resolver, 30));
      expect(alNoDisponible).not.toHaveBeenCalled();
    },
  );
});

vi.setConfig({ testTimeout: 20_000 });
