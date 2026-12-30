import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { periodoDeMeses } from '@aquagestion/contratos';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// spec 033, criterios 41 a 44 (pruebas no protegidas): la pantalla «Reportes» de la 033a (R1, R2 y R3) y de la 033b (R8, R9 y R14): quién la ve, el selector y los filtros con sus
// valores por omisión, los resultados, las descargas con sus errores, el aviso de la secretaria y la estructura legible en celular. jsdom no aplica CSS:
// los 360 px se miran en el navegador. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_LUCIA = 'd1111111-1111-4111-8111-111111111111';
const ID_PLAN = 'a1111111-1111-4111-8111-111111111111';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000002';
const ID_ENTRENADOR = 'e1111111-1111-4111-8111-111111111111';
// Domingo 20/12/2026 10:00 en Lima.
const AHORA = new Date('2026-12-20T15:00:00.000Z');
const GENERADO = '2026-12-20T15:42:00.000Z';

const OPCIONES = {
  reportes: [
    'INGRESOS',
    'INGRESOS_DIARIOS',
    'CIERRES_CAJA',
    'PAGOS_YAPE_TRANSFERENCIA',
    'AJUSTES_DE_MONTO',
    'PAGOS_ENTRENADORES',
  ],
  personas: [
    { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' },
    { id: ID_LUCIA, nombres: 'Lucía', apellidos: 'Benites Rojas' },
  ],
  planes: [
    { id: ID_PLAN, nombre: 'Básico mensual', activo: true },
    { id: 'a2222222-2222-4222-8222-222222222222', nombre: 'Intermedio 2026', activo: false },
  ],
  entrenadores: [{ id: ID_ENTRENADOR, nombres: 'Jorge', apellidos: 'Salazar Ruiz' }],
  ajustadores: [{ id: ID_LUCIA, nombres: 'Lucía', apellidos: 'Benites Rojas' }],
};
const OPCIONES_DE_SECRETARIA = {
  ...OPCIONES,
  reportes: ['INGRESOS', 'INGRESOS_DIARIOS', 'CIERRES_CAJA', 'PAGOS_YAPE_TRANSFERENCIA'],
  personas: [OPCIONES.personas[0]],
  entrenadores: [],
  ajustadores: [],
};

function montos(efectivo: string, yape: string, transferencia: string, total: string, cantidad: number) {
  return { efectivo, yape, transferencia, total, cantidad };
}

function ingresos(extra: Record<string, unknown> = {}) {
  return {
    reporte: 'INGRESOS',
    desde: '2026-12-01',
    hasta: '2026-12-20',
    generadoEn: GENERADO,
    alcance: 'TODO',
    filtros: null,
    ingresos: {
      total: montos('1500.00', '2300.25', '640.00', '4440.25', 30),
      porConcepto: [
        { concepto: 'INSCRIPCION', ...montos('100.00', '0.00', '0.00', '100.00', 1) },
        { concepto: 'MENSUALIDAD', ...montos('1400.00', '2300.25', '640.00', '4340.25', 28) },
        { concepto: 'CLASE_PARTICULAR', ...montos('0.00', '0.00', '0.00', '0.00', 0) },
        { concepto: 'AJUSTE', ...montos('0.00', '0.00', '0.00', '0.00', 1) },
      ],
    },
    porDia: [
      { fecha: '2026-12-19', ...montos('120.00', '88.50', '0.00', '208.50', 3) },
      { fecha: '2026-12-20', ...montos('0.00', '0.00', '0.00', '0.00', 0) },
    ],
    porSemana: [{ desde: '2026-12-14', hasta: '2026-12-20', ...montos('120.00', '88.50', '0.00', '208.50', 3) }],
    porMes: [
      { mes: '2026-12', desde: '2026-12-01', hasta: '2026-12-20', ...montos('120.00', '88.50', '0.00', '208.50', 3) },
    ],
    ajustes: { cantidad: 2, montoCalculado: '310.00', rebajas: '30.00', recargos: '30.00', montoCobrado: '310.00' },
    egresos: {
      total: '150.50',
      porConcepto: [
        { concepto: 'EGRESO_MENOR', monto: '50.50', cantidad: 2 },
        { concepto: 'PAGO_ENTRENADOR', monto: '100.00', cantidad: 1 },
        { concepto: 'AJUSTE', monto: '0.00', cantidad: 0 },
      ],
    },
    neto: '-12.30',
    ...extra,
  };
}

function cobro(i: number) {
  return {
    fecha: '2026-12-20',
    hora: '09:15',
    persona: { nombres: 'Lucía', apellidos: 'Benites Rojas' },
    concepto: 'MENSUALIDAD',
    metodo: 'YAPE',
    monto: '88.00',
    alumno: { nombres: `Alumno${i}`, apellidos: 'Huamán' },
    plan: 'Básico mensual',
    periodo: periodoDeMeses('2026-12'),
    numeroOperacion: `0045${i}`,
    detalle: null,
  };
}

function diarios(cantidad: number) {
  return {
    reporte: 'INGRESOS_DIARIOS',
    desde: '2026-12-20',
    hasta: '2026-12-20',
    generadoEn: GENERADO,
    alcance: 'TODO',
    filtros: null,
    cobros: Array.from({ length: cantidad }, (_, i) => cobro(i + 1)),
    porDia: [{ fecha: '2026-12-20', ...montos('0.00', '8800.00', '0.00', '8800.00', cantidad) }],
    totales: montos('0.00', '8800.00', '0.00', '8800.00', cantidad),
  };
}

function cierres() {
  const lucia = { nombres: 'Lucía', apellidos: 'Benites Rojas' };
  return {
    reporte: 'CIERRES_CAJA',
    desde: '2026-12-01',
    hasta: '2026-12-20',
    generadoEn: GENERADO,
    alcance: 'TODO',
    filtros: null,
    cajas: [
      {
        id: ID_CAJA,
        fecha: '2026-12-18',
        persona: lucia,
        estado: 'CERRADA',
        abiertaEn: '2026-12-18T13:30:00.000Z',
        montoInicial: '100.00',
        ingresos: { efectivo: '42.00', yape: '0.00', transferencia: '0.00' },
        egresos: '0.00',
        esperado: { efectivo: '142.00', yape: '0.00', transferencia: '0.00' },
        cierre: {
          montoDeclarado: '137.50',
          diferencia: '-4.50',
          declaradoYape: '0.00',
          declaradoTransferencia: '0.00',
          diferenciaYape: '0.00',
          diferenciaTransferencia: '0.00',
          diferenciaTotal: '-4.50',
          recibidoPor: 'Marta Salas',
          resultado: 'FALTANTE',
          tardio: false,
          cerradoPor: lucia,
          cerradoEn: '2026-12-18T23:05:00.000Z',
          observacion: null,
        },
      },
      {
        id: 'c0000000-0000-4000-8000-000000000003',
        fecha: '2026-12-20',
        persona: lucia,
        estado: 'ABIERTA',
        abiertaEn: '2026-12-20T13:30:00.000Z',
        montoInicial: '50.00',
        ingresos: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
        egresos: '0.00',
        esperado: { efectivo: '50.00', yape: '0.00', transferencia: '0.00' },
        cierre: null,
      },
    ],
    totales: {
      cajas: 2,
      abiertas: 1,
      cerradas: 1,
      montoInicial: '150.00',
      ingresos: { efectivo: '42.00', yape: '0.00', transferencia: '0.00' },
      egresos: '0.00',
      esperado: { efectivo: '192.00', yape: '0.00', transferencia: '0.00' },
      declarado: '137.50',
      diferencia: '-4.50',
      declaradoYape: '0.00',
      declaradoTransferencia: '0.00',
      diferenciaYape: '0.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '-4.50',
      cajasConDiferencia: 1,
    },
  };
}

const LUCIA = { nombres: 'Lucía', apellidos: 'Benites Rojas' };

function pagosYape(extra: Record<string, unknown> = {}) {
  return {
    reporte: 'PAGOS_YAPE_TRANSFERENCIA',
    desde: '2026-12-01',
    hasta: '2026-12-20',
    generadoEn: GENERADO,
    alcance: 'TODO',
    filtros: null,
    pagos: [
      {
        // 19/12 21:30 en Lima.
        enviadoEn: '2026-12-20T02:30:00.000Z',
        metodo: 'YAPE',
        estado: 'PENDIENTE_VERIFICACION',
        monto: '88.00',
        persona: { nombres: 'Marco', apellidos: 'Huamán Paz' },
        concepto: 'MENSUALIDAD',
        periodo: periodoDeMeses('2026-12'),
        numeroOperacion: '00451234',
        fechaOperacion: '2026-12-19',
        verificadoPor: null,
        verificadoEn: null,
        motivoRechazo: null,
      },
      {
        enviadoEn: '2026-12-18T15:00:00.000Z',
        metodo: 'TRANSFERENCIA',
        estado: 'RECHAZADO',
        monto: '1200.50',
        persona: { nombres: 'Ana', apellidos: 'Torres Gil' },
        concepto: 'INSCRIPCION',
        periodo: null,
        numeroOperacion: null,
        fechaOperacion: null,
        verificadoPor: LUCIA,
        verificadoEn: '2026-12-18T16:10:00.000Z',
        motivoRechazo: 'El monto no coincide con el comprobante.',
      },
    ],
    totales: { pendientes: { cantidad: 1, monto: '88.00' }, rechazados: { cantidad: 1, monto: '1200.50' } },
    ...extra,
  };
}

function ajustes(extra: Record<string, unknown> = {}) {
  const lucia = { nombres: 'Lucía', apellidos: 'Benites Rojas' };
  return {
    reporte: 'AJUSTES_DE_MONTO',
    desde: '2026-12-01',
    hasta: '2026-12-20',
    generadoEn: GENERADO,
    alcance: 'TODO',
    filtros: null,
    cobros: [
      {
        fecha: '2026-12-19',
        alumno: { nombres: 'Marco', apellidos: 'Huamán Paz' },
        plan: 'Básico mensual',
        periodo: periodoDeMeses('2026-12'),
        concepto: 'MENSUALIDAD',
        metodo: 'YAPE',
        montoCalculado: '210.00',
        montoCobrado: '180.00',
        diferencia: '-30.00',
        motivo: 'Descuento por hermanos',
        ajustadoPor: lucia,
      },
      {
        fecha: '2026-12-19',
        alumno: { nombres: 'Sofía', apellidos: 'Rojas Díaz' },
        plan: 'Básico mensual',
        periodo: periodoDeMeses('2026-12'),
        concepto: 'INSCRIPCION',
        metodo: 'EFECTIVO',
        montoCalculado: '100.00',
        montoCobrado: '130.00',
        diferencia: '30.00',
        motivo: 'Clases extra acordadas',
        ajustadoPor: lucia,
      },
    ],
    porPersona: [
      {
        ajustadoPor: lucia,
        cantidad: 2,
        montoCalculado: '310.00',
        rebajas: '30.00',
        recargos: '30.00',
        montoCobrado: '310.00',
      },
    ],
    totales: { cantidad: 2, montoCalculado: '310.00', rebajas: '30.00', recargos: '30.00', montoCobrado: '310.00' },
    ...extra,
  };
}

function pagosAEntrenadores(extra: Record<string, unknown> = {}) {
  const jorge = { nombres: 'Jorge', apellidos: 'Salazar Ruiz' };
  return {
    reporte: 'PAGOS_ENTRENADORES',
    desde: '2026-12',
    hasta: '2026-12',
    generadoEn: GENERADO,
    alcance: 'TODO',
    filtros: null,
    pagos: [
      {
        periodo: '2026-11',
        fechaPago: '2026-12-05',
        entrenador: jorge,
        concepto: 'Honorarios de noviembre',
        origen: 'DESDE_CAJA',
        monto: '1500.00',
        cajaFecha: '2026-12-05',
        registradoPor: LUCIA,
      },
      {
        periodo: '2026-12',
        fechaPago: '2026-12-18',
        entrenador: jorge,
        concepto: 'Adelanto',
        origen: 'EXTERNO',
        monto: '300.00',
        cajaFecha: null,
        registradoPor: LUCIA,
      },
    ],
    porEntrenador: [{ entrenador: jorge, cantidad: 2, monto: '1800.00' }],
    totales: { cantidad: 2, monto: '1800.00', desdeCaja: '1500.00', externo: '300.00' },
    ...extra,
  };
}

type Manejador = Parameters<typeof simularApi>[0][string];

// Con la 034 la pantalla pide también `opciones-asistencia`; estas pruebas son de los reportes de dinero y no le piden reportes de asistencia.
const OPCIONES_DE_ASISTENCIA_SIN_REPORTES = { reportes: [], clases: [], entrenadores: [], planes: [] };
const PEDIDOS_DE_OPCIONES = ['/api/reportes/opciones', '/api/reportes/opciones-asistencia'];

interface Opciones {
  rol?: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR';
  opciones?: Manejador;
  ingresos?: Manejador;
  diarios?: Manejador;
  cierres?: Manejador;
  yape?: Manejador;
  ajustes?: Manejador;
  entrenadores?: Manejador;
  /** Lo que responden `/xlsx` y `/pdf`: por omisión, el archivo. */
  archivo?: (url: string) => Response | Promise<Response>;
}

function archivoDeLaApi(url = '/api/reportes/ingresos/pdf') {
  const extension = /\/(xlsx|pdf)(\?|$)/.exec(url)?.[1] ?? 'pdf';
  return new Response('contenido', {
    status: 200,
    headers: {
      'Content-Type':
        extension === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf',
      'Content-Disposition': `attachment; filename="delfines-ingresos-2026-12-01-al-2026-12-20.${extension}"`,
    },
  });
}

function servidor(cfg: Opciones = {}) {
  const rol = cfg.rol ?? 'ADMIN';
  const base = simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: null } }),
    'GET /api/reportes/opciones-asistencia': () => ({ estado: 200, cuerpo: OPCIONES_DE_ASISTENCIA_SIN_REPORTES }),
    'GET /api/reportes/opciones':
      cfg.opciones ?? (() => ({ estado: 200, cuerpo: rol === 'ADMIN' ? OPCIONES : OPCIONES_DE_SECRETARIA })),
  });
  const archivo = cfg.archivo ?? archivoDeLaApi;
  const lecturas: [RegExp, Manejador][] = [
    [/^\/api\/reportes\/ingresos(\?|$)/, cfg.ingresos ?? (() => ({ estado: 200, cuerpo: ingresos() }))],
    [/^\/api\/reportes\/ingresos-diarios(\?|$)/, cfg.diarios ?? (() => ({ estado: 200, cuerpo: diarios(3) }))],
    [/^\/api\/reportes\/cierres-caja(\?|$)/, cfg.cierres ?? (() => ({ estado: 200, cuerpo: cierres() }))],
    [/^\/api\/reportes\/pagos-yape-transferencia(\?|$)/, cfg.yape ?? (() => ({ estado: 200, cuerpo: pagosYape() }))],
    [/^\/api\/reportes\/ajustes-de-monto(\?|$)/, cfg.ajustes ?? (() => ({ estado: 200, cuerpo: ajustes() }))],
    [
      /^\/api\/reportes\/pagos-entrenadores(\?|$)/,
      cfg.entrenadores ?? (() => ({ estado: 200, cuerpo: pagosAEntrenadores() })),
    ],
  ];

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, opciones?: RequestInit) => {
      if (/^\/api\/reportes\/[a-z-]+\/(xlsx|pdf)(\?|$)/.test(url)) return Promise.resolve(archivo(url));
      const lectura = lecturas.find(([patron]) => patron.test(url));
      if (!lectura) return base(url, opciones);
      return Promise.resolve(lectura[1](undefined)).then(
        ({ estado, cuerpo }) =>
          new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } }),
      );
    }),
  );
  return base;
}

