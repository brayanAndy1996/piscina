// spec: 025-lista-alumnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  desactivarClase,
  enLima,
  type EscenarioDeAsistencia,
  filaAsistenciaValida,
  insertarAsistencia,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { sembrarAgendada } from '../../utilidades/escenario-agenda';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  DICIEMBRE,
  type EstadoDeAlumno,
  type MatriculaSembrada,
  NOVIEMBRE,
  sembrarAlumno,
} from '../../utilidades/escenario-cierre';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { AHORA_007 } from '../../utilidades/escenario-pagos';
import { sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import {
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
  sembrarMatriculaDeOrigen,
} from '../../utilidades/escenario-recuperables';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import {
  CLAVES_DE_LA_CLASE_DE_LA_LISTA,
  clasesDeLaListaDe,
  exigirRutaDeLasClasesDeLaLista,
  pedirClasesDeLaLista,
} from '../../utilidades/lista-alumnos-025b';
import {
  CLAVES_DE_LA_FILA,
  CLAVES_DE_LA_LISTA,
  idsDeLaLista,
  listaDe,
  ordenados,
  pedirLista,
  textoCompleto,
} from '../../utilidades/lista-alumnos';

// Criterio 25 (crítico, P16, RN-11, RN-28, D-34): con `claseId`, `POST /api/alumnos/lista` trae las personas con una matrícula que ocupa cupo en esa clase y ese mes (de ese mes, con esa clase en `matricula_clases` y `VIGENTE`, o `RESERVADA`
// con `reserva_vence_en` nula o posterior a «ahora»), una fila por persona: `VIGENTE` con `pagoPendiente: false`, `RESERVADA` con `pagoPendiente: true`; incluye al `CLIENTE` de una inscripción nueva con el pago pendiente (`estado: 'CLIENTE'`,
// `mensualidad: null`) y a un `INACTIVO` con matrícula; no incluye una matrícula `CANCELADA`, `FINALIZADA` o `RESERVADA` con la reserva vencida, una de otro mes, una recuperación agendada (018b) ni una asistencia autorizada en otro horario (020) en esa clase.
// `mes` de la respuesta es M o M+1 y `clase` es `{ id, nivel, diaSemana, horaInicio, horaFin, activo }`; `total` es igual al `total` de esa clase en `GET /api/alumnos/clases` leído en el mismo instante (lo mínimo del criterio 29).
// Criterio 28 (crítico, D-23): un `claseId` de B, uno que no existe y uno de A sin matrículas responden 200 con `alumnos: []` y `total: 0`; los dos primeros, con `clase: null` y cuerpos idénticos byte a byte; una clase inactiva de A responde con su `clase`
// (`activo: false`) y sus matrículas; nunca sale una persona de B, aunque B tenga matrículas en una clase con el mismo nivel, día y hora.
// Lecturas estrictas elegidas: la clase es el lunes BASICO de 18:00 a 19:00 de A (`esc.e.lunes`) y el reloj está en el 11/11/2026 a las 10:00 de Lima (M = 2026-11, M+1 = 2026-12); la reserva de 24 horas es la de una solicitud `PENDIENTE_PAGO` sembrada con ese «ahora»; la
// recuperación agendada es una habilitación `VIGENTE` con una agendada en esa clase (la persona solo tiene una matrícula `FINALIZADA`); la asistencia autorizada es una fila de `asistencias` de tipo `FUERA_HORARIO` en esa clase de una persona cuya matrícula vigente es
// de otra clase; las filas se ordenan por apellidos (los apellidos sembrados empiezan con una letra que fija el orden); «no sale» es que ni el id, ni el DNI, ni los apellidos aparecen en el cuerpo; «cuerpos idénticos byte a byte» es el mismo texto de la respuesta.

const DNI = {
  pagado: '39000001',
  inactivo: '39000002',
  reserva: '39100001',
  yape: '39100002',
  dosMeses: '39000003',
  cancelada: '39200001',
  vencida: '39200002',
  matriculaCancelada: '39200003',
  matriculaFinalizada: '39200004',
  deDiciembre: '39200005',
  deOtraClase: '39200006',
  agendada: '39200007',
  autorizada: '39200008',
  deB: '39300001',
  deBReserva: '39300002',
} as const;

describe('criterio 25: los alumnos de una clase (POST /api/alumnos/lista con claseId)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  const alumnos: Record<string, { alumnoId: string; dni: string }> = {};

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDeAsistencia(ctx);
    ctx.reloj.fijar(AHORA_007);
    const { e } = esc;
    const C = e.lunes;
    const OTRA = e.miercoles;
    const activo = (
      apellidos: string,
      nombres: string,
      dni: string,
      meses: readonly MatriculaSembrada[],
      clase: string = C.id,
      estado: EstadoDeAlumno = 'ALUMNO_ACTIVO',
    ) => sembrarAlumno(esc, { estado, matriculas: meses, claseIds: [clase], nombres, apellidos, dni });

    alumnos['pagado'] = await activo('APagadoZq', 'Ana', DNI.pagado, [{ mes: NOVIEMBRE, estado: 'VIGENTE' }]);
    alumnos['inactivo'] = await activo(
      'BInactivoZq',
      'Beto',
      DNI.inactivo,
      [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      C.id,
      'INACTIVO',
    );
    alumnos['reserva'] = await sembrarSolicitud(e.A.id, {
      planId: e.plan.id,
      claseIds: [C.id],
      ahora: AHORA_007,
      mes: NOVIEMBRE,
      nombres: 'Clara',
      apellidos: 'CReservaZq',
      dni: DNI.reserva,
    });
    alumnos['yape'] = await sembrarEnVerificacion(e, {
      claseIds: [C.id],
      ahora: AHORA_007,
      mes: NOVIEMBRE,
      nombres: 'Camila',
      apellidos: 'DYapeZq',
      dni: DNI.yape,
    });
    // Una persona con su matrícula de noviembre en la clase y la de diciembre en otra clase.
    const dosMeses = await activo('EDosMesesZq', 'Eva', DNI.dosMeses, [{ mes: NOVIEMBRE, estado: 'VIGENTE' }]);
    await sembrarMatriculaDeOrigen(esc, {
      alumnoId: dosMeses.alumnoId,
      mes: DICIEMBRE,
      estado: 'VIGENTE',
      claseIds: [OTRA.id],
    });
    alumnos['dosMeses'] = dosMeses;

    // Los que no salen.
    alumnos['cancelada'] = await sembrarSolicitud(e.A.id, {
      planId: e.plan.id,
      claseIds: [C.id],
      estado: 'CANCELADA',
      ahora: AHORA_007,
      mes: NOVIEMBRE,
      nombres: 'Celia',
      apellidos: 'XSolicitudCanceladaZq',
      dni: DNI.cancelada,
    });
    alumnos['vencida'] = await sembrarSolicitud(e.A.id, {
      planId: e.plan.id,
      claseIds: [C.id],
      estado: 'PENDIENTE_PAGO_VENCIDA',
      ahora: AHORA_007,
      mes: NOVIEMBRE,
      nombres: 'Vera',
      apellidos: 'XReservaVencidaZq',
      dni: DNI.vencida,
    });
    alumnos['matriculaCancelada'] = await activo('XMatriculaCanceladaZq', 'Mara', DNI.matriculaCancelada, [
      { mes: NOVIEMBRE, estado: 'CANCELADA' },
    ]);
    alumnos['matriculaFinalizada'] = await activo('XMatriculaFinalizadaZq', 'Fabio', DNI.matriculaFinalizada, [
      { mes: NOVIEMBRE, estado: 'FINALIZADA' },
    ]);
    alumnos['deDiciembre'] = await activo('XSoloDiciembreZq', 'Dora', DNI.deDiciembre, [
      { mes: DICIEMBRE, estado: 'VIGENTE' },
    ]);
    alumnos['deOtraClase'] = await activo(
      'XDeOtraClaseZq',
      'Omar',
      DNI.deOtraClase,
      [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      OTRA.id,
    );
    const agendada = await sembrarAlumnoDeRecuperables(esc, {
      nombres: 'Raul',
      apellidos: 'XAgendadaZq',
      dni: DNI.agendada,
    });
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: agendada.alumnoId,
      matriculaOrigenId: agendada.matriculaId,
    });
    await sembrarAgendada(esc, {
      habilitacionId: habilitacion.id,
      alumnoId: agendada.alumnoId,
      claseId: C.id,
      fecha: '2026-11-16',
    });
    alumnos['agendada'] = agendada;
    const autorizada = await activo(
      'XAutorizadaZq',
      'Aldo',
      DNI.autorizada,
      [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      OTRA.id,
    );
    const llegada = enLima('2026-11-09', '18:30');
    await insertarAsistencia(
      'propietario',
      e.A.id,
      filaAsistenciaValida(
        {
          alumnoId: autorizada.alumnoId,
          matriculaId: autorizada.matriculaIds[0] as string,
          claseId: C.id,
          usuarioId: e.secretariaA.id,
        },
        { tipo: 'FUERA_HORARIO', fecha: '2026-11-09', llegada_en: llegada, registrado_en: llegada },
      ),
    );
    alumnos['autorizada'] = autorizada;
    // B tiene matrículas en una clase del mismo nivel, día y hora.
    alumnos['deB'] = await sembrarAlumno(esc, {
      academia: 'B',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      claseIds: [e.lunesB.id],
      nombres: 'Bruno',
      apellidos: 'ZDeLaOtraAcademiaZq',
      dni: DNI.deB,
    });
    alumnos['deBReserva'] = await sembrarSolicitud(e.B.id, {
      planId: e.planB.id,
      claseIds: [e.lunesB.id],
      ahora: AHORA_007,
      mes: NOVIEMBRE,
      nombres: 'Bea',
      apellidos: 'ZReservaDeBZq',
      dni: DNI.deBReserva,
    });
  }, 180_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const SALEN = ['pagado', 'inactivo', 'reserva', 'yape', 'dosMeses'];
  const NO_SALEN = [
    'cancelada',
    'vencida',
    'matriculaCancelada',
    'matriculaFinalizada',
    'deDiciembre',
    'deOtraClase',
    'agendada',
    'autorizada',
    'deB',
    'deBReserva',
  ];
  const cookie = () => esc.cookies.secretaria;
  const pedir = (cuerpo: unknown, cookieDePeticion: string = cookie()) => pedirLista(ctx.app, cookieDePeticion, cuerpo);
  const idDe = (clave: string) => (alumnos[clave] as { alumnoId: string }).alumnoId;

  it('criterio 25: la respuesta es 200 con las seis claves, Cache-Control: no-store, mes 2026-11, la clase con sus seis claves y total igual a las cinco personas', async () => {
    const respuesta = await pedir({ claseId: esc.e.lunes.id });

    const lista = listaDe(respuesta);
    expect(Object.keys(lista).sort()).toEqual(CLAVES_DE_LA_LISTA);
    expect(respuesta.headers['cache-control']).toBe('no-store');
    expect(lista.mes).toBe('2026-11');
    expect(lista.pagina).toBe(1);
    expect(lista.porPagina).toBe(50);
    expect(lista.total).toBe(5);
    expect(lista.alumnos).toHaveLength(5);
    expect(Object.keys(lista.clase as object).sort()).toEqual(CLAVES_DE_LA_CLASE_DE_LA_LISTA);
    expect(lista.clase).toEqual({
      id: esc.e.lunes.id,
      nivel: 'BASICO',
      diaSemana: 1,
      horaInicio: '18:00',
      horaFin: '19:00',
      activo: true,
    });
    for (const fila of lista.alumnos) expect(Object.keys(fila).sort()).toEqual(CLAVES_DE_LA_FILA);
  });

  it('criterio 25: salen exactamente el pagado, el inactivo con matrícula, la reserva de 24 horas, el Yape en verificación y quien tiene noviembre en la clase y diciembre en otra, ordenados por apellidos; nadie más', async () => {
    const respuesta = await pedir({ claseId: esc.e.lunes.id });

    expect(idsDeLaLista(respuesta)).toEqual(SALEN.map(idDe));
    const texto = textoCompleto(respuesta);
    for (const clave of NO_SALEN) {
      const persona = alumnos[clave] as { alumnoId: string; dni: string };
      expect(texto, `${clave}: no puede salir su id`).not.toContain(persona.alumnoId);
      expect(texto, `${clave}: ni su DNI`).not.toContain(persona.dni);
    }
    for (const apellido of [
      'XSolicitudCanceladaZq',
      'XReservaVencidaZq',
      'XMatriculaCanceladaZq',
      'XMatriculaFinalizadaZq',
      'XSoloDiciembreZq',
      'XDeOtraClaseZq',
      'XAgendadaZq',
      'XAutorizadaZq',
      'ZDeLaOtraAcademiaZq',
      'ZReservaDeBZq',
    ]) {
      expect(texto, `no puede salir «${apellido}»`).not.toContain(apellido);
    }
  });

  it('criterio 25: la matrícula VIGENTE sale con pagoPendiente false y la RESERVADA (reserva sin vencer o pago en verificación) con pagoPendiente true; el cliente sale como CLIENTE sin mensualidad y el inactivo, sin mensualidad', async () => {
    const lista = listaDe(await pedir({ claseId: esc.e.lunes.id }));

    const fila = (clave: string) => lista.alumnos.find((una) => una.id === idDe(clave));
    expect(fila('pagado')).toMatchObject({
      nombres: 'Ana',
      apellidos: 'APagadoZq',
      nivel: 'BASICO',
      estado: 'ALUMNO_ACTIVO',
      mensualidad: 'AL_DIA',
      tieneFoto: false,
      pagoPendiente: false,
    });
    expect(fila('inactivo')).toMatchObject({ estado: 'INACTIVO', mensualidad: null, pagoPendiente: false });
    expect(fila('reserva')).toMatchObject({
      nombres: 'Clara',
      apellidos: 'CReservaZq',
      estado: 'CLIENTE',
      mensualidad: null,
      tieneFoto: false,
      pagoPendiente: true,
    });
    expect(fila('yape')).toMatchObject({
      nombres: 'Camila',
      apellidos: 'DYapeZq',
      estado: 'CLIENTE',
      mensualidad: null,
      pagoPendiente: true,
    });
    expect(fila('dosMeses')).toMatchObject({ estado: 'ALUMNO_ACTIVO', pagoPendiente: false });
    expect(lista.alumnos.filter((una) => una.pagoPendiente)).toHaveLength(2);
  });

  it('criterio 25: la fila de una persona sale una sola vez aunque tenga matrículas de dos meses (una en esta clase en noviembre y otra en otra clase en diciembre)', async () => {
    const lista = listaDe(await pedir({ claseId: esc.e.lunes.id }));

    expect(lista.alumnos.filter((una) => una.id === idDe('dosMeses'))).toHaveLength(1);
    expect(new Set(lista.alumnos.map((una) => una.id)).size).toBe(lista.alumnos.length);
  });

  it('criterio 25: mes EN_CURSO explícito responde lo mismo que sin mes', async () => {
    const sinMes = await pedir({ claseId: esc.e.lunes.id });
    const enCurso = await pedir({ claseId: esc.e.lunes.id, mes: 'EN_CURSO' });

    expect([enCurso.status, enCurso.texto]).toEqual([200, sinMes.texto]);
  });

  it('criterio 25: con SIGUIENTE, mes es 2026-12 y la población es la del mes siguiente: en la clase de los lunes solo quien tiene diciembre en ella; en la de los miércoles, la persona con noviembre en los lunes y diciembre en los miércoles', async () => {
    const delLunes = await pedir({ claseId: esc.e.lunes.id, mes: 'SIGUIENTE' });
    const delMiercoles = await pedir({ claseId: esc.e.miercoles.id, mes: 'SIGUIENTE' });

    expect(listaDe(delLunes).mes).toBe('2026-12');
    expect(idsDeLaLista(delLunes)).toEqual([idDe('deDiciembre')]);
    expect(listaDe(delLunes).total).toBe(1);
    expect(listaDe(delLunes).alumnos[0]).toMatchObject({ estado: 'ALUMNO_ACTIVO', pagoPendiente: false });
    expect(listaDe(delMiercoles).mes).toBe('2026-12');
    expect(idsDeLaLista(delMiercoles)).toEqual([idDe('dosMeses')]);
    expect(listaDe(delLunes).clase).toMatchObject({ id: esc.e.lunes.id, activo: true });
  });

  it('criterio 25: en el mes en curso la clase de los miércoles trae a quien la tiene en noviembre (el de otra clase y el de la asistencia autorizada en los lunes) y no a quien solo la tiene en diciembre', async () => {
    const respuesta = await pedir({ claseId: esc.e.miercoles.id });

    expect([...idsDeLaLista(respuesta)].sort()).toEqual(ordenados([idDe('deOtraClase'), idDe('autorizada')]));
    expect(textoCompleto(respuesta)).not.toContain(idDe('dosMeses'));
  });

  it('criterio 25 y 29: total es igual al total de cada clase activa en GET /api/alumnos/clases leído en el mismo instante, y los pendientes coinciden con las filas con pagoPendiente (mes en curso)', async () => {
    exigirRutaDeLasClasesDeLaLista(ctx.app);
    const clases = clasesDeLaListaDe(await pedirClasesDeLaLista(ctx.app, cookie()));

    expect(clases.mes).toBe('2026-11');
    expect(clases.clases.length).toBeGreaterThanOrEqual(3);
    for (const clase of clases.clases) {
      const lista = listaDe(await pedir({ claseId: clase.id }));

      expect(lista.total, `total de la clase ${clase.id}`).toBe(clase.total);
      expect(lista.alumnos.filter((una) => una.pagoPendiente).length, `pendientes de la clase ${clase.id}`).toBe(
        clase.pagoPendiente,
      );
    }
    const delLunes = clases.clases.find((clase) => clase.id === esc.e.lunes.id);
    expect(delLunes).toMatchObject({ total: 5, pagoPendiente: 2 });
  });

  it('criterio 25: la secretaria y el administrador reciben lo mismo', async () => {
    const deLaSecretaria = await pedir({ claseId: esc.e.lunes.id }, esc.cookies.secretaria);
    const delAdmin = await pedir({ claseId: esc.e.lunes.id }, esc.cookies.admin);

    expect([delAdmin.status, delAdmin.texto]).toEqual([200, deLaSecretaria.texto]);
  });

  it('criterio 25: la fila de la vista por clase no lleva DNI, ficha, apoderado ni contacto (las claves son las ocho del contrato) y el DNI de nadie sale en el cuerpo', async () => {
    const respuesta = await pedir({ claseId: esc.e.lunes.id });

    const texto = textoCompleto(respuesta);
    for (const clave of SALEN) {
      expect(texto, `${clave}: ni su DNI`).not.toContain((alumnos[clave] as { dni: string }).dni);
    }
    for (const fila of listaDe(respuesta).alumnos) expect(Object.keys(fila).sort()).toEqual(CLAVES_DE_LA_FILA);
  });

  it('criterio 25: un claseId que es de A pero con un mes pasado como SIGUIENTE sin filas devuelve la clase y total 0 (la clase existe)', async () => {
    const respuesta = await pedir({ claseId: esc.e.viernes.id, mes: 'SIGUIENTE' });

    const lista = listaDe(respuesta);
    expect(lista.total).toBe(0);
    expect(lista.alumnos).toEqual([]);
    expect(lista.clase).toMatchObject({ id: esc.e.viernes.id, diaSemana: 5, horaInicio: '18:00', activo: true });
  });
});

