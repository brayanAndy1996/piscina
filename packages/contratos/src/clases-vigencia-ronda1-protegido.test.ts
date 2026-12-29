// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): los cuerpos de ejemplo van sin `aforo`.
import { describe, expect, it } from 'vitest';
import { actualizarClaseSchema, crearClaseSchema, crearClasesLoteSchema } from './clases';

// Spec 031a, criterio 11 (prueba obligatoria), ataque ronda 1, F2 y DT-16: el esquema de la vigencia de entrada de las clases exige un año de 2000 a 2100, los dos incluidos, con el error en el
// campo (`vigenciaInicio` o `vigenciaFin`) y el mensaje exacto «El mes debe ser de un año entre 2000 y 2100.». El rango va solo en los esquemas de clases: `mesSchema` no cambia.
// Lecturas elegidas: (1) el rango vale para los dos campos y para los tres esquemas de entrada; (2) un año fuera del rango da un solo error, en ese campo y con ese mensaje (no el del formato); (3) «fin ≥ inicio» sigue como antes con años dentro del rango.

const MENSAJE_ANIO = 'El mes debe ser de un año entre 2000 y 2100.';
const ENTRENADOR = '3f2b8f0e-6a6c-4c1e-9a53-0d1c2b3a4e5f';
const CLASE = { nivel: 'BASICO', diaSemana: 1, horaInicio: '08:00', entrenadorId: ENTRENADOR };
const LOTE = { nivel: 'BASICO', diasSemana: [1, 3], horaInicio: '08:00', entrenadorId: ENTRENADOR };

const FUERA_DEL_RANGO = ['1999-12', '0099-02', '0000-01', '2101-01'] as const;
const DENTRO_DEL_RANGO = ['2000-01', '2100-12'] as const;
const CAMPOS = ['vigenciaInicio', 'vigenciaFin'] as const;

const ESQUEMAS = [
  ['crearClaseSchema', crearClaseSchema, CLASE],
  ['crearClasesLoteSchema', crearClasesLoteSchema, LOTE],
  ['actualizarClaseSchema', actualizarClaseSchema, {}],
] as const;

describe.each(ESQUEMAS)('%s: el año de la vigencia va de 2000 a 2100 (criterio 11, F2)', (_nombre, esquema, base) => {
  describe.each(CAMPOS)('en %s', (campo) => {
    it.each(FUERA_DEL_RANGO)('rechaza %s, con el error en el campo y el mensaje del rango', (mes) => {
      const resultado = esquema.safeParse({ ...base, [campo]: mes });

      expect(resultado.success, `${campo}: ${mes} debería rechazarse`).toBe(false);
      expect(resultado.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
        [campo, MENSAJE_ANIO],
      ]);
    });

    it.each(DENTRO_DEL_RANGO)('acepta %s', (mes) => {
      expect(esquema.safeParse({ ...base, [campo]: mes }).success).toBe(true);
    });
  });

  it('`null` sigue valiendo en los dos campos (sin inicio o sin fin)', () => {
    expect(esquema.safeParse({ ...base, vigenciaInicio: null, vigenciaFin: null }).success).toBe(true);
  });

  it('acepta el rango completo de 2000-01 a 2100-12', () => {
    expect(esquema.safeParse({ ...base, vigenciaInicio: '2000-01', vigenciaFin: '2100-12' }).success).toBe(true);
  });

  it('con un año fuera del rango en los dos campos, los dos traen su error', () => {
    const resultado = esquema.safeParse({ ...base, vigenciaInicio: '0099-02', vigenciaFin: '2101-01' });

    expect(resultado.success).toBe(false);
    const campos = (resultado.error?.issues ?? []).map((issue) => issue.path.join('.'));
    expect(campos).toContain('vigenciaInicio');
    expect(campos).toContain('vigenciaFin');
  });
});
