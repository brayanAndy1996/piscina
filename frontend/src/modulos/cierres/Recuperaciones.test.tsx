import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorDeApi } from '../../api/cliente';
import { error, llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { ListaDeAsistencia } from '../asistencia/ListaDeAsistencia';
import { ResultadoAsistencia } from '../asistencia/ResultadoAsistencia';
import { mensajeDeEntrenadorOcupado } from '../clases-particulares/mensajes';
import { diaYMesCorto, recuperacionEnTexto } from './etiquetas';
import { errorDeCampoDelCierre, esAnulacionSinSalida, mensajeDeAnulacionDeCierre } from './mensajes';

// Spec 017b, criterio 39: «Asignar recuperación» en el detalle del cierre, «Cierres y recuperaciones» en el panel del alumno y en «Mi horario», y la
// etiqueta «Recuperación» en el marcado y en la lista del mes. La API se simula; qué fechas valen, el choque del entrenador y qué alumnos afecta lo decide ella.

const ID_YO = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_CIERRE = 'c1111111-1111-4111-8111-111111111111';
const ID_CLASE = 'd1111111-1111-4111-8111-111111111111';
// 24/11/2026 10:00 en Lima.
const AHORA = new Date('2026-11-24T15:00:00.000Z');

const RUTA_LISTA = 'GET /api/cierres';
const RUTA_DETALLE = `GET /api/cierres/${ID_CIERRE}`;
const RUTA_RECUPERACION = `PUT /api/cierres/${ID_CIERRE}/recuperaciones/${ID_CLASE}`;

const CIERRE = {
  id: ID_CIERRE,
  fecha: '2026-12-15',
  todoElDia: true,
  horaInicio: null,
  horaFin: null,
  motivo: 'FERIADO',
  detalle: null,
  estado: 'VIGENTE',
  registradoEn: '2026-11-24T14:00:00.000Z',
  anulacion: null,
};
const RECUPERACION = {
  fecha: '2026-12-19',
  horaInicio: '10:00',
  horaFin: '11:00',
  asignadaEn: '2026-11-24T14:30:00.000Z',
  actualizadaEn: '2026-11-24T14:30:00.000Z',
};
function clase(recuperacion: unknown) {
  return {
    id: ID_CLASE,
    nivel: 'BASICO',
    diaSemana: 2,
    horaInicio: '18:00',
    horaFin: '19:00',
    entrenador: { nombres: 'Ernesto', apellidos: 'Valdivia Soto' },
    alumnos: [
      {
        id: 'e1111111-1111-4111-8111-111111111111',
        nombres: 'Lucía',
        apellidos: 'Herrera Campos',
        pagoPendiente: false,
      },
    ],
    ...(recuperacion === undefined ? {} : { recuperacion }),
  };
}

function servidor(detalleDeLaClase: unknown, extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN', { id: ID_YO }) }),
    [RUTA_LISTA]: () => ({
      estado: 200,
      cuerpo: {
        desde: '2026-11-01',
        hasta: '2027-02-24',
        cierres: [{ ...CIERRE, clasesAfectadas: 2, clasesSinRecuperacion: 1 }],
        hayMas: false,
      },
    }),
    [RUTA_DETALLE]: () => ({
      estado: 200,
      cuerpo: { cierre: CIERRE, clases: [detalleDeLaClase], clasesParticulares: [] },
    }),
    ...extra,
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

describe('los textos de la recuperación', () => {
  it('dicen el día, la fecha sin ceros y las horas', () => {
    expect(diaYMesCorto('2027-01-05')).toBe('5/1');
    expect(recuperacionEnTexto({ fecha: '2026-12-12', horaInicio: '19:00', horaFin: '20:00' })).toBe(
      'sábado 12/12 de 19:00 a 20:00',
    );
  });
});

describe('la lista de cierres (criterio 39)', () => {
  it('dice cuántas clases afectadas aún no tienen recuperación', async () => {
    servidor(clase(null));
    mostrar('/panel/cierres');
    const tarjeta = await screen.findByRole('article', { name: 'Cierre del 15/12/2026' });
    expect(tarjeta).toHaveTextContent('2 clases afectadas · 1 sin recuperación');
  });
});

describe('«Asignar recuperación» en el detalle del cierre (criterio 39)', () => {
  async function abrir(detalleDeLaClase: unknown, extra: Record<string, Manejador> = {}) {
    const api = servidor(detalleDeLaClase, extra);
    mostrar(`/panel/cierres/${ID_CIERRE}`);
    const usuario = userEvent.setup();
    const region = within(await screen.findByRole('region', { name: 'Clases afectadas' }));
    return { api, usuario, region };
  }

  it('una clase sin recuperación dice «Recuperación por definir» y ofrece asignarla', async () => {
    const { region } = await abrir(clase(null));
    expect(region.getByText('Recuperación por definir')).toBeInTheDocument();
    expect(region.getByRole('button', { name: /^Asignar recuperación/ })).toBeInTheDocument();
    expect(region.queryByRole('button', { name: /^Cambiar recuperación/ })).not.toBeInTheDocument();
  });

  it('una clase con recuperación la dice y ofrece cambiarla', async () => {
    const { region } = await abrir(clase(RECUPERACION));
    expect(region.getByText('Recuperación: sábado 19/12 de 10:00 a 11:00')).toBeInTheDocument();
    expect(region.getByRole('button', { name: /^Cambiar recuperación/ })).toBeInTheDocument();
    expect(region.queryByRole('button', { name: /^Asignar recuperación/ })).not.toBeInTheDocument();
  });

  it('la primera vez pide la fecha y la hora, sin motivo, y las envía; el aviso queda y la lista se actualiza', async () => {
    let guardada = false;
    const { api, usuario, region } = await abrir(clase(null), {
      [RUTA_RECUPERACION]: () => {
        guardada = true;
        return { estado: 200, cuerpo: { recuperacion: RECUPERACION } };
      },
      [RUTA_DETALLE]: () => ({
        estado: 200,
        cuerpo: { cierre: CIERRE, clases: [clase(guardada ? RECUPERACION : null)], clasesParticulares: [] },
      }),
    });
    await usuario.click(region.getByRole('button', { name: /^Asignar recuperación/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Asignar recuperación' });
    expect(within(dialogo).queryByLabelText('Motivo del cambio')).not.toBeInTheDocument();
    const horas = within(within(dialogo).getByLabelText('Hora de inicio')).getAllByRole('option');
    expect(horas.map((hora) => hora.textContent)).toEqual([
      'Elige la hora',
      ...Array.from({ length: 15 }, (_, i) => `${String(6 + i).padStart(2, '0')}:00`),
    ]);
    fireEvent.change(within(dialogo).getByLabelText('Fecha de la recuperación'), { target: { value: '2026-12-19' } });
    await usuario.selectOptions(within(dialogo).getByLabelText('Hora de inicio'), '10:00');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recuperación' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Recuperación asignada');
    expect(llamadas(api, RUTA_RECUPERACION)).toEqual([{ fecha: '2026-12-19', horaInicio: '10:00' }]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Recuperación: sábado 19/12 de 10:00 a 11:00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Cambiar recuperación/ })).toBeInTheDocument();
  });

  it('con todo vacío avisa en cada campo y no envía nada', async () => {
    const { api, usuario, region } = await abrir(clase(null));
    await usuario.click(region.getByRole('button', { name: /^Asignar recuperación/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Asignar recuperación' });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recuperación' }));
    expect(await within(dialogo).findByText('Elige la fecha de la recuperación.')).toBeInTheDocument();
    expect(within(dialogo).getByText('Elige la hora de inicio.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_RECUPERACION)).toHaveLength(0);
  });

  it('al cambiarla pide el motivo, parte de lo guardado y lo envía', async () => {
    const { api, usuario, region } = await abrir(clase(RECUPERACION), {
      [RUTA_RECUPERACION]: () => ({
        estado: 200,
        cuerpo: { recuperacion: { ...RECUPERACION, fecha: '2026-12-20' } },
      }),
    });
    await usuario.click(region.getByRole('button', { name: /^Cambiar recuperación/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Cambiar recuperación' });
    expect(within(dialogo).getByLabelText('Fecha de la recuperación')).toHaveValue('2026-12-19');
    expect(within(dialogo).getByLabelText('Hora de inicio')).toHaveValue('10:00');

    // Sin cambiar nada: no se envía.
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recuperación' }));
    expect(await within(dialogo).findByText(/Es la misma fecha y hora/)).toBeInTheDocument();

    fireEvent.change(within(dialogo).getByLabelText('Fecha de la recuperación'), { target: { value: '2026-12-20' } });
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recuperación' }));
    expect(await within(dialogo).findByText('Escribe por qué cambias la recuperación.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_RECUPERACION)).toHaveLength(0);

    await usuario.type(within(dialogo).getByLabelText('Motivo del cambio'), 'Se avisó a las familias');
    await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recuperación' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Recuperación cambiada');
    expect(llamadas(api, RUTA_RECUPERACION)).toEqual([
      { fecha: '2026-12-20', horaInicio: '10:00', motivo: 'Se avisó a las familias' },
    ]);
  });

  it('un doble clic envía una sola petición', async () => {
    const { api, usuario, region } = await abrir(clase(null), {
      [RUTA_RECUPERACION]: () => ({ estado: 200, cuerpo: { recuperacion: RECUPERACION } }),
    });
    await usuario.click(region.getByRole('button', { name: /^Asignar recuperación/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Asignar recuperación' });
    fireEvent.change(within(dialogo).getByLabelText('Fecha de la recuperación'), { target: { value: '2026-12-19' } });
    await usuario.selectOptions(within(dialogo).getByLabelText('Hora de inicio'), '10:00');
    await usuario.dblClick(within(dialogo).getByRole('button', { name: 'Guardar recuperación' }));
    await screen.findByText(/Recuperación asignada/);
    expect(llamadas(api, RUTA_RECUPERACION)).toHaveLength(1);
  });

  describe('los errores de la API', () => {
    async function conError(respuesta: ReturnType<typeof error>, alCambiar = false) {
      const { api, usuario, region } = await abrir(clase(alCambiar ? RECUPERACION : null), {
        [RUTA_RECUPERACION]: () => respuesta,
      });
      await usuario.click(region.getByRole('button', { name: /^(Asignar|Cambiar) recuperación/ }));
      const dialogo = await screen.findByRole('dialog', { name: /recuperación$/ });
      fireEvent.change(within(dialogo).getByLabelText('Fecha de la recuperación'), { target: { value: '2026-12-21' } });
      await usuario.selectOptions(within(dialogo).getByLabelText('Hora de inicio'), '11:00');
      if (alCambiar) await usuario.type(within(dialogo).getByLabelText('Motivo del cambio'), 'Cambio de plan');
      await usuario.click(within(dialogo).getByRole('button', { name: 'Guardar recuperación' }));
      return { api, usuario, dialogo };
    }

    it('HORARIO_NO_PERMITIDO dice si es pasado, de otro mes o el día de la clase, junto a la fecha', async () => {
      const { dialogo } = await conError(error('HORARIO_NO_PERMITIDO', 409, { motivo: 'OTRO_MES' }));
      expect(
        await within(dialogo).findByText(/mismo mes que la clase cerrada \(diciembre de 2026\)/),
      ).toBeInTheDocument();
    });

    it('DIA_DE_LA_CLASE nombra el día de la semana de la clase', async () => {
      const { dialogo } = await conError(error('HORARIO_NO_PERMITIDO', 409, { motivo: 'DIA_DE_LA_CLASE' }));
      expect(await within(dialogo).findByText(/La clase ya se dicta los martes/)).toBeInTheDocument();
    });

    it('DOMINGO dice que no hay clases ese día, junto a la fecha', async () => {
      const { dialogo } = await conError(error('HORARIO_NO_PERMITIDO', 409, { motivo: 'DOMINGO' }));
      expect(
        await within(dialogo).findByText('No hay clases en domingo: elige un día de lunes a sábado.'),
      ).toBeInTheDocument();
    });

    it('PASADO pide una fecha u hora posterior', async () => {
      const { dialogo } = await conError(error('HORARIO_NO_PERMITIDO', 409, { motivo: 'PASADO' }));
      expect(await within(dialogo).findByText(/debe empezar después de este momento/)).toBeInTheDocument();
    });

    it('HORARIO_CERRADO dice el cierre que cierra esa hora', async () => {
      const { dialogo } = await conError(
        error('HORARIO_CERRADO', 409, {
          cierre: { fecha: '2026-12-21', todoElDia: false, horaInicio: '10:00', horaFin: '12:00' },
        }),
      );
      expect(
        await within(dialogo).findByText(/cerrada a esa hora \(el del 21\/12\/2026, de 10:00 a 12:00\)/),
      ).toBeInTheDocument();
    });

    it('ENTRENADOR_OCUPADO dice qué tiene el entrenador, también si es otra recuperación', async () => {
      const { dialogo } = await conError(
        error('ENTRENADOR_OCUPADO', 409, {
          choque: { tipo: 'RECUPERACION', fecha: '2026-12-21', horaInicio: '11:00', horaFin: '12:00' },
        }),
      );
      expect(
        await within(dialogo).findByText(
          'El entrenador ya tiene otra recuperación el 21/12 de 11:00 a 12:00. Elige otra hora.',
        ),
      ).toBeInTheDocument();
    });

    it('SIN_CUPO dice que a esa hora no caben todos los alumnos (038b, criterio 30)', async () => {
      const { dialogo } = await conError(error('SIN_CUPO', 409, { horas: [{ diaSemana: 1, horaInicio: '11:00' }] }));
      expect(
        await within(dialogo).findByText(
          'A esa hora no hay cupo ese día para todos los alumnos de la clase. Elige otra fecha u hora.',
        ),
      ).toBeInTheDocument();
    });

    it('MOTIVO_OBLIGATORIO se dice junto al motivo', async () => {
      const { dialogo } = await conError(error('MOTIVO_OBLIGATORIO', 409), true);
      expect(
        await within(dialogo).findByText(/Escribe por qué cambias la recuperación \(de 3 a 200/),
      ).toBeInTheDocument();
    });

    it('ALUMNOS_CON_CLASE_ESE_DIA lista a los alumnos por nombre y apellido', async () => {
      const { dialogo } = await conError(
        error('ALUMNOS_CON_CLASE_ESE_DIA', 409, {
          alumnos: [
            { nombres: 'Lucía', apellidos: 'Herrera Campos' },
            { nombres: 'Mateo', apellidos: 'Zevallos Rojas' },
          ],
        }),
      );
      const lista = await within(dialogo).findByRole('list', { name: 'Alumnos con clase ese día' });
      expect(
        within(lista)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(['Lucía Herrera Campos', 'Mateo Zevallos Rojas']);
      expect(within(dialogo).getByRole('button', { name: 'Guardar recuperación' })).toBeEnabled();
    });

    it.each([
      ['RECUPERACION_YA_EMPEZO', /La recuperación ya empezó y no se puede cambiar/],
      ['CIERRE_ANULADO', /El cierre fue anulado/],
    ])('%s se dice en el diálogo y deja solo «Cerrar»', async (codigo, texto) => {
      const { dialogo } = await conError(error(codigo, 409), true);
      expect(await within(dialogo).findByRole('alert')).toHaveTextContent(texto);
      expect(within(dialogo).getByRole('button', { name: 'Guardar recuperación' })).toBeDisabled();
      expect(within(dialogo).getByRole('button', { name: 'Cerrar' })).toBeEnabled();
    });
  });
});

describe('los errores de «Registrar cierre» y «Anular cierre» por las recuperaciones (017b)', () => {
  it('RECUPERACION_EN_EL_CIERRE se dice junto a la fecha, con las recuperaciones con las que se cruza', () => {
    const falla = new ErrorDeApi(409, {
      codigo: 'RECUPERACION_EN_EL_CIERRE',
      mensaje: 'x',
      detalles: {
        recuperaciones: [
          { cierreId: ID_CIERRE, claseId: ID_CLASE, fecha: '2026-12-12', horaInicio: '19:00', horaFin: '20:00' },
        ],
      },
    });
    expect(errorDeCampoDelCierre(falla)).toEqual({
      campo: 'fecha',
      mensaje:
        'El cierre se cruza con una recuperación ya asignada (sábado 12/12 de 19:00 a 20:00). Cámbiala desde el cierre de esa clase o elige otro horario.',
    });
  });

  it('RECUPERACION_YA_EMPEZO al anular se dice y no deja volver a intentar', () => {
    const falla = new ErrorDeApi(409, { codigo: 'RECUPERACION_YA_EMPEZO', mensaje: 'x' });
    expect(mensajeDeAnulacionDeCierre(falla)).toMatch(/Una recuperación de este cierre ya empezó/);
    expect(esAnulacionSinSalida(falla)).toBe(true);
  });
});

describe('el choque del entrenador en las clases particulares (017b)', () => {
  it('una recuperación se dice como recuperación y no como otra clase particular', () => {
    const choque = { tipo: 'RECUPERACION', fecha: '2026-12-21', horaInicio: '11:00', horaFin: '12:00' };
    const falla = new ErrorDeApi(409, { codigo: 'ENTRENADOR_OCUPADO', mensaje: 'x', detalles: { choque } });
    expect(mensajeDeEntrenadorOcupado(falla)).toBe(
      'El entrenador ya tiene una recuperación el 21/12/2026 de 11:00 a 12:00.',
    );
  });
});

describe('«Mi horario» del entrenador (criterio 39)', () => {
  it('muestra cada cierre con sus clases, los alumnos afectados y la recuperación o «por definir», sin nombres', async () => {
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ENTRENADOR') }),
      'GET /api/mi-horario': () => ({
        estado: 200,
        cuerpo: { hoy: '2026-11-24', diaSemanaHoy: 2, mes: '2026-11', clases: [] },
      }),
      'GET /api/mi-horario/clases-particulares': () => ({
        estado: 200,
        cuerpo: { hoy: '2026-11-24', clasesParticulares: [] },
      }),
      'GET /api/mi-horario/cierres': () => ({
        estado: 200,
        cuerpo: {
          hoy: '2026-11-24',
          cierres: [
            {
              fecha: '2026-12-07',
              todoElDia: true,
              horaInicio: null,
              horaFin: null,
              motivo: 'FERIADO',
              detalle: null,
              clases: [
                {
                  diaSemana: 1,
                  horaInicio: '19:00',
                  horaFin: '20:00',
                  nivel: 'INTERMEDIO',
                  alumnosAfectados: 3,
                  recuperacion: { fecha: '2026-12-12', horaInicio: '19:00', horaFin: '20:00' },
                },
                {
                  diaSemana: 1,
                  horaInicio: '17:00',
                  horaFin: '18:00',
                  nivel: 'BASICO',
                  alumnosAfectados: 1,
                  recuperacion: null,
                },
              ],
            },
          ],
        },
      }),
    });
    mostrar('/panel/mi-horario');
    const region = within(await screen.findByRole('region', { name: 'Cierres y recuperaciones' }));
    expect(region.getByText(/Cerrado el 7\/12 \(feriado\) · Todo el día/)).toBeInTheDocument();
    expect(region.getByText('3 alumnos afectados')).toBeInTheDocument();
    expect(region.getByText('1 alumno afectado')).toBeInTheDocument();
    expect(region.getByText('Recuperación: sábado 12/12 de 19:00 a 20:00')).toBeInTheDocument();
    expect(region.getByText('Recuperación por definir')).toBeInTheDocument();
  });
});

describe('la etiqueta «Recuperación» en la asistencia (criterio 39)', () => {
  const ALUMNO = {
    id: 'a1111111-1111-4111-8111-111111111111',
    nombres: 'Lucía',
    apellidos: 'Herrera',
    nivel: 'BASICO',
    foto: null,
  };
  const RESULTADO = {
    asistencia: {
      id: 'b1111111-1111-4111-8111-111111111111',
      fecha: '2026-12-12',
      horaLlegada: '19:02',
      llegadaEn: '2026-12-13T00:02:00.000Z',
      estadoLlegada: 'PUNTUAL',
      metodo: 'QR',
      registroPosterior: false,
    },
    alumno: ALUMNO,
    clase: { id: ID_CLASE, nivel: 'BASICO', diaSemana: 1, horaInicio: '19:00', horaFin: '20:00' },
    clases: { usadas: 5, totales: 12, restantes: 7 },
    repetida: false,
  };

  it('el resultado del marcado de una recuperación lo dice con su fecha y la clase cerrada', () => {
    render(
      <ResultadoAsistencia
        respuesta={
          {
            tipo: 'REGISTRADA',
            resultado: {
              ...RESULTADO,
              recuperacion: { fecha: '2026-12-12', horaInicio: '19:00', horaFin: '20:00', fechaCerrada: '2026-12-07' },
            },
          } as never
        }
      />,
    );
    expect(screen.getByText('Recuperación')).toBeInTheDocument();
    expect(screen.getByText('sábado 12/12 de 19:00 a 20:00')).toBeInTheDocument();
    expect(screen.getByText(/Recupera la clase cerrada del lunes 7\/12/)).toBeInTheDocument();
    expect(screen.queryByText(/^Clase de Lunes/)).not.toBeInTheDocument();
  });

  it('una asistencia normal no lleva la etiqueta', () => {
    render(<ResultadoAsistencia respuesta={{ tipo: 'REGISTRADA', resultado: RESULTADO } as never} />);
    expect(screen.queryByText('Recuperación')).not.toBeInTheDocument();
    expect(screen.getByText('Clase de Lunes de 19:00 a 20:00')).toBeInTheDocument();
  });

  it('la lista del mes marca la asistencia y la falta de una recuperación, con las horas de la recuperación', () => {
    render(
      <ListaDeAsistencia
        mes="2026-12"
        datos={{
          mes: '2026-12',
          matricula: { clasesTotales: 12, clasesUsadas: 1, clasesRestantes: 11 },
          registros: [
            {
              tipo: 'ASISTENCIA',
              fecha: '2026-12-12',
              clase: { horaInicio: '10:00', horaFin: '11:00' },
              horaLlegada: '10:02',
              estadoLlegada: 'PUNTUAL',
              metodo: 'QR',
              registroPosterior: false,
              faltaCubierta: false,
              recuperacion: { fechaCerrada: '2026-12-07' },
            },
            {
              tipo: 'FALTA',
              fecha: '2026-12-19',
              clase: { horaInicio: '10:00', horaFin: '11:00' },
              recuperacion: { fechaCerrada: '2026-12-14' },
            },
            {
              tipo: 'FALTA',
              fecha: '2026-12-02',
              clase: { horaInicio: '18:00', horaFin: '19:00' },
            },
          ],
        }}
      />,
    );
    expect(screen.getAllByText('Recuperación')).toHaveLength(2);
    expect(screen.getAllByText(/Clase de 10:00 a 11:00/)).toHaveLength(2);
    expect(screen.getByText(/Recupera la clase cerrada del 7\/12/)).toBeInTheDocument();
  });

  it('la lista del mes admite dos registros el mismo día: la clase normal y la recuperación, cada una con su fila y sus horas (criterio 41)', () => {
    const normal = { horaInicio: '18:00', horaFin: '19:00' };
    const deRecuperacion = { horaInicio: '19:00', horaFin: '20:00' };
    const consola = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ListaDeAsistencia
        mes="2026-12"
        datos={{
          mes: '2026-12',
          matricula: { clasesTotales: 12, clasesUsadas: 1, clasesRestantes: 11 },
          registros: [
            {
              tipo: 'ASISTENCIA',
              fecha: '2026-12-12',
              clase: normal,
              horaLlegada: '18:02',
              estadoLlegada: 'PUNTUAL',
              metodo: 'QR',
              registroPosterior: false,
              faltaCubierta: false,
            },
            {
              tipo: 'FALTA',
              fecha: '2026-12-12',
              clase: deRecuperacion,
              recuperacion: { fechaCerrada: '2026-12-07' },
            },
            { tipo: 'FALTA', fecha: '2026-12-19', clase: normal },
            {
              tipo: 'FALTA',
              fecha: '2026-12-19',
              clase: deRecuperacion,
              recuperacion: { fechaCerrada: '2026-12-14' },
            },
          ],
        }}
      />,
    );
    const filas = within(screen.getByRole('list', { name: 'Asistencia de diciembre de 2026' })).getAllByRole(
      'listitem',
    );
    expect(filas).toHaveLength(4);
    expect(filas[0]).toHaveTextContent('Clase de 18:00 a 19:00');
    expect(filas[0]).toHaveTextContent('Puntual');
    expect(filas[0]).not.toHaveTextContent('Recuperación');
    expect(filas[1]).toHaveTextContent('Clase de 19:00 a 20:00');
    expect(filas[1]).toHaveTextContent('Falta');
    expect(filas[1]).toHaveTextContent('Recuperación');
    expect(filas[2]).toHaveTextContent('Clase de 18:00 a 19:00');
    expect(filas[2]).not.toHaveTextContent('Recuperación');
    expect(filas[3]).toHaveTextContent('Recupera la clase cerrada del 14/12');
    expect(screen.getByText('Faltas', { selector: 'dt' }).parentElement).toHaveTextContent('3');
    // Dos filas del mismo día no repiten la llave de React.
    expect(consola).not.toHaveBeenCalled();
    consola.mockRestore();
  });
});
