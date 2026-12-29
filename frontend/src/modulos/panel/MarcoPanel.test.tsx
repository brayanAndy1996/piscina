import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { llamadas, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';

// Spec 021 (diseño visual), criterio 48, pruebas no protegidas: el marco del panel y su menú por rol (criterios 19 a 22, 24, 25 y 27) y que el
// marco no agrega peticiones (21). jsdom no aplica CSS, así que aquí se ve el árbol entero en cualquier ancho; las tres presentaciones del menú,
// el foco, el contraste y el desborde se prueban con un navegador real en `e2e/pruebas/diseno.spec.ts`.

type Rol = 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO';

const NOMBRE_ACADEMIA = 'Academia de Natación Los Delfines';

/** Lo que cada rol ve en el menú, en orden: el texto de siempre y su dirección (spec 021, criterio 22; sección 2.1 de los requerimientos). */
const OPCIONES_POR_ROL: Record<Rol, [string, string][]> = {
  ADMIN: [
    ['Solicitudes de inscripción', '/panel/solicitudes'],
    ['Pagos por verificar', '/panel/pagos'],
    ['Alumnos y carnets', '/panel/alumnos'],
    ['Mensualidades', '/panel/mensualidades'],
    ['Clases particulares', '/panel/clases-particulares'],
    ['Días de cierre', '/panel/cierres'],
    ['Aprobaciones', '/panel/aprobaciones'],
    ['Asistencia', '/panel/asistencia'],
    // spec 043b, criterio 38: el menú de recepción suma «Asistencias sin pago».
    ['Asistencias sin pago', '/panel/asistencias-sin-pago'],
    // spec 045b, criterio 33: el menú de recepción suma «Clases por completar».
    ['Clases por completar', '/panel/clases-por-completar'],
    ['Nueva inscripción', '/a/delfines/inscripcion'],
    ['Caja', '/panel/caja'],
    ['Pagos a entrenadores', '/panel/pagos-entrenadores'],
    ['Historial de caja', '/panel/cajas'],
    ['Cajas del día', '/panel/cajas/dia'],
    ['Reportes', '/panel/reportes'],
    ['Usuarios', '/panel/usuarios'],
    // spec 036a, criterio 19: el menú del administrador suma «Auditoría», después de «Usuarios».
    ['Auditoría', '/panel/auditoria'],
    ['Restablecer contraseña', '/panel/restablecer'],
    ['Configuración', '/panel/configuracion'],
    ['Planes', '/panel/planes'],
    ['Clases y horarios', '/panel/clases'],
  ],
  SECRETARIA: [
    ['Solicitudes de inscripción', '/panel/solicitudes'],
    ['Pagos por verificar', '/panel/pagos'],
    ['Alumnos y carnets', '/panel/alumnos'],
    ['Mensualidades', '/panel/mensualidades'],
    ['Clases particulares', '/panel/clases-particulares'],
    ['Aprobaciones', '/panel/aprobaciones'],
    ['Asistencia', '/panel/asistencia'],
    // spec 043b, criterio 38: el menú de recepción suma «Asistencias sin pago».
    ['Asistencias sin pago', '/panel/asistencias-sin-pago'],
    // spec 045b, criterio 33: el menú de recepción suma «Clases por completar».
    ['Clases por completar', '/panel/clases-por-completar'],
    ['Nueva inscripción', '/a/delfines/inscripcion'],
    ['Caja', '/panel/caja'],
    ['Historial de caja', '/panel/cajas'],
    ['Cajas del día', '/panel/cajas/dia'],
    ['Reportes', '/panel/reportes'],
    ['Restablecer contraseña', '/panel/restablecer'],
  ],
  ENTRENADOR: [
    ['Mi horario', '/panel/mi-horario'],
    // spec 041a, criterio 32: el menú del entrenador suma «Alumnos».
    ['Alumnos', '/panel/mis-alumnos'],
    // spec 034, criterio 38: el menú del entrenador suma «Asistencia de mis clases» (de `VER_REPORTES_ASISTENCIA` con `SUS_CLASES`) entre «Mi horario» y «Mis pagos».
    ['Asistencia de mis clases', '/panel/asistencia-de-mis-clases'],
    ['Mis pagos', '/panel/mis-pagos'],
  ],
  // spec 021c, criterio 116: el menú del Alumno suma «Mi asistencia» y «Mi nivel» después de «Mi carnet» (criterio 94); se amplía lo esperado.
  ALUMNO: [
    ['Mi carnet', '/panel/mi-carnet'],
    ['Mi asistencia', '/panel#mi-asistencia'],
    ['Mi nivel', '/panel#mi-nivel'],
  ],
};

const ROLES: Rol[] = ['ADMIN', 'SECRETARIA', 'ENTRENADOR', 'ALUMNO'];
const ROLES_CON_MENU_LARGO: Rol[] = ['ADMIN', 'SECRETARIA'];
const ROLES_CON_MENU_CORTO: Rol[] = ['ENTRENADOR', 'ALUMNO'];

function servidor(rol: Rol, telefono: string | null = '912345678') {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: NOMBRE_ACADEMIA, nombreCorto: 'delfines', telefono } },
    }),
  });
}

