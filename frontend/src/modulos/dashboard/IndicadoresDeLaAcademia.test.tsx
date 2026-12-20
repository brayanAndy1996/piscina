import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// spec 032, criterios 16 y 19 (pruebas no protegidas): los cinco bloques de «Indicadores de la academia» en `/panel` del administrador, la
// carga, el error con «Reintentar», «Actualizar», «Datos de las HH:MM», los enlaces, «Llena», «Se cuentan desde…», el 401 y el 403 sin cifras
// y la estructura legible en celular. jsdom no aplica CSS: el ancho de 360 px se mira en el navegador. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const C1 = 'c1111111-1111-4111-8111-111111111111';
const C2 = 'c2222222-2222-4222-8222-222222222222';
const C3 = 'c3333333-3333-4333-8333-333333333333';
// Domingo 20/12/2026 10:00 en Lima.
const AHORA = new Date('2026-12-20T15:00:00.000Z');
const RUTA = 'GET /api/dashboard';

function metodos(efectivo: string, yape: string, transferencia: string, total: string) {
  return { efectivo, yape, transferencia, total };
}

function clase(id: string, diaSemana: number, hora: string, ocupados: number, aforo: number, nivel = 'BASICO') {
  const siguiente = `${String(Number(hora.slice(0, 2)) + 1).padStart(2, '0')}:00`;
  return {
    id,
    nivel,
    diaSemana,
    horaInicio: hora,
    horaFin: siguiente,
    aforo,
    ocupados,
    libres: Math.max(0, aforo - ocupados),
    entrenador: { nombres: 'Marco', apellidos: 'Díaz Rojas' },
  };
}

function dashboard(extra: Record<string, unknown> = {}) {
  return {
    hoy: '2026-12-20',
    mes: '2026-12',
    generadoEn: '2026-12-20T15:42:00.000Z',
    ingresos: {
      dia: metodos('120.00', '88.50', '0.00', '208.50'),
      mes: metodos('1500.00', '2300.25', '640.00', '4440.25'),
    },
    alumnos: { activos: 37, porVencer: 5, porVencerDesde: '2026-12-27' },
    pagosPorVerificar: { cantidad: 3, monto: '264.00', masAntiguoEn: '2026-12-19T14:30:00.000Z' },
    ocupacion: {
      clases: [clase(C2, 3, '18:00', 20, 20), clase(C1, 1, '18:00', 18, 20), clase(C3, 1, '09:00', 4, 12, 'AVANZADO')],
    },
    ...extra,
  };
}

function servidor(manejador: Parameters<typeof simularApi>[0][string] = () => ({ estado: 200, cuerpo: dashboard() })) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: null } }),
    'GET /api/pagos/pendientes': () => ({ estado: 200, cuerpo: { pagos: [] } }),
    'GET /api/solicitudes?estado=ACTIVAS': () => ({ estado: 200, cuerpo: { solicitudes: [] } }),
    [RUTA]: manejador,
  });
}

async function seccion() {
  return screen.findByRole('region', { name: 'Indicadores de la academia' });
}

