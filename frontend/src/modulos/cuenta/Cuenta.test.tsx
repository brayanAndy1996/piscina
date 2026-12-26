import { periodoDeMeses } from '@aquagestion/contratos';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';
import { Rutas } from '../../rutas/Rutas';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';

// Spec 043a, criterio 20 (pruebas no protegidas): el aviso del alumno, la pantalla de cuenta bloqueada, el 403 de bloqueo en cualquier pantalla, el
// estado de la cuenta y «Reactivar cuenta» (ficha, al terminar de cobrar y al aprobar un pago) y «Por empezar» y «Por reactivar». La API se simula.

const ID_PAGO = 'a1111111-1111-4111-8111-111111111111';
const ID_CAJA = 'c0000000-0000-4000-8000-000000000001';
const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
// 14/02/2027 10:00 en Lima.
const AHORA = new Date('2027-02-14T15:00:00.000Z');
const ACADEMIA = { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AHORA);
});

afterEach(() => {
  vi.useRealTimers();
});

function miCuenta(estado: string, extra: Record<string, unknown> = {}) {
  return {
    hoy: '2027-02-14',
    estado,
    diasParaBloqueo: null,
    pagadoHasta: '2027-01-31',
    pagoRecibido: false,
    contacto: { telefono: null, whatsapp: null },
    ...extra,
  };
}

function cuentaDeAlumno(estado: string, extra: Record<string, unknown> = {}) {
  return {
    hoy: '2027-02-14',
    estado,
    diasParaBloqueo: null,
    pagadoHasta: '2027-01-31',
    proximoInicio: null,
    bloqueaEl: null,
    bloqueadaDesde: null,
    puedeReactivar: false,
    ...extra,
  };
}

function sesionBloqueada(extra: { debeCambiarClave?: boolean } = {}) {
  const sesion = sesionDe('ALUMNO', extra);
  return { usuario: { ...sesion.usuario, cuentaBloqueada: true as const } };
}

function panel() {
  return {
    hoy: '2027-02-14',
    mesEnCurso: '2027-02',
    alumno: {
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      dni: '45678912',
      nivel: 'BASICO',
      edad: 11,
      estado: 'ALUMNO_ACTIVO',
    },
    mensualidad: { estado: null, actual: null, siguiente: null, pagadoHasta: '2027-01-31', proximoInicio: null },
    mesesDeAsistencia: ['2027-02', '2027-01'],
  };
}

function servidorDelAlumno(rutas: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ALUMNO') }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: { academia: ACADEMIA } }),
    'GET /api/mi-cuenta': () => ({ estado: 200, cuerpo: miCuenta('SIN_AVISO') }),
    'GET /api/mi-panel': () => ({ estado: 200, cuerpo: panel() }),
    ...rutas,
  });
}

/** La web en `ruta` con su propia memoria de consultas, para mirar lo que queda en ella. */
function mostrarConMemoria(ruta: string) {
  const memoria = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={memoria}>
      <MemoryRouter initialEntries={[ruta]}>
        <Rutas />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return memoria;
}

const TITULO_BLOQUEO = 'Tu cuenta está bloqueada por falta de pago';
const PARA_VOLVER = 'Para volver a entrar, paga tu mensualidad en la academia';
const PAGO_RECIBIDO = 'Ya recibimos tu pago. Pide en recepción que reactiven tu cuenta.';

