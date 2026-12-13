import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { llamadas, type Manejador, mostrar, sesionDe, simularApi } from '../../pruebas-api';

// Spec 025b, criterio 38 (pruebas no protegidas, de componentes): la asistencia de hoy en la lista de cada clase de hoy de `/panel/mi-horario` («Hoy» y
// «Semana»), con «Actualizar», el aviso de error y lo demás de la lista intacto (P-5). La API se simula: qué estado tiene cada alumno lo decide el servidor
// (criterios 33 a 36).

const RUTA_HORARIO = 'GET /api/mi-horario';
const RUTA_ASISTENCIA = 'GET /api/mi-horario/asistencia-de-hoy';
const C_LUNES = 'c1111111-1111-4111-8111-111111111111';
const C_MIERCOLES = 'c2222222-2222-4222-8222-222222222222';
const ID_LUCIA = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_MARIO = 'a2222222-2222-4222-8222-222222222222';
const ID_ANA = 'a3333333-3333-4333-8333-333333333333';
const ID_BETO = 'a4444444-4444-4444-8444-444444444444';
const ID_CARLA = 'a5555555-5555-4555-8555-555555555555';

const alumno = (id: string, nombres: string, apellidos: string, avisoMedico = false) => ({
  id,
  nombres,
  apellidos,
  edad: 11,
  nivel: 'INTERMEDIO',
  avisoMedico,
});
const LUCIA = alumno(ID_LUCIA, 'Lucía Fernanda', 'Prado Quispe', true);
const MARIO = alumno(ID_MARIO, 'Mario', 'Rojas Díaz');
const ANA = alumno(ID_ANA, 'Ana', 'Soto Vega');
const BETO = alumno(ID_BETO, 'Beto', 'Gil Mora');
const CARLA = alumno(ID_CARLA, 'Carla', 'Vera Luna');

function clase(id: string, diaSemana: number, horaInicio: string, horaFin: string, alumnos: unknown[]) {
  return { id, nivel: 'INTERMEDIO', diaSemana, horaInicio, horaFin, inscritos: alumnos.length, alumnos };
}

// Hoy es lunes 30/11/2026 en Lima (lo dice la API).
const HORARIO = {
  hoy: '2026-11-30',
  diaSemanaHoy: 1,
  mes: '2026-11',
  clases: [
    clase(C_LUNES, 1, '18:00', '19:00', [LUCIA, MARIO, ANA, BETO, CARLA]),
    clase(C_MIERCOLES, 3, '19:00', '20:00', [MARIO]),
  ],
};

function asistencia(alumnos: unknown[], extra: Record<string, unknown> = {}) {
  return { hoy: '2026-11-30', diaSemanaHoy: 1, clases: [{ claseId: C_LUNES, alumnos }], ...extra };
}

// Carla está en la lista y no en la asistencia: sale sin estado.
const ASISTENCIA = asistencia([
  { alumnoId: ID_LUCIA, estado: 'PUNTUAL', horaLlegada: '18:04' },
  { alumnoId: ID_MARIO, estado: 'TARDE', horaLlegada: '18:15' },
  { alumnoId: ID_ANA, estado: 'FALTA', horaLlegada: null },
  { alumnoId: ID_BETO, estado: 'SIN_REGISTRO', horaLlegada: null },
]);

function servidor(rutas: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ENTRENADOR') }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: HORARIO }),
    [RUTA_ASISTENCIA]: () => ({ estado: 200, cuerpo: ASISTENCIA }),
    'GET /api/mi-horario/clases-particulares': () => ({
      estado: 200,
      cuerpo: { hoy: '2026-11-30', clasesParticulares: [] },
    }),
    'GET /api/mi-horario/cierres': () => ({ estado: 200, cuerpo: { hoy: '2026-11-30', cierres: [] } }),
    'GET /api/mi-horario/recuperaciones': () => ({ estado: 200, cuerpo: { hoy: '2026-11-30', recuperaciones: [] } }),
    ...rutas,
  });
}

function filaDe(nombre: string): HTMLElement {
  const fila = within(screen.getByRole('list', { name: 'Alumnos de la clase' }))
    .getAllByRole('listitem')
    .find((candidata) => candidata.textContent?.includes(nombre));
  if (!fila) throw new Error(`No hay fila de ${nombre}`);
  return fila;
}

