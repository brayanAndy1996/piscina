import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// spec 035b, criterio 29 (pruebas no protegidas): R6 «Asistencia de entrenadores» en «Reportes», grupo «Asistencia y operación»: sus filtros, los totales,
// «Por entrenador», «Registros», las dos descargas y sus errores. jsdom no aplica CSS: los 360 px se miran en el navegador. La API se simula.

// Domingo 20/12/2026 10:00 en Lima.
const AHORA = new Date('2026-12-20T15:00:00.000Z');
const ID_MARIO = 'e1111111-1111-4111-8111-111111111111';
const ID_LUCIA = 'e2222222-2222-4222-8222-222222222222';
const ID_CLASE = 'c1111111-1111-4111-8111-111111111111';

const MARIO = { nombres: 'Mario', apellidos: 'Castro Vega' };
const LUCIA = { nombres: 'Lucía', apellidos: 'Ríos Paz' };

const cifras = (extra: Record<string, number> = {}) => ({
  dictadas: 0,
  reemplazos: 0,
  tardanzas: 0,
  faltas: 0,
  faltasReemplazadas: 0,
  particulares: 0,
  ...extra,
});

const registro = (extra: Record<string, unknown>) => ({
  fecha: '2026-12-14',
  clase: { id: ID_CLASE, nivel: 'BASICO' },
  horaInicio: '17:00',
  horaFin: '18:00',
  entrenador: MARIO,
  resultado: 'DICTADA',
  horaLlegada: '17:15',
  estadoLlegada: 'TARDE',
  metodo: 'QR',
  reemplazadoPor: null,
  ...extra,
});

function reporte(extra: Record<string, unknown> = {}) {
  return {
    reporte: 'ASISTENCIA_ENTRENADORES',
    desde: '2026-12-01',
    hasta: '2026-12-20',
    generadoEn: '2026-12-20T15:42:00.000Z',
    alcance: 'TODO',
    filtros: null,
    porEntrenador: [
      { entrenador: MARIO, ...cifras({ dictadas: 1, tardanzas: 1, faltas: 1, faltasReemplazadas: 1 }) },
      { entrenador: LUCIA, ...cifras({ reemplazos: 1, particulares: 2 }) },
    ],
    registros: [
      registro({}),
      registro({
        horaInicio: '18:00',
        horaFin: '19:00',
        resultado: 'FALTA',
        horaLlegada: null,
        estadoLlegada: null,
        metodo: null,
        reemplazadoPor: LUCIA,
      }),
      registro({
        horaInicio: '18:00',
        horaFin: '19:00',
        entrenador: LUCIA,
        resultado: 'REEMPLAZO',
        horaLlegada: '18:05',
        estadoLlegada: null,
        metodo: 'MANUAL',
      }),
    ],
    totales: cifras({ dictadas: 1, reemplazos: 1, tardanzas: 1, faltas: 1, faltasReemplazadas: 1, particulares: 2 }),
    ...extra,
  };
}

const OPCIONES_DE_ASISTENCIA = {
  reportes: ['ASISTENCIA_GENERAL', 'ASISTENCIA_ENTRENADORES'],
  clases: [],
  entrenadores: [
    { id: ID_MARIO, ...MARIO },
    { id: ID_LUCIA, ...LUCIA },
  ],
  planes: [],
};

interface Configuracion {
  rol?: 'ADMIN' | 'SECRETARIA';
  lectura?: (url: string) => { estado: number; cuerpo?: unknown };
  archivo?: (url: string) => Response;
}

