import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { error, llamadas, mostrar, simularApi, sesionDe } from '../../../pruebas-api';
import { ListaDeAsistencia } from '../ListaDeAsistencia';
import { MarcaFueraDeHorario } from './MarcaFueraDeHorario';

// Spec 020, criterios 29 a 34: el botón «Autorizar», el diálogo con las clases en curso, los avisos, el envío con sus errores, la marca en la
// tarjeta verde y la insignia de la lista. La API se simula; las reglas, el cupo y la auditoría las prueba el backend.

const CONTENIDO = 'AQ1:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ID_ALUMNO = 'a1b2c3d4-0000-4000-8000-000000000001';
const CLASE_A = 'c1b2c3d4-0000-4000-8000-00000000000a';
const CLASE_B = 'c1b2c3d4-0000-4000-8000-00000000000b';
const CLASE_C = 'c1b2c3d4-0000-4000-8000-00000000000c';
const RUTA_CLASES = `GET /api/asistencias/fuera-de-horario/clases?alumnoId=${ID_ALUMNO}`;
const RUTA_AUTORIZAR = 'POST /api/asistencias/fuera-de-horario';
const MOTIVO = 'Vino a otra hora por una cita médica';

const ALUMNO = { id: ID_ALUMNO, nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe', nivel: 'INTERMEDIO', foto: null };

function rechazo(codigo: string, alerta: 'ROJA' | 'AMARILLA', detalles: Record<string, unknown> = {}) {
  return error(codigo, 409, {
    alerta,
    alumno: ALUMNO,
    claseDeHoy: null,
    asistenciaDeHoy: null,
    clases: null,
    ...detalles,
  });
}

function fueraDeHorario() {
  return rechazo('FUERA_DE_HORARIO', 'AMARILLA', { claseDeHoy: { horaInicio: '18:00', horaFin: '19:00' } });
}

function clasesEnCurso(extra: Record<string, unknown> = {}) {
  return {
    hoy: '2026-12-14',
    alumno: { nivel: 'INTERMEDIO' },
    claseNormalPendiente: null,
    clases: [
      {
        id: CLASE_A,
        nivel: 'INTERMEDIO',
        horaInicio: '19:00',
        horaFin: '20:00',
        entrenador: { nombres: 'Marco', apellidos: 'Rojas' },
        cuposLibres: 3,
        nivelDistinto: false,
      },
      {
        id: CLASE_B,
        nivel: 'BASICO',
        horaInicio: '19:00',
        horaFin: '20:00',
        entrenador: { nombres: 'Ana', apellidos: 'Cruz' },
        cuposLibres: 1,
        nivelDistinto: true,
      },
      {
        id: CLASE_C,
        nivel: 'AVANZADO',
        horaInicio: '19:30',
        horaFin: '20:30',
        entrenador: { nombres: 'Luis', apellidos: 'Vega' },
        cuposLibres: 0,
        nivelDistinto: true,
      },
    ],
    ...extra,
  };
}

function autorizada(extra: { nivelDistinto?: boolean; repetida?: boolean } = {}) {
  return {
    asistencia: {
      id: 'b1b2c3d4-0000-4000-8000-000000000002',
      fecha: '2026-12-14',
      horaLlegada: '19:05',
      llegadaEn: '2026-12-15T00:05:00.000Z',
      estadoLlegada: 'PUNTUAL',
      metodo: 'QR',
      registroPosterior: false,
    },
    alumno: ALUMNO,
    clase: { id: CLASE_B, nivel: 'BASICO', diaSemana: 1, horaInicio: '19:00', horaFin: '20:00' },
    clases: { usadas: 5, totales: 12, restantes: 7 },
    repetida: extra.repetida ?? false,
    fueraDeHorario: {
      autorizadoPor: { nombres: 'Rosa', apellidos: 'Quispe Mamani' },
      nivelDistinto: extra.nivelDistinto ?? true,
    },
  };
}

/** Una asistencia normal: la misma respuesta sin la clave `fueraDeHorario`. */
function sinMarca() {
  const respuesta: Record<string, unknown> = autorizada();
  delete respuesta.fueraDeHorario;
  return respuesta;
}

function servidor(rutas: Parameters<typeof simularApi>[0] = {}, rol: Parameters<typeof sesionDe>[0] = 'SECRETARIA') {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    'POST /api/asistencias/qr': () => fueraDeHorario(),
    [RUTA_CLASES]: () => ({ estado: 200, cuerpo: clasesEnCurso() }),
    ...rutas,
  });
}

