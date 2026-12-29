// spec: 018-clases-recuperables (pruebas protegidas)
// Actualizada por la 045a (spec 045-clases-extra, criterio 22 f y «Pruebas protegidas existentes que cambian»: 018b, criterio 25 y DR-9; D-43 punto 15, aprobada por Bryan el 26/12/2026): `ALUMNO_CON_SESION_ESE_DIA` pasa a `ALUMNO_CON_SESION_A_ESA_HORA` y solo rechaza a la misma hora; a otra hora del mismo día se agenda. Se conservan el orden de los rechazos y lo demás.
// A4 aprobado por Bryan el 06/12/2026 (solo montaje: lo que se esperaba no cambia).
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 29; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo; el cupo se siembra en la hora.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { desactivarClase, en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { LUNES_7_DIC, sembrarCierre } from '../../utilidades/escenario-cierres';
import {
  AHORA_AGENDA,
  agendadaDe,
  agendarApi,
  agendadasDe,
  CLAVES_DE_LA_AGENDADA,
  codigoDe,
  crearAlumnoDeAgenda,
  cuerpoAgendar,
  DICIEMBRE,
  detallesDe,
  instantaneaSinAgenda,
  instantaneaTotal,
  LUNES_14_DIC,
  LUNES_21_DIC,
  leerAgendadas,
  prepararEscenarioDe018b,
  resumen,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import {
  type OpcionesDeAlumnoDeRecuperables,
  type OpcionesDeHabilitacion,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import { crearClaseDePrueba, crearEntrenadorDePrueba, type ClaseDePrueba } from '../../utilidades/planes-clases';
import { llenarClase, type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 25 (crítico, HU-36, RN-24, DR-6 a DR-9): `POST /api/clases-recuperables/{id}/recuperaciones` con `agendarRecuperacionSchema` (`{ claseId, fecha, claveIdempotencia }`, estricto) responde 201 con `{ recuperacionAgendada }` (claves `id`, `fecha`, `horaInicio`, `horaFin`, `nivel` y `estadoVisible`). En una transacción: actor vigente → consultivo de cierres → la habilitación sin bloquear (404) → el alumno con `FOR UPDATE` → la clave (misma clave y mismo pedido, 200; otro, 409 `CLAVE_YA_USADA`) → la habilitación
// con `FOR UPDATE` → las clases para el cupo (404 si no la devuelve) → «ahora» → en este orden: `ALUMNO_INACTIVO`; `RECUPERABLE_NO_DISPONIBLE` con `detalles.motivo` `ANULADA`, `VENCIDA`, `SIN_DISPONIBLES` o `FECHA_LIMITE`; `HORARIO_NO_PERMITIDO` con `detalles.motivo` `PASADO`, `DIA_DE_LA_SEMANA` o `CLASE_INACTIVA`; `NIVEL_DISTINTO`; `HORARIO_CERRADO` con `detalles.cierre`; `ALUMNO_CON_SESION_A_ESA_HORA` (045a: antes `ALUMNO_CON_SESION_ESE_DIA`, ahora por hora) con `detalles.sesion` (`{ tipo, horaInicio, horaFin }`); `SIN_CUPO` con
// `detalles.horas` (criterio 21); inserta `AGENDADA`. No exige mensualidad vigente (DR-8) ni las reglas de días y franjas del plan (DR-6). No toca matrículas, asistencias, pagos ni caja. Un 23505 del único de agendadas (045a: alumno, clase y fecha) responde `ALUMNO_CON_SESION_A_ESA_HORA`.
// Lecturas estrictas elegidas: (1) el «ahora» es el miércoles 9/12/2026 a las 10:00 de Lima (M−1 es noviembre) y las agendas son del lunes 14/12 y del martes 15/12; el alumno tiene su matrícula de origen de noviembre `FINALIZADA` (4 no usadas) y una habilitación de 2 clases hasta el 31/12/2026, sin matrícula de diciembre; (2) los valores de `detalles.sesion.tipo` son los de las sesiones del plan: `NORMAL`, `RECUPERACION` (de un cierre) y `AGENDADA`; (3) `detalles.cierre` y `detalles.sesion`
// solo se comprueban por su presencia y, la sesión, por sus horas `HH:MM`; (4) cada rechazo no escribe nada en ninguna tabla ni audita; (5) el orden se prueba con parejas de condiciones que se cumplen a la vez, y gana la que va antes en la lista; (6) `SIN_DISPONIBLES` se prueba con una habilitación de 1 clase y una agendada pendiente en otra fecha; `FECHA_LIMITE`, con la fecha límite 15/12 y la fecha 21/12; (7) `PASADO` con la clase del miércoles de las 10:00 y la fecha de hoy (el inicio no es posterior a «ahora»).

const AHORA = AHORA_AGENDA;
const MARTES_15 = '2026-12-15';
const MIERCOLES_9 = '2026-12-09';
const SABADO_12 = '2026-12-12';

describe('agendar una recuperación (criterio 25)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    cookies = en(ctx, esc, AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  async function alumno(
    delAlumno: OpcionesDeAlumnoDeRecuperables = {},
    laHabilitacion: Partial<Omit<OpcionesDeHabilitacion, 'alumnoId' | 'matriculaOrigenId'>> = {},
  ) {
    const a = await sembrarAlumnoDeRecuperables(esc, delAlumno);
    const h = await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: a.matriculaId,
      fechaLimite: '2026-12-31',
      ...laHabilitacion,
    });
    return { a, h };
  }
  const agendar = (
    habilitacionId: string,
    claseId: string,
    fecha: string,
    sobre: Objeto = {},
    cookie = cookies.secretaria,
  ) => agendarApi(ctx, cookie, habilitacionId, cuerpoAgendar(claseId, fecha, sobre));
  /** Una clase de ese nivel (BASICO por defecto) a esa hora y ese día de la semana, de un entrenador nuevo: el escenario ya le da al de A una clase a esas horas (un entrenador no da dos clases activas en el mismo bloque). */
  const clase = async (dia: number, hora: string, nivel = 'BASICO'): Promise<ClaseDePrueba> =>
    crearClaseDePrueba(
      A(),
      (await crearEntrenadorDePrueba(A())).id,
      {
        nivel,
        dia_semana: dia,
        hora_inicio: hora,
      },
      { cupo: 20 },
    );
  /** La respuesta es el rechazo esperado y no cambió nada en ninguna tabla. */
  async function rechazo(llamada: () => Promise<RespuestaApi>, codigo: string, motivo?: string): Promise<RespuestaApi> {
    const antes = await instantaneaTotal(esc);
    const respuesta = await llamada();
    expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, codigo]);
    if (motivo !== undefined) expect(detallesDe(respuesta)['motivo']).toBe(motivo);
    expect(await instantaneaTotal(esc), 'un rechazo no escribe ni audita').toBe(antes);
    return respuesta;
  }

  describe('la agenda feliz', () => {
    it('201 con la agendada: claves id, fecha, horaInicio, horaFin, nivel y estadoVisible PENDIENTE; la fila es AGENDADA sin asistencia, con la secretaria y la clave; no toca matrículas, asistencias, pagos ni caja', async () => {
      const { a, h } = await alumno();
      const cuerpo = cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC);
      const antes = await instantaneaSinAgenda(esc);

      const respuesta = await agendarApi(ctx, cookies.secretaria, h.id, cuerpo);

      const agendada = agendadaDe(respuesta);
      expect(Object.keys(agendada).sort()).toEqual(CLAVES_DE_LA_AGENDADA);
      expect(agendada).toMatchObject({
        fecha: LUNES_14_DIC,
        nivel: 'BASICO',
        estadoVisible: 'PENDIENTE',
      });
      expect(agendada.horaInicio).toMatch(/^19:00(:00)?$/);
      expect(agendada.horaFin).toMatch(/^20:00(:00)?$/);
      const filas = await agendadasDe(A(), a.alumnoId);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        id: agendada.id,
        clase_recuperable_id: h.id,
        clase_id: esc.lunes19.id,
        fecha: LUNES_14_DIC,
        estado: 'AGENDADA',
        asistencia_id: null,
        agendada_por: esc.e.secretariaA.id,
        clave_idempotencia: cuerpo['claveIdempotencia'],
        cancelada_por: null,
        cancelada_en: null,
      });
      expect(filas[0]?.agendada_en.toISOString()).toBe(AHORA.toISOString());
      expect(await instantaneaSinAgenda(esc), 'no toca matrículas, asistencias, pagos ni caja').toBe(antes);
    });

    it('el administrador también agenda (201)', async () => {
      const { h } = await alumno();

      const respuesta = await agendarApi(ctx, cookies.admin, h.id, cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC));

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('no exige mensualidad vigente: un alumno ALUMNO_VENCIDO sin matrícula de diciembre agenda (201), y también el último día de la fecha límite', async () => {
      const { h } = await alumno({}, { fechaLimite: LUNES_14_DIC });

      const respuesta = await agendar(h.id, esc.lunes19.id, LUNES_14_DIC);

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('no aplica las reglas de días y franjas del plan: el alumno de un plan de martes agenda un lunes', async () => {
      const { h } = await alumno();

      const respuesta = await agendar(h.id, esc.lunes19.id, LUNES_14_DIC);

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('dos agendadas en días distintos de la misma habilitación de 2 clases entran (201 y 201) y apartan las dos unidades', async () => {
      const { h, a } = await alumno();

      const lunes = await agendar(h.id, esc.lunes19.id, LUNES_14_DIC);
      const martes = await agendar(h.id, esc.martes08.id, MARTES_15);

      expect([lunes.status, martes.status]).toEqual([201, 201]);
      expect(await agendadasDe(A(), a.alumnoId)).toHaveLength(2);
    });
  });

  describe('claves de idempotencia', () => {
    it('la misma clave y el mismo pedido responde 200 con la misma agendada y no escribe otra fila ni audita otra vez', async () => {
      const { a, h } = await alumno();
      const cuerpo = cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC);
      const primera = await agendarApi(ctx, cookies.secretaria, h.id, { ...cuerpo });
      const antes = await instantaneaTotal(esc);

      const segunda = await agendarApi(ctx, cookies.secretaria, h.id, { ...cuerpo });

      expect(agendadaDe(segunda, 200)).toEqual(agendadaDe(primera));
      expect(await agendadasDe(A(), a.alumnoId)).toHaveLength(1);
      expect(await instantaneaTotal(esc)).toBe(antes);
    });

    it('la misma clave con otra fecha responde 409 CLAVE_YA_USADA y no escribe', async () => {
      const { h } = await alumno();
      const cuerpo = cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC);
      await agendarApi(ctx, cookies.secretaria, h.id, { ...cuerpo });
      const antes = await instantaneaTotal(esc);

      const respuesta = await agendarApi(ctx, cookies.secretaria, h.id, { ...cuerpo, fecha: LUNES_21_DIC });

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await instantaneaTotal(esc)).toBe(antes);
    });

    it('la misma clave con otra clase responde 409 CLAVE_YA_USADA y no escribe', async () => {
      const { h } = await alumno();
      const cuerpo = cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC);
      await agendarApi(ctx, cookies.secretaria, h.id, { ...cuerpo });
      const antes = await instantaneaTotal(esc);

      const respuesta = await agendarApi(ctx, cookies.secretaria, h.id, { ...cuerpo, claseId: esc.martes08.id });

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await instantaneaTotal(esc)).toBe(antes);
    });

    it('la clave se decide antes que los 409 de negocio: repetir una agenda ya hecha con la misma clave responde 200 aunque la habilitación ya no tenga disponibles', async () => {
      const { h } = await alumno({}, { cantidad: 1 });
      const cuerpo = cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC);
      await agendarApi(ctx, cookies.secretaria, h.id, { ...cuerpo });

      const repetida = await agendarApi(ctx, cookies.secretaria, h.id, { ...cuerpo });

      expect(repetida.status, repetida.texto).toBe(200);
    });
  });

  describe('el cuerpo', () => {
    it.each([
      ['sin claseId', { claseId: undefined }],
      ['sin fecha', { fecha: undefined }],
      ['sin claveIdempotencia', { claveIdempotencia: undefined }],
      ['una fecha con otro formato', { fecha: '14/12/2026' }],
      ['una fecha que no existe', { fecha: '2026-02-30' }],
      ['una clave que no es UUID', { claveIdempotencia: 'abc' }],
      ['un campo de más (academiaId)', { academiaId: randomUUID() }],
      ['un campo de más (alumnoId)', { alumnoId: randomUUID() }],
    ])('%s responde 400 SOLICITUD_INVALIDA y no escribe', async (_nombre, sobre) => {
      const { h } = await alumno();
      const antes = await instantaneaTotal(esc);

      const respuesta = await agendar(h.id, esc.lunes19.id, LUNES_14_DIC, sobre);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantaneaTotal(esc)).toBe(antes);
    });
  });

  describe('los 409 de negocio, cada uno con su código y sin escribir', () => {
    it('ALUMNO_INACTIVO: un alumno inactivo no agenda', async () => {
      const { h } = await alumno({ estado: 'INACTIVO' });

      await rechazo(() => agendar(h.id, esc.lunes19.id, LUNES_14_DIC), 'ALUMNO_INACTIVO');
    });

    describe('RECUPERABLE_NO_DISPONIBLE con su motivo', () => {
      it('ANULADA', async () => {
        const { h } = await alumno();
        await ejecutarComo(
          'propietario',
          `UPDATE clases_recuperables SET estado = 'ANULADA'::estado_clase_recuperable, anulado_por = $3::uuid, anulado_en = $4::timestamptz, motivo_anulacion = 'Se anuló para la prueba', actualizado_en = $4::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
          [A(), h.id, esc.e.adminA.id, enLima('2026-12-08', '10:00')],
          { academiaId: A() },
        );

        await rechazo(() => agendar(h.id, esc.lunes19.id, LUNES_14_DIC), 'RECUPERABLE_NO_DISPONIBLE', 'ANULADA');
      });

      it('VENCIDA: hoy es después de la fecha límite', async () => {
        const { h } = await alumno({}, { fechaLimite: '2026-12-08' });

        await rechazo(() => agendar(h.id, esc.lunes19.id, LUNES_14_DIC), 'RECUPERABLE_NO_DISPONIBLE', 'VENCIDA');
      });

      it('SIN_DISPONIBLES: la unidad ya está apartada por otra agendada', async () => {
        const { a, h } = await alumno({}, { cantidad: 1 });
        await sembrarAgendada(esc, {
          habilitacionId: h.id,
          alumnoId: a.alumnoId,
          claseId: esc.lunes19.id,
          fecha: LUNES_21_DIC,
        });

        await rechazo(() => agendar(h.id, esc.martes08.id, MARTES_15), 'RECUPERABLE_NO_DISPONIBLE', 'SIN_DISPONIBLES');
      });

      it('SIN_DISPONIBLES: todas las unidades usadas (habilitación AGOTADA)', async () => {
        const { h } = await alumno({}, { cantidad: 1, usadas: 1 });

        await rechazo(
          () => agendar(h.id, esc.lunes19.id, LUNES_14_DIC),
          'RECUPERABLE_NO_DISPONIBLE',
          'SIN_DISPONIBLES',
        );
      });

      it('FECHA_LIMITE: la fecha es posterior a la fecha límite (la del 21/12 con límite 15/12)', async () => {
        const { h } = await alumno({}, { fechaLimite: '2026-12-15' });

        await rechazo(() => agendar(h.id, esc.lunes19.id, LUNES_21_DIC), 'RECUPERABLE_NO_DISPONIBLE', 'FECHA_LIMITE');
      });

      it('una agendada CANCELADA no aparta: con una habilitación de 1 clase y su agendada cancelada se puede agendar otra (201)', async () => {
        const { a, h } = await alumno({}, { cantidad: 1 });
        await sembrarAgendada(esc, {
          habilitacionId: h.id,
          alumnoId: a.alumnoId,
          claseId: esc.lunes19.id,
          fecha: LUNES_21_DIC,
          estado: 'CANCELADA',
        });

        const respuesta = await agendar(h.id, esc.martes08.id, MARTES_15);

        expect(respuesta.status, respuesta.texto).toBe(201);
      });
    });

    describe('HORARIO_NO_PERMITIDO con su motivo', () => {
      it('PASADO: el inicio de la ocurrencia no es posterior a «ahora» (la clase de las 10:00 de hoy, a las 10:00)', async () => {
        const { h } = await alumno();

        await rechazo(() => agendar(h.id, esc.miercoles10.id, MIERCOLES_9), 'HORARIO_NO_PERMITIDO', 'PASADO');
      });

      it('PASADO: una fecha de ayer', async () => {
        const { h } = await alumno();
        const martes = await clase(2, '17:00');

        await rechazo(() => agendar(h.id, martes.id, '2026-12-08'), 'HORARIO_NO_PERMITIDO', 'PASADO');
      });

      it('DIA_DE_LA_SEMANA: la fecha no es del día de la clase', async () => {
        const { h } = await alumno();

        await rechazo(() => agendar(h.id, esc.lunes19.id, MARTES_15), 'HORARIO_NO_PERMITIDO', 'DIA_DE_LA_SEMANA');
      });

      it('CLASE_INACTIVA: la clase está desactivada', async () => {
        const { h } = await alumno();
        await desactivarClase(A(), esc.lunes19.id);

        await rechazo(() => agendar(h.id, esc.lunes19.id, LUNES_14_DIC), 'HORARIO_NO_PERMITIDO', 'CLASE_INACTIVA');
      });
    });

    it('NIVEL_DISTINTO: una clase que no es del nivel actual del alumno', async () => {
      const { h } = await alumno();
      const intermedia = await clase(1, '17:00', 'INTERMEDIO');

      await rechazo(() => agendar(h.id, intermedia.id, LUNES_14_DIC), 'NIVEL_DISTINTO');
    });

    it('HORARIO_CERRADO: una ocurrencia que se cruza con un cierre vigente responde 409 con detalles.cierre', async () => {
      const { h } = await alumno();
      await sembrarCierre(esc, { fecha: LUNES_14_DIC, horaInicio: '19:00', horaFin: '20:00' });

      const respuesta = await rechazo(() => agendar(h.id, esc.lunes19.id, LUNES_14_DIC), 'HORARIO_CERRADO');

      expect(detallesDe(respuesta)['cierre']).toBeTruthy();
    });

    it('HORARIO_CERRADO: la ocurrencia de un cierre anulado sí se puede agendar', async () => {
      const { h } = await alumno();
      await sembrarCierre(esc, { fecha: LUNES_14_DIC, horaInicio: '19:00', horaFin: '20:00', estado: 'ANULADO' });

      const respuesta = await agendar(h.id, esc.lunes19.id, LUNES_14_DIC);

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    describe('ALUMNO_CON_SESION_A_ESA_HORA con detalles.sesion { tipo, horaInicio, horaFin } (045a, criterio 22 f)', () => {
      const sesionDe = (respuesta: RespuestaApi) => detallesDe(respuesta)['sesion'] as Objeto;

      it('su clase normal de la matrícula del mes de D, a la misma hora (lunes de las 18:00): sesión NORMAL de 18:00 a 19:00', async () => {
        const alumnoConClase = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });

        const respuesta = await rechazo(
          () => agendar(alumnoConClase.h.id, esc.e.lunes.id, LUNES_14_DIC),
          'ALUMNO_CON_SESION_A_ESA_HORA',
        );

        expect(sesionDe(respuesta)).toMatchObject({ tipo: 'NORMAL' });
        expect(String(sesionDe(respuesta)['horaInicio'])).toMatch(/^18:00/);
        expect(String(sesionDe(respuesta)['horaFin'])).toMatch(/^19:00/);
      });

      it('su clase normal a otra hora (18:00) no impide agendarle la de las 19:00 ese mismo día (201)', async () => {
        const alumnoConClase = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });

        const respuesta = await agendar(alumnoConClase.h.id, esc.lunes19.id, LUNES_14_DIC);

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect((await agendadasDe(A(), alumnoConClase.alumnoId)).filter((f) => f.estado === 'AGENDADA')).toHaveLength(
          1,
        );
      });

      it('su clase normal, también si es esa misma clase', async () => {
        const alumnoConClase = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true, claseIds: [esc.lunes19.id] });

        const respuesta = await rechazo(
          () => agendar(alumnoConClase.h.id, esc.lunes19.id, LUNES_14_DIC),
          'ALUMNO_CON_SESION_A_ESA_HORA',
        );

        expect(sesionDe(respuesta)).toMatchObject({ tipo: 'NORMAL' });
      });

      it('una recuperación de cierre a esa hora (el sábado 12/12 a las 19:00): sesión RECUPERACION; a otra hora del sábado se agenda (201)', async () => {
        const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' });
        await sembrarRecuperacion(esc, {
          cierreId: cierre.id,
          claseId: esc.lunes19.id,
          fecha: SABADO_12,
          horaInicio: '19:00',
        });
        const alumnoConCierre = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true, claseIds: [esc.lunes19.id] });
        const sabado19 = await clase(6, '19:00');

        const respuesta = await rechazo(
          () => agendar(alumnoConCierre.h.id, sabado19.id, SABADO_12),
          'ALUMNO_CON_SESION_A_ESA_HORA',
        );

        expect(sesionDe(respuesta)).toMatchObject({ tipo: 'RECUPERACION' });
        expect(String(sesionDe(respuesta)['horaInicio'])).toMatch(/^19:00/);
        const otraHora = await agendar(alumnoConCierre.h.id, esc.sabado17.id, SABADO_12);
        expect(otraHora.status, otraHora.texto).toBe(201);
      });

      it('otra agendada AGENDADA de la misma hora: sesión AGENDADA con su hora; a otra hora de ese día se agenda (201)', async () => {
        const { a, h } = await alumno();
        await sembrarAgendada(esc, {
          habilitacionId: h.id,
          alumnoId: a.alumnoId,
          claseId: esc.lunes19.id,
          fecha: LUNES_14_DIC,
        });

        const respuesta = await rechazo(
          () => agendar(h.id, esc.lunes19.id, LUNES_14_DIC),
          'ALUMNO_CON_SESION_A_ESA_HORA',
        );

        expect(sesionDe(respuesta)).toMatchObject({ tipo: 'AGENDADA' });
        expect(String(sesionDe(respuesta)['horaInicio'])).toMatch(/^19:00/);
        const otra = await clase(1, '16:00');
        const otraHora = await agendar(h.id, otra.id, LUNES_14_DIC);
        expect(otraHora.status, otraHora.texto).toBe(201);
      });

      it('una agendada CANCELADA de esa hora no cuenta: se agenda otra vez (201)', async () => {
        const { a, h } = await alumno();
        await sembrarAgendada(esc, {
          habilitacionId: h.id,
          alumnoId: a.alumnoId,
          claseId: esc.lunes19.id,
          fecha: LUNES_14_DIC,
          estado: 'CANCELADA',
        });

        const respuesta = await agendar(h.id, esc.lunes19.id, LUNES_14_DIC);

        expect(respuesta.status, respuesta.texto).toBe(201);
      });

      it('dos agendas simultáneas del mismo alumno a la misma fecha y hora: una 201 y la otra 409 ALUMNO_CON_SESION_A_ESA_HORA, una sola fila AGENDADA', async () => {
        const { a, h } = await alumno();

        const respuestas = await Promise.all([
          agendar(h.id, esc.lunes19.id, LUNES_14_DIC),
          agendar(h.id, esc.lunes19.id, LUNES_14_DIC),
        ]);

        expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
        expect(codigoDe(respuestas.find((r) => r.status === 409) as RespuestaApi)).toBe('ALUMNO_CON_SESION_A_ESA_HORA');
        expect((await agendadasDe(A(), a.alumnoId)).filter((f) => f.estado === 'AGENDADA')).toHaveLength(1);
      });

      it('dos agendas simultáneas del mismo alumno el mismo día a horas distintas entran las dos (201 y 201)', async () => {
        const { a, h } = await alumno();
        const otra = await clase(1, '16:00');

        const respuestas = await Promise.all([
          agendar(h.id, esc.lunes19.id, LUNES_14_DIC),
          agendar(h.id, otra.id, LUNES_14_DIC),
        ]);

        expect(respuestas.map((r) => r.status).sort()).toEqual([201, 201]);
        expect((await agendadasDe(A(), a.alumnoId)).filter((f) => f.estado === 'AGENDADA')).toHaveLength(2);
      });
    });
  });

  describe('el orden de los rechazos (gana el que va antes)', () => {
    it('ALUMNO_INACTIVO antes que RECUPERABLE_NO_DISPONIBLE', async () => {
      const { h } = await alumno({ estado: 'INACTIVO' }, { fechaLimite: '2026-12-08' });

      await rechazo(() => agendar(h.id, esc.lunes19.id, LUNES_14_DIC), 'ALUMNO_INACTIVO');
    });

    it('VENCIDA antes que FECHA_LIMITE (la fecha también es posterior al límite)', async () => {
      const { h } = await alumno({}, { fechaLimite: '2026-12-08' });

      await rechazo(() => agendar(h.id, esc.lunes19.id, LUNES_21_DIC), 'RECUPERABLE_NO_DISPONIBLE', 'VENCIDA');
    });

    it('SIN_DISPONIBLES antes que FECHA_LIMITE', async () => {
      const { h } = await alumno({}, { cantidad: 1, usadas: 1, fechaLimite: '2026-12-15' });

      await rechazo(() => agendar(h.id, esc.lunes19.id, LUNES_21_DIC), 'RECUPERABLE_NO_DISPONIBLE', 'SIN_DISPONIBLES');
    });

    it('RECUPERABLE_NO_DISPONIBLE antes que HORARIO_NO_PERMITIDO (la fecha además es pasada)', async () => {
      const { h } = await alumno({}, { cantidad: 1, usadas: 1 });

      await rechazo(
        () => agendar(h.id, esc.miercoles10.id, MIERCOLES_9),
        'RECUPERABLE_NO_DISPONIBLE',
        'SIN_DISPONIBLES',
      );
    });

    it('PASADO antes que DIA_DE_LA_SEMANA', async () => {
      const { h } = await alumno();

      await rechazo(() => agendar(h.id, esc.lunes19.id, '2026-12-08'), 'HORARIO_NO_PERMITIDO', 'PASADO');
    });

    it('DIA_DE_LA_SEMANA antes que CLASE_INACTIVA', async () => {
      const { h } = await alumno();
      await desactivarClase(A(), esc.lunes19.id);

      await rechazo(() => agendar(h.id, esc.lunes19.id, MARTES_15), 'HORARIO_NO_PERMITIDO', 'DIA_DE_LA_SEMANA');
    });

    it('HORARIO_NO_PERMITIDO antes que NIVEL_DISTINTO', async () => {
      const { h } = await alumno();
      const intermedia = await clase(1, '17:00', 'INTERMEDIO');

      await rechazo(() => agendar(h.id, intermedia.id, MARTES_15), 'HORARIO_NO_PERMITIDO', 'DIA_DE_LA_SEMANA');
    });

    it('NIVEL_DISTINTO antes que HORARIO_CERRADO', async () => {
      const { h } = await alumno();
      const intermedia = await clase(1, '19:00', 'INTERMEDIO');
      await sembrarCierre(esc, { fecha: LUNES_14_DIC, horaInicio: '19:00', horaFin: '20:00' });

      await rechazo(() => agendar(h.id, intermedia.id, LUNES_14_DIC), 'NIVEL_DISTINTO');
    });

    it('HORARIO_CERRADO antes que ALUMNO_CON_SESION_A_ESA_HORA', async () => {
      const conClase = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true, claseIds: [esc.lunes19.id] });
      await sembrarCierre(esc, { fecha: LUNES_14_DIC, horaInicio: '19:00', horaFin: '20:00' });

      await rechazo(() => agendar(conClase.h.id, esc.lunes19.id, LUNES_14_DIC), 'HORARIO_CERRADO');
    });

    it('ALUMNO_CON_SESION_A_ESA_HORA antes que SIN_CUPO (la clase además está llena)', async () => {
      const conClase = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true, claseIds: [esc.lunes19.id] });
      await llenarClase(A(), esc.lunes19.id, esc.e.plan.id, 20, { ahora: AHORA, mes: DICIEMBRE });

      await rechazo(() => agendar(conClase.h.id, esc.lunes19.id, LUNES_14_DIC), 'ALUMNO_CON_SESION_A_ESA_HORA');
    });
  });

  it('sin sesión el resultado es 401, y el entrenador y el alumno reciben 403: la tabla de agendadas no cambia', async () => {
    const { h } = await alumno();

    const sinSesion = await agendarApi(ctx, undefined, h.id, cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC));
    const entrenador = await agendarApi(ctx, cookies.entrenador, h.id, cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC));
    const delAlumno = await agendarApi(ctx, cookies.alumno, h.id, cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC));

    expect([sinSesion.status, entrenador.status, delAlumno.status]).toEqual([401, 403, 403]);
    expect(await leerAgendadas(A())).toEqual([]);
  });
});
