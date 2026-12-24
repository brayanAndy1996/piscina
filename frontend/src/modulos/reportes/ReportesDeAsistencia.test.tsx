import { BLOQUES } from '@aquagestion/contratos';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, mostrar, rutaActual, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// spec 034, criterios 35 a 39 (pruebas no protegidas): R4, R5, R7, R10, R11, R13 y R15 en «Reportes» (grupo «Asistencia y operación») y «Asistencia de mis clases» del entrenador: el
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
  reportes: ['INGRESOS', 'AJUSTES_DE_MONTO'],
  personas: [{ id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' }],
  planes: [{ id: ID_PLAN, nombre: 'Básico mensual', activo: true }],
  entrenadores: [],
  ajustadores: [],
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
    asistentes: 15,
    puntuales: 12,
    tardes: 3,
    deOtroHorario: 1,
    recuperando: 0,
    faltas: 2,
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
              sesiones: 2,
              asistentes: 24,
              puntuales: 19,
              tardes: 5,
              deOtroHorario: 1,
              recuperando: 4,
              faltas: 2,
              promedioPorSesion: '12.0',
            },
          ],
    porHora:
      sesiones.length === 0
        ? []
        : [
            {
              diaSemana: 1,
              horaInicio: '18:00',
              fechas: 2,
              cupo: 20,
              asistentes: 24,
              promedioPorFecha: '12.0',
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

function clasesParticulares(extra: Record<string, unknown> = {}) {
  return {
    ...cabecera('CLASES_PARTICULARES', '2026-12-01', '2026-12-31'),
    clases: [
      {
        fecha: '2026-12-15',
        horaInicio: '10:00',
        horaFin: '11:00',
        duracionMinutos: 60,
        alumno: { nombres: 'Lucía', apellidos: 'Benites Rojas' },
        entrenador: JORGE,
        estado: 'REALIZADA',
        precio: '60.00',
        pago: { metodo: 'YAPE', estado: 'CONFIRMADO', monto: '60.00' },
      },
      {
        fecha: '2026-12-28',
        horaInicio: '16:00',
        horaFin: '16:45',
        duracionMinutos: 45,
        alumno: { nombres: 'Marco', apellidos: 'Huamán Paz' },
        entrenador: ANA,
        estado: 'AUTORIZADA',
        precio: '45.00',
        pago: { metodo: 'TRANSFERENCIA', estado: 'PENDIENTE_VERIFICACION', monto: '45.00' },
      },
    ],
    porEntrenador: [
      {
        entrenador: ANA,
        generadas: 1,
        autorizadas: 1,
        cobradas: 0,
        realizadas: 0,
        canceladas: 0,
        montoCobrado: '0.00',
      },
      {
        entrenador: JORGE,
        generadas: 3,
        autorizadas: 2,
        cobradas: 1,
        realizadas: 1,
        canceladas: 1,
        montoCobrado: '60.00',
      },
    ],
    totales: { generadas: 4, autorizadas: 3, cobradas: 1, realizadas: 1, canceladas: 1, montoCobrado: '60.00' },
    ...extra,
  };
}

function ocupacionDeAforo(extra: Record<string, unknown> = {}) {
  return {
    ...cabecera('OCUPACION_AFORO', '2026-12', '2026-12'),
    horas: [
      {
        diaSemana: 1,
        horaInicio: '18:00',
        horaFin: '19:00',
        cupo: 20,
        pagados: 12,
        reservados: 3,
        extras: 1,
        ocupados: 16,
        libres: 4,
        porcentajeOcupacion: '80.0',
      },
      {
        diaSemana: 2,
        horaInicio: '07:00',
        horaFin: '08:00',
        cupo: null,
        pagados: 10,
        reservados: 0,
        extras: 1,
        ocupados: 11,
        libres: 0,
        porcentajeOcupacion: null,
      },
    ],
    totales: { horas: 2, cupo: 20, ocupados: 27, libres: 4, porcentajeOcupacion: '80.0' },
    ...extra,
  };
}

const LUCIA = { nombres: 'Lucía', apellidos: 'Benites Rojas' };
const ROSA = { nombres: 'Rosa', apellidos: 'Quispe Mamani' };

function excepciones(extra: Record<string, unknown> = {}) {
  const base = { alumno: LUCIA, registradoPor: ROSA };
  return {
    ...cabecera('EXCEPCIONES', '2026-12-01', '2026-12-20'),
    excepciones: [
      {
        ...base,
        fecha: '2026-12-03',
        hora: '09:15',
        tipo: 'RECUPERABLE',
        motivo: 'Viaje del alumno',
        detalle: { mesOrigen: '2026-11', cantidad: 2, usadas: 1, fechaLimite: '2027-01-03', estado: 'VIGENTE' },
      },
      {
        ...base,
        fecha: '2026-12-05',
        hora: '10:30',
        tipo: 'RECUPERACION',
        motivo: null,
        detalle: { clase: CLASE_1, fecha: '2026-12-14', estado: 'PENDIENTE' },
      },
      {
        ...base,
        fecha: '2026-12-08',
        hora: '19:05',
        tipo: 'FUERA_HORARIO',
        motivo: 'La piscina estaba llena a su hora',
        detalle: { clase: CLASE_2, horaLlegada: '19:05' },
      },
      {
        ...base,
        fecha: '2026-12-09',
        hora: '11:00',
        tipo: 'AJUSTE_MONTO',
        motivo: 'Descuento por hermanos',
        detalle: {
          mes: '2026-12',
          plan: { nombre: 'Básico mensual' },
          montoCalculado: '88.00',
          montoAnterior: '80.00',
          montoAjustado: '75.00',
        },
      },
    ],
    totales: { RECUPERABLE: 1, RECUPERACION: 1, FUERA_HORARIO: 1, AJUSTE_MONTO: 1 },
    ...extra,
  };
}

function cierres(extra: Record<string, unknown> = {}) {
  return {
    ...cabecera('CIERRES_RECUPERACIONES', '2026-12-01', '2026-12-31'),
    cierres: [
      {
        fecha: '2026-12-24',
        todoElDia: true,
        horaInicio: null,
        horaFin: null,
        motivo: 'FERIADO',
        detalle: 'Nochebuena',
        estado: 'VIGENTE',
        anulacion: null,
        clases: [
          {
            clase: CLASE_1,
            entrenador: JORGE,
            alumnosAfectados: 14,
            recuperacion: { fecha: '2026-12-30', horaInicio: '18:00', horaFin: '19:00' },
          },
          { clase: CLASE_2, entrenador: ANA, alumnosAfectados: 9, recuperacion: null },
        ],
      },
      {
        fecha: '2026-12-26',
        todoElDia: false,
        horaInicio: '10:00',
        horaFin: '12:00',
        motivo: 'MANTENIMIENTO',
        detalle: null,
        estado: 'ANULADO',
        anulacion: { en: '2026-12-21T02:30:00.000Z', motivo: 'Se resolvió antes' },
        clases: [],
      },
    ],
    totales: { cierres: 2, anulados: 1, clasesAfectadas: 2, conRecuperacion: 1, sinRecuperacion: 1 },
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
  particulares?: (url: string) => ReturnType<Manejador>;
  ocupacion?: (url: string) => ReturnType<Manejador>;
  excepciones?: (url: string) => ReturnType<Manejador>;
  cierres?: (url: string) => ReturnType<Manejador>;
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
    '/api/reportes/clases-particulares': cfg.particulares ?? (() => ({ estado: 200, cuerpo: clasesParticulares() })),
    '/api/reportes/ocupacion-aforo': cfg.ocupacion ?? (() => ({ estado: 200, cuerpo: ocupacionDeAforo() })),
    '/api/reportes/excepciones': cfg.excepciones ?? (() => ({ estado: 200, cuerpo: excepciones() })),
    '/api/reportes/cierres-recuperaciones': cfg.cierres ?? (() => ({ estado: 200, cuerpo: cierres() })),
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
  it('el administrador ve «Dinero» y «Asistencia y operación» con los siete reportes, en el orden de la API', async () => {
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
      ['Dinero', ['Ingresos y finanzas', 'Ajustes de monto']],
      [
        'Asistencia y operación',
        [
          'Asistencia general',
          'Asistencia por alumno',
          'Mensualidades',
          'Clases particulares',
          'Ocupación por hora',
          'Excepciones del administrador',
          'Cierres y recuperaciones',
        ],
      ],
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
      'Ajustes de monto',
      'Asistencia general',
      'Asistencia por alumno',
      'Mensualidades',
    ]);
    expect(screen.getByText('Ves solo tus cajas.')).toBeInTheDocument();
    await elegir('ASISTENCIA_GENERAL');
    expect(screen.queryByText('Ves solo tus cajas.')).not.toBeInTheDocument();
  });

  // 039, criterio 8: R13 pide `EXCEPCIONES_ADMINISTRADOR`, que la secretaria no tiene.
  it('la secretaria no ve «Excepciones del administrador», ni aunque la respuesta lo ofreciera', async () => {
    await abrir({
      rol: 'SECRETARIA',
      opcionesDeAsistencia: () => ({ estado: 200, cuerpo: OPCIONES_DE_ASISTENCIA }),
    });
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    expect(within(selector).queryByRole('option', { name: 'Excepciones del administrador' })).not.toBeInTheDocument();
    expect(within(selector).getByRole('option', { name: 'Asistencia general' })).toBeInTheDocument();
  });

  it('si fallan las opciones de asistencia, los reportes de dinero se siguen mostrando', async () => {
    await abrir({ opcionesDeAsistencia: () => error('ERROR_INTERNO', 500) });
    expect(await screen.findByText(/No se pudieron cargar los reportes de asistencia y operación/)).toBeInTheDocument();
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    expect(
      within(selector)
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Ingresos y finanzas', 'Ajustes de monto']);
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
    ).toEqual(['Todas las horas', ...BLOQUES]);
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
    for (const texto of ['Lunes 18:00 a 19:00 · Básico', 'Jorge Salazar Ruiz', '24', '12.0']) {
      expect(fila).toHaveTextContent(texto);
    }
    expect(porClase).not.toHaveTextContent('Aforo');
    expect(screen.getByRole('button', { name: 'Por clase' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'Por hora' }));
    const porHora = screen.getByRole('region', { name: 'Asistencia por día y hora' });
    const hora = within(porHora).getAllByRole('row')[1] as HTMLElement;
    for (const texto of ['Lunes', '18:00', '2', '20', '24', '12.0', '60.0 %']) {
      expect(hora).toHaveTextContent(texto);
    }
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
    expect(within(sesiones).queryByRole('columnheader', { name: 'Ocupación' })).not.toBeInTheDocument();
    expect(filas[2]).toHaveTextContent('16/12/2026');
    expect(filas[2]).toHaveTextContent('Recuperación de cierre');
    expect(filas[2]).toHaveTextContent('17:00 a 18:00');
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

describe('R10 · Clases particulares (criterios 11 d, 35 y 36)', () => {
  it('el rango por omisión es el mes de hoy entero (con el futuro) y los filtros son entrenador y estado de la clase', async () => {
    await abrir();
    await elegir('CLASES_PARTICULARES');
    expect(screen.getByRole('form', { name: 'Filtros de Clases particulares' })).toBeInTheDocument();
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-31');
    expect(screen.getByLabelText('Hasta')).toHaveAttribute('max', '2027-12-19');
    expect(
      within(screen.getByLabelText('Estado de la clase'))
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Todos los estados', 'Creada', 'Autorizada', 'Pagada', 'Realizada', 'Cancelada']);
    expect(screen.getByLabelText('Entrenador')).toBeInTheDocument();
    expect(screen.queryByLabelText('Clase')).not.toBeInTheDocument();
  });

  it('pide el reporte con los filtros y muestra el embudo y lo cobrado arriba, y las dos tablas debajo con el pago de cada clase', async () => {
    await abrir();
    await elegir('CLASES_PARTICULARES');
    await userEvent.selectOptions(screen.getByLabelText('Entrenador'), ID_ENTRENADOR);
    await userEvent.selectOptions(screen.getByLabelText('Estado de la clase'), 'AUTORIZADA');
    await verReporte();
    const totales = await screen.findByRole('region', { name: 'Totales del periodo' });
    for (const texto of [
      'Generadas4',
      'Autorizadas3',
      'Cobradas1',
      'Realizadas1',
      'Canceladas1',
      'Monto cobradoS/ 60.00',
    ]) {
      expect(totales).toHaveTextContent(texto);
    }
    expect(pedidos()).toContain(
      `/api/reportes/clases-particulares?desde=2026-12-01&entrenadorId=${ID_ENTRENADOR}&estado=AUTORIZADA&hasta=2026-12-31`,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Del 01/12/2026 al 31/12/2026.');
    const porEntrenador = screen.getByRole('region', { name: 'Por entrenador' });
    expect(within(porEntrenador).getAllByRole('row')[2]).toHaveTextContent('Jorge Salazar Ruiz');
    expect(within(porEntrenador).getAllByRole('row')[2]).toHaveTextContent('S/ 60.00');
    const clases = within(screen.getByRole('region', { name: 'Clases particulares' })).getAllByRole('row');
    expect(clases).toHaveLength(3);
    expect(clases[1]).toHaveTextContent('15/12/2026');
    expect(clases[1]).toHaveTextContent('10:00 a 11:00');
    expect(clases[1]).toHaveTextContent('Realizada');
    expect(clases[1]).toHaveTextContent('Yape · S/ 60.00');
    expect(clases[1]).toHaveTextContent('Confirmado');
    expect(clases[2]).toHaveTextContent('Autorizada');
    expect(clases[2]).toHaveTextContent('Transferencia · S/ 45.00');
    expect(clases[2]).toHaveTextContent('Pendiente de verificación');
  });

  it('una fecha final a más de 12 meses desde hoy se dice junto al campo y no se pide nada', async () => {
    await abrir();
    await elegir('CLASES_PARTICULARES');
    await userEvent.clear(screen.getByLabelText('Desde'));
    await userEvent.type(screen.getByLabelText('Desde'), '2027-01-01');
    await userEvent.clear(screen.getByLabelText('Hasta'));
    await userEvent.type(screen.getByLabelText('Hasta'), '2027-12-20');
    await verReporte();
    expect(await screen.findByText('La fecha no puede ser posterior a dentro de 12 meses.')).toBeInTheDocument();
    expect(pedidos()).toEqual(['/api/reportes/opciones', '/api/reportes/opciones-asistencia']);
  });

  it('sin clases dice «Sin datos en el periodo» y «Descargar Excel» pide el archivo con los mismos filtros', async () => {
    await abrir({
      particulares: () => ({
        estado: 200,
        cuerpo: clasesParticulares({
          clases: [],
          porEntrenador: [],
          totales: { generadas: 0, autorizadas: 0, cobradas: 0, realizadas: 0, canceladas: 0, montoCobrado: '0.00' },
        }),
      }),
    });
    await elegir('CLASES_PARTICULARES');
    await verReporte();
    expect(await screen.findByText('Sin datos en el periodo')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() =>
      expect(entregas.clicks).toEqual(['delfines-clases-particulares-2026-12-01-al-2026-12-20.xlsx']),
    );
    expect(pedidos()).toContain('/api/reportes/clases-particulares/xlsx?desde=2026-12-01&hasta=2026-12-31');
  });
});

describe('R11 · Ocupación de aforo (criterios 11 c, 25, 26 y 36)', () => {
  it('no tiene fechas: sus filtros son el día y la hora de inicio', async () => {
    await abrir();
    await elegir('OCUPACION_AFORO');
    expect(screen.getByRole('form', { name: 'Filtros de Ocupación por hora' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Desde')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Hasta')).not.toBeInTheDocument();
    for (const etiqueta of ['Día', 'Hora de inicio']) {
      expect(screen.getByLabelText(etiqueta)).toBeInTheDocument();
    }
    for (const etiqueta of ['Nivel', 'Clase', 'Entrenador']) {
      expect(screen.queryByLabelText(etiqueta)).not.toBeInTheDocument();
    }
  });

  it('pide solo los filtros (sin fechas) y muestra la ocupación del mes por día y hora, con las cerradas sin porcentaje', async () => {
    await abrir();
    await elegir('OCUPACION_AFORO');
    await userEvent.selectOptions(screen.getByLabelText('Día'), '1');
    await userEvent.selectOptions(screen.getByLabelText('Hora de inicio'), '18:00');
    await verReporte();
    const totales = await screen.findByRole('region', { name: 'Totales del mes' });
    for (const texto of ['Horas2', 'Cupo20', 'Ocupados27', 'Libres4', 'Ocupación80.0 %']) {
      expect(totales).toHaveTextContent(texto);
    }
    expect(pedidos()).toContain('/api/reportes/ocupacion-aforo?diaSemana=1&horaInicio=18%3A00');
    expect(screen.getByRole('status')).toHaveTextContent('Del mes de diciembre de 2026.');
    const filas = within(screen.getByRole('region', { name: 'Ocupación por día y hora' })).getAllByRole('row');
    expect(filas).toHaveLength(3);
    for (const texto of ['Lunes', '18:00 a 19:00', '20', '12', '3', '16', '4', '80.0 %']) {
      expect(filas[1]).toHaveTextContent(texto);
    }
    // Una hora cerrada con gente muestra sus ocupados tal cual, 0 libres y sin porcentaje.
    expect(filas[2]).toHaveTextContent('Cerrada');
    expect(filas[2]).toHaveTextContent('11');
    expect(filas[2]).toHaveTextContent('—');
  });

  it('«Descargar PDF» pide el archivo sin fechas', async () => {
    await abrir();
    await elegir('OCUPACION_AFORO');
    await verReporte();
    await screen.findByRole('region', { name: 'Ocupación por día y hora' });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(entregas.clicks).toHaveLength(1));
    expect(pedidos()).toContain('/api/reportes/ocupacion-aforo/pdf');
  });

  it('sin horas dice «Sin datos en el periodo»', async () => {
    await abrir({
      ocupacion: () => ({
        estado: 200,
        cuerpo: ocupacionDeAforo({
          horas: [],
          totales: { horas: 0, cupo: 0, ocupados: 0, libres: 0, porcentajeOcupacion: null },
        }),
      }),
    });
    await elegir('OCUPACION_AFORO');
    await verReporte();
    expect(await screen.findByText('Sin datos en el periodo')).toBeInTheDocument();
  });
});

describe('R13 · Excepciones del administrador (criterios 27, 35 y 36)', () => {
  it('el rango por omisión es el mes en curso hasta hoy y el filtro es el tipo de excepción', async () => {
    await abrir();
    await elegir('EXCEPCIONES');
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-20');
    expect(
      within(screen.getByLabelText('Tipo de excepción'))
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Todos los tipos', 'Clases recuperables', 'Recuperación agendada', 'Otro horario', 'Ajuste de monto']);
    await userEvent.clear(screen.getByLabelText('Hasta'));
    await userEvent.type(screen.getByLabelText('Hasta'), '2026-12-21');
    await verReporte();
    expect(await screen.findByText('La fecha no puede ser posterior a hoy.')).toBeInTheDocument();
  });

  it('muestra la cantidad de cada tipo arriba y cada excepción con su detalle según el tipo; el motivo que falta es un guion', async () => {
    await abrir();
    await elegir('EXCEPCIONES');
    await userEvent.selectOptions(screen.getByLabelText('Tipo de excepción'), 'AJUSTE_MONTO');
    await verReporte();
    const totales = await screen.findByRole('region', { name: 'Excepciones del periodo' });
    for (const texto of [
      'Clases recuperables otorgadas1',
      'Recuperaciones agendadas1',
      'Asistencias en otro horario1',
      'Ajustes de monto1',
    ]) {
      expect(totales).toHaveTextContent(texto);
    }
    expect(pedidos()).toContain('/api/reportes/excepciones?desde=2026-12-01&hasta=2026-12-20&tipo=AJUSTE_MONTO');
    const filas = within(screen.getByRole('region', { name: 'Excepciones' })).getAllByRole('row');
    expect(filas).toHaveLength(5);
    expect(filas[1]).toHaveTextContent('03/12/2026');
    expect(filas[1]).toHaveTextContent('09:15');
    expect(filas[1]).toHaveTextContent('Clases recuperables');
    expect(filas[1]).toHaveTextContent('Lucía Benites Rojas');
    expect(filas[1]).toHaveTextContent('Rosa Quispe Mamani');
    expect(filas[1]).toHaveTextContent('Viaje del alumno');
    expect(filas[1]).toHaveTextContent('2 clases de Noviembre de 2026, 1 usada');
    expect(filas[1]).toHaveTextContent('Hasta el 03/01/2027');
    expect(filas[1]).toHaveTextContent('Vigente');
    expect(filas[2]).toHaveTextContent('Recuperación agendada');
    expect(within(filas[2] as HTMLElement).getAllByRole('cell')[5]).toHaveTextContent('—');
    expect(filas[2]).toHaveTextContent('Lunes 18:00 a 19:00 · Básico');
    expect(filas[2]).toHaveTextContent('El 14/12/2026');
    expect(filas[2]).toHaveTextContent('Pendiente');
    expect(filas[3]).toHaveTextContent('Otro horario');
    expect(filas[3]).toHaveTextContent('Miércoles 19:00 a 20:00 · Intermedio');
    expect(filas[3]).toHaveTextContent('Llegó a las 19:05');
    expect(filas[4]).toHaveTextContent('Ajuste de monto');
    expect(filas[4]).toHaveTextContent('Básico mensual, Diciembre de 2026');
    expect(filas[4]).toHaveTextContent('Calculado S/ 88.00, antes S/ 80.00');
    expect(filas[4]).toHaveTextContent('Ajustado a S/ 75.00');
  });

  it('un primer ajuste no dice «antes» y un 400 de la API se dice junto a su campo', async () => {
    await abrir({
      excepciones: () => ({
        estado: 200,
        cuerpo: excepciones({
          excepciones: [
            {
              alumno: LUCIA,
              registradoPor: ROSA,
              fecha: '2026-12-09',
              hora: '11:00',
              tipo: 'AJUSTE_MONTO',
              motivo: 'Descuento por hermanos',
              detalle: {
                mes: '2026-12',
                plan: { nombre: 'Básico mensual' },
                montoCalculado: '88.00',
                montoAnterior: null,
                montoAjustado: '75.00',
              },
            },
          ],
        }),
      }),
    });
    await elegir('EXCEPCIONES');
    await verReporte();
    const tabla = await screen.findByRole('region', { name: 'Excepciones' });
    expect(tabla).toHaveTextContent('Calculado S/ 88.00');
    expect(tabla).not.toHaveTextContent('antes');
    cleanup();
    await abrir({
      excepciones: () =>
        error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'tipo', mensaje: 'El tipo no es válido.' }] }),
    });
    await elegir('EXCEPCIONES');
    await verReporte();
    expect(await screen.findByText('El tipo no es válido.')).toBeInTheDocument();
  });

  it('«Descargar Excel» y «Descargar PDF» piden los archivos con los filtros', async () => {
    await abrir();
    await elegir('EXCEPCIONES');
    await verReporte();
    await screen.findByRole('region', { name: 'Excepciones' });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(entregas.clicks).toHaveLength(1));
    await userEvent.click(await screen.findByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(entregas.clicks).toHaveLength(2));
    expect(pedidos()).toContain('/api/reportes/excepciones/xlsx?desde=2026-12-01&hasta=2026-12-20');
    expect(pedidos()).toContain('/api/reportes/excepciones/pdf?desde=2026-12-01&hasta=2026-12-20');
  });
});

describe('R15 · Cierres y recuperaciones (criterios 11 d, 29, 35 y 36)', () => {
  it('el rango por omisión es el mes de hoy entero, con el futuro', async () => {
    await abrir();
    await elegir('CIERRES_RECUPERACIONES');
    expect(screen.getByRole('form', { name: 'Filtros de Cierres y recuperaciones' })).toBeInTheDocument();
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-31');
  });

  it('muestra las cifras arriba, cada cierre con su horario, motivo y estado, y las clases afectadas con su recuperación', async () => {
    await abrir();
    await elegir('CIERRES_RECUPERACIONES');
    await verReporte();
    const totales = await screen.findByRole('region', { name: 'Totales del periodo' });
    for (const texto of ['Cierres2', 'Anulados1', 'Clases afectadas2', 'Con recuperación1', 'Sin recuperación1']) {
      expect(totales).toHaveTextContent(texto);
    }
    expect(pedidos()).toContain('/api/reportes/cierres-recuperaciones?desde=2026-12-01&hasta=2026-12-31');
    const cierresFilas = within(screen.getByRole('region', { name: 'Cierres' })).getAllByRole('row');
    expect(cierresFilas).toHaveLength(3);
    expect(cierresFilas[1]).toHaveTextContent('24/12/2026');
    expect(cierresFilas[1]).toHaveTextContent('Todo el día');
    expect(cierresFilas[1]).toHaveTextContent('FeriadoNochebuena');
    expect(cierresFilas[1]).toHaveTextContent('Vigente');
    expect(cierresFilas[2]).toHaveTextContent('26/12/2026');
    expect(cierresFilas[2]).toHaveTextContent('De 10:00 a 12:00');
    expect(cierresFilas[2]).toHaveTextContent('Mantenimiento');
    // El instante de la anulación se dice en hora de Lima: las 02:30 UTC del 21/12 son las 21:30 del 20/12.
    expect(cierresFilas[2]).toHaveTextContent('Anulado el 20/12/2026 21:30: Se resolvió antes');
    const clasesFilas = within(screen.getByRole('region', { name: 'Clases afectadas' })).getAllByRole('row');
    expect(clasesFilas).toHaveLength(3);
    expect(clasesFilas[1]).toHaveTextContent('24/12/2026');
    expect(clasesFilas[1]).toHaveTextContent('Lunes 18:00 a 19:00 · Básico');
    expect(clasesFilas[1]).toHaveTextContent('14');
    expect(clasesFilas[1]).toHaveTextContent('30/12/2026');
    expect(clasesFilas[1]).toHaveTextContent('18:00 a 19:00');
    expect(clasesFilas[2]).toHaveTextContent('Ana Paredes Díaz');
    expect(clasesFilas[2]).toHaveTextContent('Sin recuperación');
  });

  it('sin cierres dice «Sin datos en el periodo»; con solo cierres anulados no muestra la tabla de clases', async () => {
    await abrir({
      cierres: () => ({
        estado: 200,
        cuerpo: cierres({
          cierres: [],
          totales: { cierres: 0, anulados: 0, clasesAfectadas: 0, conRecuperacion: 0, sinRecuperacion: 0 },
        }),
      }),
    });
    await elegir('CIERRES_RECUPERACIONES');
    await verReporte();
    expect(await screen.findByText('Sin datos en el periodo')).toBeInTheDocument();
    cleanup();
    await abrir({
      cierres: () => ({ estado: 200, cuerpo: cierres({ cierres: [cierres().cierres[1]] }) }),
    });
    await elegir('CIERRES_RECUPERACIONES');
    await verReporte();
    expect(await screen.findByRole('region', { name: 'Cierres' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Clases afectadas' })).not.toBeInTheDocument();
    expect(screen.getByText('Ningún cierre vigente del periodo afecta clases.')).toBeInTheDocument();
  });

  it('un 403 deja la pantalla sin ninguna cifra y «Descargar PDF» pide el archivo con las fechas', async () => {
    await abrir();
    await elegir('CIERRES_RECUPERACIONES');
    await verReporte();
    await screen.findByRole('region', { name: 'Cierres' });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(entregas.clicks).toHaveLength(1));
    expect(pedidos()).toContain('/api/reportes/cierres-recuperaciones/pdf?desde=2026-12-01&hasta=2026-12-31');
    cleanup();
    await abrir({ cierres: () => error('SIN_PERMISO', 403) });
    await elegir('CIERRES_RECUPERACIONES');
    await verReporte();
    expect(await screen.findByText('No se pueden mostrar los reportes.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Totales del periodo' })).not.toBeInTheDocument();
  });
});

describe('la secretaria no ve R10, R11, R13 ni R15 (criterio 39)', () => {
  it('su selector no los ofrece y sus rutas no se piden', async () => {
    await abrir({ rol: 'SECRETARIA' });
    const textos = within(screen.getByLabelText('Reporte', { selector: 'select' }))
      .getAllByRole('option')
      .map((opcion) => opcion.textContent);
    for (const titulo of [
      'Clases particulares',
      'Ocupación por hora',
      'Excepciones del administrador',
      'Cierres y recuperaciones',
    ]) {
      expect(textos).not.toContain(titulo);
    }
    expect(pedidos()).toEqual(['/api/reportes/opciones', '/api/reportes/opciones-asistencia']);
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

describe('R4 con sesiones de un horario sin entrenador (038a, criterio 12)', () => {
  const sinClase = () => sesion({ clase: { ...CLASE_1, id: null }, entrenador: null });

  it('en «Sesiones» dice «Sin entrenador asignado» y ya no hay columnas de aforo ni ocupación', async () => {
    await abrirGeneral({ general: () => ({ estado: 200, cuerpo: asistenciaGeneral([sinClase()]) }) });
    await verReporte();
    await screen.findByRole('region', { name: 'Totales del periodo' });
    await userEvent.click(screen.getByRole('button', { name: 'Sesiones' }));
    const sesiones = screen.getByRole('region', { name: 'Sesiones del periodo' });
    const fila = within(sesiones).getAllByRole('row')[1] as HTMLElement;
    const celdas = within(fila)
      .getAllByRole('cell')
      .map((celda) => celda.textContent);
    expect(celdas[4]).toBe('Sin entrenador asignado');
    expect(sesiones).not.toHaveTextContent(/Aforo|Ocupación/);
    expect(screen.getByRole('region', { name: 'Totales del periodo' })).toHaveTextContent(
      'Las sesiones sin entrenador asignado no salen en «Por clase»',
    );
  });

  it('con un filtro (o para el entrenador) no hay «Por hora» ni ocupación', async () => {
    await abrirGeneral({
      general: () => ({
        estado: 200,
        cuerpo: asistenciaGeneral(undefined, {
          porHora: null,
          totales: { ...asistenciaGeneral().totales, porcentajeOcupacion: null },
        }),
      }),
    });
    await verReporte();
    const totales = await screen.findByRole('region', { name: 'Totales del periodo' });
    expect(totales).not.toHaveTextContent('Ocupación60');
    expect(totales).toHaveTextContent('Aquí no se calcula la ocupación');
    expect(screen.queryByRole('button', { name: 'Por hora' })).not.toBeInTheDocument();
  });

  it('si ninguna sesión es de una clase, «Por clase» lo dice en vez de mostrar una tabla vacía', async () => {
    await abrirGeneral({
      general: () => ({ estado: 200, cuerpo: asistenciaGeneral([sinClase()], { porClase: [] }) }),
    });
    await verReporte();
    expect(await screen.findByText(/Ninguna sesión del periodo es de una clase con entrenador/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Asistencia por clase' })).not.toBeInTheDocument();
  });
});
