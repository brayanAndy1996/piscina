import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { codigoDe } from '../../utilidades/escenario-panel';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  type Escenario041,
  fichaDe041,
  leerFicha,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// 041a, criterios 8 y 31 (revisión): registrar `FICHA_CONSULTADA` es una escritura pedida por un usuario (`actor-vigente.ts`). Si al entrenador lo desactivan mientras abre la ficha de un alumno
// que no es de sus clases, ni se le entrega ni queda registrada.

describe('abrir una ficha mientras se desactiva al entrenador (041a)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('responde 401 sin ningún dato del alumno y no registra la consulta', async () => {
    const A = esc.e.A.id;
    const s = sesiones041(ctx, esc);

    const { resultados, todasEsperaron } = await conRetencion<RespuestaApi>({
      academiaId: A,
      retener: async (retenedor) => {
        await retenedor.consultar(
          `UPDATE usuarios SET estado = 'INACTIVO'::estado_usuario WHERE academia_id = $1::uuid AND id = $2::uuid`,
          [A, esc.E1.id],
        );
      },
      enviar: [() => leerFicha(ctx, s.e1, esc.x2.alumnoId)],
      liberar: 'COMMIT',
    });

    expect(todasEsperaron, 'el registro debía esperar la fila del entrenador').toBe(true);
    const [respuesta] = resultados as [RespuestaApi];
    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([401, 'NO_AUTENTICADO']);
    for (const dato of ['Xavier', ...Object.values(fichaDe041('X2'))]) expect(respuesta.texto).not.toContain(dato);
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT id FROM auditoria WHERE academia_id = $1::uuid AND accion = 'FICHA_CONSULTADA'`,
      [A],
      { academiaId: A },
    );
    expect(rows).toEqual([]);
  });
});
