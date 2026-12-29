import { type Clase, DIAS_SEMANA, NOMBRE_DIA } from '@aquagestion/contratos';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GrillaSemanal, type OcupacionDeLaSemana } from './GrillaSemanal';

// Spec 021e, criterios 177, 178 y 202: el selector de día del celular con el nombre completo de cada día como texto visible, y el nombre accesible de
// cada botón de clase, que empieza como siempre y termina con el texto que se ve (WCAG 2.5.3, PQ-E1). Se monta la grilla sola, con un reloj fijo:
// el día que el selector elige al empezar es el de hoy en Lima.

const C1 = 'c1111111-1111-4111-8111-111111111111';
const C2 = 'c2222222-2222-4222-8222-222222222222';
const C3 = 'c3333333-3333-4333-8333-333333333333';
const C4 = 'c4444444-4444-4444-8444-444444444444';

const MARIO = {
  id: 'e1111111-1111-4111-8111-111111111111',
  nombres: 'Mario Andrés',
  apellidos: 'Castro Vega',
  activo: true,
};
const LUIS = { id: 'e3333333-3333-4333-8333-333333333333', nombres: 'Luis', apellidos: 'Vega Díaz', activo: false };

function clase(extra: Partial<Clase>): Clase {
  return {
    id: C1,
    nivel: 'BASICO',
    diaSemana: 1,
    horaInicio: '18:00',
    horaFin: '19:00',
    activo: true,
    vigenciaInicio: null,
    vigenciaFin: null,
    entrenador: MARIO,
    ...extra,
  };
}

const ACTIVA = clase({});
const INACTIVA = clase({
  id: C2,
  nivel: 'INTERMEDIO',
  diaSemana: 2,
  horaInicio: '09:00',
  horaFin: '10:00',
  activo: false,
});
const ENTRENADOR_INACTIVO = clase({
  id: C3,
  nivel: 'AVANZADO',
  diaSemana: 3,
  horaInicio: '08:00',
  horaFin: '09:00',
  entrenador: LUIS,
});
const LAS_DOS = clase({
  id: C4,
  diaSemana: 5,
  horaInicio: '19:00',
  horaFin: '20:00',
  activo: false,
  entrenador: LUIS,
});
const CLASES = [ACTIVA, INACTIVA, ENTRENADOR_INACTIVO, LAS_DOS];

const OCUPACION: OcupacionDeLaSemana = {
  horas: [
    { diaSemana: 1, horaInicio: '18:00', horaFin: '19:00', cupo: 30, ocupados: 28, libres: 2 },
    { diaSemana: 3, horaInicio: '08:00', horaFin: '09:00', cupo: 20, ocupados: 22, libres: 0 },
    { diaSemana: 4, horaInicio: '07:00', horaFin: '08:00', cupo: null, ocupados: 3, libres: 0 },
  ],
  clases: [
    { claseId: C1, inscritos: 28 },
    { claseId: C2, inscritos: 0 },
    { claseId: C3, inscritos: 22 },
    { claseId: C4, inscritos: 5 },
  ],
  sinClase: [
    { nivel: 'BASICO', diaSemana: 2, horaInicio: '07:00', horaFin: '08:00', meses: ['2026-11'], alumnos: 1 },
    { nivel: 'AVANZADO', diaSemana: 6, horaInicio: '10:00', horaFin: '11:00', meses: ['2026-12'], alumnos: 4 },
  ],
};

