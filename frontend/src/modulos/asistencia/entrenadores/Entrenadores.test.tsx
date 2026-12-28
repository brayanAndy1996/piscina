import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, rutaActual, sesionDe, simularApi } from '../../../pruebas-api';

// Spec 035a, criterio 22: el escáner reconoce el QR de un entrenador y la pestaña «Entrenadores» (el día, registrar a mano, reemplazo, anular y
// cambiar el QR). La API se simula; las reglas (ventana, titular, plazo) las prueba el backend.

const CONTENIDO = 'AQE1:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const MARIO = { id: 'a1111111-1111-4111-8111-111111111111', nombres: 'Mario', apellidos: 'Castro Vega' };
const PAULA = { id: 'a2222222-2222-4222-8222-222222222222', nombres: 'Paula', apellidos: 'Fuentes Ibarra' };
const C1 = { id: 'c1111111-1111-4111-8111-111111111111', nivel: 'BASICO', horaInicio: '18:00', horaFin: '19:00' };
const C2 = { id: 'c2222222-2222-4222-8222-222222222222', nivel: 'INTERMEDIO', horaInicio: '19:00', horaFin: '20:00' };
const ID_ASISTENCIA = 'b1111111-1111-4111-8111-111111111111';

function asistencia(extra: Record<string, unknown> = {}) {
  return {
    id: ID_ASISTENCIA,
    fecha: '2027-03-08',
    horaLlegada: '17:50',
    tipo: 'TITULAR',
    estadoLlegada: 'PUNTUAL',
    metodo: 'QR',
    ...extra,
  };
}

function resultado(extra: Record<string, unknown> = {}) {
  return {
    entrenador: MARIO,
    asistencia: asistencia(),
    clase: C1,
    continuaHasta: '20:00',
    repetida: false,
    ...extra,
  };
}

function rechazo(codigo: string, mensaje: string, detalles: Record<string, unknown> = {}) {
  return {
    estado: 409,
    cuerpo: {
      codigo,
      mensaje,
      detalles: {
        alerta: codigo === 'ENTRENADOR_INACTIVO' ? 'ROJA' : 'AMARILLA',
        entrenador: MARIO,
        clase: null,
        asistencia: null,
        reemplazadoPor: null,
        proxima: null,
        ...detalles,
      },
    },
  };
}

function dia(sesiones: unknown[], extra: Record<string, unknown> = {}) {
  return { fecha: '2027-03-08', sesiones, entrenadores: [MARIO, PAULA], ...extra };
}

function sesion(clase: typeof C1, titular: typeof MARIO, estado: string, registrada: unknown = null) {
  return { clase, titular, estado, asistencia: registrada };
}

const DIA = dia([sesion(C1, MARIO, 'REGISTRADA', { ...asistencia(), entrenador: MARIO }), sesion(C2, MARIO, 'FALTA')]);

const RUTA_DIA = 'GET /api/asistencias-entrenadores';
const RUTA_QR = 'POST /api/asistencias-entrenadores/qr';
const RUTA_MANUAL = 'POST /api/asistencias-entrenadores/manual';
const RUTA_ANULAR = `POST /api/asistencias-entrenadores/${ID_ASISTENCIA}/anulacion`;
const RUTA_CAMBIAR = `POST /api/asistencias-entrenadores/entrenadores/${MARIO.id}/qr`;

function servidor(rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('SECRETARIA') }),
    [RUTA_DIA]: () => ({ estado: 200, cuerpo: DIA }),
    ...rutas,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-08T23:30:00.000Z') }); // 18:30 en Lima
});

afterEach(() => {
  vi.useRealTimers();
});

async function leerConLectora(contenido: string) {
  const campo = await screen.findByRole('textbox', { name: 'Lectora de QR' });
  await userEvent.setup().type(campo, `${contenido}{Enter}`);
}

async function abrirPestana() {
  mostrar('/panel/asistencia');
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Entrenadores' }));
  return screen.findByRole('list', { name: 'Clases de entrenadores del día' });
}

