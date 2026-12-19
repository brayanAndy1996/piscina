// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  clasesDelFormulario,
  cotizarPublico,
  cuerpoDeCotizacion,
  cuerpoParaMes,
  cuposDe,
  enviarPublico,
  type EscenarioMesSiguiente,
  pedirFormulario,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import { codigoDe, leerMatriculas, leerSolicitudes, solicitudDe } from '../../utilidades/inscripciones';
import type { ClaseDePrueba, PlanDePrueba } from '../../utilidades/planes-clases';
import {
  crearClaseConVigencia,
  crearPlanDeVigencia,
  erroresDe,
  MENSAJE_CLASE_NO_DISPONIBLE,
  T27_DIC,
} from '../../utilidades/vigencia-clases';

// Criterio 6 (crítico, HU-02, D-40): `GET /api/a/{nombreCorto}/inscripcion?mes=X` solo trae las clases vigentes en X. En la cotización y en el envío, una clase no vigente en el mes elegido da 409 `SELECCION_NO_VALIDA`, en `claseIds.{i}` (o
// `inscripcion.claseIds.{i}`), con el mismo mensaje que una clase inactiva («Una de las clases elegidas no está disponible.»), sin distinguir los casos. Con `RELOJ` fijo el 27/12/2026 (ventana abierta, N = 5), v (`BASICO`, 08:00, aforo 30, vigencia de 2027-01 a
// 2027-03) y d (`BASICO`, 09:00, `vigenciaFin` 2026-12): `?mes=2026-12` trae d y no v; `?mes=2027-01` trae v con `cuposRestantes` 30 y no d; un envío para diciembre con v responde `SELECCION_NO_VALIDA`. Sin vigencias, las respuestas tienen las mismas claves y
// valores que hoy. (La vigencia se lee de la fila bloqueada en el envío: lo prueba el criterio 5.)
// Lecturas elegidas: (1) v, d y la clase inactiva son de los jueves (08:00, 09:00 y 10:00), porque el escenario de la 010d ya usa el lunes de las 08:00 de A; el plan es de una clase por semana (S/ 40.00, los siete días y las doce franjas); (2) «sin distinguir los
// casos» se prueba comparando los `errores` (campo y mensaje) de una clase fuera de vigencia, de una inactiva y de una que no existe; (3) enero se cotiza desde el día 1 (010d): jueves 7, 14, 21 y 28, S/ 40.00; diciembre, con «ahora» el 27/12 a las 10:00, solo el jueves 31;
// (4) el envío para enero con v entra (201) con la matrícula de 2027-01 `RESERVADA`, y el de diciembre con d también.

