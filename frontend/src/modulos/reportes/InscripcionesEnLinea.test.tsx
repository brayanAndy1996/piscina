import { periodoDeMeses } from '@aquagestion/contratos';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mostrar, sesionDe, simularApi, simularUrlLocal } from '../../pruebas-api';

// spec 044, criterio 16 (pruebas no protegidas): «Inscripciones en línea» en la pantalla «Reportes»: quién la ve, sus fechas, la cantidad, los totales y la
// tabla, las descargas por partes, el aviso, los errores de la descarga, el teclado y lo que oye un lector de pantalla. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
// Domingo 20/12/2026 10:00 en Lima.
const AHORA = new Date('2026-12-20T15:00:00.000Z');
const RUTA = '/api/reportes/inscripciones-en-linea';
const AVISO = 'Contiene datos personales y fotos, también de menores de edad. No lo compartas.';

const OPCIONES = {
  reportes: [
    'INGRESOS',
    'INGRESOS_DIARIOS',
    'CIERRES_CAJA',
    'PAGOS_YAPE_TRANSFERENCIA',
    'AJUSTES_DE_MONTO',
    'PAGOS_ENTRENADORES',
    'INSCRIPCIONES_EN_LINEA',
  ],
  personas: [],
  planes: [],
  entrenadores: [],
  ajustadores: [],
};

function inscripcion(indice: number, extra: Record<string, unknown> = {}) {
  return {
    fecha: '2026-12-19',
    // 18/12 21:30 en Lima.
    enviadoEn: '2026-12-19T02:30:00.000Z',
    alumno: { nombres: `Alumno${indice}`, apellidos: 'Huamán Paz' },
    dni: String(70000000 + indice),
    apoderado: { nombres: 'Carmen', apellidos: 'Paz Ríos' },
    celular: '987654321',
    plan: 'Básico mensual',
    periodo: periodoDeMeses('2027-01', 3),
    metodo: 'YAPE',
    numeroOperacion: `00451${indice}`,
    fechaOperacion: '2026-12-18',
    monto: '1200.50',
    comprobantePor: 'PERSONA',
    verificadoPor: { nombres: 'Rosa', apellidos: 'Álvarez Prado' },
    conFoto: true,
    ...extra,
  };
}

function reporte({
  inscripciones = [inscripcion(1), inscripcion(2, SEGUNDA)],
  archivos,
}: {
  inscripciones?: ReturnType<typeof inscripcion>[];
  archivos?: { desde: string; hasta: string; cantidad: number }[];
} = {}) {
  const vacio = inscripciones.length === 0;
  return {
    reporte: 'INSCRIPCIONES_EN_LINEA',
    desde: '2026-12-01',
    hasta: '2026-12-20',
    generadoEn: '2026-12-20T15:42:00.000Z',
    alcance: 'TODO',
    filtros: null,
    inscripciones,
    totales: vacio
      ? { cantidad: 0, yape: '0.00', transferencia: '0.00', monto: '0.00' }
      : { cantidad: inscripciones.length, yape: '1200.50', transferencia: '90.00', monto: '1290.50' },
    archivos: archivos ?? [{ desde: '2026-12-01', hasta: '2026-12-20', cantidad: inscripciones.length }],
  };
}

const SEGUNDA = {
  apoderado: null,
  metodo: 'TRANSFERENCIA',
  comprobantePor: 'RECEPCION',
  conFoto: false,
  monto: '90.00',
};

const TRES_PARTES = [
  { desde: '2026-12-01', hasta: '2026-12-04', cantidad: 150 },
  { desde: '2026-12-05', hasta: '2026-12-09', cantidad: 200 },
  { desde: '2026-12-10', hasta: '2026-12-20', cantidad: 140 },
];

function xlsx() {
  return new Response('contenido', {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="delfines-inscripciones-en-linea-2026-12-01-al-2026-12-20.xlsx"',
    },
  });
}

function fallo(estado: number, codigo: string) {
  return new Response(JSON.stringify({ codigo, mensaje: 'x' }), { status: estado });
}

