import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { llamadas, type Manejador, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';

// Spec 025b, criterio 30 (pruebas no protegidas, de componentes): la vista por clase de `/panel/alumnos`: el selector «Clase», `?clase={id}&mes=siguiente`
// en la dirección, la cabecera con «Mes en curso» / «Mes siguiente», la insignia «Pago pendiente», la fila del cliente de una inscripción nueva sin enlace ni
// menú, y «No encontramos esa clase.». La API se simula: qué personas ocupan cupo lo decide el servidor (criterios 25 a 29).

const RUTA_LISTA = 'POST /api/alumnos/lista';
const RUTA_CLASES = 'GET /api/alumnos/clases';
const ID_LUNES = 'c1111111-1111-4111-8111-111111111111';
const ID_MIERCOLES = 'c2222222-2222-4222-8222-222222222222';
const ID_INACTIVA = 'c3333333-3333-4333-8333-333333333333';
const ID_LUCIA = '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f70';
const ID_MARIO = 'a2222222-2222-4222-8222-222222222222';
const ID_ANA = 'a3333333-3333-4333-8333-333333333333';

const LUCIA = {
  id: ID_LUCIA,
  nombres: 'Lucía Fernanda',
  apellidos: 'Prado Quispe',
  estado: 'ALUMNO_ACTIVO',
  nivel: 'BASICO',
  mensualidad: 'AL_DIA',
  tieneFoto: true,
  pagoPendiente: false,
};
const MARIO = {
  id: ID_MARIO,
  nombres: 'Mario',
  apellidos: 'Rojas Díaz',
  estado: 'ALUMNO_ACTIVO',
  nivel: 'BASICO',
  mensualidad: 'PENDIENTE_VERIFICACION',
  tieneFoto: false,
  pagoPendiente: true,
};
const ANA = {
  id: ID_ANA,
  nombres: 'Ana Sofía',
  apellidos: 'Soto Vega',
  estado: 'CLIENTE',
  nivel: 'BASICO',
  mensualidad: null,
  tieneFoto: false,
  pagoPendiente: true,
};

const CLASE_LUNES = {
  id: ID_LUNES,
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '18:00',
  horaFin: '19:00',
  activo: true,
};

const CLASES = {
  mes: '2026-11',
  clases: [
    { id: ID_LUNES, nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00', total: 3, pagoPendiente: 2 },
    {
      id: ID_MIERCOLES,
      nivel: 'AVANZADO',
      diaSemana: 3,
      horaInicio: '19:00',
      horaFin: '20:00',
      total: 0,
      pagoPendiente: 0,
    },
  ],
};

function lista(alumnos: unknown[], extra: Record<string, unknown> = {}) {
  return { mes: '2026-11', pagina: 1, porPagina: 50, total: alumnos.length, clase: null, alumnos, ...extra };
}

/** Responde como la API: con `claseId`, la lista de esa clase (el mes pedido en `mes`); sin él, la lista general. */
function servidor(rutas: Record<string, Manejador> = {}, rol: 'ADMIN' | 'SECRETARIA' = 'SECRETARIA') {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    'GET /api/mi-academia': () => ({
      estado: 200,
      cuerpo: { academia: { nombre: 'Academia de Natación Los Delfines', nombreCorto: 'delfines', telefono: null } },
    }),
    [RUTA_CLASES]: () => ({ estado: 200, cuerpo: CLASES }),
    [RUTA_LISTA]: (cuerpo) => {
      const consulta = cuerpo as { claseId?: string; mes?: string };
      if (!consulta.claseId) return { estado: 200, cuerpo: lista([LUCIA]) };
      if (consulta.claseId !== ID_LUNES) return { estado: 200, cuerpo: lista([], { clase: null }) };
      const mes = consulta.mes === 'SIGUIENTE' ? '2026-12' : '2026-11';
      return { estado: 200, cuerpo: lista([LUCIA, MARIO, ANA], { mes, clase: CLASE_LUNES }) };
    },
    ...rutas,
  });
}

