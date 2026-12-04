import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conClienteComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { leerClasePorId, sembrarClase } from '../../utilidades/escenario-clases-particulares';
import {
  DIA_DE_LA_SESION,
  type Escenario016b,
  filaDeAsistenciaDeClase,
  HORA_DE_LA_SESION,
  leerAsistenciaDeClase,
  prepararEscenarioDe016b,
  sqlInsertarAsistenciaDeClase,
} from '../../utilidades/escenario-sesion-particular';

// DT-59 (ronda adversarial 1, F-1) con los criterios 3 de la 016a y 29 de la 016b. Sin pruebas protegidas: las escribe quien implementa la corrección.
// Los triggers diferidos `clases_particulares_pago_coherente` y `clases_particulares_asistencia_coherente` corren al COMMIT con el `app.academia_id` vigente en ese momento. El rol de la API
// puede cambiarlo o vaciarlo antes del COMMIT: la clase de su academia ya no se ve y el trigger no puede aceptarla por eso. Rechaza con 23514 y el nombre de la restricción, y no queda nada.

type Paso = { sql: string; valores?: readonly unknown[] };

describe('el contexto de academia cambiado antes del COMMIT no salta la coherencia de la clase particular (DT-59)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const fijarContexto = (academiaId: string): Paso => ({
    sql: "SELECT set_config('app.academia_id', $1, true)",
    valores: [academiaId],
  });

  // Corre los pasos como el rol de la API en una sola transacción y devuelve cómo terminó el COMMIT.
  async function transaccion(
    pasos: readonly Paso[],
  ): Promise<{ resultado: 'COMMIT' | 'ERROR'; codigo?: string; restriccion?: string }> {
    return conClienteComo('app', async (cliente) => {
      await cliente.query('BEGIN');
      try {
        for (const paso of pasos) await cliente.query(paso.sql, [...(paso.valores ?? [])]);
        await cliente.query('COMMIT');
        return { resultado: 'COMMIT' as const };
      } catch (error) {
        await cliente.query('ROLLBACK').catch(() => undefined);
        const e = error as { code?: string; constraint?: string };
        return { resultado: 'ERROR' as const, codigo: e.code, restriccion: e.constraint };
      }
    });
  }

  const pagada = () => sembrarClase(esc, { estado: 'PAGADA', fecha: DIA_DE_LA_SESION, horaInicio: HORA_DE_LA_SESION });

  describe.each([
    ['con el contexto de otra academia', () => esc.e.B.id],
    ['con el contexto vacío', () => ''],
  ])('%s', (_nombre, contextoFinal) => {
    it('una clase PAGADA pasada a REALIZADA sin asistencia no confirma y sigue PAGADA', async () => {
      const clase = await pagada();
      const academiaId = esc.e.A.id;

      const r = await transaccion([
        fijarContexto(academiaId),
        {
          sql: "UPDATE clases_particulares SET estado = 'REALIZADA', actualizado_en = now() WHERE academia_id = $1::uuid AND id = $2::uuid",
          valores: [academiaId, clase.id],
        },
        fijarContexto(contextoFinal()),
      ]);

      expect(r).toEqual({
        resultado: 'ERROR',
        codigo: '23514',
        restriccion: 'clases_particulares_asistencia_coherente',
      });
      expect((await leerClasePorId(academiaId, clase.id)).estado).toBe('PAGADA');
    });

    it('la asistencia de una clase PAGADA que no pasa a REALIZADA no confirma y no queda registrada', async () => {
      const clase = await pagada();
      const academiaId = esc.e.A.id;
      const insertar = sqlInsertarAsistenciaDeClase(academiaId, filaDeAsistenciaDeClase(clase, esc.e.secretariaA.id));

      const r = await transaccion([
        fijarContexto(academiaId),
        { sql: insertar.sql, valores: insertar.valores },
        fijarContexto(contextoFinal()),
      ]);

      expect(r).toEqual({
        resultado: 'ERROR',
        codigo: '23514',
        restriccion: 'clases_particulares_asistencia_coherente',
      });
      expect((await leerClasePorId(academiaId, clase.id)).estado).toBe('PAGADA');
      expect(await leerAsistenciaDeClase(academiaId, clase.id)).toHaveLength(0);
    });

    it('una clase AUTORIZADA pasada a PAGADA sin pago confirmado no confirma y sigue AUTORIZADA (016a)', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      const academiaId = esc.e.A.id;

      const r = await transaccion([
        fijarContexto(academiaId),
        {
          sql: "UPDATE clases_particulares SET estado = 'PAGADA', actualizado_en = now() WHERE academia_id = $1::uuid AND id = $2::uuid",
          valores: [academiaId, clase.id],
        },
        fijarContexto(contextoFinal()),
      ]);

      // En `clases_particulares` corren los dos triggers diferidos (en orden alfabético: primero el de la asistencia); cualquiera de los dos rechaza al no ver la clase.
      expect(r.resultado).toBe('ERROR');
      expect(r.codigo).toBe('23514');
      expect(['clases_particulares_asistencia_coherente', 'clases_particulares_pago_coherente']).toContain(
        r.restriccion,
      );
      expect((await leerClasePorId(academiaId, clase.id)).estado).toBe('AUTORIZADA');
    });
  });

  it('control: la misma clase PAGADA pasada a REALIZADA con su asistencia y el contexto de su academia sí confirma', async () => {
    const clase = await pagada();
    const academiaId = esc.e.A.id;
    const insertar = sqlInsertarAsistenciaDeClase(academiaId, filaDeAsistenciaDeClase(clase, esc.e.secretariaA.id));

    const r = await transaccion([
      fijarContexto(academiaId),
      { sql: insertar.sql, valores: insertar.valores },
      {
        sql: "UPDATE clases_particulares SET estado = 'REALIZADA', actualizado_en = now() WHERE academia_id = $1::uuid AND id = $2::uuid",
        valores: [academiaId, clase.id],
      },
    ]);

    expect(r).toEqual({ resultado: 'COMMIT' });
    expect((await leerClasePorId(academiaId, clase.id)).estado).toBe('REALIZADA');
    expect(await leerAsistenciaDeClase(academiaId, clase.id)).toHaveLength(1);
  });
});