const archivoDeLaApi = (url: string) =>
  new Response('contenido', {
    status: 200,
    headers: {
      'Content-Type': url.includes('/pdf')
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="delfines-asistencia-entrenadores-2026-12-01-al-2026-12-20.${url.includes('/pdf') ? 'pdf' : 'xlsx'}"`,
    },
  });

let pedidos: string[];
let descargados: string[];

function servidor({ rol = 'ADMIN', lectura, archivo = archivoDeLaApi }: Configuracion = {}) {
  const base = simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: null } }),
    'GET /api/reportes/opciones': () => ({
      estado: 200,
      cuerpo: { reportes: [], personas: [], planes: [], entrenadores: [], ajustadores: [] },
    }),
    'GET /api/reportes/opciones-asistencia': () => ({ estado: 200, cuerpo: OPCIONES_DE_ASISTENCIA }),
  });
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, opciones?: RequestInit) => {
      if (!url.startsWith('/api/reportes/asistencia-entrenadores')) return base(url, opciones);
      pedidos.push(url);
      if (/\/(xlsx|pdf)(\?|$)/.test(url)) return Promise.resolve(archivo(url));
      const { estado, cuerpo } = lectura?.(url) ?? { estado: 200, cuerpo: reporte() };
      return Promise.resolve(
        new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } }),
      );
    }),
  );
}

async function abrir(configuracion: Configuracion = {}) {
  servidor(configuracion);
  mostrar('/panel/reportes');
  const selector = await screen.findByLabelText('Reporte', { selector: 'select' });
  await userEvent.selectOptions(selector, 'ASISTENCIA_ENTRENADORES');
}

const verReporte = () => userEvent.click(screen.getByRole('button', { name: 'Ver reporte' }));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
  simularUrlLocal();
  pedidos = [];
  descargados = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    descargados.push(this.download);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('R6 «Asistencia de entrenadores» (035b, criterio 29)', () => {
  it('está en «Asistencia y operación» con sus filtros de fechas y entrenador', async () => {
    await abrir();
    const selector = screen.getByLabelText('Reporte', { selector: 'select' });
    const grupo = within(selector).getByRole('group', { name: 'Asistencia y operación' });
    expect(within(grupo).getByRole('option', { name: 'Asistencia de entrenadores' })).toBeInTheDocument();
    const filtros = screen.getByRole('form', { name: 'Filtros de Asistencia de entrenadores' });
    expect(within(filtros).getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(within(filtros).getByLabelText('Hasta')).toHaveValue('2026-12-20');
    const entrenador = within(filtros).getByLabelText('Entrenador');
    expect(within(entrenador).getByRole('option', { name: 'Todos los entrenadores' })).toBeInTheDocument();
    await userEvent.selectOptions(entrenador, ID_LUCIA);
    await verReporte();
    await screen.findByRole('region', { name: 'Resultado' });
    await waitFor(() =>
      expect(pedidos).toEqual([
        `/api/reportes/asistencia-entrenadores?desde=2026-12-01&entrenadorId=${ID_LUCIA}&hasta=2026-12-20`,
      ]),
    );
  });

  it('muestra los totales, «Por entrenador» y «Registros», sin montos', async () => {
    await abrir();
    await verReporte();
    const totales = await screen.findByRole('region', { name: 'Totales del periodo' });
    expect(within(totales).getByText('Faltas reemplazadas').nextSibling).toHaveTextContent('1');
    expect(within(totales).getByText('Clases particulares').nextSibling).toHaveTextContent('2');
    expect(within(totales).getByText(/Control de puntualidad\. No calcula pagos\./)).toBeInTheDocument();

    const porEntrenador = screen.getByRole('table', { name: 'Por entrenador' });
    const [, deMario, deLucia] = within(porEntrenador).getAllByRole('row');
    expect(deMario).toHaveTextContent('Mario Castro Vega101110');
    expect(deLucia).toHaveTextContent('Lucía Ríos Paz010002');

    const registros = screen.getByRole('table', { name: 'Registros' });
    const [, dictada, falta, reemplazo] = within(registros).getAllByRole('row');
    expect(dictada).toHaveTextContent('14/12/2026');
    expect(dictada).toHaveTextContent('17:00 a 18:00Básico');
    expect(dictada).toHaveTextContent('Dictada17:15TardeCódigo QR—');
    expect(falta).toHaveTextContent('Falta——Lucía Ríos Paz');
    expect(reemplazo).toHaveTextContent('Reemplazo18:05Manual—');
    expect(screen.getByRole('main')).not.toHaveTextContent('S/');
  });

  it('sin nada en el periodo lo dice', async () => {
    await abrir({
      lectura: () => ({ estado: 200, cuerpo: reporte({ porEntrenador: [], registros: [], totales: cifras() }) }),
    });
    await verReporte();
    expect(await screen.findByText('Sin datos en el periodo')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('con solo clases particulares muestra «Por entrenador» y dice que no hay registros', async () => {
    await abrir({
      lectura: () => ({
        estado: 200,
        cuerpo: reporte({
          porEntrenador: [{ entrenador: LUCIA, ...cifras({ particulares: 2 }) }],
          registros: [],
          totales: cifras({ particulares: 2 }),
        }),
      }),
    });
    await verReporte();
    expect(await screen.findByRole('table', { name: 'Por entrenador' })).toBeInTheDocument();
    expect(screen.getByText(/solo clases particulares/)).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Registros' })).not.toBeInTheDocument();
  });

  it('las dos descargas piden el archivo con los filtros que se ven', async () => {
    await abrir({ rol: 'SECRETARIA' });
    await verReporte();
    await userEvent.click(await screen.findByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(descargados).toHaveLength(1));
    await userEvent.click(await screen.findByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() =>
      expect(descargados).toEqual([
        'delfines-asistencia-entrenadores-2026-12-01-al-2026-12-20.xlsx',
        'delfines-asistencia-entrenadores-2026-12-01-al-2026-12-20.pdf',
      ]),
    );
    expect(pedidos.slice(1)).toEqual([
      '/api/reportes/asistencia-entrenadores/xlsx?desde=2026-12-01&hasta=2026-12-20',
      '/api/reportes/asistencia-entrenadores/pdf?desde=2026-12-01&hasta=2026-12-20',
    ]);
  });

  it('con demasiadas filas (422) pide acortar el periodo, sin «Reintentar»', async () => {
    await abrir({ lectura: () => error('REPORTE_DEMASIADO_GRANDE', 422) });
    await verReporte();
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent(/periodo/);
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('un 403 deja la pantalla sin ninguna cifra', async () => {
    await abrir({ lectura: () => error('SIN_PERMISO', 403) });
    await verReporte();
    expect(await screen.findByText('No se pueden mostrar los reportes.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('un 400 de la API va junto a su campo', async () => {
    await abrir({
      lectura: () => ({
        estado: 400,
        cuerpo: {
          codigo: 'SOLICITUD_INVALIDA',
          mensaje: 'Revisa los datos.',
          detalles: { errores: [{ campo: 'entrenadorId', mensaje: 'El entrenador no es válido.' }] },
        },
      }),
    });
    await verReporte();
    expect(await screen.findByText('El entrenador no es válido.')).toBeInTheDocument();
  });

  it('con demasiadas descargas en curso (429) lo dice', async () => {
    await abrir({
      archivo: () =>
        new Response(JSON.stringify({ codigo: 'DEMASIADAS_SOLICITUDES', mensaje: 'x' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    await verReporte();
    await userEvent.click(await screen.findByRole('button', { name: 'Descargar Excel' }));
    expect(await screen.findByText(/muchas descargas/)).toBeInTheDocument();
  });
});
