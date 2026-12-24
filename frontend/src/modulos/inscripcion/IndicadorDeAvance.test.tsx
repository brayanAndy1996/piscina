import { textosConsentimiento, VERSION_CONSENTIMIENTOS, periodoDeMeses } from '@aquagestion/contratos';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Manejador, mostrar, simularApi, simularUrlLocal } from '../../pruebas-api';
import { ETIQUETA_PASO, type Paso, pasosDeInscripcion } from './campos';
import { IndicadorDeAvance } from './IndicadorDeAvance';

// Spec 021d, criterio 158 (pruebas no protegidas; criterio 130, DT-58 y DT-59): el indicador de avance de la inscripción. Un solo «Paso N de M», la barra
// decorativa, y la lista de pasos con un círculo decorativo por paso (el hecho con un check, el actual con un punto y el que falta vacío), el texto de cada `li`
// «{n}. {Etiqueta}» y `aria-current="step"` solo en el actual. Primero el componente solo y después la página, al avanzar y al volver.

function circulo(li: Element): HTMLElement {
  return li.querySelector(':scope > span[aria-hidden="true"]') as HTMLElement;
}

function elementosDePaso(): HTMLElement[] {
  return within(screen.getByRole('list')).getAllByRole('listitem');
}

describe('IndicadorDeAvance solo (criterio 130)', () => {
  const PASOS: Paso[] = ['datos', 'ficha', 'plan', 'foto', 'resumen'];
  // El componente solo dibuja los pasos que recibe: cinco bastan para sus estados.

  it('muestra un solo «Paso N de M» y una barra decorativa que no es un `progressbar`', () => {
    const { container } = render(<IndicadorDeAvance pasos={PASOS} paso="plan" />);
    expect(screen.getAllByText(/^Paso \d+ de \d+$/)).toHaveLength(1);
    expect(screen.getByText('Paso 3 de 5')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Avance de la inscripción' })).toBeInTheDocument();

    const pista = container.querySelector('nav > div[aria-hidden="true"]') as HTMLElement;
    expect(pista).toBeInTheDocument();
    expect(pista).toHaveClass('bg-hundido');
    expect(pista.textContent).toBe('');
    const relleno = pista.firstElementChild as HTMLElement;
    expect(relleno).toHaveClass('bg-aqua-profundo', 'transition-[width]', 'duration-500');
    expect(relleno.style.width).toBe('60%');
  });

  it('el relleno crece con el paso: 20 % en el primero y 100 % en el último', () => {
    const { container, rerender } = render(<IndicadorDeAvance pasos={PASOS} paso="datos" />);
    const relleno = () => container.querySelector('nav > div[aria-hidden="true"] > div') as HTMLElement;
    expect(relleno().style.width).toBe('20%');
    rerender(<IndicadorDeAvance pasos={PASOS} paso="resumen" />);
    expect(relleno().style.width).toBe('100%');
  });

  it('cada `li` dice «{n}. {Etiqueta}» y solo el actual lleva `aria-current="step"`', () => {
    const { container } = render(<IndicadorDeAvance pasos={PASOS} paso="plan" />);
    const pasos = elementosDePaso();
    expect(pasos.map((li) => li.textContent)).toEqual([
      '1. Datos personales del alumno',
      '2. Ficha médica',
      '3. Plan y horario',
      '4. Foto (opcional)',
      '5. Resumen y confirmación',
    ]);
    expect(pasos.map((li) => li.getAttribute('aria-current'))).toEqual([null, null, 'step', null, null]);
    expect(container.querySelectorAll('[aria-current]')).toHaveLength(1);
    // La lista es ordenada y cada texto sale de las etiquetas de los pasos.
    expect(screen.getByRole('list').tagName).toBe('OL');
    PASOS.forEach((paso, posicion) =>
      expect(pasos[posicion]!.textContent).toBe(`${posicion + 1}. ${ETIQUETA_PASO[paso]}`),
    );
  });

  it('el círculo del hecho lleva un check sobre aqua profundo, el del actual un punto con borde y el que falta va vacío', () => {
    render(<IndicadorDeAvance pasos={PASOS} paso="plan" />);
    const [datos, ficha, plan, foto, resumen] = elementosDePaso().map(circulo) as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    for (const hecho of [datos, ficha]) {
      expect(hecho).toHaveClass('bg-aqua-profundo', 'rounded-full');
      expect(hecho.querySelectorAll('svg')).toHaveLength(1);
      expect(hecho.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
    expect(plan).toHaveClass('ring-2', 'ring-aqua-profundo', 'rounded-full');
    expect(plan).not.toHaveClass('bg-aqua-profundo');
    expect(plan.querySelector('svg')).toBeNull();
    const punto = plan.firstElementChild as HTMLElement;
    expect(punto).toHaveClass('bg-aqua-profundo', 'rounded-full');
    for (const falta of [foto, resumen]) {
      expect(falta).toHaveClass('bg-hundido', 'rounded-full');
      expect(falta).not.toHaveClass('bg-aqua-profundo');
      expect(falta.querySelector('svg')).toBeNull();
      expect(falta.children).toHaveLength(0);
    }
  });

  it('todo círculo es decorativo y no tiene texto: el número vive solo en el texto del `li`', () => {
    render(<IndicadorDeAvance pasos={PASOS} paso="foto" />);
    for (const li of elementosDePaso()) {
      const decorativo = circulo(li);
      expect(decorativo).toHaveAttribute('aria-hidden', 'true');
      expect(decorativo.textContent).toBe('');
    }
    // Cuatro hechos más el actual: ningún número repetido en el árbol de accesibilidad.
    expect(screen.getAllByText(/^\d\. /)).toHaveLength(PASOS.length);
  });

  it('en el primer paso no hay hechos y en el último todos los anteriores lo están', () => {
    const { rerender } = render(<IndicadorDeAvance pasos={PASOS} paso="datos" />);
    expect(elementosDePaso().filter((li) => circulo(li).querySelector('svg'))).toHaveLength(0);
    expect(screen.getByText('Paso 1 de 5')).toBeInTheDocument();
    rerender(<IndicadorDeAvance pasos={PASOS} paso="resumen" />);
    expect(elementosDePaso().filter((li) => circulo(li).querySelector('svg'))).toHaveLength(4);
    expect(elementosDePaso()[4]).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('Paso 5 de 5')).toBeInTheDocument();
  });

  it.each([
    ['un menor', pasosDeInscripcion(true), 7],
    ['un adulto', pasosDeInscripcion(false), 6],
  ])('%s: %i pasos, un círculo por paso y «Paso 1 de N»', (_nombre, pasos, total) => {
    render(<IndicadorDeAvance pasos={pasos} paso={pasos[0] as Paso} />);
    expect(pasos).toHaveLength(total);
    expect(elementosDePaso()).toHaveLength(total);
    expect(screen.getByText(`Paso 1 de ${total}`)).toBeInTheDocument();
    expect(screen.getAllByText(/^Paso \d+ de \d+$/)).toHaveLength(1);
    expect(elementosDePaso()[0]!.textContent).toBe(`1. ${ETIQUETA_PASO[pasos[0] as Paso]}`);
  });

  it('con «Apoderado» la lista lo incluye en su lugar, antes de los datos del alumno', () => {
    render(<IndicadorDeAvance pasos={pasosDeInscripcion(true)} paso="apoderado" />);
    expect(elementosDePaso().map((li) => li.textContent)).toEqual([
      '1. ¿A quién inscribes?',
      '2. Apoderado',
      '3. Datos personales del alumno',
      '4. Ficha médica',
      '5. Plan y horario',
      '6. Foto (opcional)',
      '7. Resumen y confirmación',
    ]);
    expect(elementosDePaso()[1]).toHaveAttribute('aria-current', 'step');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// El indicador dentro de la página: avanza y vuelve con la lógica de siempre.
// ---------------------------------------------------------------------------------------------------------------------------------

const NOMBRE = 'Academia de Natación Los Delfines';
const P2 = 'a1111111-1111-4111-8111-111111111111';

const PLAN = {
  id: P2,
  nombre: 'Plan 2 veces',
  vecesPorSemana: 2,
  clasesPorMes: 8,
  duracionMinutos: 60,
  precio: '90.00',
  diasPermitidos: [1, 3],
  franjasPermitidas: ['17:00'],
  nivelesAplicables: ['BASICO'],
  vigenciaInicio: null,
  meses: ['2026-11'],
};

const OFERTA = {
  academia: { nombre: NOMBRE, telefono: null },
  mes: '2026-11',
  hoy: '2026-11-20',
  planes: [PLAN],
  horas: [
    { diaSemana: 1, horaInicio: '17:00', cuposRestantes: 5 },
    { diaSemana: 3, horaInicio: '17:00', cuposRestantes: 5 },
  ],
  consentimientos: {
    version: VERSION_CONSENTIMIENTOS,
    textos: textosConsentimiento(NOMBRE, { menor: false }),
    textosMenor: textosConsentimiento(NOMBRE, { menor: true }),
  },
};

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

function servidor(extra: Record<string, Manejador> = {}) {
  return simularApi({
    'GET /api/a/delfines/inscripcion/meses': () => ({
      estado: 200,
      cuerpo: {
        hoy: '2026-11-20',
        meses: [{ mes: '2026-11', fechaInicio: '2026-11-20', inscripcionHasta: '2026-11-30' }],
        aperturaMesSiguiente: '2026-11-26',
      },
    }),
    'GET /api/a/delfines': () => ({
      estado: 200,
      cuerpo: { nombreCorto: 'delfines', nombre: NOMBRE, telefono: null },
    }),
    'GET /api/a/delfines/inscripcion?mes=2026-11': () => ({ estado: 200, cuerpo: OFERTA }),
    'POST /api/a/delfines/inscripcion/cotizacion': () => ({ estado: 200, cuerpo: { cotizacion: COTIZACION } }),
    ...extra,
  });
}

function escribir(etiqueta: string, valor: string) {
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });
}

async function siguiente(user: ReturnType<typeof userEvent.setup>, titulo: string) {
  await user.click(screen.getByRole('button', { name: 'Siguiente' }));
  await screen.findByRole('heading', { name: titulo });
}

async function atras(user: ReturnType<typeof userEvent.setup>, titulo: string) {
  await user.click(screen.getByRole('button', { name: 'Atrás' }));
  await screen.findByRole('heading', { name: titulo });
}

/** El texto del `li` actual del indicador y cuántos `aria-current` hay. */
function actual(): { texto: string | null; cuantos: number } {
  const marcados = [...document.querySelectorAll('nav[aria-label="Avance de la inscripción"] [aria-current]')];
  return { texto: marcados[0]?.textContent ?? null, cuantos: marcados.length };
}

function unSoloPaso(texto: string) {
  expect(screen.getAllByText(/^Paso \d+ de \d+$/)).toHaveLength(1);
  expect(screen.getByText(texto)).toBeInTheDocument();
}

/** Responde a quién se inscribe (el primer paso) y queda en el que sigue. */
async function responderQuien(user: ReturnType<typeof userEvent.setup>, opcion: string, titulo: string) {
  await user.click(await screen.findByRole('radio', { name: opcion }));
  await siguiente(user, titulo);
}

describe('IndicadorDeAvance en la página (criterio 130)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    simularUrlLocal();
  });

  it('al avanzar cambia el «Paso N de M», el `li` actual y los círculos hechos; al volver, también', async () => {
    servidor();
    const user = userEvent.setup();
    mostrar('/a/delfines/inscripcion');
    await responderQuien(user, 'A mí (soy mayor de edad)', 'Datos personales del alumno');
    unSoloPaso('Paso 2 de 6');
    expect(actual()).toEqual({ texto: '2. Datos personales del alumno', cuantos: 1 });

    escribir('Nombres', 'Lucía Fernanda');
    escribir('Apellidos', 'Prado Quispe');
    escribir('DNI', '45678912');
    escribir('Fecha de nacimiento', '2000-05-10');
    escribir('Celular', '987654321');
    await siguiente(user, 'Ficha médica');
    unSoloPaso('Paso 3 de 6');
    expect(actual()).toEqual({ texto: '3. Ficha médica', cuantos: 1 });
    const circulosHechos = () => elementosDePaso().filter((li) => circulo(li).querySelector('svg')).length;
    expect(circulosHechos()).toBe(2);

    await user.selectOptions(screen.getByLabelText('Tipo de sangre (opcional)'), 'O_POSITIVO');
    escribir('Nombre del contacto', 'Marta Prado');
    escribir('Celular del contacto', '955443322');
    await siguiente(user, 'Plan y horario');
    unSoloPaso('Paso 4 de 6');
    expect(actual()).toEqual({ texto: '4. Plan y horario', cuantos: 1 });
    expect(circulosHechos()).toBe(3);

    await atras(user, 'Ficha médica');
    unSoloPaso('Paso 3 de 6');
    expect(actual()).toEqual({ texto: '3. Ficha médica', cuantos: 1 });
    expect(circulosHechos()).toBe(2);

    await atras(user, 'Datos personales del alumno');
    unSoloPaso('Paso 2 de 6');
    expect(actual()).toEqual({ texto: '2. Datos personales del alumno', cuantos: 1 });
    expect(circulosHechos()).toBe(1);
    // Los datos escritos siguen ahí al volver: el indicador no reinicia el formulario.
    expect(screen.getByLabelText('Nombres')).toHaveValue('Lucía Fernanda');
  });

  it('un menor suma el paso «Apoderado» al indicador y al total sin repetir el «Paso N de M»', async () => {
    servidor();
    const user = userEvent.setup();
    mostrar('/a/delfines/inscripcion');
    await responderQuien(user, 'A un menor de edad', 'Apoderado');
    unSoloPaso('Paso 2 de 7');
    expect(actual()).toEqual({ texto: '2. Apoderado', cuantos: 1 });
    expect(elementosDePaso()).toHaveLength(7);
  });

  it('el título del paso conserva su `h2` y es el único `h2` de la página (el indicador no suma encabezados)', async () => {
    servidor();
    mostrar('/a/delfines/inscripcion');
    await screen.findByRole('heading', { name: '¿A quién inscribes?' });
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });
});