async function leerConLectora(contenido: string) {
  const campo = await screen.findByRole('textbox', { name: 'Lectora de QR' });
  await userEvent.setup().type(campo, `${contenido}{Enter}`);
}

/** Escanea y abre el diálogo con «Autorizar». */
async function abrirElDialogo() {
  mostrar('/panel/asistencia');
  await leerConLectora(CONTENIDO);
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Autorizar' }));
  return screen.findByRole('dialog', { name: 'Autorizar asistencia fuera de horario' });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('el botón «Autorizar» (criterio 29)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)('el rol %s lo ve debajo de la tarjeta amarilla', async (rol) => {
    servidor({}, rol);
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const tarjeta = await screen.findByRole('article', { name: 'Resultado: Atención' });
    const boton = screen.getByRole('button', { name: 'Autorizar' });
    expect(tarjeta.compareDocumentPosition(boton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('no aparece con otro código amarillo, con uno rojo ni con el resultado verde', async () => {
    const api = servidor({
      'POST /api/asistencias/qr': vi
        .fn()
        .mockReturnValueOnce(rechazo('CLASE_CERRADA', 'AMARILLA'))
        .mockReturnValueOnce(rechazo('MENSUALIDAD_NO_VIGENTE', 'ROJA'))
        .mockReturnValueOnce({ estado: 201, cuerpo: autorizada({ nivelDistinto: false }) }) as never,
    });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    await screen.findByRole('article', { name: 'Resultado: Atención' });
    expect(screen.queryByRole('button', { name: 'Autorizar' })).not.toBeInTheDocument();
    await leerConLectora('AQ1:b3Ryb3Rva2VuZGVwcnVlYmEwMDAwMDAwMDAwMDAwMDA');
    await screen.findByRole('article', { name: 'Resultado: No puede ingresar' });
    expect(screen.queryByRole('button', { name: 'Autorizar' })).not.toBeInTheDocument();
    await leerConLectora('AQ1:dGVyY2Vyb3Rva2VuZGVwcnVlYmEwMDAwMDAwMDAwMDA');
    await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(screen.queryByRole('button', { name: 'Autorizar' })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_CLASES)).toHaveLength(0);
  });

  it('con «Ya registró su asistencia» ofrece «Autorizar otra clase», que abre el mismo diálogo (045a, criterio 24)', async () => {
    servidor({ 'POST /api/asistencias/qr': () => rechazo('ASISTENCIA_YA_REGISTRADA', 'AMARILLA') });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    await screen.findByRole('article', { name: 'Resultado: Atención' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Autorizar otra clase' }));
    expect(await screen.findByRole('dialog', { name: 'Autorizar asistencia fuera de horario' })).toBeInTheDocument();
  });

  it('un entrenador no entra a la pantalla ni ve el botón', async () => {
    servidor({}, 'ENTRENADOR');
    mostrar('/panel/asistencia');
    expect(await screen.findByText('No tienes permiso para ver esta página')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Autorizar' })).not.toBeInTheDocument();
  });

  it('las clases se piden al abrir el diálogo y nunca antes', async () => {
    const api = servidor();
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    await screen.findByRole('button', { name: 'Autorizar' });
    expect(llamadas(api, RUTA_CLASES)).toHaveLength(0);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Autorizar' }));
    await screen.findByRole('group', { name: 'Clases en curso' });
    expect(llamadas(api, RUTA_CLASES)).toHaveLength(1);
  });

  it('por la búsqueda manual usa el alumno elegido; por QR, el contenido leído', async () => {
    const api = servidor({
      'POST /api/alumnos/buscar': () => ({
        estado: 200,
        cuerpo: {
          alumnos: [
            {
              id: ID_ALUMNO,
              nombres: ALUMNO.nombres,
              apellidos: ALUMNO.apellidos,
              dni: '45678912',
              estado: 'ALUMNO_ACTIVO',
              nivel: 'INTERMEDIO',
              tieneFoto: false,
            },
          ],
          hayMas: false,
        },
      }),
      'POST /api/asistencias/manual': () => fueraDeHorario(),
      [RUTA_AUTORIZAR]: () => ({ estado: 201, cuerpo: autorizada() }),
    });
    mostrar('/panel/asistencia');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('button', { name: 'Buscar alumno' }));
    await usuario.type(screen.getByRole('textbox', { name: 'Buscar por DNI o nombre' }), 'Lucía{Enter}');
    await usuario.click(await screen.findByRole('button', { name: /Registrar asistencia de/ }));
    await usuario.click(await screen.findByRole('button', { name: 'Autorizar' }));
    await usuario.click(await screen.findByRole('radio', { name: /Marco Rojas/ }));
    await usuario.type(screen.getByRole('textbox', { name: 'Motivo' }), MOTIVO);
    await usuario.click(screen.getByRole('button', { name: 'Autorizar y registrar' }));
    await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(llamadas(api, RUTA_AUTORIZAR)).toEqual([
      {
        alumnoId: ID_ALUMNO,
        claseId: CLASE_A,
        motivo: MOTIVO,
        claveIdempotencia: expect.stringMatching(UUID) as unknown,
      },
    ]);
  });
});

describe('el diálogo (criterio 30)', () => {
  it('el título, el alumno, las clases con sus cupos y las insignias', async () => {
    servidor();
    const dialogo = await abrirElDialogo();
    expect(dialogo).toHaveTextContent('Lucía Fernanda Prado Quispe · Nivel Intermedio');
    const grupo = await within(dialogo).findByRole('group', { name: 'Clases en curso' });
    const a = within(grupo).getByRole('radio', { name: /19:00 a 20:00 · Nivel Intermedio · Marco Rojas/ });
    expect(a).toBeEnabled();
    expect(within(grupo).getByText('3 cupos libres')).toBeInTheDocument();
    const b = within(grupo).getByRole('radio', { name: /19:00 a 20:00 · Nivel Básico · Ana Cruz/ });
    expect(b).toBeEnabled();
    expect(within(grupo).getByText('1 cupo libre')).toBeInTheDocument();
    const c = within(grupo).getByRole('radio', { name: /19:30 a 20:30 · Nivel Avanzado · Luis Vega/ });
    expect(c).toBeDisabled();
    expect(within(grupo).getByText('Sin cupo')).toBeInTheDocument();
    expect(within(grupo).getAllByText('Otro nivel')).toHaveLength(2);
    expect(within(dialogo).getByRole('textbox', { name: 'Motivo' })).toBeInTheDocument();
    expect(within(dialogo).getByText('De 3 a 200 caracteres. Queda en la auditoría.')).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' })).toBeEnabled();
    expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
  });

  it('mientras carga muestra el estado de carga', async () => {
    let responder: () => void = () => undefined;
    servidor({
      [RUTA_CLASES]: () =>
        new Promise((resolver) => {
          responder = () => resolver({ estado: 200, cuerpo: clasesEnCurso() });
        }),
    });
    const dialogo = await abrirElDialogo();
    expect(within(dialogo).getByRole('status')).toHaveTextContent('Cargando las clases en curso…');
    responder();
    await within(dialogo).findByRole('group', { name: 'Clases en curso' });
  });

  it('si la consulta falla avisa y deja reintentar', async () => {
    const api = servidor({
      [RUTA_CLASES]: vi
        .fn()
        .mockReturnValueOnce({ estado: 500, cuerpo: { codigo: 'ERROR', mensaje: 'x' } })
        .mockReturnValueOnce({ estado: 200, cuerpo: clasesEnCurso() }) as never,
    });
    const dialogo = await abrirElDialogo();
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('No se pudieron cargar las clases en curso.');
    await userEvent.setup().click(within(dialogo).getByRole('button', { name: 'Reintentar' }));
    await within(dialogo).findByRole('group', { name: 'Clases en curso' });
    expect(llamadas(api, RUTA_CLASES)).toHaveLength(2);
    expect(within(dialogo).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sin clases en curso muestra el mensaje y solo «Cerrar»', async () => {
    servidor({ [RUTA_CLASES]: () => ({ estado: 200, cuerpo: clasesEnCurso({ clases: [] }) }) });
    const dialogo = await abrirElDialogo();
    expect(await within(dialogo).findByText('No hay clases en curso en este momento.')).toBeInTheDocument();
    expect(within(dialogo).getAllByRole('button')).toHaveLength(1);
    await userEvent.setup().click(within(dialogo).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('valida en la pantalla: sin clase y con el motivo corto o vacío', async () => {
    const api = servidor();
    const dialogo = await abrirElDialogo();
    const usuario = userEvent.setup();
    await within(dialogo).findByRole('group', { name: 'Clases en curso' });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' }));
    expect(await within(dialogo).findByText('Elige una clase.')).toBeInTheDocument();
    expect(within(dialogo).getByText('Escribe el motivo (de 3 a 200 caracteres).')).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole('radio', { name: /Marco Rojas/ }));
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), 'ab');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' }));
    await waitFor(() => expect(within(dialogo).queryByText('Elige una clase.')).not.toBeInTheDocument());
    expect(within(dialogo).getByText('Escribe el motivo (de 3 a 200 caracteres).')).toBeInTheDocument();
    expect(llamadas(api, RUTA_AUTORIZAR)).toHaveLength(0);
  });

  it('se cierra con «Cancelar» sin enviar nada', async () => {
    const api = servidor();
    const dialogo = await abrirElDialogo();
    await userEvent.setup().click(await within(dialogo).findByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_AUTORIZAR)).toHaveLength(0);
  });
});

describe('los avisos del diálogo (criterio 31)', () => {
  it('una clase de otro nivel muestra el aviso y una del mismo nivel lo quita', async () => {
    servidor();
    const dialogo = await abrirElDialogo();
    const usuario = userEvent.setup();
    await usuario.click(await within(dialogo).findByRole('radio', { name: /Ana Cruz/ }));
    expect(within(dialogo).getByRole('status')).toHaveTextContent(
      'Esta clase es de nivel Básico y el alumno es de nivel Intermedio. Se recomienda que asista a una clase de su mismo nivel.',
    );
    await usuario.click(within(dialogo).getByRole('radio', { name: /Marco Rojas/ }));
    expect(within(dialogo).queryByRole('status')).not.toBeInTheDocument();
  });

  it('con la clase normal pendiente avisa que puede ir a las dos, y no bloquea el envío', async () => {
    servidor({
      [RUTA_CLASES]: () => ({
        estado: 200,
        cuerpo: clasesEnCurso({ claseNormalPendiente: { horaInicio: '20:30', horaFin: '21:30' } }),
      }),
      [RUTA_AUTORIZAR]: () => ({ estado: 201, cuerpo: autorizada() }),
    });
    const dialogo = await abrirElDialogo();
    expect(await within(dialogo).findByRole('status')).toHaveTextContent(
      'Hoy también tiene su clase de 20:30 a 21:30: puede ir a las dos, y cada una descuenta una clase.',
    );
    expect(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' })).toBeEnabled();
  });
});

describe('el envío (criterio 32)', () => {
  it('por QR envía el contenido leído, cierra el diálogo y muestra la tarjeta verde con la marca', async () => {
    const api = servidor({ [RUTA_AUTORIZAR]: () => ({ estado: 201, cuerpo: autorizada() }) });
    const dialogo = await abrirElDialogo();
    const usuario = userEvent.setup();
    await usuario.click(await within(dialogo).findByRole('radio', { name: /Ana Cruz/ }));
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), `  ${MOTIVO}  `);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' }));

    const tarjeta = await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_AUTORIZAR)).toEqual([
      {
        contenido: CONTENIDO,
        claseId: CLASE_B,
        motivo: MOTIVO,
        claveIdempotencia: expect.stringMatching(UUID) as unknown,
      },
    ]);
    expect(within(tarjeta).getByText('Clase de Lunes de 19:00 a 20:00')).toBeInTheDocument();
    expect(within(tarjeta).getByText('Autorizada fuera de horario')).toBeInTheDocument();
    expect(within(tarjeta).getByText('Autorizada por Rosa Quispe Mamani.')).toBeInTheDocument();
    expect(within(tarjeta).getByText('Clase de otro nivel.')).toBeInTheDocument();
    expect(within(tarjeta).getByText('Le quedan 7 de 12')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Autorizar' })).not.toBeInTheDocument();
  });

  it('un envío en curso deshabilita el botón y dice «Registrando…»; un doble clic envía una sola vez', async () => {
    let responder: () => void = () => undefined;
    const api = servidor({
      [RUTA_AUTORIZAR]: () =>
        new Promise((resolver) => {
          responder = () => resolver({ estado: 201, cuerpo: autorizada() });
        }),
    });
    const dialogo = await abrirElDialogo();
    const usuario = userEvent.setup();
    await usuario.click(await within(dialogo).findByRole('radio', { name: /Marco Rojas/ }));
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), MOTIVO);
    await usuario.dblClick(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' }));
    const enCurso = await within(dialogo).findByRole('button', { name: 'Registrando…' });
    expect(enCurso).toBeDisabled();
    expect(llamadas(api, RUTA_AUTORIZAR)).toHaveLength(1);
    responder();
    await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
  });

  it.each([
    ['HORARIO_CERRADO', 409, 'La piscina está cerrada en ese horario.'],
    ['EN_SU_HORARIO', 409, 'El alumno está en el horario de su clase: márcalo con el escaneo normal.'],
    ['CLAVE_YA_USADA', 409, 'Este intento ya se usó. Vuelve a abrir la autorización.'],
    ['SIN_PERMISO', 403, 'No tienes permiso para autorizar asistencias fuera de horario.'],
    ['ERROR_RARO', 500, 'No se pudo autorizar. Inténtalo de nuevo.'],
    ['NO_ENCONTRADO', 404, 'No se pudo autorizar. Inténtalo de nuevo.'],
  ])('%s (%i) se muestra en el diálogo: «%s»', async (codigo, estado, mensaje) => {
    servidor({ [RUTA_AUTORIZAR]: () => error(codigo, estado) });
    const dialogo = await abrirElDialogo();
    const usuario = userEvent.setup();
    await usuario.click(await within(dialogo).findByRole('radio', { name: /Marco Rojas/ }));
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), MOTIVO);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(mensaje);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it.each([
    ['SIN_CUPO', 'La piscina ya no tiene cupo a esta hora.'],
    ['CLASE_NO_EN_CURSO', 'Esa clase ya no está en curso. Elige otra.'],
  ])('%s avisa, vuelve a pedir la lista y quita la clase elegida', async (codigo, mensaje) => {
    const api = servidor({ [RUTA_AUTORIZAR]: () => error(codigo, 409, { claseIds: [CLASE_A] }) });
    const dialogo = await abrirElDialogo();
    const usuario = userEvent.setup();
    const clase = await within(dialogo).findByRole('radio', { name: /Marco Rojas/ });
    await usuario.click(clase);
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), MOTIVO);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(mensaje);
    await waitFor(() => expect(llamadas(api, RUTA_CLASES)).toHaveLength(2));
    expect(within(dialogo).getByRole('radio', { name: /Marco Rojas/ })).not.toBeChecked();
  });

  it.each([
    ['ALUMNO_INACTIVO', 'ROJA', 'Resultado: No puede ingresar', 'El alumno está inactivo.'],
    ['ASISTENCIA_YA_REGISTRADA', 'AMARILLA', 'Resultado: Atención', 'Ya registró su asistencia de hoy.'],
    ['SIN_CLASES_RESTANTES', 'ROJA', 'Resultado: No puede ingresar', 'No le quedan clases en su mensualidad.'],
  ] as const)('%s cierra el diálogo y muestra su tarjeta como el escaneo', async (codigo, alerta, titulo, motivo) => {
    servidor({ [RUTA_AUTORIZAR]: () => rechazo(codigo, alerta) });
    const dialogo = await abrirElDialogo();
    const usuario = userEvent.setup();
    await usuario.click(await within(dialogo).findByRole('radio', { name: /Marco Rojas/ }));
    await usuario.type(within(dialogo).getByRole('textbox', { name: 'Motivo' }), MOTIVO);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' }));
    const tarjeta = await screen.findByRole('article', { name: titulo });
    expect(within(tarjeta).getByText(motivo)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Autorizar' })).not.toBeInTheDocument();
  });
});