/** Las direcciones que se pidieron a `/api/reportes`, en orden. */
function pedidos(): string[] {
  const direcciones: string[] = [];
  for (const [url] of vi.mocked(fetch).mock.calls) {
    if (typeof url === 'string' && url.startsWith('/api/reportes')) direcciones.push(url);
  }
  return direcciones;
}

async function abrir(cfg: Opciones = {}) {
  servidor(cfg);
  mostrar('/panel/reportes');
  await screen.findByRole('heading', { level: 1, name: 'Reportes' });
  await screen.findByLabelText('Reporte', { selector: 'select' });
}

const verReporte = () => userEvent.click(screen.getByRole('button', { name: 'Ver reporte' }));

let entregas: { crear: ReturnType<typeof simularUrlLocal>['crear']; clicks: string[] };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
  const { crear } = simularUrlLocal();
  const clicks: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push(this.download);
  });
  entregas = { crear, clicks };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('quién ve «Reportes» y el selector (criterio 41)', () => {
  it('el entrenador ve el aviso de «sin permiso» y no se pide nada a los reportes', async () => {
    servidor({ rol: 'ENTRENADOR' });
    mostrar('/panel/reportes');
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeInTheDocument();
    expect(pedidos()).toEqual([]);
  });

  it('el administrador ve el selector con los reportes que llegan de las opciones y las fechas por omisión del mes en curso', async () => {
    await abrir();
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    const textos = within(selector)
      .getAllByRole('option')
      .map((opcion) => opcion.textContent);
    expect(textos).toEqual([
      'Ingresos y finanzas',
      'Ingresos diarios',
      'Cierres de caja',
      'Pagos por Yape y transferencia',
      'Ajustes de monto',
      'Pagos a entrenadores',
    ]);
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-20');
    for (const filtro of ['Método de pago', 'Concepto', 'Plan', 'Persona de la caja']) {
      expect(screen.getByLabelText(filtro)).toBeInTheDocument();
    }
    expect(screen.queryByLabelText(/Código/)).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Intermedio 2026 (inactivo)' })).toBeInTheDocument();
    expect(pedidos()).toEqual(PEDIDOS_DE_OPCIONES);
  });

  it('solo se ofrecen los reportes que llegan de las opciones, en ese orden', async () => {
    await abrir({
      opciones: () => ({ estado: 200, cuerpo: { ...OPCIONES, reportes: ['INGRESOS', 'AJUSTES_DE_MONTO'] } }),
    });
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    expect(
      within(selector)
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Ingresos y finanzas', 'Ajustes de monto']);
  });

  it('en «Ingresos diarios» las fechas por omisión son solo hoy', async () => {
    await abrir();
    await userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'INGRESOS_DIARIOS');
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-20');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-20');
    expect(screen.queryByLabelText('Método de pago')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Persona de la caja')).toBeInTheDocument();
  });

  it('no pide el reporte al escribir: solo al pulsar «Ver reporte»', async () => {
    await abrir();
    await userEvent.selectOptions(screen.getByLabelText('Método de pago'), 'YAPE');
    expect(pedidos()).toEqual(PEDIDOS_DE_OPCIONES);
    await verReporte();
    await screen.findByRole('heading', { name: 'Ingresos por concepto' });
    expect(pedidos()).toEqual([
      ...PEDIDOS_DE_OPCIONES,
      '/api/reportes/ingresos?desde=2026-12-01&hasta=2026-12-20&metodo=YAPE',
    ]);
  });
});