beforeEach(() => {
  // Miércoles 25/11/2026 a las 12:00 en Lima (17:00 UTC): el selector empieza en el miércoles, sin depender de la hora del día en que corra la prueba.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-25T17:00:00.000Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

function dibujar(
  ocupacion: OcupacionDeLaSemana | null = OCUPACION,
  alCrear: (inicial: unknown) => void = () => undefined,
) {
  // Desde la 025b cada clase activa lleva el enlace «Ver alumnos»: necesita un enrutador.
  return render(
    <MemoryRouter>
      <GrillaSemanal
        clases={CLASES}
        alElegir={() => undefined}
        alCrear={alCrear}
        ocupacion={ocupacion ?? undefined}
        mesEnCurso="2026-11"
      />
    </MemoryRouter>,
  );
}

const selector = () => screen.getByRole('group', { name: 'Día de la semana' });

describe('selector de día del celular (criterio 177)', () => {
  it('tiene seis botones con el nombre completo del día como texto visible y como nombre accesible', () => {
    dibujar();
    const botones = within(selector()).getAllByRole('button');
    expect(botones).toHaveLength(6);
    DIAS_SEMANA.forEach((dia, i) => {
      const boton = botones[i];
      expect(boton).toHaveTextContent(new RegExp(`^${NOMBRE_DIA[dia]}$`));
      expect(boton).toHaveAccessibleName(NOMBRE_DIA[dia]);
      // El nombre accesible es el texto visible: no hay `aria-label` que lo cambie (label-content-name-mismatch).
      expect(boton).not.toHaveAttribute('aria-label');
    });
  });

  it('solo el día elegido tiene aria-pressed="true": al empezar, el de hoy en Lima', () => {
    dibujar();
    const botones = within(selector()).getAllByRole('button');
    expect(botones.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'true',
      'false',
      'false',
      'false',
    ]);
  });

  it('al pulsar otro día cambia el que está pulsado, y también la columna visible', async () => {
    dibujar();
    const usuario = userEvent.setup();
    await usuario.click(within(selector()).getByRole('button', { name: 'Sábado' }));
    const botones = within(selector()).getAllByRole('button');
    expect(botones.filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    expect(within(selector()).getByRole('button', { name: 'Sábado' })).toHaveAttribute('aria-pressed', 'true');
    for (const dia of DIAS_SEMANA) {
      const encabezado = screen.getByRole('columnheader', { name: NOMBRE_DIA[dia] });
      if (dia === 6) expect(encabezado.className).not.toContain('hidden');
      else expect(encabezado.className).toContain('hidden md:table-cell');
    }
  });

  it('recorre los seis días: cada uno queda pulsado y es el único', async () => {
    dibujar();
    const usuario = userEvent.setup();
    for (const dia of DIAS_SEMANA) {
      await usuario.click(within(selector()).getByRole('button', { name: NOMBRE_DIA[dia] }));
      const pulsados = within(selector())
        .getAllByRole('button')
        .filter((b) => b.getAttribute('aria-pressed') === 'true');
      expect(pulsados.map((b) => b.textContent)).toEqual([NOMBRE_DIA[dia]]);
    }
  });

  it('en domingo, que no tiene clases, empieza en el lunes', () => {
    // Domingo 29/11/2026 a las 12:00 en Lima.
    vi.setSystemTime(new Date('2026-11-29T17:00:00.000Z'));
    dibujar();
    expect(within(selector()).getByRole('button', { name: 'Lunes' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('columnheader', { name: 'Domingo' })).not.toBeInTheDocument();
  });

  it('sigue oculto desde 768 px (clase md:hidden)', () => {
    dibujar();
    expect(selector().className).toContain('md:hidden');
  });
});

/** El texto que se ve en un botón de clase, pieza por pieza: lo que tiene texto propio y no contiene otro elemento. */
function piezasVisibles(boton: HTMLElement): string[] {
  return Array.from(boton.querySelectorAll('span'))
    .filter((s) => s.children.length === 0 && s.textContent)
    .map((s) => s.textContent ?? '');
}

describe('botones de clase (criterio 178)', () => {
  it('el nombre accesible empieza como hoy y contiene el texto visible', () => {
    dibujar();
    const casos: Array<[RegExp, string[]]> = [
      [
        /^Editar la clase Básico del lunes de 18:00 a 19:00, entrenador Mario Castro, 28 inscritos/,
        ['Básico', 'Mario Castro', 'Inscritos 28'],
      ],
      [
        /^Editar la clase Intermedio del martes de 09:00 a 10:00, entrenador Mario Castro, 0 inscritos, inactiva/,
        ['Intermedio', 'Mario Castro', 'Inscritos 0', 'Inactiva'],
      ],
      [
        /^Editar la clase Avanzado del miércoles de 08:00 a 09:00, entrenador Luis Vega, 22 inscritos, entrenador inactivo/,
        ['Avanzado', 'Luis Vega', 'Inscritos 22', 'Entrenador inactivo'],
      ],
      [
        /^Editar la clase Básico del viernes de 19:00 a 20:00, entrenador Luis Vega, 5 inscritos, inactiva, entrenador inactivo/,
        ['Básico', 'Luis Vega', 'Inscritos 5', 'Inactiva', 'Entrenador inactivo'],
      ],
    ];
    for (const [comienzo, visibles] of casos) {
      const boton = screen.getByRole('button', { name: comienzo });
      const etiqueta = boton.getAttribute('aria-label') ?? '';
      // Lo que se ve, pieza por pieza, está dentro del nombre accesible (WCAG 2.5.3).
      expect(piezasVisibles(boton)).toEqual(visibles);
      for (const pieza of visibles) expect(etiqueta.toLowerCase()).toContain(pieza.toLowerCase());
    }
  });

  it('el texto del botón, tal como lo lee axe, está contenido en su nombre accesible (label-content-name-mismatch)', () => {
    dibujar();
    // `axe` une el texto de los bloques del botón sin ningún separador («BásicoMario CastroInscritos 28») salvo los espacios que el propio texto lleve; compara en
    // minúsculas y sin puntuación. En jsdom, `textContent` también los une sin separador: es la misma cuenta que hace `axe` en la E2E (`diseno.spec.ts`).
    const normalizar = (texto: string) =>
      texto
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
    const botones = screen.getAllByRole('button', { name: /^Editar la clase/ });
    expect(botones).toHaveLength(CLASES.length);
    for (const boton of botones) {
      const visible = normalizar(boton.textContent ?? '');
      const nombre = normalizar(boton.getAttribute('aria-label') ?? '');
      expect(visible, 'el botón tiene texto visible').not.toBe('');
      expect(nombre, `«${visible}» debe estar dentro de «${nombre}»`).toContain(visible);
    }
  });

  it('sin la ocupación, el botón no menciona inscritos ni aforo', () => {
    dibujar(null);
    const boton = screen.getByRole('button', { name: /^Editar la clase Básico del lunes de 18:00 a 19:00/ });
    const etiqueta = boton.getAttribute('aria-label') ?? '';
    expect(etiqueta).toBe(
      'Editar la clase Básico del lunes de 18:00 a 19:00, entrenador Mario Castro, Básico, Mario Castro',
    );
    expect(boton).not.toHaveTextContent(/Inscritos|Aforo/);
  });

  it('el texto visible no cambia: nivel, entrenador, ocupación y las insignias', () => {
    dibujar();
    const boton = screen.getByRole('button', { name: /^Editar la clase Básico del viernes/ });
    expect(boton).toHaveTextContent('Básico');
    expect(boton).toHaveTextContent('Luis Vega');
    expect(boton).toHaveTextContent('Inscritos 5');
    expect(boton).toHaveTextContent('Inactiva');
    expect(boton).toHaveTextContent('Entrenador inactivo');
  });
});

describe('cada bloque de la semana (038b, criterio 41)', () => {
  const celda = (dia: number, hora: string) =>
    screen
      .getByRole('rowheader', { name: new RegExp(`^${hora}`) })
      .closest('tr')
      ?.querySelectorAll('td')[dia - 1] as HTMLElement;

  it('dice «{ocupados} de {cupo}» o «Cerrada», también con gente', () => {
    dibujar();
    expect(celda(1, '18:00')).toHaveTextContent('28 de 30');
    expect(celda(3, '08:00')).toHaveTextContent('22 de 20');
    expect(celda(1, '06:00')).toHaveTextContent('Cerrada');
    expect(celda(4, '07:00')).toHaveTextContent('Cerrada · 3 ocupados');
  });

  it('sin la ocupación no dice cupo ni «Cerrada»', () => {
    dibujar(null);
    expect(screen.queryByText(/Cerrada|ocupados/)).not.toBeInTheDocument();
  });

  it('muestra los grupos sin entrenador con «Crear clase», que lleva el nivel, el día y la hora, y con su lista', async () => {
    const creadas: unknown[] = [];
    dibujar(OCUPACION, (inicial) => creadas.push(inicial));
    const martes = celda(2, '07:00');
    expect(martes).toHaveTextContent('Básico · Sin entrenador asignado · 1 alumno');
    const usuario = userEvent.setup();
    await usuario.click(
      within(martes).getByRole('button', { name: /^Crear clase de Básico del martes de 07:00 a 08:00/ }),
    );
    expect(creadas).toEqual([expect.objectContaining({ nivel: 'BASICO', diaSemana: 2, horaInicio: '07:00' })]);
    expect(within(martes).getByRole('link', { name: /^Ver alumnos de Básico/ })).toHaveAttribute(
      'href',
      '/panel/alumnos?dia=2&hora=07%3A00&grupo=BASICO',
    );
    // Un grupo que solo tiene gente el mes siguiente lo dice y lleva a ese mes.
    const sabado = celda(6, '10:00');
    expect(sabado).toHaveTextContent('Avanzado · Sin entrenador asignado · 4 alumnos');
    expect(sabado).toHaveTextContent('En diciembre de 2026');
    expect(within(sabado).getByRole('link', { name: /^Ver alumnos/ })).toHaveAttribute(
      'href',
      '/panel/alumnos?dia=6&hora=10%3A00&grupo=AVANZADO&mes=siguiente',
    );
  });
});
