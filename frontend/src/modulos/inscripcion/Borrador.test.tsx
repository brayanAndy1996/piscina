import { textosConsentimiento, VERSION_CONSENTIMIENTOS, periodoDeMeses } from '@aquagestion/contratos';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, simularApi, simularUrlLocal } from '../../pruebas-api';
import { claveDelBorrador } from './borrador';

// Lote 029, cambio 3 (criterios 3.1 a 3.5), y spec 038c, criterio 50: el borrador de la inscripción en la pestaña. La API se simula.

const NOMBRE = 'Academia de Natación Los Delfines';
const P2 = 'a1111111-1111-4111-8111-111111111111';
const P3 = 'a2222222-2222-4222-8222-222222222222';
const TOKEN = 'dUg8U3s15Gr1QAQy0Rjl0cG5bd86JkGqUa__duZr1Ew';
const CLAVE_GUARDADA = '6f0f8b5e-1c0a-4f6e-9a63-7a3d1b2c4d5e';
const CLAVE_STORAGE = claveDelBorrador('delfines');
const AVISO = 'Recuperamos los datos que habías escrito. Si elegiste una foto, vuelve a elegirla.';

const PLAN_2 = {
  id: P2,
  nombre: 'Plan 2 veces',
  vecesPorSemana: 2,
  clasesPorMes: 8,
  duracionMinutos: 60,
  precio: '90.00',
  diasPermitidos: [1, 3, 5],
  franjasPermitidas: ['17:00', '18:00'],
  nivelesAplicables: ['BASICO', 'INTERMEDIO'],
  vigenciaInicio: null,
  meses: ['2026-11'],
};
const PLAN_3 = { ...PLAN_2, id: P3, nombre: 'Plan 3 veces', vecesPorSemana: 3, franjasPermitidas: ['18:00'] };

function hora(diaSemana: number, horaInicio: string, cuposRestantes = 12) {
  return { diaSemana, horaInicio, cuposRestantes };
}

const DIAS_DE_PLAN = [1, 3];
/** Lunes y miércoles a las 17:00, tal como queda guardado el horario elegido. */
const SELECCION = { dias: DIAS_DE_PLAN, hora: '17:00', distintas: false, porDia: {} };

function oferta(extra: Record<string, unknown> = {}) {
  return {
    academia: { nombre: NOMBRE, telefono: '987654321' },
    mes: '2026-11',
    hoy: '2026-11-20',
    planes: [PLAN_2, PLAN_3],
    horas: [hora(1, '17:00'), hora(3, '17:00'), hora(1, '18:00'), hora(3, '18:00')],
    consentimientos: {
      version: VERSION_CONSENTIMIENTOS,
      textos: textosConsentimiento(NOMBRE, { menor: false }),
      textosMenor: textosConsentimiento(NOMBRE, { menor: true }),
    },
    ...extra,
  };
}

const COTIZACION = {
  periodo: periodoDeMeses('2026-11'),
  fechaInicio: '2026-11-20',
  fechaFin: '2026-11-30',
  clasesRestantes: 3,
  clasesTotales: 3,
  clasesPorMes: 8,
  precioPlan: '90.00',
  monto: '34.00',
};
const CREADA = {
  solicitud: {
    codigo: 'AQ-7F3K9X',
    token: TOKEN,
    enlace: `/a/delfines/solicitud/${TOKEN}`,
    estado: 'PENDIENTE_PAGO',
    reservaVenceEn: '2026-11-21T20:30:00.000Z',
    cotizacion: COTIZACION,
  },
};

const POST_ENVIO = 'POST /api/a/delfines/inscripcion';

const UN_MES = {
  hoy: '2026-11-20',
  meses: [{ mes: '2026-11', fechaInicio: '2026-11-20', inscripcionHasta: '2026-11-30' }],
  aperturaMesSiguiente: '2026-11-26',
};

function servidor(extra: Record<string, () => { estado: number; cuerpo?: unknown }> = {}, ofertaDelMes = oferta()) {
  return simularApi({
    'GET /api/a/delfines/inscripcion/meses': () => ({ estado: 200, cuerpo: UN_MES }),
    'GET /api/a/delfines': () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: NOMBRE, telefono: '987654321' },
    }),
    'GET /api/a/delfines/inscripcion?mes=2026-11': () => ({ estado: 200, cuerpo: ofertaDelMes }),
    'POST /api/a/delfines/inscripcion/cotizacion': () => ({ estado: 200, cuerpo: { cotizacion: COTIZACION } }),
    [POST_ENVIO]: () => ({ estado: 201, cuerpo: CREADA }),
    ...extra,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  simularUrlLocal();
});