describe('la clave de idempotencia (criterio 32, DT-11)', () => {
  async function elegirYEnviar(dialogo: HTMLElement) {
    const usuario = userEvent.setup();
    const clase = await within(dialogo).findByRole('radio', { name: /Marco Rojas/ });
    if (!(clase as HTMLInputElement).checked) await usuario.click(clase);
    const motivo = within(dialogo).getByRole('textbox', { name: 'Motivo' });
    if ((motivo as HTMLTextAreaElement).value === '') await usuario.type(motivo, MOTIVO);
    await usuario.click(within(dialogo).getByRole('button', { name: 'Autorizar y registrar' }));
  }

  function claves(api: ReturnType<typeof simularApi>): string[] {
    return (llamadas(api, RUTA_AUTORIZAR) as { claveIdempotencia: string }[]).map((c) => c.claveIdempotencia);
  }

  it('un error de red conserva la clave en el reintento', async () => {
    const api = servidor({
      [RUTA_AUTORIZAR]: vi
        .fn()
        .mockReturnValueOnce({ estado: 500, cuerpo: { codigo: 'ERROR', mensaje: 'x' } })
        .mockReturnValueOnce({ estado: 201, cuerpo: autorizada() }) as never,
    });
    const dialogo = await abrirElDialogo();
    await elegirYEnviar(dialogo);
    await within(dialogo).findByRole('alert');
    await elegirYEnviar(dialogo);
    await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    const [primera, segunda] = claves(api);
    expect(primera).toMatch(UUID);
    expect(segunda).toBe(primera);
  });

  it('después de una respuesta 4xx la clave es otra', async () => {
    const api = servidor({
      [RUTA_AUTORIZAR]: vi
        .fn()
        .mockReturnValueOnce(error('HORARIO_CERRADO', 409))
        .mockReturnValueOnce({ estado: 201, cuerpo: autorizada() }) as never,
    });
    const dialogo = await abrirElDialogo();
    await elegirYEnviar(dialogo);
    await within(dialogo).findByRole('alert');
    await elegirYEnviar(dialogo);
    await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    const [primera, segunda] = claves(api);
    expect(segunda).toMatch(UUID);
    expect(segunda).not.toBe(primera);
  });

  it('cada vez que se abre el diálogo la clave es nueva', async () => {
    const api = servidor({
      'POST /api/asistencias/qr': () => fueraDeHorario(),
      [RUTA_AUTORIZAR]: vi
        .fn()
        .mockReturnValueOnce({ estado: 500, cuerpo: { codigo: 'ERROR', mensaje: 'x' } })
        .mockReturnValueOnce({ estado: 500, cuerpo: { codigo: 'ERROR', mensaje: 'x' } }) as never,
    });
    const usuario = userEvent.setup();
    const primero = await abrirElDialogo();
    await elegirYEnviar(primero);
    await within(primero).findByRole('alert');
    await usuario.click(within(primero).getByRole('button', { name: 'Cancelar' }));
    await usuario.click(screen.getByRole('button', { name: 'Autorizar' }));
    const segundo = await screen.findByRole('dialog', { name: 'Autorizar asistencia fuera de horario' });
    await elegirYEnviar(segundo);
    await waitFor(() => expect(claves(api)).toHaveLength(2));
    const [uno, dos] = claves(api);
    expect(dos).not.toBe(uno);
  });
});

