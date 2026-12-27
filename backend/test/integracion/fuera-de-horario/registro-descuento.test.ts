// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
// Actualizada por la 045a (spec 045-clases-extra, criterio 18 y «Pruebas protegidas existentes que cambian»: 020, criterio 8; D-43 punto 15, aprobada por Bryan el 26/12/2026): con una autorizada a las 19:00, el registro posterior de su clase de las 18:00 responde 201 y descuenta otra clase. La segunda autorización a la misma hora y la falta no cambian.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  CLAVES_DE_LA_ASISTENCIA,
  CLAVES_DE_LA_CLASE,
  CLAVES_DE_LAS_CLASES,
  CLAVES_DEL_ALUMNO,
  cambiarMatricula,
  en,
  enLima,
} from '../../utilidades/escenario-asistencia';
import { crearAlumnoDeAgenda } from '../../utilidades/escenario-agenda';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { fijarConfiguracion } from '../../utilidades/configuracion';
import { resumen } from '../../utilidades/escenario-clases-particulares';
import {
  consultaDe,
  consultarMes,
  ejecutarFaltas,
  inasistenciasDe,
  insertarInasistencia,
  filaInasistenciaValida,
} from '../../utilidades/escenario-faltas';
import { habilitacionesDe } from '../../utilidades/escenario-recuperables';
import { IP_RE } from '../../utilidades/inscripciones';
import {
  ACCION_AUTORIZADA,
  AHORA_020,
  autorizadasDe,
  autorizar,
  autorizarCrudo,
  CLAVES_DE_LA_MARCA,
  CLAVES_DEL_AUTORIZADOR,
  CLAVES_DEL_RESULTADO_020,
  crearAlumno020,
  diferenciasDe,
  type Escenario020,
  forzarFallaDeLaAuditoriaEn,
  fotoDeLasTablas,
  LUNES_14,
  MOTIVO_020,
  prepararEscenarioDe020,
  resultadoDe020,
  usadasDe,
} from './ayudantes';

// Criterio 7 (crítico, HU-38, RN-30, D-07, D-11): con el paso j, en la misma transacción: `INSERT` en `asistencias` (`tipo` `FUERA_HORARIO`, `clase_id` C, `matricula_id` la del día, `fecha` hoy, `llegada_en` = `registrado_en` = «ahora», `metodo` `QR` o `MANUAL` según el cuerpo, `estado_llegada` contra el inicio de C con la tolerancia de la academia
// comparando por minuto, `registrado_por` el actor, `registro_posterior` falso y `motivo` nulo); `clases_usadas + 1` en la matrícula del día (una sola clase, nunca de las recuperables); la falta de su clase normal de hoy se cubre; la auditoría. Responde 201 con `resultadoAsistenciaSchema`: `asistencia`, `alumno`, `clase` (C), `clases` después del descuento, `repetida: false` y
// `fueraDeHorario: { autorizadoPor: { nombres, apellidos }, nivelDistinto }`, sin `recuperacion`, `recuperacionAgendada` ni `recuperables`. Con la tolerancia de 10 y C a las 19:00, `00:10:59.999Z` es `PUNTUAL` y `00:11:00.000Z` es `TARDE`.
// Criterio 8 (crítico, D-08, D-33, HU-42; 045a, criterio 18): la autorizada ocupa su hora (`asistencias_una_por_hora_key`): una segunda autorización a la misma hora responde `ASISTENCIA_YA_REGISTRADA`, el registro posterior de su clase (otra hora) responde 201 y descuenta otra clase, y su clase normal no genera falta.
// Criterio 9 (crítico, D-08, HU-42, DR-2): si ya tiene hoy la falta de su clase normal (la tarea la registró porque esa clase terminó antes), la autorización la cubre con `asistencia_id` y `cubierta_en` = «ahora»; no cubre faltas de recuperaciones de cierre ni de agendadas (otra matrícula y otra clase) ni de otros días; sin falta no hace nada.
// Criterio 14 (crítico): además de la autorizada solo cambian `clases_usadas` de la matrícula del día, la falta del criterio 9 y la fila de auditoría.
// Criterio 15 (crítico, RN-22, 11.4, R13): `auditoria.registrarEnAcademia` con `actorTipo` `USUARIO`, `actorId` el actor, la IP, `accion` `ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA`, `entidad` `asistencia`, `entidadId` la autorizada y `datosDespues { alumnoId, claseId, fecha, horaLlegada, estadoLlegada, metodo, nivelDistinto, motivo, faltasCubiertas }`;
// no audita la repetición (200), los 4xx ni la consulta; si la transacción se deshace, no queda auditoría.
// Criterio 19 (prueba obligatoria, HU-38, DR-6): una C de otro nivel se autoriza igual con `nivelDistinto` verdadero (también en la auditoría); con el mismo nivel, falso.
// Criterio 18: lo anterior da lo mismo con el proceso en `TZ=Asia/Tokyo`, `UTC` y `America/Lima`.
// Lecturas estrictas elegidas: (1) los «aforo 3» de la spec no se pueden armar (la base exige aforo de 20 a 50): se usa el aforo 20; (2) la falta del criterio 9 se siembra como la deja la tarea (`inasistencias`, matrícula y clase del alumno, hoy) y una vez con la tarea de verdad (`ejecutarFaltas`); la falta de una agendada se siembra con la matrícula de origen y la clase de la
// agendada, y la de otro día con la fecha del lunes anterior; (3) `faltasCubiertas` de la auditoría es la lista de ids de las faltas cubiertas; (4) la falla forzada se hace con un disparador temporal que rechaza el `INSERT` de la auditoría de la 020: la auditoría es la última escritura, así que deshace todo y no deja ninguna fila; la respuesta es un error (no 2xx);
// (5) la falta de la agendada se prueba contra una falta de otra matrícula (la de origen, `FINALIZADA`) y otra clase (la de la agendada): es lo que distingue a las faltas de las recuperaciones (D-33).

