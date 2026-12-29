import type { Clase } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import {
  aCamposClase,
  avisoDeClasesCreadas,
  cambiosDeClase,
  camposEditadosDeClase,
  listaDeDias,
  mensajeDeChoqueDeLote,
  sonIgualesClases,
  validarCambiosDeClase,
  validarClasesNuevas,
} from './campos';
import { ordenarClases } from './hooks';

const ENTRENADOR = 'e1111111-1111-4111-8111-111111111111';
const OTRO = 'e2222222-2222-4222-8222-222222222222';

const CLASE: Clase = {
  id: 'c1111111-1111-4111-8111-111111111111',
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '18:00',
  horaFin: '19:00',
  activo: true,
  vigenciaInicio: null,
  vigenciaFin: null,
  entrenador: { id: ENTRENADOR, nombres: 'Mario', apellidos: 'Castro Vega', activo: true },
};

describe('cambios de una clase frente a su base', () => {
  it('sin tocar nada no hay cambios', () => {
    expect(cambiosDeClase(aCamposClase(CLASE), CLASE)).toEqual({});
    expect(camposEditadosDeClase(aCamposClase(CLASE), CLASE)).toEqual([]);
    expect(camposEditadosDeClase(aCamposClase(null), null)).toEqual([]);
  });

  it('solo el entrenador y el estado (y la vigencia) pueden cambiar', () => {
    expect(cambiosDeClase({ ...aCamposClase(CLASE), entrenadorId: OTRO, activo: false }, CLASE)).toEqual({
      entrenadorId: OTRO,
      activo: false,
    });
    // El nivel, el día y la hora del formulario no entran en los cambios aunque se alteraran.
    expect(
      cambiosDeClase({ ...aCamposClase(CLASE), nivel: 'AVANZADO', diasSemana: [2, 4], horaInicio: '09:00' }, CLASE),
    ).toEqual({});
  });

  it('dos clases son iguales aunque el nombre del entrenador cambie', () => {
    expect(sonIgualesClases(CLASE, { ...CLASE, entrenador: { ...CLASE.entrenador, nombres: 'Mario José' } })).toBe(
      true,
    );
    expect(sonIgualesClases(CLASE, { ...CLASE, entrenador: { ...CLASE.entrenador, activo: false } })).toBe(false);
    expect(sonIgualesClases(CLASE, { ...CLASE, activo: false })).toBe(false);
    expect(sonIgualesClases(CLASE, null)).toBe(false);
  });
});

describe('validación con los esquemas compartidos', () => {
  const NUEVA = {
    nivel: 'BASICO',
    diasSemana: [1],
    horaInicio: '08:00',
    entrenadorId: ENTRENADOR,
    activo: true,
    vigenciaInicio: '',
    vigenciaFin: '',
  };

  it('una clase nueva válida da el cuerpo del lote de la API, también con un solo día', () => {
    expect(validarClasesNuevas(NUEVA)).toEqual({
      correcto: true,
      datos: { nivel: 'BASICO', diasSemana: [1], horaInicio: '08:00', entrenadorId: ENTRENADOR },
    });
  });

  it('los días van en orden ascendente aunque se hayan marcado en otro', () => {
    const resultado = validarClasesNuevas({ ...NUEVA, diasSemana: [6, 1, 4] });
    expect(resultado.correcto && resultado.datos.diasSemana).toEqual([1, 4, 6]);
  });

  it('los seis días de lunes a sábado se aceptan, y el domingo no', () => {
    expect(validarClasesNuevas({ ...NUEVA, diasSemana: [1, 2, 3, 4, 5, 6] }).correcto).toBe(true);
    expect(validarClasesNuevas({ ...NUEVA, diasSemana: [7] }).correcto).toBe(false);
  });

  it('sin ningún día marcado dice "Elige al menos un día." junto a los días', () => {
    expect(validarClasesNuevas({ ...NUEVA, diasSemana: [] })).toEqual({
      correcto: false,
      errores: { diasSemana: 'Elige al menos un día.' },
    });
  });

  it('un día repetido o fuera de 1 a 6 se rechaza junto a los días', () => {
    for (const diasSemana of [[1, 1], [0], [7], [8]]) {
      const resultado = validarClasesNuevas({ ...NUEVA, diasSemana });
      expect(resultado.correcto).toBe(false);
      if (!resultado.correcto) expect(Object.keys(resultado.errores)).toEqual(['diasSemana']);
    }
  });

  it('un selector sin elegir dice qué elegir', () => {
    const resultado = validarClasesNuevas({ ...NUEVA, nivel: '', diasSemana: [], horaInicio: '', entrenadorId: '' });
    expect(resultado).toEqual({
      correcto: false,
      errores: {
        nivel: 'Elige un nivel.',
        diasSemana: 'Elige al menos un día.',
        horaInicio: 'Elige un bloque.',
        entrenadorId: 'Elige un entrenador.',
      },
    });
  });

  it('los bloques van de las 06:00 a las 20:00; las 05:00 y las 21:00 no valen', () => {
    expect(validarClasesNuevas({ ...NUEVA, horaInicio: '06:00' }).correcto).toBe(true);
    expect(validarClasesNuevas({ ...NUEVA, horaInicio: '20:00' }).correcto).toBe(true);
    expect(validarClasesNuevas({ ...NUEVA, horaInicio: '05:00' }).correcto).toBe(false);
    expect(validarClasesNuevas({ ...NUEVA, horaInicio: '21:00' }).correcto).toBe(false);
  });

  it('al editar, solo se valida y envía lo cambiado', () => {
    expect(validarCambiosDeClase({ ...aCamposClase(CLASE), entrenadorId: OTRO }, CLASE)).toEqual({
      correcto: true,
      datos: { entrenadorId: OTRO },
    });
    const mal = validarCambiosDeClase({ ...aCamposClase(CLASE), entrenadorId: 'no-es-un-id' }, CLASE);
    expect(mal.correcto).toBe(false);
    if (!mal.correcto) expect(Object.keys(mal.errores)).toEqual(['entrenadorId']);
  });
});