describe('el escáner (criterio 22 a)', () => {
  it('un AQE1: va a la ruta de entrenadores, con su clave, y se ve en verde; la de alumnos no se toca', async () => {
    const api = servidor({ [RUTA_QR]: () => ({ estado: 201, cuerpo: resultado() }) });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const tarjeta = await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(tarjeta).toHaveAttribute('data-color', 'verde');
    for (const texto of [
      'Mario Castro Vega',
      'Entrenador',
      'Clase de 18:00 a 19:00 · Básico',
      'Puntual',
      'Llegó a las 17:50',
      'Vale hasta las 20:00',
    ]) {
      expect(within(tarjeta).getByText(texto)).toBeInTheDocument();
    }
    const cuerpos = llamadas(api, RUTA_QR) as { contenido: string; claveIdempotencia: string }[];
    expect(cuerpos).toHaveLength(1);
    expect(cuerpos[0]?.contenido).toBe(CONTENIDO);
    expect(cuerpos[0]?.claveIdempotencia).toMatch(UUID);
    expect(llamadas(api, 'POST /api/asistencias/qr')).toHaveLength(0);
    // El contenido no queda en la dirección, el almacenamiento ni la pantalla.
    expect(rutaActual()).toBe('/panel/asistencia');
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('AQE1');
    expect(document.body.innerHTML).not.toContain(CONTENIDO);
  });

  it('el QR de un alumno sigue yendo a la ruta de siempre', async () => {
    const api = servidor({ 'POST /api/asistencias/qr': () => error('QR_NO_RECONOCIDO', 404) });
    mostrar('/panel/asistencia');
    await leerConLectora('AQ1:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo');
    expect(await screen.findByRole('alert')).toHaveTextContent('ningún alumno');
    expect(llamadas(api, RUTA_QR)).toHaveLength(0);
  });

  it('un AQE1: que la API no reconoce lo dice como de entrenador', async () => {
    servidor({ [RUTA_QR]: () => error('QR_NO_RECONOCIDO', 404) });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    expect(await screen.findByRole('alert')).toHaveTextContent('ningún entrenador de esta academia');
  });

  it('la misma lectura dos veces seguidas marca una sola vez', async () => {
    const api = servidor({ [RUTA_QR]: () => ({ estado: 201, cuerpo: resultado() }) });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    await screen.findByRole('article');
    await leerConLectora(CONTENIDO);
    expect(await screen.findByText(/Ese QR se acaba de leer/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_QR)).toHaveLength(1);
  });

  it('un fallo de red se reintenta con la misma clave', async () => {
    let falla = true;
    const api = servidor({
      [RUTA_QR]: () => {
        if (falla) {
          falla = false;
          return { estado: 500, cuerpo: { codigo: 'ERROR_INTERNO', mensaje: 'x' } };
        }
        return { estado: 200, cuerpo: resultado({ repetida: true }) };
      },
    });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Esta llegada ya estaba registrada con el mismo intento.')).toBeInTheDocument();
    const claves = (llamadas(api, RUTA_QR) as { claveIdempotencia: string }[]).map((c) => c.claveIdempotencia);
    expect(claves).toHaveLength(2);
    expect(claves[0]).toBe(claves[1]);
  });

  it('un rechazo se ve en amarillo con el mensaje de la API y lo que ya estaba marcado', async () => {
    servidor({
      [RUTA_QR]: () =>
        rechazo('ASISTENCIA_YA_REGISTRADA', 'El entrenador ya registró su llegada.', {
          clase: C1,
          asistencia: asistencia(),
        }),
    });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const tarjeta = await screen.findByRole('article', { name: 'Resultado: Atención' });
    expect(tarjeta).toHaveAttribute('data-color', 'amarillo');
    expect(within(tarjeta).getByText('El entrenador ya registró su llegada.')).toBeInTheDocument();
    expect(within(tarjeta).getByText('Llegó a las 17:50')).toBeInTheDocument();
    expect(within(tarjeta).queryByRole('button', { name: 'Registrar reemplazo' })).not.toBeInTheDocument();
  });

  it('un entrenador inactivo se ve en rojo', async () => {
    servidor({ [RUTA_QR]: () => rechazo('ENTRENADOR_INACTIVO', 'El entrenador está inactivo.') });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    expect(await screen.findByRole('article', { name: 'Resultado: No se registró' })).toHaveAttribute(
      'data-color',
      'rojo',
    );
  });

  it('sin clase a esta hora ofrece «Registrar reemplazo»: elige la clase sin asistencia de otro y registra', async () => {
    const api = servidor({
      [RUTA_QR]: () => rechazo('SIN_CLASE_AHORA', 'No tiene una clase a esta hora.', { entrenador: PAULA }),
      [RUTA_DIA]: () => ({
        estado: 200,
        cuerpo: dia([
          sesion(C1, MARIO, 'REGISTRADA', { ...asistencia(), entrenador: MARIO }),
          sesion(C2, MARIO, 'PROGRAMADA'),
        ]),
      }),
      [RUTA_MANUAL]: () => ({
        estado: 201,
        cuerpo: resultado({
          entrenador: PAULA,
          asistencia: asistencia({ tipo: 'REEMPLAZO', estadoLlegada: null, metodo: 'MANUAL', horaLlegada: '18:30' }),
          clase: C2,
          continuaHasta: null,
        }),
      }),
    });
    const usuario = userEvent.setup();
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    await usuario.click(await screen.findByRole('button', { name: 'Registrar reemplazo' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar reemplazo' });
    // Solo la clase sin asistencia: queda elegida.
    const clase = await within(dialogo).findByRole('combobox', { name: 'Clase que cubre' });
    expect(within(clase).queryByRole('option', { name: /18:00/ })).not.toBeInTheDocument();
    expect(clase).toHaveValue(C2.id);
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), 'Mario no llegó');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar reemplazo' }));
    const tarjeta = await screen.findByRole('article', { name: 'Resultado: Reemplazo registrado' });
    expect(within(tarjeta).getByText('Paula Fuentes Ibarra')).toBeInTheDocument();
    expect(within(tarjeta).queryByText(/Vale hasta/)).not.toBeInTheDocument();
    const cuerpo = llamadas(api, RUTA_MANUAL)[0] as Record<string, unknown>;
    expect(cuerpo).toMatchObject({
      entrenadorId: PAULA.id,
      claseId: C2.id,
      fecha: '2027-03-08',
      reemplazo: true,
      motivo: 'Mario no llegó',
    });
    expect(cuerpo).not.toHaveProperty('horaLlegada');
  });
});

describe('la pestaña «Entrenadores» (criterio 22 b)', () => {
  it('muestra el día con su estado y las acciones de cada clase', async () => {
    servidor();
    const lista = await abrirPestana();
    const tarjetas = within(lista).getAllByRole('listitem');
    expect(tarjetas).toHaveLength(2);
    expect(tarjetas[0]).toHaveTextContent('Registrada');
    expect(tarjetas[0]).toHaveTextContent('Llegó a las 17:50, con su QR.');
    expect(within(tarjetas[0]!).getByRole('button', { name: /^Anular la asistencia de Mario/ })).toBeInTheDocument();
    expect(within(tarjetas[0]!).queryByRole('button', { name: /^Registrar/ })).not.toBeInTheDocument();
    expect(tarjetas[1]).toHaveTextContent('Falta');
    expect(within(tarjetas[1]!).getByRole('button', { name: /^Registrar llegada de Mario/ })).toBeInTheDocument();
    expect(within(tarjetas[1]!).getByRole('button', { name: /^Registrar reemplazo de Mario/ })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Entrenadores activos' })).toHaveTextContent('Paula Fuentes Ibarra');
  });

  it('una clase cerrada no ofrece registrar, y una seguida de hoy solo el reemplazo', async () => {
    servidor({
      [RUTA_DIA]: () => ({
        estado: 200,
        cuerpo: dia([sesion(C1, MARIO, 'CERRADA'), sesion(C2, MARIO, 'SEGUIDA')]),
      }),
    });
    const [cerrada, seguida] = within(await abrirPestana()).getAllByRole('listitem');
    expect(within(cerrada!).queryByRole('button')).not.toBeInTheDocument();
    expect(within(seguida!).queryByRole('button', { name: /^Registrar llegada/ })).not.toBeInTheDocument();
    expect(within(seguida!).getByRole('button', { name: /^Registrar reemplazo/ })).toBeInTheDocument();
  });

  it('otro día se pide con ?fecha=, y uno fuera de rango no se pide y lo dice', async () => {
    const api = servidor({
      'GET /api/asistencias-entrenadores?fecha=2027-03-01': () => ({
        estado: 200,
        cuerpo: dia([], { fecha: '2027-03-01' }),
      }),
    });
    await abrirPestana();
    const campo = screen.getByLabelText('Día');
    expect(campo).toHaveAttribute('min', '2027-02-01');
    expect(campo).toHaveAttribute('max', '2027-03-08');
    fireEvent.change(campo, { target: { value: '2027-03-01' } });
    expect(await screen.findByText('Ese día no hay clases con entrenador.')).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: '2027-01-05' } });
    expect(await screen.findByText('Elige un día de este mes o del anterior, hasta hoy.')).toBeInTheDocument();
    expect(llamadas(api, 'GET /api/asistencias-entrenadores?fecha=2027-01-05')).toHaveLength(0);
  });

  it('«Registrar llegada» pide la hora de una clase terminada, muestra el rechazo y no duplica con doble clic', async () => {
    const api = servidor({
      [RUTA_DIA]: () => ({ estado: 200, cuerpo: dia([sesion(C1, MARIO, 'SIN_MARCAR')]) }),
      // Tarda un poco: el segundo clic llega con el primero en camino.
      [RUTA_MANUAL]: () =>
        new Promise((resolver) =>
          setTimeout(
            () => resolver(rechazo('HORA_FUERA_DE_LA_CLASE', 'Escribe la hora en que llegó: desde 30 minutos antes.')),
            500,
          ),
        ),
    });
    vi.setSystemTime(new Date('2027-03-09T01:30:00.000Z')); // 20:30 en Lima
    const usuario = userEvent.setup();
    await usuario.click(within(await abrirPestana()).getByRole('button', { name: /^Registrar llegada/ }));
    const dialogo = screen.getByRole('dialog', { name: 'Registrar llegada' });
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), 'Olvidó el celular');
    const enviar = within(dialogo).getByRole('button', { name: 'Registrar llegada' });
    await usuario.click(enviar);
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Escribe a qué hora llegó.');
    expect(llamadas(api, RUTA_MANUAL)).toHaveLength(0);
    await usuario.type(within(dialogo).getByLabelText('Hora de llegada'), '17:55');
    await usuario.dblClick(enviar);
    expect(await within(dialogo).findByText(/desde 30 minutos antes/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_MANUAL)).toHaveLength(1);
    expect(llamadas(api, RUTA_MANUAL)[0]).toMatchObject({ horaLlegada: '17:55', reemplazo: false });
  });

  it('un reemplazo en una clase ofrece a los otros entrenadores y reintenta con la misma clave', async () => {
    let falla = true;
    const api = servidor({
      [RUTA_DIA]: () => ({ estado: 200, cuerpo: dia([sesion(C2, MARIO, 'SIN_MARCAR')]) }),
      [RUTA_MANUAL]: () => {
        if (falla) {
          falla = false;
          return { estado: 500, cuerpo: { codigo: 'ERROR_INTERNO', mensaje: 'x' } };
        }
        return {
          estado: 201,
          cuerpo: resultado({
            entrenador: PAULA,
            asistencia: asistencia({ tipo: 'REEMPLAZO', estadoLlegada: null, horaLlegada: '18:30' }),
            clase: C2,
            continuaHasta: null,
          }),
        };
      },
    });
    const usuario = userEvent.setup();
    await usuario.click(within(await abrirPestana()).getByRole('button', { name: /^Registrar reemplazo/ }));
    const dialogo = screen.getByRole('dialog', { name: 'Registrar reemplazo' });
    const quien = within(dialogo).getByRole('combobox', { name: 'Entrenador que cubre' });
    expect(within(quien).queryByRole('option', { name: 'Mario Castro Vega' })).not.toBeInTheDocument();
    await usuario.selectOptions(quien, PAULA.id);
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), 'Mario se sintió mal');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar reemplazo' }));
    expect(await within(dialogo).findByText(/No se pudo contactar al servidor/)).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('button', { name: 'Registrar reemplazo' }));
    expect(
      await screen.findByText('Reemplazo registrado: Paula Fuentes Ibarra llegó a las 18:30.'),
    ).toBeInTheDocument();
    const claves = (llamadas(api, RUTA_MANUAL) as { claveIdempotencia: string }[]).map((c) => c.claveIdempotencia);
    expect(claves).toHaveLength(2);
    expect(claves[0]).toBe(claves[1]);
  });

  it('«Anular» pide un motivo y vuelve a pedir el día', async () => {
    const api = servidor({
      [RUTA_ANULAR]: () => ({
        estado: 200,
        cuerpo: { asistencia: asistencia(), anuladaEn: '2027-03-08T23:31:00.000Z' },
      }),
    });
    const usuario = userEvent.setup();
    await usuario.click(within(await abrirPestana()).getByRole('button', { name: /^Anular la asistencia/ }));
    const dialogo = screen.getByRole('dialog', { name: 'Anular asistencia' });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Anular asistencia' }));
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('El motivo');
    expect(llamadas(api, RUTA_ANULAR)).toHaveLength(0);
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), 'Se leyó a otra persona');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Anular asistencia' }));
    expect(await screen.findByText('Se anuló la asistencia de Mario Castro Vega.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_ANULAR)).toEqual([{ motivo: 'Se leyó a otra persona' }]);
    await waitFor(() => expect(llamadas(api, RUTA_DIA).length).toBeGreaterThan(1));
  });

  it('«Cambiar su QR» envía motivo y clave, y Escape cierra sin enviar', async () => {
    const api = servidor({
      [RUTA_CAMBIAR]: () => ({ estado: 200, cuerpo: { generadoEn: '2027-03-08T23:31:00.000Z' } }),
    });
    const usuario = userEvent.setup();
    await abrirPestana();
    const boton = screen.getByRole('button', { name: 'Cambiar su QR de Mario Castro Vega' });
    await usuario.click(boton);
    await usuario.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_CAMBIAR)).toHaveLength(0);
    await usuario.click(boton);
    const dialogo = screen.getByRole('dialog', { name: 'Cambiar su QR' });
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), 'Compartió una foto');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar QR' }));
    expect(await screen.findByText('Se cambió el QR de Mario Castro Vega (08/03/2027 18:31).')).toBeInTheDocument();
    const cuerpo = llamadas(api, RUTA_CAMBIAR)[0] as { motivo: string; claveIdempotencia: string };
    expect(cuerpo.motivo).toBe('Compartió una foto');
    expect(cuerpo.claveIdempotencia).toMatch(UUID);
  });
});