/** Monta la web en `ruta` y espera a que el marco esté dibujado (la cabecera llega con el teléfono de la academia). */
async function abrir(rol: Rol, ruta = '/panel', telefono: string | null = '912345678') {
  const api = servidor(rol, telefono);
  mostrar(ruta);
  await screen.findByRole('navigation', { name: 'Menú principal' });
  if (telefono) await within(screen.getByRole('banner')).findByRole('link', { name: telefono });
  return api;
}

function menuDeOpciones() {
  return screen.getByRole('navigation', { name: 'Opciones' });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('menú por rol: «Inicio» y las opciones del rol (criterio 22)', () => {
  it.each(ROLES)(
    'el rol %s ve en «Opciones» exactamente las de su permiso, en orden, con su nombre y su dirección',
    async (rol) => {
      await abrir(rol);
      const enlaces = within(menuDeOpciones()).getAllByRole('link');
      expect(enlaces).toHaveLength(OPCIONES_POR_ROL[rol].length);
      for (const [indice, [texto, direccion]] of OPCIONES_POR_ROL[rol].entries()) {
        const enlace = enlaces[indice]!;
        // El nombre accesible es el texto completo de siempre, en cualquier ancho (WCAG 2.5.3).
        expect(within(menuDeOpciones()).getAllByRole('link', { name: texto })).toContain(enlace);
        expect(enlace).toHaveAttribute('href', direccion);
      }
    },
  );

  it.each(ROLES)(
    'el rol %s: cada opción existe una sola vez en el DOM, no hay una segunda copia del menú',
    async (rol) => {
      await abrir(rol);
      for (const [texto] of OPCIONES_POR_ROL[rol]) {
        expect(screen.getAllByRole('link', { name: texto }), texto).toHaveLength(1);
      }
      // Más allá de las opciones: «Inicio» (una vez), «Saltar al contenido», «Cambiar contraseña» y, de la cabecera, el teléfono.
      expect(screen.getAllByRole('link', { name: 'Inicio' })).toHaveLength(1);
      expect(screen.getAllByRole('navigation')).toHaveLength(2);
    },
  );

  it.each(ROLES)('el rol %s: «Inicio» lleva a /panel y está en «Menú principal», fuera de «Opciones»', async (rol) => {
    await abrir(rol);
    const principal = screen.getByRole('navigation', { name: 'Menú principal' });
    const inicio = within(principal).getByRole('link', { name: 'Inicio' });
    expect(inicio).toHaveAttribute('href', '/panel');
    expect(within(menuDeOpciones()).queryByRole('link', { name: 'Inicio' })).not.toBeInTheDocument();
    // «Opciones» es el menú que está dentro del «Menú principal».
    expect(principal).toContainElement(menuDeOpciones());
  });

  it.each(ROLES_CON_MENU_LARGO)(
    'el rol %s: «Nueva inscripción» se abre en otra pestaña y ninguna otra opción lo hace',
    async (rol) => {
      await abrir(rol);
      const nueva = screen.getByRole('link', { name: 'Nueva inscripción' });
      expect(nueva).toHaveAttribute('target', '_blank');
      expect(nueva.getAttribute('rel')?.split(/\s+/).sort()).toEqual(['noopener', 'noreferrer']);
      for (const enlace of within(menuDeOpciones()).getAllByRole('link')) {
        if (enlace !== nueva) expect(enlace).not.toHaveAttribute('target', '_blank');
      }
    },
  );

  it.each(ROLES)('el rol %s: en /panel «Inicio» lleva aria-current="page" y ninguna opción lo lleva', async (rol) => {
    await abrir(rol);
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
    for (const enlace of within(menuDeOpciones()).getAllByRole('link')) {
      expect(enlace).not.toHaveAttribute('aria-current');
    }
  });

  it('en otra página lleva aria-current="page" solo la opción de esa página y «Inicio» ya no', async () => {
    await abrir('SECRETARIA', '/panel/caja');
    expect(screen.getByRole('link', { name: 'Caja' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current');
    const actuales = screen.getAllByRole('link').filter((e) => e.getAttribute('aria-current') === 'page');
    expect(actuales).toHaveLength(1);
  });

  it('al ir a otra opción con el menú, la marca de la página actual cambia de opción', async () => {
    const usuario = userEvent.setup();
    await abrir('ENTRENADOR');
    await usuario.click(screen.getByRole('link', { name: 'Mis pagos' }));
    await waitFor(() => expect(rutaActual()).toBe('/panel/mis-pagos'));
    expect(screen.getByRole('link', { name: 'Mis pagos' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Mi horario' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Inicio' })).not.toHaveAttribute('aria-current');
    await usuario.click(screen.getByRole('link', { name: 'Inicio' }));
    await waitFor(() => expect(rutaActual()).toBe('/panel'));
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('botón «Menú»: solo en el menú largo (criterios 19 y 24)', () => {
  it.each(ROLES_CON_MENU_CORTO)('el rol %s (menú corto) no tiene botón «Menú»', async (rol) => {
    await abrir(rol);
    expect(screen.queryByRole('button', { name: 'Menú' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Cerrar sesión']);
  });

  it.each(ROLES_CON_MENU_LARGO)(
    'el rol %s (menú largo) tiene un solo botón «Menú» dentro de «Menú principal», cerrado y enlazado a «Opciones»',
    async (rol) => {
      await abrir(rol);
      const botones = screen.getAllByRole('button', { name: 'Menú' });
      expect(botones).toHaveLength(1);
      const boton = botones[0]!;
      expect(screen.getByRole('navigation', { name: 'Menú principal' })).toContainElement(boton);
      expect(boton).toHaveAttribute('aria-expanded', 'false');
      const controlado = boton.getAttribute('aria-controls');
      expect(controlado).toBeTruthy();
      expect(document.getElementById(controlado as string)).toBe(menuDeOpciones());
    },
  );

  it('el botón «Menú» abre y cierra con el mismo botón', async () => {
    const usuario = userEvent.setup();
    await abrir('ADMIN');
    const boton = screen.getByRole('button', { name: 'Menú' });
    await usuario.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    await usuario.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'false');
  });

  it('Escape cierra el menú desplegado y devuelve el foco al botón «Menú»', async () => {
    const usuario = userEvent.setup();
    await abrir('SECRETARIA');
    const boton = screen.getByRole('button', { name: 'Menú' });
    await usuario.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    // El foco recorre los accesos del menú desplegado y luego Escape lo cierra.
    await usuario.tab();
    expect(boton).not.toHaveFocus();
    await usuario.keyboard('{Escape}');
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(boton).toHaveFocus();
  });

  it('con el menú cerrado, Escape no hace nada', async () => {
    const usuario = userEvent.setup();
    await abrir('ADMIN');
    const boton = screen.getByRole('button', { name: 'Menú' });
    await usuario.keyboard('{Escape}');
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(boton).not.toHaveFocus();
  });

  it('tocar fuera del menú desplegado lo cierra', async () => {
    const usuario = userEvent.setup();
    await abrir('ADMIN');
    const boton = screen.getByRole('button', { name: 'Menú' });
    await usuario.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    await usuario.click(screen.getByRole('main'));
    expect(boton).toHaveAttribute('aria-expanded', 'false');
  });

  it('tocar dentro del menú no lo cierra, pero cambiar de página sí', async () => {
    const usuario = userEvent.setup();
    await abrir('SECRETARIA');
    const boton = screen.getByRole('button', { name: 'Menú' });
    await usuario.click(boton);
    await usuario.click(
      within(screen.getByRole('navigation', { name: 'Menú principal' })).getByRole('link', {
        name: 'Pagos por verificar',
      }),
    );
    await waitFor(() => expect(rutaActual()).toBe('/panel/pagos'));
    expect(screen.getByRole('button', { name: 'Menú' })).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('estructura del marco (criterio 19)', () => {
  it.each(ROLES)(
    'el rol %s: «Saltar al contenido», la cabecera, el menú y el contenido, en ese orden del DOM',
    async (rol) => {
      await abrir(rol);
      const saltar = screen.getByRole('link', { name: 'Saltar al contenido' });
      const cabecera = screen.getByRole('banner');
      const menu = screen.getByRole('navigation', { name: 'Menú principal' });
      const contenido = screen.getByRole('main');
      const antes = (a: Element, b: Element) =>
        Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      expect(antes(saltar, cabecera)).toBe(true);
      expect(antes(cabecera, menu)).toBe(true);
      expect(antes(menu, contenido)).toBe(true);
      // «Saltar al contenido» es el primer enlace de la página y lleva al `main#contenido`, que recibe el foco por programa.
      expect(screen.getAllByRole('link')[0]).toBe(saltar);
      expect(saltar).toHaveAttribute('href', '#contenido');
      expect(contenido).toHaveAttribute('id', 'contenido');
      expect(contenido).toHaveAttribute('tabindex', '-1');
    },
  );

  it.each(['ADMIN', 'SECRETARIA', 'ENTRENADOR'] as const)(
    'el rol %s: el marco no agrega encabezados, listas, artículos, regiones, formularios, campos ni avisos permanentes',
    async (rol) => {
      await abrir(rol);
      const contenido = screen.getByRole('main');
      expect(screen.getAllByRole('banner')).toHaveLength(1);
      expect(screen.getAllByRole('main')).toHaveLength(1);
      const delMarco = (elemento: Element) => !contenido.contains(elemento);
      const estructura = document.querySelectorAll(
        'h1, h2, h3, h4, h5, h6, ul, ol, li, dl, article, section, form, input, select, textarea, [role="heading"], [role="list"], [role="listitem"], [role="region"], [role="status"], [role="alert"]',
      );
      expect([...estructura].filter(delMarco)).toEqual([]);
      expect(screen.queryAllByRole('status')).toEqual([]);
      expect(screen.queryAllByRole('alert')).toEqual([]);
      // Los únicos puntos de referencia con nombre del marco son los dos menús.
      expect(screen.getAllByRole('navigation').map((n) => n.getAttribute('aria-label'))).toEqual([
        'Menú principal',
        'Opciones',
      ]);
    },
  );

  it('los enlaces del menú van directo dentro de los `nav`, sin listas', async () => {
    await abrir('ADMIN');
    expect(within(menuDeOpciones()).queryAllByRole('list')).toEqual([]);
    expect(within(menuDeOpciones()).queryAllByRole('listitem')).toEqual([]);
    expect(screen.queryAllByRole('list')).toEqual([]);
    expect(screen.queryAllByRole('listitem')).toEqual([]);
  });

  it('el menú es el mismo en cualquier página: otra ruta conserva el marco y sus accesos', async () => {
    await abrir('ADMIN', '/panel/caja');
    expect(within(menuDeOpciones()).getAllByRole('link')).toHaveLength(OPCIONES_POR_ROL.ADMIN.length);
    expect(screen.getByRole('button', { name: 'Menú' })).toBeInTheDocument();
    expect(screen.getAllByRole('banner')).toHaveLength(1);
  });
});

describe('cabecera (criterio 20)', () => {
  it('muestra el nombre de la academia una sola vez y su teléfono con «Contáctanos:» y el enlace tel:', async () => {
    await abrir('ADMIN');
    const cabecera = within(screen.getByRole('banner'));
    expect(cabecera.getAllByText(NOMBRE_ACADEMIA)).toHaveLength(1);
    expect(cabecera.getByText(/Contáctanos:/)).toBeInTheDocument();
    expect(cabecera.getByRole('link', { name: '912345678' })).toHaveAttribute('href', 'tel:912345678');
  });

  it('sin teléfono, no muestra «Contáctanos:» ni enlace tel:', async () => {
    const api = await abrir('SECRETARIA', '/panel', null);
    // Sin teléfono no hay nada que esperar: se espera a que la consulta de la academia termine.
    await waitFor(() => expect(llamadas(api, 'GET /api/mi-academia')).toHaveLength(1));
    await new Promise((resolver) => setTimeout(resolver, 30));
    const cabecera = within(screen.getByRole('banner'));
    expect(cabecera.getAllByText(NOMBRE_ACADEMIA)).toHaveLength(1);
    expect(cabecera.queryByText(/Contáctanos:/)).not.toBeInTheDocument();
    expect(cabecera.queryAllByRole('link')).toEqual([]);
  });

  it('muestra la ficha de quien entró (iniciales decorativas, primer nombre, primer apellido y rol) y no los demás apellidos', async () => {
    await abrir('SECRETARIA');
    const cabecera = within(screen.getByRole('banner'));
    expect(cabecera.getByText('Rosa Quispe')).toBeInTheDocument();
    expect(cabecera.getByText('Secretaria')).toBeInTheDocument();
    expect(cabecera.getByText('RQ')).toHaveAttribute('aria-hidden', 'true');
    expect(cabecera.queryByText(/Mamani/)).not.toBeInTheDocument();
  });

  it.each(ROLES)(
    'el rol %s: hay un solo botón «Cerrar sesión», dentro de la cabecera y con ese texto exacto',
    async (rol) => {
      await abrir(rol);
      const botones = screen.getAllByRole('button', { name: 'Cerrar sesión' });
      expect(botones).toHaveLength(1);
      expect(botones[0]!.textContent).toBe('Cerrar sesión');
      expect(screen.getByRole('banner')).toContainElement(botones[0]!);
    },
  );

  it('«Cerrar sesión» muestra «Cerrando…» mientras cierra, envía DELETE /api/sesion y lleva al ingreso de la academia', async () => {
    const usuario = userEvent.setup();
    let terminar: () => void = () => undefined;
    const espera = new Promise<void>((resolver) => {
      terminar = resolver;
    });
    const api = simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN') }),
      'GET /api/mi-academia': () => ({
        estado: 200,
        cuerpo: { academia: { nombre: NOMBRE_ACADEMIA, nombreCorto: 'delfines', telefono: null } },
      }),
      'DELETE /api/sesion': async () => {
        await espera;
        return { estado: 204 };
      },
    });
    mostrar('/panel');
    await usuario.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    const cerrando = await screen.findByRole('button', { name: 'Cerrando…' });
    expect(cerrando.textContent).toBe('Cerrando…');
    expect(cerrando).toBeDisabled();
    terminar();
    await waitFor(() => expect(rutaActual()).toBe('/a/delfines/ingresar'));
    expect(llamadas(api, 'DELETE /api/sesion')).toHaveLength(1);
  });
});

describe('sin peticiones nuevas (criterio 21)', () => {
  // spec 021b, criterio 83: el inicio de recepción del Admin y la Secretaria pide ahora tres rutas (criterio 57), que son de la página y no
  // del marco; por eso estos dos roles abren `/cambiar-clave` (una página del marco que no consulta nada) y el Entrenador sigue en `/panel`.
  // Lo que pide `/panel` para ellos lo fija `InicioDeRecepcion.test.tsx` (DT-22).
  // spec 021c, criterio 116 (DT-42): el inicio del Entrenador pide ahora `GET /api/mi-horario`, que es de la página y no del marco; por eso
  // el Entrenador también abre `/cambiar-clave`, como el Admin y la Secretaria. Lo esperado no cambia; lo que pide su `/panel` lo fija
  // `InicioDelEntrenador.test.tsx`.
  it.each(['ADMIN', 'SECRETARIA', 'ENTRENADOR'] as const)(
    'el rol %s: en /panel el marco solo pide la sesión y GET /api/mi-academia, una vez, sin contadores ni estado de la caja',
    async (rol) => {
      const api = await abrir(rol, '/cambiar-clave');
      // Se deja pasar el tiempo para que cualquier consulta extra del menú o de la cabecera tuviera ocasión de salir.
      await new Promise((resolver) => setTimeout(resolver, 50));
      const pedidas = new Set(api.mock.calls.map(([url, opciones]) => `${opciones?.method ?? 'GET'} ${url}`));
      expect([...pedidas].sort()).toEqual(['GET /api/mi-academia', 'GET /api/sesion']);
      expect(llamadas(api, 'GET /api/mi-academia')).toHaveLength(1);
    },
  );

  it('el menú abierto no consulta nada a la API', async () => {
    const usuario = userEvent.setup();
    const api = await abrir('ADMIN');
    const antes = api.mock.calls.length;
    await usuario.click(screen.getByRole('button', { name: 'Menú' }));
    await usuario.keyboard('{Escape}');
    expect(api.mock.calls.length).toBe(antes);
  });
});

describe('cambio de contraseña obligatorio (criterio 27)', () => {
  function servidorConCambioObligatorio() {
    return simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { debeCambiarClave: true }) }),
      'GET /api/mi-academia': () => ({
        estado: 200,
        cuerpo: { academia: { nombre: NOMBRE_ACADEMIA, nombreCorto: 'delfines', telefono: '912345678' } },
      }),
    });
  }

  it('no hay menú, ni «Saltar al contenido», ni ningún enlace: solo la cabecera con «Cerrar sesión»', async () => {
    const api = servidorConCambioObligatorio();
    mostrar('/panel/caja');
    expect(await screen.findByRole('heading', { name: 'Cambiar contraseña' })).toBeInTheDocument();
    expect(rutaActual()).toBe('/cambiar-clave');
    expect(screen.queryAllByRole('link')).toEqual([]);
    expect(screen.queryAllByRole('navigation')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Menú' })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="#contenido"]')).toBeNull();
    const cabecera = within(screen.getByRole('banner'));
    expect(cabecera.getByRole('button', { name: 'Cerrar sesión' }).textContent).toBe('Cerrar sesión');
    expect(llamadas(api, 'GET /api/mi-academia')).toHaveLength(0);
  });

  it('el cambio voluntario de contraseña (sin la marca) muestra el menú normal del rol', async () => {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ENTRENADOR') }),
      'GET /api/mi-academia': () => ({
        estado: 200,
        cuerpo: { academia: { nombre: NOMBRE_ACADEMIA, nombreCorto: 'delfines', telefono: null } },
      }),
    });
    mostrar('/cambiar-clave');
    expect(await screen.findByRole('heading', { name: 'Cambiar contraseña' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Menú principal' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Saltar al contenido' })).toBeInTheDocument();
    expect(
      within(menuDeOpciones())
        .getAllByRole('link')
        .map((e) => e.getAttribute('href')),
    ).toEqual(['/panel/mi-horario', '/panel/mis-alumnos', '/panel/asistencia-de-mis-clases', '/panel/mis-pagos']);
  });
});

describe('carga de la sesión (criterio 12)', () => {
  it('mientras llega la sesión muestra «Cargando…» con rol status, sin marco ni menú', async () => {
    simularApi({ 'GET /api/sesion': () => new Promise(() => undefined) });
    mostrar('/panel');
    const estado = await screen.findByRole('status');
    expect(estado).toHaveTextContent('Cargando…');
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });
});

describe('el menú desplegado no reaparece al volver a la página (spec 021a, hallazgo A1)', () => {
  it('abierto en /panel, al ir a otra página y volver a /panel el botón «Menú» está cerrado', async () => {
    const usuario = userEvent.setup();
    await abrir('ADMIN');
    const boton = screen.getByRole('button', { name: 'Menú' });
    await usuario.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    await usuario.click(within(menuDeOpciones()).getByRole('link', { name: 'Planes' }));
    await waitFor(() => expect(rutaActual()).toBe('/panel/planes'));
    expect(screen.getByRole('button', { name: 'Menú' })).toHaveAttribute('aria-expanded', 'false');
    await usuario.click(screen.getByRole('link', { name: 'Inicio' }));
    await waitFor(() => expect(rutaActual()).toBe('/panel'));
    expect(screen.getByRole('button', { name: 'Menú' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('el botón vuelve a abrir el menú después de la ida y vuelta', async () => {
    const usuario = userEvent.setup();
    await abrir('SECRETARIA');
    await usuario.click(screen.getByRole('button', { name: 'Menú' }));
    await usuario.click(screen.getByRole('link', { name: 'Caja' }));
    await waitFor(() => expect(rutaActual()).toBe('/panel/caja'));
    await usuario.click(screen.getByRole('link', { name: 'Inicio' }));
    await waitFor(() => expect(rutaActual()).toBe('/panel'));
    const boton = screen.getByRole('button', { name: 'Menú' });
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    await usuario.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
  });

  it('los accesos del riel no llevan `title`: la descripción emergente es del menú (criterio 24)', async () => {
    await abrir('ADMIN');
    expect(document.querySelectorAll('nav[aria-label="Menú principal"] [title]')).toHaveLength(0);
  });
});
