import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorDeApi } from '../../api/cliente';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { ResultadoAsistencia } from '../asistencia/ResultadoAsistencia';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';
import { errorDeCampoDeHabilitar, mensajeDeAnular, mensajeDeHabilitar } from './mensajes';

// Spec 018a, criterio 15, con lo que cambia la 045b (criterios 25, 27 y 33): la sección «Clases recuperables» de la ficha (con «Pasar clases de <mes>» y «Anular» para el administrador y la secretaria), «Recuperables: 2, vencen
// el 15/11» en el escaneo y la sección del panel del alumno. La API se simula; qué se puede habilitar, el estado y los disponibles los decide ella.

const ID_HABILITACION = 'f1111111-1111-4111-8111-111111111111';
const ID_OTRA = 'f2222222-2222-4222-8222-222222222222';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// 24/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-24T15:00:00.000Z');

const RUTA_CARNET = `GET /api/alumnos/${ID_ALUMNO}/carnet`;
const RUTA_LISTA = `GET /api/alumnos/${ID_ALUMNO}/clases-recuperables`;
const RUTA_HABILITAR = `POST /api/alumnos/${ID_ALUMNO}/clases-recuperables`;
const RUTA_ANULAR = `POST /api/clases-recuperables/${ID_HABILITACION}/anulacion`;
const RUTA_MI_PANEL = 'GET /api/mi-panel/clases-recuperables';

const MES_ANTERIOR = {
  mes: '2026-10',
  estado: 'FINALIZADA',
  clasesTotales: 12,
  clasesUsadas: 8,
  noUsadas: 4,
  habilitable: true,
};

function habilitacion(extra: Record<string, unknown> = {}) {
  return {
    id: ID_HABILITACION,
    mesOrigen: '2026-10',
    cantidad: 2,
    usadas: 0,
    disponibles: 2,
    fechaLimite: '2026-12-15',
    motivo: 'Estuvo enfermo todo el mes',
    estadoVisible: 'VIGENTE',
    autorizadoPor: { nombres: 'Rosa', apellidos: 'Quispe Mamani' },
    autorizadoEn: '2026-11-24T14:00:00.000Z',
    anulacion: null,
    ...extra,
  };
}

function lista(claseRecuperables: unknown[], mesAnterior: unknown = MES_ANTERIOR) {
  return { hoy: '2026-11-24', mesAnterior, claseRecuperables };
}

function servidor(rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO', rutas: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista([habilitacion()]) }),
    // Spec 018b: cada habilitación pide sus agendadas (su contenido lo prueba `Agenda.test.tsx`); aquí no tiene ninguna.
    [`GET /api/clases-recuperables/${ID_HABILITACION}`]: () => ({
      estado: 200,
      cuerpo: { claseRecuperable: { ...habilitacion(), agendadas: [] } },
    }),
    [`GET /api/clases-recuperables/${ID_OTRA}`]: () => ({
      estado: 200,
      cuerpo: { claseRecuperable: { ...habilitacion({ id: ID_OTRA }), agendadas: [] } },
    }),
    ...rutas,
  });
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

async function abrirFicha(
  rol: 'ADMIN' | 'SECRETARIA' = 'ADMIN',
  rutas: Record<string, Manejador> = {},
  respuesta: unknown = lista([habilitacion()]),
) {
  const api = servidor(rol, { [RUTA_LISTA]: () => ({ estado: 200, cuerpo: respuesta }), ...rutas });
  mostrar(`/panel/alumnos/${ID_ALUMNO}`);
  const usuario = userEvent.setup();
  const seccion = within(await screen.findByRole('region', { name: 'Clases recuperables' }));
  await seccion.findByText(/Mes anterior|No tuvo una mensualidad/);
  return { api, usuario, seccion };
}

