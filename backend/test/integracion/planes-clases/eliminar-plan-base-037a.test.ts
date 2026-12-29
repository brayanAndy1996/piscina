// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba } from '../../utilidades/academias';
import { type Contexto, ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { leerMatriculas, sembrarSolicitud } from '../../utilidades/inscripciones';
import {
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  crearPlanDePrueba,
  leerPlanes,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';

// Lote 037a, criterio 7.3 (crítico, D-23): la base. `aquagestion_app` tiene DELETE en `planes` con una política que solo alcanza los
// planes de la academia del contexto, y la llave de `matriculas` hacia `planes` sigue RESTRICT (última garantía).
// El privilegio y la forma de la política se comprueban en `privilegios.test.ts` y `tablas.test.ts` de esta carpeta.

describe('lote 037a: DELETE de planes directo en la base', () => {
  let A: string;
  let B: string;
  let planA: PlanDePrueba;
  let otroA: PlanDePrueba;
  let planB: PlanDePrueba;

  beforeEach(async () => {
    await limpiarBase();
    A = (await crearAcademiaDePrueba()).id;
    B = (await crearAcademiaDePrueba()).id;
    planA = await crearPlanDePrueba(A);
    otroA = await crearPlanDePrueba(A);
    planB = await crearPlanDePrueba(B);
  });

  const comoApp = async (sql: string, parametros: unknown[] = [], contexto?: Contexto) =>
    (await ejecutarComo('app', sql, parametros, contexto)).rowCount;
  const idsDe = async (academiaId: string) => (await leerPlanes(academiaId)).map((plan) => plan.id).sort();

  it('7.3: con la academia A, borrar un plan de B borra 0 filas; el suyo, 1', async () => {
    expect(await comoApp('DELETE FROM planes WHERE id = $1::uuid', [planB.id], { academiaId: A })).toBe(0);
    expect(await idsDe(B)).toEqual([planB.id]);
    expect(await comoApp('DELETE FROM planes WHERE id = $1::uuid', [planA.id], { academiaId: A })).toBe(1);
    expect(await idsDe(A)).toEqual([otroA.id]);
  });

  it('7.3: un DELETE sin filtro con la academia A solo borra los planes de A', async () => {
    expect(await comoApp('DELETE FROM planes', [], { academiaId: A })).toBe(2);

    expect(await idsDe(A)).toEqual([]);
    expect(await idsDe(B)).toEqual([planB.id]);
  });

  it.each([
    ['sin contexto', undefined],
    ['en contexto de plataforma', { plataforma: true }],
  ])('7.3: %s no borra ningún plan', async (_nombre, contexto) => {
    expect(await comoApp('DELETE FROM planes', [], contexto)).toBe(0);

    expect(await idsDe(A)).toHaveLength(2);
    expect(await idsDe(B)).toEqual([planB.id]);
  });

  it('7.3: un plan con matrícula no se puede borrar ni directo en la base (23503): la llave sigue RESTRICT', async () => {
    const entrenador = await crearEntrenadorDePrueba(A);
    const clase = await crearClaseDePrueba(A, entrenador.id);
    await sembrarSolicitud(A, { planId: planA.id, claseIds: [clase.id], estado: 'CANCELADA' });

    await expect(
      comoApp('DELETE FROM planes WHERE id = $1::uuid', [planA.id], { academiaId: A }),
    ).rejects.toMatchObject({ code: '23503' });

    expect(await idsDe(A)).toContain(planA.id);
    expect((await leerMatriculas(A))[0]?.plan_id).toBe(planA.id);
  });
});
