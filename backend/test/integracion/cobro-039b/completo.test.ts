// spec: 039-cobro (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { mesMas, textoDeMes } from '../../utilidades/cobros';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { crearPlanDePrueba } from '../../utilidades/planes-clases';
import { alumnoNuevo, cuantos, type FilaDeCobro, filaDeCobro, type FilaDeMes, insertarCobro, mesesDe } from './filas';

// Criterio 16 (crítico): un cobro está completo o no existe. Al confirmar la transacción tiene exactamente `meses` matrículas, una por mes, seguidas desde su primer mes, del mismo alumno, plan y academia (llave compuesta y
// disparador diferido): con una de menos, una repetida, un mes salteado, un mes de más, otro plan u otro alumno, 23514 o 23503. Un cobro de noviembre a febrero cruza el año. Una matrícula no cambia de cobro.
// Lectura elegida para «una repetida»: el plan técnico además pide el único (academia_id, cobro_id, anio, mes), que responde 23505 antes que el disparador; se aceptan los tres códigos.

const ROLES = ['propietario', 'app'] as const;
const INCOMPLETO = /^(23514|23503)$/;

describe('039b, criterio 16: el cobro completo', () => {
  let e: EscenarioPagos;
  let alumnoId: string;

  beforeEach(async () => {
    e = await crearEscenarioDePagos();
    alumnoId = await alumnoNuevo(e.A.id);
  });

  const fila = (sobre: Partial<FilaDeCobro> = {}) =>
    filaDeCobro({ academiaId: e.A.id, alumnoId, planId: e.plan.id }, sobre);

  it.each([
    ['un mes', { meses: 1 }],
    ['tres meses', { meses: 3 }],
    ['de noviembre a febrero, que cruza el año', { anio: 2026, mes: 11, meses: 4 }],
    ['doce meses desde diciembre', { anio: 2026, mes: 12, meses: 12 }],
  ] as const)('completo se acepta, como dueño y como app: %s', async (_nombre, sobre) => {
    for (const [i, rol] of ROLES.entries()) {
      // Cada rol, con su alumno: un alumno no puede tener dos matrículas vigentes del mismo mes.
      const alumno = i === 0 ? alumnoId : await alumnoNuevo(e.A.id);
      const cobro = fila({ ...sobre, alumno_id: alumno });
      await expect(insertarCobro(rol, e.A.id, cobro), rol).resolves.toBeUndefined();
    }
    expect(await cuantos('matriculas', e.A.id)).toBe(2 * sobre.meses);
  });

  it.each([
    ['ninguna matrícula', []],
    ['una de menos', [0, 1]],
    ['un mes salteado', [0, 1, 3]],
    ['un mes de más', [0, 1, 2, 3]],
    ['los tres corridos un mes', [1, 2, 3]],
    ['un mes anterior al primero', [-1, 0, 1]],
  ])('con %s falla al confirmar y no queda nada', async (_nombre, desplazamientos) => {
    for (const rol of ROLES) {
      const cobro = fila();
      await expect(insertarCobro(rol, e.A.id, cobro, mesesDe(cobro, desplazamientos)), rol).rejects.toMatchObject({
        code: expect.stringMatching(INCOMPLETO) as string,
      });
    }
    expect([await cuantos('cobros', e.A.id), await cuantos('matriculas', e.A.id)]).toEqual([0, 0]);
  });

  it('con un mes repetido (el segundo, cancelado) falla y no queda nada', async () => {
    const cobro = fila();
    const meses = mesesDe(cobro, [0, 1, 1]).map((m, i): FilaDeMes => (i === 2 ? { ...m, estado: 'CANCELADA' } : m));

    await expect(insertarCobro('propietario', e.A.id, cobro, meses)).rejects.toMatchObject({
      code: expect.stringMatching(/^(23505|23514|23503)$/) as string,
    });
    expect(await cuantos('cobros', e.A.id)).toBe(0);
  });

  it.each(['otro plan', 'otro alumno', 'con el cobro de otra academia'])(
    'con el segundo mes de %s falla y no queda nada en A',
    async (quien) => {
      const otroPlan = await crearPlanDePrueba(e.A.id, { nombre: 'Otro plan' });
      const otroAlumno = await alumnoNuevo(e.A.id);
      const deB = filaDeCobro(
        { academiaId: e.B.id, alumnoId: await alumnoNuevo(e.B.id), planId: e.planB.id },
        { mes: 6 },
      );
      await insertarCobro('propietario', e.B.id, deB);
      const cambios: Partial<FilaDeMes> =
        quien === 'otro plan'
          ? { plan_id: otroPlan.id }
          : quien === 'otro alumno'
            ? { alumno_id: otroAlumno }
            : { cobro_id: deB.id };
      const cobro = fila();
      const meses = mesesDe(cobro).map((m, i): FilaDeMes => (i === 1 ? { ...m, ...cambios } : m));

      await expect(insertarCobro('propietario', e.A.id, cobro, meses)).rejects.toMatchObject({
        code: expect.stringMatching(INCOMPLETO) as string,
      });
      expect([await cuantos('cobros', e.A.id), await cuantos('matriculas', e.A.id)]).toEqual([0, 0]);
    },
  );

  it('una matrícula no cambia de cobro: la app no puede (42501) y el dueño no deja dos cobros descuadrados', async () => {
    const uno = fila({ meses: 1 });
    const dos = fila({ meses: 1, mes: 2 });
    await insertarCobro('propietario', e.A.id, uno);
    await insertarCobro('propietario', e.A.id, dos);
    const mover = 'UPDATE matriculas SET cobro_id = $1::uuid WHERE cobro_id = $2::uuid';

    await expect(ejecutarComo('app', mover, [dos.id, uno.id], { academiaId: e.A.id })).rejects.toMatchObject({
      code: '42501',
    });
    await expect(ejecutarComo('propietario', mover, [dos.id, uno.id], { academiaId: e.A.id })).rejects.toMatchObject({
      code: expect.stringMatching(/^(23505|23514|23503)$/) as string,
    });
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT cobro_id::text AS cobro, anio || '-' || lpad(mes::text, 2, '0') AS mes FROM matriculas ORDER BY anio, mes`,
      [],
      { academiaId: e.A.id },
    );
    expect(rows).toEqual([
      { cobro: uno.id, mes: textoDeMes({ anio: 2027, mes: 1 }) },
      { cobro: dos.id, mes: textoDeMes(mesMas({ anio: 2027, mes: 1 }, 1)) },
    ]);
  });
});
