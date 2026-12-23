// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 017b, ronda 1 (spec 017-dias-cierre-recuperacion, criterio 41, D-33 y A7, aprobado por Bryan el 05/12/2026): la cabecera del criterio 32 dice «sin la asistencia de esa recuperación» en lugar de «sin asistencia (no `PARTICULAR`) ese día». Sus casos no cambian.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  asistenciasDe,
  cambiarMatricula,
  clasesUsadasDe,
  crearAlumnoConPagoEnVerificacion,
  en,
  enLima,
  filaAsistenciaValida,
  insertarAsistencia,
  marcar,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularCierreComoDueno,
  crearAlumnoDeDiciembre,
  type Escenario017,
  LUNES_7_DIC,
} from '../../utilidades/escenario-cierres';
import {
  ejecutarFaltas,
  crearAlumnoPagadoEn,
  inasistenciasDe,
  instantaneaDeFaltas,
} from '../../utilidades/escenario-faltas';
import {
  prepararEscenarioDe017b,
  SABADO_12_DIC,
  sembrarCierreConRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { ejecutarComo } from '../../utilidades/base-datos';

// Criterio 32 (crítico, D-08, DR-11): la tarea de faltas registra la falta (`clase_id` de la clase, `fecha` de la recuperación) del «alumno con la recuperación» que no tiene la asistencia de esa recuperación (la `RECUPERACION` de su clase y fecha, D-33), al terminar la ventana, con las demás condiciones del criterio 24 de la 009 (le quedan clases, pago confirmado antes del inicio de la recuperación, no `INACTIVO`). Una recuperación de un cierre anulado no genera falta. La falta no
// descuenta. Bordes del criterio 25 de la 009 con la recuperación de 19:00 a 20:00.
// Lecturas estrictas elegidas: (1) el cierre es el del lunes 7/12/2026 de 19:00 a 20:00 y la recuperación, la de la clase del lunes de las 19:00 el sábado 12/12 de 19:00 a 20:00; el alumno es el de diciembre (matrícula del 1 al 31/12, 12 clases, creada el 11/11); (2) la recuperación termina a las 20:00:00.000 de Lima (a las 19:59:59.999 todavía no hay falta; `2026-12-13T01:00:00.000Z`); (3) las vueltas de la tarea se hacen llamando
// a `registrarFaltas(ahora)`; la ventana es la de ayer y hoy (la vuelta del domingo registra la falta del sábado; la del lunes no); (4) con la matrícula `RESERVADA` o `CANCELADA` no hay falta (no es «alumno con la recuperación»); (5) la falta del lunes cerrado nunca existe (criterio 15), ni en la vuelta de la noche ni en la del sábado.

const ZONA_ORIGINAL = process.env['TZ'];
const AL_TERMINAR = '2026-12-13T01:00:00.000Z';

describe.each(['UTC', 'Asia/Tokyo'])(
  'la tarea de faltas y las recuperaciones con el proceso en TZ=%s (criterio 32)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: Escenario017;
    let cierreId: string;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe017b(ctx);
      cierreId = (
        await sembrarCierreConRecuperacion(esc, {
          cierre: { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' },
        })
      ).cierre.id;
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const alumnoDe19 = (sobre: Parameters<typeof crearAlumnoDeDiciembre>[2] = {}) =>
      crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id], ...sobre });
    const faltasDe = (alumno: { alumnoId: string }) => inasistenciasDe(A(), alumno.alumnoId);

    it('el proceso corre en la zona de la prueba y el fin de la recuperación (20:00 de Lima) es 2026-12-13T01:00:00.000Z', () => {
      expect(process.env['TZ']).toBe(zona);
      expect(enLima(SABADO_12_DIC, '20:00').toISOString()).toBe(AL_TERMINAR);
    });

    it('a las 20:00:00.000 registra la falta del alumno que no vino: su clase, la fecha del sábado, su matrícula, «ahora» y sin cubrir; no descuenta', async () => {
      const alumno = await alumnoDe19();

      await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

      const faltas = await faltasDe(alumno);
      expect(faltas).toHaveLength(1);
      expect(faltas[0]).toMatchObject({
        alumno_id: alumno.alumnoId,
        matricula_id: alumno.matriculaId,
        clase_id: esc.lunes19.id,
        fecha: SABADO_12_DIC,
        asistencia_id: null,
        cubierta_en: null,
      });
      expect(faltas[0]?.registrada_en.toISOString()).toBe(AL_TERMINAR);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(0);
    });

    it('a las 19:59:59.999 todavía no hay falta', async () => {
      const alumno = await alumnoDe19();
      const antes = await instantaneaDeFaltas(esc.e);

      await ejecutarFaltas(ctx, new Date(new Date(AL_TERMINAR).getTime() - 1));

      expect(await faltasDe(alumno)).toEqual([]);
      expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
    });

    it('volver a correr la tarea, también más tarde, no crea otra falta ni cambia la registrada', async () => {
      const alumno = await alumnoDe19();
      await ejecutarFaltas(ctx, new Date(AL_TERMINAR));
      const primera = await faltasDe(alumno);

      await ejecutarFaltas(ctx, new Date(AL_TERMINAR));
      await ejecutarFaltas(ctx, enLima(SABADO_12_DIC, '23:30'));

      expect(await faltasDe(alumno)).toEqual(primera);
    });

    it('la ventana de ayer y hoy: la vuelta del domingo 13/12 a las 08:00 registra la falta del sábado; la del lunes 14/12 a las 08:00 no', async () => {
      const delDomingo = await alumnoDe19();

      await ejecutarFaltas(ctx, enLima('2026-12-13', '08:00'));

      expect((await faltasDe(delDomingo)).map((falta) => falta.fecha)).toEqual([SABADO_12_DIC]);
    });

    it('la vuelta del lunes 14/12 a las 08:00, sin que haya corrido antes, ya no registra la falta del sábado', async () => {
      const alumno = await alumnoDe19();

      await ejecutarFaltas(ctx, enLima('2026-12-14', '08:00'));

      expect(await faltasDe(alumno)).toEqual([]);
    });

    it('nunca hay falta de la ocurrencia cerrada del lunes 7/12: solo la de la recuperación del sábado', async () => {
      const alumno = await alumnoDe19();

      await ejecutarFaltas(ctx, enLima(LUNES_7_DIC, '20:00'));
      await ejecutarFaltas(ctx, enLima(LUNES_7_DIC, '23:30'));
      await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

      expect((await faltasDe(alumno)).map((falta) => [falta.fecha, falta.clase_id])).toEqual([
        [SABADO_12_DIC, esc.lunes19.id],
      ]);
    });

    describe('quien no tiene falta', () => {
      it('quien marcó la recuperación (por la API, dentro de la ventana)', async () => {
        const alumno = await alumnoDe19();
        const marcado = await marcar(ctx, 'QR', en(ctx, esc, enLima(SABADO_12_DIC, '19:05')).secretaria, alumno);
        expect(resultadoDe(marcado, 201).asistencia.fecha).toBe(SABADO_12_DIC);

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(alumno)).toEqual([]);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      });

      it('una asistencia PARTICULAR del mismo día no cubre la recuperación: la falta se registra', async () => {
        const alumno = await alumnoDe19();
        const llegada = enLima(SABADO_12_DIC, '10:05');
        await insertarAsistencia(
          'propietario',
          A(),
          filaAsistenciaValida(
            {
              alumnoId: alumno.alumnoId,
              matriculaId: alumno.matriculaId,
              claseId: esc.lunes19.id,
              usuarioId: esc.e.secretariaA.id,
            },
            { tipo: 'PARTICULAR', fecha: SABADO_12_DIC, llegada_en: llegada, registrado_en: llegada },
          ),
        );

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(alumno)).toHaveLength(1);
      });

      it('con la recuperación de un cierre anulado', async () => {
        const alumno = await alumnoDe19();
        await anularCierreComoDueno(A(), cierreId);

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(alumno)).toHaveLength(0);
      });

      it('un alumno de otra clase', async () => {
        const alumno = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.martes08.id] });

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(alumno)).toEqual([]);
      });

      it('un alumno que entró a la clase después del cierre (agregada_en) o cuya matrícula se creó después (creado_en)', async () => {
        const porAgregada = await alumnoDe19();
        await ejecutarComo(
          'propietario',
          'UPDATE matricula_horarios SET agregada_en = $3 WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
          [A(), porAgregada.matriculaId, enLima(LUNES_7_DIC, '19:30')],
          { academiaId: A() },
        );
        const porCreada = await alumnoDe19({ matriculaCreadaEn: enLima(LUNES_7_DIC, '19:30') });

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(porAgregada)).toEqual([]);
        expect(await faltasDe(porCreada)).toEqual([]);
      });

      it.each(['RESERVADA', 'CANCELADA'] as const)('con la matrícula %s', async (estado) => {
        const alumno = await alumnoDe19();
        await cambiarMatricula(A(), alumno.matriculaId, { estado });

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(alumno)).toEqual([]);
      });

      it('con un Yape pendiente de verificación y ninguna matrícula vigente', async () => {
        const reservada = await crearAlumnoConPagoEnVerificacion(ctx, esc, { claseIds: [esc.lunes19.id] });
        await cambiarMatricula(A(), reservada.matriculaId, {
          anio: 2026,
          mes: 12,
          fecha_inicio: '2026-12-01',
          fecha_fin: '2026-12-31',
        });

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(reservada)).toEqual([]);
      });

      it('sin clases restantes, y el alumno INACTIVO', async () => {
        const sinClases = await alumnoDe19({ clasesUsadas: 12 });
        const inactivo = await alumnoDe19({ estadoDelAlumno: 'INACTIVO' });
        const conUna = await alumnoDe19({ clasesUsadas: 11 });

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(sinClases)).toEqual([]);
        expect(await faltasDe(inactivo)).toEqual([]);
        expect(await faltasDe(conUna)).toHaveLength(1);
      });

      it('con el pago confirmado después del inicio de la recuperación; el confirmado antes sí tiene falta', async () => {
        const tarde = await crearAlumnoPagadoEn(ctx, esc, {
          pagadoEn: enLima(SABADO_12_DIC, '19:30'),
          pago: 'YAPE',
          claseIds: [esc.lunes19.id],
        });
        const temprano = await crearAlumnoPagadoEn(ctx, esc, {
          pagadoEn: enLima(SABADO_12_DIC, '10:00'),
          pago: 'YAPE',
          claseIds: [esc.lunes19.id],
        });
        for (const alumno of [tarde, temprano]) {
          await cambiarMatricula(A(), alumno.matriculaId, {
            anio: 2026,
            mes: 12,
            fecha_inicio: '2026-12-01',
            fecha_fin: '2026-12-31',
            estado: 'VIGENTE',
          });
        }

        await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

        expect(await faltasDe(tarde)).toEqual([]);
        expect(await faltasDe(temprano)).toHaveLength(1);
      });
    });

    it('cada academia con lo suyo: la recuperación de B genera la falta de su alumno en B y la de A, la suya en A', async () => {
      const deA = await alumnoDe19();
      const deB = await crearAlumnoDeDiciembre(ctx, esc, { academia: 'B', claseIds: [esc.lunes19B.id] });
      await sembrarCierreConRecuperacion(esc, {
        claseId: esc.lunes19B.id,
        cierre: { academia: 'B', fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' },
      });

      await ejecutarFaltas(ctx, new Date(AL_TERMINAR));

      expect(await faltasDe(deA)).toHaveLength(1);
      const faltasDeB = await inasistenciasDe(esc.e.B.id, deB.alumnoId);
      expect(faltasDeB).toHaveLength(1);
      expect(faltasDeB[0]).toMatchObject({ clase_id: esc.lunes19B.id, fecha: SABADO_12_DIC });
      expect(await asistenciasDe(A(), deA.alumnoId)).toEqual([]);
    });
  },
);
