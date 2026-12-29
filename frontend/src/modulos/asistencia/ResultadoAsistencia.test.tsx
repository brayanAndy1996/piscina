import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// spec 021c, criterios 103 a 105, 117 y 120 (pruebas no protegidas): el resultado de la asistencia con la guía visual. El ícono del resultado
// (check en verde, también con «Tarde»; aspa y sacudida en rojo y en amarillo; ninguno en una falla), un solo `article`, ningún `status` ni `alert`
// nuevo, el ícono nuevo en cada resultado sin desmontar el `article`, la tarjeta verde que llega desde «Autorizar y registrar» con su check y su marca,
// y la capa del barrido de la cámara (solo con la cámara encendida y siempre `aria-hidden`). No toca `Asistencia.test.tsx` ni `FueraDeHorario.test.tsx`.
// jsdom no corre animaciones: que estén o no en curso con movimiento reducido se prueba en `e2e/pruebas/diseno.spec.ts`. La API y la cámara se simulan.

const camara = vi.hoisted(() => ({
  iniciar: vi.fn<(configuracion: unknown) => Promise<void>>(),
  detener: vi.fn<() => Promise<void>>(),
  limpiar: vi.fn<() => void>(),
}));

vi.mock('html5-qrcode', () => ({
  Html5QrcodeSupportedFormats: { QR_CODE: 0 },
  Html5Qrcode: class {
    start(configuracion: unknown) {
      return camara.iniciar(configuracion);
    }
    stop() {
      return camara.detener();
    }
    clear() {
      camara.limpiar();
    }
  },
}));

const CONTENIDO = 'AQ1:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo';
const OTRO_CONTENIDO = 'AQ1:b3Ryb3Rva2VuZGVwcnVlYmEwMDAwMDAwMDAwMDAwMDA';
const ID_ALUMNO = 'a1b2c3d4-0000-4000-8000-000000000001';
const CLASE_A = 'c1b2c3d4-0000-4000-8000-00000000000a';
const RUTA_QR = 'POST /api/asistencias/qr';
const RUTA_CLASES = `GET /api/asistencias/fuera-de-horario/clases?alumnoId=${ID_ALUMNO}`;
const RUTA_AUTORIZAR = 'POST /api/asistencias/fuera-de-horario';

const ALUMNO = { id: ID_ALUMNO, nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe', nivel: 'INTERMEDIO', foto: null };
const OTRO_ALUMNO = {
  ...ALUMNO,
  id: 'a1b2c3d4-0000-4000-8000-000000000009',
  nombres: 'Mario',
  apellidos: 'Rojas Díaz',
};

function registrada(extra: { estadoLlegada?: 'PUNTUAL' | 'TARDE'; alumno?: typeof ALUMNO } = {}) {
  return {
    asistencia: {
      id: 'b1b2c3d4-0000-4000-8000-000000000002',
      fecha: '2026-11-26',
      horaLlegada: '18:05',
      llegadaEn: '2026-11-26T23:05:00.000Z',
      estadoLlegada: extra.estadoLlegada ?? 'PUNTUAL',
      metodo: 'QR',
      registroPosterior: false,
    },
    alumno: extra.alumno ?? ALUMNO,
    clase: {
      id: CLASE_A,
      nivel: 'INTERMEDIO',
      diaSemana: 4,
      horaInicio: '18:00',
      horaFin: '19:00',
    },
    clases: { usadas: 4, totales: 12, restantes: 8 },
    repetida: false,
  };
}

function autorizada() {
  return {
    ...registrada(),
    fueraDeHorario: { autorizadoPor: { nombres: 'Rosa', apellidos: 'Quispe Mamani' }, nivelDistinto: true },
  };
}

function rechazo(codigo: string, alerta: 'ROJA' | 'AMARILLA', detalles: Record<string, unknown> = {}) {
  return error(codigo, 409, {
    alerta,
    alumno: ALUMNO,
    claseDeHoy: null,
    asistenciaDeHoy: null,
    clases: null,
    ...detalles,
  });
}

function servidor(rutas: Parameters<typeof simularApi>[0] = {}, rol: Parameters<typeof sesionDe>[0] = 'SECRETARIA') {
  return simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }), ...rutas });
}

function conCamaraDisponible() {
  vi.stubGlobal('isSecureContext', true);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: vi.fn() }, configurable: true });
}