describe('la marca en la tarjeta verde (criterio 33)', () => {
  it('sin otro nivel solo lleva la insignia y quién la autorizó', () => {
    render(
      <MarcaFueraDeHorario
        fueraDeHorario={{ autorizadoPor: { nombres: 'Rosa', apellidos: 'Quispe' }, nivelDistinto: false }}
      />,
    );
    expect(screen.getByText('Autorizada fuera de horario')).toBeInTheDocument();
    expect(screen.getByText('Autorizada por Rosa Quispe.')).toBeInTheDocument();
    expect(screen.queryByText('Clase de otro nivel.')).not.toBeInTheDocument();
  });

  it('una asistencia que no es autorizada no lleva la marca; una repetida conserva su texto', async () => {
    const api = servidor({
      'POST /api/asistencias/qr': vi
        .fn()
        .mockReturnValueOnce({ estado: 200, cuerpo: autorizada({ repetida: true, nivelDistinto: false }) })
        .mockReturnValueOnce({
          estado: 201,
          cuerpo: sinMarca(),
        }) as never,
    });
    mostrar('/panel/asistencia');
    await leerConLectora(CONTENIDO);
    const repetida = await screen.findByRole('article', { name: 'Resultado: Asistencia registrada' });
    expect(within(repetida).getByText('Autorizada fuera de horario')).toBeInTheDocument();
    expect(
      within(repetida).getByText('Esta asistencia ya estaba registrada con el mismo intento.'),
    ).toBeInTheDocument();
    expect(within(repetida).queryByText('Clase de otro nivel.')).not.toBeInTheDocument();
    await leerConLectora('AQ1:b3Ryb3Rva2VuZGVwcnVlYmEwMDAwMDAwMDAwMDAwMDA');
    await waitFor(() => expect(llamadas(api, 'POST /api/asistencias/qr')).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText('Autorizada fuera de horario')).not.toBeInTheDocument());
  });
});