describe('validación de los filtros (criterios 10 y 22)', () => {
  it('una fecha inicial posterior a la final se dice junto al campo y no se pide nada', async () => {
    await abrir();
    await userEvent.clear(screen.getByLabelText('Desde'));
    await userEvent.type(screen.getByLabelText('Desde'), '2026-12-15');
    await userEvent.clear(screen.getByLabelText('Hasta'));
    await userEvent.type(screen.getByLabelText('Hasta'), '2026-12-10');
    await verReporte();
    expect(await screen.findByText('La fecha inicial no puede ser posterior a la final.')).toBeInTheDocument();
    expect(pedidos()).toEqual(PEDIDOS_DE_OPCIONES);
  });

  it('más de 12 meses se rechaza con el mensaje del periodo', async () => {
    await abrir();
    await userEvent.clear(screen.getByLabelText('Desde'));
    await userEvent.type(screen.getByLabelText('Desde'), '2025-12-01');
    await verReporte();
    expect(
      await screen.findByText('El periodo no puede pasar de 12 meses. Consulta o exporta en partes.'),
    ).toBeInTheDocument();
    expect(pedidos()).toEqual(PEDIDOS_DE_OPCIONES);
  });

  it('una fecha final posterior a hoy se dice en «Hasta»', async () => {
    await abrir();
    await userEvent.clear(screen.getByLabelText('Hasta'));
    await userEvent.type(screen.getByLabelText('Hasta'), '2026-12-21');
    await verReporte();
    expect(await screen.findByText('La fecha no puede ser posterior a hoy.')).toBeInTheDocument();
  });
});