function filaDe(nombre: string): HTMLElement {
  const fila = within(screen.getByRole('list', { name: 'Alumnos encontrados' }))
    .getAllByRole('listitem')
    .find((candidata) => candidata.textContent?.includes(nombre));
  if (!fila) throw new Error(`No hay fila de ${nombre}`);
  return fila;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('el selector «Clase» (criterio 30)', () => {
  it('lista «Todas» y las clases con su día, hora y nivel, y empieza en «Todas» con la lista general', async () => {
    const api = servidor();
    mostrar('/panel/alumnos');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    await screen.findByRole('option', { name: 'Lunes 18:00 a 19:00 · Básico' });
    // El selector se vuelve a buscar: la página puede redibujarse al llegar los datos de la academia.
    const selector = screen.getByRole('combobox', { name: 'Clase' });
    expect(
      within(selector)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Todas', 'Lunes 18:00 a 19:00 · Básico', 'Miércoles 19:00 a 20:00 · Avanzado']);
    expect(selector).toHaveValue('');
    expect(llamadas(api, RUTA_LISTA)).toEqual([{ pagina: 1 }]);
    expect(screen.queryByRole('group', { name: 'Mes de la clase' })).not.toBeInTheDocument();
  });

  it('elegir una clase la pone en la dirección y pide la vista de esa clase; «Todas» la quita', async () => {
    const api = servidor();
    mostrar('/panel/alumnos');
    const usuario = userEvent.setup();
    await screen.findByRole('option', { name: 'Lunes 18:00 a 19:00 · Básico' });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Clase' }), 'Lunes 18:00 a 19:00 · Básico');
    await screen.findByRole('heading', { level: 2, name: /Alumnos de la clase Básico/ });
    expect(rutaActual()).toBe(`/panel/alumnos?clase=${ID_LUNES}`);
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ claseId: ID_LUNES, pagina: 1 });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Clase' }), 'Todas');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(rutaActual()).toBe('/panel/alumnos');
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ pagina: 1 });
  });

  it('si las clases no llegan, el selector queda con «Todas» y la lista funciona', async () => {
    servidor({ [RUTA_CLASES]: () => ({ estado: 500, cuerpo: { codigo: 'ERROR_INTERNO', mensaje: 'x' } }) });
    mostrar('/panel/alumnos');
    const selector = await screen.findByRole('combobox', { name: 'Clase' });
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(
      within(selector)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Todas']);
  });

  it('una clase de la dirección que no está entre las activas (inactiva) se ve elegida con su texto', async () => {
    const inactiva = {
      ...CLASE_LUNES,
      id: ID_INACTIVA,
      activo: false,
      diaSemana: 5,
      horaInicio: '07:00',
      horaFin: '08:00',
    };
    servidor({ [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista([LUCIA], { clase: inactiva }) }) });
    mostrar(`/panel/alumnos?clase=${ID_INACTIVA}`);
    await screen.findByRole('heading', { level: 2, name: /Alumnos de la clase Básico del viernes de 07:00 a 08:00/ });
    expect(screen.getByRole('combobox', { name: 'Clase' })).toHaveValue(ID_INACTIVA);
    expect(screen.getByRole('option', { name: 'Viernes 07:00 a 08:00 · Básico' })).toBeInTheDocument();
    expect(screen.getByText('Inactiva')).toBeInTheDocument();
  });
});

