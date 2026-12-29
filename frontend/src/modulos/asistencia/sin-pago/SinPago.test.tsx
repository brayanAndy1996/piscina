import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, type Manejador, mostrar, peticiones, sesionDe, simularApi } from '../../../pruebas-api';
import { carnetDePrueba, ID_ALUMNO } from '../../carnet/pruebas-carnet';

// Spec 043b, criterio 38 (pruebas no protegidas): el permiso en la ficha, el resultado del escáner, «Asistencias sin pago» y el aviso de «Renovar». La
// API se simula: quién puede, el tope, el cupo y el descuento los prueba el backend.

const ID_OTRO = 'b2222222-2222-4222-8222-222222222222';
const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const id = (n: number) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// 09/02/2027 10:00 en Lima.
const AHORA = new Date('2027-02-09T15:00:00.000Z');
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

function cuenta(extra: Record<string, unknown> = {}) {
  return {
    hoy: '2027-02-09',
    estado: 'RENUEVA',
    diasParaBloqueo: null,
    pagadoHasta: '2027-01-31',
    proximoInicio: null,
    bloqueaEl: '2027-02-16',
    bloqueadaDesde: null,
    puedeReactivar: false,
    ...extra,
  };
}

function oferta(extra: Record<string, unknown> = {}) {
  return {
    alumno: {
      id: ID_ALUMNO,
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      nivel: 'BASICO',
      estado: 'ALUMNO_VENCIDO',
    },
    mesesPermitidos: ['2027-02', '2027-03'],
    mes: '2027-02',
    pagadoHasta: '2027-01-31',
    proximoInicio: null,
    mensualidadActual: null,
    planes: [],
    horas: [],
    ...extra,
  };
}

const RUTA_CUENTA = `GET /api/alumnos/${ID_ALUMNO}/cuenta`;
const RUTA_OFERTA = `GET /api/alumnos/${ID_ALUMNO}/renovacion`;
const RUTA_PERMISO = `PUT /api/alumnos/${ID_ALUMNO}/permiso-sin-pago`;
const RUTA_QUITAR = `DELETE /api/alumnos/${ID_ALUMNO}/permiso-sin-pago`;

function servidor(rutas: Record<string, Manejador> = {}, rol: Parameters<typeof sesionDe>[0] = 'SECRETARIA') {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol, { id: ID_YO }) }),
    'GET /api/mi-academia': () => ({ estado: 200, cuerpo: { academia: ACADEMIA } }),
    [`GET /api/alumnos/${ID_ALUMNO}/carnet`]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [RUTA_OFERTA]: () => ({ estado: 200, cuerpo: oferta() }),
    [RUTA_CUENTA]: () => ({ estado: 200, cuerpo: cuenta() }),
    ...rutas,
  });
}

const seccion = () => screen.findByRole('region', { name: 'Mensualidad' });
const ficha = () => mostrar(`/panel/alumnos/${ID_ALUMNO}`);

