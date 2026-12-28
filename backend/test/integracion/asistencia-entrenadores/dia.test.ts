// Spec 035a (pruebas no protegidas): el día de los entrenadores (criterio 21) en todos sus estados, «con alumnos» por una clase extra y por una recuperación agendada (P-4), anular un cierre y un registro
// a mano de una fecha que la tarea ya no mira (criterios 13 y 17). Reloj fijo: nada depende del día en que corre.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  alas,
  anular,
  anularCierre,
  asistencias,
  CREADO_EN,
  crearClase,
  elDia,
  enLima,
  type Escenario035,
  faltas,
  insertar,
  instantanea,
  leer,
  LUNES,
  manual,
  MARTES,
  MIERCOLES,
  prepararEscenario,
  resultado,
  resumenDeFaltas,
  sembrarAlumno,
  sembrarCierre,
  vuelta,
} from './utilidades';

interface SesionDelDia {
  clase: { id: string; nivel: string; horaInicio: string; horaFin: string };
  titular: { id: string; nombres: string; apellidos: string };
  estado: string;
  asistencia: { id: string; entrenador: { id: string }; tipo: string; horaLlegada: string } | null;
}

describe('el día de los entrenadores (criterio 21)', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function dia(esc: Escenario035, hora: string, consulta = '', fecha = LUNES) {
    const respuesta = await elDia(ctx, alas(ctx, esc, hora, fecha).secretaria, consulta);
    expect(respuesta.status, respuesta.texto).toBe(200);
    return respuesta.body as unknown as {
      fecha: string;
      sesiones: SesionDelDia[];
      entrenadores: { id: string; apellidos: string }[];
    };
  }
  const estados = async (esc: Escenario035, hora: string) =>
    (await dia(esc, hora)).sesiones.map((sesion) => `${sesion.clase.horaInicio} ${sesion.estado}`);

  it('PROGRAMADA, SIN_MARCAR, REGISTRADA, SEGUIDA y FALTA según la hora y la marca', async () => {
    const esc = await prepararEscenario(ctx);

    expect(await estados(esc, '16:00')).toEqual(['17:00 PROGRAMADA', '18:00 PROGRAMADA', '19:00 PROGRAMADA']);
    expect(await estados(esc, '17:30')).toEqual(['17:00 SIN_MARCAR', '18:00 PROGRAMADA', '19:00 PROGRAMADA']);
    resultado(await leer(ctx, alas(ctx, esc, '18:05').secretaria, esc.qr.e1));
    // c1 terminó sin marca: sin la vuelta de la tarea todavía no es una falta.
    expect(await estados(esc, '18:06')).toEqual(['17:00 SIN_MARCAR', '18:00 REGISTRADA', '19:00 SEGUIDA']);
    await vuelta(ctx, enLima(LUNES, '18:10'));
    expect(await estados(esc, '18:11')).toEqual(['17:00 FALTA', '18:00 REGISTRADA', '19:00 SEGUIDA']);
  });

  it('REEMPLAZADA con quién la cubrió, CERRADA y SIN_ALUMNOS; los entrenadores activos y sin datos de más', async () => {
    const esc = await prepararEscenario(ctx, { conAlumnos: false });
    await sembrarAlumno(esc, [esc.c1.id]);
    await sembrarCierre(esc, LUNES, { desde: '19:00', hasta: '20:00' });
    resultado(
      await manual(ctx, alas(ctx, esc, '17:15').secretaria, {
        entrenadorId: esc.e2.id,
        claseId: esc.c1.id,
        reemplazo: true,
      }),
    );
    await ejecutarComo(
      'propietario',
      `UPDATE usuarios SET estado = 'INACTIVO' WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [esc.A.id, esc.e2.id],
      { academiaId: esc.A.id },
    );
    const antes = await instantanea(esc);

    const respuesta = await elDia(ctx, alas(ctx, esc, '17:20').secretaria);
    const cuerpo = await dia(esc, '17:20');

    expect(cuerpo.fecha).toBe(LUNES);
    expect(cuerpo.sesiones.map((sesion) => `${sesion.clase.horaInicio} ${sesion.estado}`)).toEqual([
      '17:00 REEMPLAZADA',
      '18:00 SIN_ALUMNOS',
      '19:00 CERRADA',
    ]);
    expect(cuerpo.sesiones[0]).toMatchObject({
      titular: { id: esc.e1.id, nombres: 'Mario', apellidos: 'Quispe' },
      asistencia: { entrenador: { id: esc.e2.id }, tipo: 'REEMPLAZO', horaLlegada: '17:15' },
    });
    expect(cuerpo.entrenadores.map((entrenador) => entrenador.id)).toEqual([esc.e1.id]);
    for (const secreto of [esc.e1.dni, esc.e2.dni, esc.qr.e1.slice(5), 'Olvidó su celular']) {
      expect(respuesta.texto).not.toContain(secreto);
    }
    expect(await instantanea(esc), 'ver el día no escribe').toBe(antes);
  });

  it('ordena por hora y nivel', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    await crearClase(esc.A.id, esc.e2.id, '17:00', { nivel: 'AVANZADO' });
    await crearClase(esc.A.id, esc.e2.id, '08:00', { nivel: 'INTERMEDIO' });

    const cuerpo = await dia(esc, '07:00');

    expect(cuerpo.sesiones.map((s) => `${s.clase.horaInicio} ${s.clase.nivel}`)).toEqual([
      '08:00 INTERMEDIO',
      '17:00 BASICO',
      '17:00 AVANZADO',
    ]);
  });

  it('la fecha va del primer día del mes anterior a hoy; fuera de ahí o mal escrita, 400', async () => {
    const esc = await prepararEscenario(ctx);

    expect((await dia(esc, '10:00', '?fecha=2027-02-01')).fecha).toBe('2027-02-01');
    for (const fecha of ['2027-01-31', '2027-03-09', '2027-02-30', 'hoy']) {
      const respuesta = await elDia(ctx, alas(ctx, esc, '10:00').secretaria, `?fecha=${fecha}`);
      expect(respuesta.status, `${fecha}: ${respuesta.texto}`).toBe(400);
    }
  });

  it('anular el cierre hace que la sesión vuelva a contar (con su falta)', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    const cierre = await sembrarCierre(esc, LUNES, { desde: '17:00', hasta: '18:00' });
    await vuelta(ctx, enLima(LUNES, '20:00'));
    expect(await faltas(esc.A.id)).toEqual([]);
    expect(await estados(esc, '20:00')).toEqual(['17:00 CERRADA']);

    await anularCierre(esc, cierre);
    await vuelta(ctx, enLima(LUNES, '20:05'));

    expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    expect(await estados(esc, '20:06')).toEqual(['17:00 FALTA']);
  });

  describe('«con alumnos» (P-4)', () => {
    /** E1 solo con c1, sin nadie en su horario; `alumno` es de otra clase (los martes de E2). */
    async function sinNadieEnC1() {
      const esc = await prepararEscenario(ctx, { horas: ['17:00'], conAlumnos: false });
      const deE2 = await crearClase(esc.A.id, esc.e2.id, '10:00', { dia: 2 });
      return { esc, deE2 };
    }

    it('una clase extra ese día cuenta', async () => {
      const { esc, deE2 } = await sinNadieEnC1();
      const alumno = await sembrarAlumno(esc, [deE2.id]);
      await insertar('propietario', 'recuperaciones_agendadas', esc.A.id, {
        id: randomUUID(),
        matricula_id: alumno.matriculaId,
        alumno_id: alumno.alumnoId,
        clase_id: esc.c1.id,
        fecha: LUNES,
        estado: 'AGENDADA',
        agendada_por: esc.admin.id,
        agendada_en: CREADO_EN,
        clave_idempotencia: randomUUID(),
        actualizado_en: CREADO_EN,
      });

      await vuelta(ctx, enLima(LUNES, '18:00'));

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    });

    it('una recuperación agendada ese día cuenta', async () => {
      const { esc, deE2 } = await sinNadieEnC1();
      const alumno = await sembrarAlumno(esc, [deE2.id], { mes: 2, estado: 'FINALIZADA' });
      const habilitacion = randomUUID();
      await insertar('propietario', 'clases_recuperables', esc.A.id, {
        id: habilitacion,
        alumno_id: alumno.alumnoId,
        matricula_origen_id: alumno.matriculaId,
        cantidad: 1,
        usadas: 0,
        fecha_limite: '2027-03-31',
        motivo: 'Enfermedad certificada',
        estado: 'VIGENTE',
        autorizado_por: esc.admin.id,
        autorizado_en: CREADO_EN,
        clave_idempotencia: randomUUID(),
        actualizado_en: CREADO_EN,
      });
      await insertar('propietario', 'recuperaciones_agendadas', esc.A.id, {
        id: randomUUID(),
        clase_recuperable_id: habilitacion,
        alumno_id: alumno.alumnoId,
        clase_id: esc.c1.id,
        fecha: LUNES,
        estado: 'AGENDADA',
        agendada_por: esc.admin.id,
        agendada_en: CREADO_EN,
        clave_idempotencia: randomUUID(),
        actualizado_en: CREADO_EN,
      });

      await vuelta(ctx, enLima(LUNES, '18:00'));

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    });
  });

  it('en una fecha que la tarea ya no mira, el registro a mano guarda las seguidas y anular la primera las deja', async () => {
    const esc = await prepararEscenario(ctx);
    const miercoles = () => alas(ctx, esc, '09:00', MIERCOLES).secretaria;

    const marcada = resultado(
      await manual(ctx, miercoles(), { entrenadorId: esc.e1.id, claseId: esc.c1.id, horaLlegada: '16:55' }),
    );

    expect(marcada.continuaHasta).toBe('20:00');
    const guardadas = await asistencias(esc.A.id);
    expect(guardadas.map((f) => [f.hora_inicio, f.estado_llegada, f.clave_idempotencia === null])).toEqual([
      ['17:00', 'PUNTUAL', false],
      ['18:00', 'PUNTUAL', true],
      ['19:00', 'PUNTUAL', true],
    ]);
    expect((await anular(ctx, miercoles(), marcada.asistencia.id)).status).toBe(200);
    expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    expect((await asistencias(esc.A.id)).filter((f) => f.anulada_en === null)).toHaveLength(2);
    expect(MARTES).toBe('2027-03-09');
  });
});
