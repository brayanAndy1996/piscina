// spec: 018-clases-recuperables (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type RolPruebas } from '../../utilidades/base-datos';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  actualizarCruda,
  ANULADA_EN,
  type AlumnoDeRecuperables,
  type ColumnasDeHabilitacion,
  errorDe,
  exigirTablaDeRecuperables,
  filaDeHabilitacion,
  insertarCruda,
  leerHabilitaciones,
  OTRO_INSTANTE,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import { ejecutarTransaccion } from '../../utilidades/pagos';

// Criterio 1 (crítico, HU-35, RN-23, D-23), en lo que deciden el trigger `clases_recuperables_coherente` y los `CHECK` de fecha: cada regla del trigger responde 23514 con el nombre del trigger (`constraint`), como dueño y como app; si la matrícula de origen es de otra academia el trigger no la ve, no juzga y responde la llave (23503, como DT-38 de 017); y la fecha de Lima de `autorizado_en` no depende de la zona horaria de la sesión de la base.
// Lecturas estrictas elegidas: (1) «con el nombre del trigger» es `constraint = clases_recuperables_coherente` en el error de PostgreSQL (como en la 017); (2) las sentencias que el trigger rechaza se prueban con filas válidas en todo lo demás; (3) la sesión de la base en `Asia/Tokyo` se fija con `SET LOCAL timezone` dentro de la misma transacción de la escritura.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const TRIGGER = 'clases_recuperables_coherente';

