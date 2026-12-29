// spec: 005-inscripcion-publica (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 19 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): se retira el criterio 41 (la clase ya no tiene aforo: bajar el cupo de la hora se prueba en `cupos-por-hora`); queda el criterio 42.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { leerClase } from '../../utilidades/planes-clases';
import { AHORA_PRUEBAS, cookieDeUsuario } from '../../utilidades/usuarios';
import {
  type AppInscripciones,
  AHORA_005,
  codigoDe,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  detallesDe,
  type EscenarioInscripcion,
  exigirTablasDeInscripcion,
  instantaneaDeInscripciones,
  llenarClase,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';

// Criterio 42 (crítico, DR-5 de 004): `activo: false` sobre una clase con inscritos responde 409 CLASE_CON_INSCRITOS con
// `detalles.inscritos`, sin escribir ni auditar; sin inscritos (o con todas sus reservas vencidas o canceladas) se desactiva como en la 004.

describe('desactivar una clase con inscritos (criterio 42)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;
  let cookie: string;
  const proximoMes = { anio: 2026, mes: 12 };

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    ctx.reloj.fijar(AHORA_005);
    e = await crearEscenarioInscripcion();
    cookie = cookieDeUsuario(e.adminA, AHORA_PRUEBAS);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const patch = (cuerpo: unknown, claseId = e.lunes.id, galleta = cookie) =>
    ctx.http.patch(`/api/clases/${claseId}`, galleta, cuerpo);
  const auditoria = async () =>
    (await leerAuditoriaDeAcademia(e.A.id, 'CLASE_ACTUALIZADA')).filter((fila) => fila.entidad_id === e.lunes.id);
  async function estado() {
    return {
      clase: JSON.stringify(await leerClase(e.A.id, e.lunes.id)),
      matriculas: await instantaneaDeInscripciones(e.A.id),
      auditoria: (await auditoria()).length,
    };
  }

  describe('criterio 42: no se desactiva una clase con inscritos', () => {
    it('criterio 42: desactivar una clase con inscritos responde 409 CLASE_CON_INSCRITOS con detalles.inscritos y no escribe ni audita', async () => {
      await llenarClase(e.A.id, e.lunes.id, e.plan.id, 3);
      const antes = await estado();

      const respuesta = await patch({ activo: false });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLASE_CON_INSCRITOS']);
      expect(detallesDe(respuesta)['inscritos']).toBe(3);
      expect(await estado()).toEqual(antes);
      expect((await leerClase(e.A.id, e.lunes.id))?.activo).toBe(true);
    });

    it('criterio 42: una sola reserva basta (una solicitud pendiente de pago con su reserva vigente)', async () => {
      await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id] });

      const respuesta = await patch({ activo: false });

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([409, 'CLASE_CON_INSCRITOS']);
      expect(detallesDe(respuesta)['inscritos']).toBe(1);
    });

    it('criterio 42: una inscripción del mes siguiente también cuenta (los inscritos son la mayor ocupación de este mes y los siguientes)', async () => {
      await llenarClase(e.A.id, e.lunes.id, e.plan.id, 2, { mes: proximoMes });

      const respuesta = await patch({ activo: false });

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([409, 'CLASE_CON_INSCRITOS']);
      expect(detallesDe(respuesta)['inscritos']).toBe(2);
    });

    it('criterio 42: sin inscritos se desactiva como en la 004 (200) y se audita', async () => {
      const respuesta = await patch({ activo: false });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerClase(e.A.id, e.lunes.id))?.activo).toBe(false);
      const [fila] = await auditoria();
      expect(fila?.datos_antes).toEqual({ activo: true });
      expect(fila?.datos_despues).toEqual({ activo: false });
    });

    it('criterio 42: con todas sus reservas vencidas o canceladas, o de un mes pasado, se desactiva (200)', async () => {
      await llenarClase(e.A.id, e.lunes.id, e.plan.id, 3, {
        estado: 'RESERVADA',
        reservaVenceEn: new Date(AHORA_005.getTime() - 1000),
      });
      await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id], estado: 'CANCELADA' });
      await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id], estado: 'VENCIDA' });
      await llenarClase(e.A.id, e.lunes.id, e.plan.id, 4, { mes: { anio: 2026, mes: 10 } });

      const respuesta = await patch({ activo: false });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerClase(e.A.id, e.lunes.id))?.activo).toBe(false);
    });

    it('criterio 42: un cambio que deja la clase activa (activo true, o el mismo valor) no se bloquea por los inscritos', async () => {
      await llenarClase(e.A.id, e.lunes.id, e.plan.id, 3);

      const respuesta = await patch({ activo: true });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('criterio 42: los inscritos de otra academia no cuentan', async () => {
      await llenarClase(e.B.id, e.lunesB.id, e.planB.id, 3);

      const respuesta = await patch({ activo: false });

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('criterio 42: la clase de otra academia sigue siendo inexistente para el administrador de A (404, como en la 004)', async () => {
      await llenarClase(e.B.id, e.lunesB.id, e.planB.id, 3);

      const respuesta = await patch({ activo: false }, e.lunesB.id);

      expect(respuesta.status).toBe(404);
      expect((await leerClase(e.B.id, e.lunesB.id))?.activo).toBe(true);
    });

    it('criterio 42: el permiso es el de la 004: la secretaria no desactiva clases (403)', async () => {
      const respuesta = await patch({ activo: false }, e.lunes.id, cookieDeUsuario(e.secretariaA, AHORA_PRUEBAS));

      expect(respuesta.status).toBe(403);
    });
  });
});
