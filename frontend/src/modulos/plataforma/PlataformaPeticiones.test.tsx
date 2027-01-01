import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { error, type Manejador, mostrar, rutaActual, simularApi } from '../../pruebas-api';

// Spec 021d, criterio 148 y 158 (pruebas no protegidas; D-29): la plataforma del Superadmin pide exactamente lo de hoy y en el mismo orden, y nada de lo interno de las
// academias: al entrar (`/api/plataforma/sesion` y `/api/plataforma/academias`), al abrir cada diálogo y al cerrar sesión. Ninguna petición va a `/api/a/`, `/api/sesion`,
// `/api/mi-academia` ni a otra ruta de academia. Además, el aspecto nuevo no cambia lo que se muestra: la insignia de cada estado, la cabecera propia y los avisos.

const ID_ACTIVA = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const ID_SUSPENDIDA = '1c2d3e4f-5a6b-4b7c-9d8e-0f1a2b3c4d5e';
const ID_ADMIN = '7c8d9e0f-1a2b-4b3c-8d4e-6f708192a3b4';
const ID_BLOQUEADO = '8d9e0f1a-2b3c-4c4d-9e5f-708192a3b4c5';
const SUPERADMIN = { id: '2d3e4f5a-6b7c-4c8d-8e9f-1a2b3c4d5e6f', correo: 'dueno@aquagestion.test', nombre: 'Dueño' };

const ACTIVA = {
  id: ID_ACTIVA,
  nombre: 'Academia de Natación Los Delfines',
  nombreCorto: 'delfines',
  estado: 'ACTIVA',
  creadaEn: '2026-11-12T03:00:00.000Z',
  suspendidaEn: null,
  motivoSuspension: null,
};
const SUSPENDIDA = {
  id: ID_SUSPENDIDA,
  nombre: 'Club de Natación Tiburones',
  nombreCorto: 'tiburones',
  estado: 'SUSPENDIDA',
  creadaEn: '2026-11-12T03:00:00.000Z',
  suspendidaEn: '2026-11-12T15:00:00.000Z',
  motivoSuspension: 'Falta de pago',
};

const ADMIN = {
  id: ID_ADMIN,
  dni: '10000001',
  nombres: 'Rosa',
  apellidos: 'Quispe Mamani',
  estado: 'ACTIVO',
  debeCambiarClave: true,
  bloqueado: false,
};
const ADMIN_BLOQUEADO = {
  ...ADMIN,
  id: ID_BLOQUEADO,
  dni: '10000009',
  nombres: 'Juan',
  estado: 'INACTIVO',
  bloqueado: true,
};

const RUTA_ADMINS = `/api/plataforma/academias/${ID_ACTIVA}/administradores`;
/** Spec 049, criterio 24: cada academia activa de la lista pide su consumo; la suspendida, no. */
const GET_LIMITE = `GET /api/plataforma/academias/${ID_ACTIVA}/limite-alumnos`;

function conPlataforma(extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/plataforma/sesion': () => ({ estado: 200, cuerpo: { superadmin: SUPERADMIN } }),
    'GET /api/plataforma/academias': () => ({ estado: 200, cuerpo: { academias: [ACTIVA, SUSPENDIDA] } }),
    [`GET ${RUTA_ADMINS}`]: () => ({ estado: 200, cuerpo: { administradores: [ADMIN, ADMIN_BLOQUEADO] } }),
    [GET_LIMITE]: () => ({ estado: 200, cuerpo: { limite: 150, activos: 120 } }),
    [`POST ${RUTA_ADMINS}/${ID_ADMIN}/restablecer-clave`]: () => ({ estado: 200, cuerpo: { administrador: ADMIN } }),
    'DELETE /api/plataforma/sesion': () => ({ estado: 204 }),
    ...extra,
  });
}

/** Las peticiones hechas, en orden, como «MÉTODO /ruta». */
function pedidas(api: ReturnType<typeof simularApi>): string[] {
  return api.mock.calls.map(([url, opciones]) => `${opciones?.method ?? 'GET'} ${String(url)}`);
}