describe('la vista de la clase (criterio 30)', () => {
  it('muestra «Alumnos de la clase Básico del lunes de 18:00 a 19:00 · Noviembre de 2026» y el mes en curso marcado', async () => {
    const api = servidor();
    mostrar(`/panel/alumnos?clase=${ID_LUNES}`);
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Alumnos de la clase Básico del lunes de 18:00 a 19:00 · Noviembre de 2026',
      }),
    ).toBeInTheDocument();
    const mes = screen.getByRole('group', { name: 'Mes de la clase' });
    expect(within(mes).getByRole('button', { name: 'Mes en curso' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(mes).getByRole('button', { name: 'Mes siguiente' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('combobox', { name: 'Clase' })).toHaveValue(ID_LUNES);
    expect(llamadas(api, RUTA_LISTA)).toEqual([{ claseId: ID_LUNES, pagina: 1 }]);
    expect(screen.getByRole('status')).toHaveTextContent('3 alumnos');
  });

  it('«Mes siguiente» agrega &mes=siguiente a la dirección, pide SIGUIENTE y cambia el mes del título; «Mes en curso» lo quita', async () => {
    const api = servidor();
    mostrar(`/panel/alumnos?clase=${ID_LUNES}`);
    const usuario = userEvent.setup();
    await screen.findByRole('heading', { level: 2, name: /Noviembre de 2026/ });
    await usuario.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    await screen.findByRole('heading', { level: 2, name: /Diciembre de 2026/ });
    expect(rutaActual()).toBe(`/panel/alumnos?clase=${ID_LUNES}&mes=siguiente`);
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ claseId: ID_LUNES, mes: 'SIGUIENTE', pagina: 1 });
    expect(screen.getByRole('button', { name: 'Mes siguiente' })).toHaveAttribute('aria-pressed', 'true');
    await usuario.click(screen.getByRole('button', { name: 'Mes en curso' }));
    await screen.findByRole('heading', { level: 2, name: /Noviembre de 2026/ });
    expect(rutaActual()).toBe(`/panel/alumnos?clase=${ID_LUNES}`);
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ claseId: ID_LUNES, pagina: 1 });
  });

  it('una dirección con &mes=siguiente abre el mes siguiente', async () => {
    const api = servidor();
    mostrar(`/panel/alumnos?clase=${ID_LUNES}&mes=siguiente`);
    await screen.findByRole('heading', { level: 2, name: /Diciembre de 2026/ });
    expect(llamadas(api, RUTA_LISTA)).toEqual([{ claseId: ID_LUNES, mes: 'SIGUIENTE', pagina: 1 }]);
    expect(screen.getByRole('button', { name: 'Mes siguiente' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('un mes sin clase en la dirección se ignora', async () => {
    const api = servidor();
    mostrar('/panel/alumnos?mes=siguiente');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(llamadas(api, RUTA_LISTA)).toEqual([{ pagina: 1 }]);
  });

  it('un ?clase= que no es un UUID se ignora: lista general y sin cabecera', async () => {
    const api = servidor();
    mostrar('/panel/alumnos?clase=no-es-un-id&mes=siguiente');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(llamadas(api, RUTA_LISTA)).toEqual([{ pagina: 1 }]);
    expect(screen.queryByRole('group', { name: 'Mes de la clase' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Clase' })).toHaveValue('');
  });

  it('«Quitar filtros» deja la clase y su mes y quita lo demás; con la clase sola no aparece', async () => {
    servidor();
    mostrar(`/panel/alumnos?clase=${ID_LUNES}&mes=siguiente&nivel=BASICO`);
    const usuario = userEvent.setup();
    await screen.findByRole('heading', { level: 2, name: /Diciembre de 2026/ });
    await usuario.click(screen.getByRole('button', { name: 'Quitar filtros' }));
    await screen.findByRole('heading', { level: 2, name: /Diciembre de 2026/ });
    expect(rutaActual()).toBe(`/panel/alumnos?clase=${ID_LUNES}&mes=siguiente`);
    expect(screen.queryByRole('button', { name: 'Quitar filtros' })).not.toBeInTheDocument();
  });

  it('los demás filtros siguen valiendo con la clase y conservan la clase en la dirección', async () => {
    const api = servidor();
    mostrar(`/panel/alumnos?clase=${ID_LUNES}`);
    const usuario = userEvent.setup();
    await screen.findByRole('heading', { level: 2, name: /Noviembre de 2026/ });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Nivel' }), 'Básico');
    await screen.findByRole('button', { name: 'Quitar filtros' });
    expect(rutaActual()).toBe(`/panel/alumnos?clase=${ID_LUNES}&nivel=BASICO`);
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ nivel: 'BASICO', claseId: ID_LUNES, pagina: 1 });
  });

  it('una clase sin alumnos dice que no tiene alumnos en el mes', async () => {
    servidor({ [RUTA_LISTA]: () => ({ estado: 200, cuerpo: lista([], { clase: CLASE_LUNES }) }) });
    mostrar(`/panel/alumnos?clase=${ID_LUNES}`);
    expect(await screen.findByText('Esta clase no tiene alumnos en este mes.')).toBeInTheDocument();
  });
});

describe('las filas de la vista de la clase (criterio 30)', () => {
  it('la matrícula con el pago pendiente lleva la insignia «Pago pendiente» y la pagada no', async () => {
    servidor();
    mostrar(`/panel/alumnos?clase=${ID_LUNES}`);
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(within(filaDe('Rojas Díaz, Mario')).getByText('Pago pendiente')).toBeInTheDocument();
    expect(within(filaDe('Prado Quispe, Lucía Fernanda')).queryByText('Pago pendiente')).not.toBeInTheDocument();
    // Un alumno con pago pendiente sigue teniendo su ficha y su menú.
    expect(within(filaDe('Rojas Díaz, Mario')).getByRole('link', { name: 'Rojas Díaz, Mario' })).toHaveAttribute(
      'href',
      `/panel/alumnos/${ID_MARIO}`,
    );
    expect(within(filaDe('Rojas Díaz, Mario')).getByRole('button', { name: /^Acciones de / })).toBeInTheDocument();
  });

  it('el cliente de una inscripción nueva no tiene enlace a la ficha ni menú «Acciones»: dice «Inscripción nueva», «Pago pendiente» y lleva a Solicitudes', async () => {
    servidor();
    mostrar(`/panel/alumnos?clase=${ID_LUNES}`);
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    const fila = filaDe('Soto Vega, Ana Sofía');
    expect(within(fila).getByText('Soto Vega, Ana Sofía')).toBeInTheDocument();
    expect(within(fila).getByText('Inscripción nueva')).toBeInTheDocument();
    expect(within(fila).getByText('Pago pendiente')).toBeInTheDocument();
    expect(within(fila).queryByRole('button', { name: /Acciones/ })).not.toBeInTheDocument();
    const enlaces = within(fila).getAllByRole('link');
    expect(enlaces).toHaveLength(1);
    expect(enlaces[0]).toHaveAccessibleName('Ver en Solicitudes');
    expect(enlaces[0]).toHaveAttribute('href', '/panel/solicitudes');
    expect(within(fila).queryByText('Cliente')).not.toBeInTheDocument();
    expect(within(fila).queryByText('Sin mensualidad')).not.toBeInTheDocument();
  });

  it('«Ver en Solicitudes» lleva a /panel/solicitudes sin datos en la dirección', async () => {
    servidor({ 'GET /api/solicitudes': () => ({ estado: 200, cuerpo: { solicitudes: [], total: 0 } }) });
    mostrar(`/panel/alumnos?clase=${ID_LUNES}`);
    const usuario = userEvent.setup();
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    await usuario.click(within(filaDe('Soto Vega, Ana Sofía')).getByRole('link', { name: 'Ver en Solicitudes' }));
    expect(rutaActual()).toBe('/panel/solicitudes');
  });
});

describe('una clase que no existe (criterio 30)', () => {
  it('con clase: null dice «No encontramos esa clase.» con «Ver todos los alumnos», que vuelve a la lista general', async () => {
    const api = servidor();
    mostrar(`/panel/alumnos?clase=${ID_MIERCOLES}`);
    expect(await screen.findByText('No encontramos esa clase.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Mes de la clase' })).not.toBeInTheDocument();
    expect(screen.queryByText('Todavía no hay alumnos.')).not.toBeInTheDocument();
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole('link', { name: 'Ver todos los alumnos' }));
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(rutaActual()).toBe('/panel/alumnos');
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({ pagina: 1 });
    expect(screen.queryByText('No encontramos esa clase.')).not.toBeInTheDocument();
  });

  it('al pasar de la clase a «Todas» no se muestra «No encontramos esa clase.» mientras llega la lista', async () => {
    servidor();
    mostrar(`/panel/alumnos?clase=${ID_LUNES}`);
    const usuario = userEvent.setup();
    await screen.findByRole('heading', { level: 2, name: /Alumnos de la clase/ });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Clase' }), 'Todas');
    expect(screen.queryByText('No encontramos esa clase.')).not.toBeInTheDocument();
    await screen.findByText('1 alumno');
  });
});

describe('quién ve la vista (criterio 30)', () => {
  it('el administrador también la ve', async () => {
    servidor({}, 'ADMIN');
    mostrar(`/panel/alumnos?clase=${ID_LUNES}`);
    expect(await screen.findByRole('heading', { level: 2, name: /Alumnos de la clase Básico/ })).toBeInTheDocument();
  });
});

// Spec 038b, criterio 39: la vista por día y hora (`?dia=&hora=&grupo=`): el grupo «Sin entrenador asignado» (`id: null`) y toda la hora.
describe('la vista por día y hora (038b, criterio 39)', () => {
  const CLASES_CON_GRUPO = {
    mes: '2026-11',
    clases: [
      ...CLASES.clases,
      {
        id: null,
        nivel: 'INTERMEDIO',
        diaSemana: 2,
        horaInicio: '07:00',
        horaFin: '08:00',
        total: 2,
        pagoPendiente: 0,
      },
    ],
  };
  const conGrupo = () =>
    servidor({
      [RUTA_CLASES]: () => ({ estado: 200, cuerpo: CLASES_CON_GRUPO }),
      [RUTA_LISTA]: (cuerpo) => {
        const { horario } = cuerpo as { horario?: unknown };
        return { estado: 200, cuerpo: horario ? lista([LUCIA]) : lista([LUCIA, MARIO]) };
      },
    });

  it('elegir un grupo sin entrenador pide su nivel, día y hora, y lo dice en el título', async () => {
    const api = conGrupo();
    mostrar('/panel/alumnos');
    const usuario = userEvent.setup();
    const opcion = 'Martes 07:00 a 08:00 · Intermedio · Sin entrenador asignado';
    await screen.findByRole('option', { name: opcion });
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Clase' }), opcion);
    expect(
      await screen.findByRole('heading', {
        name: 'Alumnos de Intermedio del martes de 07:00 a 08:00 · Noviembre de 2026 · Sin entrenador asignado',
      }),
    ).toBeInTheDocument();
    expect(rutaActual()).toBe('/panel/alumnos?dia=2&hora=07%3A00&grupo=INTERMEDIO');
    expect(llamadas(api, RUTA_LISTA).at(-1)).toEqual({
      horario: { diaSemana: 2, horaInicio: '07:00', nivel: 'INTERMEDIO' },
      pagina: 1,
    });
    expect(screen.queryByText('No encontramos esa clase.')).not.toBeInTheDocument();
  });

  it('sin grupo pide toda la hora, y el mes siguiente con «SIGUIENTE»', async () => {
    const api = conGrupo();
    mostrar('/panel/alumnos?dia=1&hora=18%3A00&mes=siguiente');
    expect(await screen.findByRole('heading', { name: /^Alumnos del lunes de 18:00 a 19:00 ·/ })).toBeInTheDocument();
    expect(llamadas(api, RUTA_LISTA)).toEqual([
      { horario: { diaSemana: 1, horaInicio: '18:00' }, mes: 'SIGUIENTE', pagina: 1 },
    ]);
    expect(screen.getByRole('combobox', { name: 'Clase' })).toHaveValue('1|18:00|');
  });

  it('una dirección con un día o una hora que no existen muestra toda la lista', async () => {
    const api = conGrupo();
    mostrar('/panel/alumnos?dia=7&hora=25%3A00');
    await screen.findByRole('list', { name: 'Alumnos encontrados' });
    expect(llamadas(api, RUTA_LISTA)).toEqual([{ pagina: 1 }]);
  });
});