describe('un QR escrito por la lectora en el motivo (criterio 3, R2-9)', () => {
  const MENSAJE = 'El motivo no puede llevar el código de un QR. Escribe con tus palabras lo que pasó.';

  it.each<[string, () => Promise<void>, string, string, string]>([
    [
      'al registrar a mano',
      async () => {
        await userEvent.setup().click(within(await abrirPestana()).getByRole('button', { name: /^Registrar llegada/ }));
      },
      'Registrar llegada',
      'Registrar llegada',
      RUTA_MANUAL,
    ],
    [
      'al anular',
      async () => {
        await userEvent
          .setup()
          .click(within(await abrirPestana()).getByRole('button', { name: /^Anular la asistencia/ }));
      },
      'Anular asistencia',
      'Anular asistencia',
      RUTA_ANULAR,
    ],
    [
      'al cambiar el QR',
      async () => {
        await abrirPestana();
        await userEvent.setup().click(screen.getByRole('button', { name: 'Cambiar su QR de Mario Castro Vega' }));
      },
      'Cambiar su QR',
      'Cambiar QR',
      RUTA_CAMBIAR,
    ],
  ])('%s: lo dice junto al motivo, borra el campo y no envía nada', async (_operacion, abrir, titulo, boton, ruta) => {
    const api = servidor();
    const usuario = userEvent.setup();
    await abrir();
    const dialogo = screen.getByRole('dialog', { name: titulo });
    const motivo = within(dialogo).getByRole('textbox', { name: 'Motivo' });
    // En cualquier parte y sin distinguir mayúsculas; el Enter de la lectora queda como salto de línea.
    await usuario.type(motivo, `Leyó ${CONTENIDO.toLowerCase()}{Enter}`);

    await usuario.click(within(dialogo).getByRole('button', { name: boton }));

    expect(motivo).toHaveValue('');
    expect(motivo).toHaveAccessibleDescription(expect.stringContaining(MENSAJE));
    expect(document.body.innerHTML.toUpperCase()).not.toContain(CONTENIDO.toUpperCase());
    expect(llamadas(api, ruta)).toHaveLength(0);
  });
});
