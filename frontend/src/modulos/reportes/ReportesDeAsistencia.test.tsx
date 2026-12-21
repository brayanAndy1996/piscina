import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, mostrar, rutaActual, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// spec 034, criterios 35 a 39 (pruebas no protegidas): R4, R5 y R7 en «Reportes» (grupo «Asistencia y operación») y «Asistencia de mis clases» del entrenador: el
// selector en dos grupos, los filtros con sus valores por omisión, los resultados, el buscador de alumno de R5, los filtros rápidos de R7, las descargas y quién ve
// qué. jsdom no aplica CSS: los 360 px se miran en el navegador. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_LUCIA = 'd1111111-1111-4111-8111-111111111111';
const ID_MARCO = 'd2222222-2222-4222-8222-222222222222';
const ID_C1 = 'c1111111-1111-4111-8111-111111111111';
const ID_C2 = 'c2222222-2222-4222-8222-222222222222';
const ID_C3 = 'c3333333-3333-4333-8333-333333333333';
const ID_PLAN = 'a1111111-1111-4111-8111-111111111111';
const ID_ENTRENADOR = 'e1111111-1111-4111-8111-111111111111';
const ID_OTRO_ENTRENADOR = 'e2222222-2222-4222-8222-222222222222';
// Domingo 20/12/2026 10:00 en Lima.
const AHORA = new Date('2026-12-20T15:00:00.000Z');
const GENERADO = '2026-12-20T15:42:00.000Z';