// --- Ayudas -------------------------------------------------------------------------------------------------------------------------

type Usuario = ReturnType<typeof userEvent.setup>;
const ESPERA = { timeout: 3000 };

function escribir(etiqueta: string, valor: string) {
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });
}

async function abrir(titulo = '¿A quién inscribes?') {
  const user = userEvent.setup();
  mostrar('/a/delfines/inscripcion');
  await screen.findByRole('heading', { name: titulo });
  return user;
}

/** Sin borrador: responde que se inscribe a sí misma y queda en los datos. */
async function empezar() {
  const user = await abrir();
  await user.click(screen.getByRole('radio', { name: 'A mí (soy mayor de edad)' }));
  await siguiente(user, 'Datos personales del alumno');
  return user;
}

async function siguiente(user: Usuario, titulo: string) {
  await user.click(screen.getByRole('button', { name: 'Siguiente' }));
  await screen.findByRole('heading', { name: titulo });
}

async function datosYFicha(user: Usuario) {
  escribir('Nombres', 'Lucía Fernanda');
  escribir('Apellidos', 'Prado Quispe');
  escribir('DNI', '45678912');
  escribir('Fecha de nacimiento', '2000-05-10');
  escribir('Celular', '987 654 321');
  await siguiente(user, 'Ficha médica');
}

async function fichaYPlan(user: Usuario) {
  await user.selectOptions(screen.getByLabelText('Tipo de sangre (opcional)'), 'O_POSITIVO');
  escribir('Nombre del contacto', 'Marta Prado');
  escribir('Celular del contacto', '955443322');
  await siguiente(user, 'Plan y horario');
}

async function elegirPlanDeDos(user: Usuario) {
  await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
  await user.click(screen.getByLabelText(/Plan 2 veces/));
  await user.click(screen.getByRole('checkbox', { name: 'Lunes' }));
  await user.click(screen.getByRole('checkbox', { name: 'Miércoles' }));
  await user.click(screen.getByRole('radio', { name: /17:00 a 18:00/ }));
}

/** Espera a que el borrador guardado cumpla la condición (el guardado tiene una espera de unos 500 ms). */
async function esperarBorrador(
  condicion: (b: { paso: string; claveIdempotencia: string; campos: Record<string, unknown> }) => boolean,
) {
  await waitFor(() => {
    const crudo = sessionStorage.getItem(CLAVE_STORAGE);
    expect(crudo).not.toBeNull();
    expect(condicion(JSON.parse(crudo ?? '{}') as never)).toBe(true);
  }, ESPERA);
}

function borradorSembrado(
  extra: { paso?: string; guardadoEn?: number; campos?: Record<string, unknown>; version?: number } = {},
) {
  const campos = {
    quien: 'MAYOR',
    alumno: {
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      dni: '45678912',
      fechaNacimiento: '2000-05-10',
      telefono: '987654321',
      correo: '',
      direccion: '',
      gradoColegio: '',
      nivel: 'BASICO',
    },
    fichaMedica: {
      tipoSangre: 'O_POSITIVO',
      enfermedades: '',
      alergias: '',
      medicamentos: '',
      seguro: '',
      contactoEmergencia: { nombre: 'Marta Prado', telefono: '955443322' },
      contactoEsApoderado: false,
    },
    apoderado: { nombres: '', apellidos: '', dni: '', telefono: '', parentesco: '', correo: '' },
    inscripcion: { planId: '', seleccion: { dias: [], hora: '', distintas: false, porDia: {} }, mes: '' },
    ...extra.campos,
  };
  sessionStorage.setItem(
    CLAVE_STORAGE,
    JSON.stringify({
      version: extra.version ?? 3,
      guardadoEn: extra.guardadoEn ?? Date.now(),
      claveIdempotencia: CLAVE_GUARDADA,
      paso: extra.paso ?? 'ficha',
      campos,
    }),
  );
}

// -----------------------------------------------------------------------------------------------------------------------------------

