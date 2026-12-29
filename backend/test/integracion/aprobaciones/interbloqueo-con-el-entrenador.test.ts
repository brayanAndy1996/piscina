import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { crearClaseApi, cuerpoAlta } from '../../utilidades/escenario-clases-particulares';
import { evaluacionesDe } from '../../utilidades/escenario-evaluaciones';
import { sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  aprobarPropuesta,
  type Escenario041,
  insertarPropuestaEvaluacion,
  leerPropuestas,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// 041a, criterio 23 (ataque, ronda 1, F-1; RNF-06): confirmar una evaluación escribe en `evaluaciones` una fila que apunta al entrenador (llave foránea, `FOR KEY SHARE` sobre su usuario). Las operaciones
// que bloquean primero al entrenador (una clase particular, desactivarlo) no deben esperarse en cruz con ella: ni `40P01` ni 500, sino que una va detrás de la otra.

/** Un id que va antes que cualquier otro: el orden de los bloqueos de usuarios es por id. */
const ID_PRIMERO = '00000000-0000-4000-8000-000000000041';

describe('confirmar una evaluación no se interbloquea con lo que bloquea al entrenador (041a, F-1)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let s: ReturnType<typeof sesiones041>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    s = sesiones041(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  /** Retiene la fila del alumno, envía las dos en orden (cada una cuando la anterior ya quedó esperando) y la suelta. */
  async function cruzar(alumnoId: string, enviar: readonly (() => Promise<RespuestaApi>)[]): Promise<RespuestaApi[]> {
    const { resultados, todasEsperaron } = await conRetencion<RespuestaApi>({
      academiaId: A(),
      retener: async (retenedor) => {
        await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          alumnoId,
        ]);
      },
      enviar,
      enOrden: true,
      liberar: 'COMMIT',
    });
    expect(todasEsperaron, 'las dos peticiones debían quedar esperando').toBe(true);
    sinErroresDelServidor(resultados);
    return resultados;
  }

  it('caso A: a la vez que el alta de una clase particular del mismo alumno y entrenador, las dos terminan bien', async () => {
    const id = await insertarPropuestaEvaluacion({
      academiaId: A(),
      alumnoId: esc.x2.alumnoId,
      entrenadorId: esc.E1.id,
    });

    const [aprobacion, clase] = await cruzar(esc.x2.alumnoId, [
      () => aprobarPropuesta(ctx, s.secretaria, 'evaluaciones', id),
      () => crearClaseApi(ctx, s.admin, cuerpoAlta(esc.x2.alumnoId, esc.E1.id)),
    ]);

    expect([aprobacion?.status, clase?.status], `${aprobacion?.texto} | ${clase?.texto}`).toEqual([200, 201]);
    expect(await evaluacionesDe(A(), esc.x2.alumnoId)).toHaveLength(1);
  });

  it('caso B: el mismo administrador confirma y a la vez desactiva al entrenador, cuyo id va antes que el suyo', async () => {
    const dni = String(Math.floor(10_000_000 + Math.random() * 89_999_999));
    await ejecutarComo(
      'propietario',
      `INSERT INTO usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave, estado, version_token,
                             intentos_fallidos, creado_en, actualizado_en)
       SELECT $3::uuid, academia_id, $4, 'Primero', 'EntrenadorZq', rol, clave_hash, false, 'ACTIVO', 0, 0, now(), now()
         FROM usuarios WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [A(), esc.E1.id, ID_PRIMERO, dni],
      { academiaId: A() },
    );
    const id = await insertarPropuestaEvaluacion({
      academiaId: A(),
      alumnoId: esc.x1.alumnoId,
      entrenadorId: ID_PRIMERO,
      id: randomUUID(),
    });

    const [aprobacion, baja] = await cruzar(esc.x1.alumnoId, [
      () => aprobarPropuesta(ctx, s.admin, 'evaluaciones', id),
      () => ctx.http.post(`/api/usuarios/${ID_PRIMERO}/desactivar`, undefined, { cookie: s.admin }),
    ]);

    expect([aprobacion?.status, baja?.status], `${aprobacion?.texto} | ${baja?.texto}`).toEqual([200, 200]);
    expect((await leerPropuestas(A(), { alumnoId: esc.x1.alumnoId })).map((fila) => fila.estado)).toEqual([
      'CONFIRMADA',
    ]);
  });
});