interface Configuracion {
  opciones?: typeof OPCIONES;
  lectura?: () => { estado: number; cuerpo: unknown };
  archivo?: (url: string) => Response | Promise<Response>;
}

function servidor(cfg: Configuracion = {}) {
  const base = simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: null } }),
    'GET /api/reportes/opciones-asistencia': () => ({
      estado: 200,
      cuerpo: { reportes: [], clases: [], entrenadores: [], planes: [] },
    }),
    'GET /api/reportes/opciones': () => ({ estado: 200, cuerpo: cfg.opciones ?? OPCIONES }),
  });
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, opciones?: RequestInit) => {
      if (url.startsWith(`${RUTA}/xlsx`)) return Promise.resolve((cfg.archivo ?? xlsx)(url));
      if (url === RUTA || url.startsWith(`${RUTA}?`)) {
        const { estado, cuerpo } = (cfg.lectura ?? (() => ({ estado: 200, cuerpo: reporte() })))();
        return Promise.resolve(new Response(JSON.stringify(cuerpo), { status: estado }));
      }
      return base(url, opciones);
    }),
  );
}

function pedidos(): string[] {
  return vi
    .mocked(fetch)
    .mock.calls.map(([url]) => url)
    .filter((url): url is string => typeof url === 'string' && url.startsWith(RUTA));
}

const descargasPedidas = () => pedidos().filter((url) => url.startsWith(`${RUTA}/xlsx`));

async function abrir(cfg: Configuracion = {}) {
  servidor(cfg);
  mostrar('/panel/reportes');
  const selector = await screen.findByLabelText('Reporte', { selector: 'select' });
  await userEvent.selectOptions(selector, 'INSCRIPCIONES_EN_LINEA');
}

async function ver(cfg: Configuracion = {}) {
  await abrir(cfg);
  await userEvent.click(screen.getByRole('button', { name: 'Ver reporte' }));
  await screen.findByRole('heading', { name: 'Descargar en Excel' });
}

const zonaDeDescargas = () => screen.getByRole('region', { name: 'Descargar en Excel' });

/** Una respuesta del archivo que no llega hasta que se la suelta, como un archivo grande. */
function archivoLento() {
  let soltar: (respuesta: Response) => void = () => undefined;
  const archivo = () =>
    new Promise<Response>((resolver) => {
      soltar = resolver;
    });
  return { archivo, soltar: (respuesta: Response = xlsx()) => soltar(respuesta) };
}

let entregados: string[];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
  simularUrlLocal();
  entregados = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    entregados.push(this.download);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('el selector y los filtros (044, criterio 16)', () => {
  it('sale al final del grupo «Dinero», con «Desde» y «Hasta», y pide solo las fechas', async () => {
    await abrir();
    const grupo = screen.getByRole('group', { name: 'Dinero' });
    expect(within(grupo).getAllByRole('option').at(-1)).toHaveTextContent('Inscripciones en línea');
    const filtros = screen.getByRole('form', { name: 'Filtros de Inscripciones en línea' });
    expect(within(filtros).getByLabelText('Desde')).toHaveValue('2026-12-01');
    expect(within(filtros).getByLabelText('Hasta')).toHaveValue('2026-12-20');
    expect(within(filtros).queryByRole('combobox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver reporte' }));
    await screen.findByRole('region', { name: 'Inscripciones' });
    expect(pedidos()).toEqual([`${RUTA}?desde=2026-12-01&hasta=2026-12-20`]);
  });

  it('quien no lo recibe en sus opciones no lo ve', async () => {
    servidor({ opciones: { ...OPCIONES, reportes: ['INGRESOS', 'INGRESOS_DIARIOS'] } });
    mostrar('/panel/reportes');
    await screen.findByLabelText('Reporte', { selector: 'select' });
    expect(screen.queryByRole('option', { name: 'Inscripciones en línea' })).not.toBeInTheDocument();
  });
});

