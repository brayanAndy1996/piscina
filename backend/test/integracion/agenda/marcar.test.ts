// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  asistenciasDe,
  clasesUsadasDe,
  CLAVES_DEL_RESULTADO,
  enLima,
  rechazoDe,
  resultadoDe,
  type Via,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { instantaneaDeFaltas, inasistenciasDe } from '../../utilidades/escenario-faltas';
import {
  type AlumnoDeAgenda,
  agendadasDe,
  crearAlumnoDeAgenda,
  hora,
  INSTANTES_DEL_14,
  LUNES_14_DIC as LUNES_14,
  marcarEn,
  type OpcionesDeAlumnoDeAgenda,
  prepararEscenarioDe018b,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import { habilitacionesDe } from '../../utilidades/escenario-recuperables';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';

// Criterios 28 y 29 (críticos, HU-36, RN-14, RN-16, D-11, D-16, RNF-12): `POST /api/asistencias/qr` y `/manual` no cambian de forma. El marcado arma las sesiones del alumno el día de hoy aunque no tenga matrícula del día y, si la sesión que contiene «ahora» es una agendada, valen en el mismo orden `ALUMNO_INACTIVO`, `ASISTENCIA_YA_REGISTRADA`, `FUERA_DE_HORARIO` y `CLASE_CERRADA`;
// `PAGO_EN_VERIFICACION`, `MENSUALIDAD_NO_VIGENTE`, `SIN_CLASES_RESTANTES` y `CLASE_NO_INCLUIDA` no se aplican (DR-8). Registra la asistencia `RECUPERACION` con la clase de la agendada, `matricula_id` igual a la de origen, `fecha` D y el estado de llegada contra el inicio con la tolerancia (D-11); llena `asistencia_id` y suma 1 a `usadas` de la habilitación en la misma transacción, sin
// tocar `clases_usadas` de ninguna matrícula; responde 201 con `resultadoAsistenciaSchema`, `clases` igual a `{ usadas, totales: cantidad, restantes }` de la habilitación y la clave opcional `recuperacionAgendada: { mesOrigen, fechaLimite }` solo en estas asistencias; no audita. Criterio 29: con `RELOJ` fijo y `TZ=Asia/Tokyo`, la agendada del lunes 14/12/2026 de 19:00 a 20:00 de un alumno sin
// matrícula de diciembre (`ALUMNO_VENCIDO`): `2026-12-14T23:59:59.999Z` responde `FUERA_DE_HORARIO`, `2026-12-15T00:00:00.000Z` registra `PUNTUAL` con `fecha` 2026-12-14, con 10 minutos `00:10:59.999Z` `PUNTUAL` y `00:11:00.000Z` `TARDE`, y `01:00:00.000Z` `FUERA_DE_HORARIO`; ese día a las 19:30, otro alumno de la misma academia sin agendada responde lo de la 009.
// Lecturas estrictas elegidas: (1) la agendada es la del lunes 14/12/2026 de 19:00 a 20:00 (`lunes19`); el alumno tiene su matrícula de origen de noviembre `FINALIZADA` con 12 clases y 8 usadas, una habilitación de 2 clases hasta el 31/12/2026 y la agendada sembrada con la tabla; (2) `mesOrigen` es `AAAA-MM` y `fechaLimite` `AAAA-MM-DD`; (3) un rechazo no escribe nada (ni asistencia, ni descuento,
// ni falta, ni cambio de la agendada ni de la habilitación); (4) las alertas de los rechazos son las de la 009 (`ALUMNO_INACTIVO` roja, `ASISTENCIA_YA_REGISTRADA`, `FUERA_DE_HORARIO` y `CLASE_CERRADA` amarillas); (5) «lo de la 009» para el alumno con su clase normal de las 18:00 que marca a las 19:30 es `FUERA_DE_HORARIO` amarilla; (6) el cierre de la ocurrencia es el del lunes 14/12 de 19:00 a 20:00 sembrado después de agendar.

const ZONA_ORIGINAL = process.env['TZ'];
const CLAVES_CON_AGENDADA = [...CLAVES_DEL_RESULTADO, 'recuperacionAgendada'].sort();

describe.each(['UTC', 'Asia/Tokyo'])(
  'marcar una recuperación agendada con el proceso en TZ=%s (criterios 28 y 29)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: EscenarioMesSiguiente;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe018b(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    /** Un alumno con su habilitación y su agendada del lunes 14/12 de 19:00 a 20:00. */
    async function conAgendada(sobre: OpcionesDeAlumnoDeAgenda = {}) {
      const alumno: AlumnoDeAgenda = await crearAlumnoDeAgenda(ctx, esc, sobre);
      const agendada = await sembrarAgendada(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14,
      });
      return { alumno, agendada };
    }
    const cuentaAuditoria = async (): Promise<number> => {
      const { rows } = await ejecutarComo(
        'propietario',
        'SELECT count(*)::int AS n FROM auditoria WHERE academia_id = $1::uuid',
        [A()],
        {
          academiaId: A(),
        },
      );
      return (rows[0] as { n: number }).n;
    };
    const habilitacionDe = async (alumnoId: string) => (await habilitacionesDe(A(), alumnoId))[0];

    it('el proceso corre en la zona de la prueba y a las 19:00 de Lima del lunes 14/12 ya es el 15/12 en UTC', () => {
      expect(process.env['TZ']).toBe(zona);
      expect(enLima(LUNES_14, '19:00').toISOString()).toBe(INSTANTES_DEL_14.inicio.toISOString());
    });

    describe.each<Via>(['QR', 'MANUAL'])('el marcado por %s (criterios 28 y 29)', (via) => {
      it('a las 19:00 registra la recuperación: 201 PUNTUAL con la fecha del lunes, clases de la habilitación y la clave recuperacionAgendada con mesOrigen y fechaLimite', async () => {
        const { alumno } = await conAgendada();

        const respuesta = await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.inicio, { via });

        const resultado = resultadoDe(respuesta, 201);
        expect(Object.keys(resultado).sort()).toEqual(CLAVES_CON_AGENDADA);
        expect(resultado.asistencia).toMatchObject({
          fecha: LUNES_14,
          estadoLlegada: 'PUNTUAL',
          metodo: via,
          registroPosterior: false,
        });
        expect(new Date(resultado.asistencia.llegadaEn).toISOString()).toBe(INSTANTES_DEL_14.inicio.toISOString());
        expect(resultado.alumno.id).toBe(alumno.alumnoId);
        expect(resultado.clase.id).toBe(esc.lunes19.id);
        expect(resultado.clases).toEqual({ usadas: 1, totales: 2, restantes: 1 });
        expect(resultado.repetida).toBe(false);
        expect((resultado as unknown as Record<string, unknown>)['recuperacionAgendada']).toEqual({
          mesOrigen: '2026-11',
          fechaLimite: '2026-12-31',
        });
        expect(respuesta.texto).not.toContain(alumno.dni);
        expect(respuesta.texto).not.toContain(alumno.token);
      });

      it('la fila es RECUPERACION con la clase de la agendada, la matrícula de origen y la fecha del lunes; llena asistencia_id, suma 1 a usadas, no cambia clases_usadas de la matrícula y no audita', async () => {
        const { alumno, agendada } = await conAgendada();
        const auditoriaAntes = await cuentaAuditoria();

        resultadoDe(await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.inicio, { via }), 201);

        const filas = await asistenciasDe(A(), alumno.alumnoId);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({
          tipo: 'RECUPERACION',
          clase_id: esc.lunes19.id,
          matricula_id: alumno.origenId,
          fecha: LUNES_14,
          estado_llegada: 'PUNTUAL',
          registro_posterior: false,
          metodo: via,
        });
        const [fila] = await agendadasDe(A(), alumno.alumnoId);
        expect(fila?.id).toBe(agendada.id);
        expect(fila?.estado).toBe('AGENDADA');
        expect(fila?.asistencia_id).toBe(filas[0]?.id);
        expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
        expect(await clasesUsadasDe(A(), alumno.origenId), 'no descuenta del plan').toBe(8);
        expect(await cuentaAuditoria(), 'el marcado no audita').toBe(auditoriaAntes);
      });

      it.each([
        ['un milisegundo antes de empezar', INSTANTES_DEL_14.unMsAntes, 'FUERA_DE_HORARIO'],
        ['en el primer instante', INSTANTES_DEL_14.inicio, 'PUNTUAL'],
        ['en el último instante de la tolerancia (19:10:59.999)', INSTANTES_DEL_14.a1059, 'PUNTUAL'],
        ['en el primer instante tarde (19:11:00.000)', INSTANTES_DEL_14.a1100, 'TARDE'],
        ['en la última milésima antes del fin', INSTANTES_DEL_14.unMsAntesDelFin, 'TARDE'],
        ['en el fin exacto de la clase', INSTANTES_DEL_14.fin, 'FUERA_DE_HORARIO'],
      ])('la ventana de Lima %s es %s', async (_nombre, instante, esperado) => {
        const { alumno } = await conAgendada();
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcarEn(ctx, esc, alumno, instante, { via });

        if (esperado === 'FUERA_DE_HORARIO') {
          rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
          expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
        } else {
          const resultado = resultadoDe(respuesta, 201);
          expect(resultado.asistencia).toMatchObject({ fecha: LUNES_14, estadoLlegada: esperado });
          expect((await asistenciasDe(A(), alumno.alumnoId))[0]?.tipo).toBe('RECUPERACION');
        }
      });

      it('ese día a las 19:30 un alumno con su clase normal de las 18:00 y sin agendada responde lo de la 009 (FUERA_DE_HORARIO) y no escribe', async () => {
        await conAgendada();
        const otro = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true, habilitacion: false });
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcarEn(ctx, esc, otro, INSTANTES_DEL_14.a1930, { via });

        rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
      });

      it('la agendada de otro alumno no es su sesión: el alumno que no la tiene no puede marcarla aunque llegue a su hora', async () => {
        await conAgendada();
        const sinAgendada = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: false });
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcarEn(ctx, esc, sinAgendada, INSTANTES_DEL_14.inicio, { via });

        expect(respuesta.status, respuesta.texto).toBe(409);
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
      });

      describe('las validaciones de la 009 que valen y las que no se aplican (criterio 28)', () => {
        it('ALUMNO_INACTIVO: un alumno inactivo con agendada responde 409 ALUMNO_INACTIVO (roja) y no escribe', async () => {
          const { alumno } = await conAgendada({ estadoDelAlumno: 'INACTIVO' });
          const antes = await instantaneaDeFaltas(esc.e);

          const respuesta = await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.inicio, { via });

          rechazoDe(respuesta, 'ALUMNO_INACTIVO', 'ROJA');
          expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
        });

        it('ASISTENCIA_YA_REGISTRADA: el segundo marcado con otra clave responde 409 (amarilla) con la asistencia de hoy, una sola fila y usadas en 1', async () => {
          const { alumno } = await conAgendada();
          resultadoDe(await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.inicio, { via }), 201);

          const segunda = await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.a1059, { via });

          const rechazo = rechazoDe(segunda, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
          expect(rechazo.asistenciaDeHoy).toMatchObject({ estadoLlegada: 'PUNTUAL', metodo: via });
          expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
          expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
        });

        it('CLASE_CERRADA: con un cierre registrado después sobre esa franja, responde 409 CLASE_CERRADA (amarilla), no escribe y la agendada sigue sin asistencia', async () => {
          const { alumno, agendada } = await conAgendada();
          await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });
          const antes = await instantaneaDeFaltas(esc.e);

          const respuesta = await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.inicio, { via });

          rechazoDe(respuesta, 'CLASE_CERRADA', 'AMARILLA');
          expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
          expect((await agendadasDe(A(), alumno.alumnoId)).find((f) => f.id === agendada.id)?.asistencia_id).toBeNull();
        });

        it('MENSUALIDAD_NO_VIGENTE no se aplica: el alumno sin matrícula de diciembre (ALUMNO_VENCIDO) marca su agendada (201)', async () => {
          const { alumno } = await conAgendada();

          const respuesta = await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.inicio, { via });

          expect(respuesta.status, respuesta.texto).toBe(201);
        });

        it('SIN_CLASES_RESTANTES y CLASE_NO_INCLUIDA no se aplican: con la matrícula de diciembre sin clases restantes y de otra clase, marca su agendada (201) y esa matrícula no cambia', async () => {
          const { alumno } = await conAgendada({
            conDiciembre: true,
            claseIds: [esc.martes08.id],
            clasesTotales: 12,
            clasesUsadas: 12,
          });

          const respuesta = await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.inicio, { via });

          expect(respuesta.status, respuesta.texto).toBe(201);
          expect(await clasesUsadasDe(A(), alumno.matriculaId), 'la matrícula de diciembre no cambia').toBe(12);
          expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
        });

        it('PAGO_EN_VERIFICACION no se aplica: con la matrícula de diciembre RESERVADA por un pago en verificación, marca su agendada (201)', async () => {
          const { alumno } = await conAgendada({ conDiciembre: true });
          await ejecutarComo(
            'propietario',
            "UPDATE matriculas SET estado = 'RESERVADA'::estado_matricula, reserva_vence_en = $3::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid",
            [A(), alumno.matriculaId, enLima('2026-12-20', '10:00')],
            { academiaId: A() },
          );

          const respuesta = await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.inicio, { via });

          expect(respuesta.status, respuesta.texto).toBe(201);
        });
      });

      it('una agendada CANCELADA no es una sesión: no se puede marcar, no escribe y no genera falta', async () => {
        const alumno = await crearAlumnoDeAgenda(ctx, esc);
        await sembrarAgendada(esc, {
          habilitacionId: alumno.h.id,
          alumnoId: alumno.alumnoId,
          claseId: esc.lunes19.id,
          fecha: LUNES_14,
          estado: 'CANCELADA',
        });
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.inicio, { via });

        expect(respuesta.status, respuesta.texto).toBe(409);
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
        expect(await inasistenciasDe(A(), alumno.alumnoId)).toHaveLength(0);
      });

      it('la hora del resultado es la de Lima: la respuesta trae horaInicio y horaFin de la clase de la agendada', async () => {
        const { alumno } = await conAgendada();

        const resultado = resultadoDe(await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.a1059, { via }), 201);

        expect(resultado.clase.horaInicio).toMatch(hora('19:00'));
        expect(resultado.clase.horaFin).toMatch(hora('20:00'));
      });
    });

    it('un 201 repetido con la misma clave responde 200 con la misma asistencia, repetida true y la clave recuperacionAgendada, sin escribir otra fila ni sumar otra vez', async () => {
      const { alumno } = await conAgendada();
      const sobre = { claveIdempotencia: '7c1e5f3a-9d2b-4c8e-8a41-3b6f2d9e0a11' };

      const primera = await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.inicio, { sobre });
      const segunda = await marcarEn(ctx, esc, alumno, INSTANTES_DEL_14.a1059, { sobre });

      const uno = resultadoDe(primera, 201);
      const dos = resultadoDe(segunda, 200);
      expect(dos.repetida).toBe(true);
      expect(dos.asistencia.id).toBe(uno.asistencia.id);
      expect(dos.clases).toEqual({ usadas: 1, totales: 2, restantes: 1 });
      expect((dos as unknown as Record<string, unknown>)['recuperacionAgendada']).toEqual({
        mesOrigen: '2026-11',
        fechaLimite: '2026-12-31',
      });
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
    });
  },
);
