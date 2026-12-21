import { describe, expect, it } from 'vitest';
import { armarListado } from './armar-listado';
import type { FilaDeMatricula } from './lectura-de-estado';

// Spec 034 (criterios 21 y 22; DT-10): el armado del listado es una función pura que usan el listado (que corta en 500) y R7 (que no corta).

const CLASE = '00000000-0000-4000-8000-0000000000c1';
const PLAN = '00000000-0000-4000-8000-0000000000a1';

function fila(cambios: Partial<FilaDeMatricula> & Pick<FilaDeMatricula, 'alumno_id' | 'apellidos'>): FilaDeMatricula {
  return {
    nombres: 'Ana',
    nivel: 'BASICO',
    anio: 2026,
    mes: 11,
    pagada: true,
    plan_id: PLAN,
    plan_nombre: 'Plan 3 por semana',
    clases_usadas: 3,
    clases_totales: 12,
    desde: '2026-11-01',
    hasta: '2026-11-30',
    clases: [{ id: CLASE, diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
    ...cambios,
  };
}

const ENTRADA = { hoy: '2026-11-27', mes: '2026-11', diasPorVencer: 5, filtros: {} } as const;

describe('armarListado', () => {
  it('decide el estado de cada alumno, los ordena por apellidos, nombres e id y cuenta por estado y los del mes pagado', () => {
    const resultado = armarListado({
      ...ENTRADA,
      filas: [
        fila({ alumno_id: '00000000-0000-4000-8000-000000000003', apellidos: 'Zapata' }),
        fila({ alumno_id: '00000000-0000-4000-8000-000000000001', apellidos: 'Apaza' }),
        fila({ alumno_id: '00000000-0000-4000-8000-000000000002', apellidos: 'Rojas', pagada: false }),
        fila({ alumno_id: '00000000-0000-4000-8000-000000000004', apellidos: 'Mamani', mes: 10 }),
      ],
    });

    expect(resultado.alumnos.map((a) => a.fila.apellidos)).toEqual(['Apaza', 'Mamani', 'Rojas', 'Zapata']);
    expect(resultado.alumnos.map((a) => a.fila.estado)).toEqual([
      'POR_VENCER',
      'VENCIDO',
      'PENDIENTE_VERIFICACION',
      'POR_VENCER',
    ]);
    expect(resultado.alumnos.map((a) => a.mesPagado)).toEqual([true, false, false, true]);
    expect(resultado.totales).toEqual({ AL_DIA: 0, POR_VENCER: 2, VENCIDO: 1, PENDIENTE_VERIFICACION: 1 });
    expect(resultado.conMesPagado).toBe(2);
  });

  it('el filtro de estado no cambia los totales ni conMesPagado; los de plan, clase y nivel sí', () => {
    const filas = [
      fila({ alumno_id: '00000000-0000-4000-8000-000000000001', apellidos: 'Apaza' }),
      fila({ alumno_id: '00000000-0000-4000-8000-000000000002', apellidos: 'Rojas', pagada: false }),
      fila({ alumno_id: '00000000-0000-4000-8000-000000000003', apellidos: 'Soto', nivel: 'INTERMEDIO' }),
    ];

    const conEstado = armarListado({ ...ENTRADA, filas, filtros: { estado: 'PENDIENTE_VERIFICACION' } });
    const conNivel = armarListado({ ...ENTRADA, filas, filtros: { nivel: 'INTERMEDIO' } });
    const conClaseAjena = armarListado({
      ...ENTRADA,
      filas,
      filtros: { claseId: '00000000-0000-4000-8000-0000000000ff'.toUpperCase() },
    });
    const conClase = armarListado({ ...ENTRADA, filas, filtros: { claseId: CLASE.toUpperCase() } });

    expect(conEstado.alumnos.map((a) => a.fila.apellidos)).toEqual(['Rojas']);
    expect(conEstado.totales).toEqual({ AL_DIA: 0, POR_VENCER: 2, VENCIDO: 0, PENDIENTE_VERIFICACION: 1 });
    expect(conEstado.conMesPagado).toBe(2);
    expect(conNivel.alumnos.map((a) => a.fila.apellidos)).toEqual(['Soto']);
    expect(conNivel.conMesPagado).toBe(1);
    expect(conClaseAjena.alumnos).toEqual([]);
    expect(conClase.alumnos).toHaveLength(3);
  });

  it('no corta: con 600 alumnos devuelve los 600', () => {
    const filas = Array.from({ length: 600 }, (_, i) =>
      fila({
        alumno_id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        apellidos: `Masivo${String(i).padStart(4, '0')}`,
      }),
    );

    expect(armarListado({ ...ENTRADA, filas }).alumnos).toHaveLength(600);
  });

  it('un alumno sin estado (solo la mensualidad del mes siguiente) no sale', () => {
    const resultado = armarListado({
      ...ENTRADA,
      filas: [fila({ alumno_id: '00000000-0000-4000-8000-000000000001', apellidos: 'Tapia', mes: 12 })],
    });

    expect(resultado.alumnos).toEqual([]);
    expect(resultado.conMesPagado).toBe(0);
  });
});
