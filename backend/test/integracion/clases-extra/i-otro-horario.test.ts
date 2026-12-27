// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asistenciasDe, marcar, rechazoDe, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import { autorizar } from '../fuera-de-horario/ayudantes';
import {
  alumnoDeMarzo,
  type AlumnoExtra,
  detallesDe,
  enLima,
  type Escenario045,
  LUN22,
  prepararEscenarioDe045,
  resumen,
  sembrarExtra,
  sesiones,
  usadasDe,
} from './utilidades';

// Criterio 18 (crítico, HU-38, RN-30): una asistencia de hoy a otra hora ya no impide autorizar: quien fue a las 18:00 puede quedarse a una clase en curso a las 19:30 si hay lugar y le quedan clases; descuenta otra. A la
// misma hora, `ASISTENCIA_YA_REGISTRADA`, y dentro de una sesión suya, también una extra, `EN_SU_HORARIO`. Autorizado en la mañana, en la tarde puede marcar su clase (y registrarla después); si no va, no se le pone falta (D-08).
// Los casos de una autorizada con su clase de otra hora, el posterior y las faltas están además en las protegidas de la 020, actualizadas.

describe('autorizar en otro horario con clases extra y varias por día (criterio 18)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045(ctx, { rutas: false });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const secretaria = (hora: string) => sesiones(ctx, esc, enLima(LUN22, hora)).secretaria;
  const enOtro = (a: AlumnoExtra, claseId: string, hora: string) => autorizar(ctx, secretaria(hora), a, claseId);
  const leer = (a: AlumnoExtra, hora: string) => marcar(ctx, 'QR', secretaria(hora), a);

  it('quien marcó su clase de las 18:00 puede quedarse a la de las 19:00 autorizada: descuenta otra', async () => {
    const a = await alumnoDeMarzo(esc);
    resultadoDe(await leer(a, '18:05'));

    const respuesta = await enOtro(a, esc.lunes19.id, '19:30');

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect((await asistenciasDe(A(), a.alumnoId)).map((f) => f.tipo)).toEqual(['NORMAL', 'FUERA_HORARIO']);
    expect(await usadasDe(a)).toBe(2);
  });

  it('a la misma hora que una asistencia suya (la de su extra de las 19:00) responde ASISTENCIA_YA_REGISTRADA', async () => {
    const a = await alumnoDeMarzo(esc);
    await sembrarExtra(esc, a, esc.lunes19.id, LUN22);
    resultadoDe(await leer(a, '19:05'));

    const respuesta = await enOtro(a, esc.interLunes19.id, '19:30');

    rechazoDe(respuesta, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
    expect(await usadasDe(a)).toBe(1);
  });

  it('dentro de su extra de las 19:00, sin haber marcado, responde EN_SU_HORARIO con la hora de la extra', async () => {
    const a = await alumnoDeMarzo(esc);
    await sembrarExtra(esc, a, esc.lunes19.id, LUN22);

    const respuesta = await enOtro(a, esc.interLunes19.id, '19:10');

    expect(resumen(respuesta), respuesta.texto).toEqual([409, 'EN_SU_HORARIO']);
    expect(detallesDe(respuesta)).toEqual({ sesion: { horaInicio: '19:00', horaFin: '20:00' } });
    expect(await asistenciasDe(A(), a.alumnoId)).toEqual([]);
  });

  it('autorizado en la mañana, en la tarde marca su clase normal y después la extra, y no queda ninguna falta', async () => {
    const a = await alumnoDeMarzo(esc, { pagado: true });
    await sembrarExtra(esc, a, esc.lunes19.id, LUN22);
    expect((await enOtro(a, esc.e.lunes08.id, '08:10')).status).toBe(201);

    const normal = resultadoDe(await leer(a, '18:05'));
    const extra = resultadoDe(await leer(a, '19:05'));

    expect([normal.clase.id, extra.clase.id]).toEqual([esc.e.lunes.id, esc.lunes19.id]);
    expect(await usadasDe(a)).toBe(3);
    await ejecutarFaltas(ctx, enLima(LUN22, '20:30'));
    expect(await inasistenciasDe(A(), a.alumnoId)).toEqual([]);
  });

  it('autorizado en la mañana, su clase de la tarde también se registra después; si no va, no se le pone falta', async () => {
    const va = await alumnoDeMarzo(esc, { pagado: true });
    const noVa = await alumnoDeMarzo(esc, { pagado: true });
    for (const a of [va, noVa]) expect((await enOtro(a, esc.e.lunes08.id, '08:10')).status).toBe(201);
    await ejecutarFaltas(ctx, enLima(LUN22, '19:30'));

    const posterior = await registrarPosterior(ctx, secretaria('19:40'), va.alumnoId, LUN22, '18:10');

    expect(posterior.status, posterior.texto).toBe(201);
    expect(await usadasDe(va)).toBe(2);
    expect(await inasistenciasDe(A(), noVa.alumnoId)).toEqual([]);
    expect(await usadasDe(noVa)).toBe(1);
  });
});
