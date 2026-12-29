// spec: 012-panel-entrenador (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo (solo cambia la siembra).
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 2 y 5; D-43, punto 16): la ficha deja de depender de la clase: los que no son suyos pasan de 404 a 200 con `clases: []`, y el 404 queda para el `CLIENTE` y el `INACTIVO`. El horario y la asistencia no cambian).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  crearReservaDe24Horas,
  DICIEMBRE_012,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  horarioDe,
  idsDeAlumnosDelHorario,
  idsDeLaClase,
  OCTUBRE_012,
  ordenar,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  rutaMiAlumno,
  rutaMiAsistencia,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';

// Criterio 1 (crítico, RN-18, Ley 29733, DR-2): una sola definición de «sus alumnos». Con `RELOJ` fijo el 15/11/2026, el entrenador E1 con la clase c1 y E2 con c2: a) matrícula de noviembre `VIGENTE` con c1 es de E1 y no de E2; b) `VIGENTE` con c2 no es de E1; c) con c1 y c2 es de los dos; d) `RESERVADA` con c1, con reserva
// de 24 horas o con un Yape en verificación, no es de E1; e) un `CLIENTE` con una solicitud en c1 no es de E1; f) matrícula con c1 `CANCELADA`, o solo de octubre (`VIGENTE` o `FINALIZADA`), o solo de diciembre, no es de E1; g) un alumno `INACTIVO` (puesto como dueño de las tablas) con matrícula `VIGENTE` con c1 no es de E1. Cada caso se comprueba en las tres
// rutas: está o no en la lista de c1 de `GET /api/mi-horario`, y `GET /api/mis-alumnos/{id}` y `.../asistencias` responden 200 o 404.
// Lecturas estrictas elegidas: además de los casos a) a g) se prueban los bordes de la definición («Alumno del entrenador»): una matrícula `FINALIZADA` de noviembre, un `CLIENTE` con una matrícula `VIGENTE` (estado inconsistente) y una clase inactiva de E1 no dan alumnos a E1; un alumno `ALUMNO_VENCIDO` con la matrícula `VIGENTE` de noviembre sí es de E1 (M sale de
// «ahora» y de la matrícula, no de `alumnos.estado`); la lista de c1 de E1 es exactamente el conjunto esperado (no solo contiene a los esperados), y el cuerpo de E1 no menciona por nombre a ninguno de los demás; cada alumno tiene un apellido único para buscarlo en el cuerpo.

interface Caso {
  /** El id del alumno (o del cliente). */
  id: string;
  /** Su apellido único, para buscarlo en un cuerpo. */
  apellidos: string;
  /** Si es alumno de E1 y de E2 (en alguna de sus clases). */
  deE1: boolean;
  deE2: boolean;
  /** Si es visible para cualquier entrenador (041a): de la academia y ni `CLIENTE` ni `INACTIVO`. */
  visible: boolean;
}

/** Los que ningún entrenador ve: los `CLIENTE` (e, e2) y el `INACTIVO` (g). */
const NO_VISIBLES: readonly string[] = ['e', 'e2', 'g'];

const CLAVES = ['a', 'b', 'c', 'd1', 'd2', 'e', 'e2', 'f1', 'f2', 'f3', 'f4', 'g', 'h', 'i', 'j', 'k'] as const;
type Clave = (typeof CLAVES)[number];

const DESCRIPCION: Record<Clave, string> = {
  a: 'a) matrícula VIGENTE de noviembre con c1: es de E1 y no de E2',
  b: 'b) matrícula VIGENTE con c2: es de E2 y no de E1',
  c: 'c) matrícula VIGENTE con c1 y c2: es de los dos',
  d1: 'd) matrícula RESERVADA con c1 y la reserva de 24 horas vigente: no es de E1',
  d2: 'd) matrícula RESERVADA con c1 y un Yape en verificación: no es de E1',
  e: 'e) CLIENTE con una solicitud en c1: no es de E1',
  e2: 'e) CLIENTE con una matrícula VIGENTE en c1 (estado inconsistente): no es de E1',
  f1: 'f) matrícula con c1 CANCELADA: no es de E1',
  f2: 'f) solo octubre (VIGENTE) con c1: no es de E1',
  f3: 'f) solo octubre (FINALIZADA) con c1: no es de E1',
  f4: 'f) solo diciembre (VIGENTE) con c1: no es de E1',
  g: 'g) alumno INACTIVO con matrícula VIGENTE con c1: no es de E1',
  h: 'alumno ALUMNO_VENCIDO con matrícula VIGENTE de noviembre con c1: es de E1 (M sale de la matrícula y de «ahora», no de alumnos.estado)',
  i: 'matrícula FINALIZADA de noviembre con c1: no es de E1',
  j: 'matrícula VIGENTE con c1b (la otra clase activa de E1): es de E1',
  k: 'matrícula VIGENTE solo con una clase inactiva de E1: no es de E1',
};

