import { resumenDeHorario } from '@aquagestion/contratos';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { CONTENIDO, TOKEN, carnetDePrueba } from '../carnet/pruebas-carnet';
import { misFotos, RUTA_MIS_FOTOS } from '../multimedia/pruebas-multimedia';

// spec 021c, criterios 87 a 93 y 117 (pruebas no protegidas): el inicio del alumno con la guía visual. La tarjeta del carnet (con QR, sin QR, sin
// matrícula, con error), el anillo de «Mi mensualidad», el calendario del mes de «Mi asistencia» (columnas, un ícono por registro, la marca de la
// autorizada y su leyenda, cambio de mes), la barra de nivel y las peticiones exactas. jsdom no aplica CSS ni animaciones: el aspecto, el foco, el
// desborde y el movimiento reducido se prueban con un navegador real en `e2e/pruebas/diseno.spec.ts`. La API se simula.

const RUTA_PANEL = 'GET /api/mi-panel';
const RUTA_NOVIEMBRE = 'GET /api/mi-panel/asistencias?mes=2026-11';
const RUTA_OCTUBRE = 'GET /api/mi-panel/asistencias?mes=2026-10';
const RUTA_PROGRESO = 'GET /api/mi-panel/progreso';
const RUTA_CIERRES = 'GET /api/mi-panel/cierres';
const RUTA_RECUPERABLES = 'GET /api/mi-panel/clases-recuperables';
const RUTA_RECUPERACIONES = 'GET /api/mi-panel/recuperaciones-agendadas';
const RUTA_CARNET = 'GET /api/mi-carnet';
const RUTA_CUENTA = 'GET /api/mi-cuenta';
const CUENTA_SIN_AVISO = {
  hoy: '2026-11-26',
  estado: 'SIN_AVISO',
  diasParaBloqueo: null,
  pagadoHasta: null,
  pagoRecibido: false,
  contacto: { telefono: null, whatsapp: null },
};
const UUID_EN_TEXTO = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;

const CLASES = [
  { diaSemana: 2, horaInicio: '18:00', horaFin: '19:00' },
  { diaSemana: 4, horaInicio: '19:00', horaFin: '20:00' },
];
const CLASE = { horaInicio: '18:00', horaFin: '19:00' };

function mensualidad(mes: string, extra: Record<string, unknown> = {}) {
  return {
    mes,
    plan: { nombre: 'Plan 12 clases' },
    clases: CLASES,
    clasesUsadas: 5,
    clasesTotales: 12,
    clasesRestantes: 7,
    desde: `${mes}-01`,
    hasta: mes === '2026-11' ? '2026-11-30' : `${mes}-28`,
    ...extra,
  };
}

function panelDe(mensualidadDelPanel: Record<string, unknown>, alumno: Record<string, unknown> = {}) {
  return {
    hoy: '2026-11-26',
    mesEnCurso: '2026-11',
    alumno: {
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      dni: '45678912',
      nivel: 'BASICO',
      edad: 11,
      estado: 'ALUMNO_ACTIVO',
      ...alumno,
    },
    mensualidad: { pagadoHasta: null, proximoInicio: null, ...mensualidadDelPanel },
    mesesDeAsistencia: ['2026-11', '2026-10'],
  };
}

const AL_DIA = panelDe({ estado: 'AL_DIA', actual: mensualidad('2026-11'), siguiente: null });

function asistencia(fecha: string, estadoLlegada: 'PUNTUAL' | 'TARDE', extra: Record<string, unknown> = {}) {
  return {
    tipo: 'ASISTENCIA',
    fecha,
    clase: CLASE,
    horaLlegada: estadoLlegada === 'PUNTUAL' ? '18:02' : '18:25',
    estadoLlegada,
    metodo: 'QR',
    registroPosterior: false,
    faltaCubierta: false,
    ...extra,
  };
}

const MATRICULA_DEL_MES = { clasesTotales: 12, clasesUsadas: 5, clasesRestantes: 7 };