describe.each(ROLES)('criterio 1: clases_recuperables_coherente, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeRecuperables);

  const alumno = (opciones: Parameters<typeof sembrarAlumnoDeRecuperables>[1] = {}): Promise<AlumnoDeRecuperables> =>
    sembrarAlumnoDeRecuperables({ e }, opciones);
  const fila = (a: AlumnoDeRecuperables, sobre: ColumnasDeHabilitacion = {}): ColumnasDeHabilitacion =>
    filaDeHabilitacion(e, a, sobre);

  /** Debe fallar con 23514 por el trigger. */
  async function rechazadaPorElTrigger(operacion: Promise<unknown>, que: string): Promise<void> {
    const error = await errorDe(operacion);
    expect(error, `${que}: debía fallar por ${TRIGGER}`).toBeDefined();
    expect([error?.code, error?.constraint], que).toEqual(['23514', TRIGGER]);
  }

  it('al insertar: una matrícula VIGENTE, CANCELADA o RESERVADA de origen no se acepta (23514 por el trigger); la FINALIZADA sí', async () => {
    const vigente = await alumno({ estadoMatricula: 'VIGENTE' });
    const cancelada = await alumno({ estadoMatricula: 'CANCELADA' });
    const finalizada = await alumno({ estadoMatricula: 'FINALIZADA' });
    const antes = (await leerHabilitaciones(e.A.id)).length;

    await rechazadaPorElTrigger(insertarCruda(rol, e.A.id, fila(vigente)), 'VIGENTE');
    await rechazadaPorElTrigger(insertarCruda(rol, e.A.id, fila(cancelada)), 'CANCELADA');
    await insertarCruda(rol, e.A.id, fila(finalizada));

    expect(await leerHabilitaciones(e.A.id)).toHaveLength(antes + 1);
  });

  it('al insertar: la cantidad no pasa de clases_totales − clases_usadas de la matrícula (con 12 y 8, 4 sí y 5 no; con 12 y 0, 12 sí y 13 no; con 12 y 12, ninguna)', async () => {
    const cuatro = await alumno({ clasesTotales: 12, clasesUsadas: 8 });
    const doce = await alumno({ clasesTotales: 12, clasesUsadas: 0 });
    const ninguna = await alumno({ clasesTotales: 12, clasesUsadas: 12 });

    await rechazadaPorElTrigger(insertarCruda(rol, e.A.id, fila(cuatro, { cantidad: 5 })), 'cantidad 5 de 4');
    await insertarCruda(rol, e.A.id, fila(cuatro, { cantidad: 4 }));
    await rechazadaPorElTrigger(insertarCruda(rol, e.A.id, fila(doce, { cantidad: 13 })), 'cantidad 13 de 12');
    await insertarCruda(rol, e.A.id, fila(doce, { cantidad: 12 }));
    await rechazadaPorElTrigger(insertarCruda(rol, e.A.id, fila(ninguna, { cantidad: 1 })), 'cantidad 1 de 0');
  });

  it('al insertar: el estado debe ser VIGENTE y usadas 0 (ANULADA con sus columnas, o usadas 1, responden 23514 por el trigger)', async () => {
    const a = await alumno();
    const b = await alumno();

    await rechazadaPorElTrigger(
      insertarCruda(
        rol,
        e.A.id,
        fila(a, { estado: 'ANULADA', anulado_por: e.adminA.id, anulado_en: ANULADA_EN, motivo_anulacion: 'Por error' }),
      ),
      'ANULADA al insertar',
    );
    await rechazadaPorElTrigger(insertarCruda(rol, e.A.id, fila(b, { usadas: 1 })), 'usadas 1 al insertar');
  });

  it('al insertar con una matrícula de otra academia (que el trigger no ve): no juzga y responde la llave, 23503', async () => {
    const deB = await alumno({ academia: 'B' });
    const propio = await alumno();
    const antes = (await leerHabilitaciones(e.A.id)).length;

    for (const sobre of [
      { alumno_id: deB.alumnoId, matricula_origen_id: deB.matriculaId },
      { matricula_origen_id: deB.matriculaId },
      { matricula_origen_id: randomUUID() },
    ]) {
      const error = await errorDe(insertarCruda(rol, e.A.id, fila(propio, sobre)));
      expect(error?.code, JSON.stringify(sobre)).toBe('23503');
    }
    expect(await leerHabilitaciones(e.A.id)).toHaveLength(antes);
  });

  it('al actualizar: usadas sube de uno en uno con la fila VIGENTE (0 a 1 y 1 a 2), y no de a dos, ni baja (23514 por el trigger)', async () => {
    const a = await alumno({ clasesTotales: 12, clasesUsadas: 4 });
    const h = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId, cantidad: 5 });

    await rechazadaPorElTrigger(
      actualizarCruda(rol, e.A.id, h.id, { usadas: 2, actualizado_en: OTRO_INSTANTE }),
      'de 0 a 2',
    );
    await actualizarCruda(rol, e.A.id, h.id, { usadas: 1, actualizado_en: OTRO_INSTANTE });
    await actualizarCruda(rol, e.A.id, h.id, { usadas: 2, actualizado_en: OTRO_INSTANTE });
    await rechazadaPorElTrigger(
      actualizarCruda(rol, e.A.id, h.id, { usadas: 1, actualizado_en: OTRO_INSTANTE }),
      'de 2 a 1',
    );
    await rechazadaPorElTrigger(
      actualizarCruda(rol, e.A.id, h.id, { usadas: 4, actualizado_en: OTRO_INSTANTE }),
      'de 2 a 4',
    );

    expect((await leerHabilitaciones(e.A.id)).find((x) => x.id === h.id)?.usadas).toBe(2);
  });

  it('al actualizar: la fila pasa de VIGENTE a ANULADA con sus columnas de anulación (y usadas sin cambiar), y desde entonces no cambia nunca', async () => {
    const a = await alumno();
    const h = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });

    await actualizarCruda(rol, e.A.id, h.id, {
      estado: 'ANULADA',
      anulado_por: e.adminA.id,
      anulado_en: ANULADA_EN,
      motivo_anulacion: 'Se habilitó por error',
      actualizado_en: ANULADA_EN,
    });
    const anulada = (await leerHabilitaciones(e.A.id)).find((x) => x.id === h.id);

    expect(anulada?.estado).toBe('ANULADA');
    for (const cambios of [
      { usadas: 1 },
      { motivo_anulacion: 'Otro motivo distinto' },
      { anulado_por: e.adminA2.id },
      { estado: 'VIGENTE', anulado_por: null, anulado_en: null, motivo_anulacion: null },
    ] as ColumnasDeHabilitacion[]) {
      await rechazadaPorElTrigger(
        actualizarCruda(rol, e.A.id, h.id, { ...cambios, actualizado_en: OTRO_INSTANTE }),
        JSON.stringify(cambios),
      );
    }
    expect((await leerHabilitaciones(e.A.id)).find((x) => x.id === h.id)).toEqual(anulada);
  });

  it('al actualizar: pasar de VIGENTE a ANULADA cambiando a la vez usadas se rechaza (23514)', async () => {
    const a = await alumno();
    const h = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });

    const error = await errorDe(
      actualizarCruda(rol, e.A.id, h.id, {
        estado: 'ANULADA',
        usadas: 1,
        anulado_por: e.adminA.id,
        anulado_en: ANULADA_EN,
        motivo_anulacion: 'Se habilitó por error',
        actualizado_en: ANULADA_EN,
      }),
    );

    expect(error?.code).toBe('23514');
    expect((await leerHabilitaciones(e.A.id)).find((x) => x.id === h.id)).toMatchObject({
      estado: 'VIGENTE',
      usadas: 0,
    });
  });

  it('con la sesión de la base en Asia/Tokyo, la fecha de Lima de autorizado_en sigue siendo la de Lima (a 2026-12-01T04:59:59.999Z, el 30/11 sí y el 29/11 no)', async () => {
    const buena = await alumno();
    const mala = await alumno();
    const instante = '2026-12-01T04:59:59.999Z';
    const enTokio = async (a: AlumnoDeRecuperables, fechaLimite: string): Promise<unknown> => {
      const valida = fila(a, { autorizado_en: instante, actualizado_en: instante, fecha_limite: fechaLimite });
      return errorDe(
        ejecutarTransaccion(rol, { academiaId: e.A.id }, [
          { sql: "SET LOCAL timezone = 'Asia/Tokyo'" },
          {
            sql: `INSERT INTO clases_recuperables (id, academia_id, alumno_id, matricula_origen_id, cantidad, usadas, fecha_limite, motivo, estado, autorizado_por, autorizado_en, clave_idempotencia, actualizado_en)
                  VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 2, 0, $5::date, 'Enfermedad', 'VIGENTE', $6::uuid, $7::timestamptz, $8::uuid, $7::timestamptz)`,
            valores: [
              valida['id'],
              e.A.id,
              a.alumnoId,
              a.matriculaId,
              fechaLimite,
              e.adminA.id,
              instante,
              randomUUID(),
            ],
          },
        ]),
      );
    };

    expect(await enTokio(buena, '2026-11-30'), 'el 30/11 se acepta').toBeUndefined();
    expect(((await enTokio(mala, '2026-11-29')) as { code?: string } | undefined)?.code, 'el 29/11 se rechaza').toBe(
      '23514',
    );
    const filas = await leerHabilitaciones(e.A.id);
    expect(filas.some((h) => h.alumno_id === buena.alumnoId)).toBe(true);
    expect(filas.some((h) => h.alumno_id === mala.alumnoId)).toBe(false);
  });
});