describe('criterio 28: una clase de otra academia, inexistente, sin matrículas o inactiva', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let deA: { alumnoId: string; dni: string };
  let deB: { alumnoId: string; dni: string };
  let deBReserva: { alumnoId: string; dni: string };
  let enInactiva: { alumnoId: string; dni: string };

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDeAsistencia(ctx);
    ctx.reloj.fijar(AHORA_007);
    const { e } = esc;
    deA = await sembrarAlumno(esc, {
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      claseIds: [e.lunes.id],
      nombres: 'Ana',
      apellidos: 'AislamientoDeAZq',
      dni: '39400001',
    });
    deB = await sembrarAlumno(esc, {
      academia: 'B',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [
        { mes: NOVIEMBRE, estado: 'VIGENTE' },
        { mes: DICIEMBRE, estado: 'VIGENTE' },
      ],
      claseIds: [e.lunesB.id],
      nombres: 'Bruno',
      apellidos: 'AislamientoDeBZq',
      dni: '39400002',
    });
    deBReserva = await sembrarSolicitud(e.B.id, {
      planId: e.planB.id,
      claseIds: [e.lunesB.id],
      ahora: AHORA_007,
      mes: NOVIEMBRE,
      nombres: 'Bea',
      apellidos: 'AislamientoReservaBZq',
      dni: '39400003',
    });
    enInactiva = await sembrarAlumno(esc, {
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
      claseIds: [e.miercoles.id],
      nombres: 'Ines',
      apellidos: 'EnClaseInactivaZq',
      dni: '39400004',
    });
    await desactivarClase(e.A.id, e.miercoles.id);
  }, 180_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (cuerpo: unknown, cookie: string = esc.cookies.secretaria) => pedirLista(ctx.app, cookie, cuerpo);
  const DE_B = () => [
    deB.alumnoId,
    deB.dni,
    deBReserva.alumnoId,
    deBReserva.dni,
    'AislamientoDeBZq',
    'AislamientoReservaBZq',
    esc.e.lunesB.id,
    esc.e.B.id,
  ];

  it('criterio 28: una clase de B, una que no existe responden 200 con alumnos [], total 0 y clase null, con cuerpos idénticos byte a byte (con el mes en curso y con el siguiente)', async () => {
    for (const mes of [undefined, 'EN_CURSO', 'SIGUIENTE'] as const) {
      const deOtraAcademia = await pedir({ claseId: esc.e.lunesB.id, ...(mes ? { mes } : {}) });
      const inexistente = await pedir({ claseId: randomUUID(), ...(mes ? { mes } : {}) });

      for (const respuesta of [deOtraAcademia, inexistente]) {
        const lista = listaDe(respuesta);
        expect([lista.alumnos, lista.total, lista.clase], `mes ${String(mes)}`).toEqual([[], 0, null]);
        expect(Object.keys(lista).sort()).toEqual(CLAVES_DE_LA_LISTA);
        expect(respuesta.headers['cache-control']).toBe('no-store');
      }
      expect(deOtraAcademia.texto, `mes ${String(mes)}: byte a byte`).toBe(inexistente.texto);
    }
  });

  it('criterio 28: nada de B sale en la respuesta de una clase de B pedida por A (ni personas, ni clase, ni la academia), también con SIGUIENTE, donde B sí tiene matrículas', async () => {
    for (const mes of ['EN_CURSO', 'SIGUIENTE'] as const) {
      const respuesta = await pedir({ claseId: esc.e.lunesB.id, mes });

      listaDe(respuesta);
      const texto = textoCompleto(respuesta);
      for (const valor of DE_B()) expect(texto, `${mes}: no puede aparecer «${valor}»`).not.toContain(valor);
    }
  });

  it('criterio 28: una clase de A sin matrículas responde 200 con alumnos [], total 0 y su clase (no null)', async () => {
    const respuesta = await pedir({ claseId: esc.martes08.id });

    const lista = listaDe(respuesta);
    expect([lista.alumnos, lista.total]).toEqual([[], 0]);
    expect(lista.clase).toEqual({
      id: esc.martes08.id,
      nivel: 'BASICO',
      diaSemana: 2,
      horaInicio: '08:00',
      horaFin: '09:00',
      activo: true,
    });
  });

  it('criterio 28: una clase inactiva de A responde con su clase (activo false) y con las matrículas que tenga', async () => {
    const respuesta = await pedir({ claseId: esc.e.miercoles.id });

    const lista = listaDe(respuesta);
    expect(lista.clase).toMatchObject({ id: esc.e.miercoles.id, activo: false });
    expect(lista.alumnos.map((fila) => fila.id)).toEqual([enInactiva.alumnoId]);
    expect(lista.total).toBe(1);
  });

  it('criterio 28: la clase de A con su matrícula no trae a nadie de B, aunque B tenga matrículas en una clase con el mismo nivel, día y hora', async () => {
    const respuesta = await pedir({ claseId: esc.e.lunes.id });

    const lista = listaDe(respuesta);
    expect(lista.alumnos.map((fila) => fila.id)).toEqual([deA.alumnoId]);
    expect(lista.total).toBe(1);
    const texto = textoCompleto(respuesta);
    for (const valor of DE_B()) expect(texto, `no puede aparecer «${valor}»`).not.toContain(valor);
  });

  it('criterio 28: el administrador de B pide la clase de A y recibe lo que recibe por una que no existe (clase null, sin nadie); con la suya ve solo a los de B', async () => {
    const deLaOtra = await pedir({ claseId: esc.e.lunes.id }, esc.cookies.adminB);
    const inexistente = await pedir({ claseId: randomUUID() }, esc.cookies.adminB);
    const propia = await pedir({ claseId: esc.e.lunesB.id }, esc.cookies.adminB);

    for (const respuesta of [deLaOtra, inexistente]) {
      const lista = listaDe(respuesta);
      expect([lista.alumnos, lista.total, lista.clase]).toEqual([[], 0, null]);
    }
    expect(deLaOtra.texto).toBe(inexistente.texto);
    for (const valor of [deA.alumnoId, deA.dni, 'AislamientoDeAZq', esc.e.lunes.id, esc.e.A.id]) {
      expect(textoCompleto(deLaOtra), `no puede aparecer «${valor}»`).not.toContain(valor);
    }
    const lista = listaDe(propia);
    expect(lista.clase).toMatchObject({ id: esc.e.lunesB.id, activo: true });
    expect(new Set(lista.alumnos.map((fila) => fila.id))).toEqual(new Set([deB.alumnoId, deBReserva.alumnoId]));
  });

  it('criterio 28: pedir una clase de B no cambia ninguna fila de A ni de B (solo lectura)', async () => {
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

    const deB = await pedir({ claseId: esc.e.lunesB.id });
    const inexistente = await pedir({ claseId: randomUUID(), mes: 'SIGUIENTE' });

    expect([deB.status, inexistente.status]).toEqual([200, 200]);
    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
  });
});