const JORGE = { nombres: 'Jorge', apellidos: 'Salazar Ruiz' };
const ANA = { nombres: 'Ana', apellidos: 'Paredes Díaz' };
const CLASE_1 = { id: ID_C1, nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' };
const CLASE_2 = { id: ID_C2, nivel: 'INTERMEDIO', diaSemana: 3, horaInicio: '19:00', horaFin: '20:00' };
const CLASE_3 = { id: ID_C3, nivel: 'AVANZADO', diaSemana: 5, horaInicio: '18:00', horaFin: '19:00' };

const REPORTES_DE_ADMIN = [
  'ASISTENCIA_GENERAL',
  'ASISTENCIA_ALUMNO',
  'MENSUALIDADES',
  // R10, R11, R13 y R15 llegan con la 034b: la pantalla todavía no los conoce y no los muestra.
  'CLASES_PARTICULARES',
  'OCUPACION_AFORO',
  'EXCEPCIONES',
  'CIERRES_RECUPERACIONES',
];

const OPCIONES_DE_ASISTENCIA = {
  reportes: REPORTES_DE_ADMIN,
  clases: [
    { ...CLASE_1, activa: true, entrenador: JORGE },
    { ...CLASE_2, activa: true, entrenador: ANA },
    { ...CLASE_3, activa: false, entrenador: JORGE },
  ],
  entrenadores: [
    { id: ID_ENTRENADOR, ...JORGE },
    { id: ID_OTRO_ENTRENADOR, ...ANA },
  ],
  planes: [
    { id: ID_PLAN, nombre: 'Básico mensual', activo: true },
    { id: 'a2222222-2222-4222-8222-222222222222', nombre: 'Intermedio 2026', activo: false },
  ],
};
const OPCIONES_DE_SECRETARIA = { ...OPCIONES_DE_ASISTENCIA, reportes: REPORTES_DE_ADMIN.slice(0, 3) };
const OPCIONES_DEL_ENTRENADOR = {
  reportes: ['ASISTENCIA_GENERAL'],
  clases: [
    { ...CLASE_1, activa: true, entrenador: JORGE },
    { ...CLASE_3, activa: true, entrenador: JORGE },
  ],
  entrenadores: [{ id: ID_ENTRENADOR, ...JORGE }],
  planes: [],
};

const OPCIONES_DE_DINERO = {
  reportes: ['INGRESOS', 'DESCUENTOS'],
  personas: [{ id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' }],
  planes: [{ id: ID_PLAN, nombre: 'Básico mensual', activo: true }],
  entrenadores: [],
  codigos: ['AMIGOS10'],
};

function cabecera(reporte: string, desde: string, hasta: string, extra: Record<string, unknown> = {}) {
  return { reporte, desde, hasta, generadoEn: GENERADO, alcance: 'TODO', filtros: null, ...extra };
}

function sesion(extra: Record<string, unknown> = {}) {
  return {
    fecha: '2026-12-14',
    tipo: 'NORMAL',
    clase: CLASE_1,
    horaInicio: '18:00',
    horaFin: '19:00',
    entrenador: JORGE,
    aforo: 20,
    asistentes: 15,
    puntuales: 12,
    tardes: 3,
    deOtroHorario: 1,
    recuperando: 0,
    faltas: 2,
    porcentajeOcupacion: '75.0',
    ...extra,
  };
}

function asistenciaGeneral(
  sesiones = [
    sesion(),
    sesion({
      fecha: '2026-12-16',
      tipo: 'RECUPERACION_CIERRE',
      horaInicio: '17:00',
      horaFin: '18:00',
      asistentes: 9,
      puntuales: 7,
      tardes: 2,
      deOtroHorario: 0,
      recuperando: 4,
      faltas: 0,
      porcentajeOcupacion: '45.0',
    }),
  ],
  extra: Record<string, unknown> = {},
) {
  return {
    ...cabecera('ASISTENCIA_GENERAL', '2026-12-01', '2026-12-20'),
    sesiones,
    porClase:
      sesiones.length === 0
        ? []
        : [
            {
              clase: CLASE_1,
              entrenador: JORGE,
              aforo: 20,
              sesiones: 2,
              asistentes: 24,
              puntuales: 19,
              tardes: 5,
              deOtroHorario: 1,
              recuperando: 4,
              faltas: 2,
              promedioPorSesion: '12.0',
              porcentajeOcupacion: '60.0',
            },
          ],
    totales: {
      sesiones: sesiones.length,
      asistentes: 24,
      puntuales: 19,
      tardes: 5,
      deOtroHorario: 1,
      recuperando: 4,
      faltas: 2,
      promedioPorSesion: '12.0',
      porcentajeOcupacion: '60.0',
    },
    ...extra,
  };
}

const CERO = { asistencias: 0, puntuales: 0, tardes: 0, faltas: 0, qr: 0, manuales: 0 };

function asistenciaAlumno(extra: Record<string, unknown> = {}) {
  const clase = { horaInicio: '18:00', horaFin: '19:00' };
  return {
    ...cabecera('ASISTENCIA_ALUMNO', '2026-11', '2026-12'),
    alumno: { nombres: 'Lucía', apellidos: 'Benites Rojas', nivel: 'BASICO', estado: 'ALUMNO_ACTIVO' },
    meses: [
      { mes: '2026-11', matricula: null, registros: [], totales: CERO },
      {
        mes: '2026-12',
        matricula: { clasesTotales: 8, clasesUsadas: 3, clasesRestantes: 5 },
        registros: [
          {
            tipo: 'ASISTENCIA',
            fecha: '2026-12-14',
            clase,
            horaLlegada: '18:02',
            estadoLlegada: 'PUNTUAL',
            metodo: 'QR',
            registroPosterior: false,
            faltaCubierta: false,
          },
          {
            tipo: 'ASISTENCIA',
            fecha: '2026-12-16',
            clase,
            horaLlegada: '18:20',
            estadoLlegada: 'TARDE',
            metodo: 'MANUAL',
            registroPosterior: true,
            faltaCubierta: true,
            recuperacion: { fechaCerrada: '2026-12-09' },
          },
          { tipo: 'FALTA', fecha: '2026-12-18', clase },
        ],
        totales: { asistencias: 2, puntuales: 1, tardes: 1, faltas: 1, qr: 1, manuales: 1 },
      },
    ],
    totales: { asistencias: 2, puntuales: 1, tardes: 1, faltas: 1, qr: 1, manuales: 1 },
    ...extra,
  };
}

function alumnoDeMensualidades(extra: Record<string, unknown> = {}) {
  return {
    alumnoId: ID_LUCIA,
    nombres: 'Lucía',
    apellidos: 'Benites Rojas',
    nivel: 'BASICO',
    estado: 'AL_DIA',
    mesPagado: true,
    mensualidad: {
      mes: '2026-12',
      plan: { nombre: 'Básico mensual' },
      clases: [
        { diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
        { diaSemana: 3, horaInicio: '18:00', horaFin: '19:00' },
      ],
      clasesUsadas: 3,
      clasesTotales: 8,
    },
    siguiente: null,
    ...extra,
  };
}

function mensualidades(extra: Record<string, unknown> = {}) {
  return {
    ...cabecera('MENSUALIDADES', '2026-12', '2026-12'),
    alumnos: [
      alumnoDeMensualidades(),
      alumnoDeMensualidades({
        alumnoId: ID_MARCO,
        nombres: 'Marco',
        apellidos: 'Huamán Paz',
        estado: 'VENCIDO',
        mesPagado: false,
        siguiente: { mes: '2027-01', estado: 'EN_VERIFICACION' },
      }),
    ],
    totales: { AL_DIA: 1, POR_VENCER: 0, VENCIDO: 1, PENDIENTE_VERIFICACION: 0, conMesPagado: 1 },
    ...extra,
  };
}

type Manejador = () => { estado: number; cuerpo?: unknown } | Promise<{ estado: number; cuerpo?: unknown }>;

interface Configuracion {
  rol?: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO';
  opcionesDeAsistencia?: Manejador;
  opcionesDeDinero?: Manejador;
  general?: (url: string) => ReturnType<Manejador>;
  alumno?: (url: string) => ReturnType<Manejador>;
  mensualidades?: (url: string) => ReturnType<Manejador>;
  busqueda?: (cuerpo: unknown) => { estado: number; cuerpo?: unknown };
  archivo?: (url: string) => Response | Promise<Response>;
}

function archivoDeLaApi(url: string) {
  const extension = /\/(xlsx|pdf)(\?|$)/.exec(url)?.[1] ?? 'pdf';
  const ruta = /^\/api\/reportes\/([a-z-]+)\//.exec(url)?.[1] ?? 'reporte';
  return new Response('contenido', {
    status: 200,
    headers: {
      'Content-Type':
        extension === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf',
      'Content-Disposition': `attachment; filename="delfines-${ruta}-2026-12-01-al-2026-12-20.${extension}"`,
    },
  });
}

function servidor(cfg: Configuracion = {}) {
  const rol = cfg.rol ?? 'ADMIN';
  const base = simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: null } }),
    'POST /api/alumnos/buscar': (cuerpo) =>
      (
        cfg.busqueda ??
        (() => ({
          estado: 200,
          cuerpo: {
            alumnos: [
              {
                id: ID_LUCIA,
                nombres: 'Lucía',
                apellidos: 'Benites Rojas',
                dni: '70123456',
                estado: 'ALUMNO_ACTIVO',
                nivel: 'BASICO',
                tieneFoto: false,
              },
            ],
            hayMas: false,
          },
        }))
      )(cuerpo),
  });
  const respuestaPorOmision: Record<string, Manejador> = {
    '/api/reportes/opciones': cfg.opcionesDeDinero ?? (() => ({ estado: 200, cuerpo: OPCIONES_DE_DINERO })),
    '/api/reportes/opciones-asistencia':
      cfg.opcionesDeAsistencia ??
      (() => ({
        estado: 200,
        cuerpo:
          rol === 'ENTRENADOR'
            ? OPCIONES_DEL_ENTRENADOR
            : rol === 'SECRETARIA'
              ? OPCIONES_DE_SECRETARIA
              : OPCIONES_DE_ASISTENCIA,
      })),
  };
  const lecturas: Record<string, (url: string) => ReturnType<Manejador>> = {
    '/api/reportes/asistencia-general': cfg.general ?? (() => ({ estado: 200, cuerpo: asistenciaGeneral() })),
    '/api/reportes/asistencia-alumno': cfg.alumno ?? (() => ({ estado: 200, cuerpo: asistenciaAlumno() })),
    '/api/reportes/mensualidades': cfg.mensualidades ?? (() => ({ estado: 200, cuerpo: mensualidades() })),
  };
  const archivo = cfg.archivo ?? archivoDeLaApi;

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, opciones?: RequestInit) => {
      if (/^\/api\/reportes\/[a-z-]+\/(xlsx|pdf)(\?|$)/.test(url)) return Promise.resolve(archivo(url));
      const ruta = url.split('?')[0] ?? url;
      const lectura = respuestaPorOmision[ruta] ? () => respuestaPorOmision[ruta]!() : lecturas[ruta];
      if (!lectura) return base(url, opciones);
      return Promise.resolve(lectura(url)).then(
        ({ estado, cuerpo }) =>
          new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } }),
      );
    }),
  );
}