describe('el aviso del alumno arriba del inicio', () => {
  it.each([
    ['EN_REVISION', null, 'Estamos revisando tu pago.'],
    ['RENUEVA', null, 'Renueva tu plan o tu cuenta será bloqueada'],
    ['POR_BLOQUEAR', 3, 'Tu cuenta se bloqueará en 3 días. Por favor, cancela tu pago o acércate a la academia'],
    ['POR_BLOQUEAR', 2, 'Tu cuenta se bloqueará en 2 días. Por favor, cancela tu pago o acércate a la academia'],
    ['POR_BLOQUEAR', 1, 'Tu cuenta se bloqueará mañana. Por favor, cancela tu pago o acércate a la academia'],
  ] as const)('%s con %s días: «%s», antes del resto del inicio', async (estado, dias, texto) => {
    servidorDelAlumno({
      'GET /api/mi-cuenta': () => ({ estado: 200, cuerpo: miCuenta(estado, { diasParaBloqueo: dias }) }),
    });
    mostrar('/panel');
    const aviso = await screen.findByText(texto);
    const titulo = screen.getByRole('heading', { level: 1, name: 'Rosa Quispe Mamani' });
    expect(aviso.compareDocumentPosition(titulo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('sin aviso no dice nada de la cuenta', async () => {
    servidorDelAlumno();
    mostrar('/panel');
    await screen.findByRole('heading', { name: 'Mi mensualidad' });
    expect(screen.queryByText(/bloque/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Estamos revisando tu pago.')).not.toBeInTheDocument();
  });

  it('si mi-cuenta falla, el panel se ve igual y sin aviso', async () => {
    servidorDelAlumno({ 'GET /api/mi-cuenta': () => error('ERROR_INTERNO', 500) });
    mostrar('/panel');
    expect(await screen.findByRole('heading', { name: 'Mi mensualidad' })).toBeInTheDocument();
    expect(screen.queryByText(/bloque/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('si mi-cuenta ya dice bloqueada (pasó la medianoche), vuelve a pedir la sesión y muestra el bloqueo', async () => {
    let bloqueada = false;
    servidorDelAlumno({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: bloqueada ? sesionBloqueada() : sesionDe('ALUMNO') }),
      'GET /api/mi-cuenta': () => {
        bloqueada = true;
        return { estado: 200, cuerpo: miCuenta('BLOQUEADA') };
      },
    });
    mostrar('/panel');
    expect(await screen.findByRole('heading', { level: 1, name: TITULO_BLOQUEO })).toBeInTheDocument();
  });
});

describe('la cuenta bloqueada', () => {
  const bloqueada = (rutas: Record<string, Manejador> = {}) =>
    servidorDelAlumno({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionBloqueada() }),
      'GET /api/mi-cuenta': () => ({ estado: 200, cuerpo: miCuenta('BLOQUEADA') }),
      ...rutas,
    });

  it.each(['/panel', '/panel/mi-carnet', '/panel/alumnos', '/panel/configuracion'])(
    'en %s solo se ve el mensaje, sin menú y sin pedir nada del panel',
    async (ruta) => {
      const api = bloqueada();
      mostrar(ruta);
      expect(await screen.findByRole('heading', { level: 1, name: TITULO_BLOQUEO })).toBeInTheDocument();
      expect(await screen.findByText('Pagado hasta el 31/01/2027.')).toBeInTheDocument();
      expect(screen.getByText(PARA_VOLVER)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Cambiar contraseña' })).toHaveAttribute('href', '/cambiar-clave');
      expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
      expect(screen.queryByText(PAGO_RECIBIDO)).not.toBeInTheDocument();
      const pedidas = new Set(api.mock.calls.map(([url]) => url));
      expect([...pedidas].sort()).toEqual(['/api/mi-academia', '/api/mi-cuenta', '/api/sesion']);
    },
  );

  it('muestra el teléfono y el WhatsApp si están configurados', async () => {
    bloqueada({
      'GET /api/mi-cuenta': () => ({
        estado: 200,
        cuerpo: miCuenta('BLOQUEADA', { contacto: { telefono: '044 123456', whatsapp: '987654321' } }),
      }),
    });
    mostrar('/panel');
    expect(await screen.findByRole('link', { name: '044 123456' })).toHaveAttribute('href', 'tel:044123456');
    expect(screen.getByRole('link', { name: /987654321/ })).toHaveAttribute('href', 'https://wa.me/51987654321');
  });

  it('con el pago recibido dice que pida la reactivación', async () => {
    bloqueada({
      'GET /api/mi-cuenta': () => ({ estado: 200, cuerpo: miCuenta('BLOQUEADA', { pagoRecibido: true }) }),
    });
    mostrar('/panel');
    expect(await screen.findByText(PAGO_RECIBIDO)).toBeInTheDocument();
    expect(screen.queryByText(PARA_VOLVER)).not.toBeInTheDocument();
  });

  it('si en otra pestaña entra una alumna bloqueada, se ve también hasta cuándo pagó', async () => {
    let sesion: unknown = sesionDe('SECRETARIA', { id: 'b2222222-2222-4222-8222-222222222222' });
    servidorDelAlumno({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesion }),
      'GET /api/mi-cuenta': () => ({ estado: 200, cuerpo: miCuenta('BLOQUEADA', { pagoRecibido: true }) }),
    });
    mostrar('/panel');
    expect(await screen.findByRole('navigation', { name: 'Menú principal' })).toBeInTheDocument();
    sesion = sesionBloqueada();
    fireEvent.focus(window);
    expect(await screen.findByRole('heading', { name: TITULO_BLOQUEO })).toBeInTheDocument();
    expect(await screen.findByText('Pagado hasta el 31/01/2027.')).toBeInTheDocument();
    expect(screen.getByText(PAGO_RECIBIDO)).toBeInTheDocument();
  });

  it('el mensaje se ve aunque mi-cuenta falle', async () => {
    bloqueada({ 'GET /api/mi-cuenta': () => error('ERROR_INTERNO', 500) });
    mostrar('/panel');
    expect(await screen.findByRole('heading', { level: 1, name: TITULO_BLOQUEO })).toBeInTheDocument();
    expect(screen.getByText(PARA_VOLVER)).toBeInTheDocument();
  });

  it('cambia su contraseña: el formulario sigue disponible', async () => {
    bloqueada();
    mostrar('/cambiar-clave');
    expect(await screen.findByRole('heading', { name: 'Cambiar contraseña' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: TITULO_BLOQUEO })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('con el cambio obligatorio pendiente, primero lo pide', async () => {
    servidorDelAlumno({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionBloqueada({ debeCambiarClave: true }) }),
    });
    mostrar('/panel');
    expect(await screen.findByRole('heading', { name: 'Cambiar contraseña' })).toBeInTheDocument();
    expect(rutaActual()).toBe('/cambiar-clave');
  });

  it('cuando mi-cuenta ya no dice bloqueada, vuelve a pedir la sesión y aparece el panel', async () => {
    let reactivada = false;
    bloqueada({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: reactivada ? sesionDe('ALUMNO') : sesionBloqueada() }),
      'GET /api/mi-cuenta': () => {
        reactivada = true;
        return { estado: 200, cuerpo: miCuenta('SIN_AVISO') };
      },
    });
    mostrar('/panel');
    expect(await screen.findByRole('heading', { name: 'Mi mensualidad' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: TITULO_BLOQUEO })).not.toBeInTheDocument();
  });

  it('un 403 de bloqueo en cualquier pantalla lleva ahí y borra de la memoria lo que ya había cargado', async () => {
    let bloquearAhora = false;
    servidorDelAlumno({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: bloquearAhora ? sesionBloqueada() : sesionDe('ALUMNO') }),
      'GET /api/mi-panel/asistencias?mes=2027-02': () => ({
        estado: 200,
        cuerpo: { mes: '2027-02', matricula: null, registros: [] },
      }),
      'GET /api/mi-panel/asistencias?mes=2027-01': () => {
        bloquearAhora = true;
        return error('CUENTA_BLOQUEADA_POR_PAGO', 403);
      },
    });
    const memoria = mostrarConMemoria('/panel');
    expect(await screen.findByText('Lucía Fernanda Prado Quispe')).toBeInTheDocument();
    const usuario = userEvent.setup();
    await usuario.selectOptions(await screen.findByLabelText('Mes'), '2027-01');
    expect(await screen.findByRole('heading', { level: 1, name: TITULO_BLOQUEO })).toBeInTheDocument();
    expect(screen.queryByText('Lucía Fernanda Prado Quispe')).not.toBeInTheDocument();
    await waitFor(() => {
      const claves = memoria
        .getQueryCache()
        .getAll()
        .map((consulta) => String(consulta.queryKey[0]))
        .sort();
      expect(claves).toEqual(['mi-academia', 'mi-cuenta', 'sesion']);
    });
  });
});

function oferta(extra: Record<string, unknown> = {}) {
  return {
    alumno: {
      id: ID_ALUMNO,
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      nivel: 'BASICO',
      estado: 'ALUMNO_ACTIVO',
    },
    mesesPermitidos: ['2027-02'],
    mes: '2027-02',
    pagadoHasta: '2027-01-31',
    proximoInicio: null,
    mensualidadActual: null,
    planes: [],
    horas: [],
    ...extra,
  };
}

const RUTA_CUENTA_ALUMNO = `GET /api/alumnos/${ID_ALUMNO}/cuenta`;
const RUTA_REACTIVACION = `POST /api/alumnos/${ID_ALUMNO}/cuenta/reactivacion`;

function servidorDeRecepcion(rutas: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: { academia: ACADEMIA } }),
    [`GET /api/alumnos/${ID_ALUMNO}/carnet`]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [`GET /api/alumnos/${ID_ALUMNO}/renovacion`]: () => ({ estado: 200, cuerpo: oferta() }),
    [RUTA_CUENTA_ALUMNO]: () => ({ estado: 200, cuerpo: cuentaDeAlumno('SIN_AVISO') }),
    ...rutas,
  });
}

