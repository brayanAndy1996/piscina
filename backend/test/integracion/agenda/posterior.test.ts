// spec: 018-clases-recuperables (pruebas protegidas)
// A5 aprobado por Bryan el 06/12/2026 (lo esperado se alinea con la 005, la 009 y la 018a).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  asistenciasDe,
  CLAVES_DEL_RESULTADO,
  clasesUsadasDe,
  en,
  enLima,
  rechazoDe,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ejecutarFaltas,
  inasistenciasDe,
  instantaneaDeFaltas,
  registrarPosterior,
} from '../../utilidades/escenario-faltas';
import {
  ACCION_POSTERIOR,
  agendadasDe,
  crearAlumnoDeAgenda,
  LUNES_14_DIC,
  LUNES_21_DIC,
  type OpcionesDeAlumnoDeAgenda,
  prepararEscenarioDe018b,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { habilitacionesDe } from '../../utilidades/escenario-recuperables';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 30 (crítico, D-16, DR-10): `POST /api/asistencias/posterior` con `fecha` D y una `horaLlegada` dentro de la ventana de una agendada ya terminada del alumno la registra como en el criterio 28 (tipo `RECUPERACION`, `registro_posterior`, el motivo, `matricula_id` de origen, `asistencia_id` de la agendada, `usadas` + 1, la clave `recuperacionAgendada`) con su auditoría `ASISTENCIA_POSTERIOR_REGISTRADA`
// (con `recuperacionAgendada: true` en `datosDespues`), y cubre la falta de esa agendada (su clase y su fecha) si existe, nunca la de otra sesión. Como la agendada ya no aparta, exige `usadas + agendadas que apartan < cantidad`; si no, 409 `SIN_CLASES_RESTANTES`. Valen las demás reglas del criterio 28 de la 009 y no se exige mensualidad.
// Lecturas estrictas elegidas: (1) la agendada es la del lunes 14/12/2026 de 19:00 a 20:00 (`lunes19`) y el «ahora» por defecto, ese lunes a las 20:30 de Lima; (2) la agendada «terminó» desde su fin exacto (20:00:00.000; a las 19:59:59.999 todavía no, `CLASE_NO_TERMINADA`, como en la 017); (3) una hora fuera de la ventana es `HORA_FUERA_DE_LA_CLASE`; (4) sin agendada ni sesión para el alumno, `FUERA_DE_HORARIO`; (5) la
// «otra sesión» es la clase normal de las 18:00 del mismo lunes de un alumno con matrícula de diciembre: su falta no se cubre con la asistencia de la agendada; (6) `SIN_CLASES_RESTANTES` se prueba con una habilitación de 1 clase, la agendada del 14/12 ya terminada y otra agendada del 21/12 que sigue apartando; (7) la respuesta lleva las demás claves del resultado sin cambios.

const ZONA_ORIGINAL = process.env['TZ'];
const MOTIVO = 'La secretaria no estaba en la entrada';
const CLAVES_CON_AGENDADA = [...CLAVES_DEL_RESULTADO, 'recuperacionAgendada'].sort();

describe.each(['UTC', 'Asia/Tokyo'])(
  'el registro posterior de una recuperación agendada con el proceso en TZ=%s (criterio 30)',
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
    const AHORA = () => enLima(LUNES_14_DIC, '20:30');
    async function conAgendada(sobre: OpcionesDeAlumnoDeAgenda = {}, fecha = LUNES_14_DIC) {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, sobre);
      const agendada = await sembrarAgendada(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: esc.lunes19.id,
        fecha,
      });
      return { alumno, agendada };
    }
    const registrar = (
      alumno: { alumnoId: string },
      horaLlegada: string,
      sobre: Objeto = {},
      opciones: { fecha?: string; instante?: Date } = {},
    ): Promise<RespuestaApi> =>
      registrarPosterior(
        ctx,
        en(ctx, esc, opciones.instante ?? AHORA()).secretaria,
        alumno.alumnoId,
        opciones.fecha ?? LUNES_14_DIC,
        horaLlegada,
        { motivo: MOTIVO, ...sobre },
      );
    const habilitacionDe = async (alumnoId: string) => (await habilitacionesDe(A(), alumnoId))[0];

    it('registra la recuperación terminada: 201 con registroPosterior true, MANUAL, la fecha del lunes y la clave recuperacionAgendada; la fila es RECUPERACION con la matrícula de origen, llena asistencia_id y suma 1 a usadas sin tocar clases_usadas', async () => {
      const { alumno, agendada } = await conAgendada();

      const respuesta = await registrar(alumno, '19:05');

      const resultado = resultadoDe(respuesta, 201);
      expect(Object.keys(resultado).sort()).toEqual(CLAVES_CON_AGENDADA);
      expect(resultado.asistencia).toMatchObject({
        fecha: LUNES_14_DIC,
        horaLlegada: '19:05',
        estadoLlegada: 'PUNTUAL',
        metodo: 'MANUAL',
        registroPosterior: true,
      });
      expect(new Date(resultado.asistencia.llegadaEn).toISOString()).toBe(enLima(LUNES_14_DIC, '19:05').toISOString());
      expect(resultado.clase.id).toBe(esc.lunes19.id);
      expect(resultado.clases).toEqual({ usadas: 1, totales: 2, restantes: 1 });
      expect((resultado as unknown as Objeto)['recuperacionAgendada']).toEqual({
        mesOrigen: '2026-11',
        fechaLimite: '2026-12-31',
      });
      const [fila] = await asistenciasDe(A(), alumno.alumnoId);
      expect(fila).toMatchObject({
        tipo: 'RECUPERACION',
        clase_id: esc.lunes19.id,
        matricula_id: alumno.origenId,
        fecha: LUNES_14_DIC,
        metodo: 'MANUAL',
        registro_posterior: true,
        motivo: MOTIVO,
        registrado_por: esc.e.secretariaA.id,
      });
      expect(fila?.registrado_en.toISOString()).toBe(AHORA().toISOString());
      expect((await agendadasDe(A(), alumno.alumnoId)).find((f) => f.id === agendada.id)?.asistencia_id).toBe(fila?.id);
      expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
      expect(await clasesUsadasDe(A(), alumno.origenId)).toBe(8);
    });

    it.each([
      ['19:00', 'PUNTUAL'],
      ['19:10', 'PUNTUAL'],
      ['19:11', 'TARDE'],
      ['19:59', 'TARDE'],
    ])('la hora de llegada %s se registra %s (D-11, 10 minutos de tolerancia)', async (horaLlegada, estado) => {
      const { alumno } = await conAgendada();

      const resultado = resultadoDe(await registrar(alumno, horaLlegada), 201);

      expect(resultado.asistencia.estadoLlegada).toBe(estado);
    });

    it('la auditoría ASISTENCIA_POSTERIOR_REGISTRADA lleva recuperacionAgendada: true en datosDespues, el motivo y el actor, sin DNI', async () => {
      const { alumno } = await conAgendada();

      const resultado = resultadoDe(await registrar(alumno, '19:05'), 201);

      const filas = await leerAuditoriaDeAcademia(A(), ACCION_POSTERIOR);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entidad: 'asistencia',
        entidad_id: resultado.asistencia.id,
        actor_id: esc.e.secretariaA.id,
        motivo: MOTIVO,
      });
      expect(filas[0]?.datos_despues).toMatchObject({
        alumnoId: alumno.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
        recuperacionAgendada: true,
      });
      expect(JSON.stringify(filas[0])).not.toContain(alumno.dni);
    });

    it('no exige mensualidad: el alumno sin matrícula de diciembre (ALUMNO_VENCIDO) la registra', async () => {
      const { alumno } = await conAgendada();

      expect((await registrar(alumno, '19:05')).status).toBe(201);
    });

    describe('las faltas', () => {
      it('cubre la falta de la agendada si la tarea ya la registró: asistencia_id y cubierta_en «ahora», y la falta no se duplica', async () => {
        const { alumno } = await conAgendada();
        await ejecutarFaltas(ctx, AHORA());
        const [falta] = await inasistenciasDe(A(), alumno.alumnoId);
        expect(falta).toMatchObject({
          clase_id: esc.lunes19.id,
          fecha: LUNES_14_DIC,
          matricula_id: alumno.origenId,
          asistencia_id: null,
        });

        const resultado = resultadoDe(await registrar(alumno, '19:20'), 201);

        const faltas = await inasistenciasDe(A(), alumno.alumnoId);
        expect(faltas).toHaveLength(1);
        expect(faltas[0]?.asistencia_id).toBe(resultado.asistencia.id);
        expect(faltas[0]?.cubierta_en?.toISOString()).toBe(AHORA().toISOString());
      });

      it('el registro posterior antes de que corra la tarea no deja ninguna falta (la tarea ya no la crea)', async () => {
        const { alumno } = await conAgendada();
        resultadoDe(await registrar(alumno, '19:05'), 201);

        await ejecutarFaltas(ctx, enLima(LUNES_14_DIC, '21:00'));

        expect(await inasistenciasDe(A(), alumno.alumnoId)).toEqual([]);
      });

      it('nunca cubre la falta de otra sesión: la falta de la clase normal de las 18:00 del mismo lunes sigue sin cubrir', async () => {
        const { alumno } = await conAgendada({ conDiciembre: true });
        await ejecutarFaltas(ctx, AHORA());
        const delDia = async () =>
          (await inasistenciasDe(A(), alumno.alumnoId)).filter((f) => f.fecha === LUNES_14_DIC);
        const antes = await delDia();
        expect(antes.map((f) => f.clase_id).sort()).toEqual([alumno.claseId, esc.lunes19.id].sort());

        const resultado = resultadoDe(await registrar(alumno, '19:05'), 201);

        const despues = await delDia();
        expect(despues).toHaveLength(2);
        expect(despues.find((f) => f.clase_id === esc.lunes19.id)?.asistencia_id).toBe(resultado.asistencia.id);
        expect(despues.find((f) => f.clase_id === alumno.claseId)?.asistencia_id).toBeNull();
      });
    });

    describe('las unidades de la habilitación (DR-10)', () => {
      it('con una habilitación de 1 clase, la agendada terminada y otra agendada del 21/12 que sigue apartando: 409 SIN_CLASES_RESTANTES, sin escribir ni auditar', async () => {
        const { alumno } = await conAgendada({ habilitacion: { cantidad: 1 } });
        await sembrarAgendada(esc, {
          habilitacionId: alumno.h.id,
          alumnoId: alumno.alumnoId,
          claseId: esc.lunes19.id,
          fecha: LUNES_21_DIC,
        });
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await registrar(alumno, '19:05');

        rechazoDe(respuesta, 'SIN_CLASES_RESTANTES', 'ROJA');
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_POSTERIOR)).toHaveLength(0);
      });

      it('con una habilitación de 1 clase y solo la agendada terminada, se registra (usadas + las que apartan = 0 < 1) y usadas llega a 1', async () => {
        const { alumno } = await conAgendada({ habilitacion: { cantidad: 1 } });

        const respuesta = await registrar(alumno, '19:05');

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
      });
    });

    describe('lo que se rechaza, sin escribir ni auditar', () => {
      const sinCambios = async (
        alumno: { alumnoId: string },
        horaLlegada: string,
        codigo: string,
        opciones: { instante?: Date; fecha?: string; alerta?: 'ROJA' | 'AMARILLA' } = {},
      ) => {
        const { alerta = 'AMARILLA', ...deLaLlamada } = opciones;
        const antes = await instantaneaDeFaltas(esc.e);
        const auditoria = await leerAuditoriaDeAcademia(A(), ACCION_POSTERIOR);

        const respuesta = await registrar(alumno, horaLlegada, {}, deLaLlamada);

        rechazoDe(respuesta, codigo, alerta);
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_POSTERIOR)).toHaveLength(auditoria.length);
      };

      it.each([
        ['un minuto antes de empezar (18:59)', '18:59'],
        ['en el fin exacto (20:00)', '20:00'],
        ['a media mañana (10:00)', '10:00'],
      ])(
        'una hora de llegada fuera de la ventana de la agendada, %s: HORA_FUERA_DE_LA_CLASE',
        async (_nombre, hora) => {
          const { alumno } = await conAgendada();

          await sinCambios(alumno, hora, 'HORA_FUERA_DE_LA_CLASE');
        },
      );

      it('la agendada sin terminar: a las 19:59:59.999 responde CLASE_NO_TERMINADA y a las 20:00:00.000 se registra', async () => {
        const { alumno } = await conAgendada();

        await sinCambios(alumno, '19:05', 'CLASE_NO_TERMINADA', {
          instante: new Date(enLima(LUNES_14_DIC, '20:00').getTime() - 1),
        });

        const alFin = await registrar(alumno, '19:05', {}, { instante: enLima(LUNES_14_DIC, '20:00') });
        expect(resultadoDe(alFin, 201).asistencia.registroPosterior).toBe(true);
      });

      it('un alumno sin agendada ese día: MENSUALIDAD_NO_VIGENTE (sin sesión agendada rige la 009b)', async () => {
        await conAgendada();
        const sin = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: false });

        await sinCambios(sin, '19:05', 'MENSUALIDAD_NO_VIGENTE', { alerta: 'ROJA' });
      });

      it('una agendada CANCELADA no vale: MENSUALIDAD_NO_VIGENTE (sin sesión agendada rige la 009b)', async () => {
        const alumno = await crearAlumnoDeAgenda(ctx, esc);
        await sembrarAgendada(esc, {
          habilitacionId: alumno.h.id,
          alumnoId: alumno.alumnoId,
          claseId: esc.lunes19.id,
          fecha: LUNES_14_DIC,
          estado: 'CANCELADA',
        });

        await sinCambios(alumno, '19:05', 'MENSUALIDAD_NO_VIGENTE', { alerta: 'ROJA' });
      });

      it('con la habilitación anulada la agendada no vale: MENSUALIDAD_NO_VIGENTE (sin sesión agendada rige la 009b)', async () => {
        const { alumno } = await conAgendada();
        await ejecutarComo(
          'propietario',
          `UPDATE clases_recuperables SET estado = 'ANULADA'::estado_clase_recuperable, anulado_por = $3::uuid, anulado_en = $4::timestamptz, motivo_anulacion = 'Se anuló para la prueba', actualizado_en = $4::timestamptz
            WHERE academia_id = $1::uuid AND id = $2::uuid`,
          [A(), alumno.h.id, esc.e.adminA.id, enLima('2026-12-10', '10:00')],
          { academiaId: A() },
        );

        await sinCambios(alumno, '19:05', 'MENSUALIDAD_NO_VIGENTE', { alerta: 'ROJA' });
      });

      it('la segunda vez con otra clave responde ASISTENCIA_YA_REGISTRADA', async () => {
        const { alumno } = await conAgendada();
        resultadoDe(await registrar(alumno, '19:05'), 201);

        await sinCambios(alumno, '19:07', 'ASISTENCIA_YA_REGISTRADA');
      });
    });

    it('con la misma clave y el mismo pedido el reintento responde 200 repetida con la misma asistencia y la clave recuperacionAgendada, sin sumar otra vez', async () => {
      const { alumno } = await conAgendada();
      const sobre = { claveIdempotencia: '2f9d1c5e-3b7a-4e68-9a02-5c8d7e1b4f33' };

      const primera = resultadoDe(await registrar(alumno, '19:05', sobre), 201);
      const segunda = resultadoDe(await registrar(alumno, '19:05', sobre), 200);

      expect(segunda.repetida).toBe(true);
      expect(segunda.asistencia.id).toBe(primera.asistencia.id);
      expect((segunda as unknown as Objeto)['recuperacionAgendada']).toEqual({
        mesOrigen: '2026-11',
        fechaLimite: '2026-12-31',
      });
      expect((await habilitacionDe(alumno.alumnoId))?.usadas).toBe(1);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });
  },
);