describe('la lista de asistencia (criterio 34)', () => {
  it('muestra «Autorizada fuera de horario» antes del estado, solo en las filas que lo son', () => {
    render(
      <ListaDeAsistencia
        mes="2026-12"
        datos={{
          mes: '2026-12',
          matricula: { clasesTotales: 12, clasesUsadas: 2, clasesRestantes: 10 },
          registros: [
            {
              tipo: 'ASISTENCIA',
              fecha: '2026-12-07',
              clase: { horaInicio: '19:00', horaFin: '20:00' },
              horaLlegada: '19:05',
              estadoLlegada: 'PUNTUAL',
              metodo: 'QR',
              registroPosterior: false,
              faltaCubierta: false,
              fueraDeHorario: true,
            },
            {
              tipo: 'ASISTENCIA',
              fecha: '2026-12-08',
              clase: { horaInicio: '18:00', horaFin: '19:00' },
              horaLlegada: '18:02',
              estadoLlegada: 'TARDE',
              metodo: 'QR',
              registroPosterior: false,
              faltaCubierta: false,
            },
          ],
        }}
      />,
    );
    const filas = screen.getAllByRole('listitem');
    expect(within(filas[0] as HTMLElement).getByText('Autorizada fuera de horario')).toBeInTheDocument();
    const textos = (filas[0] as HTMLElement).textContent ?? '';
    expect(textos.indexOf('Autorizada fuera de horario')).toBeLessThan(textos.indexOf('Puntual'));
    expect(within(filas[1] as HTMLElement).queryByText('Autorizada fuera de horario')).not.toBeInTheDocument();
  });
});