const PROHIBIDAS = [/^[A-Z]+ \/api\/a\//, /^[A-Z]+ \/api\/sesion/, /^[A-Z]+ \/api\/mi-academia/];

function sinRutasDeAcademia(api: ReturnType<typeof simularApi>) {
  for (const pedida of pedidas(api)) {
    expect(pedida, `petición ${pedida}`).toMatch(/^[A-Z]+ \/api\/plataforma\//);
    for (const prohibida of PROHIBIDAS) expect(pedida).not.toMatch(prohibida);
  }
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('Peticiones de la plataforma (criterio 148, D-29)', () => {
  it('al entrar pide la sesión y la lista de academias, en ese orden y nada más', async () => {
    const api = conPlataforma();
    mostrar('/plataforma/academias');
    await screen.findByRole('heading', { level: 1, name: 'Academias' });
    await screen.findByText('120 de 150 alumnos activos');
    expect(pedidas(api)).toEqual(['GET /api/plataforma/sesion', 'GET /api/plataforma/academias', GET_LIMITE]);
    sinRutasDeAcademia(api);
  });

  it('abrir «Nueva academia», «Suspender» y «Reactivar» no pide nada, y cerrarlos tampoco', async () => {
    const api = conPlataforma();
    const usuario = userEvent.setup();
    mostrar('/plataforma/academias');
    await screen.findByText('Club de Natación Tiburones');
    const alEntrar = pedidas(api);

    await usuario.click(screen.getByRole('button', { name: 'Nueva academia' }));
    expect(screen.getByRole('dialog', { name: 'Nueva academia' })).toBeInTheDocument();
    expect(pedidas(api)).toEqual(alEntrar);
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: `Suspender ${ACTIVA.nombre}` }));
    expect(screen.getByRole('dialog', { name: `Suspender ${ACTIVA.nombre}` })).toBeInTheDocument();
    expect(pedidas(api)).toEqual(alEntrar);
    await usuario.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await usuario.click(screen.getByRole('button', { name: `Reactivar ${SUSPENDIDA.nombre}` }));
    expect(screen.getByRole('dialog', { name: `Reactivar ${SUSPENDIDA.nombre}` })).toBeInTheDocument();
    expect(pedidas(api)).toEqual(alEntrar);
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pedidas(api)).toEqual(alEntrar);
    sinRutasDeAcademia(api);
  });

  it('«Enlaces» (lote 046, criterio 3) muestra el ingreso y la inscripción sin pedir nada, con «Copiar» y WhatsApp sin número ni DNI', async () => {
    const api = conPlataforma();
    const usuario = userEvent.setup();
    const escribirTexto = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: escribirTexto }, configurable: true });
    mostrar('/plataforma/academias');
    await screen.findByText('Club de Natación Tiburones');
    const alEntrar = pedidas(api);

    await usuario.click(screen.getByRole('button', { name: `Enlaces de ${ACTIVA.nombre}` }));
    const dialogo = within(screen.getByRole('dialog', { name: `Enlaces de ${ACTIVA.nombre}` }));
    expect(dialogo.getByText(/créalo en «Administradores»/)).toBeInTheDocument();

    const base = `${window.location.origin}/a/${ACTIVA.nombreCorto}`;
    const mensajes: string[] = [];
    for (const [detalle, direccion] of [
      ['el enlace de ingreso', `${base}/ingresar`],
      ['el enlace de inscripción', `${base}/inscripcion`],
    ] as const) {
      expect(dialogo.getByText(direccion, { exact: true })).toBeInTheDocument();
      await usuario.click(dialogo.getByRole('button', { name: `Copiar ${detalle}` }));
      expect(escribirTexto).toHaveBeenLastCalledWith(direccion);
      const whatsapp = dialogo.getByRole('link', { name: new RegExp(`Enviar por WhatsApp ${detalle}`) });
      const href = whatsapp.getAttribute('href') ?? '';
      expect(href.startsWith('https://wa.me/?text=')).toBe(true);
      expect(whatsapp).toHaveAttribute('rel', 'noopener noreferrer');
      const mensaje = decodeURIComponent(href.replace('https://wa.me/?text=', ''));
      expect(mensaje).toContain(direccion);
      expect(mensaje).not.toMatch(/\d{8}(?!\w)/);
      mensajes.push(mensaje);
    }
    expect(mensajes[0]).toMatch(/usuario y tu primera contraseña son tu DNI.*cambiarla/s);
    expect(mensajes[1]).not.toMatch(/contraseña|DNI/i);
    expect(pedidas(api)).toEqual(alEntrar);
    sinRutasDeAcademia(api);
  });

  it('«Administradores» pide solo la lista de administradores de esa academia, una vez, y «Nuevo administrador» y «Restablecer contraseña» no piden nada', async () => {
    const api = conPlataforma();
    const usuario = userEvent.setup();
    mostrar('/plataforma/academias');
    await usuario.click(await screen.findByRole('button', { name: `Administradores de ${ACTIVA.nombre}` }));
    const lista = within(await screen.findByRole('dialog', { name: `Administradores de ${ACTIVA.nombre}` }));
    await lista.findByText('Quispe Mamani, Rosa');
    expect(pedidas(api)).toEqual([
      'GET /api/plataforma/sesion',
      'GET /api/plataforma/academias',
      GET_LIMITE,
      `GET ${RUTA_ADMINS}`,
    ]);

    await usuario.click(lista.getByRole('button', { name: 'Nuevo administrador' }));
    expect(await screen.findByRole('dialog', { name: `Nuevo administrador de ${ACTIVA.nombre}` })).toBeInTheDocument();
    expect(pedidas(api)).toHaveLength(4);
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }));

    await usuario.click(
      within(await screen.findByRole('dialog', { name: `Administradores de ${ACTIVA.nombre}` })).getByRole('button', {
        name: 'Restablecer contraseña de Rosa Quispe Mamani',
      }),
    );
    const confirmar = await screen.findByRole('dialog', { name: 'Restablecer contraseña de Rosa Quispe Mamani' });
    expect(confirmar).toBeInTheDocument();
    // Abrir y cerrar la confirmación no restablece nada: solo el botón de confirmar lo hace.
    expect(pedidas(api).filter((p) => p.startsWith('POST'))).toEqual([]);
    sinRutasDeAcademia(api);
  });

  it('restablecer la contraseña hace un solo `POST` a la ruta del administrador y vuelve a pedir su lista', async () => {
    const api = conPlataforma();
    const usuario = userEvent.setup();
    mostrar('/plataforma/academias');
    await usuario.click(await screen.findByRole('button', { name: `Administradores de ${ACTIVA.nombre}` }));
    const lista = within(await screen.findByRole('dialog', { name: `Administradores de ${ACTIVA.nombre}` }));
    await usuario.click(await lista.findByRole('button', { name: 'Restablecer contraseña de Rosa Quispe Mamani' }));
    await usuario.click(
      within(await screen.findByRole('dialog', { name: 'Restablecer contraseña de Rosa Quispe Mamani' })).getByRole(
        'button',
        { name: 'Restablecer contraseña' },
      ),
    );
    // Vuelve a la lista con el aviso de éxito (`status`) y con la lista pedida de nuevo.
    const aviso = await screen.findByText(/Listo\. La contraseña de Rosa Quispe Mamani ahora es su DNI/);
    expect(aviso.closest('[role="status"]')).not.toBeNull();
    await waitFor(() => expect(pedidas(api).filter((p) => p === `GET ${RUTA_ADMINS}`)).toHaveLength(2));
    expect(pedidas(api)).toEqual([
      'GET /api/plataforma/sesion',
      'GET /api/plataforma/academias',
      GET_LIMITE,
      `GET ${RUTA_ADMINS}`,
      `POST ${RUTA_ADMINS}/${ID_ADMIN}/restablecer-clave`,
      `GET ${RUTA_ADMINS}`,
    ]);
    sinRutasDeAcademia(api);
  });

  it('cerrar sesión hace un solo `DELETE /api/plataforma/sesion` y lleva al ingreso sin pedir nada más', async () => {
    const api = conPlataforma();
    const usuario = userEvent.setup();
    mostrar('/plataforma/academias');
    await screen.findByText('Club de Natación Tiburones');
    await usuario.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await waitFor(() => expect(rutaActual()).toBe('/plataforma/ingresar'));
    expect(pedidas(api)).toEqual([
      'GET /api/plataforma/sesion',
      'GET /api/plataforma/academias',
      GET_LIMITE,
      'DELETE /api/plataforma/sesion',
    ]);
    sinRutasDeAcademia(api);
  });

  it('el ingreso de la plataforma pide solo `POST /api/plataforma/sesion` con el correo y la clave', async () => {
    const api = simularApi({
      'POST /api/plataforma/sesion': () => error('CREDENCIALES_INVALIDAS', 401),
    });
    const usuario = userEvent.setup();
    mostrar('/plataforma/ingresar');
    await usuario.type(screen.getByLabelText('Correo'), 'dueno@aquagestion.test');
    await usuario.type(screen.getByLabelText('Contraseña'), 'una-clave-larga-1');
    await usuario.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Correo o contraseña incorrectos.');
    expect(pedidas(api)).toEqual(['POST /api/plataforma/sesion']);
    sinRutasDeAcademia(api);
  });
});