function mes(mesDeLaApi: string, registros: unknown[]) {
  return { mes: mesDeLaApi, matricula: MATRICULA_DEL_MES, registros };
}

// Noviembre de 2026 empieza en domingo: el 3 es martes (columna 1) y el 1, domingo (columna 6).
const NOVIEMBRE = mes('2026-11', [
  asistencia('2026-11-03', 'PUNTUAL'),
  asistencia('2026-11-05', 'TARDE'),
  { tipo: 'FALTA', fecha: '2026-11-10', clase: CLASE },
  asistencia('2026-11-12', 'PUNTUAL', { registroPosterior: true, faltaCubierta: true }),
]);
// Octubre de 2026 empieza en jueves (columna 3).
const OCTUBRE = mes('2026-10', [{ tipo: 'FALTA', fecha: '2026-10-27', clase: CLASE }]);

function progresoDe(nivel: 'BASICO' | 'INTERMEDIO' | 'AVANZADO') {
  return {
    mesEnCurso: '2026-11',
    nivel,
    estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
    evaluaciones: [],
  };
}

function servidor(rutas: Parameters<typeof simularApi>[0] = {}, rol: Parameters<typeof sesionDe>[0] = 'ALUMNO') {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA_PANEL]: () => ({ estado: 200, cuerpo: AL_DIA }),
    [RUTA_NOVIEMBRE]: () => ({ estado: 200, cuerpo: NOVIEMBRE }),
    [RUTA_OCTUBRE]: () => ({ estado: 200, cuerpo: OCTUBRE }),
    [RUTA_PROGRESO]: () => ({ estado: 200, cuerpo: progresoDe('BASICO') }),
    [RUTA_CIERRES]: () => ({ estado: 200, cuerpo: { hoy: '2026-11-26', cierres: [] } }),
    [RUTA_RECUPERABLES]: () => ({ estado: 200, cuerpo: { hoy: '2026-11-26', claseRecuperables: [] } }),
    [RUTA_RECUPERACIONES]: () => ({ estado: 200, cuerpo: { hoy: '2026-11-26', recuperaciones: [] } }),
    [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos({ multimedia: [] }) }),
    'GET /api/mi-panel/comentarios': () => ({ estado: 200, cuerpo: { comentarios: [], hayMas: false } }),
    [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    // Spec 043a: la cuenta del alumno para el aviso (su contenido lo prueba `cuenta/Cuenta.test.tsx`); aquí no hay aviso.
    [RUTA_CUENTA]: () => ({ estado: 200, cuerpo: CUENTA_SIN_AVISO }),
    ...rutas,
  });
}

/** La tarjeta del carnet del inicio, ya cargada. */
async function tarjetaDelCarnet() {
  return screen.findByRole('region', { name: 'Carnet digital' });
}

async function asistenciaDelMes() {
  const region = await screen.findByRole('region', { name: 'Mi asistencia' });
  await within(region).findByTestId('calendario-del-mes');
  return region;
}