describe('quiénes son sus alumnos (criterio 1)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  const casos = {} as Record<Clave, Caso>;
  let claseInactiva = '';

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    claseInactiva = (
      await crearClaseDePrueba(esc.e.A.id, esc.E1.id, {
        nivel: 'AVANZADO',
        dia_semana: 5,
        hora_inicio: '18:00',
        activo: false,
      })
    ).id;
    const apellido = (clave: Clave) => `Apellido${clave.toUpperCase()}Zq`;
    const registrar = (clave: Clave, id: string, deE1: boolean, deE2: boolean) => {
      casos[clave] = { id, apellidos: apellido(clave), deE1, deE2, visible: !NO_VISIBLES.includes(clave) };
    };
    const alumno = async (
      clave: Clave,
      deE1: boolean,
      deE2: boolean,
      opciones: Omit<Parameters<typeof crearAlumnoDe012>[1], 'nombres' | 'apellidos'>,
    ) => {
      const creado = await crearAlumnoDe012(esc, {
        ...opciones,
        nombres: `Nombre${clave}`,
        apellidos: apellido(clave),
      });
      registrar(clave, creado.alumnoId, deE1, deE2);
      return creado;
    };
    const { c1, c1b, c2 } = esc;

    await alumno('a', true, false, { claseIds: [c1.id] });
    await alumno('b', false, true, { claseIds: [c2.id] });
    await alumno('c', true, true, { claseIds: [c1.id, c2.id] });
    const reserva = await crearReservaDe24Horas(esc, {
      claseIds: [c1.id],
      nombres: 'Nombred1',
      apellidos: apellido('d1'),
      estadoAlumno: 'ALUMNO_VENCIDO',
    });
    registrar('d1', reserva.alumnoId, false, false);
    await alumno('d2', false, false, { claseIds: [c1.id], matricula: 'EN_VERIFICACION' });
    const cliente = await crearReservaDe24Horas(esc, {
      claseIds: [c1.id],
      nombres: 'Nombree',
      apellidos: apellido('e'),
    });
    registrar('e', cliente.alumnoId, false, false);
    await alumno('e2', false, false, { claseIds: [c1.id], estadoDelAlumno: 'CLIENTE' });
    await alumno('f1', false, false, { claseIds: [c1.id], matricula: 'CANCELADA' });
    await alumno('f2', false, false, { claseIds: [c1.id], mes: OCTUBRE_012 });
    await alumno('f3', false, false, { claseIds: [c1.id], mes: OCTUBRE_012, matricula: 'FINALIZADA' });
    await alumno('f4', false, false, { claseIds: [c1.id], mes: DICIEMBRE_012 });
    const inactivo = await alumno('g', false, false, { claseIds: [c1.id] });
    await cambiarAlumno(esc.e.A.id, inactivo.alumnoId, { estado: 'INACTIVO' });
    await alumno('h', true, false, { claseIds: [c1.id], estadoDelAlumno: 'ALUMNO_VENCIDO' });
    await alumno('i', false, false, { claseIds: [c1.id], matricula: 'FINALIZADA' });
    await alumno('j', true, false, { claseIds: [c1b.id] });
    await alumno('k', false, false, { claseIds: [claseInactiva] });
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, cookie: string) => pedirCrudo(ctx.app, 'GET', ruta, { cookie });
  const idsDe = (condicion: (caso: Caso) => boolean): string[] =>
    ordenar(CLAVES.filter((clave) => condicion(casos[clave])).map((clave) => casos[clave].id));

  describe('la lista de cada clase en GET /api/mi-horario', () => {
    it('E1 ve sus dos clases activas (no la inactiva) y en c1 exactamente a los alumnos a, c y h; en c1b, a j', async () => {
      const respuesta = await pedir(RUTA_MI_HORARIO, sesiones.e1);

      const horario = horarioDe(respuesta);
      expect(horario.clases.map((clase) => clase.id)).toEqual([esc.c1.id, esc.c1b.id]);
      expect(idsDeLaClase(horario, esc.c1.id)).toEqual(ordenar([casos.a.id, casos.c.id, casos.h.id]));
      expect(idsDeLaClase(horario, esc.c1b.id)).toEqual([casos.j.id]);
      expect(horario.clases.find((clase) => clase.id === esc.c1.id)?.inscritos).toBe(3);
      expect(idsDeAlumnosDelHorario(horario)).toEqual(idsDe((caso) => caso.deE1));
      expect(respuesta.texto, 'la clase inactiva no sale').not.toContain(claseInactiva);
    });

    it('E2 ve en c2 exactamente a los alumnos b y c, y en c2b a nadie', async () => {
      const respuesta = await pedir(RUTA_MI_HORARIO, sesiones.e2);

      const horario = horarioDe(respuesta);
      expect(horario.clases.map((clase) => clase.id)).toEqual([esc.c2.id, esc.c2b.id]);
      expect(idsDeLaClase(horario, esc.c2.id)).toEqual(ordenar([casos.b.id, casos.c.id]));
      expect(idsDeLaClase(horario, esc.c2b.id)).toEqual([]);
      expect(idsDeAlumnosDelHorario(horario)).toEqual(idsDe((caso) => caso.deE2));
    });

    it('el cuerpo de E1 no menciona por apellido a ninguno de los que no son suyos, y el de E2 tampoco', async () => {
      const deE1 = await pedir(RUTA_MI_HORARIO, sesiones.e1);
      const deE2 = await pedir(RUTA_MI_HORARIO, sesiones.e2);

      for (const clave of CLAVES) {
        const caso = casos[clave];
        if (!caso.deE1) expect(deE1.texto, `E1 no ve a «${DESCRIPCION[clave]}»`).not.toContain(caso.apellidos);
        if (!caso.deE2) expect(deE2.texto, `E2 no ve a «${DESCRIPCION[clave]}»`).not.toContain(caso.apellidos);
      }
    });

    it('un entrenador sin clases (E3) recibe la lista vacía y ningún alumno', async () => {
      const respuesta = await pedir(RUTA_MI_HORARIO, sesiones.e3);

      const horario = horarioDe(respuesta);
      expect(horario.clases).toEqual([]);
      for (const clave of CLAVES) expect(respuesta.texto).not.toContain(casos[clave].apellidos);
    });
  });

  describe('GET /api/mis-alumnos/{id} y GET /api/mis-alumnos/{id}/asistencias', () => {
    /** La ficha: 404 para quien no es visible; si no, 200, con clases solo cuando es su alumno (041a, criterios 2 y 3). */
    async function comprobarFicha(caso: Caso, cookie: string, esSuyo: boolean, contexto: string): Promise<void> {
      const respuesta = await pedir(rutaMiAlumno(caso.id), cookie);
      const detalle = `${contexto} — ficha: ${respuesta.texto.slice(0, 200)}`;
      if (!caso.visible) {
        expect([respuesta.status, codigoDe(respuesta)], detalle).toEqual([404, 'NO_ENCONTRADO']);
        return;
      }
      expect(respuesta.status, detalle).toBe(200);
      const clases = fichaDelEntrenadorDe(respuesta).clases;
      if (esSuyo) expect(clases.length, detalle).toBeGreaterThan(0);
      else expect(clases, detalle).toEqual([]);
    }

    /** La asistencia sigue siendo de sus clases (041a, criterio 5): 200 solo para su alumno. */
    async function comprobarAsistencia(caso: Caso, cookie: string, esSuyo: boolean, contexto: string): Promise<void> {
      for (const ruta of [rutaMiAsistencia(caso.id), rutaMiAsistencia(caso.id, '2026-11')]) {
        const respuesta = await pedir(ruta, cookie);
        const detalle = `${contexto} — ${ruta}: ${respuesta.texto.slice(0, 200)}`;
        if (esSuyo) expect(respuesta.status, detalle).toBe(200);
        else expect([respuesta.status, codigoDe(respuesta)], detalle).toEqual([404, 'NO_ENCONTRADO']);
      }
    }

    it.each(CLAVES)(
      '%s: la ficha responde 200 a los dos si es visible (clases solo para quien es su entrenador) y la asistencia solo a quien es su alumno; 404 en lo demás',
      async (clave) => {
        const caso = casos[clave];
        for (const [entrenador, cookie, esSuyo] of [
          ['E1', sesiones.e1, caso.deE1],
          ['E2', sesiones.e2, caso.deE2],
        ] as const) {
          const contexto = `${DESCRIPCION[clave]} — ${entrenador}`;
          await comprobarFicha(caso, cookie, esSuyo, contexto);
          await comprobarAsistencia(caso, cookie, esSuyo, contexto);
        }
      },
    );

    it('E3, sin clases, ve la ficha de cualquier alumno visible sin clases, 404 con un CLIENTE o un INACTIVO, y ninguna asistencia', async () => {
      for (const clave of CLAVES) {
        const contexto = `${DESCRIPCION[clave]} — E3`;
        await comprobarFicha(casos[clave], sesiones.e3, false, contexto);
        await comprobarAsistencia(casos[clave], sesiones.e3, false, contexto);
      }
    });
  });
});
