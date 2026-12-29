import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// spec 032, criterios 16 y 19 (pruebas no protegidas): los cinco bloques de «Indicadores de la academia» en `/panel` del administrador, la
// carga, el error con «Reintentar», «Actualizar», «Datos de las HH:MM», los enlaces, «Llena», «Se cuentan desde…», el 401 y el 403 sin cifras
// y la estructura legible en celular. jsdom no aplica CSS: el ancho de 360 px se mira en el navegador. La API se simula.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
// Domingo 20/12/2026 10:00 en Lima.
const AHORA = new Date('2026-12-20T15:00:00.000Z');
const RUTA = 'GET /api/dashboard';

function metodos(efectivo: string, yape: string, transferencia: string, total: string) {
  return { efectivo, yape, transferencia, total };
}

function hora(diaSemana: number, horaInicio: string, ocupados: number, cupo: number | null) {
  const siguiente = `${String(Number(horaInicio.slice(0, 2)) + 1).padStart(2, '0')}:00`;
  return {
    diaSemana,
    horaInicio,
    horaFin: siguiente,
    cupo,
    ocupados,
    libres: cupo === null ? 0 : Math.max(0, cupo - ocupados),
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
      horas: [hora(1, '09:00', 4, 12), hora(1, '18:00', 18, 20), hora(3, '07:00', 2, null), hora(3, '18:00', 20, 20)],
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
      'Ocupación por hora',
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

  it('ocupación: las horas agrupadas por día, con «ocupados de cupo», «Llena», «Cerrada» y el enlace a los alumnos de esa hora, sin nombres', async () => {
    servidor();
    mostrar('/panel');
    const ocupacion = await bloque('Ocupación por hora');
    const dias = within(ocupacion)
      .getAllByRole('heading', { level: 4 })
      .map((encabezado) => encabezado.textContent);
    expect(dias).toEqual(['Lunes', 'Miércoles']);
    const filas = within(ocupacion).getAllByRole('listitem');
    expect(filas).toHaveLength(4);
    expect(filas[0]).toHaveTextContent('09:00 a 10:00');
    expect(filas[0]).toHaveTextContent('4 de 12');
    expect(filas[1]).toHaveTextContent('18 de 20');
    expect(within(filas[1] as HTMLElement).queryByText('Llena')).not.toBeInTheDocument();
    expect(within(filas[1] as HTMLElement).getByRole('link')).toHaveAttribute(
      'href',
      '/panel/alumnos?dia=1&hora=18%3A00',
    );
    expect(filas[2]).toHaveTextContent('Cerrada · 2 ocupados');
    expect(within(filas[2] as HTMLElement).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(filas[3]).toHaveTextContent('20 de 20');
    expect(within(filas[3] as HTMLElement).getByText('Llena')).toBeInTheDocument();
    expect(ocupacion).not.toHaveTextContent('Entrenador');
    // La barra tiene su texto y su valor para los lectores de pantalla: no depende solo del color.
    expect(within(filas[1] as HTMLElement).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '90');
  });

  it('ocupación: en el celular se elige el día, y en la PC se ven todos', async () => {
    servidor();
    mostrar('/panel');
    const ocupacion = await bloque('Ocupación por hora');
    const selector = within(ocupacion).getByRole('group', { name: 'Día de la ocupación' });
    // Hoy es domingo: empieza en el primer día con horas.
    expect(within(selector).getByRole('button', { name: 'Lunes' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(selector).getByRole('button', { name: 'Miércoles' }));
    expect(within(selector).getByRole('button', { name: 'Miércoles' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(ocupacion).getByRole('list', { name: 'Horas del lunes' }).parentElement).toHaveClass(
      'hidden',
      'md:block',
    );
  });

  it('ocupación: sin horas abiertas ni alumnos lo dice', async () => {
    servidor(() => ({ estado: 200, cuerpo: dashboard({ ocupacion: { horas: [] } }) }));
    mostrar('/panel');
    const ocupacion = await bloque('Ocupación por hora');
    expect(ocupacion).toHaveTextContent('No hay horas abiertas ni alumnos este mes.');
    expect(within(ocupacion).getByRole('link', { name: 'Cambiar los cupos' })).toHaveAttribute(
      'href',
      '/panel/configuracion#cupos-por-hora',
    );
  });

  it('no muestra datos personales de los alumnos: solo cifras', async () => {
    servidor();
    mostrar('/panel');
    const indicadores = await seccion();
    await bloque('Ocupación por hora');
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
    await bloque('Ocupación por hora');
    const bloques = within(indicadores).getAllByRole('region');
    expect(bloques.map((region) => region.querySelector('h3')?.textContent)).toEqual([
      'Ingresos',
      'Alumnos activos',
      'Pagos por verificar',
      'Alumnos por vencer',
      'Ocupación por hora',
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
    const ocupacion = await bloque('Ocupación por hora');
    const barras = within(ocupacion).getAllByRole('progressbar');
    expect(barras).toHaveLength(3);
    expect(within(ocupacion).getByText('18 de 20')).toBeInTheDocument();
    for (const barra of barras) {
      expect(barra).toHaveAttribute('aria-valuemin', '0');
      expect(barra).toHaveAttribute('aria-valuemax', '100');
    }
  });
});