/** La celda de un día del calendario y su columna (0 = lunes … 6 = domingo). */
function celda(calendario: HTMLElement, dia: number) {
  const elemento = calendario.querySelector<HTMLElement>(`[data-dia="${dia}"]`);
  if (!elemento) throw new Error(`No hay celda para el día ${dia}`);
  return { elemento, columna: Array.from(elemento.parentElement!.children).indexOf(elemento) % 7 };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('la tarjeta del carnet (criterio 88)', () => {
  it('con QR: el QR, el plan, el horario y la vigencia, y «Ver el carnet en grande» hacia «Mi carnet»', async () => {
    servidor();
    mostrar('/panel');
    const tarjeta = await tarjetaDelCarnet();
    expect(await within(tarjeta).findByRole('img', { name: 'Código QR del carnet' })).toBeInTheDocument();
    expect(tarjeta).toHaveTextContent('Plan 3 veces');
    expect(tarjeta).toHaveTextContent(
      resumenDeHorario(carnetDePrueba().matricula.clases as Parameters<typeof resumenDeHorario>[0]),
    );
    expect(tarjeta).toHaveTextContent('Del 01/11/2026 al 30/11/2026 (vigente hoy)');
    const enlace = within(tarjeta).getByRole('link', { name: 'Ver el carnet en grande' });
    expect(enlace).toHaveAttribute('href', '/panel/mi-carnet');
  });

  it('no repite el nombre, la academia, el DNI ni la foto, y el token del QR no está en la pantalla', async () => {
    servidor({
      [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba({ foto: 'data:image/jpeg;base64,/9j/4AAQ' }) }),
    });
    mostrar('/panel');
    const tarjeta = await tarjetaDelCarnet();
    await within(tarjeta).findByRole('img', { name: 'Código QR del carnet' });
    expect(tarjeta.textContent).not.toMatch(/Lucía|Prado|Los Delfines|45678912/);
    expect(within(tarjeta).queryByRole('img', { name: /Foto/ })).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(document.body.innerHTML).not.toContain(CONTENIDO);
  });

  it('el enlace no se llama «Mi carnet»: el único enlace con ese nombre es el del menú', async () => {
    servidor();
    mostrar('/panel');
    await tarjetaDelCarnet();
    const enlaces = screen.getAllByRole('link', { name: /Mi carnet/ });
    expect(enlaces).toHaveLength(1);
    expect(
      within(screen.getByRole('navigation', { name: 'Menú principal' })).getByRole('link', { name: /Mi carnet/ }),
    ).toBe(enlaces[0]);
  });

  it('mientras carga: texto solo para lectores «Cargando el carnet…» y ningún status', async () => {
    servidor({ [RUTA_CARNET]: () => new Promise(() => undefined) });
    mostrar('/panel');
    const tarjeta = await tarjetaDelCarnet();
    const texto = within(tarjeta).getByText('Cargando el carnet…');
    expect(texto).toHaveClass('sr-only');
    expect(within(tarjeta).queryByRole('status')).not.toBeInTheDocument();
    expect(within(tarjeta).getByRole('link', { name: 'Ver el carnet en grande' })).toBeInTheDocument();
  });

  it('sin QR dice que lo generen en recepción y no dibuja ninguna imagen', async () => {
    servidor({ [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba({ qr: null }) }) });
    mostrar('/panel');
    const tarjeta = await tarjetaDelCarnet();
    expect(await within(tarjeta).findByText('QR sin generar: pide en recepción que lo generen')).toBeInTheDocument();
    expect(within(tarjeta).queryByRole('img', { name: 'Código QR del carnet' })).not.toBeInTheDocument();
    expect(within(tarjeta).getByRole('link', { name: 'Ver el carnet en grande' })).toHaveAttribute(
      'href',
      '/panel/mi-carnet',
    );
  });

  it('sin matrícula dice «Sin matrícula registrada.» y conserva el enlace', async () => {
    servidor({ [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba({ matricula: null }) }) });
    mostrar('/panel');
    const tarjeta = await tarjetaDelCarnet();
    expect(await within(tarjeta).findByText('Sin matrícula registrada.')).toBeInTheDocument();
    expect(within(tarjeta).queryByText('Plan')).not.toBeInTheDocument();
    expect(within(tarjeta).getByRole('link', { name: 'Ver el carnet en grande' })).toBeInTheDocument();
  });

  it('con la matrícula no vigente hoy lo dice con texto', async () => {
    const base = carnetDePrueba();
    servidor({
      [RUTA_CARNET]: () => ({
        estado: 200,
        cuerpo: carnetDePrueba({ matricula: { ...base.matricula, vigenteHoy: false } }),
      }),
    });
    mostrar('/panel');
    const tarjeta = await tarjetaDelCarnet();
    expect(await within(tarjeta).findByText('(no vigente hoy)')).toBeInTheDocument();
  });

  it('su encabezado usa el color de los encabezados, con texto blanco (spec 048a, criterio 16)', async () => {
    servidor();
    mostrar('/panel');
    const tarjeta = await tarjetaDelCarnet();
    const titulo = within(tarjeta).getByRole('heading', { name: 'Carnet digital' });
    expect(titulo).toHaveClass('text-sobre-aqua');
    expect(titulo.closest('section > div')).toHaveClass('bg-encabezado');
    expect(titulo.closest('section > div')).not.toHaveClass('bg-aqua-profundo');
  });

  it('con un error (404) dice «No se pudo cargar el carnet.» como texto, sin alert, y conserva el enlace', async () => {
    servidor({ [RUTA_CARNET]: () => error('NO_ENCONTRADO', 404) });
    mostrar('/panel');
    const tarjeta = await tarjetaDelCarnet();
    expect(await within(tarjeta).findByText('No se pudo cargar el carnet.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(tarjeta).getByRole('link', { name: 'Ver el carnet en grande' })).toBeInTheDocument();
    // El resto del inicio no se ve afectado.
    expect(await screen.findByRole('region', { name: 'Mis datos' })).toBeInTheDocument();
  });
});

