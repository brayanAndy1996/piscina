// spec: 029-ajustes-pruebas (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 28 y 34; D-43 punto 9, aprobada por Bryan el 22/12/2026): las horas no dependen del nivel: el cambio de horario ya no se rechaza tras el cambio de nivel y la auditoría lleva `horario`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioOrdenado } from '../../utilidades/cupos-por-hora';
import { conFilaRetenida } from '../../utilidades/carreras';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { asistenciasDe, clasesUsadasDe, en, enLima, marcarManual } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_NIVEL,
  cambiarNivel,
  cambiarNivelConHorario,
  delBasico,
  delIntermedio,
  type EscenarioDeNivel,
  prepararEscenarioDeNivel,
} from '../../utilidades/escenario-cambio-nivel';
import {
  type AlumnoConMatriculas,
  DICIEMBRE as DICIEMBRE_CIERRE,
  ejecutarCierre,
  estadoDeLaMatricula,
  estadoDelAlumno,
  NOVIEMBRE as NOVIEMBRE_CIERRE,
  sembrarAlumno,
} from '../../utilidades/escenario-cierre';
import {
  crearRecomendacionPendiente,
  exigirFuncionalidadDe013,
  leerSolicitudes,
  nivelDelAlumno,
  rutaAprobar,
} from '../../utilidades/escenario-evaluaciones';
import {
  ACCION_HORARIO,
  cambiarHorario,
  clasesDeLaMatricula,
  crearAlumnoDeHorario,
  ordenados,
  resumen,
} from '../../utilidades/escenario-horario';
import { retenerAlumno, retenerMatriculasDe, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import {
  conRetencion,
  crearPlanYClaseSabado,
  ocupacionDeClase,
  type RespuestaApi,
} from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import type { Retenedor } from '../../utilidades/planes-clases';
import { retenerClases } from '../../utilidades/inscripciones';
import { CLAVE_COMUN, cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 2.7 (crítico, «Cupo de una clase» de 004): `bloquearActorVigente` → el alumno con `FOR UPDATE` → la matrícula de `horario` con `FOR UPDATE` → `bloquearClasesParaCupo` con las que salen y las que entran en una llamada → «ahora» → decisiones → escrituras y auditoría. Pruebas deterministas, sin `40P01` ni 500: dos cambios a la vez con el mismo `nivelActual`: uno 200 y el otro 409 `NIVEL_DESACTUALIZADO`, una sola `NIVEL_CAMBIADO`; un cambio a la vez que la aprobación de
// una recomendación del mismo alumno (013): el que llega segundo responde 409 `NIVEL_DESACTUALIZADO` y el nivel cambia una sola vez; un cambio con `horario` a la vez que un `POST /api/matriculas/{id}/horario` de la misma matrícula, el marcado de asistencia del alumno o el cierre de mes: se serializan y el resultado es el de uno después del otro.
// Cómo se prueba (como el criterio 39 de la 010c y el 19 de la 013): la prueba retiene una fila que las dos operaciones necesitan (la del alumno, sus matrículas o las clases), envía las dos operaciones en los dos órdenes de llegada, comprueba (con `pg_locks`) que las dos esperan y recién entonces suelta; así se sabe quién llegó primero a la cola de bloqueos. Una implementación que bloquee en otro orden (la matrícula antes que el alumno, o las clases
// en el orden recibido) forma un ciclo con la otra operación en alguno de los dos órdenes y termina en `40P01` (500); una que decida sin bloquear deja que las dos ganen.
// Lecturas estrictas elegidas: (1) «sin `40P01`» es: ninguna respuesta 5xx, ningún texto con `40P01`, `deadlock` o `interbloqueo` (ni en las respuestas ni en el registro técnico) y ninguna línea de error en el registro; (2) quien llega primero a la cola gana: en dos cambios iguales, el primero es 200 y el segundo 409 `NIVEL_DESACTUALIZADO`; (3) con la aprobación de la 013 el que llega segundo recibe 409 `NIVEL_DESACTUALIZADO` y la recomendación solo queda
// `APROBADA` si la aprobación llegó primero (si llegó segunda, sigue `PENDIENTE`); (4) con el cambio de horario de la 010c, que valida con el nivel que lee en su transacción (DT-20): si el cambio de nivel llega primero, el alumno ya es INTERMEDIO y las clases BASICO no valen (409 `SELECCION_NO_VALIDA`); si el cambio de horario llega primero, se hace (200) y el cambio de nivel después también (200);
// (5) el marcado y el cambio se cruzan el lunes 30/11/2026 a las 18:05 de Lima: si el marcado llega primero registra la asistencia de la clase de las 18:00 (201) y el cambio se hace después (200); si el cambio llega primero, la clase de las 18:00 ya no es suya, la del lunes de las 17:00 ya terminó y el marcado responde 409 `FUERA_DE_HORARIO`; (6) el cierre y el cambio se cruzan con `RELOJ` y reloj del cierre el 1/12 a las 08:00: el cambio es de la matrícula de diciembre y el cierre finaliza la de noviembre.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
const LUNES_30_A_LAS_18_05 = enLima('2026-11-30', '18:05');
const VIERNES_27 = enLima('2026-11-27', '10:00');
const DIA_1_A_LAS_8 = enLima('2026-12-01', '08:00');

type Respuesta = Pick<RespuestaApi, 'status' | 'texto' | 'body'>;

describe('el orden de bloqueos del cambio de nivel directo (criterio 2.7)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDeNivel;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeNivel(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const errores = () =>
    lineasJson(lineas).filter((registro) => typeof registro['level'] === 'number' && registro['level'] >= 50);

  /** Las dos operaciones esperan lo retenido y, al soltarlo, terminan: sin 5xx ni interbloqueo. Devuelve las respuestas en el orden de `enviar`. */
  async function cruce(
    retener: (retenedor: Retenedor) => Promise<void>,
    enviar: (() => Promise<Respuesta>)[],
  ): Promise<Respuesta[]> {
    const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
      academiaId: A(),
      retener,
      enviar,
      enOrden: true,
      liberar: 'COMMIT',
    });
    expect(todasEsperaron, 'las operaciones debían quedar esperando lo que retuvo la prueba').toBe(true);
    sinErroresDelServidor(resultados);
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    expect(errores(), 'ninguna operación registró un error').toEqual([]);
    return resultados;
  }
  const retencionDe = (cual: 'alumno' | 'matriculas', alumnoId: string) =>
    cual === 'alumno' ? retenerAlumno(A(), alumnoId) : retenerMatriculasDe(A(), alumnoId);

  describe('dos cambios del mismo alumno a la vez, con el mismo nivelActual (doble clic o dos personas)', () => {
    it('con la fila del alumno retenida: el primero es 200 y el segundo 409 NIVEL_DESACTUALIZADO; una sola NIVEL_CAMBIADO, la del primero', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const cookies = en(ctx, esc, VIERNES_27);

      const [uno, dos] = await cruce(retenerAlumno(A(), alumno.alumnoId), [
        () => cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, { motivo: 'Primer pedido' }),
        () => cambiarNivel(ctx, cookies.admin, alumno.alumnoId, { nivel: 'AVANZADO', motivo: 'Segundo pedido' }),
      ]);

      expect(uno?.status, uno?.texto.slice(0, 300)).toBe(200);
      expect([dos?.status, dos?.body?.['codigo']], dos?.texto.slice(0, 300)).toEqual([409, 'NIVEL_DESACTUALIZADO']);
      expect(await nivelDelAlumno(A(), alumno.alumnoId), 'ganó el primero').toBe('INTERMEDIO');
      const filas = await leerAuditoriaDeAcademia(A(), ACCION_NIVEL);
      expect(filas).toHaveLength(1);
      expect(filas[0]?.motivo).toBe('Primer pedido');
    });

    it.each(['alumno', 'matriculas'] as const)(
      'con horario y con %s retenido: el primero es 200 y el segundo 409 NIVEL_DESACTUALIZADO; las clases son las del primero y hay una sola entrada de cada acción',
      async (retencion) => {
        const alumno = await crearAlumnoDeHorario(ctx, esc);
        const cookies = en(ctx, esc, VIERNES_27);
        const otrasClases = [esc.interLunes17.id, esc.interMiercoles.id, esc.interViernes.id];

        const [uno, dos] = await cruce(retencionDe(retencion, alumno.alumnoId), [
          () =>
            cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, delIntermedio(esc)),
          () => cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, otrasClases),
        ]);

        expect(uno?.status, uno?.texto.slice(0, 300)).toBe(200);
        expect([dos?.status, dos?.body?.['codigo']], dos?.texto.slice(0, 300)).toEqual([409, 'NIVEL_DESACTUALIZADO']);
        expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(ordenados(delIntermedio(esc)));
        expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toHaveLength(1);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_HORARIO)).toHaveLength(1);
      },
    );

    it.each([1, 2, 3])(
      'lo mismo a la vez, sin retener nada (ronda %i): un solo 200, el otro 409 NIVEL_DESACTUALIZADO, ningún 5xx y una sola NIVEL_CAMBIADO',
      async () => {
        const alumno = await crearAlumnoDeHorario(ctx, esc);
        const cookies = en(ctx, esc, VIERNES_27);

        const respuestas = await Promise.all([
          cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, delIntermedio(esc)),
          cambiarNivelConHorario(ctx, cookies.admin, alumno.alumnoId, alumno.matriculaId, delIntermedio(esc)),
        ]);

        sinErroresDelServidor(respuestas);
        expect(respuestas.filter((r) => r.status === 200)).toHaveLength(1);
        expect(respuestas.filter((r) => r.status !== 200).map((r) => resumen(r))).toEqual([
          [409, 'NIVEL_DESACTUALIZADO'],
        ]);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toHaveLength(1);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_HORARIO)).toHaveLength(1);
        expect(lineas.join('\n')).not.toMatch(INTERBLOQUEO);
      },
    );
  });

  describe.each([
    ['el cambio directo llega primero', true],
    ['la aprobación de la recomendación llega primero', false],
  ])('con la aprobación de una recomendación (013) del mismo alumno: %s', (_nombre, directoPrimero) => {
    it('el que llega primero gana (200) y el segundo recibe 409 NIVEL_DESACTUALIZADO; el nivel cambia una sola vez', async () => {
      await exigirFuncionalidadDe013(ctx);
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const solicitudId = await crearRecomendacionPendiente(
        A(),
        { alumnoId: alumno.alumnoId, entrenadorId: esc.e.entrenadorA.id },
        { nivel_actual: 'BASICO', nivel_propuesto: 'AVANZADO' },
      );
      const cookies = en(ctx, esc, VIERNES_27);
      const directo = () => cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId, { nivel: 'INTERMEDIO' });
      const aprobar = (): Promise<Respuesta> =>
        ctx.http.enviar('POST', rutaAprobar(solicitudId), { cookie: cookies.admin, cuerpo: {} });

      const [primera, segunda] = await cruce(
        retenerAlumno(A(), alumno.alumnoId),
        directoPrimero ? [directo, aprobar] : [aprobar, directo],
      );

      expect(primera?.status, primera?.texto.slice(0, 300)).toBe(200);
      expect([segunda?.status, segunda?.body?.['codigo']], segunda?.texto.slice(0, 300)).toEqual([
        409,
        'NIVEL_DESACTUALIZADO',
      ]);
      expect(await nivelDelAlumno(A(), alumno.alumnoId), 'el nivel del que ganó').toBe(
        directoPrimero ? 'INTERMEDIO' : 'AVANZADO',
      );
      expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL), 'una sola entrada NIVEL_CAMBIADO').toHaveLength(1);
      const [fila] = await leerSolicitudes(A());
      expect(fila?.estado, 'la recomendación solo se aprueba si la aprobación ganó').toBe(
        directoPrimero ? 'PENDIENTE' : 'APROBADA',
      );
    });
  });

  describe.each([
    ['el cambio de nivel llega primero', true],
    ['el cambio de horario llega primero', false],
  ])('con un cambio de horario (010c) de la misma matrícula: %s', (_nombre, nivelPrimero) => {
    describe.each(['alumno', 'matriculas'] as const)('con %s retenido por la prueba', (retencion) => {
      it('se serializan y el resultado es el de uno después del otro, sin 40P01', async () => {
        const alumno = await crearAlumnoDeHorario(ctx, esc);
        const cookies = en(ctx, esc, VIERNES_27);
        const delLunes17 = [esc.e.lunes17.id, esc.e.miercoles.id, esc.e.viernes.id];
        const deNivel = () =>
          cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, delIntermedio(esc));
        const deHorario = () => cambiarHorario(ctx, cookies.admin, alumno.matriculaId, delLunes17);

        const resultados = await cruce(
          retencionDe(retencion, alumno.alumnoId),
          nivelPrimero ? [deNivel, deHorario] : [deHorario, deNivel],
        );

        const delNivel = resultados[nivelPrimero ? 0 : 1] as Respuesta;
        const delHorario = resultados[nivelPrimero ? 1 : 0] as Respuesta;
        expect(delNivel.status, delNivel.texto.slice(0, 300)).toBe(200);
        expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
        // 038b: las horas no dependen del nivel, así que el cambio de horario entra en los dos órdenes y las filas quedan INTERMEDIO.
        expect(delHorario.status, delHorario.texto.slice(0, 300)).toBe(200);
        const filas = await leerAuditoriaDeAcademia(A(), ACCION_HORARIO);
        expect(filas, 'dos cambios de horario, uno después del otro').toHaveLength(2);
        const antesDeLaSegunda = nivelPrimero
          ? horarioOrdenado(delIntermedio(esc)).map((h) => ({ ...h, nivel: 'INTERMEDIO' }))
          : horarioOrdenado(delLunes17).map((h) => ({ ...h, nivel: 'BASICO' }));
        expect((filas[1]?.datos_antes as { horario: unknown }).horario).toEqual(antesDeLaSegunda);
        const finales = nivelPrimero
          ? [esc.interLunes17.id, esc.interMiercoles.id, esc.interViernes.id]
          : delIntermedio(esc);
        expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(ordenados(finales));
        expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toHaveLength(1);
      });
    });
  });

  describe.each([
    ['el cambio llega primero', true],
    ['el marcado llega primero', false],
  ])('con el marcado de asistencia del mismo alumno (lunes 30/11 a las 18:05): %s', (_nombre, cambioPrimero) => {
    describe.each(['alumno', 'matriculas'] as const)('con %s retenido por la prueba', (retencion) => {
      it('terminan sin 40P01: el marcado registra la clase de las 18:00 solo si llega primero, y el cambio siempre se hace (200)', async () => {
        const alumno = await crearAlumnoDeHorario(ctx, esc);
        const cookie = en(ctx, esc, LUNES_30_A_LAS_18_05).secretaria;
        // El lunes de las 17:00 ya terminó: si el cambio llega primero, el alumno no tiene ninguna clase en curso.
        const nuevo = [esc.interLunes17.id, esc.interMiercoles.id, esc.interViernes.id];
        const cambio = () => cambiarNivelConHorario(ctx, cookie, alumno.alumnoId, alumno.matriculaId, nuevo);
        const marcado = () => marcarManual(ctx, cookie, alumno.alumnoId);

        const resultados = await cruce(
          retencionDe(retencion, alumno.alumnoId),
          cambioPrimero ? [cambio, marcado] : [marcado, cambio],
        );

        const delCambio = resultados[cambioPrimero ? 0 : 1] as Respuesta;
        const delMarcado = resultados[cambioPrimero ? 1 : 0] as Respuesta;
        expect(delCambio.status, delCambio.texto).toBe(200);
        expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
        expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(ordenados(nuevo));
        if (cambioPrimero) {
          expect(resumen({ status: delMarcado.status, body: delMarcado.body }), delMarcado.texto).toEqual([
            409,
            'FUERA_DE_HORARIO',
          ]);
          expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
          expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(0);
        } else {
          expect(delMarcado.status, delMarcado.texto).toBe(201);
          expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
          expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
        }
      });
    });
  });

  describe.each([
    ['el cierre llega primero', true],
    ['el cambio llega primero', false],
  ])('con el cierre de mes y el cambio de la matrícula de diciembre: %s', (_nombre, cierrePrimero) => {
    describe.each(['alumno', 'matriculas'] as const)('con %s retenido por la prueba', (retencion) => {
      it('terminan sin 40P01: noviembre queda FINALIZADA, el cambio (200) deja el nivel y las clases nuevas en diciembre y el alumno ALUMNO_ACTIVO', async () => {
        const alumno: AlumnoConMatriculas = await sembrarAlumno(esc, {
          estado: 'ALUMNO_ACTIVO',
          matriculas: [
            { mes: NOVIEMBRE_CIERRE, estado: 'VIGENTE', clasesUsadas: 4 },
            { mes: DICIEMBRE_CIERRE, estado: 'VIGENTE' },
          ],
        });
        const [noviembreId, diciembreId] = alumno.matriculaIds as [string, string];
        const cookie = en(ctx, esc, DIA_1_A_LAS_8).secretaria;
        const cierre = async (): Promise<Respuesta> => {
          await ejecutarCierre(ctx, DIA_1_A_LAS_8);
          return { status: 200, texto: '', body: null };
        };
        const cambio = () => cambiarNivelConHorario(ctx, cookie, alumno.alumnoId, diciembreId, delIntermedio(esc));

        const resultados = await cruce(
          retencionDe(retencion, alumno.alumnoId),
          cierrePrimero ? [cierre, cambio] : [cambio, cierre],
        );

        const delCambio = resultados[cierrePrimero ? 1 : 0] as Respuesta;
        expect(delCambio.status, delCambio.texto).toBe(200);
        expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
        expect(await clasesDeLaMatricula(A(), diciembreId)).toEqual(ordenados(delIntermedio(esc)));
        expect(await estadoDeLaMatricula(A(), alumno.alumnoId, NOVIEMBRE_CIERRE)).toBe('FINALIZADA');
        expect(await estadoDeLaMatricula(A(), alumno.alumnoId, DICIEMBRE_CIERRE)).toBe('VIGENTE');
        expect(await estadoDelAlumno(A(), alumno.alumnoId)).toBe('ALUMNO_ACTIVO');
        expect(await clasesDeLaMatricula(A(), noviembreId), 'la matrícula de noviembre no cambia').toEqual(
          ordenados(delBasico(esc)),
        );
      });
    });
  });

  describe('dos cambios con las clases cruzadas (un alumno sube y otro baja de nivel)', () => {
    it.each([
      ['llega primero el que baja a BASICO', true],
      ['llega primero el que sube a INTERMEDIO', false],
    ])(
      'con la clase de menor id retenida y %s, los dos terminan sin 40P01 y con 200: cada uno queda en la clase del otro y la ocupación de cada clase sigue en 1',
      async (_nombre, primeroBaja) => {
        const { plan: planSabados, clase: sabado18 } = await crearPlanYClaseSabado(esc.e);
        expect(planSabados.id).toBeTruthy();
        const cookies = en(ctx, esc, VIERNES_27);
        const baja = await crearAlumnoDeHorario(ctx, esc, {
          nivel: 'INTERMEDIO',
          plan: esc.planUnDia,
          claseIds: [esc.interSabado17.id],
        });
        const sube = await crearAlumnoDeHorario(ctx, esc, { plan: esc.planUnDia, claseIds: [sabado18.id] });
        const deBaja = () =>
          cambiarNivelConHorario(ctx, cookies.secretaria, baja.alumnoId, baja.matriculaId, [sabado18.id], {
            nivelActual: 'INTERMEDIO',
            nivel: 'BASICO',
          });
        const deSube = () =>
          cambiarNivelConHorario(ctx, cookies.admin, sube.alumnoId, sube.matriculaId, [esc.interSabado17.id]);
        const [menor] = ordenados([esc.interSabado17.id, sabado18.id]) as [string, string];

        const resultados = await cruce(retenerClases([menor], A()), primeroBaja ? [deBaja, deSube] : [deSube, deBaja]);

        for (const respuesta of resultados) expect(respuesta.status, respuesta.texto).toBe(200);
        expect(await clasesDeLaMatricula(A(), baja.matriculaId)).toEqual([sabado18.id]);
        expect(await clasesDeLaMatricula(A(), sube.matriculaId)).toEqual([esc.interSabado17.id]);
        expect(await nivelDelAlumno(A(), baja.alumnoId)).toBe('BASICO');
        expect(await nivelDelAlumno(A(), sube.alumnoId)).toBe('INTERMEDIO');
        expect(await ocupacionDeClase(A(), sabado18.id, NOVIEMBRE_CIERRE, VIERNES_27)).toBe(1);
        expect(await ocupacionDeClase(A(), esc.interSabado17.id, NOVIEMBRE_CIERRE, VIERNES_27)).toBe(1);
      },
    );
  });

  describe('bloquearActorVigente es la primera sentencia (el 401 gana a cualquier 200, 404 o 409)', () => {
    it.each(['desactivar', 'solo-version'] as const)(
      'si el actor deja de ser vigente (%s) mientras el cambio espera su fila, responde 401 NO_AUTENTICADO y no escribe ni audita',
      async (cambio) => {
        const alumno = await crearAlumnoDeHorario(ctx, esc);
        const x = await crearUsuarioDePrueba({ academiaId: A(), rol: 'SECRETARIA', clave: CLAVE_COMUN });
        const cookieX = cookieDeUsuario(x, VIERNES_27);
        en(ctx, esc, VIERNES_27);

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: A(),
          actorId: x.id,
          cambio,
          liberar: 'COMMIT',
          enviar: () => cambiarNivelConHorario(ctx, cookieX, alumno.alumnoId, alumno.matriculaId, delIntermedio(esc)),
        });

        expect(esperoElBloqueo, 'el cambio debía quedar esperando la fila del actor (bloquearActorVigente)').toBe(true);
        expect(resumen(resultado), resultado.texto).toEqual([401, 'NO_AUTENTICADO']);
        expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('BASICO');
        expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(ordenados(delBasico(esc)));
        expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toEqual([]);
        expect(await leerAuditoriaDeAcademia(A(), ACCION_HORARIO)).toEqual([]);
      },
    );

    it('(control) si la prueba solo bloquea la fila del actor y hace ROLLBACK, el cambio espera y responde lo suyo (200)', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const x = await crearUsuarioDePrueba({ academiaId: A(), rol: 'SECRETARIA', clave: CLAVE_COMUN });
      const cookieX = cookieDeUsuario(x, VIERNES_27);
      en(ctx, esc, VIERNES_27);

      const { resultado, esperoElBloqueo } = await conFilaRetenida({
        academiaId: A(),
        actorId: x.id,
        cambio: 'bloquear-sin-cambiar',
        liberar: 'ROLLBACK',
        enviar: () => cambiarNivelConHorario(ctx, cookieX, alumno.alumnoId, alumno.matriculaId, delIntermedio(esc)),
      });

      expect(esperoElBloqueo).toBe(true);
      expect(resultado.status, resultado.texto).toBe(200);
    });
  });
});