describe('Borrador de la inscripción (lote 029, cambio 3)', () => {
  it('recargar en el paso de la ficha restaura los datos, el paso y la clave, y avisa', async () => {
    servidor();
    const user = await empezar();
    await datosYFicha(user);
    escribir('Nombre del contacto', 'Marta Prado');
    await esperarBorrador((b) => b.paso === 'ficha');

    const guardado = JSON.parse(sessionStorage.getItem(CLAVE_STORAGE) ?? '{}') as {
      campos: { alumno: Record<string, string>; fichaMedica: { contactoEmergencia: { nombre: string } } };
      claveIdempotencia: string;
    };
    expect(guardado.campos.alumno['dni']).toBe('45678912');
    expect(guardado.campos.fichaMedica.contactoEmergencia.nombre).toBe('Marta Prado');
    expect(localStorage.length).toBe(0);

    // "Recargar": se desmonta la página y se abre otra vez.
    cleanup();
    mostrar('/a/delfines/inscripcion');
    await screen.findByRole('heading', { name: 'Ficha médica' });
    expect(screen.getByText(AVISO)).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del contacto')).toHaveValue('Marta Prado');
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(await screen.findByLabelText('DNI')).toHaveValue('45678912');
    expect(screen.getByLabelText('Nombres')).toHaveValue('Lucía Fernanda');
  });

  it('no guarda la foto, los consentimientos, la cotización ni el token', async () => {
    servidor();
    const user = await empezar();
    await datosYFicha(user);
    await fichaYPlan(user);
    await elegirPlanDeDos(user);
    await siguiente(user, 'Foto (opcional)');
    await siguiente(user, 'Resumen y confirmación');
    await user.click(screen.getByLabelText(/Acepto el tratamiento de datos personales/));
    await user.click(screen.getByLabelText(/Acepto el deslinde de responsabilidad/));
    await esperarBorrador((b) => b.paso === 'resumen');

    const crudo = sessionStorage.getItem(CLAVE_STORAGE) ?? '';
    const guardado = JSON.parse(crudo) as { campos: Record<string, unknown>; claveIdempotencia: string };
    expect(Object.keys(guardado.campos).sort()).toEqual(['alumno', 'apoderado', 'fichaMedica', 'inscripcion', 'quien']);
    expect(crudo).not.toContain('consentimientos');
    expect(crudo).not.toContain('34.00');
    expect(crudo).not.toContain('foto');

    // Al volver, el resumen vuelve al paso del plan (para cotizar de nuevo) y los consentimientos están sin marcar.
    cleanup();
    mostrar('/a/delfines/inscripcion');
    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(screen.getByLabelText(/Plan 2 veces/)).toBeChecked();
    await siguiente(user, 'Foto (opcional)');
    await siguiente(user, 'Resumen y confirmación');
    expect(screen.getByLabelText(/Acepto el tratamiento de datos personales/)).not.toBeChecked();
    expect(screen.getByLabelText(/Acepto el deslinde de responsabilidad/)).not.toBeChecked();
  });

  it('el plan que desapareció de la oferta se descarta sin error y se elige otra vez', async () => {
    servidor();
    borradorSembrado({
      paso: 'plan',
      campos: { inscripcion: { planId: 'a9999999-9999-4999-8999-999999999999', seleccion: SELECCION, mes: '' } },
    });
    await abrir('Plan y horario');
    expect(screen.getByText(AVISO)).toBeInTheDocument();
    expect(screen.getByLabelText('Nivel')).toHaveValue('BASICO');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(await screen.findByLabelText(/Plan 2 veces/)).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Lunes' })).not.toBeInTheDocument();
  });

  it('la hora que se llenó se quita, y los días y el plan se conservan', async () => {
    servidor({}, oferta({ horas: [hora(1, '17:00', 0), hora(3, '17:00'), hora(1, '18:00'), hora(3, '18:00')] }));
    borradorSembrado({
      paso: 'plan',
      campos: { inscripcion: { planId: P2, seleccion: SELECCION, mes: '' } },
    });
    await abrir('Plan y horario');
    await waitFor(() => expect(screen.getByLabelText(/Plan 2 veces/)).toBeChecked());
    expect(screen.getByRole('checkbox', { name: 'Lunes' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Miércoles' })).toBeChecked();
    await waitFor(() => expect(screen.getByRole('radio', { name: /17:00 a 18:00/ })).not.toBeChecked());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('un borrador en el paso de apoderado de un adulto vuelve a Datos', async () => {
    servidor();
    borradorSembrado({ paso: 'apoderado' });
    await abrir('Datos personales del alumno');
    expect(screen.getByLabelText('DNI')).toHaveValue('45678912');
  });

  it('el borrador vencido, de otra versión o roto se ignora y se borra', async () => {
    servidor();
    borradorSembrado({ guardadoEn: Date.now() - 2 * 60 * 60 * 1000 - 5000 });
    await abrir();
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument();
    expect(sessionStorage.getItem(CLAVE_STORAGE)).toBeNull();
    cleanup();

    // Los de las versiones 1 y 2 (038c, criterio 50).
    for (const version of [1, 2]) {
      borradorSembrado({ version });
      await abrir();
      expect(screen.queryByText(AVISO)).not.toBeInTheDocument();
      expect(sessionStorage.getItem(CLAVE_STORAGE)).toBeNull();
      cleanup();
    }

    sessionStorage.setItem(CLAVE_STORAGE, '{roto');
    await abrir();
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument();
    expect(sessionStorage.getItem(CLAVE_STORAGE)).toBeNull();
  });

  it('el borrador de otra academia no se ve', async () => {
    servidor();
    // Un borrador válido, pero de otra academia.
    borradorSembrado();
    sessionStorage.setItem(claveDelBorrador('otra'), sessionStorage.getItem(CLAVE_STORAGE) ?? '');
    sessionStorage.removeItem(CLAVE_STORAGE);
    await abrir();
    expect(screen.getByRole('radio', { name: 'A mí (soy mayor de edad)' })).not.toBeChecked();
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument();
  });

  it('enviar con éxito borra el borrador y el envío usa la clave guardada', async () => {
    const api = servidor();
    borradorSembrado({
      paso: 'plan',
      campos: { inscripcion: { planId: P2, seleccion: SELECCION, mes: '' } },
    });
    const user = await abrir('Plan y horario');
    await waitFor(() => expect(screen.getByLabelText(/Plan 2 veces/)).toBeChecked());
    await siguiente(user, 'Foto (opcional)');
    await siguiente(user, 'Resumen y confirmación');
    await user.click(screen.getByLabelText(/Acepto el tratamiento de datos personales/));
    await user.click(screen.getByLabelText(/Acepto el deslinde de responsabilidad/));
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));
    await screen.findByText('AQ-7F3K9X');
    expect((llamadas(api, POST_ENVIO)[0] as { claveIdempotencia: string }).claveIdempotencia).toBe(CLAVE_GUARDADA);
    expect(sessionStorage.getItem(CLAVE_STORAGE)).toBeNull();
    // Ni siquiera la espera pendiente lo vuelve a escribir.
    await new Promise((resolver) => setTimeout(resolver, 700));
    expect(sessionStorage.getItem(CLAVE_STORAGE)).toBeNull();
  });

  it('SOLICITUD_YA_REGISTRADA con código borra el borrador', async () => {
    servidor({ [POST_ENVIO]: () => error('SOLICITUD_YA_REGISTRADA', 409, { codigo: 'AQ-7F3K9X' }) });
    borradorSembrado({
      paso: 'plan',
      campos: { inscripcion: { planId: P2, seleccion: SELECCION, mes: '' } },
    });
    const user = await abrir('Plan y horario');
    await waitFor(() => expect(screen.getByLabelText(/Plan 2 veces/)).toBeChecked());
    await siguiente(user, 'Foto (opcional)');
    await siguiente(user, 'Resumen y confirmación');
    await user.click(screen.getByLabelText(/Acepto el tratamiento de datos personales/));
    await user.click(screen.getByLabelText(/Acepto el deslinde de responsabilidad/));
    await user.click(screen.getByRole('button', { name: 'Enviar inscripción' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu código es AQ-7F3K9X');
    expect(sessionStorage.getItem(CLAVE_STORAGE)).toBeNull();
  });

  it('«Borrar datos y empezar de nuevo» borra el borrador, vacía el formulario, vuelve al primer paso y cambia la clave', async () => {
    servidor();
    borradorSembrado({ paso: 'ficha' });
    const user = await abrir('Ficha médica');
    await user.click(screen.getByRole('button', { name: 'Borrar datos y empezar de nuevo' }));
    await screen.findByRole('heading', { name: '¿A quién inscribes?' });
    expect(screen.queryByRole('radio', { checked: true })).not.toBeInTheDocument();
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Borrar datos y empezar de nuevo' })).not.toBeInTheDocument();
    await new Promise((resolver) => setTimeout(resolver, 700));
    expect(sessionStorage.getItem(CLAVE_STORAGE)).toBeNull();

    // Lo que se escribe después se guarda con otra clave.
    await user.click(screen.getByRole('radio', { name: 'A mí (soy mayor de edad)' }));
    await siguiente(user, 'Datos personales del alumno');
    expect(screen.getByLabelText('DNI')).toHaveValue('');
    escribir('Nombres', 'Ana');
    await esperarBorrador((b) => b.paso === 'datos' && JSON.stringify(b.campos).includes('Ana'));
    const nuevo = JSON.parse(sessionStorage.getItem(CLAVE_STORAGE) ?? '{}') as { claveIdempotencia: string };
    expect(nuevo.claveIdempotencia).not.toBe(CLAVE_GUARDADA);
  });

  it('el botón de borrar solo aparece cuando hay algo respondido o escrito', async () => {
    servidor();
    const user = await abrir();
    expect(screen.queryByRole('button', { name: 'Borrar datos y empezar de nuevo' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'A un menor de edad' }));
    expect(await screen.findByRole('button', { name: 'Borrar datos y empezar de nuevo' })).toBeInTheDocument();
  });

  it('con el sessionStorage lleno o bloqueado, el formulario funciona igual, sin borrador y sin error', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('lleno', 'QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError');
    });
    servidor();
    const user = await empezar();
    await datosYFicha(user);
    await new Promise((resolver) => setTimeout(resolver, 700));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ficha médica' })).toBeInTheDocument();
  });
});

describe('Borrador: a quién, mes, días y horas (038c, criterio 50)', () => {
  const DOS_MESES = {
    hoy: '2026-11-27',
    meses: [
      { mes: '2026-11', fechaInicio: '2026-11-27', inscripcionHasta: '2026-11-30' },
      { mes: '2026-12', fechaInicio: '2026-12-01', inscripcionHasta: '2026-11-30' },
    ],
    aperturaMesSiguiente: null,
  };
  const PLAN_DE_DOS_MESES = { ...PLAN_2, meses: ['2026-11', '2026-12'] };

  function conDosMeses(horasDeDiciembre = [hora(1, '17:00'), hora(3, '17:00')]) {
    return servidor(
      {
        'GET /api/a/delfines/inscripcion/meses': () => ({ estado: 200, cuerpo: DOS_MESES }),
        'GET /api/a/delfines/inscripcion?mes=2026-12': () => ({
          estado: 200,
          cuerpo: oferta({ mes: '2026-12', planes: [PLAN_DE_DOS_MESES], horas: horasDeDiciembre }),
        }),
      },
      oferta({ planes: [PLAN_DE_DOS_MESES] }),
    );
  }

  const conPlan = (mes: string) => ({
    paso: 'plan',
    campos: { inscripcion: { planId: P2, seleccion: SELECCION, mes } },
  });

  it('guarda la respuesta, el mes, los días y la hora, y al recargar los restaura', async () => {
    conDosMeses();
    const user = await empezar();
    await datosYFicha(user);
    await fichaYPlan(user);
    await user.selectOptions(screen.getByLabelText('Nivel'), 'BASICO');
    await user.click(screen.getByLabelText(/Plan 2 veces/));
    await user.click(screen.getByRole('radio', { name: /^Diciembre completo/ }));
    await user.click(await screen.findByRole('checkbox', { name: 'Lunes' }));
    await user.click(screen.getByRole('checkbox', { name: 'Miércoles' }));
    await user.click(screen.getByRole('radio', { name: /17:00 a 18:00/ }));
    await esperarBorrador((b) => JSON.stringify(b.campos).includes('"hora":"17:00"'));
    const guardado = JSON.parse(sessionStorage.getItem(CLAVE_STORAGE) ?? '{}') as {
      campos: { quien: string; inscripcion: unknown };
    };
    expect(guardado.campos.quien).toBe('MAYOR');
    expect(guardado.campos.inscripcion).toEqual({ planId: P2, mes: '2026-12', seleccion: SELECCION });

    cleanup();
    mostrar('/a/delfines/inscripcion');
    await screen.findByRole('heading', { name: 'Plan y horario' });
    expect(await screen.findByRole('radio', { name: /^Diciembre completo/ })).toBeChecked();
    expect(await screen.findByRole('radio', { name: /17:00 a 18:00/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Lunes' })).toBeChecked();
  });

  it('un mes que ya no es del plan se quita sin error: el plan se conserva y se vuelve a preguntar', async () => {
    conDosMeses();
    borradorSembrado(conPlan('2026-10'));
    await abrir('Plan y horario');
    await waitFor(() => expect(screen.getByRole('radio', { name: /Plan 2 veces/ })).toBeChecked());
    expect(screen.getByRole('radio', { name: /^Noviembre, desde hoy/ })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /^Diciembre completo/ })).not.toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('una hora que se llenó en el mes guardado se quita sin error ni aviso', async () => {
    conDosMeses([hora(1, '17:00', 0), hora(3, '17:00'), hora(1, '18:00'), hora(3, '18:00')]);
    borradorSembrado(conPlan('2026-12'));
    await abrir('Plan y horario');
    await waitFor(() => expect(screen.getByRole('radio', { name: /17:00 a 18:00/ })).toBeDisabled());
    expect(screen.getByRole('radio', { name: /17:00 a 18:00/ })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Lunes' })).toBeChecked();
    expect(screen.queryByText(/Quitamos la hora/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
