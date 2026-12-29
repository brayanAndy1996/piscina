// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 045a (spec 045-clases-extra, criterio 13 y «Pruebas protegidas existentes que cambian»; D-43 punto 15, aprobada por Bryan el 26/12/2026): con la recuperación a las 17:00 y la clase a las 18:00, la primera lectura suma `siguienteClase`. No se quitó ni se cambió nada más.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  type AlumnoDeAsistencia,
  asistenciasDe,
  CLAVES_DEL_RESULTADO,
  clasesUsadasDe,
  codigoDeRespuesta,
  en,
  enLima,
  filaAsistenciaValida,
  insertarAsistencia,
  marcar,
  rechazoDe,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_017,
  crearAlumnoDeDiciembre,
  type Escenario017,
  LUNES_7_DIC,
  retenerConsultivoDeCierres,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { cruce } from '../../utilidades/escenario-clases-particulares';
import {
  consultarMes,
  consultaDe,
  ejecutarFaltas,
  inasistenciasDe,
  registrarPosterior,
} from '../../utilidades/escenario-faltas';
import {
  asignarRecuperacionApi,
  cuerpoRecuperacion,
  hora,
  prepararEscenarioDe017b,
  sembrarRecuperacion,
} from '../../utilidades/escenario-recuperaciones';
import { exigirMigracionDeUnaPorDia } from '../../utilidades/escenario-ronda1-017b';
import type { RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 41 (crítico, D-33, RN-14, RN-16, D-08, D-16; ataque ronda 1, A-1), la parte de la API: cada sesión del alumno el día D (su clase normal y cada recuperación vigente con fecha D de la que es «alumno con la recuperación»)
// admite su propia asistencia, descuenta su propia clase y genera su propia falta. La asistencia de una sesión es, para la clase normal, cualquier asistencia de D que no sea `PARTICULAR` ni `RECUPERACION`; para una recuperación, la
// `RECUPERACION` del alumno con su `clase_id` y su `fecha`. La sesión se elige como en DT-17 y DT-36 (la que contiene «ahora» o `horaLlegada`); `ASISTENCIA_YA_REGISTRADA` solo si ya existe la asistencia de esa sesión y
// `detalles.asistenciaDeHoy` es esa asistencia; el registro posterior cubre solo la falta de la sesión registrada; la tarea de faltas registra la falta de la clase normal si no existe su asistencia y la de cada recuperación si no
// existe la suya (quien no va a ninguna de las dos recibe dos faltas); la consulta del mes ordena por fecha y, a igual fecha, por la hora de inicio de la sesión.
// El caso de la ronda (API, `RELOJ` fijo, `TZ=Asia/Tokyo`): el 11/11/2026 se asigna el miércoles 9/12 a las 10:00 la recuperación de la clase de los lunes de las 18:00, cerrada el 7/12; el 26/11 el alumno renueva diciembre con
// lunes, miércoles y viernes a las 18:00. El 9/12 a las 10:05, 201 con `recuperacion` y `tipo` `RECUPERACION`; a las 18:05, 201 sin `recuperacion` y `tipo` `NORMAL`; dos filas y `clases_usadas` sube 2. Otra lectura a las 10:30
// responde `ASISTENCIA_YA_REGISTRADA` con la asistencia de las 10:05, y otra a las 18:20, con la de las 18:05. Con una sola clase restante, la segunda sesión responde `SIN_CLASES_RESTANTES`. Si no va a ninguna, la tarea del 9/12
// a las 20:00 deja dos faltas (la de la clase de los lunes con fecha 9/12 y la de la clase de los miércoles); un registro posterior a las 18:05 cubre solo la segunda. Concurrencia (determinista, con la espera comprobada en
// `pg_locks`): un registro posterior de la recuperación ya terminada y un marcado de la clase normal del mismo alumno a la vez: los dos 201, dos filas y `clases_usadas` sube 2; con una sola clase restante, uno 201 y el otro
// `SIN_CLASES_RESTANTES`. Dos sesiones a la misma hora (P-1, aprobada por Bryan el 05/12/2026): el marcado y el posterior eligen la clase normal; con la asistencia de una de ellas, marcar en la otra responde
// `ASISTENCIA_YA_REGISTRADA` con esa asistencia; la tarea no registra la falta de una sesión que empieza a la misma hora que otra del alumno con asistencia (nunca se descuentan dos clases por una hora en la piscina).
// Lecturas estrictas elegidas: (1) el cierre es el del lunes 7/12/2026 de 18:00 a 19:00 (clase `lunes` de las 18:00 de A, la de los lunes del entrenador de A) y la asignación del caso de la ronda se hace por la API, con el reloj
// del 11/11 a las 10:00 y antes de que exista el alumno (DR-9 se mantiene al asignar); (2) el alumno renovó el 26/11: su matrícula y sus clases entraron ese día, antes del cierre del 7/12, así que es «alumno con la recuperación»;
// (3) las pruebas de la misma hora siembran la recuperación como dueño (la API rechazaría la hora por `ENTRENADOR_OCUPADO`: el entrenador de A tiene la clase de los miércoles a las 18:00); (4) la tarea de faltas se prueba con
// las faltas exactas del alumno (cubre ayer y hoy: el martes 8/12 no hay clase); (5) la consulta del mes se ordena por la hora de la sesión y no por la del registro: se registran primero la de las 18:00 y después la de las 10:00;
// (6) el proceso corre en `TZ=Asia/Tokyo` y el 9/12 a las 18:05 de Lima ya es el 10/12 en Tokio.

const ZONA = 'Asia/Tokyo';
const ZONA_ORIGINAL = process.env['TZ'];
const MIERCOLES_9_DIC = '2026-12-09';
const CLAVES_CON_RECUPERACION = [...CLAVES_DEL_RESULTADO, 'recuperacion'].sort();

describe('la recuperación y la clase normal el mismo día, con el proceso en TZ=Asia/Tokyo (criterio 41, D-33)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    process.env['TZ'] = ZONA;
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = ZONA;
    await exigirMigracionDeUnaPorDia();
    esc = await prepararEscenarioDe017b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const cierreDelLunes = () => sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '18:00', horaFin: '19:00' });
  const secretariaEn = (instante: Date) => en(ctx, esc, instante).secretaria;
  const EN = (hora24: string) => enLima(MIERCOLES_9_DIC, hora24);

  /** El 11/11 a las 10:00 el administrador asigna la recuperación del lunes 7/12 el miércoles 9/12 a las 10:00 (por la API, sin alumnos todavía). */
  async function asignarLaDelMiercoles(): Promise<string> {
    const cierre = await cierreDelLunes();
    const sesiones = en(ctx, esc, AHORA_017);
    const respuesta = await asignarRecuperacionApi(
      ctx,
      sesiones.admin,
      cierre.id,
      esc.e.lunes.id,
      cuerpoRecuperacion({ fecha: MIERCOLES_9_DIC, horaInicio: '10:00' }),
    );
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return cierre.id;
  }

  /** El 26/11 el alumno renueva diciembre con los lunes, miércoles y viernes a las 18:00 (después de asignada la recuperación) y lo paga. */
  async function alumnoQueRenueva(
    sobre: Parameters<typeof crearAlumnoDeDiciembre>[2] = {},
  ): Promise<AlumnoDeAsistencia> {
    const alumno = await crearAlumnoDeDiciembre(ctx, esc, {
      claseIds: [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id],
      matriculaCreadaEn: enLima('2026-11-26', '10:00'),
      ...sobre,
    });
    await ejecutarComo(
      'propietario',
      'UPDATE matricula_horarios SET agregada_en = $3 WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
      [A(), alumno.matriculaId, enLima('2026-11-26', '10:00')],
      { academiaId: A() },
    );
    return alumno;
  }

  const delResultado = (respuesta: RespuestaApi) => resultadoDe(respuesta, 201);
  const faltasDe = async (alumno: AlumnoDeAsistencia) =>
    (await inasistenciasDe(A(), alumno.alumnoId)).map((falta) => [falta.clase_id, falta.fecha]);

  describe('el caso de la ronda: lunes, miércoles y viernes a las 18:00 y la recuperación del lunes el miércoles a las 10:00', () => {
    it('a las 10:05 marca la recuperación (201 RECUPERACION con la clave recuperacion) y a las 18:05 la clase del miércoles (201 NORMAL sin la clave): dos filas y dos descuentos', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva();

      const deLaRecuperacion = await marcar(ctx, 'QR', secretariaEn(EN('10:05')), alumno);
      const delMiercoles = await marcar(ctx, 'MANUAL', secretariaEn(EN('18:05')), alumno);

      const primera = delResultado(deLaRecuperacion);
      expect(Object.keys(primera).sort()).toEqual(CLAVES_CON_RECUPERACION);
      expect(primera.asistencia).toMatchObject({ fecha: MIERCOLES_9_DIC, estadoLlegada: 'PUNTUAL', metodo: 'QR' });
      expect(primera.clase.id).toBe(esc.e.lunes.id);
      expect(primera.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
      const recuperacion = (primera as unknown as { recuperacion: Record<string, string> }).recuperacion;
      expect(recuperacion).toMatchObject({ fecha: MIERCOLES_9_DIC, fechaCerrada: LUNES_7_DIC });
      expect(recuperacion['horaInicio']).toMatch(hora('10:00'));
      const segunda = delResultado(delMiercoles);
      expect(Object.keys(segunda).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
      expect(segunda.asistencia).toMatchObject({ fecha: MIERCOLES_9_DIC, estadoLlegada: 'PUNTUAL', metodo: 'MANUAL' });
      expect(segunda.clase.id).toBe(esc.e.miercoles.id);
      expect(segunda.clases).toEqual({ usadas: 2, totales: 12, restantes: 10 });
      const filas = await asistenciasDe(A(), alumno.alumnoId);
      expect(filas.map((fila) => [fila.tipo, fila.clase_id, fila.fecha]).sort()).toEqual(
        [
          ['RECUPERACION', esc.e.lunes.id, MIERCOLES_9_DIC],
          ['NORMAL', esc.e.miercoles.id, MIERCOLES_9_DIC],
        ].sort(),
      );
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(2);
    });

    it('una segunda lectura de cada sesión responde ASISTENCIA_YA_REGISTRADA con la asistencia de esa sesión: la de las 10:30 con la de las 10:05 y la de las 18:20 con la de las 18:05', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva();
      delResultado(await marcar(ctx, 'QR', secretariaEn(EN('10:05')), alumno));
      const repiteLaRecuperacion = await marcar(ctx, 'MANUAL', secretariaEn(EN('10:30')), alumno);
      delResultado(await marcar(ctx, 'MANUAL', secretariaEn(EN('18:05')), alumno));
      const repiteLaClase = await marcar(ctx, 'QR', secretariaEn(EN('18:20')), alumno);

      const deLaRecuperacion = rechazoDe(repiteLaRecuperacion, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      expect(deLaRecuperacion.asistenciaDeHoy).toMatchObject({ horaLlegada: '10:05', metodo: 'QR' });
      const delaClase = rechazoDe(repiteLaClase, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      expect(delaClase.asistenciaDeHoy).toMatchObject({ horaLlegada: '18:05', metodo: 'MANUAL' });
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(2);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(2);
    });

    it('la lectura del miércoles a las 18:20 sin haber ido a la recuperación registra la clase normal; la de las 10:30 sin haber ido a la clase normal registra la recuperación', async () => {
      await asignarLaDelMiercoles();
      const soloLaClase = await alumnoQueRenueva();
      const soloLaRecuperacion = await alumnoQueRenueva();

      const clase = delResultado(await marcar(ctx, 'QR', secretariaEn(EN('18:20')), soloLaClase));
      const recuperacion = delResultado(await marcar(ctx, 'QR', secretariaEn(EN('10:30')), soloLaRecuperacion));

      expect(clase.asistencia.estadoLlegada).toBe('TARDE');
      expect(Object.keys(clase).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
      expect(recuperacion.asistencia.estadoLlegada).toBe('TARDE');
      expect(Object.keys(recuperacion).sort()).toEqual(CLAVES_CON_RECUPERACION);
      expect((await asistenciasDe(A(), soloLaClase.alumnoId)).map((fila) => fila.tipo)).toEqual(['NORMAL']);
      expect((await asistenciasDe(A(), soloLaRecuperacion.alumnoId)).map((fila) => fila.tipo)).toEqual([
        'RECUPERACION',
      ]);
    });

    it('con una sola clase restante, la primera sesión se registra y la segunda responde SIN_CLASES_RESTANTES (ROJA), sin escribir', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva({ clasesUsadas: 11 });

      const primera = delResultado(await marcar(ctx, 'QR', secretariaEn(EN('10:05')), alumno));
      const segunda = await marcar(ctx, 'QR', secretariaEn(EN('18:05')), alumno);

      expect(primera.clases).toEqual({ usadas: 12, totales: 12, restantes: 0 });
      rechazoDe(segunda, 'SIN_CLASES_RESTANTES', 'ROJA');
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(12);
    });

    it('si no va a ninguna de las dos, la tarea del 9/12 a las 20:00 deja dos faltas: la de la clase de los lunes con fecha 9/12 y la de la clase de los miércoles', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva();

      await ejecutarFaltas(ctx, EN('20:00'));

      expect((await faltasDe(alumno)).sort()).toEqual(
        [
          [esc.e.lunes.id, MIERCOLES_9_DIC],
          [esc.e.miercoles.id, MIERCOLES_9_DIC],
        ].sort(),
      );
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(0);
    });

    it('si va a la clase normal y no a la recuperación, la tarea deja solo la falta de la recuperación; si va a la recuperación y no a la clase, solo la de la clase', async () => {
      await asignarLaDelMiercoles();
      const vinoALaClase = await alumnoQueRenueva();
      const vinoALaRecuperacion = await alumnoQueRenueva();
      delResultado(await marcar(ctx, 'QR', secretariaEn(EN('18:05')), vinoALaClase));
      delResultado(await marcar(ctx, 'QR', secretariaEn(EN('10:05')), vinoALaRecuperacion));

      await ejecutarFaltas(ctx, EN('20:00'));

      expect(await faltasDe(vinoALaClase)).toEqual([[esc.e.lunes.id, MIERCOLES_9_DIC]]);
      expect(await faltasDe(vinoALaRecuperacion)).toEqual([[esc.e.miercoles.id, MIERCOLES_9_DIC]]);
    });

    it('un registro posterior a las 18:05 cubre solo la falta de la clase de los miércoles; el de las 10:05 después cubre la de la recuperación', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva();
      await ejecutarFaltas(ctx, EN('20:00'));
      const cookie = secretariaEn(EN('20:30'));

      const delMiercoles = delResultado(
        await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '18:05'),
      );

      expect(Object.keys(delMiercoles).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
      expect(delMiercoles.clase.id).toBe(esc.e.miercoles.id);
      const [normal] = await asistenciasDe(A(), alumno.alumnoId);
      expect(normal).toMatchObject({ tipo: 'NORMAL', clase_id: esc.e.miercoles.id, registro_posterior: true });
      const despuesDelPrimero = await inasistenciasDe(A(), alumno.alumnoId);
      const delLunes = despuesDelPrimero.find((falta) => falta.clase_id === esc.e.lunes.id);
      const delMiercolesFalta = despuesDelPrimero.find((falta) => falta.clase_id === esc.e.miercoles.id);
      expect(delLunes?.asistencia_id, 'la falta de la recuperación sigue sin cubrir').toBeNull();
      expect(delMiercolesFalta?.asistencia_id, 'la falta de la clase queda cubierta por su asistencia').toBe(
        normal?.id,
      );

      const delaRecuperacion = delResultado(
        await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '10:05'),
      );

      expect(Object.keys(delaRecuperacion).sort()).toEqual(CLAVES_CON_RECUPERACION);
      const filas = await asistenciasDe(A(), alumno.alumnoId);
      expect(filas.map((fila) => fila.tipo).sort()).toEqual(['NORMAL', 'RECUPERACION']);
      const recuperacion = filas.find((fila) => fila.tipo === 'RECUPERACION');
      const faltas = await inasistenciasDe(A(), alumno.alumnoId);
      expect(faltas.find((falta) => falta.clase_id === esc.e.lunes.id)?.asistencia_id).toBe(recuperacion?.id);
      expect(faltas.find((falta) => falta.clase_id === esc.e.miercoles.id)?.asistencia_id).toBe(normal?.id);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(2);
    });

    it('la segunda vez de cada sesión en el registro posterior responde ASISTENCIA_YA_REGISTRADA con la asistencia de esa sesión', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva();
      const cookie = secretariaEn(EN('20:30'));
      delResultado(await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '10:05'));
      delResultado(await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '18:05'));

      const repiteLaRecuperacion = await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '10:20');
      const repiteLaClase = await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '18:20');

      expect(rechazoDe(repiteLaRecuperacion, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA').asistenciaDeHoy).toMatchObject({
        horaLlegada: '10:05',
      });
      expect(rechazoDe(repiteLaClase, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA').asistenciaDeHoy).toMatchObject({
        horaLlegada: '18:05',
      });
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(2);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(2);
    });
  });

  describe('la consulta del mes con las dos sesiones de un día (criterio 34, ordenada por la hora de la sesión)', () => {
    const MES = '2026-12';

    it('las dos asistencias del 9/12 salen ordenadas por la hora de inicio de la sesión (10:00 y 18:00) aunque se registraran al revés', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva();
      const cookie = secretariaEn(EN('20:30'));
      delResultado(await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '18:05'));
      delResultado(await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '10:05'));

      const consulta = consultaDe(await consultarMes(ctx, cookie, alumno.alumnoId, MES));

      const delDia = consulta.registros.filter((registro) => registro.fecha === MIERCOLES_9_DIC);
      expect(delDia.map((registro) => [registro.tipo, registro.clase.horaInicio])).toEqual([
        ['ASISTENCIA', '10:00'],
        ['ASISTENCIA', '18:00'],
      ]);
      expect(delDia[0]).toHaveProperty('recuperacion');
      expect(delDia[1]).not.toHaveProperty('recuperacion');
      expect(consulta.matricula).toMatchObject({ clasesUsadas: 2 });
    });

    it('las dos faltas del 9/12 salen ordenadas por la hora de la sesión, la de la recuperación con sus horas y su clave recuperacion', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva();
      await ejecutarFaltas(ctx, EN('20:00'));

      const consulta = consultaDe(await consultarMes(ctx, secretariaEn(EN('20:30')), alumno.alumnoId, MES));

      const delDia = consulta.registros.filter((registro) => registro.fecha === MIERCOLES_9_DIC);
      expect(delDia.map((registro) => [registro.tipo, registro.clase.horaInicio])).toEqual([
        ['FALTA', '10:00'],
        ['FALTA', '18:00'],
      ]);
      expect(delDia[0]).toHaveProperty('recuperacion');
      expect(delDia[1]).not.toHaveProperty('recuperacion');
    });

    it('una falta y una asistencia el mismo día: la de la hora más temprana primero, sea cual sea su tipo', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva();
      await ejecutarFaltas(ctx, EN('20:00'));
      const cookie = secretariaEn(EN('20:30'));
      delResultado(await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '18:05'));

      const consulta = consultaDe(await consultarMes(ctx, cookie, alumno.alumnoId, MES));

      const delDia = consulta.registros.filter((registro) => registro.fecha === MIERCOLES_9_DIC);
      expect(delDia.map((registro) => [registro.tipo, registro.clase.horaInicio])).toEqual([
        ['FALTA', '10:00'],
        ['ASISTENCIA', '18:00'],
      ]);
    });
  });

  describe('la concurrencia: un registro posterior de la recuperación ya terminada y un marcado de la clase normal del mismo alumno', () => {
    it('a la vez (con la espera comprobada en pg_locks): los dos 201, dos filas y clases_usadas sube 2', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva();
      const cookie = secretariaEn(EN('18:05'));

      const respuestas = await cruce(A(), retenerConsultivoDeCierres(A(), 'EXCLUSIVO'), [
        () => registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '10:05'),
        () => marcar(ctx, 'QR', cookie, alumno),
      ]);

      expect(respuestas.map((respuesta) => respuesta.status)).toEqual([201, 201]);
      const filas = await asistenciasDe(A(), alumno.alumnoId);
      expect(filas.map((fila) => [fila.tipo, fila.clase_id]).sort()).toEqual(
        [
          ['RECUPERACION', esc.e.lunes.id],
          ['NORMAL', esc.e.miercoles.id],
        ].sort(),
      );
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(2);
    });

    it('con una sola clase restante: uno responde 201 y el otro SIN_CLASES_RESTANTES (sin asumir cuál), una fila y un solo descuento', async () => {
      await asignarLaDelMiercoles();
      const alumno = await alumnoQueRenueva({ clasesUsadas: 11 });
      const cookie = secretariaEn(EN('18:05'));

      const respuestas = await cruce(A(), retenerConsultivoDeCierres(A(), 'EXCLUSIVO'), [
        () => registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '10:05'),
        () => marcar(ctx, 'QR', cookie, alumno),
      ]);

      expect(respuestas.map((respuesta) => respuesta.status).sort()).toEqual([201, 409]);
      const rechazada = respuestas.find((respuesta) => respuesta.status === 409) as RespuestaApi;
      expect(codigoDeRespuesta(rechazada)).toBe('SIN_CLASES_RESTANTES');
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(12);
    });
  });

  describe('dos sesiones a la misma hora (P-1): la clase normal y la recuperación del miércoles a las 18:00', () => {
    /** La recuperación del lunes 7/12 sembrada el miércoles 9/12 a `horaInicio` (como dueño: la API rechazaría las 18:00 por `ENTRENADOR_OCUPADO`). */
    async function recuperacionDelMiercolesA(horaInicio: string): Promise<void> {
      const cierre = await cierreDelLunes();
      await sembrarRecuperacion(esc, {
        cierreId: cierre.id,
        claseId: esc.e.lunes.id,
        fecha: MIERCOLES_9_DIC,
        horaInicio,
      });
    }

    it('el marcado elige la clase normal (201 NORMAL sin la clave recuperacion) y una segunda lectura responde ASISTENCIA_YA_REGISTRADA con esa asistencia: una fila y un descuento', async () => {
      await recuperacionDelMiercolesA('18:00');
      const alumno = await alumnoQueRenueva();

      const primera = delResultado(await marcar(ctx, 'QR', secretariaEn(EN('18:05')), alumno));
      const segunda = await marcar(ctx, 'MANUAL', secretariaEn(EN('18:20')), alumno);

      expect(Object.keys(primera).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
      expect(primera.clase.id).toBe(esc.e.miercoles.id);
      expect(rechazoDe(segunda, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA').asistenciaDeHoy).toMatchObject({
        horaLlegada: '18:05',
        metodo: 'QR',
      });
      expect((await asistenciasDe(A(), alumno.alumnoId)).map((fila) => fila.tipo)).toEqual(['NORMAL']);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });

    it('con la asistencia de la recuperación, marcar a esa hora responde ASISTENCIA_YA_REGISTRADA con ella y no descuenta otra clase', async () => {
      await recuperacionDelMiercolesA('18:00');
      const alumno = await alumnoQueRenueva();
      await insertarAsistencia(
        'propietario',
        A(),
        filaAsistenciaValida(
          {
            alumnoId: alumno.alumnoId,
            matriculaId: alumno.matriculaId,
            claseId: esc.e.lunes.id,
            usuarioId: esc.e.secretariaA.id,
          },
          {
            fecha: MIERCOLES_9_DIC,
            llegada_en: EN('18:02'),
            registrado_en: EN('18:02'),
            tipo: 'RECUPERACION',
          },
        ),
      );

      const respuesta = await marcar(ctx, 'QR', secretariaEn(EN('18:05')), alumno);

      expect(rechazoDe(respuesta, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA').asistenciaDeHoy).toMatchObject({
        horaLlegada: '18:02',
      });
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('el registro posterior también elige la clase normal y la segunda vez responde ASISTENCIA_YA_REGISTRADA con esa asistencia', async () => {
      await recuperacionDelMiercolesA('18:00');
      const alumno = await alumnoQueRenueva();
      const cookie = secretariaEn(EN('20:30'));

      const primera = delResultado(await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '18:05'));
      const segunda = await registrarPosterior(ctx, cookie, alumno.alumnoId, MIERCOLES_9_DIC, '18:10');

      expect(Object.keys(primera).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
      expect(primera.clase.id).toBe(esc.e.miercoles.id);
      expect(rechazoDe(segunda, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA').asistenciaDeHoy).toMatchObject({
        horaLlegada: '18:05',
      });
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });

    it('la tarea no registra la falta de la sesión que empieza a la misma hora que otra del alumno con asistencia: con la clase normal marcada, ninguna falta; con la recuperación, ninguna', async () => {
      await recuperacionDelMiercolesA('18:00');
      const conLaClase = await alumnoQueRenueva();
      const conLaRecuperacion = await alumnoQueRenueva();
      delResultado(await marcar(ctx, 'QR', secretariaEn(EN('18:05')), conLaClase));
      await insertarAsistencia(
        'propietario',
        A(),
        filaAsistenciaValida(
          {
            alumnoId: conLaRecuperacion.alumnoId,
            matriculaId: conLaRecuperacion.matriculaId,
            claseId: esc.e.lunes.id,
            usuarioId: esc.e.secretariaA.id,
          },
          { fecha: MIERCOLES_9_DIC, llegada_en: EN('18:02'), registrado_en: EN('18:02'), tipo: 'RECUPERACION' },
        ),
      );

      await ejecutarFaltas(ctx, EN('20:00'));

      expect(await faltasDe(conLaClase)).toEqual([]);
      expect(await faltasDe(conLaRecuperacion)).toEqual([]);
    });

    it('si las horas son distintas (la recuperación a las 17:00 y la clase a las 18:00) son dos sesiones independientes: las dos se marcan y descuentan', async () => {
      await recuperacionDelMiercolesA('17:00');
      const alumno = await alumnoQueRenueva();

      const deLaRecuperacion = delResultado(await marcar(ctx, 'QR', secretariaEn(EN('17:05')), alumno));
      const delaClase = delResultado(await marcar(ctx, 'QR', secretariaEn(EN('18:05')), alumno));

      // 045a, criterio 13: la de las 18:00 empieza justo al terminar la de las 17:00, así que la primera lectura avisa de ella (la segunda, no).
      expect(Object.keys(deLaRecuperacion).sort()).toEqual([...CLAVES_CON_RECUPERACION, 'siguienteClase'].sort());
      expect((deLaRecuperacion as unknown as { siguienteClase: unknown }).siguienteClase).toEqual({
        horaInicio: '18:00',
        horaFin: '19:00',
      });
      expect(Object.keys(delaClase).sort()).toEqual([...CLAVES_DEL_RESULTADO].sort());
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(2);
    });
  });
});
