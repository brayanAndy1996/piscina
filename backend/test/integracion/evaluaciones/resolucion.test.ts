// spec: 013-evaluaciones-nivel (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_012,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  crearRecomendacionPendiente,
  cuerpoRechazo,
  detallesDe,
  exigirFuncionalidadDe013,
  fijarNivelDelAlumno,
  leerSolicitudes,
  nivelDelAlumno,
  rutaAprobar,
  rutaRechazar,
  soloTablas,
} from '../../utilidades/escenario-evaluaciones';
import { codigoDe, grabarSentencias, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { IP_RE } from '../../utilidades/inscripciones';
import { crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 17 (crítico, HU-21, RNF-06, DR-10): `POST /api/cambios-de-nivel/{id}/aprobacion` (sin cuerpo o `{}`; otra clave, 400), en una transacción: `bloquearActorVigente` → la recomendación sin bloqueo (404 si no) → la fila del alumno con `FOR UPDATE` → la recomendación con `FOR UPDATE` → «ahora» → comprobaciones → escrituras. Si está
// `PENDIENTE` y `alumnos.nivel` es su `nivel_actual`: pasa `alumnos.nivel` a `nivel_propuesto`, la recomendación a `APROBADA` con `resuelta_por` (el actor) y `resuelta_en` («ahora»), y escribe una sola entrada `NIVEL_CAMBIADO` (entidad `alumno`, `entidadId`, actor `USUARIO`, IP, `datosAntes: { nivel }`, `datosDespues: { nivel, solicitudId }`, sin DNI ni nombres). Responde 200 con
// `{ recomendacion, alumno: { id, nivel } }`. Si el nivel del alumno ya no es el `nivel_actual`: 409 `NIVEL_DESACTUALIZADO`, sin escribir. Un alumno `INACTIVO`: 409 `ALUMNO_INACTIVO`. No toca matrículas, `matricula_clases`, clases, cupos, asistencias, pagos ni la caja, y no llama a `bloquearClasesParaCupo`.
// Criterio 18 (crítico, HU-21, RNF-06): `POST /api/cambios-de-nivel/{id}/rechazo` con `rechazarCambioNivelSchema` (estricto: `motivo` de 3 a 200 caracteres con 3 visibles), con el mismo orden de bloqueos: si está `PENDIENTE`, pasa a `RECHAZADA` con `resuelta_por`, `resuelta_en` y `motivo_rechazo`, y escribe una sola entrada `CAMBIO_NIVEL_RECHAZADO` (entidad `solicitud_cambio_nivel`, `motivo`,
// `datosAntes: { estado: 'PENDIENTE' }`, `datosDespues: { estado: 'RECHAZADA' }`). `alumnos.nivel` no cambia. Responde 200 con `{ recomendacion }`.
// Criterio 19 (crítico, RNF-06, D-07), la parte secuencial: una recomendación que no está `PENDIENTE` responde 409 `SOLICITUD_YA_RESUELTA` con `detalles.estado`, sin escribir ni auditar: aprobar dos veces, aprobar una rechazada, rechazar una aprobada. Un `{id}` que no es UUID, que no existe o de otra academia: 404 `NO_ENCONTRADO`. Las carreras están en `resolucion-concurrencia.test.ts`.
// Lecturas estrictas elegidas: «sin DNI ni nombres» es que la entrada de auditoría serializada no contiene el DNI, los nombres ni los apellidos del alumno ni del actor; «no toca matrículas, clases, cupos, asistencias, pagos ni la caja» es que el contenido de esas tablas (y de `planes` y `evaluaciones`) es idéntico antes y después, y que ninguna sentencia de la petición bloquea ni escribe `clases`, `matriculas` ni `matricula_clases`
// (`bloquearClasesParaCupo` hace `SELECT … FOR UPDATE` sobre `clases`); «sin escribir» es la instantánea de todas las tablas de A y de B; la resolución la hace la secretaria y, aparte, el administrador (los dos quedan como `resuelta_por`); `resuelta_en` es el instante de `RELOJ` (15/11/2026 a las 10:00 de Lima); el 404 de `{id}` de otra academia es el mismo código `NO_ENCONTRADO`; el motivo del rechazo de 3 y de 200 caracteres se acepta.

const NO_TOCA = [
  'matriculas',
  'matricula_horarios',
  'clases',
  'asistencias',
  'inasistencias',
  'pagos',
  'movimientos_caja',
  'cajas',
  'cierres_caja',
  'planes',
  'evaluaciones',
  'usuarios',
  'apoderados',
  'fichas_medicas',
  'consentimientos',
  'solicitudes_inscripcion',
];

describe('aprobar y rechazar un cambio de nivel (criterios 17, 18 y 19)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    await exigirFuncionalidadDe013(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  const aprobar = (solicitudId: string, cookie: string = sesiones.secretaria, cuerpo?: unknown) =>
    pedirCrudo(ctx.app, 'POST', rutaAprobar(solicitudId), { cookie, cuerpo });
  /** Sin tercer argumento manda un motivo válido; con un tercer argumento (también `undefined`) manda exactamente ese cuerpo, y con `undefined` no manda ninguno. */
  const rechazar = (solicitudId: string, cookie: string = sesiones.secretaria, ...resto: [cuerpo?: unknown]) =>
    pedirCrudo(ctx.app, 'POST', rutaRechazar(solicitudId), {
      cookie,
      cuerpo: resto.length === 0 ? cuerpoRechazo() : resto[0],
    });
  const auditoriaDeNivel = async () => [
    ...(await leerAuditoriaDeAcademia(A(), 'NIVEL_CAMBIADO')),
    ...(await leerAuditoriaDeAcademia(A(), 'CAMBIO_NIVEL_RECHAZADO')),
  ];

  /** Un alumno de E1 (nivel `AVANZADO`) con una recomendación pendiente de E1 a `INTERMEDIO`. */
  async function conPendiente(
    opciones: { nivel?: string; estadoDelAlumno?: 'INACTIVO' | 'ALUMNO_ACTIVO' } = {},
  ): Promise<{ alumno: AlumnoDeAsistencia; solicitudId: string }> {
    const alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      nombres: 'Ana',
      apellidos: 'ResolucionZq',
      ...opciones,
    });
    const solicitudId = await crearRecomendacionPendiente(
      A(),
      { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id },
      { nivel_actual: opciones.nivel ?? 'AVANZADO' },
    );
    return { alumno, solicitudId };
  }

  describe('criterio 17: aprobar', () => {
    it.each([
      ['la secretaria', 'secretaria'],
      ['el administrador', 'admin'],
    ] as const)(
      '%s aprueba: 200 con la recomendación APROBADA y el alumno con su nivel nuevo; el nivel, la recomendación y la auditoría quedan escritos',
      async (_nombre, rol) => {
        const { alumno, solicitudId } = await conPendiente();
        const actor = rol === 'admin' ? esc.e.adminA : esc.e.secretariaA;
        const sinAuditoria = await auditoriaDeNivel();

        const respuesta = await aprobar(solicitudId, sesiones[rol]);

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
        expect(respuesta.body?.['recomendacion']).toMatchObject({
          estado: 'APROBADA',
          nivelActual: 'AVANZADO',
          nivelPropuesto: 'INTERMEDIO',
        });
        expect(respuesta.body?.['alumno']).toEqual({ id: alumno.alumnoId, nivel: 'INTERMEDIO' });
        expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
        const fila = (await leerSolicitudes(A())).find((una) => una.id === solicitudId);
        expect(fila).toMatchObject({
          estado: 'APROBADA',
          resuelta_por: actor.id,
          motivo_rechazo: null,
          nivel_actual: 'AVANZADO',
          nivel_propuesto: 'INTERMEDIO',
        });
        expect(fila?.resuelta_en?.toISOString(), 'resuelta_en es «ahora»').toBe(AHORA_012.toISOString());
        const nuevas = (await auditoriaDeNivel()).filter((una) => !sinAuditoria.some((previa) => previa.id === una.id));
        expect(nuevas, 'una sola entrada de auditoría').toHaveLength(1);
        expect(nuevas[0]).toMatchObject({
          accion: 'NIVEL_CAMBIADO',
          entidad: 'alumno',
          entidad_id: alumno.alumnoId,
          actor_tipo: 'USUARIO',
          actor_id: actor.id,
        });
        expect(nuevas[0]?.datos_antes, 'datosAntes: solo el nivel').toEqual({ nivel: 'AVANZADO' });
        expect(nuevas[0]?.datos_despues, 'datosDespues: el nivel y la recomendación').toEqual({
          nivel: 'INTERMEDIO',
          solicitudId,
        });
        expect(nuevas[0]?.ip, 'la IP de quien aprobó').toMatch(IP_RE);
        const serializada = JSON.stringify(nuevas[0]);
        for (const dato of [alumno.dni, 'Ana', 'ResolucionZq', actor.dni, actor.nombres, actor.apellidos]) {
          expect(serializada, `la auditoría no lleva ${dato}`).not.toContain(dato);
        }
      },
    );

    it('sin cuerpo y con {} se aprueba igual; con otra clave responde 400 SOLICITUD_INVALIDA y no escribe', async () => {
      const sinCuerpo = await conPendiente();
      const conVacio = await conPendiente();
      const conClaveDeMas = await conPendiente();
      const antes = await instantanea();

      const rechazada = await aprobar(conClaveDeMas.solicitudId, sesiones.secretaria, { nivel: 'AVANZADO' });
      expect([rechazada.status, codigoDe(rechazada)], rechazada.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect(await instantanea(), 'el 400 no escribe').toEqual(antes);

      expect((await aprobar(sinCuerpo.solicitudId)).status, 'sin cuerpo').toBe(200);
      expect((await aprobar(conVacio.solicitudId, sesiones.secretaria, {})).status, 'con {}').toBe(200);
      expect(await nivelDelAlumno(A(), sinCuerpo.alumno.alumnoId)).toBe('INTERMEDIO');
      expect(await nivelDelAlumno(A(), conVacio.alumno.alumnoId)).toBe('INTERMEDIO');
      expect(await nivelDelAlumno(A(), conClaveDeMas.alumno.alumnoId)).toBe('AVANZADO');
    });

    it('no toca matrículas, matricula_horarios, clases, asistencias, pagos ni la caja (el contenido de esas tablas es idéntico) y no bloquea ni escribe clases ni matrículas', async () => {
      const { solicitudId } = await conPendiente();
      const antes = soloTablas(await instantanea(), NO_TOCA);

      const { resultado, sentencias } = await grabarSentencias(() => aprobar(solicitudId));

      expect(resultado.status, resultado.texto.slice(0, 300)).toBe(200);
      expect(soloTablas(await instantanea(), NO_TOCA)).toEqual(antes);
      const tocanClases = /\b(clases|matriculas|matricula_horarios|horarios_con_clase)\b/i;
      const bloqueo = /\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b/i;
      const escritura = /^(insert|update|delete|truncate|merge)\b/i;
      expect(
        sentencias.filter((sentencia) => tocanClases.test(sentencia) && bloqueo.test(sentencia)),
        'no llama a bloquearClasesParaCupo ni bloquea matrículas',
      ).toEqual([]);
      expect(
        sentencias.filter((sentencia) => escritura.test(sentencia) && tocanClases.test(sentencia)),
        'no escribe clases ni matrículas',
      ).toEqual([]);
    });

    it('si el nivel del alumno ya no es el nivel_actual de la recomendación: 409 NIVEL_DESACTUALIZADO, sin escribir ni auditar', async () => {
      const { alumno, solicitudId } = await conPendiente();
      await fijarNivelDelAlumno(A(), alumno.alumnoId, 'BASICO');
      const antes = await instantanea();

      const respuesta = await aprobar(solicitudId);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        409,
        'NIVEL_DESACTUALIZADO',
      ]);
      expect(await instantanea()).toEqual(antes);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('BASICO');
    });

    it('un alumno INACTIVO: 409 ALUMNO_INACTIVO al aprobar, sin escribir ni auditar; la recomendación sí se puede rechazar', async () => {
      const { alumno, solicitudId } = await conPendiente({ estadoDelAlumno: 'INACTIVO' });
      const antes = await instantanea();

      const respuesta = await aprobar(solicitudId);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'ALUMNO_INACTIVO']);
      expect(await instantanea()).toEqual(antes);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('AVANZADO');
      expect((await rechazar(solicitudId)).status, 'rechazarla sí se puede').toBe(200);
    });
  });

  describe('criterio 18: rechazar', () => {
    it.each([
      ['la secretaria', 'secretaria'],
      ['el administrador', 'admin'],
    ] as const)(
      '%s rechaza: 200 con la recomendación RECHAZADA; el nivel no cambia; la fila y la auditoría quedan escritas',
      async (_nombre, rol) => {
        const { alumno, solicitudId } = await conPendiente();
        const actor = rol === 'admin' ? esc.e.adminA : esc.e.secretariaA;
        const sinAuditoria = await auditoriaDeNivel();

        const respuesta = await rechazar(
          solicitudId,
          sesiones[rol],
          cuerpoRechazo({ motivo: 'Todavía no domina la respiración' }),
        );

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
        expect(respuesta.body?.['recomendacion']).toMatchObject({
          estado: 'RECHAZADA',
          motivoRechazo: 'Todavía no domina la respiración',
        });
        expect(await nivelDelAlumno(A(), alumno.alumnoId), 'el nivel no cambia').toBe('AVANZADO');
        const fila = (await leerSolicitudes(A())).find((una) => una.id === solicitudId);
        expect(fila).toMatchObject({
          estado: 'RECHAZADA',
          resuelta_por: actor.id,
          motivo_rechazo: 'Todavía no domina la respiración',
        });
        expect(fila?.resuelta_en?.toISOString()).toBe(AHORA_012.toISOString());
        const nuevas = (await auditoriaDeNivel()).filter((una) => !sinAuditoria.some((previa) => previa.id === una.id));
        expect(nuevas, 'una sola entrada de auditoría').toHaveLength(1);
        expect(nuevas[0]).toMatchObject({
          accion: 'CAMBIO_NIVEL_RECHAZADO',
          entidad: 'solicitud_cambio_nivel',
          actor_tipo: 'USUARIO',
          actor_id: actor.id,
          motivo: 'Todavía no domina la respiración',
        });
        expect(nuevas[0]?.datos_antes).toEqual({ estado: 'PENDIENTE' });
        expect(nuevas[0]?.datos_despues).toEqual({ estado: 'RECHAZADA' });
        expect(nuevas[0]?.ip).toMatch(IP_RE);
        const serializada = JSON.stringify(nuevas[0]);
        for (const dato of [alumno.dni, 'ResolucionZq', actor.dni]) {
          expect(serializada, `la auditoría no lleva ${dato}`).not.toContain(dato);
        }
      },
    );

    it('no toca matrículas, clases, asistencias, pagos ni la caja (contenido idéntico) y deja intactos los niveles de todos los alumnos', async () => {
      const { solicitudId } = await conPendiente();
      const antes = await instantanea();

      expect((await rechazar(solicitudId)).status).toBe(200);

      const despues = await instantanea();
      expect(soloTablas(despues, NO_TOCA)).toEqual(soloTablas(antes, NO_TOCA));
      expect(despues['alumnos'], 'ni una fila de alumnos cambió').toEqual(antes['alumnos']);
    });

    it.each([
      ['sin cuerpo', undefined],
      ['con {}', {}],
      ['con un motivo vacío', { motivo: '' }],
      ['con un motivo de 2 caracteres', { motivo: 'ab' }],
      ['con un motivo de 2 caracteres visibles', { motivo: '  ab  ' }],
      ['con un motivo de 201 caracteres', { motivo: 'a'.repeat(201) }],
      ['con una clave de más', { ...cuerpoRechazo(), otraClave: 1 }],
      ['con el estado en el cuerpo', { ...cuerpoRechazo(), estado: 'APROBADA' }],
    ])('%s: 400 SOLICITUD_INVALIDA y no escribe', async (_nombre, cuerpo) => {
      const { solicitudId } = await conPendiente();
      const antes = await instantanea();

      const respuesta = await rechazar(solicitudId, sesiones.secretaria, cuerpo);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect(await instantanea()).toEqual(antes);
    });

    it.each([
      ['de 3 caracteres', 'nop'],
      ['de 200 caracteres', 'a'.repeat(200)],
    ])('un motivo %s se acepta', async (_nombre, motivo) => {
      const { solicitudId } = await conPendiente();

      const respuesta = await rechazar(solicitudId, sesiones.secretaria, cuerpoRechazo({ motivo }));

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect((await leerSolicitudes(A())).find((una) => una.id === solicitudId)?.motivo_rechazo).toBe(motivo);
    });
  });

  describe('criterio 19: una sola vez', () => {
    /** La resolución repetida responde 409 `SOLICITUD_YA_RESUELTA` con el estado en que quedó, sin escribir ni auditar. */
    async function yaResuelta(
      solicitudId: string,
      segundo: () => ReturnType<typeof aprobar>,
      estado: 'APROBADA' | 'RECHAZADA',
      alumnoId: string,
      nivelEsperado: string,
    ): Promise<void> {
      const antes = await instantanea();
      const auditoriaAntes = await auditoriaDeNivel();

      const respuesta = await segundo();

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        409,
        'SOLICITUD_YA_RESUELTA',
      ]);
      expect(detallesDe(respuesta)?.['estado']).toBe(estado);
      expect(await instantanea(), 'no escribe nada').toEqual(antes);
      expect(await auditoriaDeNivel(), 'no audita').toEqual(auditoriaAntes);
      expect(auditoriaAntes, 'la primera resolución dejó una sola entrada').toHaveLength(1);
      expect(await nivelDelAlumno(A(), alumnoId), 'el nivel no se mueve de nuevo').toBe(nivelEsperado);
      expect((await leerSolicitudes(A())).find((una) => una.id === solicitudId)?.estado).toBe(estado);
    }

    it('aprobar dos veces: la segunda responde 409 SOLICITUD_YA_RESUELTA con estado APROBADA, sin escribir ni auditar', async () => {
      const { alumno, solicitudId } = await conPendiente();
      expect((await aprobar(solicitudId)).status, 'la primera').toBe(200);

      await yaResuelta(
        solicitudId,
        () => aprobar(solicitudId, sesiones.admin),
        'APROBADA',
        alumno.alumnoId,
        'INTERMEDIO',
      );
    });

    it('aprobar una rechazada: 409 SOLICITUD_YA_RESUELTA con estado RECHAZADA, y el nivel no cambia', async () => {
      const { alumno, solicitudId } = await conPendiente();
      expect((await rechazar(solicitudId)).status, 'el rechazo').toBe(200);

      await yaResuelta(solicitudId, () => aprobar(solicitudId), 'RECHAZADA', alumno.alumnoId, 'AVANZADO');
    });

    it('rechazar una aprobada: 409 SOLICITUD_YA_RESUELTA con estado APROBADA, y el nivel se queda en el aprobado', async () => {
      const { alumno, solicitudId } = await conPendiente();
      expect((await aprobar(solicitudId)).status, 'la aprobación').toBe(200);

      await yaResuelta(solicitudId, () => rechazar(solicitudId), 'APROBADA', alumno.alumnoId, 'INTERMEDIO');
    });

    it('rechazar dos veces: la segunda responde 409 SOLICITUD_YA_RESUELTA con estado RECHAZADA', async () => {
      const { alumno, solicitudId } = await conPendiente();
      expect((await rechazar(solicitudId)).status, 'el primer rechazo').toBe(200);

      await yaResuelta(
        solicitudId,
        () => rechazar(solicitudId, sesiones.admin),
        'RECHAZADA',
        alumno.alumnoId,
        'AVANZADO',
      );
    });

    it('un {id} que no es UUID, que no existe o que es de otra academia responde 404 NO_ENCONTRADO y no escribe', async () => {
      const deB = await crearAlumnoDe012(esc, { claseIds: [esc.e.lunesB.id], academia: 'B' });
      const entrenadoraDeB = await crearUsuarioDePrueba({ academiaId: esc.e.B.id, rol: 'ENTRENADOR' });
      const solicitudDeB = await crearRecomendacionPendiente(esc.e.B.id, {
        alumnoId: deB.alumnoId,
        entrenadorId: entrenadoraDeB.id,
      });
      const antes = await instantanea();

      for (const id of ['no-es-un-uuid', randomUUID(), solicitudDeB]) {
        for (const respuesta of [await aprobar(id), await rechazar(id)]) {
          expect([respuesta.status, codigoDe(respuesta)], `${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
      }

      expect(await instantanea()).toEqual(antes);
    });
  });
});
