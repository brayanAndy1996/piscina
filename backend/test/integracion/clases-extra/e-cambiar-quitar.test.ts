// spec: 045-clases-extra (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { instantaneaTotal, sembrarAgendada } from '../../utilidades/escenario-agenda';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarHabilitacion, sembrarMatriculaDeOrigen } from '../../utilidades/escenario-recuperables';
import { llenarClase } from '../../utilidades/inscripciones';
import {
  alumnoDeMarzo,
  type AlumnoExtra,
  cambiarExtras,
  enLima,
  type Escenario045,
  extrasDe,
  extrasVigentesDe,
  JUE25,
  LUN22,
  MAR23,
  MARZO,
  mesDe,
  pedir,
  prepararEscenarioDe045,
  resumen,
  sembrarAsistenciaDeExtra,
  sembrarExtra,
  sesiones,
  SAB27,
  verExtras,
} from './utilidades';

// Criterio 10 (crítico): el mismo pedido acepta `quitar`: mover una extra es quitarla y asignar otra en una sola transacción; si la nueva no se puede, la anterior queda. Se quita solo antes de que empiece (409
// `RECUPERACION_YA_EMPEZO`; asistida, `RECUPERACION_ASISTIDA`); quitar una ya quitada no escribe; una de otro alumno, de B o que es una agendada de la 018, 404. Al quitarla se libera el lugar y F sube. No pide motivo.

const AHORA = enLima(LUN22, '10:00');

describe('cambiar y quitar clases extra (criterio 10)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const secretaria = (instante: Date = AHORA) => sesiones(ctx, esc, instante).secretaria;
  const enviar = (
    a: AlumnoExtra,
    cuerpo: { asignar?: ReturnType<typeof pedir>[]; quitar?: string[] },
    instante: Date = AHORA,
  ) => cambiarExtras(ctx, secretaria(instante), a.alumnoId, cuerpo);
  const porAsignar = async (a: AlumnoExtra) => mesDe(await verExtras(ctx, secretaria(), a.alumnoId)).porAsignar;

  it('mover: quita la del jueves 25 y asigna la del martes 23 en una sola transacción (201) y el lugar del jueves queda libre', async () => {
    await llenarClase(A(), esc.jueves18.id, esc.e.plan.id, 19, { mes: MARZO, ahora: AHORA });
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    const vieja = await sembrarExtra(esc, a, esc.jueves18.id, JUE25);
    const otro = await alumnoDeMarzo(esc, { usadas: 6 });

    const respuesta = await enviar(a, { asignar: [pedir(esc.martes19.id, MAR23)], quitar: [vieja] });

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect((await extrasDe(a)).map((f) => [f.fecha, f.estado])).toEqual([
      [MAR23, 'AGENDADA'],
      [JUE25, 'CANCELADA'],
    ]);
    const enElHueco = await enviar(otro, { asignar: [pedir(esc.jueves18.id, JUE25)] });
    expect(enElHueco.status, enElHueco.texto).toBe(201);
  });

  it('mover con F = 0 funciona: la que se quita deja su lugar para la nueva', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    const vieja = await sembrarExtra(esc, a, esc.c.id, SAB27);
    expect(await porAsignar(a)).toBe(0);

    const respuesta = await enviar(a, { asignar: [pedir(esc.jueves18.id, JUE25)], quitar: [vieja] });

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect((await extrasVigentesDe(a)).map((f) => f.fecha)).toEqual([JUE25]);
  });

  it('si la nueva no se puede (hora llena), la anterior queda y no se escribe nada', async () => {
    await llenarClase(A(), esc.martes19.id, esc.e.plan.id, 20, { mes: MARZO, ahora: AHORA });
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    const vieja = await sembrarExtra(esc, a, esc.jueves18.id, JUE25);
    const antes = await instantaneaTotal(esc);

    const respuesta = await enviar(a, { asignar: [pedir(esc.martes19.id, MAR23)], quitar: [vieja] });

    expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('solo quitar responde 200, sin pedir motivo: la fila queda CANCELADA con su causa y F sube', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 5 });
    const extra = await sembrarExtra(esc, a, esc.c.id, SAB27);
    expect(await porAsignar(a)).toBe(1);

    const respuesta = await enviar(a, { quitar: [extra] });

    expect(respuesta.status, respuesta.texto).toBe(200);
    const [fila] = await extrasDe(a);
    expect(fila).toMatchObject({ estado: 'CANCELADA', asistencia_id: null });
    expect(fila?.motivo_cancelacion).toBeTruthy();
    expect(await porAsignar(a)).toBe(2);
  });

  it('el borde del inicio: a las 17:59:59.999 se quita la de las 18:00 y a las 18:00:00.000 responde RECUPERACION_YA_EMPEZO', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    const b = await alumnoDeMarzo(esc, { usadas: 6 });
    const deA = await sembrarExtra(esc, a, esc.e.martes.id, MAR23);
    const deB = await sembrarExtra(esc, b, esc.e.martes.id, MAR23);

    const antes = await enviar(a, { quitar: [deA] }, enLima(MAR23, '17:59:59.999'));
    const alInicio = await enviar(b, { quitar: [deB] }, enLima(MAR23, '18:00'));

    expect(antes.status, antes.texto).toBe(200);
    expect(resumen(alInicio), alInicio.texto).toEqual([409, 'RECUPERACION_YA_EMPEZO']);
    expect((await extrasVigentesDe(b)).map((f) => f.id)).toEqual([deB]);
  });

  it('una extra asistida responde RECUPERACION_ASISTIDA y no cambia', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    const extra = await sembrarExtra(esc, a, esc.e.martes.id, MAR23);
    await sembrarAsistenciaDeExtra(esc, a, extra, esc.e.martes.id, enLima(MAR23, '18:05'), MAR23);
    const antes = await instantaneaTotal(esc);

    const respuesta = await enviar(a, { quitar: [extra] }, enLima(MAR23, '20:00'));

    expect(resumen(respuesta), respuesta.texto).toEqual([409, 'RECUPERACION_ASISTIDA']);
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('quitar una ya quitada responde 200 y no escribe nada', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    const extra = await sembrarExtra(esc, a, esc.c.id, SAB27, { cancelada: true });
    const antes = await instantaneaTotal(esc);

    const respuesta = await enviar(a, { quitar: [extra] });

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('404: una que no existe, la de otro alumno y una agendada de la 018 propia; nada se escribe, tampoco las demás del pedido', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    const otro = await alumnoDeMarzo(esc, { usadas: 6 });
    const propia = await sembrarExtra(esc, a, esc.c.id, SAB27);
    const ajena = await sembrarExtra(esc, otro, esc.sabado18.id, SAB27);
    const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes: { anio: 2027, mes: 2 } });
    const h = await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: origenId,
      fechaLimite: '2027-03-31',
      autorizadoEn: enLima('2027-03-01', '10:00'),
    });
    const de018 = await sembrarAgendada(esc, {
      habilitacionId: h.id,
      alumnoId: a.alumnoId,
      claseId: esc.jueves18.id,
      fecha: JUE25,
    });
    const antes = await instantaneaTotal(esc);

    for (const id of [randomUUID(), ajena, de018.id]) {
      const respuesta = await enviar(a, { quitar: [propia, id] });
      expect(resumen(respuesta), `quitar ${id}: ${respuesta.texto}`).toEqual([404, 'NO_ENCONTRADO']);
    }

    expect(await instantaneaTotal(esc)).toBe(antes);
  });
});
