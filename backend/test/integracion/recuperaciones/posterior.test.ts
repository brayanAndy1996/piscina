// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
  anularCierreComoDueno,
  crearAlumnoDeDiciembre,
  type Escenario017,
  LUNES_7_DIC,
} from '../../utilidades/escenario-cierres';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ejecutarFaltas,
  inasistenciasDe,
  instantaneaDeFaltas,
  registrarPosterior,
} from '../../utilidades/escenario-faltas';
import {
  hora,
  prepararEscenarioDe017b,
  SABADO_12_DIC,
  sembrarCierreConRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 31 (crítico, D-16): `POST /api/asistencias/posterior` con `fecha` D y una `horaLlegada` dentro de la ventana de una recuperación ya terminada del alumno la registra con `tipo` `RECUPERACION`, `registro_posterior`, el motivo y su auditoría `ASISTENCIA_POSTERIOR_REGISTRADA` (con `recuperacion: true` en `datosDespues`), y cubre su falta si existe. Las demás reglas del criterio 28 de la 009 no cambian.
// Lecturas estrictas elegidas: (1) el cierre es el del lunes 7/12/2026 de 19:00 a 20:00 y la recuperación, la de la clase del lunes de las 19:00 el sábado 12/12 de 19:00 a 20:00; el «ahora» por defecto es el sábado 12/12 a las 20:30 de Lima; (2) la recuperación «terminó» desde su fin exacto (20:00:00.000; a las 19:59:59.999 todavía no); (3) la respuesta 201 lleva la clave `recuperacion` (como en el marcado) y las demás claves del resultado
// sin cambios; (4) sin sesión de recuperación para el alumno (otra clase, ingresó después del cierre, cierre anulado) el rechazo es `FUERA_DE_HORARIO`; (5) una hora fuera de la ventana de la recuperación es `HORA_FUERA_DE_LA_CLASE`; (6) una clase normal sigue como en la 009: `tipo` `NORMAL` y sin la clave `recuperacion`.

const ZONA_ORIGINAL = process.env['TZ'];
const MOTIVO = 'La secretaria no estaba en la entrada';

describe.each(['UTC', 'Asia/Tokyo'])(
  'el registro posterior de una recuperación con el proceso en TZ=%s (criterio 31)',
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
    const AHORA = () => enLima(SABADO_12_DIC, '20:30');
    const alumnoDe19 = (sobre: Parameters<typeof crearAlumnoDeDiciembre>[2] = {}) =>
      crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id], ...sobre });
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
        opciones.fecha ?? SABADO_12_DIC,
        horaLlegada,
        { motivo: MOTIVO, ...sobre },
      );

    it('registra la recuperación terminada: 201 con registroPosterior true, MANUAL, la fecha del sábado y la clave recuperacion; la fila es RECUPERACION y descuenta una clase', async () => {
      const alumno = await alumnoDe19();

      const respuesta = await registrar(alumno, '19:05');

      const resultado = resultadoDe(respuesta, 201);
      expect(Object.keys(resultado).sort()).toEqual([...CLAVES_DEL_RESULTADO, 'recuperacion'].sort());
      expect(resultado.asistencia).toMatchObject({
        fecha: SABADO_12_DIC,
        horaLlegada: '19:05',
        estadoLlegada: 'PUNTUAL',
        metodo: 'MANUAL',
        registroPosterior: true,
      });
      expect(new Date(resultado.asistencia.llegadaEn).toISOString()).toBe(enLima(SABADO_12_DIC, '19:05').toISOString());
      expect(resultado.clase.id).toBe(esc.lunes19.id);
      expect(resultado.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
      const { recuperacion } = resultado as unknown as { recuperacion: Record<string, string> };
      expect(recuperacion).toMatchObject({ fecha: SABADO_12_DIC, fechaCerrada: LUNES_7_DIC });
      expect(recuperacion['horaInicio']).toMatch(hora('19:00'));
      expect(recuperacion['horaFin']).toMatch(hora('20:00'));
      const [fila] = await asistenciasDe(A(), alumno.alumnoId);
      expect(fila).toMatchObject({
        tipo: 'RECUPERACION',
        clase_id: esc.lunes19.id,
        matricula_id: alumno.matriculaId,
        fecha: SABADO_12_DIC,
        metodo: 'MANUAL',
        registro_posterior: true,
        motivo: MOTIVO,
        registrado_por: esc.e.secretariaA.id,
      });
      expect(fila?.registrado_en.toISOString()).toBe(AHORA().toISOString());
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });

    it('el estado de llegada se calcula con el inicio de la recuperación y la tolerancia: 19:10 PUNTUAL, 19:11 TARDE', async () => {
      const puntual = await alumnoDe19();
      const tarde = await alumnoDe19();

      const a = await registrar(puntual, '19:10');
      const b = await registrar(tarde, '19:11');

      expect(resultadoDe(a, 201).asistencia.estadoLlegada).toBe('PUNTUAL');
      expect(resultadoDe(b, 201).asistencia.estadoLlegada).toBe('TARDE');
    });

    it('la auditoría ASISTENCIA_POSTERIOR_REGISTRADA lleva recuperacion: true en datosDespues, el motivo y la IP, sin DNI', async () => {
      const alumno = await alumnoDe19();

      const resultado = resultadoDe(await registrar(alumno, '19:05'), 201);

      const filas = await leerAuditoriaDeAcademia(A(), 'ASISTENCIA_POSTERIOR_REGISTRADA');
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
        fecha: SABADO_12_DIC,
        recuperacion: true,
      });
      expect(JSON.stringify(filas[0])).not.toContain(alumno.dni);
    });

    it('cubre la falta de la recuperación si la tarea ya la registró: asistencia_id y cubierta_en «ahora», y la falta no se duplica', async () => {
      const alumno = await alumnoDe19();
      await ejecutarFaltas(ctx, AHORA());
      const [falta] = await inasistenciasDe(A(), alumno.alumnoId);
      expect(falta).toMatchObject({ clase_id: esc.lunes19.id, fecha: SABADO_12_DIC, asistencia_id: null });

      const resultado = resultadoDe(await registrar(alumno, '19:20'), 201);

      const faltas = await inasistenciasDe(A(), alumno.alumnoId);
      expect(faltas).toHaveLength(1);
      expect(faltas[0]?.asistencia_id).toBe(resultado.asistencia.id);
      expect(faltas[0]?.cubierta_en?.toISOString()).toBe(AHORA().toISOString());
    });

    it('el registro posterior antes de que corra la tarea no deja ninguna falta (la tarea ya no la crea)', async () => {
      const alumno = await alumnoDe19();
      resultadoDe(await registrar(alumno, '19:05'), 201);

      await ejecutarFaltas(ctx, enLima(SABADO_12_DIC, '21:00'));

      expect(await inasistenciasDe(A(), alumno.alumnoId)).toEqual([]);
    });

    describe('lo que se rechaza, sin escribir ni auditar', () => {
      const sinCambios = async (
        alumno: { alumnoId: string },
        horaLlegada: string,
        codigo: string,
        alerta: 'ROJA' | 'AMARILLA' = 'AMARILLA',
        opciones: { instante?: Date; fecha?: string } = {},
      ) => {
        const antes = await instantaneaDeFaltas(esc.e);
        const auditoria = await leerAuditoriaDeAcademia(A(), 'ASISTENCIA_POSTERIOR_REGISTRADA');

        const respuesta = await registrar(alumno, horaLlegada, {}, opciones);

        rechazoDe(respuesta, codigo, alerta);
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
        expect(await leerAuditoriaDeAcademia(A(), 'ASISTENCIA_POSTERIOR_REGISTRADA')).toHaveLength(auditoria.length);
      };

      it.each([
        ['un minuto antes de empezar (18:59)', '18:59'],
        ['en el fin exacto (20:00)', '20:00'],
        ['a media mañana (10:00)', '10:00'],
      ])(
        'una hora de llegada fuera de la ventana de la recuperación, %s: HORA_FUERA_DE_LA_CLASE',
        async (_nombre, horaLlegada) => {
          const alumno = await alumnoDe19();

          await sinCambios(alumno, horaLlegada, 'HORA_FUERA_DE_LA_CLASE');
        },
      );

      it('la recuperación sin terminar: a las 19:59:59.999 responde CLASE_NO_TERMINADA y a las 20:00:00.000 se registra', async () => {
        const alumno = await alumnoDe19();

        await sinCambios(alumno, '19:05', 'CLASE_NO_TERMINADA', 'AMARILLA', {
          instante: new Date(enLima(SABADO_12_DIC, '20:00').getTime() - 1),
        });

        const alFin = await registrar(alumno, '19:05', {}, { instante: enLima(SABADO_12_DIC, '20:00') });
        expect(resultadoDe(alFin, 201).asistencia.registroPosterior).toBe(true);
      });

      it('un alumno de otra clase: FUERA_DE_HORARIO', async () => {
        const deOtraClase = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.martes08.id] });

        await sinCambios(deOtraClase, '19:05', 'FUERA_DE_HORARIO');
      });

      it('un alumno que entró a la clase después del cierre (agregada_en): FUERA_DE_HORARIO', async () => {
        const tardio = await alumnoDe19();
        await ejecutarComo(
          'propietario',
          'UPDATE matricula_horarios SET agregada_en = $3 WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
          [A(), tardio.matriculaId, enLima(LUNES_7_DIC, '19:30')],
          { academiaId: A() },
        );

        await sinCambios(tardio, '19:05', 'FUERA_DE_HORARIO');
      });

      it('con el cierre anulado la recuperación no vale: FUERA_DE_HORARIO', async () => {
        const alumno = await alumnoDe19();
        await anularCierreComoDueno(A(), cierreId);

        await sinCambios(alumno, '19:05', 'FUERA_DE_HORARIO');
      });

      it('la fecha del lunes cerrado sigue rechazada: CLASE_CERRADA, aunque exista la recuperación', async () => {
        const alumno = await alumnoDe19();

        const respuesta = await registrar(alumno, '19:05', {}, { fecha: LUNES_7_DIC });

        expect([respuesta.status, respuesta.body?.['codigo']]).toEqual([409, 'CLASE_CERRADA']);
      });

      it('la segunda vez con otra clave responde ASISTENCIA_YA_REGISTRADA', async () => {
        const alumno = await alumnoDe19();
        resultadoDe(await registrar(alumno, '19:05'), 201);

        await sinCambios(alumno, '19:07', 'ASISTENCIA_YA_REGISTRADA');
      });
    });

    it('con la misma clave responde 200 con repetida true, sin segunda fila ni segundo descuento', async () => {
      const alumno = await alumnoDe19();
      const clave = '0c9d7f52-2a11-4be0-8a77-3e5d9b6a1c42';
      resultadoDe(await registrar(alumno, '19:05', { claveIdempotencia: clave }), 201);

      const repetida = await registrar(alumno, '19:05', { claveIdempotencia: clave });

      expect(resultadoDe(repetida, 200).repetida).toBe(true);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });

    it('una clase normal sigue como en la 009: tipo NORMAL y sin la clave recuperacion (lunes 14/12 a las 19:05, registrada a las 20:30)', async () => {
      const alumno = await alumnoDe19();

      const respuesta = await registrar(
        alumno,
        '19:05',
        {},
        { fecha: '2026-12-14', instante: enLima('2026-12-14', '20:30') },
      );

      const resultado = resultadoDe(respuesta, 201);
      expect(Object.keys(resultado).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
      expect((await asistenciasDe(A(), alumno.alumnoId))[0]?.tipo).toBe('NORMAL');
    });
  },
);
