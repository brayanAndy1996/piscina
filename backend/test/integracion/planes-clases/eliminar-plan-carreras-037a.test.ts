// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_PLAN_ELIMINADO,
  CODIGO_PLAN_CON_MATRICULAS,
  exigirRutaDeEliminarPlan,
  rutaPlan,
} from '../../utilidades/eliminar-planes-037a';
import { en, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { AHORA_007 } from '../../utilidades/escenario-pagos';
import {
  abrirCajaPara,
  crearAlumnoVencido,
  INSTANTES,
  prepararEscenarioDeRenovacion,
  registrarRenovacion,
} from '../../utilidades/escenario-renovacion';
import {
  contarFilasDeInscripciones,
  crearPlanYClaseSabado,
  cuerpoInscripcion,
  leerMatriculas,
  type RespuestaApi,
  rutaPublica,
} from '../../utilidades/inscripciones';
import {
  abrirRetenedor,
  type ClaseDePrueba,
  conLimite,
  esperarEspera,
  leerPlan,
  observar,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';
import { cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Lote 037a, criterio 7.4 (crítico): eliminar un plan a la vez que una inscripción pública, una desde recepción o una renovación con ese
// plan, en los dos órdenes; dos eliminaciones; y eliminar a la vez que editar. Nunca queda una matrícula sin plan ni sale un 500.
//
// Cómo se hacen deterministas: la prueba bloquea la tabla `auditoria` contra escrituras (`LOCK TABLE ... IN SHARE MODE`). Todas estas
// operaciones auditan dentro de su transacción, así que la primera queda detenida sin confirmar, ya con su bloqueo sobre la fila del plan
// (se comprueba con `FOR UPDATE SKIP LOCKED`). Entonces se envía la segunda, se comprueba con `pg_blocking_pids` que espera y se suelta.

type Via = 'INSCRIPCION_PUBLICA' | 'INSCRIPCION_DE_RECEPCION' | 'RENOVACION_EN_EFECTIVO' | 'RENOVACION_CON_YAPE';
const VIAS: Via[] = [
  'INSCRIPCION_PUBLICA',
  'INSCRIPCION_DE_RECEPCION',
  'RENOVACION_EN_EFECTIVO',
  'RENOVACION_CON_YAPE',
];

describe('lote 037a: eliminar un plan a la vez que otra operación', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let plan: PlanDePrueba;
  let clase: ClaseDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutaDeEliminarPlan(ctx.app);
    esc = await prepararEscenarioDeRenovacion(ctx);
    ({ plan, clase } = await crearPlanYClaseSabado(esc.e));
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** Deja todo listo para la vía (reloj, caja, alumno) y devuelve la petición sin enviarla. */
  async function preparar(via: Via): Promise<() => Promise<RespuestaApi>> {
    if (via === 'INSCRIPCION_PUBLICA' || via === 'INSCRIPCION_DE_RECEPCION') {
      const cookies = en(ctx, esc, AHORA_007);
      const cuerpo = await cuerpoInscripcion(esc.e, { plan, clases: [clase] });
      const cookie = via === 'INSCRIPCION_DE_RECEPCION' ? cookies.secretaria : undefined;
      return () => ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo, { cookie });
    }
    await abrirCajaPara(esc, INSTANTES.viernes27);
    const cookies = en(ctx, esc, INSTANTES.viernes27);
    const alumno = await crearAlumnoVencido(ctx, esc);
    const metodo = via === 'RENOVACION_EN_EFECTIVO' ? 'EFECTIVO' : 'YAPE';
    return () =>
      registrarRenovacion(ctx, esc, metodo, cookies.secretaria, alumno.alumnoId, {
        total: '40.00',
        seleccion: { planId: plan.id, claseIds: [clase.id] },
      }).then((registro) => registro.respuesta);
  }

  /** La eliminación con la sesión del ADMIN de A, firmada para el instante actual del reloj (se llama después de `preparar`). */
  const eliminar =
    (cookie = cookieDeUsuario(esc.e.adminA, ctx.reloj.ahora())) =>
    () =>
      ctx.http.enviar('DELETE', rutaPlan(plan.id), { cookie });

  async function enOrden(primera: () => Promise<RespuestaApi>, segunda: () => Promise<RespuestaApi>) {
    const retenedor = await abrirRetenedor(esc.e.A.id);
    try {
      await retenedor.consultar('LOCK TABLE auditoria IN SHARE MODE');
      const una = observar(primera());
      const detenida = await esperarEspera(
        async () => (await retenedor.sesionesEsperando()) >= 1,
        [una],
        'la primera operación no respondió ni llegó a escribir su auditoría.',
      );
      if (!detenida) {
        const respuesta = await una.resultado;
        throw new Error(`La primera operación respondió antes de auditar: HTTP ${respuesta.status} ${respuesta.texto}`);
      }
      const planLibre = await retenedor.consultar(
        'SELECT id FROM planes WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE SKIP LOCKED',
        [esc.e.A.id, plan.id],
      );
      expect(planLibre, 'la primera operación no retiene la fila del plan').toEqual([]);
      const otra = observar(segunda());
      const espero = await esperarEspera(
        async () => (await retenedor.sesionesEsperando()) >= 2,
        [una, otra],
        'la segunda operación no respondió ni quedó esperando.',
      );
      await retenedor.liberar('COMMIT');
      const [rPrimera, rSegunda] = await conLimite(
        Promise.all([una.resultado, otra.resultado]),
        'Límite de seguridad: las peticiones no respondieron tras soltar el bloqueo.',
      );
      expect(espero, `la segunda no esperó a la primera: HTTP ${rSegunda.status} ${rSegunda.texto}`).toBe(true);
      return [rPrimera, rSegunda] as const;
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
  }

  const resumen = (respuesta: RespuestaApi) => [respuesta.status, respuesta.body?.['codigo']];
  const eliminaciones = () => leerAuditoriaDeAcademia(esc.e.A.id, ACCION_PLAN_ELIMINADO);

  async function sinMatriculasSinPlan() {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT count(*)::int AS n FROM matriculas m
        WHERE m.academia_id = $1::uuid AND NOT EXISTS (SELECT 1 FROM planes p WHERE p.academia_id = m.academia_id AND p.id = m.plan_id)`,
      [esc.e.A.id],
      { academiaId: esc.e.A.id },
    );
    expect((rows[0] as { n: number }).n).toBe(0);
  }

  async function contarPagosYAuditoria() {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT (SELECT count(*)::int FROM pagos WHERE academia_id = $1::uuid) AS pagos,
              (SELECT count(*)::int FROM movimientos_caja WHERE academia_id = $1::uuid) AS movimientos,
              (SELECT count(*)::int FROM auditoria WHERE academia_id = $1::uuid AND accion <> $2) AS auditoria`,
      [esc.e.A.id, ACCION_PLAN_ELIMINADO],
      { academiaId: esc.e.A.id },
    );
    return rows[0] as { pagos: number; movimientos: number; auditoria: number };
  }

  describe.each(VIAS)('7.4: %s', (via) => {
    it('si la operación llega primero, responde 201 y la eliminación 409 PLAN_CON_MATRICULAS', async () => {
      const operar = await preparar(via);

      const [operacion, eliminacion] = await enOrden(operar, eliminar());

      expect(operacion.status, operacion.texto).toBe(201);
      expect(resumen(eliminacion), eliminacion.texto).toEqual([409, CODIGO_PLAN_CON_MATRICULAS]);
      expect(await leerPlan(esc.e.A.id, plan.id)).toBeDefined();
      expect((await leerMatriculas(esc.e.A.id)).filter((m) => m.plan_id === plan.id)).toHaveLength(1);
      expect(await eliminaciones()).toEqual([]);
      await sinMatriculasSinPlan();
    });

    it('si la eliminación llega primero, responde 204 y la operación 409 PLAN_NO_DISPONIBLE sin escribir nada', async () => {
      const operar = await preparar(via);
      const antes = { filas: await contarFilasDeInscripciones(esc.e.A.id), dinero: await contarPagosYAuditoria() };

      const [eliminacion, operacion] = await enOrden(eliminar(), operar);

      expect(eliminacion.status, eliminacion.texto).toBe(204);
      expect(resumen(operacion), operacion.texto).toEqual([409, 'PLAN_NO_DISPONIBLE']);
      expect(await leerPlan(esc.e.A.id, plan.id)).toBeUndefined();
      expect({
        filas: await contarFilasDeInscripciones(esc.e.A.id),
        dinero: await contarPagosYAuditoria(),
      }).toEqual(antes);
      expect(await eliminaciones()).toHaveLength(1);
      await sinMatriculasSinPlan();
    });
  });

  it('7.4: dos eliminaciones a la vez: una 204 y la otra 404, con una sola auditoría', async () => {
    const otroAdmin = await crearUsuarioDePrueba({ academiaId: esc.e.A.id, rol: 'ADMIN' });

    const [primera, segunda] = await enOrden(eliminar(), eliminar(cookieDeUsuario(otroAdmin, ctx.reloj.ahora())));

    expect(primera.status, primera.texto).toBe(204);
    expect(resumen(segunda), segunda.texto).toEqual([404, 'NO_ENCONTRADO']);
    expect(await leerPlan(esc.e.A.id, plan.id)).toBeUndefined();
    expect(await eliminaciones()).toHaveLength(1);
  });

  const editar = () => {
    const cookie = cookieDeUsuario(esc.e.adminA, ctx.reloj.ahora());
    return () => ctx.http.enviar('PATCH', rutaPlan(plan.id), { cookie, cuerpo: { nombre: 'Nombre editado a la vez' } });
  };

  it('7.4: eliminar y editar se serializan: si elimina primero, 204 y el PATCH responde 404 sin auditar', async () => {
    const [eliminacion, edicion] = await enOrden(eliminar(), editar());

    expect(eliminacion.status, eliminacion.texto).toBe(204);
    expect(resumen(edicion), edicion.texto).toEqual([404, 'NO_ENCONTRADO']);
    expect(await leerPlan(esc.e.A.id, plan.id)).toBeUndefined();
    expect(await leerAuditoriaDeAcademia(esc.e.A.id, 'PLAN_ACTUALIZADO')).toEqual([]);
  });

  it('7.4: eliminar y editar se serializan: si edita primero, PATCH 200 y luego 204, y la auditoría de la eliminación trae lo editado', async () => {
    const [edicion, eliminacion] = await enOrden(editar(), eliminar());

    expect(edicion.status, edicion.texto).toBe(200);
    expect(eliminacion.status, eliminacion.texto).toBe(204);
    expect(await leerPlan(esc.e.A.id, plan.id)).toBeUndefined();
    const [auditoria] = await eliminaciones();
    expect(auditoria?.datos_antes).toMatchObject({ nombre: 'Nombre editado a la vez' });
  });
});