const BLOQUEADA_PAGADA = cuentaDeAlumno('BLOQUEADA', { bloqueadaDesde: '2027-02-16', puedeReactivar: true });

describe('la ficha del alumno en recepción', () => {
  const seccion = () => screen.findByRole('region', { name: 'Mensualidad' });

  it('bloqueada y pagada: «Reactivar cuenta» envía sin cuerpo y dice que se reactivó', async () => {
    let reactivada = false;
    const api = servidorDeRecepcion({
      [RUTA_CUENTA_ALUMNO]: () => ({
        estado: 200,
        cuerpo: reactivada ? cuentaDeAlumno('SIN_AVISO') : BLOQUEADA_PAGADA,
      }),
      [RUTA_REACTIVACION]: () => {
        reactivada = true;
        return { estado: 200, cuerpo: { reactivada: true } };
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    expect(await within(region).findByText('Bloqueada por falta de pago')).toBeInTheDocument();
    expect(within(region).getByText(/Bloqueada desde el 16\/02\/2027\./)).toBeInTheDocument();
    await userEvent.setup().click(within(region).getByRole('button', { name: 'Reactivar cuenta' }));
    expect(await within(region).findByText(/Se reactivó la cuenta/)).toBeInTheDocument();
    expect(await within(region).findByText('Sin avisos')).toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: 'Reactivar cuenta' })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_REACTIVACION)).toEqual([undefined]);
  });

  it('bloqueada sin pago no ofrece el botón', async () => {
    servidorDeRecepcion({
      [RUTA_CUENTA_ALUMNO]: () => ({
        estado: 200,
        cuerpo: cuentaDeAlumno('BLOQUEADA', { bloqueadaDesde: '2027-02-16' }),
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    expect(await within(region).findByText(/Se podrá reactivar cuando tenga un pago/)).toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: 'Reactivar cuenta' })).not.toBeInTheDocument();
  });

  it.each([
    ['SIN_PAGO', /No hay un pago confirmado después del bloqueo/],
    ['PAGO_EN_REVISION', /todavía está en revisión/],
  ])('el 409 con %s dice qué falta', async (motivo, texto) => {
    servidorDeRecepcion({
      [RUTA_CUENTA_ALUMNO]: () => ({ estado: 200, cuerpo: BLOQUEADA_PAGADA }),
      [RUTA_REACTIVACION]: () => error('REACTIVACION_SIN_PAGO', 409, { motivo }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    await userEvent.setup().click(await within(region).findByRole('button', { name: 'Reactivar cuenta' }));
    expect(await within(region).findByText(texto)).toHaveAttribute('role', 'alert');
  });

  it('con aviso dice cuándo se bloqueará', async () => {
    servidorDeRecepcion({
      [RUTA_CUENTA_ALUMNO]: () => ({
        estado: 200,
        cuerpo: cuentaDeAlumno('POR_BLOQUEAR', { diasParaBloqueo: 2, bloqueaEl: '2027-02-16' }),
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    expect(await within(region).findByText('Se bloquea en 2 días')).toBeInTheDocument();
    expect(within(region).getByText(/Se bloqueará el 16\/02\/2027 si no paga\./)).toBeInTheDocument();
  });

  it('quien solo tiene meses futuros dice «Por empezar» y no «Sin mensualidad pagada»', async () => {
    servidorDeRecepcion({
      [`GET /api/alumnos/${ID_ALUMNO}/renovacion`]: () => ({
        estado: 200,
        cuerpo: oferta({ pagadoHasta: null, proximoInicio: '2027-03-01', mesesPermitidos: ['2027-02'] }),
      }),
      [`GET /api/mensualidades?alumnoId=${ID_ALUMNO}`]: () => ({
        estado: 200,
        cuerpo: {
          mes: '2027-02',
          hoy: '2027-02-14',
          totales: { AL_DIA: 0, POR_VENCER: 0, VENCIDO: 0, PENDIENTE_VERIFICACION: 0 },
          alumnos: [],
          hayMas: false,
        },
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const region = await seccion();
    expect(await within(region).findByText('Por empezar')).toBeInTheDocument();
    expect(within(region).queryByText(/Sin mensualidad pagada/)).not.toBeInTheDocument();
  });
});

function caja() {
  const cero = '0.00';
  return {
    id: ID_CAJA,
    fecha: '2027-02-14',
    estado: 'ABIERTA',
    deOtroDia: false,
    montoInicial: '100.00',
    abiertaPor: { id: ID_YO, nombres: 'Rosa', apellidos: 'Quispe Mamani' },
    abiertaEn: '2027-02-14T13:00:00.000Z',
    resumen: {
      ingresos: { efectivo: cero, yape: cero, transferencia: cero },
      egresos: { efectivo: cero },
      esperado: { efectivo: '100.00', yape: cero, transferencia: cero },
      ultimoMovimiento: 0,
    },
    movimientos: [],
    cierres: [],
  };
}

describe('al aprobar un pago de una cuenta bloqueada', () => {
  const SIN_CONSULTAR = 'No pudimos consultar si su cuenta está bloqueada. Revísala en su ficha.';
  const PENDIENTE = {
    id: ID_PAGO,
    metodo: 'YAPE',
    monto: '120.00',
    numeroOperacion: 'YP-1',
    fechaOperacion: '2027-02-14',
    enviadoEn: '2027-02-14T14:00:00.000Z',
    solicitud: null,
    cliente: { nombres: 'Lucía', apellidos: 'Prado', dni: '45678912' },
    periodo: periodoDeMeses('2027-02'),
    mesTerminado: false,
  };
  const APROBADO = {
    id: ID_PAGO,
    estado: 'CONFIRMADO',
    metodo: 'YAPE',
    concepto: 'MENSUALIDAD',
    monto: '120.00',
    registradoEn: '2027-02-14T14:00:00.000Z',
    verificadoEn: '2027-02-14T15:00:00.000Z',
    numeroOperacion: 'YP-1',
    fechaOperacion: '2027-02-14',
    motivoRechazo: null,
    numeroTicket: 7,
  };

  async function aprobar(cuenta: unknown, rutas: Record<string, Manejador> = {}) {
    const api = simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA', { id: ID_YO }) }),
      'GET /api/mi-academia': () => ({ estado: 200, cuerpo: { academia: ACADEMIA } }),
      'GET /api/pagos/pendientes': () => ({ estado: 200, cuerpo: { pagos: [PENDIENTE] } }),
      'GET /api/cajas/actual': () => ({ estado: 200, cuerpo: { caja: caja() } }),
      [`POST /api/pagos/${ID_PAGO}/aprobacion`]: () => ({ estado: 200, cuerpo: { pago: APROBADO } }),
      'POST /api/alumnos/buscar': () => ({
        estado: 200,
        cuerpo: {
          alumnos: [
            {
              id: ID_ALUMNO,
              nombres: 'Lucía',
              apellidos: 'Prado',
              dni: '45678912',
              estado: 'ALUMNO_ACTIVO',
              nivel: 'BASICO',
              tieneFoto: false,
            },
          ],
          hayMas: false,
        },
      }),
      [RUTA_CUENTA_ALUMNO]: () => ({ estado: 200, cuerpo: cuenta }),
      [RUTA_REACTIVACION]: () => ({ estado: 200, cuerpo: { reactivada: true } }),
      ...rutas,
    });
    mostrar('/panel/pagos');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: /^Aprobar el pago/ }));
    const confirmar = await screen.findByRole('button', { name: 'Aprobar S/ 120.00' });
    await waitFor(() => expect(confirmar).toBeEnabled());
    await usuario.click(confirmar);
    await screen.findByRole('dialog', { name: /^Pago aprobado/ });
    return { api, usuario };
  }

  it('ofrece «Reactivar cuenta» y busca al alumno por su DNI en el cuerpo', async () => {
    const { api, usuario } = await aprobar(BLOQUEADA_PAGADA);
    const aviso = await screen.findByRole('region', { name: 'Cuenta del alumno' });
    expect(within(aviso).getByText(/Su cuenta sigue bloqueada/)).toBeInTheDocument();
    expect(llamadas(api, 'POST /api/alumnos/buscar')).toEqual([{ texto: '45678912' }]);
    await usuario.click(within(aviso).getByRole('button', { name: 'Reactivar cuenta' }));
    expect(await within(aviso).findByText(/Se reactivó la cuenta/)).toBeInTheDocument();
  });

  it('con la cuenta abierta no dice nada', async () => {
    const { api } = await aprobar(cuentaDeAlumno('SIN_AVISO'));
    await waitFor(() => expect(llamadas(api, RUTA_CUENTA_ALUMNO)).toHaveLength(1));
    expect(screen.queryByRole('region', { name: 'Cuenta del alumno' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reactivar cuenta' })).not.toBeInTheDocument();
    expect(screen.queryByText(SIN_CONSULTAR)).not.toBeInTheDocument();
  });

  it.each([
    ['POST /api/alumnos/buscar', 'la búsqueda del alumno'],
    [RUTA_CUENTA_ALUMNO, 'la lectura de la cuenta'],
  ])('si falla %s (%s), lo dice en lugar de callar', async (ruta) => {
    await aprobar(BLOQUEADA_PAGADA, { [ruta]: () => error('ERROR_INTERNO', 500) });
    expect(await screen.findByText(SIN_CONSULTAR)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reactivar cuenta' })).not.toBeInTheDocument();
  });
});

describe('«Mensualidades»: «Por empezar» y «Por reactivar»', () => {
  const listado = (mes: string) => ({
    mes,
    hoy: '2027-02-14',
    totales: { AL_DIA: 0, POR_VENCER: 0, VENCIDO: 0, PENDIENTE_VERIFICACION: 0 },
    alumnos: [],
    hayMas: false,
  });
  const APARTE = {
    hoy: '2027-02-14',
    porEmpezar: {
      alumnos: [
        {
          alumnoId: ID_ALUMNO,
          nombres: 'Lucía',
          apellidos: 'Prado',
          nivel: 'BASICO',
          plan: { id: ID_PAGO, nombre: 'Plan 3 veces' },
          fechaInicio: '2027-03-01',
        },
      ],
      hayMas: false,
    },
    porReactivar: {
      alumnos: [
        {
          alumnoId: ID_CAJA,
          nombres: 'Mario',
          apellidos: 'Rojas',
          nivel: 'BASICO',
          bloqueadaDesde: '2027-02-16',
          pagadoHasta: '2027-02-28',
        },
      ],
      hayMas: false,
    },
  };

  it('en el mes en curso muestra las dos con su cantidad y cada alumno enlaza a su ficha; en otro mes, no', async () => {
    servidorDeRecepcion({
      'GET /api/mensualidades?mes=2027-02': () => ({ estado: 200, cuerpo: listado('2027-02') }),
      'GET /api/mensualidades?mes=2027-01': () => ({ estado: 200, cuerpo: listado('2027-01') }),
      'GET /api/mensualidades/aparte': () => ({ estado: 200, cuerpo: APARTE }),
    });
    mostrar('/panel/mensualidades');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Por reactivar (1)' }));
    const reactivar = screen.getByRole('list', { name: 'Por reactivar' });
    expect(within(reactivar).getByRole('link')).toHaveAttribute('href', `/panel/alumnos/${ID_CAJA}`);
    expect(reactivar).toHaveTextContent('Bloqueada desde el 16/02/2027 · Pagado hasta el 28/02/2027');
    await usuario.click(screen.getByRole('button', { name: 'Por empezar (1)' }));
    const empezar = screen.getByRole('list', { name: 'Por empezar' });
    expect(empezar).toHaveTextContent('Plan 3 veces · Empieza el 01/03/2027');

    await usuario.selectOptions(screen.getByLabelText('Mes'), '2027-01');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Por empezar/ })).not.toBeInTheDocument());
  });
});
