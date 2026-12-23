// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conFilaRetenida } from '../../utilidades/carreras';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_PLAN_ELIMINADO,
  CODIGO_PLAN_CON_MATRICULAS,
  CODIGO_PLAN_EN_CODIGO,
  exigirRutaDeEliminarPlan,
  MENSAJE_PLAN_CON_MATRICULAS,
  MENSAJE_PLAN_EN_CODIGO,
  rutaPlan,
} from '../../utilidades/eliminar-planes-037a';
import { sembrarDescuento } from '../../utilidades/escenario-descuentos';
import {
  actualizarFilas,
  leerMatriculas,
  type OpcionesSembrado,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';
import {
  type ClaseDePrueba,
  type ClientePC,
  crearClaseDePrueba,
  crearPlanDePrueba,
  escucharParaPlanesClases,
  instantaneaDePlanesYClases,
  leerPlan,
  leerPlanes,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearAppConReloj,
  crearEscenario,
  crearUsuarioDePrueba,
  type ErrorCuerpo,
  type Escenario,
  pedir,
} from '../../utilidades/usuarios';

// Lote 037a, cambio 7 (D-43, punto 18): `DELETE /api/planes/{id}`.
//   7.1  Solo ADMIN (403 SIN_PERMISO los demás; 401 sin sesión o solo Superadmin; 403 con la clave pendiente). Sin cuerpo. Un id que no es
//        UUID, inexistente o de otra academia, 404 NO_ENCONTRADO con el cuerpo de PATCH.
//   7.2  Actor vigente; con una matrícula de cualquier estado, 409 PLAN_CON_MATRICULAS; si un código de descuento lo tiene en `plan_ids`,
//        409 PLAN_EN_CODIGO_DE_DESCUENTO; si no, 204 y auditoría PLAN_ELIMINADO. Repetirlo responde 404. Un rechazo no escribe ni audita.

describe('lote 037a: eliminar un plan', () => {
  let app: NestExpressApplication;
  let cliente: ClientePC;
  let e: Escenario;
  let plan: PlanDePrueba;
  let otroPlan: PlanDePrueba;
  let planB: PlanDePrueba;
  let clase: ClaseDePrueba;
  let admin: string;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj());
    cliente = await escucharParaPlanesClases(app);
  });
  beforeEach(async () => {
    exigirRutaDeEliminarPlan(app);
    e = await crearEscenario();
    admin = cookieDeUsuario(e.adminA, AHORA_PRUEBAS);
    plan = await crearPlanDePrueba(e.A.id, { nombre: 'Plan que se elimina' });
    otroPlan = await crearPlanDePrueba(e.A.id, { nombre: 'Plan que se queda' });
    planB = await crearPlanDePrueba(e.B.id, { nombre: 'Plan de B' });
    clase = await crearClaseDePrueba(e.A.id, e.entrenadorA.id);
  });
  afterAll(async () => {
    await cliente?.cerrar();
  });

  const eliminar = (id: string, cookie: string | undefined = admin) => pedir(app, 'delete', rutaPlan(id), { cookie });
  const codigoDe = (respuesta: { body: unknown }) => (respuesta.body as ErrorCuerpo).codigo;

  async function estado() {
    return {
      filasA: await instantaneaDePlanesYClases(e.A.id),
      filasB: await instantaneaDePlanesYClases(e.B.id),
      matriculasA: JSON.stringify(await leerMatriculas(e.A.id)),
      auditoriaA: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
      auditoriaB: JSON.stringify(await leerAuditoriaDeAcademia(e.B.id)),
    };
  }

  const sembrarMatricula = (opciones: Partial<OpcionesSembrado> = {}) =>
    sembrarSolicitud(e.A.id, { planId: plan.id, claseIds: [clase.id], ...opciones });

  describe('criterio 7.1: la ruta, sus permisos y lo que no se encuentra', () => {
    it('7.1: el ADMIN elimina: 204 sin cuerpo y con no-store; el plan ya no está ni en la lista', async () => {
      const respuesta = await eliminar(plan.id);

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
      expect(respuesta.text).toBe('');
      expect(respuesta.headers['cache-control']).toBe('no-store');
      expect(await leerPlan(e.A.id, plan.id)).toBeUndefined();
      const lista = await pedir(app, 'get', '/api/planes', { cookie: admin });
      expect((lista.body as { planes: { id: string }[] }).planes.map((p) => p.id)).toEqual([otroPlan.id]);
    });

    it.each(['secretariaA', 'entrenadorA', 'alumnoA'] as const)(
      '7.1: %s recibe 403 SIN_PERMISO, sin borrar ni auditar',
      async (quien) => {
        const antes = await estado();

        const respuesta = await eliminar(plan.id, cookieDeUsuario(e[quien], AHORA_PRUEBAS));

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(403);
        expect(codigoDe(respuesta)).toBe('SIN_PERMISO');
        expect(await estado()).toEqual(antes);
      },
    );

    it('7.1: sin sesión y con la sesión de plataforma del Superadmin, 401 NO_AUTENTICADO, sin borrar ni auditar', async () => {
      const antes = await estado();

      for (const cookie of [undefined, cookieDeSesion(e.superadmin, AHORA_PRUEBAS)]) {
        const respuesta = await pedir(app, 'delete', rutaPlan(plan.id), { cookie });
        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(401);
        expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
      }
      expect(await estado()).toEqual(antes);
    });

    it('7.1: un ADMIN con el cambio de clave pendiente recibe 403 CAMBIO_DE_CLAVE_OBLIGATORIO, sin borrar', async () => {
      const pendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', debeCambiarClave: true });
      const antes = await estado();

      const respuesta = await eliminar(plan.id, cookieDeUsuario(pendiente, AHORA_PRUEBAS));

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(403);
      expect(codigoDe(respuesta)).toBe('CAMBIO_DE_CLAVE_OBLIGATORIO');
      expect(await estado()).toEqual(antes);
    });

    it.each([
      ['un id que no es UUID', () => 'no-es-un-uuid'],
      ['un número', () => '123'],
      ['un id inexistente', () => randomUUID()],
      ['el plan de la academia B (D-23)', () => planB.id],
    ])('7.1: %s responde 404 NO_ENCONTRADO con el mismo cuerpo que PATCH, sin cambiar nada', async (_nombre, id) => {
      const antes = await estado();
      const idPedido = id();

      const respuesta = await eliminar(idPedido);
      const patch = await pedir(app, 'patch', rutaPlan(idPedido), { cookie: admin, cuerpo: { precio: '130.00' } });

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(404);
      expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
      expect(patch.status).toBe(404);
      expect(respuesta.body).toEqual(patch.body);
      expect(await estado()).toEqual(antes);
    });

    it('7.1: el ADMIN de B no elimina un plan de A (404) y sí el suyo (204)', async () => {
      const adminB = cookieDeUsuario(e.adminB, AHORA_PRUEBAS);

      expect((await eliminar(plan.id, adminB)).status).toBe(404);
      expect(await leerPlan(e.A.id, plan.id)).toBeDefined();
      expect((await eliminar(planB.id, adminB)).status).toBe(204);
      expect(await leerPlanes(e.B.id)).toEqual([]);
      expect(await leerPlanes(e.A.id)).toHaveLength(2);
    });
  });

  describe('criterio 7.2: la regla', () => {
    it.each([
      ['activo', true],
      ['desactivado', false],
    ])('7.2: un plan %s sin matrículas se elimina y queda auditado como PLAN_ELIMINADO', async (_nombre, activo) => {
      const propio = await crearPlanDePrueba(e.A.id, { nombre: 'Plan auditado', precio: '99.50', activo });

      const respuesta = await eliminar(propio.id);

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
      expect((await leerPlanes(e.A.id)).map((p) => p.id).sort()).toEqual([plan.id, otroPlan.id].sort());
      expect(await leerPlanes(e.B.id)).toHaveLength(1);
      const auditoria = await leerAuditoriaDeAcademia(e.A.id, ACCION_PLAN_ELIMINADO);
      expect(auditoria).toHaveLength(1);
      expect(auditoria[0]).toMatchObject({
        actor_tipo: 'USUARIO',
        actor_id: e.adminA.id,
        entidad: 'plan',
        entidad_id: propio.id,
        datos_despues: null,
      });
      expect(auditoria[0]?.ip).toEqual(expect.any(String));
      expect(auditoria[0]?.datos_antes).toMatchObject({
        nombre: 'Plan auditado',
        precio: '99.50',
        clasesPorMes: 12,
        activo,
      });
      expect(await leerAuditoriaDeAcademia(e.B.id, ACCION_PLAN_ELIMINADO)).toEqual([]);
    });

    it('7.2: repetirlo responde 404 NO_ENCONTRADO sin auditar de nuevo', async () => {
      expect((await eliminar(plan.id)).status).toBe(204);

      const repetida = await eliminar(plan.id);

      expect(repetida.status, JSON.stringify(repetida.body)).toBe(404);
      expect(codigoDe(repetida)).toBe('NO_ENCONTRADO');
      expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_PLAN_ELIMINADO)).toHaveLength(1);
    });

    async function rechazado(codigo: string, mensaje: string) {
      const antes = await estado();

      const respuesta = await eliminar(plan.id);

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
      expect(codigoDe(respuesta)).toBe(codigo);
      expect((respuesta.body as ErrorCuerpo).mensaje).toBe(mensaje);
      expect(await estado(), 'un rechazo no escribe ni audita').toEqual(antes);
    }

    const conEstado = async (estadoDeLaMatricula: 'VIGENTE' | 'FINALIZADA') => {
      const sembrada = await sembrarMatricula({ reservaVenceEn: null });
      await actualizarFilas(
        'propietario',
        'matriculas',
        e.A.id,
        { id: sembrada.matriculaId },
        { estado: estadoDeLaMatricula, reserva_vence_en: null },
      );
    };

    it.each([
      ['una reserva vigente', () => sembrarMatricula()],
      ['una reserva vencida', () => sembrarMatricula({ estado: 'PENDIENTE_PAGO_VENCIDA' })],
      ['un pago en verificación', () => sembrarMatricula({ reservaVenceEn: null })],
      ['una matrícula cancelada', () => sembrarMatricula({ estado: 'CANCELADA' })],
      ['una solicitud vencida', () => sembrarMatricula({ estado: 'VENCIDA' })],
      ['una matrícula vigente', () => conEstado('VIGENTE')],
      ['una matrícula finalizada', () => conEstado('FINALIZADA')],
    ])('7.2: con %s responde 409 PLAN_CON_MATRICULAS', async (_nombre, sembrar) => {
      await sembrar();

      await rechazado(CODIGO_PLAN_CON_MATRICULAS, MENSAJE_PLAN_CON_MATRICULAS);
    });

    it('7.2: un plan desactivado con matrículas tampoco se elimina', async () => {
      await sembrarMatricula({ estado: 'CANCELADA' });
      await pedir(app, 'patch', rutaPlan(plan.id), { cookie: admin, cuerpo: { activo: false } }).expect(200);

      await rechazado(CODIGO_PLAN_CON_MATRICULAS, MENSAJE_PLAN_CON_MATRICULAS);
    });

    it.each([
      ['un código vigente', () => ({ planIds: [plan.id] })],
      ['un código desactivado', () => ({ planIds: [plan.id], activo: false })],
      ['un código ya vencido', () => ({ planIds: [plan.id], fechaInicio: '2026-01-01', fechaFin: '2026-01-31' })],
      ['un código con varios planes', () => ({ planIds: [otroPlan.id, plan.id] })],
    ])('7.2: si %s lo tiene en sus planes, 409 PLAN_EN_CODIGO_DE_DESCUENTO', async (_nombre, opciones) => {
      await sembrarDescuento(e.A.id, e.adminA.id, opciones());

      await rechazado(CODIGO_PLAN_EN_CODIGO, MENSAJE_PLAN_EN_CODIGO);
    });

    it('7.2: un código para todos los planes (`plan_ids` nulo) o para otro plan no impide eliminar', async () => {
      await sembrarDescuento(e.A.id, e.adminA.id, { planIds: null });
      await sembrarDescuento(e.A.id, e.adminA.id, { planIds: [otroPlan.id] });

      const respuesta = await eliminar(plan.id);

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(204);
      expect(await leerPlan(e.A.id, plan.id)).toBeUndefined();
    });

    it('7.2: con matrículas y además en un código, gana PLAN_CON_MATRICULAS', async () => {
      await sembrarMatricula();
      await sembrarDescuento(e.A.id, e.adminA.id, { planIds: [plan.id] });

      await rechazado(CODIGO_PLAN_CON_MATRICULAS, MENSAJE_PLAN_CON_MATRICULAS);
    });

    it('7.2: actor vigente: si el ADMIN se desactiva mientras la petición espera, 401 y el plan no se borra ni se audita', async () => {
      const antes = await estado();

      const { resultado, esperoElBloqueo } = await conFilaRetenida({
        academiaId: e.A.id,
        actorId: e.adminA.id,
        cambio: 'desactivar',
        liberar: 'COMMIT',
        enviar: () => cliente.delete(rutaPlan(plan.id), admin),
      });

      expect(esperoElBloqueo, 'la petición no esperó la fila del actor').toBe(true);
      expect(resultado.status, JSON.stringify(resultado.body)).toBe(401);
      expect(resultado.body?.codigo).toBe('NO_AUTENTICADO');
      expect(await estado()).toEqual(antes);
    });
  });
});