async function bloque(nombre: string) {
  const indicadores = await seccion();
  return within(indicadores).findByRole('region', { name: nombre });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('los cinco bloques (criterio 16)', () => {
  it('muestra la sección antes de los bloques de recepción, con un bloque por indicador y su título', async () => {
    servidor();
    mostrar('/panel');
    const indicadores = await seccion();
    expect(
      within(indicadores).getByRole('heading', { level: 2, name: 'Indicadores de la academia' }),
    ).toBeInTheDocument();
    for (const titulo of [
      'Ingresos',
      'Alumnos activos',
      'Pagos por verificar',
      'Alumnos por vencer',
      'Ocupación por clase',
    ]) {
      const region = await bloque(titulo);
      expect(within(region).getByRole('heading', { level: 3, name: titulo })).toBeInTheDocument();
    }
    const recepcion = await screen.findByRole('region', { name: /^Caja (de hoy|del )/ });
    expect(indicadores.compareDocumentPosition(recepcion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('ingresos: el total de hoy y el del mes con su desglose por método, tal como los da la API, y el enlace a las cajas del día', async () => {
    servidor();
    mostrar('/panel');
    const ingresos = await bloque('Ingresos');
    await waitFor(() => expect(ingresos).toHaveTextContent('S/ 208.50'));
    expect(ingresos).toHaveTextContent('Hoy');
    expect(ingresos).toHaveTextContent('Diciembre de 2026');
    await waitFor(() => expect(ingresos).toHaveTextContent('S/ 4,440.25'));
    for (const texto of ['S/ 120.00', 'S/ 88.50', 'S/ 0.00', 'S/ 1,500.00', 'S/ 2,300.25', 'S/ 640.00']) {
      expect(ingresos).toHaveTextContent(texto);
    }
    expect(within(ingresos).getByRole('link', { name: 'Ver cajas del día' })).toHaveAttribute(
      'href',
      '/panel/cajas/dia',
    );
  });

  it('alumnos activos: la cifra, la aclaración con el mes y el enlace a Mensualidades', async () => {
    servidor();
    mostrar('/panel');
    const activos = await bloque('Alumnos activos');
    expect(activos).toHaveTextContent('37');
    expect(activos).toHaveTextContent('con la mensualidad de diciembre pagada');
    expect(within(activos).getByRole('link')).toHaveAttribute('href', '/panel/mensualidades');
  });

  it('pagos por verificar: la cantidad, el monto, desde cuándo espera el más antiguo (hora de Lima) y el enlace a la bandeja', async () => {
    servidor();
    mostrar('/panel');
    const pagos = await bloque('Pagos por verificar');
    expect(pagos).toHaveTextContent('3');
    expect(pagos).toHaveTextContent('S/ 264.00');
    expect(pagos).toHaveTextContent('desde el 19/12/2026 09:30');
    expect(within(pagos).getByRole('link', { name: 'Ir a la bandeja' })).toHaveAttribute('href', '/panel/pagos');
  });

  it('pagos por verificar: sin pagos dice que no hay ninguno y no muestra monto ni fecha', async () => {
    servidor(() => ({
      estado: 200,
      cuerpo: dashboard({ pagosPorVerificar: { cantidad: 0, monto: '0.00', masAntiguoEn: null } }),
    }));
    mostrar('/panel');
    const pagos = await bloque('Pagos por verificar');
    expect(pagos).toHaveTextContent('Ninguno por verificar');
    expect(pagos).not.toHaveTextContent('S/');
    expect(pagos).not.toHaveTextContent('espera desde');
  });

  it('alumnos por vencer: antes del día de inicio dice desde cuándo se cuentan, y enlaza a Mensualidades filtrada', async () => {
    servidor();
    mostrar('/panel');
    const porVencer = await bloque('Alumnos por vencer');
    expect(porVencer).toHaveTextContent('5');
    expect(porVencer).toHaveTextContent('Se cuentan desde el 27 de diciembre');
    expect(within(porVencer).getByRole('link')).toHaveAttribute('href', '/panel/mensualidades?estado=POR_VENCER');
  });

  it('alumnos por vencer: desde el día de inicio ya no dice «Se cuentan desde»', async () => {
    servidor(() => ({
      estado: 200,
      cuerpo: dashboard({ hoy: '2026-12-27', alumnos: { activos: 37, porVencer: 5, porVencerDesde: '2026-12-27' } }),
    }));
    mostrar('/panel');
    const porVencer = await bloque('Alumnos por vencer');
    expect(porVencer).toHaveTextContent('5');
    expect(porVencer).not.toHaveTextContent('Se cuentan desde');
  });

  it('ocupación: las clases agrupadas por día y hora, con nivel, horario, entrenador, «ocupados de aforo», «Llena» y el enlace a los alumnos de la clase', async () => {
    servidor();
    mostrar('/panel');
    const ocupacion = await bloque('Ocupación por clase');
    const dias = within(ocupacion)
      .getAllByRole('heading', { level: 4 })
      .map((encabezado) => encabezado.textContent);
    expect(dias).toEqual(['Lunes', 'Miércoles']);
    const filas = within(ocupacion).getAllByRole('listitem');
    expect(filas).toHaveLength(3);
    // El lunes de las 09:00 va antes que el de las 18:00.
    expect(filas[0]).toHaveTextContent('Avanzado · 09:00 a 10:00');
    expect(filas[0]).toHaveTextContent('4 de 12');
    expect(filas[1]).toHaveTextContent('Básico · 18:00 a 19:00');
    expect(filas[1]).toHaveTextContent('Entrenador: Marco Díaz Rojas');
    expect(filas[1]).toHaveTextContent('18 de 20');
    expect(within(filas[1] as HTMLElement).queryByText('Llena')).not.toBeInTheDocument();
    expect(within(filas[1] as HTMLElement).getByRole('link')).toHaveAttribute('href', `/panel/alumnos?clase=${C1}`);
    expect(filas[2]).toHaveTextContent('20 de 20');
    expect(within(filas[2] as HTMLElement).getByText('Llena')).toBeInTheDocument();
    // La barra tiene su texto y su valor para los lectores de pantalla: no depende solo del color.
    expect(within(filas[1] as HTMLElement).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '90');
  });

  it('ocupación: sin clases vigentes lo dice', async () => {
    servidor(() => ({ estado: 200, cuerpo: dashboard({ ocupacion: { clases: [] } }) }));
    mostrar('/panel');
    expect(await bloque('Ocupación por clase')).toHaveTextContent('No hay clases vigentes este mes.');
  });

  it('no muestra datos personales de los alumnos: solo cifras y el nombre del entrenador', async () => {
    servidor();
    mostrar('/panel');
    const indicadores = await seccion();
    await bloque('Ocupación por clase');
    expect(indicadores.textContent).not.toMatch(/DNI|dni|correo|teléfono/i);
  });
});

describe('carga, error y actualización (criterio 16)', () => {
  it('pide el dashboard una sola vez al entrar y muestra «Cargando los indicadores…» mientras llega', async () => {
    let liberar: () => void = () => undefined;
    const espera = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    const api = servidor(async () => {
      await espera;
      return { estado: 200, cuerpo: dashboard() };
    });
    mostrar('/panel');
    const indicadores = await seccion();
    expect(within(indicadores).getByText('Cargando los indicadores…')).toBeInTheDocument();
    expect(within(indicadores).queryByRole('button', { name: 'Actualizar' })).not.toBeInTheDocument();
    liberar();
    await bloque('Ingresos');
    expect(api.mock.calls.filter(([url]) => url === '/api/dashboard')).toHaveLength(1);
    // Sin actualización automática (DT-6).
    await new Promise((resolver) => setTimeout(resolver, 50));
    expect(api.mock.calls.filter(([url]) => url === '/api/dashboard')).toHaveLength(1);
  });

  it('si falla, dice «No se pudieron cargar los indicadores» y «Reintentar» vuelve a pedirlos', async () => {
    let intentos = 0;
    const api = servidor(() => {
      intentos += 1;
      return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: dashboard() };
    });
    mostrar('/panel');
    const indicadores = await seccion();
    expect(await within(indicadores).findByText('No se pudieron cargar los indicadores')).toBeInTheDocument();
    expect(indicadores).not.toHaveTextContent('S/ 208.50');
    await userEvent.click(within(indicadores).getByRole('button', { name: 'Reintentar' }));
    await bloque('Ingresos');
    expect(within(indicadores).queryByText('No se pudieron cargar los indicadores')).not.toBeInTheDocument();
    expect(api.mock.calls.filter(([url]) => url === '/api/dashboard')).toHaveLength(2);
  });

  it('muestra «Datos de las HH:MM» en hora de Lima y «Actualizar» los pide otra vez con los datos nuevos', async () => {
    let pedidas = 0;
    servidor(() => {
      pedidas += 1;
      return {
        estado: 200,
        cuerpo:
          pedidas === 1
            ? dashboard()
            : dashboard({
                generadoEn: '2026-12-20T16:05:00.000Z',
                alumnos: { activos: 40, porVencer: 5, porVencerDesde: '2026-12-27' },
              }),
      };
    });
    mostrar('/panel');
    const indicadores = await seccion();
    expect(await within(indicadores).findByText('Datos de las 10:42')).toBeInTheDocument();
    await userEvent.click(within(indicadores).getByRole('button', { name: 'Actualizar' }));
    expect(await within(indicadores).findByText('Datos de las 11:05')).toBeInTheDocument();
    expect(await bloque('Alumnos activos')).toHaveTextContent('40');
    expect(pedidas).toBe(2);
  });

  it('si «Actualizar» falla, conserva lo que se veía y avisa que puede estar desactualizado', async () => {
    let pedidas = 0;
    servidor(() => {
      pedidas += 1;
      return pedidas === 1 ? { estado: 200, cuerpo: dashboard() } : error('ERROR_INTERNO', 500);
    });
    mostrar('/panel');
    const indicadores = await seccion();
    await within(indicadores).findByText('Datos de las 10:42');
    await userEvent.click(within(indicadores).getByRole('button', { name: 'Actualizar' }));
    expect(await within(indicadores).findByText(/Lo que ves puede estar desactualizado/)).toBeInTheDocument();
    expect(indicadores).toHaveTextContent('37');
  });
});

describe('sin sesión o sin permiso: ninguna cifra a la vista (criterio 16)', () => {
  it.each([
    ['401', () => error('NO_AUTENTICADO', 401)],
    ['403', () => error('SIN_PERMISO', 403)],
  ] as const)('un %s al entrar no deja ninguna cifra', async (_estado, respuesta) => {
    servidor(respuesta);
    mostrar('/panel');
    const indicadores = await seccion();
    await waitFor(() => expect(indicadores).toHaveTextContent('No se pueden mostrar los indicadores.'));
    expect(indicadores).not.toHaveTextContent(/S\/|37|Llena/);
    expect(within(indicadores).queryByRole('region')).not.toBeInTheDocument();
    expect(within(indicadores).queryByRole('button', { name: 'Actualizar' })).not.toBeInTheDocument();
  });

  it('un 403 al actualizar quita las cifras que ya se veían', async () => {
    let pedidas = 0;
    servidor(() => {
      pedidas += 1;
      return pedidas === 1 ? { estado: 200, cuerpo: dashboard() } : error('SIN_PERMISO', 403);
    });
    mostrar('/panel');
    const indicadores = await seccion();
    await within(indicadores).findByText('Datos de las 10:42');
    await userEvent.click(within(indicadores).getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => expect(indicadores).toHaveTextContent('No se pueden mostrar los indicadores.'));
    expect(indicadores).not.toHaveTextContent('S/');
  });
});

describe('legible en celular y accesible (criterio 19)', () => {
  it('cada bloque es una sección con su título, uno detrás de otro, sin anchos fijos que obliguen a desplazarse', async () => {
    servidor();
    mostrar('/panel');
    const indicadores = await seccion();
    await bloque('Ocupación por clase');
    const bloques = within(indicadores).getAllByRole('region');
    expect(bloques.map((region) => region.querySelector('h3')?.textContent)).toEqual([
      'Ingresos',
      'Alumnos activos',
      'Pagos por verificar',
      'Alumnos por vencer',
      'Ocupación por clase',
    ]);
    // Una sola columna por defecto: las columnas aparecen solo desde `sm` (≥ 640 px), así que a 360 px van una debajo de otra.
    const rejilla = bloques[0]?.parentElement;
    expect(rejilla?.className).toMatch(/\bgrid\b/);
    expect(rejilla?.className).not.toMatch(/(^|\s)grid-cols-/);
    for (const region of bloques) expect(region.className).not.toMatch(/\bw-\[|\bmin-w-\[|\bwhitespace-nowrap\b/);
  });

  it('la barra de ocupación tiene su texto y su valor para los lectores de pantalla', async () => {
    servidor();
    mostrar('/panel');
    const ocupacion = await bloque('Ocupación por clase');
    const barras = within(ocupacion).getAllByRole('progressbar');
    expect(barras).toHaveLength(3);
    expect(within(ocupacion).getByText('18 de 20')).toBeInTheDocument();
    for (const barra of barras) {
      expect(barra).toHaveAttribute('aria-valuemin', '0');
      expect(barra).toHaveAttribute('aria-valuemax', '100');
    }
  });
});
