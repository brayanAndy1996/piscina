// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 017b, ronda 1 (spec 017-dias-cierre-recuperacion, criterio 41, D-33 y A7, aprobado por Bryan el 05/12/2026): el caso «el mismo día que la clase normal» pasa de exigir `ASISTENCIA_YA_REGISTRADA` (RN-16 entre la clase y la recuperación) a exigir dos 201 (`NORMAL` y `RECUPERACION`), dos descuentos y ninguna falta del martes. No se quitó ni se cambió nada más.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  asistenciasDe,
  cambiarMatricula,
  CLAVES_DEL_RESULTADO,
  clasesUsadasDe,
  codigoDeRespuesta,
  crearAlumnoConPagoEnVerificacion,
  en,
  enLima,
  marcar,
  rechazoDe,
  resultadoDe,
  type Via,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularCierreComoDueno,
  crearAlumnoDeDiciembre,
  type Escenario017,
  LUNES_7_DIC,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { ejecutarFaltas, inasistenciasDe, instantaneaDeFaltas } from '../../utilidades/escenario-faltas';
import {
  hora,
  prepararEscenarioDe017b,
  SABADO_12_DIC,
  sembrarCierreConRecuperacion,
  sembrarRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { ejecutarComo } from '../../utilidades/base-datos';

// Criterios 29, 30 y 35 (críticos, HU-41, RN-14 a RN-16, RN-33, D-11, D-16, RNF-12): `POST /api/asistencias/qr` y `/manual` no cambian de forma. Las sesiones del alumno el día D son su clase normal de D (si no está cerrada) y las recuperaciones vigentes con fecha D de las clases de su matrícula para las que es «alumno con la recuperación». El marcado elige la sesión cuya ventana contiene
// «ahora» y, si es una recuperación, inserta la asistencia con `tipo` `RECUPERACION`, la clase, la matrícula del mes, `fecha` D, el estado de llegada contra el inicio de la recuperación con la tolerancia (D-11), y descuenta una clase (RN-33). Responde 201 con `resultadoAsistenciaSchema` más `recuperacion: { fecha, horaInicio, horaFin, fechaCerrada }`, clave que solo aparece en las recuperaciones. Valen, en
// el mismo orden, las validaciones `d` a `i` del criterio 7 de la 009. Con `RELOJ` fijo y `TZ=Asia/Tokyo`, una recuperación el sábado 12/12/2026 de 19:00 a 20:00 (clase cerrada el lunes 7/12): `2026-12-12T23:59:59.999Z` responde `FUERA_DE_HORARIO`; `2026-12-13T00:00:00.000Z` registra `PUNTUAL` con `fecha` 2026-12-12; con 10 minutos, `00:10:59.999Z` `PUNTUAL` y `00:11:00.000Z` `TARDE`; `01:00:00.000Z`
// `FUERA_DE_HORARIO`. Ese sábado a las 19:30, un alumno de otra clase o uno que entró a la clase después del 7/12 a las 19:00 (`agregada_en` o `creado_en`) responde `FUERA_DE_HORARIO`; uno con la matrícula `RESERVADA`, el código de la 009 (`PAGO_EN_VERIFICACION` o `MENSUALIDAD_NO_VIGENTE`). Criterio 35: una asistencia `RECUPERACION` nunca se registra fuera de la ventana de una recuperación vigente del alumno; la ocurrencia
// cerrada nunca se marca; un alumno con su clase normal el mismo día que la recuperación tiene dos sesiones (D-33): marca las dos, cada una descuenta una clase y ninguna deja falta.
// Lecturas estrictas elegidas: (1) el cierre es el del lunes 7/12/2026 de 19:00 a 20:00 y la recuperación, la de la clase del lunes de las 19:00 el sábado 12/12 de 19:00 a 20:00; el alumno es el de diciembre (matrícula del 1 al 31/12, 12 clases, creada el 11/11); (2) la clave `recuperacion` del resultado trae `fecha` y `fechaCerrada` en `AAAA-MM-DD` y las horas en `HH:MM` (o `HH:MM:SS`); (3) un rechazo no escribe nada
// (ni asistencia, ni descuento, ni falta); (4) para el alumno con la matrícula `RESERVADA` solo se exige el 409 con uno de los dos códigos; (5) con la recuperación de un cierre anulado no hay sesión: el alumno recibe `FUERA_DE_HORARIO`.

const ZONA_ORIGINAL = process.env['TZ'];
const INICIO = '2026-12-13T00:00:00.000Z';
const A_LAS_19_30 = '2026-12-13T00:30:00.000Z';
const CLAVES_CON_RECUPERACION = [...CLAVES_DEL_RESULTADO, 'recuperacion'].sort();

describe.each(['UTC', 'Asia/Tokyo'])(
  'marcar una recuperación con el proceso en TZ=%s (criterios 29, 30 y 35)',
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
      const sembrado = await sembrarCierreConRecuperacion(esc, {
        cierre: { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' },
      });
      cierreId = sembrado.cierre.id;
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const alumnoDe19 = (sobre: Parameters<typeof crearAlumnoDeDiciembre>[2] = {}) =>
      crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id], ...sobre });
    const secretariaEn = (instante: string) => en(ctx, esc, new Date(instante)).secretaria;

    it('el proceso corre en la zona de la prueba y a las 19:00 de Lima del sábado 12/12 ya es el 13/12 en UTC', () => {
      expect(process.env['TZ']).toBe(zona);
      expect(enLima(SABADO_12_DIC, '19:00').toISOString()).toBe(INICIO);
    });

    describe.each<Via>(['QR', 'MANUAL'])('el marcado por %s (criterio 29)', (via) => {
      it('a las 19:00 del sábado registra la recuperación: 201 PUNTUAL con la fecha del sábado, descuenta una clase y la respuesta lleva la clave recuperacion', async () => {
        const alumno = await alumnoDe19();

        const respuesta = await marcar(ctx, via, secretariaEn(INICIO), alumno);

        const resultado = resultadoDe(respuesta, 201);
        expect(Object.keys(resultado).sort()).toEqual(CLAVES_CON_RECUPERACION);
        expect(resultado.asistencia).toMatchObject({
          fecha: SABADO_12_DIC,
          estadoLlegada: 'PUNTUAL',
          metodo: via,
          registroPosterior: false,
        });
        expect(new Date(resultado.asistencia.llegadaEn).toISOString()).toBe(INICIO);
        expect(resultado.alumno.id).toBe(alumno.alumnoId);
        expect(resultado.clase.id).toBe(esc.lunes19.id);
        expect(resultado.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
        expect(resultado.repetida).toBe(false);
        const { recuperacion } = resultado as unknown as {
          recuperacion: { fecha: string; horaInicio: string; horaFin: string; fechaCerrada: string };
        };
        expect(Object.keys(recuperacion).sort()).toEqual(['fecha', 'fechaCerrada', 'horaFin', 'horaInicio']);
        expect(recuperacion).toMatchObject({ fecha: SABADO_12_DIC, fechaCerrada: LUNES_7_DIC });
        expect(recuperacion.horaInicio).toMatch(hora('19:00'));
        expect(recuperacion.horaFin).toMatch(hora('20:00'));
        expect(respuesta.texto).not.toContain(alumno.dni);
        expect(respuesta.texto).not.toContain(alumno.token);
      });

      it('la fila es de tipo RECUPERACION, con la clase, la matrícula del mes y la fecha del sábado, y la matrícula descuenta una clase', async () => {
        const alumno = await alumnoDe19();

        resultadoDe(await marcar(ctx, via, secretariaEn(INICIO), alumno), 201);

        const filas = await asistenciasDe(A(), alumno.alumnoId);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({
          tipo: 'RECUPERACION',
          clase_id: esc.lunes19.id,
          matricula_id: alumno.matriculaId,
          fecha: SABADO_12_DIC,
          estado_llegada: 'PUNTUAL',
          registro_posterior: false,
          metodo: via,
        });
        expect(filas[0]?.llegada_en.toISOString()).toBe(INICIO);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      });

      it.each([
        ['un milisegundo antes de empezar', '2026-12-12T23:59:59.999Z', 'FUERA_DE_HORARIO'],
        ['en el primer instante', '2026-12-13T00:00:00.000Z', 'PUNTUAL'],
        ['en el último instante de la tolerancia (19:10:59.999)', '2026-12-13T00:10:59.999Z', 'PUNTUAL'],
        ['en el primer instante tarde (19:11:00.000)', '2026-12-13T00:11:00.000Z', 'TARDE'],
        ['en la última milésima antes del fin', '2026-12-13T00:59:59.999Z', 'TARDE'],
        ['en el fin exacto de la recuperación', '2026-12-13T01:00:00.000Z', 'FUERA_DE_HORARIO'],
      ])('la ventana de Lima %s es %s', async (_nombre, instante, esperado) => {
        const alumno = await alumnoDe19();
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcar(ctx, via, secretariaEn(instante), alumno);

        if (esperado === 'FUERA_DE_HORARIO') {
          rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
          expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
        } else {
          const resultado = resultadoDe(respuesta, 201);
          expect(resultado.asistencia).toMatchObject({ fecha: SABADO_12_DIC, estadoLlegada: esperado });
          expect((await asistenciasDe(A(), alumno.alumnoId))[0]?.tipo).toBe('RECUPERACION');
        }
      });

      it('el sábado a las 19:30 un alumno de otra clase responde FUERA_DE_HORARIO, sin escribir', async () => {
        const deOtraClase = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.martes08.id] });
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcar(ctx, via, secretariaEn(A_LAS_19_30), deOtraClase);

        rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
      });

      it('un alumno que entró a la clase después del cierre del 7/12 a las 19:00 (agregada_en) responde FUERA_DE_HORARIO, sin escribir', async () => {
        const tardio = await alumnoDe19();
        await ejecutarComo(
          'propietario',
          'UPDATE matricula_horarios SET agregada_en = $3 WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
          [A(), tardio.matriculaId, enLima(LUNES_7_DIC, '19:30')],
          { academiaId: A() },
        );
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcar(ctx, via, secretariaEn(A_LAS_19_30), tardio);

        rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
      });

      it('un alumno cuya matrícula se creó después del cierre del 7/12 a las 19:00 (creado_en) responde FUERA_DE_HORARIO, sin escribir', async () => {
        const tardio = await alumnoDe19({ matriculaCreadaEn: enLima(LUNES_7_DIC, '19:30') });
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcar(ctx, via, secretariaEn(A_LAS_19_30), tardio);

        rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
      });

      it('un alumno con la matrícula RESERVADA responde el código de la 009 (PAGO_EN_VERIFICACION o MENSUALIDAD_NO_VIGENTE), sin escribir', async () => {
        const reservada = await crearAlumnoConPagoEnVerificacion(ctx, esc, { claseIds: [esc.lunes19.id] });
        await cambiarMatricula(A(), reservada.matriculaId, {
          anio: 2026,
          mes: 12,
          fecha_inicio: '2026-12-01',
          fecha_fin: '2026-12-31',
        });
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcar(ctx, via, secretariaEn(A_LAS_19_30), reservada);

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(409);
        expect(['PAGO_EN_VERIFICACION', 'MENSUALIDAD_NO_VIGENTE']).toContain(codigoDeRespuesta(respuesta));
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
      });

      it('con el cierre anulado la recuperación deja de valer: FUERA_DE_HORARIO el sábado a las 19:00, sin escribir', async () => {
        const alumno = await alumnoDe19();
        await anularCierreComoDueno(A(), cierreId);
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcar(ctx, via, secretariaEn(INICIO), alumno);

        rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
      });

      it('la recuperación de otra fecha no abre sesión hoy: el viernes 11/12 a las 19:30 responde FUERA_DE_HORARIO', async () => {
        const alumno = await alumnoDe19();

        const respuesta = await marcar(ctx, via, secretariaEn('2026-12-12T00:30:00.000Z'), alumno);

        rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
      });

      it('la ocurrencia cerrada nunca se marca, aunque el alumno tenga la recuperación: el lunes 7/12 a las 19:30 responde CLASE_CERRADA', async () => {
        const alumno = await alumnoDe19();

        const respuesta = await marcar(ctx, via, secretariaEn('2026-12-08T00:30:00.000Z'), alumno);

        rechazoDe(respuesta, 'CLASE_CERRADA', 'AMARILLA');
        expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
      });

      it('las clases normales no llevan la clave recuperacion: el lunes 14/12 a las 19:05 registra la clase de siempre', async () => {
        const alumno = await alumnoDe19();

        const respuesta = await marcar(ctx, via, secretariaEn('2026-12-15T00:05:00.000Z'), alumno);

        const resultado = resultadoDe(respuesta, 201);
        expect(Object.keys(resultado).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
        expect(resultado.asistencia.fecha).toBe('2026-12-14');
        expect((await asistenciasDe(A(), alumno.alumnoId))[0]?.tipo).toBe('NORMAL');
      });
    });

    describe('las validaciones d a i con la sesión de la recuperación (criterio 29)', () => {
      it('la segunda marca del mismo día, con otra clave, responde ASISTENCIA_YA_REGISTRADA con la asistencia de hoy; queda una fila y un descuento', async () => {
        const alumno = await alumnoDe19();
        resultadoDe(await marcar(ctx, 'QR', secretariaEn(INICIO), alumno), 201);

        const segunda = await marcar(ctx, 'MANUAL', secretariaEn('2026-12-13T00:20:00.000Z'), alumno);

        const detalles = rechazoDe(segunda, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
        expect(detalles.asistenciaDeHoy).toMatchObject({ estadoLlegada: 'PUNTUAL', metodo: 'QR' });
        expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      });

      it('el reintento con la misma clave responde 200 con repetida true y no descuenta otra clase', async () => {
        const alumno = await alumnoDe19();
        const clave = '6f1c2a3e-8d4b-4f7a-9c21-5b7e3a9d0c11';
        const primera = await marcar(ctx, 'QR', secretariaEn(INICIO), alumno, { claveIdempotencia: clave });
        resultadoDe(primera, 201);

        const repetida = await marcar(ctx, 'QR', secretariaEn('2026-12-13T00:05:00.000Z'), alumno, {
          claveIdempotencia: clave,
        });

        expect(resultadoDe(repetida, 200).repetida).toBe(true);
        expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      });

      it('sin clases restantes responde SIN_CLASES_RESTANTES (ROJA), sin escribir', async () => {
        const alumno = await alumnoDe19({ clasesUsadas: 12 });
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcar(ctx, 'QR', secretariaEn(INICIO), alumno);

        rechazoDe(respuesta, 'SIN_CLASES_RESTANTES', 'ROJA');
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
      });

      it('un alumno inactivo responde ALUMNO_INACTIVO (ROJA), sin escribir', async () => {
        const alumno = await alumnoDe19({ estadoDelAlumno: 'INACTIVO' });
        const antes = await instantaneaDeFaltas(esc.e);

        const respuesta = await marcar(ctx, 'MANUAL', secretariaEn(INICIO), alumno);

        rechazoDe(respuesta, 'ALUMNO_INACTIVO', 'ROJA');
        expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
      });
    });

    describe('el mismo día que la clase normal (criterio 35)', () => {
      it('quien tiene su clase del martes de las 08:00 y la recuperación del martes a las 19:00 marca las dos (D-33): dos 201 NORMAL y RECUPERACION, dos descuentos y sin falta el martes', async () => {
        const alumno = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id, esc.martes08.id] });
        const martes = '2026-12-15';
        await ejecutarComo(
          'propietario',
          'UPDATE recuperaciones_cierre SET fecha = $3::date WHERE academia_id = $1::uuid AND cierre_id = $2::uuid',
          [A(), cierreId, martes],
          { academiaId: A() },
        );

        const normal = await marcar(ctx, 'QR', en(ctx, esc, enLima(martes, '08:05')).secretaria, alumno);
        const recuperacion = await marcar(ctx, 'QR', en(ctx, esc, enLima(martes, '19:05')).secretaria, alumno);
        await ejecutarFaltas(ctx, enLima(martes, '20:30'));

        const resultadoNormal = resultadoDe(normal, 201);
        const resultadoRecuperacion = resultadoDe(recuperacion, 201);
        expect(resultadoNormal.asistencia.fecha).toBe(martes);
        expect(Object.keys(resultadoNormal).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
        expect(resultadoRecuperacion.asistencia.fecha).toBe(martes);
        expect(Object.keys(resultadoRecuperacion).sort()).toEqual(CLAVES_CON_RECUPERACION);
        const filas = await asistenciasDe(A(), alumno.alumnoId);
        expect(filas.map((fila) => [fila.tipo, fila.clase_id]).sort()).toEqual(
          [
            ['NORMAL', esc.martes08.id],
            ['RECUPERACION', esc.lunes19.id],
          ].sort(),
        );
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(2);
        // Sin falta el martes por ninguna de las dos sesiones. La tarea del 15/12 cubre ayer y hoy, así que la única falta es la del lunes 14/12 (su clase normal de las 19:00, a la que no vino).
        expect((await inasistenciasDe(A(), alumno.alumnoId)).map((fila) => [fila.clase_id, fila.fecha])).toEqual([
          [esc.lunes19.id, '2026-12-14'],
        ]);
      });

      it('la recuperación de otra clase no da sesión a quien no tiene esa clase', async () => {
        const otroCierre = await sembrarCierre(esc, { fecha: '2026-12-14', todoElDia: true });
        await sembrarRecuperacion(esc, {
          cierreId: otroCierre.id,
          claseId: esc.e.lunes.id,
          fecha: '2026-12-19',
          horaInicio: '10:00',
        });
        const alumno = await alumnoDe19();

        const respuesta = await marcar(ctx, 'QR', en(ctx, esc, enLima('2026-12-19', '10:05')).secretaria, alumno);

        rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
      });
    });
  },
);
