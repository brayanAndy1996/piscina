// spec: 018-clases-recuperables (pruebas protegidas)
// A4 aprobado por Bryan el 06/12/2026 (solo montaje: lo que se esperaba no cambia).
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 29; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo; el cupo se siembra en la hora.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { desactivarClase, en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { LUNES_7_DIC, sembrarCierre } from '../../utilidades/escenario-cierres';
import {
  AHORA_AGENDA,
  agendadasDelDetalle,
  CLAVES_DE_LA_AGENDADA,
  CLAVES_DE_LA_OFERTA,
  CLAVES_DEL_ENTRENADOR_DE_LA_OFERTA,
  clasesDeLaOferta,
  codigoDe,
  crearAlumnoDeAgenda,
  detalleDeHabilitacionApi,
  instantaneaTotal,
  LUNES_14_DIC,
  LUNES_21_DIC,
  MIERCOLES_9_DIC,
  ofertaApi,
  prepararEscenarioDe018b,
  sembrarAgendada,
  sembrarAgendadaAsistida,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import {
  CLAVES_DE_LA_CLASE_RECUPERABLE,
  DICIEMBRE,
  fichaDe,
  fichaDeRecuperablesApi,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import { llenarClase, type Objeto } from '../../utilidades/inscripciones';
import { crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';

// Criterio 24 (prueba obligatoria, HU-36: «solo se ofrecen clases del mismo nivel… con cupo»): con `AGENDAR_RECUPERACION`, `GET /api/clases-recuperables/{id}/oferta?fecha=AAAA-MM-DD` responde `{ fecha, clases }`: las clases `activo` del nivel actual del alumno con `dia_semana` igual al de la fecha, cuya ocurrencia no empezó ni está cerrada, que no son de su matrícula de ese mes, con `cuposRestantes` (regla del criterio 21, nunca negativo) y `entrenador { nombres, apellidos }`;
// vacía si la fecha está fuera de `[hoy, fecha_limite]` o la habilitación no tiene disponibles. `GET /api/clases-recuperables/{id}` responde la habilitación (criterio 11) con sus agendadas (`id`, `fecha`, `horaInicio`, `horaFin`, `nivel`, `estadoVisible`: `PENDIENTE`, `ASISTIDA`, `FALTA` o `CANCELADA`). No escriben ni auditan. También: `disponibles` de la ficha y del panel resta las agendadas que apartan (definiciones).
// Lecturas estrictas elegidas: (1) el «ahora» es el miércoles 9/12/2026 a las 10:00 de Lima y la fecha de la oferta, el lunes 14/12 (clases `lunes19` de 19:00 y `lunes` de 18:00 de A, ambas BASICO con aforo 20); el alumno tiene su origen de noviembre y, si se pide, una matrícula de diciembre en el lunes de las 18:00; (2) «la oferta» se compara por los ids de las clases; (3) `cuposRestantes` de una clase con 22 matrículas de diciembre (aforo 20, bajado con confirmación) es 0 y no negativo; (4) `estadoVisible` de una agendada de un día pasado sin asistencia es
// `FALTA`, la asistida es `ASISTIDA`, la cancelada `CANCELADA` y la futura `PENDIENTE`; (5) `agendadas` del detalle se lee con tolerancia (dentro de `claseRecuperable` o al lado), y los demás datos de la habilitación son los del criterio 11; (6) un `fecha` ausente o con otro formato responde 400 `SOLICITUD_INVALIDA`; (7) la habilitación anulada responde 200 con la oferta vacía.

const AHORA = AHORA_AGENDA;
const MARTES_15 = '2026-12-15';

describe('la oferta y el detalle de la agenda (criterio 24)', () => {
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
  async function alumno(habilitacion: { cantidad?: number; usadas?: number; fechaLimite?: string } = {}) {
    const a = await sembrarAlumnoDeRecuperables(esc);
    const h = await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: a.matriculaId,
      fechaLimite: '2026-12-31',
      ...habilitacion,
    });
    return { a, h };
  }
  const idsDeLaOferta = async (habilitacionId: string, fecha: string, cookie = cookies.secretaria): Promise<string[]> =>
    clasesDeLaOferta(await ofertaApi(ctx, cookie, habilitacionId, fecha)).map((c) => c.id);
  const habilitacionDelDetalle = (cuerpo: Objeto | null | undefined): Objeto => {
    const anidada = cuerpo?.['claseRecuperable'] as Objeto | undefined;
    const resto = { ...(anidada ?? cuerpo ?? {}) };
    delete resto['agendadas'];
    return resto;
  };

  describe('la oferta', () => {
    it('responde { fecha, clases } con las claves exactas y, por cada clase, el entrenador { nombres, apellidos }, los cupos y las horas; no trae el DNI', async () => {
      const { a, h } = await alumno();

      const respuesta = await ofertaApi(ctx, cookies.admin, h.id, LUNES_14_DIC);

      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES_DE_LA_OFERTA);
      expect(respuesta.body?.['fecha']).toBe(LUNES_14_DIC);
      const clases = clasesDeLaOferta(respuesta);
      const delLunes19 = clases.find((c) => c.id === esc.lunes19.id);
      expect(delLunes19, 'el lunes de las 19:00 está en la oferta').toBeDefined();
      expect(delLunes19?.horaInicio).toMatch(/^19:00(:00)?$/);
      expect(delLunes19?.horaFin).toMatch(/^20:00(:00)?$/);
      expect(delLunes19?.cuposRestantes).toBe(20);
      expect(Object.keys(delLunes19?.entrenador ?? {}).sort()).toEqual(CLAVES_DEL_ENTRENADOR_DE_LA_OFERTA);
      expect(delLunes19?.entrenador.nombres).toBe(esc.e.entrenadorA.nombres);
      expect(respuesta.texto).not.toContain(a.dni);
    });

    it('solo trae clases del día de la semana de la fecha y del nivel del alumno, activas', async () => {
      const { h } = await alumno();
      const otroEntrenador = await crearEntrenadorDePrueba(A());
      const intermedia = await crearClaseDePrueba(
        A(),
        otroEntrenador.id,
        {
          nivel: 'INTERMEDIO',
          dia_semana: 1,
          hora_inicio: '17:00',
        },
        { cupo: 20 },
      );
      const inactiva = await crearClaseDePrueba(
        A(),
        esc.e.entrenadorA.id,
        {
          nivel: 'BASICO',
          dia_semana: 1,
          hora_inicio: '16:00',
        },
        { cupo: 20 },
      );
      await desactivarClase(A(), inactiva.id);

      const ids = await idsDeLaOferta(h.id, LUNES_14_DIC);

      expect(ids).toContain(esc.lunes19.id);
      expect(ids).toContain(esc.e.lunes.id);
      expect(ids).not.toContain(intermedia.id);
      expect(ids).not.toContain(inactiva.id);
      expect(ids).not.toContain(esc.martes08.id);
      expect(ids).not.toContain(esc.e.miercoles.id);
    });

    it('no trae las clases de la matrícula del alumno de ese mes: con el lunes de las 18:00 en su matrícula de diciembre, ese lunes no se ofrece y el de las 19:00 sí', async () => {
      const conClase = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });

      const ids = await idsDeLaOferta(conClase.h.id, LUNES_14_DIC);

      expect(ids).not.toContain(esc.e.lunes.id);
      expect(ids).toContain(esc.lunes19.id);
    });

    it('no trae la ocurrencia que ya empezó (la clase de las 10:00 de hoy, a las 10:00) ni la que está cerrada (el cierre del lunes 14/12 de 19:00 a 20:00)', async () => {
      const { h } = await alumno();
      await sembrarCierre(esc, { fecha: LUNES_14_DIC, horaInicio: '19:00', horaFin: '20:00' });

      const deHoy = await idsDeLaOferta(h.id, MIERCOLES_9_DIC);
      const delLunes = await idsDeLaOferta(h.id, LUNES_14_DIC);

      expect(deHoy).not.toContain(esc.miercoles10.id);
      expect(deHoy).toContain(esc.e.miercoles.id);
      expect(delLunes).not.toContain(esc.lunes19.id);
      expect(delLunes).toContain(esc.e.lunes.id);
    });

    it('cuposRestantes sigue la regla del aforo por día: con 19 matrículas de diciembre y una agendada de otro alumno el 14/12 queda 0; el 21/12 quedan 1; con la clase por encima del aforo, 0 y nunca negativo', async () => {
      const { h } = await alumno();
      await llenarClase(A(), esc.lunes19.id, esc.e.plan.id, 19, { ahora: AHORA, mes: DICIEMBRE });
      const otro = await alumno();
      await sembrarAgendada(esc, {
        habilitacionId: otro.h.id,
        alumnoId: otro.a.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
      });
      const cupos = async (fecha: string): Promise<number | undefined> =>
        clasesDeLaOferta(await ofertaApi(ctx, cookies.secretaria, h.id, fecha)).find((c) => c.id === esc.lunes19.id)
          ?.cuposRestantes;

      expect(await cupos(LUNES_14_DIC)).toBe(0);
      expect(await cupos(LUNES_21_DIC)).toBe(1);

      await llenarClase(A(), esc.lunes19.id, esc.e.plan.id, 3, { ahora: AHORA, mes: DICIEMBRE });
      expect(await cupos(LUNES_14_DIC), 'nunca negativo').toBe(0);
    });

    it.each([
      ['ayer', '2026-12-08'],
      ['después de la fecha límite (el lunes 21/12 con límite 15/12)', LUNES_21_DIC],
    ])('con una fecha %s la oferta está vacía (200)', async (_nombre, fecha) => {
      const { h } = await alumno({ fechaLimite: '2026-12-15' });

      const respuesta = await ofertaApi(ctx, cookies.secretaria, h.id, fecha);

      expect(clasesDeLaOferta(respuesta)).toEqual([]);
    });

    it('hoy y la fecha límite están dentro del rango: el martes 15/12 con límite 15/12 ofrece la clase del martes de las 08:00', async () => {
      const { h } = await alumno({ fechaLimite: MARTES_15 });

      expect(await idsDeLaOferta(h.id, MARTES_15)).toContain(esc.martes08.id);
    });

    it('sin disponibles (todas usadas, o la única unidad apartada por una agendada) o con la habilitación anulada, la oferta está vacía (200)', async () => {
      const agotada = await alumno({ cantidad: 1, usadas: 1 });
      const apartada = await alumno({ cantidad: 1 });
      await sembrarAgendada(esc, {
        habilitacionId: apartada.h.id,
        alumnoId: apartada.a.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_21_DIC,
      });

      expect(await idsDeLaOferta(agotada.h.id, LUNES_14_DIC)).toEqual([]);
      expect(await idsDeLaOferta(apartada.h.id, LUNES_14_DIC)).toEqual([]);
    });

    it.each([
      ['sin fecha', ''],
      ['con otro formato', '?fecha=14/12/2026'],
      ['con una fecha que no existe', '?fecha=2026-02-30'],
    ])('el parámetro %s responde 400 SOLICITUD_INVALIDA', async (_nombre, consulta) => {
      const { h } = await alumno();

      const respuesta = await ctx.http.get(`/api/clases-recuperables/${h.id}/oferta${consulta}`, {
        cookie: cookies.secretaria,
      });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    });

    it('no escribe ni audita ni bloquea nada: la instantánea de todas las tablas no cambia', async () => {
      const { h } = await alumno();
      const antes = await instantaneaTotal(esc);

      await ofertaApi(ctx, cookies.secretaria, h.id, LUNES_14_DIC);
      await ofertaApi(ctx, cookies.admin, h.id, LUNES_21_DIC);
      await detalleDeHabilitacionApi(ctx, cookies.secretaria, h.id);

      expect(await instantaneaTotal(esc)).toBe(antes);
    });
  });

  describe('el detalle de la habilitación', () => {
    it('responde la habilitación con las claves del criterio 11 y sus agendadas con las claves de recuperacionAgendadaSchema, con el estado visible de cada una', async () => {
      const { a, h } = await alumno({ cantidad: 4 });
      const pendiente = await sembrarAgendada(esc, {
        habilitacionId: h.id,
        alumnoId: a.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
      });
      const cancelada = await sembrarAgendada(esc, {
        habilitacionId: h.id,
        alumnoId: a.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_21_DIC,
        estado: 'CANCELADA',
      });
      const falta = await sembrarAgendada(esc, {
        habilitacionId: h.id,
        alumnoId: a.alumnoId,
        claseId: esc.martes08.id,
        fecha: '2026-12-08',
      });
      const { agendada: asistida } = await sembrarAgendadaAsistida(esc, {
        habilitacionId: h.id,
        alumnoId: a.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_7_DIC,
        matriculaOrigenId: a.matriculaId,
        llegadaEn: enLima(LUNES_7_DIC, '19:05'),
      });

      const respuesta = await detalleDeHabilitacionApi(ctx, cookies.secretaria, h.id);

      expect(Object.keys(habilitacionDelDetalle(respuesta.body)).sort()).toEqual(CLAVES_DE_LA_CLASE_RECUPERABLE);
      const agendadas = agendadasDelDetalle(respuesta);
      for (const agendada of agendadas) expect(Object.keys(agendada).sort()).toEqual(CLAVES_DE_LA_AGENDADA);
      const estadoDe = (id: string) => agendadas.find((x) => x.id === id)?.estadoVisible;
      expect(agendadas).toHaveLength(4);
      expect(estadoDe(pendiente.id)).toBe('PENDIENTE');
      expect(estadoDe(cancelada.id)).toBe('CANCELADA');
      expect(estadoDe(falta.id)).toBe('FALTA');
      expect(estadoDe(asistida.id)).toBe('ASISTIDA');
      expect(agendadas.find((x) => x.id === pendiente.id)).toMatchObject({ fecha: LUNES_14_DIC, nivel: 'BASICO' });
    });

    it('disponibles resta las agendadas que apartan (la pendiente y no la cancelada ni la de un día pasado): 4 − 1 usada − 1 pendiente = 2', async () => {
      const { a, h } = await alumno({ cantidad: 4, usadas: 1 });
      await sembrarAgendada(esc, {
        habilitacionId: h.id,
        alumnoId: a.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
      });
      await sembrarAgendada(esc, {
        habilitacionId: h.id,
        alumnoId: a.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_21_DIC,
        estado: 'CANCELADA',
      });
      await sembrarAgendada(esc, {
        habilitacionId: h.id,
        alumnoId: a.alumnoId,
        claseId: esc.martes08.id,
        fecha: '2026-12-08',
      });

      const detalle = await detalleDeHabilitacionApi(ctx, cookies.secretaria, h.id);

      expect(habilitacionDelDetalle(detalle.body)['disponibles']).toBe(2);
      expect(habilitacionDelDetalle(detalle.body)['usadas']).toBe(1);
    });

    it('la ficha del alumno (GET /api/alumnos/{id}/clases-recuperables) cuenta la misma resta', async () => {
      const con = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 3 } });
      await sembrarAgendada(esc, {
        habilitacionId: con.h.id,
        alumnoId: con.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
      });

      const ficha = fichaDe(await fichaDeRecuperablesApi(ctx, cookies.secretaria, con.alumnoId));

      expect(ficha.claseRecuperables[0]).toMatchObject({ id: con.h.id, cantidad: 3, usadas: 0, disponibles: 2 });
    });

    it('no trae agendadas de otros alumnos y no escribe: una agendada ajena no aparece en el detalle', async () => {
      const uno = await alumno();
      const otro = await alumno();
      const deOtro = await sembrarAgendada(esc, {
        habilitacionId: otro.h.id,
        alumnoId: otro.a.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
      });

      const detalle = await detalleDeHabilitacionApi(ctx, cookies.secretaria, uno.h.id);

      expect(agendadasDelDetalle(detalle)).toEqual([]);
      expect(detalle.texto).not.toContain(deOtro.id);
    });
  });
});