describe('el resultado (044, criterios 10 y 16)', () => {
  it('muestra la cantidad y los totales en soles, y la tabla con las columnas del criterio 10', async () => {
    await ver();
    const totales = screen.getByRole('region', { name: 'Totales del periodo' });
    for (const texto of ['Inscripciones', '2', 'S/ 1,200.50', 'S/ 90.00', 'S/ 1,290.50']) {
      expect(within(totales).getByText(texto)).toBeInTheDocument();
    }
    const tabla = screen.getByRole('table', { name: 'Inscripciones' });
    expect(
      within(tabla)
        .getAllByRole('columnheader')
        .map((celda) => celda.textContent),
    ).toEqual([
      'Fecha',
      'Enviado',
      'Alumno',
      'DNI',
      'Apoderado',
      'Celular',
      'Plan',
      'Periodo',
      'Método',
      'N.º de operación',
      'Fecha de la operación',
      'Monto',
      'Comprobante enviado por',
      'Verificado por',
      'Foto',
    ]);
    const [, primera, segunda] = within(tabla).getAllByRole('row');
    expect(
      within(primera as HTMLElement)
        .getAllByRole('cell')
        .map((celda) => celda.textContent),
    ).toEqual([
      '19/12/2026',
      '18/12/2026 21:30',
      'Huamán Paz, Alumno1',
      '70000001',
      'Paz Ríos, Carmen',
      '987654321',
      'Básico mensual',
      'enero a marzo de 2027',
      'Yape',
      '004511',
      '18/12/2026',
      'S/ 1,200.50',
      'La persona',
      'Rosa Álvarez Prado',
      'Con foto',
    ]);
    for (const texto of ['—', 'Transferencia', 'Recepción', 'Sin foto']) {
      expect(within(segunda as HTMLElement).getByText(texto)).toBeInTheDocument();
    }
    // Sin imágenes en pantalla.
    expect(tabla.querySelector('img')).toBeNull();
  });

  it('pagina de 50 en 50', async () => {
    const muchas = Array.from({ length: 120 }, (_, indice) => inscripcion(indice + 1));
    await ver({ lectura: () => ({ estado: 200, cuerpo: reporte({ inscripciones: muchas }) }) });
    const tabla = screen.getByRole('table', { name: 'Inscripciones' });
    expect(within(tabla).getAllByRole('row')).toHaveLength(51);
    expect(screen.getByText('Filas 1 a 50 de 120')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Página siguiente de Inscripciones' }));
    expect(screen.getByText('Filas 51 a 100 de 120')).toBeInTheDocument();
  });

  it('sin datos lo dice y ofrece el Excel de la única parte, sin PDF', async () => {
    await ver({ lectura: () => ({ estado: 200, cuerpo: reporte({ inscripciones: [] }) }) });
    expect(screen.getByText('Sin datos en el periodo')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Descargar PDF' })).not.toBeInTheDocument();
  });

  it('una respuesta con datos de más no se muestra', async () => {
    const sobrante = { ...inscripcion(1), correo: 'familia@ejemplo.test' };
    await abrir({ lectura: () => ({ estado: 200, cuerpo: reporte({ inscripciones: [sobrante] }) }) });
    await userEvent.click(screen.getByRole('button', { name: 'Ver reporte' }));
    expect(await screen.findByText(/No se pudo cargar el reporte/)).toBeInTheDocument();
    expect(screen.queryByText('70000001')).not.toBeInTheDocument();
  });
});

describe('las descargas (044, criterios 12 y 16)', () => {
  it('con una parte, «Descargar Excel» junto al aviso; no hay PDF', async () => {
    await ver();
    const zona = zonaDeDescargas();
    expect(within(zona).getByText(AVISO)).toBeInTheDocument();
    const boton = within(zona).getByRole('button', { name: 'Descargar Excel' });
    expect(boton).toHaveAccessibleDescription(`Descargar en Excel ${AVISO}`);
    expect(screen.queryByRole('button', { name: /PDF/ })).not.toBeInTheDocument();
    await userEvent.click(boton);
    await waitFor(() => expect(entregados).toEqual(['delfines-inscripciones-en-linea-2026-12-01-al-2026-12-20.xlsx']));
    expect(descargasPedidas()).toEqual([`${RUTA}/xlsx?desde=2026-12-01&hasta=2026-12-20`]);
  });

  it('con varias, un botón por parte que pide sus fechas', async () => {
    await ver({ lectura: () => ({ estado: 200, cuerpo: reporte({ archivos: TRES_PARTES }) }) });
    const zona = zonaDeDescargas();
    expect(
      within(zona)
        .getAllByRole('button')
        .map((boton) => boton.textContent),
    ).toEqual([
      'Del 01/12/2026 al 04/12/2026 (150)',
      'Del 05/12/2026 al 09/12/2026 (200)',
      'Del 10/12/2026 al 20/12/2026 (140)',
    ]);
    expect(screen.queryByRole('button', { name: 'Descargar Excel' })).not.toBeInTheDocument();
    await userEvent.click(within(zona).getByRole('button', { name: 'Del 05/12/2026 al 09/12/2026 (200)' }));
    await waitFor(() => expect(entregados).toHaveLength(1));
    expect(descargasPedidas()).toEqual([`${RUTA}/xlsx?desde=2026-12-05&hasta=2026-12-09`]);
  });

  it('un día con más de 200 sale con su cantidad, sin botón y con la explicación', async () => {
    const archivos = [
      { desde: '2026-12-01', hasta: '2026-12-09', cantidad: 80 },
      { desde: '2026-12-10', hasta: '2026-12-10', cantidad: 201 },
      { desde: '2026-12-11', hasta: '2026-12-20', cantidad: 30 },
    ];
    await ver({ lectura: () => ({ estado: 200, cuerpo: reporte({ archivos }) }) });
    const zona = zonaDeDescargas();
    expect(within(zona).getAllByRole('button')).toHaveLength(2);
    expect(within(zona).getAllByRole('listitem')[1]).toHaveTextContent(
      'Del 10/12/2026 al 10/12/2026 (201). Son más de 200 en un día: no caben en un archivo.',
    );
  });

  it('si la única parte no cabe, no hay ningún botón de descarga', async () => {
    const archivos = [{ desde: '2026-12-01', hasta: '2026-12-20', cantidad: 250 }];
    await ver({ lectura: () => ({ estado: 200, cuerpo: reporte({ archivos }) }) });
    expect(within(zonaDeDescargas()).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Inscripciones' })).toBeInTheDocument();
  });

  it('mientras se arma, lo dice, conserva el foco y no deja pedir otra', async () => {
    const lento = archivoLento();
    await ver({
      archivo: lento.archivo,
      lectura: () => ({ estado: 200, cuerpo: reporte({ archivos: TRES_PARTES }) }),
    });
    const zona = zonaDeDescargas();
    const boton = within(zona).getByRole('button', { name: 'Del 01/12/2026 al 04/12/2026 (150)' });
    boton.focus();
    await userEvent.keyboard('{Enter}');
    expect(boton).toHaveTextContent('Preparando el archivo…');
    expect(boton).toHaveFocus();
    for (const otro of within(zona).getAllByRole('button')) expect(otro).toHaveAttribute('aria-disabled', 'true');
    expect(within(zona).getByRole('status')).toHaveTextContent(
      'Preparando el archivo del 01/12/2026 al 04/12/2026. Puede tardar unos segundos; no cierres la página.',
    );
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    expect(within(zona).getByRole('button', { name: 'Del 05/12/2026 al 09/12/2026 (200)' })).toHaveFocus();
    await userEvent.keyboard(' ');
    await waitFor(() => expect(descargasPedidas()).toHaveLength(1));
    lento.soltar();
    await waitFor(() => expect(entregados).toHaveLength(1));
    expect(descargasPedidas()).toHaveLength(1);
    await waitFor(() => expect(within(zona).getByRole('status')).toBeEmptyDOMElement());
    for (const otro of within(zona).getAllByRole('button')) expect(otro).toHaveAttribute('aria-disabled', 'false');
  });

  it('volver a pulsar «Ver reporte» no da por libre una descarga en camino, y su 403 vacía la pantalla', async () => {
    const lento = archivoLento();
    await ver({ archivo: lento.archivo });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(descargasPedidas()).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Ver reporte' }));
    await waitFor(() => expect(pedidos()).toHaveLength(3));
    expect(screen.getByRole('button', { name: 'Preparando el archivo…' })).toHaveAttribute('aria-disabled', 'true');
    lento.soltar(fallo(403, 'SIN_PERMISO'));
    expect(await screen.findByText('No se pueden mostrar los reportes.')).toBeInTheDocument();
    expect(screen.queryByText('70000001')).not.toBeInTheDocument();
  });

  it('el fallo de una descarga que termina en otro reporte no se muestra ahí', async () => {
    const lento = archivoLento();
    await ver({ archivo: lento.archivo });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(descargasPedidas()).toHaveLength(1));
    await userEvent.selectOptions(screen.getByLabelText('Reporte', { selector: 'select' }), 'INGRESOS_DIARIOS');
    lento.soltar(fallo(422, 'REPORTE_DEMASIADO_GRANDE'));
    expect(screen.queryByRole('region', { name: 'Resultado' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('el fallo de una descarga que termina después de cambiar las fechas no se muestra con las nuevas', async () => {
    const lento = archivoLento();
    await ver({ archivo: lento.archivo });
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(descargasPedidas()).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-02' } });
    await userEvent.click(screen.getByRole('button', { name: 'Ver reporte' }));
    await waitFor(() => expect(pedidos()).toHaveLength(3));
    lento.soltar(fallo(500, 'ERROR_INTERNO'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Descargar Excel' })).toHaveAttribute('aria-disabled', 'false'),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('con más de 5 000 en pantalla pide un periodo más corto, sin ofrecer partes que todavía no existen', async () => {
    await abrir({
      lectura: () => ({
        estado: 422,
        cuerpo: { codigo: 'REPORTE_DEMASIADO_GRANDE', mensaje: 'x', detalles: { tope: 5000 } },
      }),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Ver reporte' }));
    expect(await screen.findByText(/Elige un periodo más corto\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/en partes/)).not.toBeInTheDocument();
  });

  const ERRORES: [number, string, string][] = [
    [422, 'REPORTE_DEMASIADO_GRANDE', 'Hay inscripciones nuevas en estas fechas. Vuelve a ver el reporte.'],
    [429, 'DEMASIADAS_SOLICITUDES', 'Hay muchas descargas en curso. Intenta en unos segundos.'],
    [500, 'ERROR_INTERNO', 'No se pudo descargar el archivo'],
  ];
  for (const [estado, codigo, mensaje] of ERRORES) {
    it(`un ${estado} al descargar dice «${mensaje}» y deja intentarlo otra vez`, async () => {
      await ver({ archivo: () => fallo(estado, codigo) });
      await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(mensaje);
      expect(entregados).toEqual([]);
      expect(screen.getByRole('button', { name: 'Descargar Excel' })).toHaveAttribute('aria-disabled', 'false');
    });
  }

  for (const [estado, codigo] of [
    [401, 'NO_AUTENTICADO'],
    [403, 'SIN_PERMISO'],
  ] as const) {
    it(`un ${estado} al descargar no deja ningún dato a la vista`, async () => {
      await ver({ archivo: () => fallo(estado, codigo) });
      await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
      await waitFor(() => expect(screen.queryByText('70000001')).not.toBeInTheDocument());
      expect(screen.queryByText(/S\//)).not.toBeInTheDocument();
      expect(screen.queryByText(/987654321/)).not.toBeInTheDocument();
      expect(entregados).toEqual([]);
    });

    it(`un ${estado} al volver a ver el reporte quita los datos anteriores`, async () => {
      let veces = 0;
      await ver({
        lectura: () => {
          veces += 1;
          return veces === 1 ? { estado: 200, cuerpo: reporte() } : { estado, cuerpo: { codigo, mensaje: 'x' } };
        },
      });
      expect(screen.getByText('70000001')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Ver reporte' }));
      await waitFor(() => expect(screen.queryByText('70000001')).not.toBeInTheDocument());
      expect(screen.queryByText(/S\//)).not.toBeInTheDocument();
    });
  }
});