async function abrirLaClaseDeHoy() {
  const usuario = userEvent.setup();
  const lista = await screen.findByRole('list', { name: 'Clases de hoy' });
  await usuario.click(within(lista).getByRole('button', { name: /18:00 a 19:00/ }));
  await screen.findByRole('list', { name: 'Alumnos de la clase' });
  return usuario;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('«Hoy»: la asistencia en la lista de la clase (criterio 38)', () => {
  it('cada alumno lleva junto a su nivel «Puntual · 18:04», «Tarde · 18:15», «Falta» o «Sin registro», con el texto como significado', async () => {
    const api = servidor();
    mostrar('/panel/mi-horario');
    await abrirLaClaseDeHoy();
    await waitFor(() => expect(within(filaDe('Prado Quispe')).getByText('Puntual · 18:04')).toBeInTheDocument());
    expect(within(filaDe('Rojas Díaz')).getByText('Tarde · 18:15')).toBeInTheDocument();
    expect(within(filaDe('Soto Vega')).getByText('Falta')).toBeInTheDocument();
    expect(within(filaDe('Gil Mora')).getByText('Sin registro')).toBeInTheDocument();
    expect(llamadas(api, RUTA_ASISTENCIA)).toHaveLength(1);
  });

  it('el color refuerza el estado: verde, ámbar, rojo y gris', async () => {
    servidor();
    mostrar('/panel/mi-horario');
    await abrirLaClaseDeHoy();
    const insignia = async (nombre: string, texto: string) =>
      (await within(filaDe(nombre)).findByText(texto)).className;
    expect(await insignia('Prado Quispe', 'Puntual · 18:04')).toContain('bg-exito-fondo');
    expect(await insignia('Rojas Díaz', 'Tarde · 18:15')).toContain('bg-atencion-fondo');
    expect(await insignia('Soto Vega', 'Falta')).toContain('bg-error-fondo');
    expect(await insignia('Gil Mora', 'Sin registro')).toContain('bg-hundido');
  });

  it('un alumno que está en la lista y no en la asistencia sale sin estado', async () => {
    servidor();
    mostrar('/panel/mi-horario');
    await abrirLaClaseDeHoy();
    await within(filaDe('Prado Quispe')).findByText('Puntual · 18:04');
    const carla = filaDe('Vera Luna');
    expect(carla).not.toHaveTextContent(/Puntual|Tarde|Falta|Sin registro/);
    expect(carla).toHaveTextContent('Carla Vera Luna');
  });

  it('lo demás de la lista no cambia: nombre con enlace a su ficha, edad, nivel y «Aviso médico»; sin datos médicos nuevos', async () => {
    servidor();
    mostrar('/panel/mi-horario');
    await abrirLaClaseDeHoy();
    const lucia = filaDe('Prado Quispe');
    await within(lucia).findByText('Puntual · 18:04');
    expect(within(lucia).getByRole('link', { name: 'Lucía Fernanda Prado Quispe' })).toHaveAttribute(
      'href',
      `/panel/mis-alumnos/${ID_LUCIA}`,
    );
    expect(lucia).toHaveTextContent('11 años · Intermedio');
    expect(within(lucia).getByText('Aviso médico')).toBeInTheDocument();
    expect(within(filaDe('Rojas Díaz')).queryByText('Aviso médico')).not.toBeInTheDocument();
  });

  it('sobre las listas de hoy está «Asistencia de hoy» con el botón «Actualizar»', async () => {
    servidor();
    mostrar('/panel/mi-horario');
    const zona = await screen.findByRole('region', { name: 'Asistencia de hoy' });
    expect(within(zona).getByText('Asistencia de hoy')).toBeInTheDocument();
    expect(within(zona).getByRole('button', { name: 'Actualizar' })).toBeInTheDocument();
    // Está sobre la lista de las clases de hoy.
    const lista = await screen.findByRole('list', { name: 'Clases de hoy' });
    expect(zona.compareDocumentPosition(lista) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('«Actualizar» vuelve a pedir la asistencia y muestra lo nuevo (la secretaria registró a Beto)', async () => {
    let llamada = 0;
    const api = servidor({
      [RUTA_ASISTENCIA]: () => {
        llamada += 1;
        return {
          estado: 200,
          cuerpo:
            llamada === 1
              ? ASISTENCIA
              : asistencia([
                  { alumnoId: ID_LUCIA, estado: 'PUNTUAL', horaLlegada: '18:04' },
                  { alumnoId: ID_BETO, estado: 'PUNTUAL', horaLlegada: '18:09' },
                ]),
        };
      },
    });
    mostrar('/panel/mi-horario');
    const usuario = await abrirLaClaseDeHoy();
    await within(filaDe('Gil Mora')).findByText('Sin registro');
    await usuario.click(screen.getByRole('button', { name: 'Actualizar' }));
    await within(filaDe('Gil Mora')).findByText('Puntual · 18:09');
    expect(llamadas(api, RUTA_ASISTENCIA)).toHaveLength(2);
    // Los que ya no están en la respuesta salen sin estado.
    expect(filaDe('Soto Vega')).not.toHaveTextContent(/Falta/);
  });

  it('la asistencia se vuelve a pedir al volver a la pestaña', async () => {
    const api = servidor();
    mostrar('/panel/mi-horario');
    await abrirLaClaseDeHoy();
    await within(filaDe('Prado Quispe')).findByText('Puntual · 18:04');
    expect(llamadas(api, RUTA_ASISTENCIA)).toHaveLength(1);
    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(llamadas(api, RUTA_ASISTENCIA)).toHaveLength(2));
  });
});

describe('«Semana» y los otros días (criterio 38)', () => {
  it('«Semana» muestra la asistencia en la clase de hoy y no en las de otros días', async () => {
    servidor({
      // Aunque la respuesta trajera otra clase (la API no lo hace), solo las de hoy la muestran.
      [RUTA_ASISTENCIA]: () => ({
        estado: 200,
        cuerpo: {
          ...ASISTENCIA,
          clases: [
            ...ASISTENCIA.clases,
            { claseId: C_MIERCOLES, alumnos: [{ alumnoId: ID_MARIO, estado: 'FALTA', horaLlegada: null }] },
          ],
        },
      }),
    });
    mostrar('/panel/mi-horario');
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole('tab', { name: 'Semana' }));
    expect(screen.getByRole('region', { name: 'Asistencia de hoy' })).toBeInTheDocument();
    const lunes = screen.getByRole('region', { name: 'Lunes' });
    const miercoles = screen.getByRole('region', { name: 'Miércoles' });
    await usuario.click(within(lunes).getByRole('button', { name: /18:00 a 19:00/ }));
    await within(within(lunes).getByRole('list', { name: 'Alumnos de la clase' })).findByText('Puntual · 18:04');
    await usuario.click(within(miercoles).getByRole('button', { name: /19:00 a 20:00/ }));
    const listaDelMiercoles = within(miercoles).getByRole('list', { name: 'Alumnos de la clase' });
    expect(listaDelMiercoles).toHaveTextContent('Mario Rojas Díaz');
    expect(listaDelMiercoles).not.toHaveTextContent(/Puntual|Tarde|Falta|Sin registro/);
  });

  it('una asistencia de otro día (cerca de la medianoche) no se junta con el horario', async () => {
    servidor({
      [RUTA_ASISTENCIA]: () => ({ estado: 200, cuerpo: { ...ASISTENCIA, hoy: '2026-12-01', diaSemanaHoy: 2 } }),
    });
    mostrar('/panel/mi-horario');
    await abrirLaClaseDeHoy();
    await new Promise((resolver) => setTimeout(resolver, 50));
    expect(within(filaDe('Prado Quispe')).queryByText(/Puntual/)).not.toBeInTheDocument();
  });

  it('sin clases hoy no hay «Asistencia de hoy»', async () => {
    servidor({ [RUTA_HORARIO]: () => ({ estado: 200, cuerpo: { ...HORARIO, diaSemanaHoy: 2 } }) });
    mostrar('/panel/mi-horario');
    expect(await screen.findByText('Hoy no tienes clases')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Asistencia de hoy' })).not.toBeInTheDocument();
  });
});

describe('si la asistencia no llega (criterio 38)', () => {
  it('las listas se ven como siempre y aparece «No pudimos cargar la asistencia de hoy.»', async () => {
    servidor({ [RUTA_ASISTENCIA]: () => ({ estado: 500, cuerpo: { codigo: 'ERROR_INTERNO', mensaje: 'x' } }) });
    mostrar('/panel/mi-horario');
    await abrirLaClaseDeHoy();
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar la asistencia de hoy.');
    expect(filaDe('Prado Quispe')).toHaveTextContent('Aviso médico');
    expect(screen.getByRole('list', { name: 'Alumnos de la clase' })).not.toHaveTextContent(
      /Puntual|Tarde|Falta|Sin registro/,
    );
    // «Actualizar» sigue ahí para reintentar.
    expect(screen.getByRole('button', { name: 'Actualizar' })).toBeEnabled();
  });

  it('«Actualizar» reintenta y, si llega, quita el aviso y muestra los estados', async () => {
    let llamada = 0;
    servidor({
      [RUTA_ASISTENCIA]: () => {
        llamada += 1;
        return llamada === 1
          ? { estado: 500, cuerpo: { codigo: 'ERROR_INTERNO', mensaje: 'x' } }
          : { estado: 200, cuerpo: ASISTENCIA };
      },
    });
    mostrar('/panel/mi-horario');
    const usuario = await abrirLaClaseDeHoy();
    await screen.findByText('No pudimos cargar la asistencia de hoy.');
    await usuario.click(screen.getByRole('button', { name: 'Actualizar' }));
    await within(filaDe('Prado Quispe')).findByText('Puntual · 18:04');
    expect(screen.queryByText('No pudimos cargar la asistencia de hoy.')).not.toBeInTheDocument();
  });

  it('si falla al actualizar, se conserva lo que ya se veía y se avisa', async () => {
    let llamada = 0;
    servidor({
      [RUTA_ASISTENCIA]: () => {
        llamada += 1;
        return llamada === 1
          ? { estado: 200, cuerpo: ASISTENCIA }
          : { estado: 500, cuerpo: { codigo: 'ERROR_INTERNO', mensaje: 'x' } };
      },
    });
    mostrar('/panel/mi-horario');
    const usuario = await abrirLaClaseDeHoy();
    await within(filaDe('Prado Quispe')).findByText('Puntual · 18:04');
    await usuario.click(screen.getByRole('button', { name: 'Actualizar' }));
    await screen.findByText('No pudimos cargar la asistencia de hoy.');
    expect(within(filaDe('Prado Quispe')).getByText('Puntual · 18:04')).toBeInTheDocument();
  });
});