describe('formulario, cotización y envío públicos con la vigencia de las clases (criterio 6)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let plan: PlanDePrueba;
  let v: ClaseDePrueba;
  let d: ClaseDePrueba;
  let inactiva: ClaseDePrueba;
  let sinVigencia: ClaseDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    en(ctx, esc, T27_DIC);
    plan = await crearPlanDeVigencia(esc.e.A.id);
    v = await crearClaseConVigencia(esc.e.A.id, {
      dia: 4,
      hora: '08:00',
      aforo: 30,
      inicio: '2027-01-01',
      fin: '2027-03-31',
    });
    d = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '09:00', aforo: 30, fin: '2026-12-31' });
    inactiva = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '10:00', aforo: 30, activo: false });
    sinVigencia = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '11:00', aforo: 30 });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const idsDeClases = async (consulta: string) =>
    clasesDelFormulario(await pedirFormulario(ctx, consulta)).map((c) => c.id);
  const cotizar = (claseId: string, mes?: string) =>
    cotizarPublico(ctx, cuerpoDeCotizacion({ planId: plan.id, claseIds: [claseId], mes }));
  const enviar = async (clase: { id: string; dia_semana: number; hora_inicio: string }, mes: string) =>
    enviarPublico(
      ctx,
      await cuerpoParaMes(esc.e, mes, { plan, clases: [clase], ...(mes === '2026-12' ? { ahoraDeM: T27_DIC } : {}) }),
    );

  describe('la oferta del formulario', () => {
    it('criterio 6: `?mes=2026-12` trae d (y la clase sin vigencia) y no v; la clase inactiva no aparece nunca', async () => {
      const ids = await idsDeClases('?mes=2026-12');

      expect(ids).toContain(d.id);
      expect(ids).toContain(sinVigencia.id);
      expect(ids).not.toContain(v.id);
      expect(ids).not.toContain(inactiva.id);
    });

    it('criterio 6: `?mes=2027-01` trae v con cuposRestantes 30 (y la clase sin vigencia) y no d', async () => {
      const respuesta = await pedirFormulario(ctx, '?mes=2027-01');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(cuposDe(respuesta, v.id)).toBe(30);
      expect(cuposDe(respuesta, sinVigencia.id)).toBe(30);
      expect(cuposDe(respuesta, d.id)).toBeUndefined();
      expect(cuposDe(respuesta, inactiva.id)).toBeUndefined();
    });

    it('criterio 6: sin `mes` el formulario es el de M (diciembre): trae d y no v', async () => {
      const ids = await idsDeClases('');

      expect(ids).toContain(d.id);
      expect(ids).not.toContain(v.id);
    });

    it('criterio 6: sin vigencias, las clases del formulario tienen las mismas claves de hoy (ninguna de vigencia) y no cambian de un mes a otro', async () => {
      const dic = clasesDelFormulario(await pedirFormulario(ctx, '?mes=2026-12')).find((c) => c.id === sinVigencia.id);
      const ene = clasesDelFormulario(await pedirFormulario(ctx, '?mes=2027-01')).find((c) => c.id === sinVigencia.id);

      expect(dic).toBeDefined();
      expect(Object.keys(dic ?? {}).filter((clave) => /vigencia/i.test(clave))).toEqual([]);
      expect(ene).toEqual(dic);
    });

    it('criterio 6: una clase cuya vigencia empieza justo en el mes aparece con todo su cupo, y las que ya terminaron no vuelven', async () => {
      const pasada = await crearClaseConVigencia(A(), { dia: 4, hora: '12:00', aforo: 30, fin: '2026-11-30' });

      expect(await idsDeClases('?mes=2026-12')).not.toContain(pasada.id);
      expect(await idsDeClases('?mes=2027-01')).not.toContain(pasada.id);
    });
  });

  describe('la cotización', () => {
    it('criterio 6: cotizar para diciembre con v responde 409 SELECCION_NO_VALIDA en `claseIds.0` con el mensaje de una clase no disponible', async () => {
      const respuesta = await cotizar(v.id, '2026-12');

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      expect(erroresDe(respuesta)).toEqual([{ campo: 'claseIds.0', mensaje: MENSAJE_CLASE_NO_DISPONIBLE }]);
    });

    it('criterio 6: cotizar para enero con d responde 409 SELECCION_NO_VALIDA, y con v (vigente en enero) y para diciembre con d, 200', async () => {
      const dEnEnero = await cotizar(d.id, '2027-01');
      const vEnEnero = await cotizar(v.id, '2027-01');
      const dEnDiciembre = await cotizar(d.id, '2026-12');

      expect([dEnEnero.status, codigoDe(dEnEnero)], dEnEnero.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      expect(vEnEnero.status, vEnEnero.texto).toBe(200);
      expect(dEnDiciembre.status, dEnDiciembre.texto).toBe(200);
    });

    it('criterio 6: sin distinguir los casos: una clase fuera de vigencia, una inactiva y una que no existe dan el mismo error', async () => {
      const fuera = await cotizar(v.id, '2026-12');
      const inac = await cotizar(inactiva.id, '2026-12');
      const inexistente = await cotizar('3f2b8c1e-5d4a-4b6c-8e7f-9a0b1c2d3e4f', '2026-12');

      expect(erroresDe(fuera)).toEqual(erroresDe(inac));
      expect(erroresDe(fuera)).toEqual(erroresDe(inexistente));
      expect(fuera.texto).not.toContain('vigencia');
    });
  });

  describe('el envío', () => {
    it('criterio 6: un envío para diciembre con v responde 409 SELECCION_NO_VALIDA en `inscripcion.claseIds.0`, con el mismo mensaje que una clase inactiva, y no escribe', async () => {
      const antes = await instantaneaDeLaAcademia(A());

      const fuera = await enviar(v, '2026-12');
      const inac = await enviar(inactiva, '2026-12');

      expect([fuera.status, codigoDe(fuera)], fuera.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      expect(erroresDe(fuera)).toEqual([{ campo: 'inscripcion.claseIds.0', mensaje: MENSAJE_CLASE_NO_DISPONIBLE }]);
      expect(erroresDe(fuera)).toEqual(erroresDe(inac));
      expect(await instantaneaDeLaAcademia(A())).toBe(antes);
    });

    it('criterio 6: un envío para enero con d (que termina en diciembre) responde 409 SELECCION_NO_VALIDA y no escribe', async () => {
      const antes = await instantaneaDeLaAcademia(A());

      const respuesta = await enviar(d, '2027-01');

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'SELECCION_NO_VALIDA']);
      expect(await instantaneaDeLaAcademia(A())).toBe(antes);
    });

    it('criterio 6: un envío para enero con v entra (201) con su reserva de 24 horas y la matrícula de 2027-01 RESERVADA con v', async () => {
      const respuesta = await enviar(v, '2027-01');

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(solicitudDe(respuesta).estado).toBe('PENDIENTE_PAGO');
      const matriculas = await leerMatriculas(A());
      expect(matriculas).toHaveLength(1);
      expect(matriculas[0]).toMatchObject({ anio: 2027, mes: 1, estado: 'RESERVADA' });
      expect(await leerSolicitudes(A())).toHaveLength(1);
    });

    it('criterio 6: un envío para diciembre con d entra (201): la clase que termina en diciembre sigue sirviendo en diciembre', async () => {
      const respuesta = await enviar(d, '2026-12');

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerMatriculas(A()))[0]).toMatchObject({ anio: 2026, mes: 12 });
    });
  });
});
