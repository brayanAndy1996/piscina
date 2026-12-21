import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// spec 033, criterios 41 a 44 (pruebas no protegidas): la pantalla «Reportes» de la 033a (R1, R2 y R3): quién la ve, el selector y los filtros con sus
// valores por omisión, los resultados, las descargas con sus errores, el aviso de la secretaria y la estructura legible en celular. jsdom no aplica CSS:
// los 360 px se miran en el navegador. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_LUCIA = 'd1111111-1111-4111-8111-111111111111';
const ID_PLAN = 'a1111111-1111-4111-8111-111111111111';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000002';
// Domingo 20/12/2026 10:00 en Lima.
const AHORA = new Date('2026-12-20T15:00:00.000Z');
const GENERADO = '2026-12-20T15:42:00.000Z';

const OPCIONES = {
  reportes: ['INGRESOS', 'INGRESOS_DIARIOS', 'CIERRES_CAJA'],
  personas: [
    { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' },
    { id: ID_LUCIA, nombres: 'Lucía', apellidos: 'Benites Rojas' },
  ],
  planes: [
    { id: ID_PLAN, nombre: 'Básico mensual', activo: true },
    { id: 'a2222222-2222-4222-8222-222222222222', nombre: 'Intermedio 2026', activo: false },
  ],
  entrenadores: [],
  codigos: ['AMIGOS10', 'VERANO26'],
};
const OPCIONES_DE_SECRETARIA = {
  ...OPCIONES,
  personas: [OPCIONES.personas[0]],
  codigos: [],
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
    descuentos: { cantidad: 2, totalSinDescuento: '84.00', montoDescontado: '8.00', totalCobrado: '76.00' },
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
    mes: '2026-12',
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
    },
  };
}

type Manejador = Parameters<typeof simularApi>[0][string];

interface Opciones {
  rol?: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR';
  opciones?: Manejador;
  ingresos?: Manejador;
  diarios?: Manejador;
  cierres?: Manejador;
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
    'GET /api/reportes/opciones':
      cfg.opciones ?? (() => ({ estado: 200, cuerpo: rol === 'ADMIN' ? OPCIONES : OPCIONES_DE_SECRETARIA })),
  });
  const archivo = cfg.archivo ?? archivoDeLaApi;
  const lecturas: [RegExp, Manejador][] = [
    [/^\/api\/reportes\/ingresos(\?|$)/, cfg.ingresos ?? (() => ({ estado: 200, cuerpo: ingresos() }))],
    [/^\/api\/reportes\/ingresos-diarios(\?|$)/, cfg.diarios ?? (() => ({ estado: 200, cuerpo: diarios(3) }))],
    [/^\/api\/reportes\/cierres-caja(\?|$)/, cfg.cierres ?? (() => ({ estado: 200, cuerpo: cierres() }))],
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
    expect(textos).toEqual(['Ingresos y finanzas', 'Ingresos diarios', 'Cierres de caja']);
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-20');
    for (const filtro of ['Método de pago', 'Concepto', 'Plan', 'Persona de la caja', 'Código de descuento']) {
      expect(screen.getByLabelText(filtro)).toBeInTheDocument();
    }
    // El código es una lista para el administrador.
    expect(screen.getByLabelText('Código de descuento').tagName).toBe('SELECT');
    expect(screen.getByRole('option', { name: 'Intermedio 2026 (inactivo)' })).toBeInTheDocument();
    expect(pedidos()).toEqual(['/api/reportes/opciones']);
  });

  it('un reporte que la web no conoce no se ofrece', async () => {
    await abrir({ opciones: () => ({ estado: 200, cuerpo: { ...OPCIONES, reportes: ['INGRESOS', 'DESCUENTOS'] } }) });
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    expect(within(selector).getAllByRole('option')).toHaveLength(1);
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
    expect(pedidos()).toEqual(['/api/reportes/opciones']);
    await verReporte();
    await screen.findByRole('heading', { name: 'Ingresos por concepto' });
    expect(pedidos()).toEqual([
      '/api/reportes/opciones',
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
    expect(pedidos()).toEqual(['/api/reportes/opciones']);
  });

  it('más de 12 meses se rechaza con el mensaje del periodo', async () => {
    await abrir();
    await userEvent.clear(screen.getByLabelText('Desde'));
    await userEvent.type(screen.getByLabelText('Desde'), '2025-12-01');
    await verReporte();
    expect(
      await screen.findByText('El periodo no puede pasar de 12 meses. Consulta o exporta en partes.'),
    ).toBeInTheDocument();
    expect(pedidos()).toEqual(['/api/reportes/opciones']);
  });

  it('una fecha final posterior a hoy se dice en «Hasta»', async () => {
    await abrir();
    await userEvent.clear(screen.getByLabelText('Hasta'));
    await userEvent.type(screen.getByLabelText('Hasta'), '2026-12-21');
    await verReporte();
    expect(await screen.findByText('La fecha no puede ser posterior a hoy.')).toBeInTheDocument();
  });

  it('un código de descuento mal escrito se dice junto al campo (la secretaria lo escribe)', async () => {
    await abrir({ rol: 'SECRETARIA' });
    await userEvent.type(screen.getByLabelText('Código de descuento'), 'a-b');
    await verReporte();
    expect(
      await screen.findByText('El código debe tener de 4 a 20 letras o números, sin tildes ni símbolos.'),
    ).toBeInTheDocument();
    expect(pedidos()).toEqual(['/api/reportes/opciones']);
  });

  it('el código escrito con minúsculas y espacios viaja normalizado', async () => {
    await abrir({ rol: 'SECRETARIA' });
    await userEvent.type(screen.getByLabelText('Código de descuento'), ' verano26 ');
    await verReporte();
    await screen.findByRole('heading', { name: 'Ingresos por concepto' }).catch(() => undefined);
    await waitFor(() =>
      expect(pedidos()).toContain('/api/reportes/ingresos?codigo=VERANO26&desde=2026-12-01&hasta=2026-12-20'),
    );
  });
});

describe('resultados (criterio 42)', () => {
  it('R1: carga, totales con formatearSoles, desglose, descuentos, egresos y neto con signo', async () => {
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
    expect(within(resultado).getByRole('region', { name: 'Descuentos otorgados' })).toHaveTextContent('S/ 8.00');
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
    expect(within(cajas).getByText('Faltante de S/ 4.50')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Totales del periodo' })).toHaveTextContent('1 abierta y 1 cerrada');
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
  it('ve «Ves solo tus cajas», no elige persona y escribe el código', async () => {
    await abrir({ rol: 'SECRETARIA' });
    expect(screen.getByText('Ves solo tus cajas.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Persona de la caja')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Código de descuento').tagName).toBe('INPUT');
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