describe('el permiso en la ficha', () => {
  it('con el mes sin pagar, se permite con el teclado: «¿Cuántas clases?», hasta cuándo vale y «Usó 0 de 4»', async () => {
    let permiso: { tope: number; usadas: number } | undefined;
    const api = servidor({
      [RUTA_CUENTA]: () => ({ estado: 200, cuerpo: cuenta(permiso ? { permiso } : {}) }),
      [RUTA_PERMISO]: (cuerpo) => {
        permiso = { tope: (cuerpo as { tope: number }).tope, usadas: 0 };
        return { estado: 200, cuerpo: { mes: '2027-02', tope: 4, usadas: 0, vigenteHasta: '2027-02-28' } };
      },
    });
    const usuario = userEvent.setup();
    ficha();
    const boton = await within(await seccion()).findByRole('button', { name: 'Permitir asistir sin pago' });
    boton.focus();
    await usuario.keyboard('{Enter}');
    const dialogo = await screen.findByRole('dialog', { name: 'Permitir asistir sin pago' });
    expect(dialogo).toHaveTextContent('Vale hasta el 28/02/2027.');
    const campo = within(dialogo).getByLabelText('¿Cuántas clases?');
    expect(campo).toHaveFocus();
    await usuario.keyboard('4{Enter}');

    const estado = await within(await seccion()).findByText(
      'Puede asistir sin pago hasta 4 clases y hasta el 28/02/2027.',
    );
    await waitFor(() => expect(estado).toHaveFocus());
    expect(llamadas(api, RUTA_PERMISO)).toEqual([{ tope: 4 }]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await within(await seccion()).findByText('Usó 0 de 4')).toBeInTheDocument();
    expect(
      within(await seccion()).getByRole('button', { name: 'Cambiar el permiso para asistir sin pago' }),
    ).toBeInTheDocument();
    expect(
      within(await seccion()).getByRole('button', { name: 'Quitar el permiso para asistir sin pago' }),
    ).toBeInTheDocument();
  });

  it.each(['', '0', '32', '1.5'])('con «%s» no envía nada y lo dice en el campo', async (texto) => {
    const api = servidor();
    const usuario = userEvent.setup();
    ficha();
    await usuario.click(await within(await seccion()).findByRole('button', { name: 'Permitir asistir sin pago' }));
    const dialogo = await screen.findByRole('dialog');
    const campo = within(dialogo).getByLabelText('¿Cuántas clases?');
    if (texto) await usuario.type(campo, texto);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Permitir' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('entero de 1 a 31');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(llamadas(api, RUTA_PERMISO)).toEqual([]);
  });

  it('«Cambiar» parte del tope actual y un tope menor a lo usado se dice en el campo', async () => {
    const api = servidor({
      [RUTA_CUENTA]: () => ({ estado: 200, cuerpo: cuenta({ permiso: { tope: 4, usadas: 3 } }) }),
      [RUTA_PERMISO]: () => error('TOPE_MENOR_A_LO_USADO', 409, { usadas: 3 }),
    });
    const usuario = userEvent.setup();
    ficha();
    await usuario.click(
      await within(await seccion()).findByRole('button', { name: 'Cambiar el permiso para asistir sin pago' }),
    );
    const dialogo = await screen.findByRole('dialog', { name: 'Cambiar el permiso' });
    const campo = within(dialogo).getByLabelText('¿Cuántas clases?');
    expect(campo).toHaveValue(4);
    await usuario.clear(campo);
    await usuario.type(campo, '2');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Ya usó 3 clases de su permiso');
    expect(llamadas(api, RUTA_PERMISO)).toEqual([{ tope: 2 }]);
  });

  it.each([
    ['MENSUALIDAD_VIGENTE', 'Ya tiene pagado este mes'],
    ['ALUMNO_INACTIVO', 'El alumno está inactivo'],
    ['SIN_HORARIO_PREVIO', 'No tiene un horario anterior'],
  ])('el 409 %s se explica en el diálogo, que sigue abierto', async (codigo, texto) => {
    servidor({ [RUTA_PERMISO]: () => error(codigo, 409) });
    const usuario = userEvent.setup();
    ficha();
    await usuario.click(await within(await seccion()).findByRole('button', { name: 'Permitir asistir sin pago' }));
    const dialogo = await screen.findByRole('dialog');
    await usuario.type(within(dialogo).getByLabelText('¿Cuántas clases?'), '2{Enter}');
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(texto);
  });

  it('«Quitar» pide confirmación; Escape no quita y confirmar manda un DELETE sin cuerpo', async () => {
    let permiso: { tope: number; usadas: number } | undefined = { tope: 4, usadas: 1 };
    const api = servidor({
      [RUTA_CUENTA]: () => ({ estado: 200, cuerpo: cuenta(permiso ? { permiso } : {}) }),
      [RUTA_QUITAR]: () => {
        permiso = undefined;
        return { estado: 200, cuerpo: { retirado: true } };
      },
    });
    const usuario = userEvent.setup();
    ficha();
    const quitar = await within(await seccion()).findByRole('button', {
      name: 'Quitar el permiso para asistir sin pago',
    });
    expect(within(await seccion()).getByText('Usó 1 de 4')).toBeInTheDocument();
    await usuario.click(quitar);
    await screen.findByRole('dialog', { name: '¿Quitar el permiso?' });
    await usuario.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_QUITAR)).toEqual([]);

    await usuario.click(
      within(await seccion()).getByRole('button', { name: 'Quitar el permiso para asistir sin pago' }),
    );
    await usuario.click(await screen.findByRole('button', { name: 'Quitar el permiso' }));
    expect(await within(await seccion()).findByText('Se quitó el permiso.')).toHaveAttribute('role', 'status');
    expect(peticiones(api, RUTA_QUITAR)).toHaveLength(1);
    expect(peticiones(api, RUTA_QUITAR)[0]?.body).toBeUndefined();
    expect(
      await within(await seccion()).findByRole('button', { name: 'Permitir asistir sin pago' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['con el mes pagado', { pagadoHasta: '2027-02-28' }],
    [
      'con el alumno inactivo',
      {
        alumno: {
          id: ID_ALUMNO,
          nombres: 'Lucía Fernanda',
          apellidos: 'Prado Quispe',
          nivel: 'BASICO',
          estado: 'INACTIVO',
        },
      },
    ],
  ])('%s no se ofrece', async (_caso, extra) => {
    servidor({ [RUTA_OFERTA]: () => ({ estado: 200, cuerpo: oferta(extra) }) });
    ficha();
    await within(await seccion()).findByText('Renovación');
    await within(await seccion()).findByText('Con aviso de renovación');
    expect(within(await seccion()).queryByText('Asistir sin pago')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Permitir asistir sin pago' })).not.toBeInTheDocument();
  });

  it('con solo meses posteriores pagados, el mes en curso sigue sin pagar y se ofrece', async () => {
    servidor({
      [RUTA_OFERTA]: () => ({
        estado: 200,
        cuerpo: oferta({ pagadoHasta: null, proximoInicio: '2027-03-01', mesesPermitidos: ['2027-02'] }),
      }),
    });
    ficha();
    expect(
      await within(await seccion()).findByRole('button', { name: 'Permitir asistir sin pago' }),
    ).toBeInTheDocument();
  });
});

describe('la ficha del mes ya pagado', () => {
  it('dice «Le quedan…» con las cifras de la API, ya descontadas', async () => {
    servidor({
      [RUTA_OFERTA]: () => ({
        estado: 200,
        cuerpo: oferta({
          pagadoHasta: '2027-02-28',
          mensualidadActual: {
            mes: '2027-02',
            plan: { id: id(5), nombre: 'Plan 3 veces' },
            clases: [{ id: id(6), diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
          },
        }),
      }),
      [`GET /api/alumnos/${ID_ALUMNO}/asistencias?mes=2027-02`]: () => ({
        estado: 200,
        cuerpo: {
          mes: '2027-02',
          matricula: { clasesTotales: 12, clasesUsadas: 3, clasesRestantes: 9 },
          registros: [],
        },
      }),
    });
    ficha();
    expect(await within(await seccion()).findByText('Le quedan 9 de 12')).toBeInTheDocument();
  });
});

describe('«Renovar» de quien ya asistió sin pagar', () => {
  async function abrirRenovar(extra: Record<string, unknown>) {
    servidor({
      [RUTA_CUENTA]: () => ({ estado: 200, cuerpo: cuenta(extra) }),
      [`GET /api/alumnos/${ID_ALUMNO}/renovacion?mes=2027-02&meses=1`]: () => ({ estado: 200, cuerpo: oferta() }),
      [`GET /api/alumnos/${ID_ALUMNO}/renovacion?mes=2027-03&meses=1`]: () => ({
        estado: 200,
        cuerpo: oferta({ mes: '2027-03' }),
      }),
    });
    const usuario = userEvent.setup();
    ficha();
    await usuario.click(await within(await seccion()).findByRole('button', { name: 'Renovar' }));
    return { usuario, dialogo: await screen.findByRole('dialog', { name: 'Renovar la mensualidad' }) };
  }

  it.each([
    [3, 'Ya asistió a 3 clases sin pagar: se descuentan de este mes.'],
    [1, 'Ya asistió a 1 clase sin pagar: se descuenta de este mes.'],
  ])('con %i lo avisa, y solo si empieza en el mes en curso', async (cantidad, texto) => {
    const { usuario, dialogo } = await abrirRenovar({ asistenciasSinPago: cantidad });
    expect(await within(dialogo).findByText(texto)).toBeInTheDocument();
    await usuario.selectOptions(within(dialogo).getByLabelText('¿Desde qué mes?'), '2027-03');
    expect(within(dialogo).queryByText(texto)).not.toBeInTheDocument();
  });

  it('sin asistencias sin pago no dice nada', async () => {
    const { dialogo } = await abrirRenovar({});
    await within(dialogo).findByLabelText('¿Desde qué mes?');
    expect(within(dialogo).queryByText(/sin pagar/)).not.toBeInTheDocument();
  });
});

const ALUMNO = { id: ID_ALUMNO, nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe', nivel: 'BASICO', foto: null };
const CONTENIDO = 'AQ1:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo';

function registrada(extra: Record<string, unknown> = {}) {
  return {
    asistencia: {
      id: id(1),
      fecha: '2027-02-09',
      horaLlegada: '18:05',
      llegadaEn: '2027-02-09T23:05:00.000Z',
      estadoLlegada: 'PUNTUAL',
      metodo: 'QR',
      registroPosterior: false,
    },
    alumno: ALUMNO,
    clase: { id: id(2), nivel: 'BASICO', diaSemana: 2, horaInicio: '18:00', horaFin: '19:00' },
    clases: { usadas: 1, totales: 4, restantes: 3 },
    repetida: false,
    ...extra,
  };
}

function rechazo(codigo: string, extra: Record<string, unknown> = {}) {
  return error(codigo, 409, {
    alerta: 'ROJA',
    alumno: ALUMNO,
    claseDeHoy: null,
    asistenciaDeHoy: null,
    clases: null,
    ...extra,
  });
}

async function escanear(respuesta: Manejador) {
  servidor({ 'POST /api/asistencias/qr': respuesta });
  mostrar('/panel/asistencia');
  const usuario = userEvent.setup();
  await usuario.type(await screen.findByRole('textbox', { name: 'Lectora de QR' }), `${CONTENIDO}{Enter}`);
  return usuario;
}

describe('el resultado del escáner', () => {
  it('verde: «Sin pago: 1 de 4. Avisa a los padres.» dentro de la tarjeta y en la zona que se anuncia', async () => {
    await escanear(() => ({ estado: 201, cuerpo: registrada({ sinPago: { usadas: 1, tope: 4 } }) }));
    const tarjeta = await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    const aviso = within(tarjeta).getByText('Sin pago: 1 de 4. Avisa a los padres.');
    expect(aviso.closest('[aria-live="polite"]')).not.toBeNull();
    expect(tarjeta).toHaveTextContent('Le quedan 3 de 4');
    expect(screen.queryByRole('link', { name: /Ver alumno/ })).not.toBeInTheDocument();
  });

  it('verde de una asistencia normal: sin la frase', async () => {
    await escanear(() => ({ estado: 201, cuerpo: registrada() }));
    await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(screen.queryByText(/Sin pago:/)).not.toBeInTheDocument();
  });

  it.each(['MENSUALIDAD_NO_VIGENTE', 'PAGO_EN_VERIFICACION'])(
    'rojo %s: «Ver alumno» lleva a su mensualidad y se alcanza con el teclado',
    async (codigo) => {
      const usuario = await escanear(() => rechazo(codigo));
      const tarjeta = await screen.findByRole('article', { name: 'Resultado: No puede ingresar' });
      const enlace = within(tarjeta).getByRole('link', { name: 'Ver alumno Lucía Fernanda Prado Quispe' });
      expect(enlace).toHaveAttribute('href', `/panel/alumnos/${ID_ALUMNO}#mensualidad`);
      enlace.focus();
      await usuario.keyboard('{Enter}');
      await waitFor(() => expect(screen.getByTestId('ruta')).toHaveTextContent(`/panel/alumnos/${ID_ALUMNO}`));
    },
  );

  it.each([
    [{ usadas: 4, tope: 4 }, 'Ya usó las 4 clases de su permiso.'],
    [{ usadas: 1, tope: 1 }, 'Ya usó la clase de su permiso.'],
    [{ usadas: 1, tope: 4 }, 'Se le quitó el permiso para asistir sin pago (había usado 1 de 4).'],
  ])('rojo con el permiso %o: «%s»', async (permisoSinPago, texto) => {
    await escanear(() => rechazo('MENSUALIDAD_NO_VIGENTE', { permisoSinPago }));
    expect(await screen.findByText(texto)).toBeInTheDocument();
  });

  it('rojo HORA_LLENA: dice por qué y no ofrece «Ver alumno»', async () => {
    await escanear(() => rechazo('HORA_LLENA', { claseDeHoy: { horaInicio: '18:00', horaFin: '19:00' } }));
    const tarjeta = await screen.findByRole('article', { name: 'Resultado: No puede ingresar' });
    expect(tarjeta).toHaveTextContent('La piscina ya está llena a esta hora.');
    expect(tarjeta).toHaveTextContent('su lugar no está apartado');
    expect(within(tarjeta).queryByRole('link')).not.toBeInTheDocument();
  });

  it('rojo sin clases: no ofrece «Ver alumno»', async () => {
    await escanear(() => rechazo('SIN_CLASES_RESTANTES', { clases: { usadas: 12, totales: 12, restantes: 0 } }));
    const tarjeta = await screen.findByRole('article', { name: 'Resultado: No puede ingresar' });
    expect(within(tarjeta).queryByRole('link')).not.toBeInTheDocument();
  });
});

const PENDIENTES = {
  alumnos: [
    {
      alumnoId: ID_ALUMNO,
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      nivel: 'BASICO',
      asistencias: [
        { id: id(11), fecha: '2027-02-01', horaInicio: '18:00' },
        { id: id(12), fecha: '2027-02-03', horaInicio: '18:00' },
      ],
      permiso: { tope: 4, usadas: 2 },
    },
    {
      alumnoId: ID_OTRO,
      nombres: 'Mario',
      apellidos: 'Rojas Díaz',
      nivel: 'INTERMEDIO',
      asistencias: [{ id: id(21), fecha: '2027-02-05', horaInicio: '07:00' }],
      permiso: null,
    },
  ],
  hayMas: false,
};
const RUTA_PENDIENTES = 'GET /api/asistencias/sin-pago';
const RUTA_AVISO = `POST /api/alumnos/${ID_ALUMNO}/asistencias-sin-pago/aviso`;

describe('«Asistencias sin pago»', () => {
  const pagina = () => mostrar('/panel/asistencias-sin-pago');

  it('lista a quién falta avisar, con fechas, horas, permiso y la ficha', async () => {
    servidor({ [RUTA_PENDIENTES]: () => ({ estado: 200, cuerpo: PENDIENTES }) });
    pagina();
    const tarjeta = await screen.findByRole('article', { name: 'Prado Quispe, Lucía Fernanda' });
    expect(tarjeta).toHaveTextContent('Lunes 1 de febrero de 2027 · clase de las 18:00');
    expect(tarjeta).toHaveTextContent('Miércoles 3 de febrero de 2027 · clase de las 18:00');
    expect(tarjeta).toHaveTextContent('Permiso de este mes: usó 2 de 4.');
    expect(within(tarjeta).getByRole('link', { name: 'Ver ficha de Lucía Fernanda Prado Quispe' })).toHaveAttribute(
      'href',
      `/panel/alumnos/${ID_ALUMNO}#mensualidad`,
    );
    const otra = screen.getByRole('article', { name: 'Rojas Díaz, Mario' });
    expect(otra).not.toHaveTextContent('Permiso');
    expect(screen.getByRole('link', { name: 'Asistencias sin pago' })).toHaveAttribute('aria-current', 'page');
  });

  it('«Ya avisé» manda exactamente lo que se veía, anuncia el resultado y le da el foco', async () => {
    let avisada = false;
    const api = servidor({
      // La segunda lectura trae una asistencia nueva: no estaba en pantalla y no se puede dar por avisada.
      [RUTA_PENDIENTES]: () => ({
        estado: 200,
        cuerpo: avisada
          ? {
              ...PENDIENTES,
              alumnos: [
                { ...PENDIENTES.alumnos[0], asistencias: [{ id: id(13), fecha: '2027-02-08', horaInicio: '18:00' }] },
              ],
            }
          : PENDIENTES,
      }),
      [RUTA_AVISO]: () => {
        avisada = true;
        return { estado: 200, cuerpo: { avisadas: 2 } };
      },
    });
    const usuario = userEvent.setup();
    pagina();
    const boton = await screen.findByRole('button', { name: 'Ya avisé a los padres de Lucía Fernanda Prado Quispe' });
    boton.focus();
    await usuario.keyboard('{Enter}');
    const estado = await screen.findByText('Marcaste como avisadas 2 asistencias de Lucía Fernanda Prado Quispe.');
    expect(estado).toHaveAttribute('role', 'status');
    expect(estado).toHaveFocus();
    expect(llamadas(api, RUTA_AVISO)).toEqual([{ asistenciaIds: [id(11), id(12)] }]);
    expect(await screen.findByText(/8 de febrero de 2027/)).toBeInTheDocument();
    expect(screen.queryByText(/1 de febrero de 2027/)).not.toBeInTheDocument();
  });

  it('un doble clic solo envía una vez', async () => {
    const api = servidor({
      [RUTA_PENDIENTES]: () => ({ estado: 200, cuerpo: PENDIENTES }),
      [RUTA_AVISO]: () => new Promise(() => undefined),
    });
    const usuario = userEvent.setup();
    pagina();
    await usuario.dblClick(
      await screen.findByRole('button', { name: 'Ya avisé a los padres de Lucía Fernanda Prado Quispe' }),
    );
    expect(llamadas(api, RUTA_AVISO)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Ya avisé a los padres de Lucía Fernanda Prado Quispe' })).toBeDisabled();
  });

  it('si falla, lo dice y la tarjeta sigue', async () => {
    servidor({
      [RUTA_PENDIENTES]: () => ({ estado: 200, cuerpo: PENDIENTES }),
      [RUTA_AVISO]: () => error('ERROR_INTERNO', 500),
    });
    const usuario = userEvent.setup();
    pagina();
    await usuario.click(
      await screen.findByRole('button', { name: 'Ya avisé a los padres de Lucía Fernanda Prado Quispe' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    expect(screen.getByRole('article', { name: 'Prado Quispe, Lucía Fernanda' })).toBeInTheDocument();
  });

  it('sin pendientes lo dice; con más de 200 avisa que hay más', async () => {
    servidor({ [RUTA_PENDIENTES]: () => ({ estado: 200, cuerpo: { alumnos: [], hayMas: false } }) });
    pagina();
    expect(await screen.findByText('No hay asistencias sin pago por avisar.')).toBeInTheDocument();
  });

  it('con `hayMas` dice que hay más', async () => {
    servidor({ [RUTA_PENDIENTES]: () => ({ estado: 200, cuerpo: { ...PENDIENTES, hayMas: true } }) });
    pagina();
    expect(await screen.findByText(/Se muestran los primeros 2\./)).toBeInTheDocument();
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('%s no la ve ni la pide', async (rol) => {
    const api = servidor({}, rol);
    pagina();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: 'Asistencias sin pago' })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_PENDIENTES)).toEqual([]);
  });
});
