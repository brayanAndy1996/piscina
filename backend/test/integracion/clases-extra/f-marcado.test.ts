// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { sembrarCobro, sembrarPagoPendiente } from '../../utilidades/cobros';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { sembrarAgendada } from '../../utilidades/escenario-agenda';
import { asistenciasDe, marcar, rechazoDe, resultadoDe, type Via } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { sembrarHabilitacion, sembrarMatriculaDeOrigen } from '../../utilidades/escenario-recuperables';
import { llenarClase } from '../../utilidades/inscripciones';
import {
  alumnoDeMarzo,
  type AlumnoExtra,
  enLima,
  type Escenario045,
  extrasDe,
  JUE25,
  LUN22,
  LUN29,
  lmv,
  MAR23,
  MARZO,
  MIE24,
  prepararEscenarioDe045,
  SAB27,
  sembrarExtra,
  sesiones,
  usadasDe,
} from './utilidades';

// Criterio 11 (crítico, RN-14, D-11, D-16): la sesión es la que contiene «ahora», y su asistencia, solo la de esa hora (la tabla de la spec, con LMV 18:00 y una extra el miércoles 24/03 a las 19:00). Igual por QR y por búsqueda.
// Criterio 12 (crítico): sin ninguna en curso, la sesión que se mira es la próxima de hoy y, si ya no hay, la última.
// Criterio 13 (crítico, D-16, P-2): se marca una vez en cada clase; el 201 lleva `siguienteClase` si otra sesión suya empieza justo al terminar esta y le quedan clases.
// Criterio 14 (crítico): en una extra valen las validaciones de hoy en su orden; no se miran `CLASE_NO_INCLUIDA` ni el cupo; a la misma hora gana su horario, después la recuperación de cierre, la extra y la recuperable.
// La respuesta suma `claseExtra: true` (solo en la de una extra) y `siguienteClase` (solo si corresponde).

const AHORA = enLima(LUN22, '10:00');

type Marcado = ReturnType<typeof resultadoDe> & {
  claseExtra?: boolean;
  siguienteClase?: { horaInicio: string; horaFin: string };
  recuperacion?: unknown;
};