describe('Lo que muestra la plataforma (criterios 145 a 147)', () => {
  it('la cabecera propia: distintivo decorativo, «Mybra Tech · Plataforma», el correo una sola vez y «Cerrar sesión»; sin menú ni nombre de academia', async () => {
    conPlataforma();
    mostrar('/plataforma/academias');
    await screen.findByText('Club de Natación Tiburones');
    const cabecera = screen.getByRole('banner');
    expect(within(cabecera).getByText('Mybra Tech · Plataforma')).toBeInTheDocument();
    expect(within(cabecera).getByText(SUPERADMIN.correo)).toHaveClass('truncate');
    expect(screen.getAllByText(SUPERADMIN.correo)).toHaveLength(1);
    const distintivo = cabecera.querySelector('span[aria-hidden="true"].size-11') as HTMLElement;
    expect(distintivo).not.toBeNull();
    expect(distintivo.textContent).toBe('');
    expect(within(cabecera).getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
    // No usa el marco del panel ni el marco público: sin menú por rol ni nombre de academia en la cabecera.
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(cabecera.textContent).not.toContain(ACTIVA.nombre);
    expect(cabecera.textContent).not.toContain(SUSPENDIDA.nombre);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('«Cargando academias…» es el único `status` mientras carga', () => {
    simularApi({
      'GET /api/plataforma/sesion': () => new Promise(() => undefined),
      'GET /api/plataforma/academias': () => new Promise(() => undefined),
    });
    mostrar('/plataforma/academias');
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('Cargando academias…');
    expect(screen.getByRole('status').textContent).toBe('Cargando academias…');
  });

  it('cada academia es un `li` con su `h2` y su insignia de estado: «Activa» en verde y «Suspendida» en ámbar, con el texto propio exacto', async () => {
    conPlataforma();
    mostrar('/plataforma/academias');
    await screen.findByText('Club de Natación Tiburones');
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(2);

    const activa = items[0] as HTMLElement;
    expect(within(activa).getByRole('heading', { level: 2, name: ACTIVA.nombre })).toBeInTheDocument();
    const insigniaActiva = within(activa).getByText('Activa');
    expect(insigniaActiva.tagName).toBe('SPAN');
    expect(insigniaActiva.textContent).toBe('Activa');
    expect(insigniaActiva).toHaveClass('bg-exito-fondo', 'rounded-full');
    expect(within(activa).queryByText('Suspendida')).not.toBeInTheDocument();
    expect(within(activa).getByText('delfines')).toHaveClass('font-mono');
    expect(activa).toHaveTextContent('Creada el 11/11/2026');
    expect(within(activa).getByRole('button', { name: `Suspender ${ACTIVA.nombre}` })).toBeInTheDocument();
    expect(within(activa).getByRole('button', { name: `Administradores de ${ACTIVA.nombre}` })).toBeInTheDocument();
    expect(within(activa).queryByRole('button', { name: /^Reactivar/ })).not.toBeInTheDocument();

    const suspendida = items[1] as HTMLElement;
    expect(within(suspendida).getByRole('heading', { level: 2, name: SUSPENDIDA.nombre })).toBeInTheDocument();
    const insigniaSuspendida = within(suspendida).getByText('Suspendida');
    expect(insigniaSuspendida.tagName).toBe('SPAN');
    expect(insigniaSuspendida.textContent).toBe('Suspendida');
    expect(insigniaSuspendida).toHaveClass('bg-atencion-fondo', 'rounded-full');
    expect(suspendida).toHaveTextContent('Suspendida el 12/11/2026. Motivo: Falta de pago');
    expect(within(suspendida).getByRole('button', { name: `Reactivar ${SUSPENDIDA.nombre}` })).toBeInTheDocument();
    expect(within(suspendida).queryByRole('button', { name: /^Suspender/ })).not.toBeInTheDocument();
  });

  it('la lista no muestra ningún dato interno de las academias: solo nombre, nombre corto, estado, fechas, motivo y el consumo', async () => {
    conPlataforma();
    mostrar('/plataforma/academias');
    await screen.findByText('120 de 150 alumnos activos');
    // El conteo es lo único de sus alumnos que ve el Superadmin (049, criterio 19).
    expect(document.body.textContent).not.toMatch(/DNI|Quispe|Rosa|caja|Yape/i);
    expect(screen.getAllByText(/alumnos activos/)).toHaveLength(1);
  });

  it('el diálogo «Administradores» muestra cada administrador en su `li` con sus insignias de «Activo», «Inactivo» y «Bloqueado», su DNI y «Cargando administradores…» mientras carga', async () => {
    let resolver: (valor: { estado: number; cuerpo: unknown }) => void = () => undefined;
    conPlataforma({
      [`GET ${RUTA_ADMINS}`]: () =>
        new Promise((resolve) => {
          resolver = resolve;
        }),
    });
    const usuario = userEvent.setup();
    mostrar('/plataforma/academias');
    await usuario.click(await screen.findByRole('button', { name: `Administradores de ${ACTIVA.nombre}` }));
    const dialogo = within(await screen.findByRole('dialog', { name: `Administradores de ${ACTIVA.nombre}` }));
    expect(dialogo.getByRole('status')).toHaveTextContent('Cargando administradores…');
    resolver({ estado: 200, cuerpo: { administradores: [ADMIN, ADMIN_BLOQUEADO] } });

    const rosa = (await dialogo.findByText('Quispe Mamani, Rosa')).closest('li') as HTMLElement;
    expect(within(rosa).getByText('Activo')).toHaveClass('bg-exito-fondo');
    expect(rosa).toHaveTextContent('DNI 10000001');
    expect(within(rosa).queryByText('Bloqueado')).not.toBeInTheDocument();
    expect(
      within(rosa).getByRole('button', { name: 'Restablecer contraseña de Rosa Quispe Mamani' }),
    ).toBeInTheDocument();
    const juan = dialogo.getByText('Quispe Mamani, Juan').closest('li') as HTMLElement;
    expect(within(juan).getByText('Inactivo')).toHaveClass('bg-hundido');
    expect(within(juan).getByText('Bloqueado')).toHaveClass('bg-atencion-fondo');
    // Cada administrador está en una tarjeta `hundido`.
    expect(rosa).toHaveClass('hundido');
    expect(juan).toHaveClass('hundido');
    expect(dialogo.queryByRole('status')).not.toBeInTheDocument();
  });
});