describe('«Mi mensualidad» con anillo (criterio 89)', () => {
  it('con mensualidad actual: el anillo se llama «Usó 5 de 12 clases» y dice 5/12, y el detalle queda en la misma región', async () => {
    servidor();
    mostrar('/panel');
    const region = await screen.findByRole('region', { name: 'Mi mensualidad' });
    expect(within(region).getByRole('img', { name: 'Usó 5 de 12 clases' })).toBeInTheDocument();
    expect(within(region).getByText('5/12')).toBeInTheDocument();
    expect(within(region).getByText('Al día')).toBeInTheDocument();
    expect(region).toHaveTextContent('Plan 12 clases');
    expect(region).toHaveTextContent('Clases: 5 de 12 usadas · te quedan 7');
    expect(region).toHaveTextContent('Vence el 30/11/2026');
    expect(
      within(within(region).getByRole('list', { name: 'Días y horas de tus clases' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Martes 18:00 a 19:00', 'Jueves 19:00 a 20:00']);
  });

  it('el anillo usa los números de la API aunque las clases usadas superen el total', async () => {
    servidor({
      [RUTA_PANEL]: () => ({
        estado: 200,
        cuerpo: panelDe({
          estado: 'AL_DIA',
          actual: mensualidad('2026-11', { clasesUsadas: 14, clasesTotales: 12, clasesRestantes: 0 }),
          siguiente: null,
        }),
      }),
    });
    mostrar('/panel');
    const region = await screen.findByRole('region', { name: 'Mi mensualidad' });
    expect(within(region).getByRole('img', { name: 'Usó 14 de 12 clases' })).toBeInTheDocument();
    expect(within(region).getByText('14/12')).toBeInTheDocument();
  });

  it.each([
    [
      'inscrito solo para el mes siguiente',
      panelDe({
        estado: null,
        actual: null,
        siguiente: { ...mensualidad('2026-12', { clasesUsadas: 0, clasesRestantes: 12 }), estado: 'PAGADA' },
      }),
      'Tu mensualidad empieza el 01/12/2026',
    ],
    [
      'sin ninguna mensualidad',
      panelDe({ estado: null, actual: null, siguiente: null }),
      'No tienes una mensualidad vigente. Acércate a recepción',
    ],
    [
      'inactivo',
      panelDe({ estado: null, actual: null, siguiente: null }, { estado: 'INACTIVO' }),
      'Tu cuenta está inactiva en la academia. Acércate a recepción',
    ],
  ])(
    '%s: «Mi mensualidad» como hoy y sin anillo; el carnet y el calendario se dibujan igual',
    async (_caso, panel, texto) => {
      servidor({ [RUTA_PANEL]: () => ({ estado: 200, cuerpo: panel }) });
      mostrar('/panel');
      const region = await screen.findByRole('region', { name: 'Mi mensualidad' });
      expect(region).toHaveTextContent(texto);
      expect(within(region).queryByRole('img')).not.toBeInTheDocument();
      expect(within(region).queryByText(/^\d+\/\d+$/)).not.toBeInTheDocument();
      expect(await tarjetaDelCarnet()).toBeInTheDocument();
      await asistenciaDelMes();
    },
  );
});

describe('el calendario de «Mi asistencia» (criterio 90)', () => {
  it('es decorativo (aria-hidden), va entre los totales y la lista y no cambia los totales ni la lista', async () => {
    servidor();
    mostrar('/panel');
    const region = await asistenciaDelMes();
    const calendario = within(region).getByTestId('calendario-del-mes');
    expect(calendario).toHaveAttribute('aria-hidden', 'true');
    const totales = region.querySelector('dl')!;
    const lista = within(region).getByRole('list', { name: 'Asistencia de noviembre de 2026' });
    expect(totales.compareDocumentPosition(calendario) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(calendario.compareDocumentPosition(lista) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // La lista (versión para lectores) sigue con una fila por registro y sus textos de hoy.
    expect(within(lista).getAllByRole('listitem')).toHaveLength(4);
    expect(within(totales.parentElement!).getAllByText('Puntual', { selector: 'dt' })).toHaveLength(1);
    // Los lectores de pantalla no ven el calendario: sus días no son accesibles.
    expect(within(region).queryByRole('grid')).not.toBeInTheDocument();
    expect(within(region).queryByRole('table')).not.toBeInTheDocument();
  });

  it('la fila de iniciales va de lunes a domingo y los días del mes caen en su columna, sin depender del reloj del equipo', async () => {
    // El reloj del navegador marca otro mes y otra zona: el calendario sale del texto «AAAA-MM» de la API.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-15T15:00:00.000Z') });
    servidor();
    mostrar('/panel');
    const calendario = within(await asistenciaDelMes()).getByTestId('calendario-del-mes');
    const iniciales = Array.from(calendario.querySelector('.grid')!.children)
      .slice(0, 7)
      .map((e) => e.textContent);
    expect(iniciales).toEqual(['L', 'M', 'M', 'J', 'V', 'S', 'D']);
    expect(celda(calendario, 1).columna).toBe(6);
    expect(celda(calendario, 2).columna).toBe(0);
    expect(celda(calendario, 3).columna).toBe(1);
    expect(celda(calendario, 30).columna).toBe(0);
    expect(calendario.querySelectorAll('[data-dia]')).toHaveLength(30);
    expect(calendario.querySelector('[data-dia="31"]')).toBeNull();
  });

  it('cada día con registros lleva su estado y un ícono por registro; los demás días, ninguno', async () => {
    servidor();
    mostrar('/panel');
    const calendario = within(await asistenciaDelMes()).getByTestId('calendario-del-mes');
    expect(celda(calendario, 3).elemento).toHaveAttribute('data-estado', 'PUNTUAL');
    expect(celda(calendario, 5).elemento).toHaveAttribute('data-estado', 'TARDE');
    expect(celda(calendario, 10).elemento).toHaveAttribute('data-estado', 'FALTA');
    expect(celda(calendario, 12).elemento).toHaveAttribute('data-estado', 'PUNTUAL');
    for (const dia of [3, 5, 10, 12]) expect(celda(calendario, dia).elemento.querySelectorAll('svg')).toHaveLength(1);
    expect(celda(calendario, 4).elemento).not.toHaveAttribute('data-estado');
    expect(celda(calendario, 4).elemento.querySelectorAll('svg')).toHaveLength(0);
    expect(calendario.querySelectorAll('[data-estado]')).toHaveLength(4);
    // Ninguna marca de autorizada ni su leyenda si el mes no tiene alguna.
    expect(calendario.querySelectorAll('[data-autorizada]')).toHaveLength(0);
    expect(calendario).not.toHaveTextContent('Autorizada fuera de horario');
  });

  it('un día con dos registros lleva dos íconos y el fondo del primero de la lista', async () => {
    servidor({
      [RUTA_NOVIEMBRE]: () => ({
        estado: 200,
        cuerpo: mes('2026-11', [
          { tipo: 'FALTA', fecha: '2026-11-17', clase: CLASE },
          asistencia('2026-11-17', 'TARDE', { clase: { horaInicio: '19:00', horaFin: '20:00' } }),
        ]),
      }),
    });
    mostrar('/panel');
    const calendario = within(await asistenciaDelMes()).getByTestId('calendario-del-mes');
    const dia = celda(calendario, 17).elemento;
    expect(dia.querySelectorAll('svg')).toHaveLength(2);
    expect(dia).toHaveAttribute('data-estado', 'FALTA');
  });

  it('la leyenda dice «Puntual», «Tarde» y «Falta»', async () => {
    servidor();
    mostrar('/panel');
    const calendario = within(await asistenciaDelMes()).getByTestId('calendario-del-mes');
    for (const palabra of ['Puntual', 'Tarde', 'Falta']) expect(calendario).toHaveTextContent(palabra);
  });

  it('una asistencia autorizada lleva el ícono de su llegada, la marca ámbar en su celda y la línea «Autorizada fuera de horario» en la leyenda', async () => {
    servidor({
      [RUTA_NOVIEMBRE]: () => ({
        estado: 200,
        cuerpo: mes('2026-11', [
          asistencia('2026-11-03', 'PUNTUAL'),
          asistencia('2026-11-19', 'TARDE', { fueraDeHorario: true }),
        ]),
      }),
    });
    mostrar('/panel');
    const region = await asistenciaDelMes();
    const calendario = within(region).getByTestId('calendario-del-mes');
    const autorizada = celda(calendario, 19).elemento;
    expect(autorizada).toHaveAttribute('data-autorizada', 'true');
    expect(autorizada).toHaveAttribute('data-estado', 'TARDE');
    expect(autorizada.querySelectorAll('svg')).toHaveLength(1);
    expect(celda(calendario, 3).elemento).not.toHaveAttribute('data-autorizada');
    expect(calendario.querySelectorAll('[data-autorizada]')).toHaveLength(1);
    expect(calendario).toHaveTextContent('Autorizada fuera de horario');
    // La lista del mes dice lo mismo para los lectores, acotada a la fila del día.
    const fila = within(region)
      .getAllByRole('listitem')
      .find((li) => li.textContent?.includes('19/11/2026'))!;
    expect(within(fila).getByText('Autorizada fuera de horario')).toBeInTheDocument();
  });

  it('al cambiar de mes el calendario es el del mes nuevo', async () => {
    servidor();
    mostrar('/panel');
    const region = await asistenciaDelMes();
    const usuario = userEvent.setup();
    await usuario.selectOptions(within(region).getByLabelText('Mes'), '2026-10');
    await within(region).findByRole('list', { name: 'Asistencia de octubre de 2026' });
    await waitFor(() =>
      expect(celda(within(region).getByTestId('calendario-del-mes'), 27).elemento).toHaveAttribute(
        'data-estado',
        'FALTA',
      ),
    );
    const calendario = within(region).getByTestId('calendario-del-mes');
    expect(calendario.querySelectorAll('[data-dia]')).toHaveLength(31);
    // Octubre de 2026 empieza en jueves.
    expect(celda(calendario, 1).columna).toBe(3);
    expect(calendario.querySelectorAll('[data-estado]')).toHaveLength(1);
    expect(celda(calendario, 3).elemento).not.toHaveAttribute('data-estado');
  });

  it('un mes sin registros dibuja el calendario sin marcas y conserva la frase de hoy', async () => {
    servidor({ [RUTA_NOVIEMBRE]: () => ({ estado: 200, cuerpo: mes('2026-11', []) }) });
    mostrar('/panel');
    const region = await asistenciaDelMes();
    const calendario = within(region).getByTestId('calendario-del-mes');
    expect(calendario.querySelectorAll('[data-estado]')).toHaveLength(0);
    expect(calendario.querySelectorAll('svg')).toHaveLength(3); // solo los de la leyenda
    expect(region).toHaveTextContent('No hay asistencias ni faltas en noviembre de 2026');
  });
});

describe('«Mi progreso» con la barra de nivel (criterio 91)', () => {
  it.each([
    ['BASICO', 33, 'Básico · 1 de 3'],
    ['INTERMEDIO', 67, 'Intermedio · 2 de 3'],
    ['AVANZADO', 100, 'Avanzado · 3 de 3'],
  ] as const)('el nivel %s: la barra «Nivel general» al %i %% con el texto «%s»', async (nivel, porcentaje, texto) => {
    servidor({ [RUTA_PROGRESO]: () => ({ estado: 200, cuerpo: progresoDe(nivel) }) });
    mostrar('/panel');
    // La carga y la sección ya cargada son dos elementos distintos: se espera la barra y luego se busca la región.
    const barra = await screen.findByRole('progressbar', { name: 'Nivel general' });
    const region = screen.getByRole('region', { name: 'Mi progreso' });
    expect(region).toContainElement(barra);
    expect(barra).toHaveAttribute('aria-valuenow', String(porcentaje));
    expect(region).toHaveTextContent(texto);
    // Sigue el «Nivel: …» de hoy, y la barra va después de él.
    const nivelEnTexto = within(region).getByText(/^Nivel: /);
    expect(nivelEnTexto.compareDocumentPosition(barra) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('no hay más barras de nivel en el inicio (solo «Mi progreso» la tiene)', async () => {
    servidor();
    mostrar('/panel');
    await screen.findByRole('progressbar', { name: 'Nivel general' });
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
  });
});

describe('las peticiones del inicio del alumno (criterio 93)', () => {
  it('el Alumno pide lo de hoy más GET /api/mi-carnet, una vez, sin ningún id y sin consultas periódicas', async () => {
    const api = servidor();
    mostrar('/panel');
    await tarjetaDelCarnet();
    await asistenciaDelMes();
    await screen.findByRole('progressbar', { name: 'Nivel general' });
    // Se deja pasar el tiempo para que cualquier consulta periódica o repetida tuviera ocasión de salir.
    await new Promise((resolver) => setTimeout(resolver, 100));
    const pedidas = api.mock.calls.map(([url, opciones]) => `${opciones?.method ?? 'GET'} ${url}`);
    expect([...new Set(pedidas)].sort()).toEqual(
      [
        'GET /api/mi-academia',
        'GET /api/sesion',
        RUTA_CARNET,
        // Spec 043a, criterio 20: el aviso de la cuenta.
        RUTA_CUENTA,
        RUTA_CIERRES,
        // Spec 045b, criterio 32: el aviso de las clases por programar.
        'GET /api/mi-panel/clases-por-programar',
        // Spec 041a, criterio 34: los comentarios de «Mi progreso».
        'GET /api/mi-panel/comentarios',
        RUTA_MIS_FOTOS,
        RUTA_NOVIEMBRE,
        RUTA_PANEL,
        RUTA_PROGRESO,
        RUTA_RECUPERABLES,
        RUTA_RECUPERACIONES,
      ].sort(),
    );
    expect(llamadas(api, RUTA_CARNET)).toHaveLength(1);
    for (const url of api.mock.calls.map(([u]) => u)) expect(url).not.toMatch(UUID_EN_TEXTO);
  });

  it.each(['ADMIN', 'SECRETARIA', 'ENTRENADOR'] as const)(
    'el rol %s no pide ninguna ruta del panel del alumno ni su carnet',
    async (rol) => {
      const api = servidor({}, rol);
      mostrar('/panel');
      await screen.findByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' });
      await new Promise((resolver) => setTimeout(resolver, 50));
      const pedidas = api.mock.calls.map(([url]) => url);
      for (const url of pedidas) {
        expect(url, url).not.toMatch(/\/api\/(mi-panel|mi-carnet|mi-cuenta)/);
      }
      expect(screen.queryByRole('region', { name: 'Carnet digital' })).not.toBeInTheDocument();
    },
  );
});
