// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type Escenario017, LUNES_7_DIC, sembrarCierre } from '../../utilidades/escenario-cierres';
import {
  asignarRecuperacionApi,
  cuerpoCambioDeRecuperacion,
  cuerpoRecuperacion,
  JUEVES_10_DIC,
  leerRecuperaciones,
  prepararEscenarioDe017b,
} from '../../utilidades/escenario-recuperaciones';
import { sembrarTitulares } from '../../utilidades/escenario-renovacion';
import { llenarClase, sembrarSolicitud } from '../../utilidades/inscripciones';
import { crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { cookieDeUsuario } from '../../utilidades/usuarios';
import { horaDe, leerCuposApi } from './ayudantes';

// Criterio 30 (crítico, RN-33, P-1): asignar o cambiar la recuperación de un cierre exige que los alumnos afectados de la clase quepan en la hora destino ese día: ocupación del día (sin contar esta recuperación) + afectados ≤ cupo;
// si no, 409 `SIN_CUPO` con `detalles.horas`, sin escribir; desde ahí cuenta como extra; cambiar solo por lo que ya hay sigue siendo 200 sin escribir.
// El cierre es el lunes 7/12 de 19:00 a 20:00, con 3 alumnos afectados (matrículas de diciembre del lunes a las 19:00); el destino, el jueves 10/12 a las 10:00; «ahora», el 11/11 (diciembre es M+1).

const AHORA = enLima('2026-11-11', '10:00');
const DIC = { anio: 2026, mes: 12 };
const DESTINO = { fecha: JUEVES_10_DIC, horaInicio: '10:00' };

describe('el cupo de la recuperación de un cierre (criterio 30)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;
  let cierreId: string;
  let admin: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017b(ctx);
    ctx.reloj.fijar(AHORA);
    admin = cookieDeUsuario(esc.e.adminA, AHORA);
    for (let i = 0; i < 3; i++) {
      await sembrarSolicitud(esc.e.A.id, {
        planId: esc.e.plan.id,
        claseIds: [esc.lunes19.id],
        mes: DIC,
        reservaVenceEn: null,
        creadaEn: enLima('2026-11-05', '10:00'),
      });
    }
    cierreId = (await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' })).id;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const claseDelJueves = async () =>
    crearClaseDePrueba(esc.e.A.id, (await crearEntrenadorDePrueba(esc.e.A.id)).id, {
      dia_semana: 4,
      hora_inicio: '10:00',
    });
  const asignar = (sobre = {}) =>
    asignarRecuperacionApi(ctx, admin, cierreId, esc.lunes19.id, cuerpoRecuperacion({ ...DESTINO, ...sobre }));
  const cambiar = (sobre = {}) =>
    asignarRecuperacionApi(ctx, admin, cierreId, esc.lunes19.id, cuerpoCambioDeRecuperacion({ ...DESTINO, ...sobre }));
  const detalle = (r: Awaited<ReturnType<typeof asignar>>) => [r.status, r.body?.['codigo'], r.body?.['detalles']];
  const SIN_CUPO = [409, 'SIN_CUPO', { horas: [{ diaSemana: 4, horaInicio: '10:00' }] }];
  const inscritos = async (hora: string) => horaDe(await leerCuposApi(ctx, admin), hora).inscritos;

  it.each([
    ['cerrada', null],
    ['con cupo menor que los afectados', 2],
  ])('con la hora destino %s responde 409 SIN_CUPO y no escribe', async (_nombre, cupo) => {
    await ponerCupo(esc.e.A.id, '10:00', cupo);

    const respuesta = await asignar();

    expect(detalle(respuesta), respuesta.texto).toEqual(SIN_CUPO);
    expect(await leerRecuperaciones(esc.e.A.id)).toEqual([]);
  });

  it('con lugar justo para los afectados responde 200 y desde ahí cuentan como extra', async () => {
    await ponerCupo(esc.e.A.id, '10:00', 3);

    const respuesta = await asignar();

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(await leerRecuperaciones(esc.e.A.id)).toHaveLength(1);
    expect(await inscritos('10:00')).toBe(3);
  });

  it('suma la ocupación del día: con un matriculado el jueves a las 10:00, cupo 3 no alcanza y cupo 4 sí', async () => {
    const jueves = await claseDelJueves();
    await llenarClase(esc.e.A.id, jueves.id, esc.e.plan.id, 1, { mes: DIC });
    await ponerCupo(esc.e.A.id, '10:00', 3);
    expect(detalle(await asignar())).toEqual(SIN_CUPO);

    await ponerCupo(esc.e.A.id, '10:00', 4);

    expect((await asignar()).status).toBe(200);
    expect(await inscritos('10:00')).toBe(4);
  });

  it('cuenta las reservas de M+1: los titulares de noviembre del jueves a las 10:00 ocupan lugar en diciembre', async () => {
    const jueves = await claseDelJueves();
    await sembrarTitulares(esc.e.A.id, esc.e.plan.id, 2, { claseIds: [jueves.id] });
    await ponerCupo(esc.e.A.id, '10:00', 4);

    expect(detalle(await asignar())).toEqual(SIN_CUPO);
  });

  it('cambiar no cuenta la propia recuperación, y repetir lo que ya hay es 200 sin escribir aunque el cupo haya bajado', async () => {
    await ponerCupo(esc.e.A.id, '10:00', 3);
    await ponerCupo(esc.e.A.id, '11:00', 3);
    expect((await asignar()).status).toBe(200);
    const antes = await leerRecuperaciones(esc.e.A.id);
    await ponerCupo(esc.e.A.id, '10:00', 1);

    const repetida = await cambiar();
    expect(repetida.status, repetida.texto).toBe(200);
    expect(await leerRecuperaciones(esc.e.A.id)).toEqual(antes);

    const movida = await cambiar({ horaInicio: '11:00' });
    expect(movida.status, movida.texto).toBe(200);
    expect(await inscritos('11:00')).toBe(3);
    expect(await inscritos('10:00')).toBe(0);
  });

  it('un cambio a una hora sin lugar responde 409 SIN_CUPO y deja la recuperación como estaba', async () => {
    await ponerCupo(esc.e.A.id, '11:00', 2);
    expect((await asignar()).status).toBe(200);
    const antes = await leerRecuperaciones(esc.e.A.id);

    const respuesta = await cambiar({ horaInicio: '11:00' });

    expect(detalle(respuesta), respuesta.texto).toEqual([
      409,
      'SIN_CUPO',
      { horas: [{ diaSemana: 4, horaInicio: '11:00' }] },
    ]);
    expect(await leerRecuperaciones(esc.e.A.id)).toEqual(antes);
  });
});