describe('el marcado con clases extra (criterios 11 a 14)', () => {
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
  const leer = (a: AlumnoExtra, fecha: string, hora: string, via: Via = 'QR') =>
    marcar(ctx, via, sesiones(ctx, esc, enLima(fecha, hora)).secretaria, a);
  const registrado = (respuesta: Awaited<ReturnType<typeof leer>>) => resultadoDe(respuesta) as Marcado;
  const cambiarMatricula = (a: AlumnoExtra, estado: string) =>
    ejecutarComo(
      'propietario',
      `UPDATE matriculas SET estado = $3::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [a.academiaId, a.matriculaId, estado],
      { academiaId: a.academiaId },
    );
  /** Un alumno LMV 18:00 con su extra del miércoles 24/03 a las 19:00. */
  async function conExtraDel24(usadas = 0) {
    const a = await alumnoDeMarzo(esc, { usadas });
    const extraId = await sembrarExtra(esc, a, esc.miercoles19.id, MIE24);
    return { a, extraId };
  }

  describe.each<Via>(['QR', 'MANUAL'])('qué lectura cuenta para qué clase, por %s (criterio 11)', (via) => {
    it('17:59:59.999 fuera de horario; 18:05 marca la de las 18:00; 18:06 y 18:59:59.999 ya registrada; 19:00 marca la extra; 20:00 ya registrada', async () => {
      const { a, extraId } = await conExtraDel24();

      const temprano = rechazoDe(await leer(a, MIE24, '17:59:59.999', via), 'FUERA_DE_HORARIO', 'AMARILLA');
      expect(temprano.claseDeHoy).toEqual({ horaInicio: '18:00', horaFin: '19:00' });

      const primera = registrado(await leer(a, MIE24, '18:05', via));
      expect(primera.asistencia).toMatchObject({ estadoLlegada: 'PUNTUAL', metodo: via });
      expect(primera.clase.id).toBe(esc.e.miercoles.id);
      expect(primera.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
      expect(primera.claseExtra).toBeUndefined();

      for (const hora of ['18:06', '18:59:59.999']) {
        const repetida = rechazoDe(await leer(a, MIE24, hora, via), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
        expect(repetida.asistenciaDeHoy, hora).toMatchObject({ horaLlegada: '18:05', metodo: via });
      }
      expect(await usadasDe(a)).toBe(1);

      const extra = registrado(await leer(a, MIE24, '19:00', via));
      expect(extra.claseExtra).toBe(true);
      expect(extra.clase.id).toBe(esc.miercoles19.id);
      expect(extra.asistencia).toMatchObject({ estadoLlegada: 'PUNTUAL', horaLlegada: '19:00' });
      expect(extra.clases).toEqual({ usadas: 2, totales: 12, restantes: 10 });
      expect(extra.siguienteClase).toBeUndefined();

      const despues = rechazoDe(await leer(a, MIE24, '20:00', via), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      expect(despues.asistenciaDeHoy).toMatchObject({ horaLlegada: '19:00' });

      const filas = await asistenciasDe(A(), a.alumnoId);
      expect(filas.map((f) => [f.tipo, f.clase_id, f.matricula_id])).toEqual([
        ['NORMAL', esc.e.miercoles.id, a.matriculaId],
        ['RECUPERACION', esc.miercoles19.id, a.matriculaId],
      ]);
      const [fila] = await extrasDe(a);
      expect(fila).toMatchObject({ id: extraId, asistencia_id: filas[1]?.id, estado: 'AGENDADA' });
      expect(await usadasDe(a)).toBe(2);
    });
  });

  it('a las 19:30, sin haber leído antes, marca la extra como TARDE (contra su inicio)', async () => {
    const { a } = await conExtraDel24();

    const extra = registrado(await leer(a, MIE24, '19:30'));

    expect([extra.claseExtra, extra.asistencia.estadoLlegada]).toEqual([true, 'TARDE']);
    expect(await usadasDe(a)).toBe(1);
  });

  it('a las 20:00, si fue a su clase pero no a la extra, FUERA_DE_HORARIO con la de las 19:00 (no «ya registrada»)', async () => {
    const { a } = await conExtraDel24();
    registrado(await leer(a, MIE24, '18:05'));

    const rechazo = rechazoDe(await leer(a, MIE24, '20:00'), 'FUERA_DE_HORARIO', 'AMARILLA');

    expect(rechazo.claseDeHoy).toEqual({ horaInicio: '19:00', horaFin: '20:00' });
  });

  it('con el proceso en TZ=Asia/Tokyo, las 18:05 y las 19:00 de Lima marcan cada clase', async () => {
    const original = process.env['TZ'];
    process.env['TZ'] = 'Asia/Tokyo';
    try {
      const { a } = await conExtraDel24();

      registrado(await leer(a, MIE24, '18:05'));
      const extra = registrado(await leer(a, MIE24, '19:00'));

      expect(extra.claseExtra).toBe(true);
      expect(await usadasDe(a)).toBe(2);
    } finally {
      if (original === undefined) delete process.env['TZ'];
      else process.env['TZ'] = original;
    }
  });

  describe('entre dos clases (criterio 12)', () => {
    /** Horario los lunes a las 08:00 y una extra el lunes 29/03 a las 17:00. */
    async function conDosHoras() {
      const a = await alumnoDeMarzo(esc, { claseIds: [esc.e.lunes08.id] });
      await sembrarExtra(esc, a, esc.e.lunes17.id, LUN29);
      return a;
    }
    const claseDeHoy = async (a: AlumnoExtra, hora: string) =>
      rechazoDe(await leer(a, LUN29, hora), 'FUERA_DE_HORARIO', 'AMARILLA').claseDeHoy?.horaInicio;

    it('antes de la primera se mira la primera; entre las dos, la de las 17:00; después de las dos, la última', async () => {
      const a = await conDosHoras();

      expect(await claseDeHoy(a, '07:00')).toBe('08:00');
      expect(await claseDeHoy(a, '12:00')).toBe('17:00');
      expect(await claseDeHoy(a, '16:59:59.999')).toBe('17:00');
      expect(await claseDeHoy(a, '20:00')).toBe('17:00');
    });

    it('quien marcó a las 08:00 recibe a las 12:00 FUERA_DE_HORARIO con la de las 17:00, no «ya registrada»; y a las 17:05 la marca', async () => {
      const a = await conDosHoras();
      registrado(await leer(a, LUN29, '08:05'));

      expect(await claseDeHoy(a, '12:00')).toBe('17:00');
      const extra = registrado(await leer(a, LUN29, '17:05'));

      expect(extra.claseExtra).toBe(true);
      expect(await usadasDe(a)).toBe(2);
    });
  });

  describe('dos seguidas (criterio 13)', () => {
    it('la primera lectura registra una sola y avisa con siguienteClase de las 19:00; la segunda, por búsqueda a las 19:00:05, registra la otra sin aviso', async () => {
      const { a } = await conExtraDel24();

      const primera = registrado(await leer(a, MIE24, '18:05'));
      expect(primera.siguienteClase).toEqual({ horaInicio: '19:00', horaFin: '20:00' });
      expect(await asistenciasDe(A(), a.alumnoId)).toHaveLength(1);

      const segunda = registrado(await leer(a, MIE24, '19:00:05', 'MANUAL'));

      expect(segunda.siguienteClase).toBeUndefined();
      expect(await asistenciasDe(A(), a.alumnoId)).toHaveLength(2);
    });

    it('si la extra va antes (17:00) y después su clase (18:00), la extra avisa de la de las 18:00', async () => {
      const a = await alumnoDeMarzo(esc);
      await sembrarExtra(esc, a, esc.e.lunes17.id, LUN29);

      const primera = registrado(await leer(a, LUN29, '17:05'));

      expect(primera.claseExtra).toBe(true);
      expect(primera.siguienteClase).toEqual({ horaInicio: '18:00', horaFin: '19:00' });
    });

    it('sin siguienteClase si la otra no empieza justo al terminar (extra a las 20:00) o si no le quedan clases', async () => {
      const conHueco = await alumnoDeMarzo(esc);
      await sembrarExtra(esc, conHueco, esc.miercoles20.id, MIE24);
      const { a: conUna } = await conExtraDel24(11);

      const uno = registrado(await leer(conHueco, MIE24, '18:05'));
      const otro = registrado(await leer(conUna, MIE24, '18:05'));

      expect([uno.siguienteClase, otro.siguienteClase]).toEqual([undefined, undefined]);
    });
  });

  describe('validaciones de una extra (criterio 14)', () => {
    /** LMV 18:00 con una extra el martes 23/03 a las 18:00: el martes no tiene otra clase. */
    async function delMartes(usadas = 0) {
      const a = await alumnoDeMarzo(esc, { usadas });
      await sembrarExtra(esc, a, esc.e.martes.id, MAR23);
      return a;
    }
    const inactivar = (a: AlumnoExtra) => cambiarAlumno(a.academiaId, a.alumnoId, { estado: 'INACTIVO' });
    const cerrar = () => sembrarCierre(esc, { fecha: MAR23, horaInicio: '18:00', horaFin: '19:00' });
    async function enVerificacion(a: AlumnoExtra) {
      await cambiarMatricula(a, 'FINALIZADA');
      const cobro = await sembrarCobro({
        academiaId: a.academiaId,
        planId: esc.e.plan.id,
        claseIds: lmv(esc),
        desde: MARZO,
        meses: 1,
        conSolicitud: false,
        estado: 'RESERVADA',
        alumnoId: a.alumnoId,
        dni: a.dni,
        clasesTotales: 12,
      });
      await sembrarPagoPendiente(cobro, { fechaOperacion: LUN22 });
    }

    it.each([
      ['ALUMNO_INACTIVO', 'ROJA', inactivar],
      ['MENSUALIDAD_NO_VIGENTE', 'ROJA', (a: AlumnoExtra) => cambiarMatricula(a, 'FINALIZADA')],
      ['PAGO_EN_VERIFICACION', 'ROJA', enVerificacion],
      ['CLASE_CERRADA', 'AMARILLA', cerrar],
    ] as const)('%s', async (codigo, alerta, preparar) => {
      const a = await delMartes();
      await preparar(a);

      rechazoDe(await leer(a, MAR23, '18:05'), codigo, alerta);
      expect(await asistenciasDe(A(), a.alumnoId)).toEqual([]);
    });

    it('SIN_CLASES_RESTANTES, y va antes que FUERA_DE_HORARIO', async () => {
      const a = await delMartes(12);

      rechazoDe(await leer(a, MAR23, '18:05'), 'SIN_CLASES_RESTANTES', 'ROJA');
      rechazoDe(await leer(a, MAR23, '17:00'), 'SIN_CLASES_RESTANTES', 'ROJA');
    });

    it('FUERA_DE_HORARIO con la hora de la extra, y va antes que CLASE_CERRADA', async () => {
      const a = await delMartes();
      await cerrar();

      const rechazo = rechazoDe(await leer(a, MAR23, '17:00'), 'FUERA_DE_HORARIO', 'AMARILLA');

      expect(rechazo.claseDeHoy).toEqual({ horaInicio: '18:00', horaFin: '19:00' });
    });

    it('el orden: inactivo gana a todo, y sin mensualidad gana a sin clases', async () => {
      const a = await delMartes(12);
      await cambiarMatricula(a, 'FINALIZADA');
      rechazoDe(await leer(a, MAR23, '17:00'), 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
      await inactivar(a);

      rechazoDe(await leer(a, MAR23, '17:00'), 'ALUMNO_INACTIVO', 'ROJA');
    });

    it('no mira si la clase está en su horario ni en los días de su plan, ni el cupo: con la hora cerrada se marca (201)', async () => {
      const a = await alumnoDeMarzo(esc);
      await sembrarExtra(esc, a, esc.c.id, SAB27);
      await ponerCupo(A(), '10:00', null);

      const extra = registrado(await leer(a, SAB27, '10:05'));

      expect([extra.claseExtra, extra.clase.id]).toEqual([true, esc.c.id]);
    });

    it('no mira el cupo: con la hora ya pasada de 20 se marca (201), su lugar ya estaba tomado', async () => {
      await llenarClase(A(), esc.e.martes.id, esc.e.plan.id, 20, { mes: MARZO, ahora: AHORA });
      const a = await delMartes();

      expect(registrado(await leer(a, MAR23, '18:05')).claseExtra).toBe(true);
    });

    describe('a la misma hora, una sola asistencia y un solo descuento', () => {
      it('la clase de su horario gana a la extra', async () => {
        const a = await alumnoDeMarzo(esc);
        await sembrarExtra(esc, a, esc.e.lunes.id, LUN22);

        const resultado = registrado(await leer(a, LUN22, '18:05'));

        expect(resultado.claseExtra).toBeUndefined();
        expect((await asistenciasDe(A(), a.alumnoId)).map((f) => f.tipo)).toEqual(['NORMAL']);
        expect(await usadasDe(a)).toBe(1);
        expect((await extrasDe(a))[0]?.asistencia_id).toBeNull();
        rechazoDe(await leer(a, LUN22, '18:10'), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      });

      it('la recuperación de un cierre gana a la extra', async () => {
        const a = await alumnoDeMarzo(esc);
        const cierre = await sembrarCierre(esc, { fecha: MIE24, horaInicio: '18:00', horaFin: '19:00' });
        await sembrarRecuperacion(esc, {
          cierreId: cierre.id,
          claseId: esc.e.miercoles.id,
          fecha: SAB27,
          horaInicio: '10:00',
        });
        await sembrarExtra(esc, a, esc.c.id, SAB27);

        const resultado = registrado(await leer(a, SAB27, '10:05'));

        expect(resultado.recuperacion).toBeDefined();
        expect(resultado.claseExtra).toBeUndefined();
        expect(await usadasDe(a)).toBe(1);
        expect((await extrasDe(a))[0]?.asistencia_id).toBeNull();
      });

      it('la extra gana a la recuperable (agendada de la 018): descuenta del plan y la habilitación no se usa', async () => {
        const a = await alumnoDeMarzo(esc);
        const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes: { anio: 2027, mes: 2 } });
        const h = await sembrarHabilitacion(esc, {
          alumnoId: a.alumnoId,
          matriculaOrigenId: origenId,
          fechaLimite: '2027-03-31',
          autorizadoEn: enLima('2027-03-01', '10:00'),
        });
        await sembrarAgendada(esc, {
          habilitacionId: h.id,
          alumnoId: a.alumnoId,
          claseId: esc.interJueves18.id,
          fecha: JUE25,
        });
        await sembrarExtra(esc, a, esc.jueves18.id, JUE25);

        const resultado = registrado(await leer(a, JUE25, '18:05'));

        expect([resultado.claseExtra, resultado.clase.id]).toEqual([true, esc.jueves18.id]);
        expect(await usadasDe(a)).toBe(1);
        const { rows } = await ejecutarComo(
          'propietario',
          `SELECT usadas::int AS n FROM clases_recuperables WHERE academia_id = $1::uuid AND id = $2::uuid`,
          [A(), h.id],
          { academiaId: A() },
        );
        expect(rows).toEqual([{ n: 0 }]);
        expect(await asistenciasDe(A(), a.alumnoId)).toHaveLength(1);
      });
    });
  });
});