const ZONAS = ['UTC', 'Asia/Tokyo', 'America/Lima'] as const;
const ZONA_ORIGINAL = process.env['TZ'];

describe.each(ZONAS)(
  'el registro, el descuento y la auditoría de la autorización (criterios 7 a 9, 14, 15 y 19) con el proceso en TZ=%s',
  (zona) => {
    let ctx: AppCarnet;
    let esc: Escenario020;
    let cookies: ReturnType<typeof en>;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe020(ctx);
      cookies = en(ctx, esc, AHORA_020);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const C = () => esc.lunes19.id;
    const auditoria = () => leerAuditoriaDeAcademia(A(), ACCION_AUTORIZADA);
    const secretariaEn = (instante: Date) => en(ctx, esc, instante).secretaria;

    describe('el registro (criterio 7)', () => {
      it('responde 201 con el resultado: asistencia, alumno, clase C, clases descontadas, repetida false y fueraDeHorario; sin recuperacion, recuperacionAgendada ni recuperables', async () => {
        const alumno = await crearAlumno020(ctx, esc);

        const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C());

        const resultado = resultadoDe020(respuesta);
        expect(Object.keys(resultado).sort()).toEqual(CLAVES_DEL_RESULTADO_020);
        expect(Object.keys(resultado.asistencia).sort()).toEqual(CLAVES_DE_LA_ASISTENCIA);
        expect(Object.keys(resultado.alumno).sort()).toEqual(CLAVES_DEL_ALUMNO);
        expect(Object.keys(resultado.clase).sort()).toEqual(CLAVES_DE_LA_CLASE);
        expect(Object.keys(resultado.clases).sort()).toEqual(CLAVES_DE_LAS_CLASES);
        expect(Object.keys(resultado.fueraDeHorario).sort()).toEqual(CLAVES_DE_LA_MARCA);
        expect(Object.keys(resultado.fueraDeHorario.autorizadoPor).sort()).toEqual(CLAVES_DEL_AUTORIZADOR);
        expect(resultado.repetida).toBe(false);
        expect(resultado.clase).toEqual({
          id: C(),
          nivel: 'BASICO',
          diaSemana: 1,
          horaInicio: '19:00',
          horaFin: '20:00',
        });
        expect(resultado.alumno.id).toBe(alumno.alumnoId);
        expect(resultado.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
        expect(resultado.asistencia).toMatchObject({
          fecha: LUNES_14,
          horaLlegada: '19:30',
          llegadaEn: AHORA_020.toISOString(),
          estadoLlegada: 'TARDE',
          metodo: 'QR',
          registroPosterior: false,
        });
        expect(resultado.fueraDeHorario).toEqual({
          autorizadoPor: { nombres: esc.e.secretariaA.nombres, apellidos: esc.e.secretariaA.apellidos },
          nivelDistinto: false,
        });
      });

      it('inserta la fila de asistencias con el tipo, la clase C, la matrícula del día, la fecha, la hora, el método, el actor y sin motivo', async () => {
        const alumno = await crearAlumno020(ctx, esc);
        const clave = '6f1c0f6e-0d57-4f59-9f43-8c2a1b0e5a11';

        const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave });

        const resultado = resultadoDe020(respuesta);
        const filas = await autorizadasDe(A(), alumno.alumnoId);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({
          id: resultado.asistencia.id,
          tipo: 'FUERA_HORARIO',
          clase_id: C(),
          matricula_id: alumno.matriculaId,
          fecha: LUNES_14,
          metodo: 'QR',
          estado_llegada: 'TARDE',
          registrado_por: esc.e.secretariaA.id,
          registro_posterior: false,
          motivo: null,
          clave_idempotencia: clave,
        });
        expect(filas[0]?.llegada_en.toISOString()).toBe(AHORA_020.toISOString());
        expect(filas[0]?.registrado_en.toISOString()).toBe(AHORA_020.toISOString());
      });

      it('por alumnoId el método es MANUAL, y con la sesión del administrador el actor es el administrador (también en autorizadoPor)', async () => {
        const alumno = await crearAlumno020(ctx, esc);

        const respuesta = await autorizar(ctx, cookies.admin, alumno, C(), 'MANUAL');

        const resultado = resultadoDe020(respuesta);
        const [fila] = await autorizadasDe(A(), alumno.alumnoId);
        expect(resultado.asistencia.metodo).toBe('MANUAL');
        expect(fila).toMatchObject({ metodo: 'MANUAL', registrado_por: esc.e.adminA.id });
        expect(resultado.fueraDeHorario.autorizadoPor).toEqual({
          nombres: esc.e.adminA.nombres,
          apellidos: esc.e.adminA.apellidos,
        });
      });

      it.each([
        ['19:10:59.999 (00:10:59.999Z)', '2026-12-15T00:10:59.999Z', 'PUNTUAL'],
        ['19:11:00.000 (00:11:00.000Z)', '2026-12-15T00:11:00.000Z', 'TARDE'],
        ['19:00:00.000 (00:00:00.000Z)', '2026-12-15T00:00:00.000Z', 'PUNTUAL'],
        [
          '19:05:00 (cinco minutos después del inicio de C, que serían tarde para su clase de las 18:00)',
          '2026-12-15T00:05:00.000Z',
          'PUNTUAL',
        ],
      ])(
        'con la tolerancia de 10 minutos, a las %s el estado es %s contra el inicio de C, comparando por minuto',
        async (_hora, instante, esperado) => {
          const alumno = await crearAlumno020(ctx, esc);

          const respuesta = await autorizar(ctx, secretariaEn(new Date(instante)), alumno, C());

          expect(resultadoDe020(respuesta).asistencia.estadoLlegada).toBe(esperado);
          expect((await autorizadasDe(A(), alumno.alumnoId))[0]?.estado_llegada).toBe(esperado);
        },
      );

      it('con la tolerancia de la academia en 5 minutos: 19:05:59.999 es PUNTUAL y 19:06:00 es TARDE', async () => {
        await fijarConfiguracion(A(), { toleranciaTardanzaMinutos: 5 });
        const uno = await crearAlumno020(ctx, esc);
        const otro = await crearAlumno020(ctx, esc);

        const puntual = await autorizar(ctx, secretariaEn(enLima(LUNES_14, '19:05:59.999')), uno, C());
        const tarde = await autorizar(ctx, secretariaEn(enLima(LUNES_14, '19:06:00.000')), otro, C());

        expect(resultadoDe020(puntual).asistencia.estadoLlegada).toBe('PUNTUAL');
        expect(resultadoDe020(tarde).asistencia.estadoLlegada).toBe('TARDE');
      });

      it('descuenta una sola clase de la matrícula del día y nunca de las recuperables (la habilitación del alumno queda igual)', async () => {
        const alumno = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
        const antes = (await habilitacionesDe(A(), alumno.alumnoId)).map((h) => [h.id, h.cantidad, h.usadas, h.estado]);

        const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C());

        const resultado = resultadoDe020(respuesta);
        expect(Object.keys(resultado)).not.toContain('recuperables');
        expect(Object.keys(resultado)).not.toContain('recuperacion');
        expect(Object.keys(resultado)).not.toContain('recuperacionAgendada');
        expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
        expect(await usadasDe(A(), alumno.origenId)).toBe(8);
        expect(
          (await habilitacionesDe(A(), alumno.alumnoId)).map((h) => [h.id, h.cantidad, h.usadas, h.estado]),
        ).toEqual(antes);
      });

      it('con 11 clases usadas de 12 se autoriza y queda en 0 restantes', async () => {
        const alumno = await crearAlumno020(ctx, esc);
        await cambiarMatricula(A(), alumno.matriculaId, { clases_usadas: 11 });

        const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C());

        expect(resultadoDe020(respuesta).clases).toEqual({ usadas: 12, totales: 12, restantes: 0 });
        expect(await usadasDe(A(), alumno.matriculaId)).toBe(12);
      });

      it('un rechazo no descuenta ni escribe: con la clase de otro día no cambia clases_usadas', async () => {
        const alumno = await crearAlumno020(ctx, esc);

        const respuesta = await autorizar(ctx, cookies.secretaria, alumno, esc.martes08.id);

        expect(resumen(respuesta)).toEqual([409, 'CLASE_NO_EN_CURSO']);
        expect(await usadasDe(A(), alumno.matriculaId)).toBe(0);
        expect(await autorizadasDe(A(), alumno.alumnoId)).toEqual([]);
      });
    });

    describe('la autorizada ocupa su hora (criterio 8)', () => {
      it('una segunda autorización con otra clave y otra clase responde ASISTENCIA_YA_REGISTRADA y no descuenta otra vez', async () => {
        const alumno = await crearAlumno020(ctx, esc);
        resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

        const segunda = await autorizar(ctx, cookies.secretaria, alumno, esc.lunes19b.id);
        const tercera = await autorizar(ctx, cookies.secretaria, alumno, C(), 'MANUAL');

        expect(resumen(segunda), segunda.texto.slice(0, 300)).toEqual([409, 'ASISTENCIA_YA_REGISTRADA']);
        expect(resumen(tercera), tercera.texto.slice(0, 300)).toEqual([409, 'ASISTENCIA_YA_REGISTRADA']);
        expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
        expect(await usadasDe(A(), alumno.matriculaId)).toBe(1);
      });

      it('045a: el registro posterior de su clase normal de ese día, a otra hora, responde 201 y descuenta otra clase', async () => {
        const alumno = await crearAlumno020(ctx, esc);
        resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

        const respuesta = await ctx.http.post(
          '/api/asistencias/posterior',
          {
            alumnoId: alumno.alumnoId,
            fecha: LUNES_14,
            horaLlegada: '18:20',
            motivo: 'La secretaria no estaba en la entrada',
            claveIdempotencia: '0d9f5b0a-3e1b-4b5e-8f0a-2f6a3a1c9b77',
          },
          { cookie: cookies.secretaria },
        );

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
        expect(await usadasDe(A(), alumno.matriculaId)).toBe(2);
      });

      it('la tarea de faltas no registra la falta de su clase normal de hoy después de la autorización', async () => {
        const alumno = await crearAlumno020(ctx, esc);
        resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

        await ejecutarFaltas(ctx, enLima(LUNES_14, '19:45'));

        expect((await inasistenciasDe(A(), alumno.alumnoId)).filter((falta) => falta.fecha === LUNES_14)).toEqual([]);
      });
    });

    describe('cubre la falta de su clase normal de hoy (criterio 9)', () => {
      it('con la falta que dejó la tarea a las 19:05 (su clase de 18:00 terminó): la autorización la cubre con asistencia_id y cubierta_en = «ahora» y el día deja de verse como falta', async () => {
        const alumno = await crearAlumno020(ctx, esc);
        await ejecutarFaltas(ctx, enLima(LUNES_14, '19:05'));
        const antes = (await inasistenciasDe(A(), alumno.alumnoId)).filter((falta) => falta.fecha === LUNES_14);
        expect(antes, 'la tarea debía registrar la falta de su clase de las 18:00').toHaveLength(1);
        expect(antes[0]?.asistencia_id).toBeNull();
        const cookie = secretariaEn(AHORA_020);

        const respuesta = await autorizar(ctx, cookie, alumno, C());

        const resultado = resultadoDe020(respuesta);
        const despues = (await inasistenciasDe(A(), alumno.alumnoId)).filter((falta) => falta.fecha === LUNES_14);
        expect(despues).toHaveLength(1);
        expect(despues[0]?.id).toBe(antes[0]?.id);
        expect(despues[0]?.asistencia_id).toBe(resultado.asistencia.id);
        expect(despues[0]?.cubierta_en?.toISOString()).toBe(AHORA_020.toISOString());
        const mes = consultaDe(await consultarMes(ctx, cookie, alumno.alumnoId, '2026-12'));
        expect(mes.registros.filter((registro) => registro.tipo === 'FALTA' && registro.fecha === LUNES_14)).toEqual(
          [],
        );
      });

      it('no cubre la falta de una recuperación agendada (otra matrícula y otra clase) ni la de otro día; la de su clase de hoy sí', async () => {
        const alumno = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
        const hoy = filaInasistenciaValida(
          { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: alumno.claseId },
          { fecha: LUNES_14, registrada_en: enLima(LUNES_14, '19:05') },
        );
        const deLaAgendada = filaInasistenciaValida(
          { alumnoId: alumno.alumnoId, matriculaId: alumno.origenId, claseId: esc.lunes19b.id },
          { fecha: LUNES_14, registrada_en: enLima(LUNES_14, '19:05') },
        );
        const deOtroDia = filaInasistenciaValida(
          { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: alumno.claseId },
          { fecha: '2026-12-07', registrada_en: enLima('2026-12-07', '19:05') },
        );
        for (const fila of [hoy, deLaAgendada, deOtroDia]) await insertarInasistencia('propietario', A(), fila);

        const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C());

        const resultado = resultadoDe020(respuesta);
        const faltas = await inasistenciasDe(A(), alumno.alumnoId);
        const por = (id: unknown) => faltas.find((falta) => falta.id === id);
        expect(por(hoy['id'])?.asistencia_id).toBe(resultado.asistencia.id);
        expect(por(deLaAgendada['id'])?.asistencia_id).toBeNull();
        expect(por(deLaAgendada['id'])?.cubierta_en).toBeNull();
        expect(por(deOtroDia['id'])?.asistencia_id).toBeNull();
        expect(por(deOtroDia['id'])?.cubierta_en).toBeNull();
      });

      it('sin falta no hace nada: no crea ninguna falta ni toca las inasistencias', async () => {
        const alumno = await crearAlumno020(ctx, esc);
        const antes = (await fotoDeLasTablas(esc))['inasistencias'];

        resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

        expect((await fotoDeLasTablas(esc))['inasistencias']).toEqual(antes);
      });
    });

    describe('no toca más filas que las suyas (criterio 14)', () => {
      it('con falta por cubrir, solo cambian: la autorizada (nueva), clases_usadas de su matrícula, su falta y la auditoría (nueva)', async () => {
        await crearAlumno020(ctx, esc);
        const alumno = await crearAlumno020(ctx, esc);
        const falta = filaInasistenciaValida(
          { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: alumno.claseId },
          { fecha: LUNES_14, registrada_en: enLima(LUNES_14, '19:05') },
        );
        await insertarInasistencia('propietario', A(), falta);
        const antes = await fotoDeLasTablas(esc);

        const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C());

        const resultado = resultadoDe020(respuesta);
        const diferencias = diferenciasDe(antes, await fotoDeLasTablas(esc));
        expect(Object.keys(diferencias).sort()).toEqual(['asistencias', 'auditoria', 'inasistencias', 'matriculas']);
        expect(diferencias['asistencias']).toEqual({
          agregadas: [resultado.asistencia.id],
          quitadas: [],
          cambiadas: [],
        });
        expect(diferencias['matriculas']).toEqual({ agregadas: [], quitadas: [], cambiadas: [alumno.matriculaId] });
        expect(diferencias['inasistencias']).toEqual({ agregadas: [], quitadas: [], cambiadas: [falta['id']] });
        expect(diferencias['auditoria']?.agregadas).toHaveLength(1);
        expect(diferencias['auditoria']?.quitadas).toEqual([]);
        expect(diferencias['auditoria']?.cambiadas).toEqual([]);
      });

      it('sin falta, solo cambian la autorizada, la matrícula del día y la auditoría: matricula_horarios, clases, agendadas y recuperables no cambian', async () => {
        const alumno = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
        const antes = await fotoDeLasTablas(esc);

        const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C());

        resultadoDe020(respuesta);
        const diferencias = diferenciasDe(antes, await fotoDeLasTablas(esc));
        expect(Object.keys(diferencias).sort()).toEqual(['asistencias', 'auditoria', 'matriculas']);
        expect(diferencias['matriculas']?.cambiadas).toEqual([alumno.matriculaId]);
      });
    });

    describe('la auditoría (criterio 15)', () => {
      it('una autorización nueva escribe una sola entrada con el actor, la IP, la entidad y los datos de después, con la falta cubierta', async () => {
        const alumno = await crearAlumno020(ctx, esc);
        const falta = filaInasistenciaValida(
          { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: alumno.claseId },
          { fecha: LUNES_14, registrada_en: enLima(LUNES_14, '19:05') },
        );
        await insertarInasistencia('propietario', A(), falta);

        const resultado = resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

        const filas = await auditoria();
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({
          accion: ACCION_AUTORIZADA,
          entidad: 'asistencia',
          entidad_id: resultado.asistencia.id,
          actor_tipo: 'USUARIO',
          actor_id: esc.e.secretariaA.id,
        });
        expect(filas[0]?.ip).toMatch(IP_RE);
        expect(filas[0]?.datos_despues).toEqual({
          alumnoId: alumno.alumnoId,
          claseId: C(),
          fecha: LUNES_14,
          horaLlegada: '19:30',
          estadoLlegada: 'TARDE',
          metodo: 'QR',
          nivelDistinto: false,
          motivo: MOTIVO_020,
          faltasCubiertas: [falta['id']],
        });
      });

      it('sin falta, faltasCubiertas es una lista vacía; por alumnoId el método auditado es MANUAL y el actor, el administrador', async () => {
        const alumno = await crearAlumno020(ctx, esc);

        resultadoDe020(await autorizar(ctx, cookies.admin, alumno, C(), 'MANUAL'));

        const [fila] = await auditoria();
        expect(fila).toMatchObject({ actor_id: esc.e.adminA.id });
        expect(fila?.datos_despues).toMatchObject({ metodo: 'MANUAL', faltasCubiertas: [] });
      });

      it('la entrada no lleva DNI, nombres, apellidos ni datos médicos del alumno', async () => {
        const alumno = await crearAlumno020(ctx, esc, {
          dni: '47811902',
          nombres: 'Valeria',
          apellidos: 'Mendoza Salas',
        });

        resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

        const texto = JSON.stringify(await auditoria());
        for (const dato of ['47811902', 'Valeria', 'Mendoza', alumno.token]) expect(texto).not.toContain(dato);
        expect(texto).not.toMatch(/alergia|enfermedad|medicamento|tipo_sangre|seguro|apoderado/i);
      });

      it('la repetición (200) y los rechazos 4xx no auditan otra vez ni de más', async () => {
        const alumno = await crearAlumno020(ctx, esc);
        const clave = 'a3f0d1c2-7b9e-4c1a-8d55-6e2f9b0a4c33';
        resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave }));

        const repetida = await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR', { claveIdempotencia: clave });
        const otraClave = await autorizar(ctx, cookies.secretaria, alumno, C());
        const invalida = await autorizarCrudo(ctx, cookies.secretaria, { motivo: 'no' });
        const sinPermiso = await autorizar(ctx, cookies.entrenador, alumno, C());

        expect(repetida.status, repetida.texto.slice(0, 300)).toBe(200);
        expect(otraClave.status).toBe(409);
        expect(invalida.status).toBe(400);
        expect(sinPermiso.status).toBe(403);
        expect(await auditoria()).toHaveLength(1);
      });

      it('si la transacción se deshace después de escribir la auditoría, no queda nada: ni la asistencia, ni el descuento, ni la falta cubierta, ni la entrada', async () => {
        const alumno = await crearAlumno020(ctx, esc);
        const falta = filaInasistenciaValida(
          { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: alumno.claseId },
          { fecha: LUNES_14, registrada_en: enLima(LUNES_14, '19:05') },
        );
        await insertarInasistencia('propietario', A(), falta);
        const antes = await fotoDeLasTablas(esc);
        const quitar = await forzarFallaDeLaAuditoriaEn(A());
        let respuesta;
        try {
          respuesta = await autorizar(ctx, cookies.secretaria, alumno, C());
        } finally {
          await quitar();
        }

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBeGreaterThanOrEqual(400);
        expect(await fotoDeLasTablas(esc), 'la transacción se deshizo entera').toEqual(antes);
        expect(await auditoria()).toEqual([]);
      });
    });

    describe('el aviso de nivel (criterio 19)', () => {
      it('una C de otro nivel se autoriza igual: nivelDistinto es true en la respuesta y en la auditoría', async () => {
        const alumno = await crearAlumno020(ctx, esc);

        const respuesta = await autorizar(ctx, cookies.secretaria, alumno, esc.lunes19Intermedio.id);

        const resultado = resultadoDe020(respuesta);
        expect(resultado.fueraDeHorario.nivelDistinto).toBe(true);
        expect(resultado.clase.nivel).toBe('INTERMEDIO');
        expect((await auditoria())[0]?.datos_despues).toMatchObject({ nivelDistinto: true });
      });

      it('con el mismo nivel, nivelDistinto es false; se compara con el nivel actual del alumno (si sube a INTERMEDIO, la clase INTERMEDIO ya no es distinta)', async () => {
        const mismo = await crearAlumno020(ctx, esc);
        const subio = await crearAlumno020(ctx, esc);
        await cambiarAlumno(A(), subio.alumnoId, { nivel: 'INTERMEDIO' });

        const igual = await autorizar(ctx, cookies.secretaria, mismo, C());
        const sube = await autorizar(ctx, cookies.secretaria, subio, esc.lunes19Intermedio.id);

        expect(resultadoDe020(igual).fueraDeHorario.nivelDistinto).toBe(false);
        expect(resultadoDe020(sube).fueraDeHorario.nivelDistinto).toBe(false);
        expect(
          (await auditoria()).map((fila) => (fila.datos_despues as { nivelDistinto: boolean }).nivelDistinto),
        ).toEqual([false, false]);
      });
    });
  },
);