/** Las direcciones que se pidieron a `/api/reportes`, en orden. */
function pedidos(): string[] {
  const direcciones: string[] = [];
  for (const [url] of vi.mocked(fetch).mock.calls) {
    if (typeof url === 'string' && url.startsWith('/api/reportes')) direcciones.push(url);
  }
  return direcciones;
}

async function abrir(cfg: Configuracion = {}, ruta = '/panel/reportes') {
  servidor(cfg);
  mostrar(ruta);
  await screen.findByRole('heading', {
    level: 1,
    name: ruta === '/panel/reportes' ? 'Reportes' : 'Asistencia de mis clases',
  });
  if (ruta === '/panel/reportes') await screen.findByLabelText('Reporte', { selector: 'select' });
  else await screen.findByRole('form', { name: 'Filtros de Asistencia general' });
}

/** «Reportes» con «Asistencia general» elegido (el primer reporte del selector es el de dinero). */
async function abrirGeneral(cfg: Configuracion = {}) {
  await abrir(cfg);
  await elegir('ASISTENCIA_GENERAL');
}

async function elegir(reporte: string) {
  await userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), reporte);
}

const verReporte = () => userEvent.click(screen.getByRole('button', { name: 'Ver reporte' }));

let entregas: { clicks: string[] };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
  simularUrlLocal();
  const clicks: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push(this.download);
  });
  entregas = { clicks };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('el selector en dos grupos (criterio 35)', () => {
  it('el administrador ve «Dinero» y «Asistencia y operación», y no los reportes que la pantalla todavía no conoce', async () => {
    await abrir();
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    const grupos = within(selector)
      .getAllByRole('group')
      .map((grupo) => [
        grupo.getAttribute('label'),
        within(grupo)
          .getAllByRole('option')
          .map((opcion) => opcion.textContent),
      ]);
    expect(grupos).toEqual([
      ['Dinero', ['Ingresos y finanzas', 'Uso de descuentos']],
      ['Asistencia y operación', ['Asistencia general', 'Asistencia por alumno', 'Mensualidades']],
    ]);
    expect(pedidos()).toEqual(['/api/reportes/opciones', '/api/reportes/opciones-asistencia']);
  });

  it('la secretaria ve en «Asistencia y operación» solo R4, R5 y R7, y sin el aviso de «tus cajas» en ellos', async () => {
    await abrir({ rol: 'SECRETARIA' });
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    expect(
      within(selector)
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual([
      'Ingresos y finanzas',
      'Uso de descuentos',
      'Asistencia general',
      'Asistencia por alumno',
      'Mensualidades',
    ]);
    expect(screen.getByText('Ves solo tus cajas.')).toBeInTheDocument();
    await elegir('ASISTENCIA_GENERAL');
    expect(screen.queryByText('Ves solo tus cajas.')).not.toBeInTheDocument();
  });

  it('si fallan las opciones de asistencia, los reportes de dinero se siguen mostrando', async () => {
    await abrir({ opcionesDeAsistencia: () => error('ERROR_INTERNO', 500) });
    expect(await screen.findByText(/No se pudieron cargar los reportes de asistencia y operación/)).toBeInTheDocument();
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    expect(
      within(selector)
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Ingresos y finanzas', 'Uso de descuentos']);
    expect(screen.getByRole('form', { name: 'Filtros de Ingresos y finanzas' })).toBeInTheDocument();
  });

  it('si fallan las opciones de dinero, los de asistencia se siguen mostrando', async () => {
    await abrir({ opcionesDeDinero: () => error('ERROR_INTERNO', 500) });
    expect(await screen.findByText(/No se pudieron cargar los reportes de dinero/)).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Filtros de Asistencia general' })).toBeInTheDocument();
  });

  it('un 403 en las opciones de asistencia deja la pantalla sin ninguna opción ni cifra', async () => {
    servidor({ opcionesDeAsistencia: () => error('SIN_PERMISO', 403) });
    mostrar('/panel/reportes');
    expect(await screen.findByText('No se pueden mostrar los reportes.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver reporte' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Reporte', { selector: 'select' })).not.toBeInTheDocument();
  });
});

describe('R4 · Asistencia general (criterios 35 y 36)', () => {
  it('los filtros llevan sus valores por omisión (el mes en curso hasta hoy) y las opciones de la API', async () => {
    await abrirGeneral();
    expect(screen.getByRole('heading', { level: 1, name: 'Reportes' })).toBeInTheDocument();
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-20');
    expect(screen.getByLabelText('Clase')).toBeInTheDocument();
    const clases = within(screen.getByLabelText('Clase')).getAllByRole('option');
    expect(clases.map((opcion) => opcion.textContent)).toEqual([
      'Todas las clases',
      'Lunes 18:00 a 19:00 · Básico · Jorge Salazar Ruiz',
      'Miércoles 19:00 a 20:00 · Intermedio · Ana Paredes Díaz',
      'Viernes 18:00 a 19:00 · Avanzado · Jorge Salazar Ruiz (inactiva)',
    ]);
    expect(
      within(screen.getByLabelText('Hora de inicio'))
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Todas las horas', '18:00', '19:00']);
    expect(screen.getByLabelText('Nivel')).toBeInTheDocument();
    expect(screen.getByLabelText('Entrenador')).toBeInTheDocument();
  });

  it('pide el reporte con los filtros elegidos y muestra los totales arriba y la tabla «Por clase» con porcentajes de un decimal', async () => {
    await abrirGeneral();
    await userEvent.selectOptions(screen.getByLabelText('Clase'), ID_C1);
    await userEvent.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await userEvent.selectOptions(screen.getByLabelText('Hora de inicio'), '18:00');
    await userEvent.selectOptions(screen.getByLabelText('Entrenador'), ID_ENTRENADOR);
    await verReporte();
    const totales = await screen.findByRole('region', { name: 'Totales del periodo' });
    expect(totales).toHaveTextContent('Asistentes24');
    expect(totales).toHaveTextContent('Promedio por sesión12.0');
    expect(totales).toHaveTextContent('Ocupación60.0 %');
    expect(pedidos()).toContain(
      `/api/reportes/asistencia-general?claseId=${ID_C1}&desde=2026-12-01&entrenadorId=${ID_ENTRENADOR}&hasta=2026-12-20&horaInicio=18%3A00&nivel=BASICO`,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Del 01/12/2026 al 20/12/2026.');
    const porClase = screen.getByRole('region', { name: 'Asistencia por clase' });
    const fila = within(porClase).getAllByRole('row')[1] as HTMLElement;
    for (const texto of ['Lunes 18:00 a 19:00 · Básico', 'Jorge Salazar Ruiz', '20', '24', '12.0', '60.0 %']) {
      expect(fila).toHaveTextContent(texto);
    }
    expect(screen.getByRole('button', { name: 'Por clase' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('«Sesiones» muestra una fila por sesión con su tipo en palabras, sin nombres de alumnos', async () => {
    await abrirGeneral();
    await verReporte();
    await screen.findByRole('region', { name: 'Asistencia por clase' });
    await userEvent.click(screen.getByRole('button', { name: 'Sesiones' }));
    const sesiones = screen.getByRole('region', { name: 'Sesiones del periodo' });
    const filas = within(sesiones).getAllByRole('row');
    expect(filas).toHaveLength(3);
    expect(filas[1]).toHaveTextContent('14/12/2026');
    expect(filas[1]).toHaveTextContent('Normal');
    expect(filas[1]).toHaveTextContent('75.0 %');
    expect(filas[2]).toHaveTextContent('16/12/2026');
    expect(filas[2]).toHaveTextContent('Recuperación de cierre');
    expect(filas[2]).toHaveTextContent('17:00 a 18:00');
    expect(filas[2]).toHaveTextContent('45.0 %');
    expect(within(sesiones).getByRole('columnheader', { name: 'Otro horario' })).toBeInTheDocument();
  });

  it('las sesiones se paginan de 50 en 50', async () => {
    const muchas = Array.from({ length: 120 }, (_, i) => sesion({ fecha: '2026-12-14', asistentes: i }));
    await abrirGeneral({ general: () => ({ estado: 200, cuerpo: asistenciaGeneral(muchas) }) });
    await verReporte();
    await screen.findByRole('region', { name: 'Asistencia por clase' });
    await userEvent.click(screen.getByRole('button', { name: 'Sesiones' }));
    const sesiones = screen.getByRole('region', { name: 'Sesiones del periodo' });
    expect(within(sesiones).getAllByRole('row')).toHaveLength(51);
    expect(screen.getByText('Filas 1 a 50 de 120')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Página siguiente de Sesiones del periodo' }));
    expect(screen.getByText('Filas 51 a 100 de 120')).toBeInTheDocument();
  });

  it('mientras carga dice «Cargando el reporte…» y sin sesiones dice «Sin datos en el periodo»', async () => {
    let soltar: () => void = () => undefined;
    await abrirGeneral({
      general: () =>
        new Promise((resolver) => {
          soltar = () => resolver({ estado: 200, cuerpo: asistenciaGeneral([]) });
        }),
    });
    await verReporte();
    expect(await screen.findByText('Cargando el reporte…')).toBeInTheDocument();
    soltar();
    expect(await screen.findByText('Sin datos en el periodo')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Totales del periodo' })).not.toBeInTheDocument();
  });

  it('una fecha final posterior a hoy se dice junto al campo y no se pide nada', async () => {
    await abrirGeneral();
    await userEvent.clear(screen.getByLabelText('Hasta'));
    await userEvent.type(screen.getByLabelText('Hasta'), '2026-12-21');
    await verReporte();
    expect(await screen.findByText('La fecha no puede ser posterior a hoy.')).toBeInTheDocument();
    expect(pedidos()).toEqual(['/api/reportes/opciones', '/api/reportes/opciones-asistencia']);
  });

  it('un 400 de la API se dice junto al campo; un 422 dice el tope y no ofrece descargas', async () => {
    await abrirGeneral({
      general: () =>
        error('SOLICITUD_INVALIDA', 400, {
          errores: [{ campo: 'horaInicio', mensaje: 'La hora debe tener el formato HH:MM.' }],
        }),
    });
    await verReporte();
    expect(await screen.findByText('La hora debe tener el formato HH:MM.')).toBeInTheDocument();
    cleanup();
    await abrirGeneral({ general: () => error('REPORTE_DEMASIADO_GRANDE', 422, { tope: 5000 }) });
    await verReporte();
    expect(
      await screen.findByText(
        'El reporte tiene más de 5 000 filas. Elige un periodo más corto o descárgalo en partes.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Descargar Excel' })).not.toBeInTheDocument();
  });

  it('un 403 deja la pantalla sin ninguna cifra', async () => {
    await abrirGeneral({ general: () => error('SIN_PERMISO', 403) });
    await verReporte();
    expect(await screen.findByText('No se pueden mostrar los reportes.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver reporte' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Totales del periodo' })).not.toBeInTheDocument();
  });

  it('«Descargar Excel» y «Descargar PDF» piden el archivo con los filtros que se ven y lo entregan con el nombre de la API', async () => {
    await abrirGeneral();
    await userEvent.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await verReporte();
    await screen.findByRole('region', { name: 'Asistencia por clase' });
    await userEvent.selectOptions(screen.getByLabelText('Nivel'), 'AVANZADO');
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(entregas.clicks).toEqual(['delfines-asistencia-general-2026-12-01-al-2026-12-20.xlsx']));
    expect(pedidos()).toContain('/api/reportes/asistencia-general/xlsx?desde=2026-12-01&hasta=2026-12-20&nivel=BASICO');
    await userEvent.click(await screen.findByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(entregas.clicks).toHaveLength(2));
    expect(pedidos()).toContain('/api/reportes/asistencia-general/pdf?desde=2026-12-01&hasta=2026-12-20&nivel=BASICO');
  });
});

describe('R5 · Asistencia por alumno (criterios 36 y 37)', () => {
  async function elegirAlumno() {
    await userEvent.type(screen.getByLabelText('Buscar por DNI o nombre'), '70123456');
    await userEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    await userEvent.click(await screen.findByRole('button', { name: /Lucía Benites Rojas/ }));
  }

  it('busca al alumno con la búsqueda que ya existe y lo elige por sus nombres y nivel, sin el DNI en la pantalla', async () => {
    await abrir();
    await elegir('ASISTENCIA_ALUMNO');
    expect(screen.getByLabelText('Desde el mes')).toHaveValue('2026-12');
    expect(screen.getByLabelText('Hasta el mes')).toHaveValue('2026-12');
    await userEvent.type(screen.getByLabelText('Buscar por DNI o nombre'), '70123456');
    await userEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    const resultado = await screen.findByRole('button', { name: /Lucía Benites Rojas/ });
    expect(resultado).toHaveTextContent('Nivel Básico');
    expect(resultado).not.toHaveTextContent('70123456');
    await userEvent.click(resultado);
    expect(screen.getByText('Lucía Benites Rojas')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cambiar de alumno/ })).toBeInTheDocument();
    expect(screen.queryByLabelText('Buscar por DNI o nombre')).not.toBeInTheDocument();
  });

  it('sin elegir al alumno dice «Elige al alumno.» y no pide nada', async () => {
    await abrir();
    await elegir('ASISTENCIA_ALUMNO');
    await verReporte();
    expect(await screen.findByText('Elige al alumno.')).toBeInTheDocument();
    expect(pedidos()).toEqual(['/api/reportes/opciones', '/api/reportes/opciones-asistencia']);
  });

  it('el DNI escrito no va en la dirección del reporte ni en la de su archivo: solo el id del alumno', async () => {
    await abrir();
    await elegir('ASISTENCIA_ALUMNO');
    await elegirAlumno();
    await verReporte();
    await screen.findByRole('region', { name: 'Totales del periodo' });
    expect(pedidos()).toContain(`/api/reportes/asistencia-alumno?alumnoId=${ID_LUCIA}&desde=2026-12&hasta=2026-12`);
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(entregas.clicks).toEqual(['delfines-asistencia-alumno-2026-12-01-al-2026-12-20.xlsx']));
    expect(pedidos().some((direccion) => direccion.includes('70123456'))).toBe(false);
    expect(rutaActual()).toBe('/panel/reportes');
  });

  it('muestra al alumno, los totales del periodo y un bloque por mes con su matrícula y sus registros', async () => {
    await abrir();
    await elegir('ASISTENCIA_ALUMNO');
    await elegirAlumno();
    await verReporte();
    const periodo = await screen.findByRole('region', { name: 'Totales del periodo' });
    expect(periodo).toHaveTextContent('Asistencias2');
    expect(periodo).toHaveTextContent('Faltas1');
    expect(screen.getByRole('status')).toHaveTextContent('De noviembre de 2026 a diciembre de 2026.');
    const resultado = screen.getByRole('region', { name: 'Resultado' });
    expect(within(resultado).getByRole('heading', { name: 'Lucía Benites Rojas' })).toBeInTheDocument();
    expect(resultado).toHaveTextContent('Nivel Básico');
    // Noviembre: sin mensualidad y sin registros.
    expect(within(resultado).getByRole('region', { name: 'Noviembre de 2026' })).toHaveTextContent(
      'Sin mensualidad este mes.',
    );
    expect(resultado).toHaveTextContent('Sin asistencias ni faltas en noviembre de 2026.');
    // Diciembre: la matrícula y la tabla de registros.
    expect(within(resultado).getByRole('region', { name: 'Diciembre de 2026' })).toHaveTextContent(
      'Usó 3 de 8 clases · Le quedan 5.',
    );
    const registros = within(resultado).getByRole('region', { name: 'Registros de Diciembre de 2026' });
    const filas = within(registros).getAllByRole('row');
    expect(filas).toHaveLength(4);
    expect(filas[1]).toHaveTextContent('14/12/2026');
    expect(filas[1]).toHaveTextContent('Puntual');
    expect(filas[1]).toHaveTextContent('QR');
    expect(filas[2]).toHaveTextContent('Tarde');
    expect(filas[2]).toHaveTextContent('Manual');
    expect(filas[2]).toHaveTextContent('Recuperación de cierre');
    expect(filas[2]).toHaveTextContent('Registro posterior');
    expect(filas[2]).toHaveTextContent('Cubrió una falta');
    expect(filas[3]).toHaveTextContent('Falta');
  });

  it('un 404 dice «No se encontró al alumno» y no ofrece reintentar ni descargas', async () => {
    await abrir({ alumno: () => error('NO_ENCONTRADO', 404) });
    await elegir('ASISTENCIA_ALUMNO');
    await elegirAlumno();
    await verReporte();
    expect(await screen.findByText('No se encontró al alumno')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Descargar Excel' })).not.toBeInTheDocument();
  });

  it('«Cambiar de alumno» vuelve al buscador', async () => {
    await abrir();
    await elegir('ASISTENCIA_ALUMNO');
    await elegirAlumno();
    await userEvent.click(screen.getByRole('button', { name: /Cambiar de alumno/ }));
    expect(screen.getByLabelText('Buscar por DNI o nombre')).toBeInTheDocument();
  });

  it('un periodo de más de 12 meses se dice junto al campo y no se pide nada', async () => {
    await abrir();
    await elegir('ASISTENCIA_ALUMNO');
    await elegirAlumno();
    await userEvent.clear(screen.getByLabelText('Desde el mes'));
    await userEvent.type(screen.getByLabelText('Desde el mes'), '2025-01');
    await verReporte();
    expect(
      await screen.findByText('El periodo no puede pasar de 12 meses. Consulta o exporta en partes.'),
    ).toBeInTheDocument();
    expect(pedidos().some((direccion) => direccion.startsWith('/api/reportes/asistencia-alumno'))).toBe(false);
  });
});

describe('R7 · Mensualidades (criterios 35 y 36)', () => {
  it('el mes por omisión es el de hoy y los filtros son estado, plan, nivel y horario', async () => {
    await abrir();
    await elegir('MENSUALIDADES');
    expect(screen.getByLabelText('Mes')).toHaveValue('2026-12');
    expect(
      within(screen.getByLabelText('Estado de la mensualidad'))
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Todos los estados', 'Al día', 'Por vencer', 'Vencido', 'Pendiente de verificación']);
    expect(screen.getByRole('option', { name: 'Intermedio 2026 (inactivo)' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nivel')).toBeInTheDocument();
    expect(screen.getByLabelText('Horario')).toBeInTheDocument();
  });

  it('muestra los totales por estado y a cada alumno con su estado en palabras y su enlace a la ficha', async () => {
    await abrir();
    await elegir('MENSUALIDADES');
    await userEvent.selectOptions(screen.getByLabelText('Plan'), ID_PLAN);
    await verReporte();
    const resumen = await screen.findByRole('region', { name: 'Alumnos por estado' });
    expect(resumen).toHaveTextContent('Con el mes pagado1');
    expect(within(resumen).getByRole('button', { name: 'Al día 1' })).toBeInTheDocument();
    expect(within(resumen).getByRole('button', { name: 'Vencido 1' })).toBeInTheDocument();
    expect(pedidos()).toContain(`/api/reportes/mensualidades?mes=2026-12&planId=${ID_PLAN}`);
    expect(screen.getByRole('status')).toHaveTextContent('Del mes de diciembre de 2026.');
    const tabla = screen.getByRole('region', { name: 'Alumnos' });
    const filas = within(tabla).getAllByRole('row');
    expect(filas).toHaveLength(3);
    expect(filas[1]).toHaveTextContent('Al día');
    expect(filas[1]).toHaveTextContent('Sí');
    expect(filas[1]).toHaveTextContent('Básico mensual');
    expect(filas[1]).toHaveTextContent('Lunes 18:00 a 19:00, Miércoles 18:00 a 19:00');
    expect(filas[1]).toHaveTextContent('3 de 8');
    expect(filas[2]).toHaveTextContent('Vencido');
    expect(filas[2]).toHaveTextContent('Enero de 2027: en verificación');
    expect(within(tabla).getByRole('link', { name: 'Ficha de Lucía Benites Rojas' })).toHaveAttribute(
      'href',
      `/panel/alumnos/${ID_LUCIA}`,
    );
  });

  it('un total por estado es un filtro rápido: vuelve a pedir el reporte con ese estado y el formulario lo sigue', async () => {
    let ultima = '';
    await abrir({
      mensualidades: (url) => {
        ultima = url;
        return {
          estado: 200,
          cuerpo: url.includes('estado=VENCIDO')
            ? mensualidades({ alumnos: [mensualidades().alumnos[1]] })
            : mensualidades(),
        };
      },
    });
    await elegir('MENSUALIDADES');
    await verReporte();
    const resumen = await screen.findByRole('region', { name: 'Alumnos por estado' });
    expect(within(resumen).getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(resumen).getByRole('button', { name: 'Vencido 1' }));
    await waitFor(() => expect(ultima).toBe('/api/reportes/mensualidades?estado=VENCIDO&mes=2026-12'));
    await waitFor(() =>
      expect(within(screen.getByRole('region', { name: 'Alumnos' })).getAllByRole('row')).toHaveLength(2),
    );
    expect(screen.getByLabelText('Estado de la mensualidad')).toHaveValue('VENCIDO');
    expect(screen.getByRole('button', { name: 'Vencido 1' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Todos' }));
    await waitFor(() => expect(ultima).toBe('/api/reportes/mensualidades?mes=2026-12'));
    expect(screen.getByLabelText('Estado de la mensualidad')).toHaveValue('');
  });

  it('un mes posterior al de hoy se dice junto al campo y no se pide nada', async () => {
    await abrir();
    await elegir('MENSUALIDADES');
    await userEvent.clear(screen.getByLabelText('Mes'));
    await userEvent.type(screen.getByLabelText('Mes'), '2027-01');
    await verReporte();
    expect(await screen.findByText('El mes no puede ser posterior al mes de hoy.')).toBeInTheDocument();
    expect(pedidos().some((direccion) => direccion.startsWith('/api/reportes/mensualidades'))).toBe(false);
  });

  it('sin alumnos dice «Sin datos en el periodo» y deja los totales', async () => {
    await abrir({
      mensualidades: () => ({
        estado: 200,
        cuerpo: mensualidades({
          alumnos: [],
          totales: { AL_DIA: 0, POR_VENCER: 0, VENCIDO: 0, PENDIENTE_VERIFICACION: 0, conMesPagado: 0 },
        }),
      }),
    });
    await elegir('MENSUALIDADES');
    await verReporte();
    expect(await screen.findByText('Sin datos en el periodo')).toBeInTheDocument();
  });

  it('«Descargar PDF» pide el archivo del mes con sus filtros', async () => {
    await abrir();
    await elegir('MENSUALIDADES');
    await verReporte();
    await screen.findByRole('region', { name: 'Alumnos' });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(entregas.clicks).toHaveLength(1));
    expect(pedidos()).toContain('/api/reportes/mensualidades/pdf?mes=2026-12');
  });
});

describe('«Asistencia de mis clases» del entrenador (criterio 38)', () => {
  it('el entrenador ve la opción en su menú, abre la página sin pedir reportes de dinero y elige solo entre sus clases', async () => {
    await abrir({ rol: 'ENTRENADOR' }, '/panel/asistencia-de-mis-clases');
    expect(screen.getByRole('link', { name: 'Asistencia de mis clases' })).toHaveAttribute(
      'href',
      '/panel/asistencia-de-mis-clases',
    );
    expect(pedidos()).toEqual(['/api/reportes/opciones-asistencia']);
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-20');
    expect(
      within(screen.getByLabelText('Clase'))
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Todas mis clases', 'Lunes 18:00 a 19:00 · Básico', 'Viernes 18:00 a 19:00 · Avanzado']);
    // Sin nivel, hora ni entrenador: solo fechas y clase.
    for (const filtro of ['Nivel', 'Hora de inicio', 'Entrenador']) {
      expect(screen.queryByLabelText(filtro)).not.toBeInTheDocument();
    }
    expect(screen.queryByLabelText('Reporte', { selector: 'select' })).not.toBeInTheDocument();
  });

  it('pide R4 con la clase elegida, muestra los resultados y descarga los dos archivos', async () => {
    await abrir({ rol: 'ENTRENADOR' }, '/panel/asistencia-de-mis-clases');
    await userEvent.selectOptions(screen.getByLabelText('Clase'), ID_C1);
    await verReporte();
    await screen.findByRole('region', { name: 'Totales del periodo' });
    expect(pedidos()).toContain(`/api/reportes/asistencia-general?claseId=${ID_C1}&desde=2026-12-01&hasta=2026-12-20`);
    expect(screen.getByRole('region', { name: 'Asistencia por clase' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sesiones' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(entregas.clicks).toHaveLength(1));
    expect(pedidos()).toContain(
      `/api/reportes/asistencia-general/xlsx?claseId=${ID_C1}&desde=2026-12-01&hasta=2026-12-20`,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(entregas.clicks).toHaveLength(2));
  });

  it('un 403 deja la página sin ninguna cifra', async () => {
    await abrir({ rol: 'ENTRENADOR', general: () => error('SIN_PERMISO', 403) }, '/panel/asistencia-de-mis-clases');
    await verReporte();
    expect(await screen.findByText('No se pueden mostrar los reportes.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Totales del periodo' })).not.toBeInTheDocument();
  });

  it.each(['ADMIN', 'SECRETARIA', 'ALUMNO'] as const)(
    'el rol %s no ve la opción y la ruta le muestra el aviso de siempre sin pedir nada a la API',
    async (rol) => {
      servidor({ rol });
      mostrar('/panel/asistencia-de-mis-clases');
      expect(
        await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Asistencia de mis clases' })).not.toBeInTheDocument();
      expect(pedidos()).toEqual([]);
    },
  );
});