describe('la sección «Clases recuperables» de la ficha (criterio 15)', () => {
  it('dice el mes anterior con sus no usadas y cada habilitación con su estado, sus disponibles y su fecha límite', async () => {
    const { seccion } = await abrirFicha(
      'ADMIN',
      {},
      lista([
        habilitacion(),
        habilitacion({
          id: ID_OTRA,
          mesOrigen: '2026-09',
          cantidad: 3,
          usadas: 3,
          disponibles: 0,
          fechaLimite: '2026-10-31',
          estadoVisible: 'AGOTADA',
          motivo: 'Viaje',
        }),
      ]),
    );
    expect(seccion.getByText(/usó 8 de 12 clases · no usó 4/)).toBeInTheDocument();
    const elementos = seccion.getAllByTestId('clase-recuperable');
    expect(elementos).toHaveLength(2);
    expect(elementos[0]).toHaveTextContent('2 clases de octubre de 2026');
    expect(elementos[0]).toHaveTextContent('Vigente');
    expect(elementos[0]).toHaveTextContent('Usadas: 0 · Disponibles: 2');
    expect(elementos[0]).toHaveTextContent('Vence el 15/12/2026');
    expect(elementos[0]).toHaveTextContent('Motivo: Estuvo enfermo todo el mes');
    expect(elementos[0]).toHaveTextContent('Autorizó Rosa Quispe Mamani el 24/11/2026 09:00');
    expect(elementos[1]).toHaveTextContent('3 clases de septiembre de 2026');
    expect(elementos[1]).toHaveTextContent('Agotada');
    expect(elementos[1]).toHaveAttribute('data-estado', 'AGOTADA');
  });

  it('una vencida dice «Venció el» y una anulada dice cuándo y por qué', async () => {
    const { seccion } = await abrirFicha(
      'ADMIN',
      {},
      lista([
        habilitacion({ estadoVisible: 'VENCIDA', disponibles: 0, fechaLimite: '2026-11-15' }),
        habilitacion({
          id: ID_OTRA,
          estadoVisible: 'ANULADA',
          disponibles: 0,
          anulacion: { en: '2026-11-24T14:30:00.000Z', motivo: 'Se habilitó por error' },
        }),
      ]),
    );
    const elementos = seccion.getAllByTestId('clase-recuperable');
    expect(elementos[0]).toHaveTextContent('Vencida');
    expect(elementos[0]).toHaveTextContent('Venció el 15/11/2026');
    expect(elementos[1]).toHaveTextContent('Anulada');
    expect(elementos[1]).toHaveTextContent(
      'Anulada el 24/11/2026 09:30. Motivo de la anulación: Se habilitó por error',
    );
    // Una anulada ya no se anula.
    expect(within(elementos[1] as HTMLElement).queryByRole('button')).not.toBeInTheDocument();
  });

  it('sin habilitaciones lo dice, y sin mensualidad del mes anterior también', async () => {
    const { seccion } = await abrirFicha('ADMIN', {}, lista([], null));
    expect(seccion.getByText('No tuvo una mensualidad el mes anterior.')).toBeInTheDocument();
    expect(seccion.getByText('Todavía no hay clases recuperables habilitadas.')).toBeInTheDocument();
    expect(seccion.queryByRole('button', { name: /^Pasar clases/ })).not.toBeInTheDocument();
  });

  it('la secretaria también ve «Pasar clases de <mes>» y «Anular» (045b, criterio 25)', async () => {
    const { seccion } = await abrirFicha('SECRETARIA');
    expect(seccion.getAllByTestId('clase-recuperable')).toHaveLength(1);
    expect(seccion.getByRole('button', { name: 'Pasar clases de octubre' })).toBeInTheDocument();
    expect(seccion.getByRole('button', { name: /^Anular/ })).toBeInTheDocument();
  });

  it('«Pasar clases» solo sale si la API dice que se puede', async () => {
    const { seccion } = await abrirFicha('ADMIN', {}, lista([], { ...MES_ANTERIOR, habilitable: false }));
    expect(seccion.queryByRole('button', { name: /^Pasar clases/ })).not.toBeInTheDocument();
  });

  it('el entrenador y el alumno no tienen la sección (ni piden los datos)', async () => {
    const api = servidor('ENTRENADOR');
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    await screen.findByText(/no tienes permiso para ver esta página/i);
    expect(screen.queryByRole('region', { name: 'Clases recuperables' })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_LISTA)).toHaveLength(0);
  });

  it('un error de carga lo dice y ofrece volver a intentar', async () => {
    servidor('ADMIN', { [RUTA_LISTA]: () => error('ERROR_INTERNO', 500) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = within(await screen.findByRole('region', { name: 'Clases recuperables' }));
    expect(await seccion.findByRole('alert')).toBeInTheDocument();
    expect(seccion.getByRole('button', { name: 'Volver a intentar' })).toBeInTheDocument();
  });
});

describe('«Pasar clases de <mes>» (criterio 15 de 018a y 33 de 045b)', () => {
  async function abrirDialogo(rutas: Record<string, Manejador> = {}) {
    const abierta = await abrirFicha('ADMIN', rutas, lista([]));
    await abierta.usuario.click(abierta.seccion.getByRole('button', { name: 'Pasar clases de octubre' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Pasar clases de octubre' }));
    return { ...abierta, dialogo };
  }

  it('abre con todas las no usadas y el último día del mes ya puestos, y avisa que la familia verá el motivo', async () => {
    const { dialogo } = await abrirDialogo();
    const cantidad = dialogo.getByLabelText('Cantidad de clases');
    expect(cantidad).toHaveValue(4);
    expect(cantidad).toHaveAttribute('max', '4');
    const fecha = dialogo.getByLabelText('Fecha límite');
    expect(fecha).toHaveAttribute('min', '2026-11-24');
    expect(fecha).toHaveAttribute('max', '2026-11-30');
    expect(fecha).toHaveValue('2026-11-30');
    expect(dialogo.getByText(/La familia verá este motivo/)).toBeInTheDocument();
  });

  it('con todo vacío avisa en cada campo y no envía nada', async () => {
    const { api, usuario, dialogo } = await abrirDialogo();
    await usuario.clear(dialogo.getByLabelText('Cantidad de clases'));
    fireEvent.change(dialogo.getByLabelText('Fecha límite'), { target: { value: '' } });
    await usuario.click(dialogo.getByRole('button', { name: 'Pasar clases' }));
    expect(await dialogo.findByText('Escribe cuántas clases pasas.')).toBeInTheDocument();
    expect(dialogo.getByText('Elige la fecha límite.')).toBeInTheDocument();
    expect(dialogo.getByText('Escribe el motivo (de 3 a 200 caracteres).')).toBeInTheDocument();
    expect(llamadas(api, RUTA_HABILITAR)).toHaveLength(0);
  });

  it('no deja pedir más que las no usadas', async () => {
    const { api, usuario, dialogo } = await abrirDialogo();
    await usuario.clear(dialogo.getByLabelText('Cantidad de clases'));
    await usuario.type(dialogo.getByLabelText('Cantidad de clases'), '5');
    fireEvent.change(dialogo.getByLabelText('Fecha límite'), { target: { value: '2026-11-30' } });
    await usuario.type(dialogo.getByLabelText('Motivo'), 'Estuvo enfermo');
    await usuario.click(dialogo.getByRole('button', { name: 'Pasar clases' }));
    expect(await dialogo.findByText(/Solo puedes pasar hasta 4 clases/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_HABILITAR)).toHaveLength(0);
  });

  it('envía cantidad, fecha límite, motivo y una clave; al terminar dice lo que hizo y vuelve a pedir la lista', async () => {
    let creada = false;
    const { api, usuario, seccion, dialogo } = await abrirDialogo({
      [RUTA_HABILITAR]: () => {
        creada = true;
        return { estado: 201, cuerpo: { claseRecuperable: habilitacion({ cantidad: 3, disponibles: 3 }) } };
      },
      [RUTA_LISTA]: () => ({
        estado: 200,
        cuerpo: creada
          ? lista([habilitacion({ cantidad: 3, disponibles: 3 })], { ...MES_ANTERIOR, habilitable: false })
          : lista([]),
      }),
    });
    await usuario.clear(dialogo.getByLabelText('Cantidad de clases'));
    await usuario.type(dialogo.getByLabelText('Cantidad de clases'), '3');
    fireEvent.change(dialogo.getByLabelText('Fecha límite'), { target: { value: '2026-11-30' } });
    await usuario.type(dialogo.getByLabelText('Motivo'), '  Estuvo enfermo todo el mes ');
    await usuario.click(dialogo.getByRole('button', { name: 'Pasar clases' }));

    expect(await seccion.findByRole('status')).toHaveTextContent(
      'Se habilitaron 3 clases recuperables, hasta el 15/12/2026.',
    );
    const enviados = llamadas(api, RUTA_HABILITAR) as { claveIdempotencia: string }[];
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toEqual({
      claveIdempotencia: expect.stringMatching(UUID) as unknown,
      cantidad: 3,
      fechaLimite: '2026-11-30',
      motivo: 'Estuvo enfermo todo el mes',
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await seccion.findByTestId('clase-recuperable')).toHaveTextContent('3 clases de octubre de 2026');
    // Ya está habilitado: la API dice que no se puede otra vez y el botón desaparece.
    await waitFor(() =>
      expect(seccion.queryByRole('button', { name: 'Pasar clases de octubre' })).not.toBeInTheDocument(),
    );
  });

  it('con una sola clase lo dice en singular', async () => {
    const { usuario, seccion, dialogo } = await abrirDialogo({
      [RUTA_HABILITAR]: () => ({ estado: 201, cuerpo: { claseRecuperable: habilitacion({ cantidad: 1 }) } }),
    });
    await usuario.type(dialogo.getByLabelText('Motivo'), 'Estuvo enfermo');
    await usuario.click(dialogo.getByRole('button', { name: 'Pasar clases' }));
    expect(await seccion.findByRole('status')).toHaveTextContent('Se habilitó 1 clase recuperable, hasta el');
  });

  it('un doble clic envía una sola petición', async () => {
    const { api, usuario, dialogo } = await abrirDialogo({
      [RUTA_HABILITAR]: () => ({ estado: 201, cuerpo: { claseRecuperable: habilitacion() } }),
    });
    fireEvent.change(dialogo.getByLabelText('Fecha límite'), { target: { value: '2026-11-30' } });
    await usuario.type(dialogo.getByLabelText('Motivo'), 'Estuvo enfermo');
    await usuario.dblClick(dialogo.getByRole('button', { name: 'Pasar clases' }));
    await screen.findByText(/Se habilitaron/);
    expect(llamadas(api, RUTA_HABILITAR)).toHaveLength(1);
  });

  it('el reintento tras un corte del servidor usa la misma clave', async () => {
    let intentos = 0;
    const { api, usuario, dialogo } = await abrirDialogo({
      [RUTA_HABILITAR]: () => {
        intentos += 1;
        return intentos === 1
          ? error('ERROR_INTERNO', 500)
          : { estado: 200, cuerpo: { claseRecuperable: habilitacion() } };
      },
    });
    fireEvent.change(dialogo.getByLabelText('Fecha límite'), { target: { value: '2026-11-30' } });
    await usuario.type(dialogo.getByLabelText('Motivo'), 'Estuvo enfermo');
    await usuario.click(dialogo.getByRole('button', { name: 'Pasar clases' }));
    expect(await dialogo.findByRole('alert')).toBeInTheDocument();
    await usuario.click(dialogo.getByRole('button', { name: 'Pasar clases' }));
    await screen.findByText(/Se habilitaron/);
    const enviados = llamadas(api, RUTA_HABILITAR) as { claveIdempotencia: string }[];
    expect(enviados).toHaveLength(2);
    expect(enviados[1]?.claveIdempotencia).toBe(enviados[0]?.claveIdempotencia);
  });

  it('un 409 de cantidad o de fecha límite se muestra junto a su campo', async () => {
    const { usuario, dialogo } = await abrirDialogo({
      [RUTA_HABILITAR]: () => error('FECHA_LIMITE_NO_PERMITIDA', 409, { desde: '2026-11-24', hasta: '2026-12-31' }),
    });
    fireEvent.change(dialogo.getByLabelText('Fecha límite'), { target: { value: '2027-01-01' } });
    await usuario.type(dialogo.getByLabelText('Motivo'), 'Estuvo enfermo');
    await usuario.click(dialogo.getByRole('button', { name: 'Pasar clases' }));
    expect(
      await dialogo.findByText('La fecha límite debe estar entre el 24/11/2026 y el 31/12/2026.'),
    ).toBeInTheDocument();
    // Es del campo: no hay otro aviso general y el diálogo sigue abierto para corregir.
    expect(dialogo.getAllByRole('alert')).toHaveLength(1);
    expect(dialogo.getByRole('button', { name: 'Pasar clases' })).toBeEnabled();
  });

  it('un 409 que cambia lo que se veía lo dice y deja solo cerrar', async () => {
    const { usuario, dialogo } = await abrirDialogo({
      [RUTA_HABILITAR]: () => error('YA_HABILITADAS', 409, { claseRecuperable: habilitacion() }),
    });
    fireEvent.change(dialogo.getByLabelText('Fecha límite'), { target: { value: '2026-11-30' } });
    await usuario.type(dialogo.getByLabelText('Motivo'), 'Estuvo enfermo');
    await usuario.click(dialogo.getByRole('button', { name: 'Pasar clases' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent('ya están habilitadas');
    expect(dialogo.getByRole('button', { name: 'Pasar clases' })).toBeDisabled();
    expect(dialogo.getByRole('button', { name: 'Cerrar' })).toBeEnabled();
  });
});

describe('«Anular» (criterio 15)', () => {
  it('pide el motivo, anula y vuelve a pedir la lista', async () => {
    let anulada = false;
    const { api, usuario, seccion } = await abrirFicha('ADMIN', {
      [RUTA_ANULAR]: () => {
        anulada = true;
        return {
          estado: 200,
          cuerpo: {
            claseRecuperable: habilitacion({
              estadoVisible: 'ANULADA',
              disponibles: 0,
              anulacion: { en: '2026-11-24T15:00:00.000Z', motivo: 'Se habilitó por error' },
            }),
          },
        };
      },
      [RUTA_LISTA]: () => ({
        estado: 200,
        cuerpo: anulada
          ? lista([
              habilitacion({
                estadoVisible: 'ANULADA',
                disponibles: 0,
                anulacion: { en: '2026-11-24T15:00:00.000Z', motivo: 'Se habilitó por error' },
              }),
            ])
          : lista([habilitacion()]),
      }),
    });
    await usuario.click(seccion.getByRole('button', { name: 'Anular las clases recuperables de octubre de 2026' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Anular clases recuperables' }));
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar anulación' }));
    expect(await dialogo.findByRole('alert')).toBeInTheDocument();
    expect(llamadas(api, RUTA_ANULAR)).toHaveLength(0);

    await usuario.type(dialogo.getByLabelText('Motivo de la anulación'), 'Se habilitó por error');
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar anulación' }));
    expect(await seccion.findByRole('status')).toHaveTextContent(
      'Se anularon las 2 clases recuperables de octubre de 2026.',
    );
    expect(llamadas(api, RUTA_ANULAR)).toEqual([{ motivo: 'Se habilitó por error' }]);
    expect(await seccion.findByText(/Motivo de la anulación: Se habilitó por error/)).toBeInTheDocument();
    expect(seccion.queryByRole('button', { name: /^Anular/ })).not.toBeInTheDocument();
  });

  it('con clases usadas la API la rechaza y el diálogo lo dice sin salida', async () => {
    const { usuario, seccion } = await abrirFicha('ADMIN', {
      [RUTA_ANULAR]: () => error('RECUPERABLES_CON_USO', 409),
    });
    await usuario.click(seccion.getByRole('button', { name: /^Anular/ }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Anular clases recuperables' }));
    await usuario.type(dialogo.getByLabelText('Motivo de la anulación'), 'Se habilitó por error');
    await usuario.click(dialogo.getByRole('button', { name: 'Confirmar anulación' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent('ya tiene clases usadas o agendadas');
    expect(dialogo.getByRole('button', { name: 'Confirmar anulación' })).toBeDisabled();
  });
});

describe('los mensajes de error (criterios 5 a 8)', () => {
  const sinClases = (motivo: string) =>
    new ErrorDeApi(409, { codigo: 'SIN_CLASES_NO_USADAS', mensaje: 'x', detalles: { motivo } });
  const conCodigo = (estado: number, codigo: string, detalles?: unknown) =>
    new ErrorDeApi(estado, { codigo, mensaje: `Mensaje de ${codigo}`, ...(detalles ? { detalles } : {}) });

  it('dicen cada código en español claro', () => {
    expect(mensajeDeHabilitar(conCodigo(409, 'ALUMNO_INACTIVO'))).toMatch(/inactivo/);
    expect(mensajeDeHabilitar(sinClases('SIN_MATRICULA'))).toMatch(/no tuvo una mensualidad/);
    expect(mensajeDeHabilitar(sinClases('MES_NO_CERRADO'))).toMatch(/todavía no se cerró/);
    expect(mensajeDeHabilitar(sinClases('TODAS_USADAS'))).toMatch(/usó todas/);
    expect(mensajeDeHabilitar(conCodigo(409, 'YA_HABILITADAS'))).toMatch(/ya están habilitadas/);
    expect(mensajeDeHabilitar(conCodigo(409, 'CLAVE_YA_USADA'))).toMatch(/otros datos/);
    expect(mensajeDeHabilitar(conCodigo(404, 'NO_ENCONTRADO'))).toMatch(/no existe o no es de tu academia/);
    expect(mensajeDeAnular(conCodigo(409, 'RECUPERABLES_CON_USO'))).toMatch(/clases usadas o agendadas/);
    expect(mensajeDeAnular(conCodigo(404, 'NO_ENCONTRADO'))).toMatch(/ya no existe/);
  });

  it('la cantidad y la fecha se dicen con los números de la API', () => {
    expect(errorDeCampoDeHabilitar(conCodigo(409, 'CANTIDAD_MAYOR_QUE_NO_USADAS', { noUsadas: 1 }))).toEqual({
      campo: 'cantidad',
      mensaje: 'Solo puedes pasar hasta 1 clase: son las que el alumno no usó el mes anterior.',
    });
    expect(errorDeCampoDeHabilitar(conCodigo(409, 'OTRO'))).toBeNull();
  });
});

describe('«Recuperables: …» en el escaneo (criterio 15)', () => {
  const ALUMNO = {
    id: ID_ALUMNO,
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    nivel: 'INTERMEDIO',
    foto: null,
  };
  const RESULTADO = {
    asistencia: { horaLlegada: '18:05', estadoLlegada: 'PUNTUAL' },
    alumno: ALUMNO,
    clase: { diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
    clases: { usadas: 4, totales: 12, restantes: 8 },
    repetida: false,
  };

  it('el resultado lo dice con los disponibles y el día y mes de vencimiento', () => {
    render(
      <ResultadoAsistencia
        respuesta={
          {
            tipo: 'REGISTRADA',
            resultado: { ...RESULTADO, recuperables: { disponibles: 2, vencenEl: '2026-11-15' } },
          } as never
        }
      />,
    );
    expect(screen.getByText('Recuperables: 2, vencen el 15/11')).toBeInTheDocument();
  });

  it('el rechazo también lo dice', () => {
    render(
      <ResultadoAsistencia
        respuesta={
          {
            tipo: 'RECHAZADA',
            codigo: 'MENSUALIDAD_NO_VIGENTE',
            horaLocal: '18:05',
            rechazo: {
              alerta: 'ROJA',
              alumno: ALUMNO,
              claseDeHoy: null,
              asistenciaDeHoy: null,
              clases: null,
              recuperables: { disponibles: 1, vencenEl: '2027-01-05' },
            },
          } as never
        }
      />,
    );
    expect(screen.getByText('Recuperables: 1, vencen el 5/1')).toBeInTheDocument();
  });

  it('sin recuperables no dice nada', () => {
    render(<ResultadoAsistencia respuesta={{ tipo: 'REGISTRADA', resultado: RESULTADO } as never} />);
    expect(screen.queryByText(/Recuperables/)).not.toBeInTheDocument();
  });
});

describe('«Clases recuperables» en el panel del alumno (criterio 15)', () => {
  const miHabilitacion = (extra: Record<string, unknown> = {}) => ({
    mesOrigen: '2026-10',
    cantidad: 2,
    usadas: 0,
    disponibles: 2,
    fechaLimite: '2026-12-15',
    motivo: 'Estuvo enfermo todo el mes',
    estadoVisible: 'VIGENTE',
    ...extra,
  });

  // El resumen del panel no es lo que se prueba aquí: solo hace falta que responda para que se muestren las secciones.
  const RESUMEN = {
    hoy: '2026-11-24',
    mesEnCurso: '2026-11',
    alumno: {
      nombres: 'Lucía Fernanda',
      apellidos: 'Prado Quispe',
      dni: '45678912',
      nivel: 'BASICO',
      edad: 11,
      estado: 'ALUMNO_ACTIVO',
    },
    mensualidad: { estado: null, actual: null, siguiente: null, pagadoHasta: null, proximoInicio: null },
    mesesDeAsistencia: ['2026-11'],
  };

  function panel(rutas: Record<string, Manejador>) {
    return simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ALUMNO') }),
      'GET /api/mi-panel': () => ({ estado: 200, cuerpo: RESUMEN }),
      ...rutas,
    });
  }

  it('lista las habilitaciones con lo que le queda y hasta cuándo, sin botones', async () => {
    panel({
      [RUTA_MI_PANEL]: () => ({
        estado: 200,
        cuerpo: {
          hoy: '2026-11-24',
          claseRecuperables: [
            miHabilitacion(),
            miHabilitacion({
              mesOrigen: '2026-09',
              cantidad: 3,
              usadas: 3,
              disponibles: 0,
              estadoVisible: 'AGOTADA',
              fechaLimite: '2026-12-20',
            }),
            miHabilitacion({
              mesOrigen: '2026-08',
              cantidad: 1,
              disponibles: 0,
              estadoVisible: 'VENCIDA',
              fechaLimite: '2026-11-10',
            }),
          ],
        },
      }),
    });
    mostrar('/panel');
    const seccion = within(await screen.findByRole('region', { name: 'Clases recuperables' }));
    const elementos = seccion.getAllByTestId('mi-clase-recuperable');
    expect(elementos).toHaveLength(3);
    expect(elementos[0]).toHaveTextContent('2 clases de octubre de 2026');
    expect(elementos[0]).toHaveTextContent('Vigente');
    expect(elementos[0]).toHaveTextContent('Usadas: 0 · Te quedan: 2');
    expect(elementos[0]).toHaveTextContent('Vence el 15/12/2026');
    expect(elementos[0]).toHaveTextContent('Motivo: Estuvo enfermo todo el mes');
    expect(elementos[1]).toHaveTextContent('Agotada');
    expect(elementos[2]).toHaveTextContent('Vencida');
    expect(elementos[2]).toHaveTextContent('Venció el 10/11/2026');
    expect(seccion.queryByRole('button')).not.toBeInTheDocument();
    expect(seccion.queryByText(/Autorizó/)).not.toBeInTheDocument();
  });

  it('sin habilitaciones no muestra la sección', async () => {
    const api = panel({
      [RUTA_MI_PANEL]: () => ({ estado: 200, cuerpo: { hoy: '2026-11-24', claseRecuperables: [] } }),
    });
    mostrar('/panel');
    await waitFor(() => expect(llamadas(api, RUTA_MI_PANEL)).toHaveLength(1));
    expect(screen.queryByRole('region', { name: 'Clases recuperables' })).not.toBeInTheDocument();
  });

  it('un error de carga lo dice y ofrece volver a intentar', async () => {
    panel({ [RUTA_MI_PANEL]: () => error('ERROR_INTERNO', 500) });
    mostrar('/panel');
    const seccion = within(await screen.findByRole('region', { name: 'Clases recuperables' }));
    expect(await seccion.findByRole('alert')).toHaveTextContent('No pudimos cargar tus clases recuperables.');
    expect(seccion.getByRole('button', { name: 'Volver a intentar' })).toBeInTheDocument();
  });
});