describe('el aviso y los mensajes del lote (criterios 18 y 19 de 024)', () => {
  const en = (id: string, diaSemana: Clase['diaSemana']): Clase => ({
    ...CLASE,
    id: `c000000${id}-1111-4111-8111-111111111111`,
    diaSemana,
  });

  it('lista los días en español: uno, dos o varios', () => {
    expect(listaDeDias([2])).toBe('martes');
    expect(listaDeDias([1, 3])).toBe('lunes y miércoles');
    expect(listaDeDias([1, 3, 5])).toBe('lunes, miércoles y viernes');
    expect(listaDeDias([1, 2, 3, 4, 5, 6, 7])).toBe('lunes, martes, miércoles, jueves, viernes, sábado y domingo');
  });

  it('el aviso va en singular con una clase y en plural con varias', () => {
    const intermedio = { nivel: 'INTERMEDIO' as const, horaInicio: '19:00' as const, horaFin: '20:00' };
    expect(avisoDeClasesCreadas([{ ...en('1', 2), ...intermedio }])).toBe(
      'Clase creada: Intermedio, martes de 19:00 a 20:00.',
    );
    expect(avisoDeClasesCreadas(([1, 3, 5] as const).map((dia) => ({ ...en(String(dia), dia), ...intermedio })))).toBe(
      'Se crearon 3 clases: Intermedio, lunes, miércoles y viernes de 19:00 a 20:00.',
    );
  });

  it('el mensaje del choque nombra el día y dice que no se creó ninguna clase', () => {
    expect(mensajeDeChoqueDeLote('CLASE_DUPLICADA', 3)).toBe(
      'El miércoles ya hay una clase activa de ese nivel a esa hora. No se creó ninguna clase: quita ese día o cambia el nivel o la hora.',
    );
    expect(mensajeDeChoqueDeLote('ENTRENADOR_OCUPADO', 7)).toBe(
      'El domingo ese entrenador ya tiene otra clase activa a esa hora. No se creó ninguna clase: quita ese día o elige otro entrenador.',
    );
  });
});

describe('orden de la lista', () => {
  it('por día, hora de inicio, nivel y, a igualdad, id', () => {
    const base = (id: string, extra: Partial<Clase>): Clase => ({
      ...CLASE,
      id: `c000000${id}-1111-4111-8111-111111111111`,
      ...extra,
    });
    const clases = [
      base('1', { diaSemana: 2, horaInicio: '08:00' }),
      base('2', { nivel: 'AVANZADO' }),
      base('3', { nivel: 'BASICO', horaInicio: '19:00' }),
      base('4', { nivel: 'INTERMEDIO' }),
      base('5', { nivel: 'BASICO' }),
    ];
    expect(ordenarClases(clases).map((clase) => clase.id.charAt(7))).toEqual(['5', '4', '2', '3', '1']);
  });
});