async function leerConLectora(contenido: string) {
  const campo = await screen.findByRole('textbox', { name: 'Lectora de QR' });
  await userEvent.setup().type(campo, `${contenido}{Enter}`);
}

/** Los íconos decorativos del resultado: el del check (verde) o el de la sacudida (rojo y amarillo), dentro del `article`. */
function iconoDe(resultado: HTMLElement) {
  const exito = resultado.querySelector<HTMLElement>('.animate-pop.rounded-full[aria-hidden="true"]');
  const error = resultado.querySelector<HTMLElement>('.animate-sacudir[aria-hidden="true"]');
  return {
    exito,
    error,
    todos: resultado.querySelectorAll('[aria-hidden="true"].animate-pop, [aria-hidden="true"].animate-sacudir'),
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  camara.iniciar.mockReset().mockResolvedValue(undefined);
  camara.detener.mockReset().mockResolvedValue(undefined);
  camara.limpiar.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'mediaDevices');
});

describe('el ícono del resultado (criterio 104)', () => {
  it.each([
    ['PUNTUAL', 'Puntual'],
    ['TARDE', 'Tarde'],
  ] as const)('verde con «%s»: el check de éxito, con el check dibujado, sin aspa', async (estadoLlegada, palabra) => {
    servidor({ [RUTA_QR]: () => ({ estado: 201, cuerpo: registrada({ estadoLlegada }) }) });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const resultado = await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(resultado).toHaveAttribute('data-color', 'verde');
    const icono = iconoDe(resultado);
    expect(icono.exito).not.toBeNull();
    expect(icono.exito!.querySelector('.animate-trazo')).not.toBeNull();
    expect(icono.error).toBeNull();
    expect(icono.todos).toHaveLength(1);
    expect(within(resultado).getByText(palabra)).toBeInTheDocument();
  });

  it.each([
    ['MENSUALIDAD_NO_VIGENTE', 'ROJA', 'Resultado: No puede ingresar', 'rojo'],
    ['SIN_CLASES_RESTANTES', 'ROJA', 'Resultado: No puede ingresar', 'rojo'],
    ['FUERA_DE_HORARIO', 'AMARILLA', 'Resultado: Atención', 'amarillo'],
    ['ASISTENCIA_YA_REGISTRADA', 'AMARILLA', 'Resultado: Atención', 'amarillo'],
  ] as const)('%s: el aspa con la sacudida en %s, sin check', async (codigo, alerta, nombre, color) => {
    servidor({ [RUTA_QR]: () => rechazo(codigo, alerta) });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const resultado = await screen.findByRole('article', { name: nombre });
    expect(resultado).toHaveAttribute('data-color', color);
    const icono = iconoDe(resultado);
    expect(icono.error).not.toBeNull();
    expect(icono.exito).toBeNull();
    expect(icono.todos).toHaveLength(1); // el contenedor decorativo que se sacude (con el círculo del aspa dentro)
    expect(icono.error!.querySelector('.animate-pop')).not.toBeNull();
    expect(resultado.querySelector('.animate-trazo')).toBeNull();
  });

  it('el ícono es decorativo: el nombre del article y del h2 no lo incluyen y no hay imagen con nombre', async () => {
    servidor({ [RUTA_QR]: () => rechazo('MENSUALIDAD_NO_VIGENTE', 'ROJA') });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const resultado = await screen.findByRole('article', { name: 'Resultado: No puede ingresar' });
    const titulo = within(resultado).getByRole('heading', { level: 2 });
    expect(titulo).toHaveAccessibleName('No puede ingresar');
    expect(titulo.querySelector('[aria-hidden="true"]')).toBeNull();
    // La única imagen con nombre es la «Foto pendiente» del alumno.
    expect(
      within(resultado)
        .getAllByRole('img')
        .map((i) => i.getAttribute('aria-label')),
    ).toEqual(['Foto pendiente']);
  });

  it.each([
    [
      'un QR que la API no reconoce (404)',
      () => error('QR_NO_RECONOCIDO', 404),
      /El QR no corresponde a ningún alumno/,
    ],
    ['un fallo de red', (() => Promise.reject(new Error('sin red'))) as never, /No se pudo contactar al servidor/],
  ])('%s no es un resultado: ni article ni ícono ni sacudida, con su alerta', async (_caso, respuesta, mensaje) => {
    servidor({ [RUTA_QR]: respuesta });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    expect(await screen.findByText(mensaje)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(document.querySelector('.animate-pop, .animate-sacudir, .animate-trazo')).toBeNull();
  });

  it('hay un solo article y ningún status ni alert nuevo con el resultado a la vista', async () => {
    servidor({ [RUTA_QR]: () => ({ estado: 201, cuerpo: registrada() }) });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('con un resultado rojo después de uno verde sigue habiendo un solo article, con el ícono de aspa', async () => {
    servidor({
      [RUTA_QR]: vi
        .fn()
        .mockReturnValueOnce({ estado: 201, cuerpo: registrada() })
        .mockReturnValueOnce(rechazo('MENSUALIDAD_NO_VIGENTE', 'ROJA')) as never,
    });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    await leerConLectora(OTRO_CONTENIDO);
    const resultado = await screen.findByRole('article', { name: 'Resultado: No puede ingresar' });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(iconoDe(resultado).error).not.toBeNull();
    expect(iconoDe(resultado).exito).toBeNull();
  });
});

describe('cada resultado nuevo repite el ícono sin desmontar el article (DT-44)', () => {
  it('dos resultados verdes seguidos: el ícono es otro elemento y el article es el mismo', async () => {
    servidor({
      [RUTA_QR]: vi
        .fn()
        .mockReturnValueOnce({ estado: 201, cuerpo: registrada() })
        .mockReturnValueOnce({ estado: 201, cuerpo: registrada({ alumno: OTRO_ALUMNO }) }) as never,
    });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const primero = await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    const iconoPrimero = iconoDe(primero).exito!;
    expect(iconoPrimero).not.toBeNull();

    await leerConLectora(OTRO_CONTENIDO);
    await within(primero).findByText('Mario Rojas Díaz');
    const segundo = screen.getByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(segundo).toBe(primero);
    const iconoSegundo = iconoDe(segundo).exito!;
    expect(iconoSegundo).not.toBeNull();
    expect(iconoSegundo).not.toBe(iconoPrimero);
    expect(iconoPrimero.isConnected).toBe(false);
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });

  it('dos resultados rojos seguidos: el aspa también es otro elemento y el article el mismo', async () => {
    servidor({
      [RUTA_QR]: vi
        .fn()
        .mockReturnValueOnce(rechazo('MENSUALIDAD_NO_VIGENTE', 'ROJA'))
        .mockReturnValueOnce(rechazo('MENSUALIDAD_NO_VIGENTE', 'ROJA', { alumno: OTRO_ALUMNO })) as never,
    });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const primero = await screen.findByRole('article', { name: 'Resultado: No puede ingresar' });
    const iconoPrimero = iconoDe(primero).error!;
    await leerConLectora(OTRO_CONTENIDO);
    await within(primero).findByText('Mario Rojas Díaz');
    const segundo = screen.getByRole('article', { name: 'Resultado: No puede ingresar' });
    expect(segundo).toBe(primero);
    expect(iconoDe(segundo).error).not.toBe(iconoPrimero);
    expect(iconoPrimero.isConnected).toBe(false);
  });
});

describe('«Autorizar y registrar» (criterio 120)', () => {
  const MOTIVO = 'Vino a otra hora por una cita médica';
  const CLASES_EN_CURSO = {
    hoy: '2026-12-14',
    alumno: { nivel: 'INTERMEDIO' },
    claseNormalPendiente: null,
    clases: [
      {
        id: CLASE_A,
        nivel: 'BASICO',
        horaInicio: '19:00',
        horaFin: '20:00',
        entrenador: { nombres: 'Marco', apellidos: 'Rojas' },
        cuposLibres: 3,
        nivelDistinto: true,
      },
    ],
  };

  async function autorizarDesdeElAmarillo() {
    const usuario = userEvent.setup();
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const amarillo = await screen.findByRole('article', { name: 'Resultado: Atención' });
    const iconoAmarillo = iconoDe(amarillo).error!;
    expect(iconoAmarillo).not.toBeNull();
    await usuario.click(await screen.findByRole('button', { name: 'Autorizar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Autorizar asistencia fuera de horario' });
    await usuario.click(await within(dialogo).findByRole('radio', { name: /Marco Rojas/ }));
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), MOTIVO);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' }));
    return { amarillo, iconoAmarillo };
  }

  it('la tarjeta verde llega con el check y su marca «Autorizada fuera de horario», y el ícono es otro elemento', async () => {
    servidor({
      [RUTA_QR]: () =>
        rechazo('FUERA_DE_HORARIO', 'AMARILLA', { claseDeHoy: { horaInicio: '18:00', horaFin: '19:00' } }),
      [RUTA_CLASES]: () => ({ estado: 200, cuerpo: CLASES_EN_CURSO }),
      [RUTA_AUTORIZAR]: () => ({ estado: 201, cuerpo: autorizada() }),
    });
    const { iconoAmarillo } = await autorizarDesdeElAmarillo();
    const verde = await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(verde).toHaveAttribute('data-color', 'verde');
    const icono = iconoDe(verde);
    expect(icono.exito).not.toBeNull();
    expect(icono.exito!.querySelector('.animate-trazo')).not.toBeNull();
    expect(icono.error).toBeNull();
    expect(icono.exito).not.toBe(iconoAmarillo);
    expect(iconoAmarillo.isConnected).toBe(false);
    // La marca de la 020 sigue en la tarjeta verde, con su texto.
    expect(within(verde).getByText('Autorizada fuera de horario')).toBeInTheDocument();
    expect(within(verde).getByText(/Autorizada por Rosa Quispe Mamani/)).toBeInTheDocument();
    expect(within(verde).getByText('Clase de otro nivel.')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Autorizar' })).not.toBeInTheDocument();
  });

  it('si el diálogo devuelve un rechazo de negocio, la tarjeta roja con el aspa y la sacudida, como el escaneo', async () => {
    servidor({
      [RUTA_QR]: () =>
        rechazo('FUERA_DE_HORARIO', 'AMARILLA', { claseDeHoy: { horaInicio: '18:00', horaFin: '19:00' } }),
      [RUTA_CLASES]: () => ({ estado: 200, cuerpo: CLASES_EN_CURSO }),
      [RUTA_AUTORIZAR]: () => rechazo('MENSUALIDAD_NO_VIGENTE', 'ROJA'),
    });
    await autorizarDesdeElAmarillo();
    const rojo = await screen.findByRole('article', { name: 'Resultado: No puede ingresar' });
    expect(rojo).toHaveAttribute('data-color', 'rojo');
    expect(iconoDe(rojo).error).not.toBeNull();
    expect(iconoDe(rojo).exito).toBeNull();
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });

  it('«Autorizar» sigue debajo del article amarillo y no suma ningún status ni alert', async () => {
    servidor({
      [RUTA_QR]: () =>
        rechazo('FUERA_DE_HORARIO', 'AMARILLA', { claseDeHoy: { horaInicio: '18:00', horaFin: '19:00' } }),
    });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const amarillo = await screen.findByRole('article', { name: 'Resultado: Atención' });
    const boton = screen.getByRole('button', { name: 'Autorizar' });
    expect(amarillo.compareDocumentPosition(boton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // «Autorizar» no tiene animación propia (la 020 no la tiene): el único ícono animado de la zona es el del resultado.
    expect(boton.closest('.animate-pop, .animate-sacudir, .animate-entrar')).toBeNull();
  });
});

describe('la capa del barrido de la cámara (criterio 103)', () => {
  /** La capa decorativa del barrido: la que contiene la línea animada. */
  function capaDelBarrido() {
    const linea = document.querySelector<HTMLElement>('.animate-barrido');
    return { linea, capa: linea?.closest<HTMLElement>('[aria-hidden="true"]') ?? null };
  }

  it('sin la cámara encendida no hay capa ni barrido, ni siquiera con el modo «Escanear» a la vista', async () => {
    conCamaraDisponible();
    servidor();
    mostrar('/panel/asistencia');
    await screen.findByRole('textbox', { name: 'Lectora de QR' });
    expect(capaDelBarrido().linea).toBeNull();
  });

  it('mientras enciende: «Encendiendo la cámara…» con status y ni capa ni barrido; al encender, la capa aria-hidden fuera del visor', async () => {
    conCamaraDisponible();
    let encendida: () => void = () => undefined;
    camara.iniciar.mockImplementation(() => new Promise<void>((resolver) => (encendida = resolver)));
    servidor();
    mostrar('/panel/asistencia');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Usar la cámara' }));
    expect(await screen.findByText('Encendiendo la cámara…')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Encendiendo la cámara…');
    expect(capaDelBarrido().linea).toBeNull();

    await act(async () => {
      encendida();
      await Promise.resolve();
    });
    await waitFor(() => expect(capaDelBarrido().linea).not.toBeNull());
    const { capa } = capaDelBarrido();
    expect(capa).toHaveAttribute('aria-hidden', 'true');
    expect(capa).toHaveClass('pointer-events-none');
    // El visor de la biblioteca es otro elemento: la capa no está dentro de él ni lo contiene.
    const visor = screen.getByRole('region', { name: 'Cámara para leer el QR' });
    expect(visor.contains(capa)).toBe(false);
    expect(capa!.contains(visor)).toBe(false);
    expect(visor.parentElement).toContainElement(capa);
    expect(screen.queryByText('Encendiendo la cámara…')).not.toBeInTheDocument();
    // La capa no agrega ningún elemento accesible: ni botón, ni enlace, ni imagen con nombre.
    expect(within(capa!).queryByRole('button')).not.toBeInTheDocument();
    expect(within(capa!).queryByRole('img')).not.toBeInTheDocument();
  });

  it('al apagar la cámara la capa desaparece', async () => {
    conCamaraDisponible();
    servidor();
    mostrar('/panel/asistencia');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Usar la cámara' }));
    await waitFor(() => expect(capaDelBarrido().linea).not.toBeNull());
    await usuario.click(screen.getByRole('button', { name: 'Apagar la cámara' }));
    await waitFor(() => expect(capaDelBarrido().linea).toBeNull());
  });

  it('si la cámara no se puede usar (sin permiso) hay alerta y ninguna capa', async () => {
    conCamaraDisponible();
    camara.iniciar.mockRejectedValue(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
    servidor();
    mostrar('/panel/asistencia');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Usar la cámara' }));
    expect(await screen.findByText(/falta el permiso/)).toBeInTheDocument();
    expect(capaDelBarrido().linea).toBeNull();
  });

  it('fuera de HTTPS avisa sin capa y la lectora sigue disponible', async () => {
    servidor();
    mostrar('/panel/asistencia');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Usar la cámara' }));
    expect(await screen.findByText(/solo funciona desde localhost o con HTTPS/)).toBeInTheDocument();
    expect(capaDelBarrido().linea).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Lectora de QR' })).toBeInTheDocument();
  });
});

describe('horario sin entrenador (038a, criterio 7)', () => {
  it('el resultado de una asistencia sin clase dice «Sin entrenador asignado»', async () => {
    const base = registrada();
    servidor({ [RUTA_QR]: () => ({ estado: 201, cuerpo: { ...base, clase: { ...base.clase, id: null } } }) });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const resultado = await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(within(resultado).getByText('Sin entrenador asignado')).toBeInTheDocument();
    expect(within(resultado).getByText(/de 18:00 a 19:00/)).toBeInTheDocument();
  });

  it('con clase no lo dice', async () => {
    servidor({ [RUTA_QR]: () => ({ estado: 201, cuerpo: registrada() }) });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(screen.queryByText('Sin entrenador asignado')).not.toBeInTheDocument();
  });
});

describe('la clase extra y dos clases seguidas (045a, criterios 11, 13 y 24)', () => {
  async function marcar(respuesta: Record<string, unknown>) {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
      [RUTA_QR]: () => ({ estado: 201, cuerpo: respuesta }),
    });
    mostrar('/panel/asistencia');
    const usuario = userEvent.setup();
    await usuario.type(await screen.findByRole('textbox', { name: 'Lectora de QR' }), `${CONTENIDO}{Enter}`);
    return screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
  }

  it('una clase extra lo dice en la tarjeta verde, con su horario', async () => {
    const tarjeta = await marcar({ ...registrada(), claseExtra: true });
    expect(within(tarjeta).getByText('Clase extra')).toBeInTheDocument();
    expect(within(tarjeta).getByText('Clase de Jueves de 18:00 a 19:00')).toBeInTheDocument();
    expect(tarjeta).not.toHaveTextContent('También tiene clase');
  });

  it('con otra clase justo después, avisa que se marca aparte', async () => {
    const tarjeta = await marcar({ ...registrada(), siguienteClase: { horaInicio: '19:00', horaFin: '20:00' } });
    expect(tarjeta).toHaveTextContent('También tiene clase de 19:00 a 20:00: vuelve a marcarla a esa hora.');
    expect(tarjeta).not.toHaveTextContent('Clase extra');
  });
});