describe('resultados (criterio 42)', () => {
  it('R1: carga, totales con formatearSoles, desglose, ajustes, egresos y neto con signo', async () => {
    let soltar: () => void = () => undefined;
    await abrir({
      ingresos: () =>
        new Promise((resolver) => {
          soltar = () => resolver({ estado: 200, cuerpo: ingresos() });
        }),
    });
    await verReporte();
    expect(await screen.findByText('Cargando el reporte…')).toBeInTheDocument();
    soltar();
    const resultado = await screen.findByRole('region', { name: 'Resultado' });
    const ingresosBloque = await within(resultado).findByRole('region', { name: 'Ingresos' });
    expect(ingresosBloque).toHaveTextContent('S/ 4,440.25');
    expect(ingresosBloque).toHaveTextContent('S/ 2,300.25');
    expect(resultado).toHaveTextContent('Del 01/12/2026 al 20/12/2026');
    expect(resultado).toHaveTextContent('Datos de las 10:42');
    const egresos = within(resultado).getByRole('region', { name: 'Egresos y neto' });
    expect(egresos).toHaveTextContent('S/ 150.50');
    expect(egresos).toHaveTextContent('-S/ 12.30');
    const bloqueDeAjustes = within(resultado).getByRole('region', { name: 'Ajustes de monto' });
    for (const texto of ['Cobros con ajuste', 'Rebajas', 'Recargos', 'S/ 30.00', 'S/ 310.00']) {
      expect(bloqueDeAjustes).toHaveTextContent(texto);
    }
    const conceptos = within(resultado).getByRole('region', { name: 'Ingresos por concepto' });
    expect(within(conceptos).getByRole('cell', { name: 'Clase particular' })).toBeInTheDocument();
    expect(within(conceptos).getByRole('columnheader', { name: 'Yape' })).toBeInTheDocument();
  });

  it('R1: cambia entre día, semana y mes', async () => {
    await abrir();
    await verReporte();
    await screen.findByRole('region', { name: 'Ingresos por día' });
    expect(screen.getByRole('button', { name: 'Por día' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Por semana' }));
    const semana = screen.getByRole('region', { name: 'Ingresos por semana' });
    expect(within(semana).getByRole('cell', { name: '14/12/2026 al 20/12/2026' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Por mes' }));
    const mes = screen.getByRole('region', { name: 'Ingresos por mes' });
    expect(within(mes).getByRole('cell', { name: 'Diciembre de 2026' })).toBeInTheDocument();
  });

  it('R1: sin egresos ni neto (por el filtro) dice «No aplica con este filtro» y no muestra la tabla de egresos', async () => {
    await abrir({ ingresos: () => ({ estado: 200, cuerpo: ingresos({ egresos: null, neto: null }) }) });
    await verReporte();
    const egresos = await screen.findByRole('region', { name: 'Egresos y neto' });
    expect(egresos.textContent?.match(/No aplica con este filtro/g)).toHaveLength(2);
    expect(screen.queryByRole('region', { name: 'Egresos por concepto' })).not.toBeInTheDocument();
  });

  it('sin movimientos dice «Sin datos en el periodo»', async () => {
    const cero = montos('0.00', '0.00', '0.00', '0.00', 0);
    await abrir({
      ingresos: () => ({
        estado: 200,
        cuerpo: ingresos({
          ingresos: { total: cero, porConcepto: [] },
          egresos: { total: '0.00', porConcepto: [{ concepto: 'EGRESO_MENOR', monto: '0.00', cantidad: 0 }] },
          neto: '0.00',
        }),
      }),
    });
    await verReporte();
    expect(await screen.findByText('Sin datos en el periodo')).toBeInTheDocument();
  });

  it('R2: la tabla de cobros se pagina de 50 en 50', async () => {
    await abrir({ diarios: () => ({ estado: 200, cuerpo: diarios(120) }) });
    await userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'INGRESOS_DIARIOS');
    await verReporte();
    const cobros = await screen.findByRole('region', { name: 'Cobros' });
    expect(within(cobros).getAllByRole('row')).toHaveLength(51);
    expect(screen.getByText('Filas 1 a 50 de 120')).toBeInTheDocument();
    expect(within(cobros).getByRole('cell', { name: 'Alumno1 Huamán' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Página siguiente de Cobros' }));
    expect(screen.getByText('Filas 51 a 100 de 120')).toBeInTheDocument();
    expect(within(cobros).getByRole('cell', { name: 'Alumno51 Huamán' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Página siguiente de Cobros' }));
    expect(screen.getByText('Filas 101 a 120 de 120')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Página siguiente de Cobros' })).toBeDisabled();
  });

  it('R2: un cobro con su concepto, método y monto en palabras y soles, y los totales arriba', async () => {
    await abrir();
    await userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'INGRESOS_DIARIOS');
    await verReporte();
    const totales = await screen.findByRole('region', { name: 'Totales del periodo' });
    expect(totales).toHaveTextContent('S/ 8,800.00');
    const cobros = screen.getByRole('region', { name: 'Cobros' });
    const fila = within(cobros).getAllByRole('row')[1] as HTMLElement;
    for (const texto of ['20/12/2026', '09:15', 'Mensualidad', 'Yape', 'S/ 88.00', 'dic. 2026']) {
      expect(fila).toHaveTextContent(texto);
    }
  });

  it('R3: cada caja enlaza a su detalle, la abierta sale marcada y la diferencia va en palabras', async () => {
    await abrir();
    await userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'CIERRES_CAJA');
    await verReporte();
    const cajas = await screen.findByRole('region', { name: 'Cajas' });
    const enlace = within(cajas).getByRole('link', { name: 'Caja del 18/12/2026 de Lucía Benites Rojas' });
    expect(enlace).toHaveAttribute('href', `/panel/cajas/${ID_CAJA}`);
    expect(within(cajas).getByText('Abierta')).toBeInTheDocument();
    expect(within(cajas).getByText('Efectivo: faltante de S/ 4.50')).toBeInTheDocument();
    const totales = screen.getByRole('region', { name: 'Totales del periodo' });
    expect(totales).toHaveTextContent('1 abierta y 1 cerrada');
    expect(totales).toHaveTextContent('Cajas que no cuadran1');
  });

  it('R3: una caja MIXTA dice qué método sobra y cuál falta, y la suma en cero no es «Cuadra» (040, criterio 25)', async () => {
    const base = cierres();
    const [cerrada, abierta] = base.cajas;
    await abrir({
      cierres: () => ({
        estado: 200,
        cuerpo: {
          ...base,
          cajas: [
            {
              ...cerrada,
              cierre: {
                ...cerrada?.cierre,
                diferencia: '-80.00',
                declaradoYape: '80.00',
                diferenciaYape: '80.00',
                diferenciaTotal: '0.00',
                resultado: 'MIXTO',
              },
            },
            abierta,
          ],
          totales: { ...base.totales, diferencia: '0.00', diferenciaTotal: '0.00' },
        },
      }),
    });
    await userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'CIERRES_CAJA');
    await verReporte();
    const cajas = await screen.findByRole('region', { name: 'Cajas' });
    expect(within(cajas).getByText('Efectivo: faltante de S/ 80.00 · Yape: sobrante de S/ 80.00')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Totales del periodo' })).queryByText('Cuadra'),
    ).not.toBeInTheDocument();
  });

  it('un 422 dice el mensaje del tope y no ofrece descargas', async () => {
    await abrir({ ingresos: () => error('REPORTE_DEMASIADO_GRANDE', 422, { tope: 5000 }) });
    await verReporte();
    expect(
      await screen.findByText(
        'El reporte tiene más de 5 000 filas. Elige un periodo más corto o descárgalo en partes.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Descargar Excel' })).not.toBeInTheDocument();
  });

  it('un error del servidor ofrece «Reintentar»', async () => {
    let intentos = 0;
    await abrir({
      ingresos: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: ingresos() };
      },
    });
    await verReporte();
    expect(await screen.findByText(/No se pudo cargar el reporte/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('region', { name: 'Ingresos por concepto' })).toBeInTheDocument();
  });

  it('un 403 deja la pantalla sin ninguna cifra', async () => {
    await abrir({ ingresos: () => error('SIN_PERMISO', 403) });
    await verReporte();
    expect(await screen.findByText('No se pueden mostrar los reportes.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver reporte' })).not.toBeInTheDocument();
    expect(screen.queryByText(/S\//)).not.toBeInTheDocument();
  });

  it('un 400 de la API se dice junto al campo', async () => {
    await abrir({
      ingresos: () =>
        error('SOLICITUD_INVALIDA', 400, {
          errores: [{ campo: 'hasta', mensaje: 'La fecha no puede ser posterior a hoy.' }],
        }),
    });
    await verReporte();
    expect(await screen.findByText('La fecha no puede ser posterior a hoy.')).toBeInTheDocument();
  });
});

describe('descargas (criterio 43)', () => {
  it('«Descargar Excel» pide el archivo con los filtros del reporte que se ve, muestra «Preparando el archivo…» y lo entrega con el nombre de la API', async () => {
    let soltar: () => void = () => undefined;
    await abrir({
      archivo: (url) =>
        new Promise<Response>((resolver) => {
          soltar = () => resolver(archivoDeLaApi(url));
        }),
    });
    await userEvent.selectOptions(screen.getByLabelText('Método de pago'), 'YAPE');
    await verReporte();
    await screen.findByRole('region', { name: 'Ingresos por concepto' });
    // Lo escrito después de ver el reporte no cambia lo que se descarga.
    await userEvent.selectOptions(screen.getByLabelText('Método de pago'), 'EFECTIVO');
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    expect(await screen.findByRole('button', { name: 'Preparando el archivo…' })).toBeDisabled();
    // Sin dos descargas a la vez.
    expect(screen.getByRole('button', { name: 'Descargar PDF' })).toBeDisabled();
    await waitFor(() =>
      expect(pedidos()).toContain('/api/reportes/ingresos/xlsx?desde=2026-12-01&hasta=2026-12-20&metodo=YAPE'),
    );
    soltar();
    await waitFor(() => expect(entregas.clicks).toEqual(['delfines-ingresos-2026-12-01-al-2026-12-20.xlsx']));
    expect(await screen.findByRole('button', { name: 'Descargar Excel' })).toBeEnabled();
  });

  it('«Descargar PDF» entrega el archivo con el nombre que manda la API', async () => {
    await abrir();
    await verReporte();
    await screen.findByRole('region', { name: 'Ingresos por concepto' });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(entregas.clicks).toEqual(['delfines-ingresos-2026-12-01-al-2026-12-20.pdf']));
    expect(entregas.crear).toHaveBeenCalledTimes(1);
    expect(pedidos()).toContain('/api/reportes/ingresos/pdf?desde=2026-12-01&hasta=2026-12-20');
    expect(await screen.findByRole('button', { name: 'Descargar PDF' })).toBeEnabled();
  });

  const ERRORES: [string, () => Response, string][] = [
    [
      '429',
      () => new Response(JSON.stringify({ codigo: 'DEMASIADAS_SOLICITUDES', mensaje: 'x' }), { status: 429 }),
      'Hay muchas descargas en curso. Intenta en unos segundos.',
    ],
    [
      '422',
      () => new Response(JSON.stringify({ codigo: 'REPORTE_DEMASIADO_GRANDE', mensaje: 'x' }), { status: 422 }),
      'El reporte tiene más de 5 000 filas. Elige un periodo más corto o descárgalo en partes.',
    ],
    [
      '500',
      () => new Response(JSON.stringify({ codigo: 'ERROR_INTERNO', mensaje: 'x' }), { status: 500 }),
      'No se pudo descargar el archivo',
    ],
  ];
  for (const [estado, respuesta, mensaje] of ERRORES) {
    it(`un ${estado} al descargar dice «${mensaje}»`, async () => {
      await abrir({ archivo: respuesta });
      await verReporte();
      await screen.findByRole('region', { name: 'Ingresos por concepto' });
      await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
      expect(await screen.findByText(mensaje)).toBeInTheDocument();
      expect(entregas.clicks).toEqual([]);
      expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeEnabled();
    });
  }

  it('un 400 al descargar se dice junto al campo', async () => {
    await abrir({
      archivo: () =>
        new Response(
          JSON.stringify({
            codigo: 'SOLICITUD_INVALIDA',
            mensaje: 'x',
            detalles: { errores: [{ campo: 'desde', mensaje: 'La fecha inicial no puede ser posterior a la final.' }] },
          }),
          { status: 400 },
        ),
    });
    await verReporte();
    await screen.findByRole('region', { name: 'Ingresos por concepto' });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    expect(await screen.findByText('La fecha inicial no puede ser posterior a la final.')).toBeInTheDocument();
  });

  it('un 403 al descargar deja la pantalla sin ninguna cifra', async () => {
    await abrir({
      archivo: () => new Response(JSON.stringify({ codigo: 'SIN_PERMISO', mensaje: 'x' }), { status: 403 }),
    });
    await verReporte();
    await screen.findByRole('region', { name: 'Ingresos por concepto' });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    expect(await screen.findByText('No se pueden mostrar los reportes.')).toBeInTheDocument();
    expect(screen.queryByText(/S\//)).not.toBeInTheDocument();
  });
});

describe('la secretaria y el celular (criterio 44)', () => {
  it('ve «Ves solo tus cajas», no elige persona y no hay filtro de código', async () => {
    await abrir({ rol: 'SECRETARIA' });
    expect(screen.getByText('Ves solo tus cajas.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Persona de la caja')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Código/)).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'CIERRES_CAJA');
    expect(screen.queryByLabelText('Persona de la caja')).not.toBeInTheDocument();
  });

  it('el administrador no ve el aviso de la secretaria', async () => {
    await abrir();
    expect(screen.queryByText('Ves solo tus cajas.')).not.toBeInTheDocument();
  });

  it('cada tabla tiene su título y sus encabezados de columna', async () => {
    await abrir();
    await verReporte();
    for (const tabla of await screen.findAllByRole('table')) {
      expect(tabla.querySelector('caption')?.textContent).toBeTruthy();
      expect(within(tabla).getAllByRole('columnheader').length).toBeGreaterThan(1);
    }
  });
});

describe('R8 · pagos por Yape y transferencia (criterios 27, 28, 41 y 42)', () => {
  const elegirR8 = () =>
    userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'PAGOS_YAPE_TRANSFERENCIA');

  it('sus filtros son las fechas del mes y el estado; no pide persona ni código', async () => {
    await abrir();
    await elegirR8();
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-20');
    const estado = screen.getByLabelText('Estado del pago');
    expect(
      within(estado)
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Pendientes y rechazados', 'Pendiente de verificación', 'Rechazado']);
    expect(screen.queryByLabelText('Persona de la caja')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Quién ajustó')).not.toBeInTheDocument();
  });

  it('pide la consulta con el estado y muestra totales, estados en palabras y montos en soles', async () => {
    await abrir();
    await elegirR8();
    await userEvent.selectOptions(screen.getByLabelText('Estado del pago'), 'RECHAZADO');
    await verReporte();
    const totales = await screen.findByRole('region', { name: 'Totales del periodo' });
    expect(totales).toHaveTextContent('S/ 88.00');
    expect(totales).toHaveTextContent('S/ 1,200.50');
    expect(pedidos()).toContain(
      '/api/reportes/pagos-yape-transferencia?desde=2026-12-01&estado=RECHAZADO&hasta=2026-12-20',
    );
    const pagos = screen.getByRole('region', { name: 'Pagos' });
    const filas = within(pagos).getAllByRole('row');
    expect(filas).toHaveLength(3);
    for (const texto of [
      '19/12/2026 21:30',
      'Yape',
      'Pendiente de verificación',
      'S/ 88.00',
      'Marco Huamán Paz',
      'Mensualidad',
      'dic. 2026',
      '00451234',
      '19/12/2026',
    ]) {
      expect(filas[1]).toHaveTextContent(texto);
    }
    for (const texto of [
      'Transferencia',
      'Rechazado',
      'S/ 1,200.50',
      'Inscripción',
      'Lucía Benites Rojas',
      'El monto no coincide con el comprobante.',
    ]) {
      expect(filas[2]).toHaveTextContent(texto);
    }
    // Un pago sin dato lleva la raya, no un texto inventado.
    expect(filas[2]).toHaveTextContent('—');
  });

  it('un mensaje escrito por una persona se muestra como texto, no como código', async () => {
    const pago = pagosYape().pagos[1] as Record<string, unknown>;
    await abrir({
      yape: () => ({
        estado: 200,
        cuerpo: pagosYape({ pagos: [{ ...pago, motivoRechazo: '<img src=x onerror=alert(1)>' }] }),
      }),
    });
    await elegirR8();
    await verReporte();
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    // La única imagen de la página es el símbolo de Mybra Tech de la cabecera: el texto no crea ninguna.
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('sin pagos dice «Sin datos en el periodo»', async () => {
    await abrir({
      yape: () => ({
        estado: 200,
        cuerpo: pagosYape({
          pagos: [],
          totales: { pendientes: { cantidad: 0, monto: '0.00' }, rechazados: { cantidad: 0, monto: '0.00' } },
        }),
      }),
    });
    await elegirR8();
    await verReporte();
    expect(await screen.findByText('Sin datos en el periodo')).toBeInTheDocument();
  });

  it('descarga el Excel y el PDF con los filtros que se ven', async () => {
    await abrir();
    await elegirR8();
    await userEvent.selectOptions(screen.getByLabelText('Estado del pago'), 'PENDIENTE_VERIFICACION');
    await verReporte();
    await screen.findByRole('region', { name: 'Pagos' });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() =>
      expect(pedidos()).toContain(
        '/api/reportes/pagos-yape-transferencia/pdf?desde=2026-12-01&estado=PENDIENTE_VERIFICACION&hasta=2026-12-20',
      ),
    );
    await waitFor(() => expect(entregas.clicks).toHaveLength(1));
  });

  it('la secretaria lo ve en el selector, con un aviso que dice qué rechazados ve, no el de «solo tus cajas»', async () => {
    await abrir({ rol: 'SECRETARIA' });
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    expect(
      within(selector)
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Ingresos y finanzas', 'Ingresos diarios', 'Cierres de caja', 'Pagos por Yape y transferencia']);
    await elegirR8();
    expect(
      screen.getByText('Ves todos los pagos pendientes de verificar y solo los rechazados por ti.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Ves solo tus cajas.')).not.toBeInTheDocument();
    await verReporte();
    expect(await screen.findByRole('region', { name: 'Pagos' })).toBeInTheDocument();
  });

  it('una fecha final posterior a hoy se dice en «Hasta» y no se pide nada', async () => {
    await abrir();
    await elegirR8();
    await userEvent.clear(screen.getByLabelText('Hasta'));
    await userEvent.type(screen.getByLabelText('Hasta'), '2026-12-21');
    await verReporte();
    expect(await screen.findByText('La fecha no puede ser posterior a hoy.')).toBeInTheDocument();
    expect(pedidos()).toEqual(PEDIDOS_DE_OPCIONES);
  });
});

describe('R9 · ajustes de monto (039, criterio 12)', () => {
  const elegirR9 = () =>
    userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'AJUSTES_DE_MONTO');

  it('sus filtros son las fechas y quién ajustó, con las personas que da la API', async () => {
    await abrir();
    await elegirR9();
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(
      within(screen.getByLabelText('Quién ajustó'))
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Todas las personas', 'Lucía Benites Rojas']);
    expect(screen.queryByLabelText('Método de pago')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Persona de la caja')).not.toBeInTheDocument();
  });

  it('muestra los totales, lo de cada persona y cada ajuste con su diferencia y su motivo', async () => {
    await abrir();
    await elegirR9();
    await userEvent.selectOptions(screen.getByLabelText('Quién ajustó'), ID_LUCIA);
    await verReporte();
    const totales = await screen.findByRole('region', { name: 'Totales del periodo' });
    for (const texto of ['Rebajas', 'Recargos', 'S/ 30.00', 'S/ 310.00']) expect(totales).toHaveTextContent(texto);
    expect(pedidos()).toContain(
      `/api/reportes/ajustes-de-monto?ajustadoPorId=${ID_LUCIA}&desde=2026-12-01&hasta=2026-12-20`,
    );
    const porPersona = screen.getByRole('region', { name: 'Por persona' });
    expect(within(porPersona).getAllByRole('row')[1]).toHaveTextContent('Lucía Benites Rojas');
    const filas = within(screen.getByRole('region', { name: 'Ajustes' })).getAllByRole('row');
    for (const texto of ['19/12/2026', 'Marco Huamán Paz', 'dic. 2026', 'S/ 210.00', 'S/ 180.00', '-S/ 30.00']) {
      expect(filas[1]).toHaveTextContent(texto);
    }
    for (const texto of ['Descuento por hermanos', 'Lucía Benites Rojas']) expect(filas[1]).toHaveTextContent(texto);
    expect(filas[2]).toHaveTextContent('S/ 30.00');
    expect(filas[2]).not.toHaveTextContent('-S/ 30.00');
  });

  it('sin ajustes dice «Sin datos en el periodo»', async () => {
    await abrir({
      ajustes: () => ({
        estado: 200,
        cuerpo: ajustes({
          cobros: [],
          porPersona: [],
          totales: {
            cantidad: 0,
            montoCalculado: '0.00',
            rebajas: '0.00',
            recargos: '0.00',
            montoCobrado: '0.00',
          },
        }),
      }),
    });
    await elegirR9();
    await verReporte();
    expect(await screen.findByText('Sin datos en el periodo')).toBeInTheDocument();
  });

  it('la secretaria no lo ve en el selector', async () => {
    await abrir({ rol: 'SECRETARIA' });
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    expect(within(selector).queryByRole('option', { name: 'Ajustes de monto' })).not.toBeInTheDocument();
    expect(within(selector).queryByRole('option', { name: 'Pagos a entrenadores' })).not.toBeInTheDocument();
  });

  it('descarga el Excel con quien ajustó', async () => {
    await abrir();
    await elegirR9();
    await userEvent.selectOptions(screen.getByLabelText('Quién ajustó'), ID_LUCIA);
    await verReporte();
    await screen.findByRole('region', { name: 'Ajustes' });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() =>
      expect(pedidos()).toContain(
        `/api/reportes/ajustes-de-monto/xlsx?ajustadoPorId=${ID_LUCIA}&desde=2026-12-01&hasta=2026-12-20`,
      ),
    );
  });
});

describe('R14 · pagos a entrenadores (criterios 31, 41 y 42)', () => {
  const elegirR14 = () =>
    userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'PAGOS_ENTRENADORES');

  it('se filtra por meses (el de hoy por omisión) y por entrenador, no por días', async () => {
    await abrir();
    await elegirR14();
    expect(screen.getByLabelText('Desde el mes')).toHaveAttribute('type', 'month');
    expect(screen.getByLabelText('Desde el mes')).toHaveValue('2026-12');
    expect(screen.getByLabelText('Hasta el mes')).toHaveValue('2026-12');
    expect(screen.queryByLabelText('Desde')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Hasta')).not.toBeInTheDocument();
    const entrenador = screen.getByLabelText('Entrenador');
    expect(
      within(entrenador)
        .getAllByRole('option')
        .map((opcion) => opcion.textContent),
    ).toEqual(['Todos los entrenadores', 'Jorge Salazar Ruiz']);
    expect(
      screen.getByText('Si dejas los meses vacíos, se muestra el mes de hoy.', { exact: false }),
    ).toBeInTheDocument();
  });

  it('pide los meses y el entrenador, y muestra el periodo en palabras, los totales y las tablas', async () => {
    await abrir();
    await elegirR14();
    await userEvent.selectOptions(screen.getByLabelText('Entrenador'), ID_ENTRENADOR);
    await verReporte();
    const resultado = await screen.findByRole('region', { name: 'Resultado' });
    await within(resultado).findByRole('region', { name: 'Totales del periodo' });
    expect(pedidos()).toContain(
      `/api/reportes/pagos-entrenadores?desde=2026-12&entrenadorId=${ID_ENTRENADOR}&hasta=2026-12`,
    );
    expect(resultado).toHaveTextContent('De diciembre de 2026 a diciembre de 2026.');
    const totales = within(resultado).getByRole('region', { name: 'Totales del periodo' });
    for (const texto of ['S/ 1,800.00', 'S/ 1,500.00', 'S/ 300.00']) expect(totales).toHaveTextContent(texto);
    const porEntrenador = within(resultado).getByRole('region', { name: 'Por entrenador' });
    expect(porEntrenador).toHaveTextContent('Jorge Salazar Ruiz');
    expect(porEntrenador).toHaveTextContent('S/ 1,800.00');
    const filas = within(within(resultado).getByRole('region', { name: 'Pagos' })).getAllByRole('row');
    for (const texto of [
      'Noviembre de 2026',
      '05/12/2026',
      'Honorarios de noviembre',
      'Desde caja',
      'S/ 1,500.00',
      'Lucía Benites Rojas',
    ]) {
      expect(filas[1]).toHaveTextContent(texto);
    }
    for (const texto of ['Diciembre de 2026', 'Externo', 'S/ 300.00', '—']) expect(filas[2]).toHaveTextContent(texto);
  });

  it('más de 12 meses se rechaza con el mensaje del periodo y no se pide', async () => {
    await abrir();
    await elegirR14();
    await userEvent.clear(screen.getByLabelText('Desde el mes'));
    await userEvent.type(screen.getByLabelText('Desde el mes'), '2025-12');
    await verReporte();
    expect(
      await screen.findByText('El periodo no puede pasar de 12 meses. Consulta o exporta en partes.'),
    ).toBeInTheDocument();
    expect(pedidos()).toEqual(PEDIDOS_DE_OPCIONES);
  });

  it('un mes inicial posterior al final o un mes futuro se dicen junto al campo', async () => {
    await abrir();
    await elegirR14();
    await userEvent.clear(screen.getByLabelText('Hasta el mes'));
    await userEvent.type(screen.getByLabelText('Hasta el mes'), '2027-01');
    await verReporte();
    expect(await screen.findByText('El mes no puede ser posterior al mes de hoy.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Hasta el mes'));
    await userEvent.type(screen.getByLabelText('Hasta el mes'), '2026-10');
    await verReporte();
    expect(await screen.findByText('El mes inicial no puede ser posterior al final.')).toBeInTheDocument();
    expect(pedidos()).toEqual(PEDIDOS_DE_OPCIONES);
  });

  it('sin pagos dice «Sin datos en el periodo»', async () => {
    await abrir({
      entrenadores: () => ({
        estado: 200,
        cuerpo: pagosAEntrenadores({
          pagos: [],
          porEntrenador: [],
          totales: { cantidad: 0, monto: '0.00', desdeCaja: '0.00', externo: '0.00' },
        }),
      }),
    });
    await elegirR14();
    await verReporte();
    expect(await screen.findByText('Sin datos en el periodo')).toBeInTheDocument();
  });

  it('descarga el PDF con los meses que se ven', async () => {
    await abrir();
    await elegirR14();
    await verReporte();
    await screen.findByRole('region', { name: 'Pagos' });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() =>
      expect(pedidos()).toContain('/api/reportes/pagos-entrenadores/pdf?desde=2026-12&hasta=2026-12'),
    );
  });

  it('un 422 dice el mensaje del tope', async () => {
    await abrir({ entrenadores: () => error('REPORTE_DEMASIADO_GRANDE', 422, { tope: 5000 }) });
    await elegirR14();
    await verReporte();
    expect(await screen.findByText(/El reporte tiene más de 5 000 filas/)).toBeInTheDocument();
  });
});

describe('estructura de los reportes nuevos (criterio 44)', () => {
  it('cada tabla de R8, R9 y R14 tiene su título y sus encabezados de columna', async () => {
    for (const reporte of ['PAGOS_YAPE_TRANSFERENCIA', 'AJUSTES_DE_MONTO', 'PAGOS_ENTRENADORES']) {
      await abrir();
      await userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), reporte);
      await verReporte();
      for (const tabla of await screen.findAllByRole('table')) {
        expect(tabla.querySelector('caption')?.textContent).toBeTruthy();
        expect(within(tabla).getAllByRole('columnheader').length).toBeGreaterThan(1);
      }
      cleanup();
    }
  });
});

describe('los reportes con cobros de tres meses (039b, criterio 26)', () => {
  const TRES = periodoDeMeses('2027-01', 3);
  const CRUZA = periodoDeMeses('2026-12', 3);

  it('R2: la columna «Mes» dice el periodo abreviado', async () => {
    const datos = diarios(2);
    Object.assign(datos.cobros[0] ?? {}, { periodo: TRES });
    Object.assign(datos.cobros[1] ?? {}, { periodo: CRUZA });
    await abrir({ diarios: () => ({ estado: 200, cuerpo: datos }) });
    await userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'INGRESOS_DIARIOS');
    await verReporte();
    const cobros = await screen.findByRole('region', { name: 'Cobros' });
    expect(within(cobros).getByRole('cell', { name: 'ene. a mar. 2027' })).toBeInTheDocument();
    expect(within(cobros).getByRole('cell', { name: 'dic. 2026 a feb. 2027' })).toBeInTheDocument();
  });

  const elegir = (reporte: string) =>
    userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), reporte);

  it('R8: el pago de tres meses dice su periodo', async () => {
    const datos = pagosYape();
    Object.assign(datos.pagos[0] ?? {}, { periodo: TRES });
    await abrir({ yape: () => ({ estado: 200, cuerpo: datos }) });
    await elegir('PAGOS_YAPE_TRANSFERENCIA');
    await verReporte();
    const pagos = await screen.findByRole('region', { name: 'Pagos' });
    expect(within(pagos).getByRole('cell', { name: 'ene. a mar. 2027' })).toBeInTheDocument();
  });

  it('R9: el ajuste de un cobro de tres meses sale en una fila con su periodo', async () => {
    const datos = ajustes();
    Object.assign(datos.cobros[0] ?? {}, { periodo: CRUZA });
    await abrir({ ajustes: () => ({ estado: 200, cuerpo: datos }) });
    await elegir('AJUSTES_DE_MONTO');
    await verReporte();
    const filas = within(await screen.findByRole('region', { name: 'Ajustes' })).getAllByRole('row');
    expect(filas).toHaveLength(3);
    expect(filas[1]).toHaveTextContent('dic. 2026 a feb. 2027');
  });
});
