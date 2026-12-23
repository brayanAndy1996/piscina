// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 6; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): los triggers de cierre comparan con la `hora_inicio` de la fila, también sin clase (antes solo miraban las filas con `clase_id`): las filas llevan nivel y hora y se suman los casos sin clase. No se quitó ni se cambió ninguna comprobación.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import { crearCajaDePrueba } from '../../utilidades/caja';
import {
  ANTES,
  AL_ACTUALIZAR,
  AL_BORRAR,
  AL_INSERTAR,
  POR_FILA,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import {
  type AlumnoDeAsistencia,
  filaAsistenciaValida,
  insertarAsistencia,
  leerAsistencias,
  LUNES,
} from '../../utilidades/escenario-asistencia';
import {
  exigirTablaDeCierres,
  leerCierrePorId,
  leerCierres,
  sembrarCierre,
  vaciarCierres,
} from '../../utilidades/escenario-cierres';
import { sembrarClase } from '../../utilidades/escenario-clases-particulares';
import { filaInasistenciaValida, insertarInasistencia, leerInasistencias } from '../../utilidades/escenario-faltas';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { crearAlumnoDeNoviembre } from '../../utilidades/escenario-renovacion';

// Criterio 2 (crítico, HU-41): dos triggers (`SECURITY INVOKER`, `SET search_path = pg_catalog, public`, `REVOKE ALL … FROM PUBLIC` en sus funciones): `cierres_transiciones` (`BEFORE UPDATE`, por fila: solo `VIGENTE → ANULADO`; un `ANULADO` no cambia nunca, ni con un `UPDATE` sin cambios;
// `fecha`, `todo_el_dia`, las horas, `motivo`, `detalle`, `registrado_por` y `registrado_en` no cambian; si no, 23514 con el nombre del trigger) y `cierres_sin_superposicion` (`BEFORE INSERT`, por fila: rechaza con 23514 un cierre cuyo intervalo se cruza con el de otro cierre `VIGENTE` de la misma academia y fecha: todo
// el día con cualquier franja; 08:00–10:00 con 09:00–11:00; no 08:00–10:00 con 10:00–12:00). Criterio 3 (crítico, D-08, D-16, RN-33): los triggers `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` (`BEFORE INSERT`, por fila, con las mismas reglas de función) responden 23514 a una fila con `clase_id` cuya
// ocurrencia de `fecha` se cruza con un cierre `VIGENTE` de la misma academia; las filas `PARTICULAR` sin `clase_id` no se miran (DR-6); un cierre de otra academia en la misma fecha no la rechaza. Prueba como app y como dueño, cada caso.
// Lecturas estrictas elegidas: (1) «con el nombre del trigger» es `constraint = <trigger>` en el error de PostgreSQL (como en la 016); (2) como app solo se prueban las transiciones que pasan por columnas que la app puede cambiar (`estado` y las de la anulación): el `UPDATE` de las demás columnas congeladas lo
// rechaza el privilegio (42501, criterio 1) y se prueba como dueño; (3) cada caso usa una fecha distinta (o un alumno nuevo) para que no intervengan ni el trigger de superposición ni los únicos de la asistencia y la falta; (4) los alumnos se siembran como dueño con la matrícula de noviembre y la clase de los
// lunes de las 18:00, y la fecha de las filas es el lunes 16/11/2026 (`LUNES`): la ocurrencia es de 18:00 a 19:00; (5) la fila `PARTICULAR` solo se prueba como dueño (su asistencia exige que la clase pase por `REALIZADA` en la misma transacción, criterio 29 de la 016).

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

interface Funcion {
  tabla: string;
  trigger: string;
  insertar: boolean;
}

const TRIGGERS: readonly Funcion[] = [
  { tabla: 'cierres', trigger: 'cierres_transiciones', insertar: false },
  { tabla: 'cierres', trigger: 'cierres_sin_superposicion', insertar: true },
  { tabla: 'asistencias', trigger: 'asistencias_fuera_de_cierre', insertar: true },
  { tabla: 'inasistencias', trigger: 'inasistencias_fuera_de_cierre', insertar: true },
];

describe.each(TRIGGERS)(
  'criterio 2 y 3: el trigger $trigger de $tabla existe y es seguro',
  ({ tabla, trigger, insertar }) => {
    beforeEach(exigirTablaDeCierres);

    it('es BEFORE por fila, de INSERT o de UPDATE según corresponde (no de DELETE), un trigger común y habilitado para el dueño también', async () => {
      const encontrado = (await triggersDe(tabla)).find((t) => t.nombre === trigger);

      expect(encontrado, `falta el trigger ${trigger}`).toBeDefined();
      expect(encontrado!.tipo & POR_FILA, 'por fila').toBeTruthy();
      expect(encontrado!.tipo & ANTES, 'BEFORE').toBeTruthy();
      expect(encontrado!.tipo & (insertar ? AL_INSERTAR : AL_ACTUALIZAR), insertar ? 'INSERT' : 'UPDATE').toBeTruthy();
      expect(encontrado!.tipo & (insertar ? AL_ACTUALIZAR : AL_INSERTAR), 'solo del evento que le toca').toBeFalsy();
      expect(encontrado!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
      expect(encontrado!.es_restriccion).toBe(false);
      expect(encontrado!.habilitado).toBe('O');
    });

    it('su función es SECURITY INVOKER, con search_path = pg_catalog, public y sin EXECUTE para PUBLIC', async () => {
      const encontrado = (await triggersDe(tabla)).find((t) => t.nombre === trigger);

      expect(encontrado, `falta el trigger ${trigger}`).toBeDefined();
      expect(encontrado!.security_definer, `${encontrado!.funcion} no es SECURITY DEFINER`).toBe(false);
      expect(encontrado!.configuracion ?? [], `${encontrado!.funcion} fija su search_path`).toContain(
        'search_path=pg_catalog, public',
      );
      expect(encontrado!.ejecuta_public, `${encontrado!.funcion}: REVOKE ALL … FROM PUBLIC`).toBe(false);
    });
  },
);

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 2: transiciones y superposición
// ---------------------------------------------------------------------------------------------------------------------

const ANULACION = `estado = 'ANULADO'::estado_cierre, anulado_por = {ADMIN}::uuid, anulado_en = {LUEGO}::timestamptz, motivo_anulacion = 'Se anuló por una prueba', actualizado_en = {LUEGO}::timestamptz`;
const LUEGO = '2026-11-10T21:00:00.000Z';

describe.each(ROLES)('criterio 2: transiciones de cierres_transiciones, como %s', (rol) => {
  let e: EscenarioPagos;
  let dia = 0;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeCierres);

  /** Una fecha distinta en cada caso (desde el 1/3/2031): los cierres vigentes de un mismo día que se cruzan los rechaza el otro trigger. */
  const fechaNueva = (): string => new Date(Date.UTC(2031, 2, 1 + dia++)).toISOString().slice(0, 10);

  /** `UPDATE cierres SET <asignaciones> WHERE id = $1`; en las asignaciones, `{ADMIN}`, `{SECRETARIA}` y `{LUEGO}` se reemplazan por el administrador de A, la secretaria de A y el instante. Devuelve las filas afectadas. */
  async function actualizar(id: string, asignaciones: string): Promise<number> {
    const cuerpo = asignaciones
      .replaceAll('{ADMIN}', `'${e.adminA.id}'`)
      .replaceAll('{SECRETARIA}', `'${e.secretariaA.id}'`)
      .replaceAll('{LUEGO}', `'${LUEGO}'`);
    const resultado = await ejecutarComo(
      rol,
      `UPDATE cierres SET ${cuerpo} WHERE academia_id = $2::uuid AND id = $1::uuid`,
      [id, e.A.id],
      { academiaId: e.A.id },
    );
    return resultado.rowCount ?? 0;
  }

  it('criterio 2: VIGENTE → ANULADO con su anulación se acepta', async () => {
    const cierre = await sembrarCierre({ e }, { fecha: fechaNueva() });

    expect(await actualizar(cierre.id, ANULACION)).toBe(1);

    expect(await leerCierrePorId(e.A.id, cierre.id)).toMatchObject({
      estado: 'ANULADO',
      anulado_por: e.adminA.id,
      motivo_anulacion: 'Se anuló por una prueba',
    });
  });

  it('criterio 2: un ANULADO no vuelve a VIGENTE, ni cambia su motivo de anulación, ni cambia con un UPDATE sin cambios; el trigger responde 23514 y la fila queda como estaba', async () => {
    for (const [nombre, asignaciones] of [
      [
        'ANULADO → VIGENTE',
        `estado = 'VIGENTE'::estado_cierre, anulado_por = NULL, anulado_en = NULL, motivo_anulacion = NULL, actualizado_en = {LUEGO}::timestamptz`,
      ],
      [
        'cambiar el motivo de la anulación',
        `motivo_anulacion = 'Otro motivo distinto', actualizado_en = {LUEGO}::timestamptz`,
      ],
      ['un UPDATE sin cambios', 'estado = estado'],
      ['un UPDATE de actualizado_en', 'actualizado_en = {LUEGO}::timestamptz'],
    ] as const) {
      const cierre = await sembrarCierre({ e }, { fecha: fechaNueva(), estado: 'ANULADO' });
      const antes = await leerCierrePorId(e.A.id, cierre.id);

      await expect(actualizar(cierre.id, asignaciones), nombre).rejects.toMatchObject({
        code: '23514',
        constraint: 'cierres_transiciones',
      });

      expect(await leerCierrePorId(e.A.id, cierre.id), nombre).toEqual(antes);
    }
  });

  it('criterio 2: una anulación incoherente (sin motivo, o con un VIGENTE que lleva anulación) no cambia la fila', async () => {
    const cierre = await sembrarCierre({ e }, { fecha: fechaNueva() });
    const antes = await leerCierrePorId(e.A.id, cierre.id);

    await expect(
      actualizar(
        cierre.id,
        `estado = 'ANULADO'::estado_cierre, anulado_por = {ADMIN}::uuid, anulado_en = {LUEGO}::timestamptz`,
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(actualizar(cierre.id, `anulado_por = {ADMIN}::uuid`)).rejects.toMatchObject({ code: '23514' });

    expect(await leerCierrePorId(e.A.id, cierre.id)).toEqual(antes);
  });

  if (rol === 'propietario') {
    it.each([
      ['fecha', `fecha = DATE '2031-12-31'`],
      ['todo_el_dia', `todo_el_dia = true, hora_inicio = NULL, hora_fin = NULL`],
      ['hora_inicio', `hora_inicio = TIME '09:00'`],
      ['hora_fin', `hora_fin = TIME '12:00'`],
      ['motivo', `motivo = 'MANTENIMIENTO'::motivo_cierre`],
      ['detalle', `detalle = 'Un detalle nuevo'`],
      ['registrado_por', `registrado_por = {SECRETARIA}::uuid`],
      [
        'registrado_en',
        `registrado_en = TIMESTAMPTZ '2026-11-09 10:00:00-05', actualizado_en = TIMESTAMPTZ '2026-11-09 10:00:00-05'`,
      ],
    ])(
      'criterio 2: %s de un cierre VIGENTE no cambia: el trigger responde 23514 y la fila queda como estaba',
      async (columna, asignaciones) => {
        const cierre = await sembrarCierre({ e }, { fecha: fechaNueva(), horaInicio: '10:00', horaFin: '11:00' });
        const antes = await leerCierrePorId(e.A.id, cierre.id);

        await expect(actualizar(cierre.id, asignaciones), `cambiar ${columna}`).rejects.toMatchObject({
          code: '23514',
          constraint: 'cierres_transiciones',
        });

        expect(await leerCierrePorId(e.A.id, cierre.id)).toEqual(antes);
      },
    );
  }
});

describe.each(ROLES)('criterio 2: superposición de cierres_sin_superposicion, como %s', (rol) => {
  let e: EscenarioPagos;
  let dia = 0;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeCierres);

  const fechaNueva = (): string => new Date(Date.UTC(2032, 2, 1 + dia++)).toISOString().slice(0, 10);

  type Franja = { todoElDia: true } | { horaInicio: string; horaFin: string };

  async function insertar(academia: 'A' | 'B', fecha: string, franja: Franja): Promise<void> {
    const esB = academia === 'B';
    const academiaId = esB ? e.B.id : e.A.id;
    const todoElDia = 'todoElDia' in franja;
    await ejecutarComo(
      rol,
      `INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
       VALUES (gen_random_uuid(), $1::uuid, $2::date, $3::boolean, $4::time(0), $5::time(0), 'FERIADO', 'VIGENTE', $6::uuid, TIMESTAMPTZ '2026-11-10 10:00:00-05', gen_random_uuid(), TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [
        academiaId,
        fecha,
        todoElDia,
        'horaInicio' in franja ? franja.horaInicio : null,
        'horaFin' in franja ? franja.horaFin : null,
        esB ? e.adminB.id : e.adminA.id,
      ],
      { academiaId },
    );
  }

  const franja = (horaInicio: string, horaFin: string): Franja => ({ horaInicio, horaFin });
  const TODO: Franja = { todoElDia: true };

  it.each([
    ['todo el día con una franja', TODO, franja('10:00', '11:00')],
    ['una franja con todo el día', franja('10:00', '11:00'), TODO],
    ['todo el día con todo el día', TODO, TODO],
    ['08:00–10:00 con 09:00–11:00', franja('08:00', '10:00'), franja('09:00', '11:00')],
    ['09:00–11:00 con 08:00–10:00', franja('09:00', '11:00'), franja('08:00', '10:00')],
    ['08:00–12:00 con 09:00–10:00 (una dentro de la otra)', franja('08:00', '12:00'), franja('09:00', '10:00')],
    ['09:00–10:00 con 08:00–12:00 (una dentro de la otra)', franja('09:00', '10:00'), franja('08:00', '12:00')],
    ['08:00–10:00 con 08:00–10:00 (la misma)', franja('08:00', '10:00'), franja('08:00', '10:00')],
    ['19:00–20:00 con 08:00–20:00', franja('19:00', '20:00'), franja('08:00', '20:00')],
  ] as [string, Franja, Franja][])(
    'criterio 2: un cierre vigente de %s en la misma academia y fecha se rechaza con 23514 por cierres_sin_superposicion',
    async (_nombre, existente, nuevo) => {
      const fecha = fechaNueva();
      await insertar('A', fecha, existente);
      const antes = (await leerCierres(e.A.id)).length;

      await expect(insertar('A', fecha, nuevo)).rejects.toMatchObject({
        code: '23514',
        constraint: 'cierres_sin_superposicion',
      });

      expect(await leerCierres(e.A.id)).toHaveLength(antes);
    },
  );

  it.each([
    [
      '08:00–10:00 con 10:00–12:00 (una termina cuando empieza la otra)',
      franja('08:00', '10:00'),
      franja('10:00', '12:00'),
    ],
    [
      '10:00–12:00 con 08:00–10:00 (una termina cuando empieza la otra)',
      franja('10:00', '12:00'),
      franja('08:00', '10:00'),
    ],
    ['08:00–12:00 con 12:00–20:00 (dos cierres seguidos)', franja('08:00', '12:00'), franja('12:00', '20:00')],
  ] as [string, Franja, Franja][])('criterio 2: %s se aceptan', async (_nombre, existente, nuevo) => {
    const fecha = fechaNueva();
    await insertar('A', fecha, existente);

    await insertar('A', fecha, nuevo);

    expect((await leerCierres(e.A.id)).filter((c) => c.fecha === fecha)).toHaveLength(2);
  });

  it('criterio 2: el mismo horario otro día, o el de una academia distinta el mismo día, no se cruza', async () => {
    const fecha = fechaNueva();
    await insertar('A', fecha, TODO);

    await insertar('A', fechaNueva(), TODO);
    await insertar('B', fecha, TODO);

    expect((await leerCierres(e.B.id)).some((c) => c.fecha === fecha)).toBe(true);
  });

  it('criterio 2: un cierre anulado no cuenta para la superposición', async () => {
    const fecha = fechaNueva();
    await sembrarCierre({ e }, { fecha, horaInicio: '08:00', horaFin: '10:00', estado: 'ANULADO' });

    await insertar('A', fecha, franja('09:00', '11:00'));

    expect((await leerCierres(e.A.id)).filter((c) => c.fecha === fecha && c.estado === 'VIGENTE')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 3: ninguna asistencia ni falta en una ocurrencia cerrada, en la base
// ---------------------------------------------------------------------------------------------------------------------

describe.each(ROLES)('criterio 3: asistencias_fuera_de_cierre e inasistencias_fuera_de_cierre, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(async () => {
    await exigirTablaDeCierres();
    // Cada caso parte sin cierres: el del caso anterior (por ejemplo, el de todo el día del mismo lunes) rechazaría las filas del siguiente.
    await vaciarCierres();
  });

  /** Un alumno de A con la matrícula de noviembre y la clase de los lunes de las 18:00 (sembrado como dueño), nuevo en cada caso. */
  const alumnoNuevo = (): Promise<AlumnoDeAsistencia> =>
    crearAlumnoDeNoviembre(undefined, { e }, { claseIds: [e.lunes.id] });

  const padres = (alumno: AlumnoDeAsistencia) => ({
    alumnoId: alumno.alumnoId,
    matriculaId: alumno.matriculaId,
    claseId: e.lunes.id,
    usuarioId: e.secretariaA.id,
  });

  /** Una fila de un horario sin clase a las 18:00 (038a, criterio 6). */
  const SIN_CLASE = { clase_id: null, nivel: 'BASICO', hora_inicio: '18:00' } as const;

  const intentos = {
    asistencia: {
      trigger: 'asistencias_fuera_de_cierre',
      insertar: (alumno: AlumnoDeAsistencia, sobre: Record<string, unknown> = {}) =>
        insertarAsistencia(rol, e.A.id, filaAsistenciaValida(padres(alumno), { fecha: LUNES, ...sobre })),
      cuantas: async (alumno: AlumnoDeAsistencia) =>
        (await leerAsistencias(e.A.id)).filter((fila) => fila.alumno_id === alumno.alumnoId).length,
    },
    falta: {
      trigger: 'inasistencias_fuera_de_cierre',
      insertar: (alumno: AlumnoDeAsistencia, sobre: Record<string, unknown> = {}) =>
        insertarInasistencia(rol, e.A.id, filaInasistenciaValida(padres(alumno), { fecha: LUNES, ...sobre })),
      cuantas: async (alumno: AlumnoDeAsistencia) =>
        (await leerInasistencias(e.A.id)).filter((fila) => fila.alumno_id === alumno.alumnoId).length,
    },
  } as const;

  describe.each(['asistencia', 'falta'] as const)(
    'la fila de una %s del lunes 16/11 (clase de 18:00 a 19:00)',
    (que) => {
      const { trigger, insertar, cuantas } = intentos[que];

      it.each([
        ['un cierre de 18:00 a 19:00 (la misma hora)', { horaInicio: '18:00', horaFin: '19:00' }],
        ['un cierre de todo el día', { todoElDia: true }],
        ['un cierre de 17:00 a 19:00 (que la contiene)', { horaInicio: '17:00', horaFin: '19:00' }],
        ['un cierre de 08:00 a 20:00', { horaInicio: '08:00', horaFin: '20:00' }],
      ])('con %s vigente se rechaza con 23514 por el trigger y no se escribe nada', async (_nombre, cierre) => {
        await sembrarCierre({ e }, { fecha: LUNES, ...cierre });
        const alumno = await alumnoNuevo();

        await expect(insertar(alumno)).rejects.toMatchObject({ code: '23514', constraint: trigger });

        expect(await cuantas(alumno)).toBe(0);
      });

      it.each([
        ['un cierre de 19:00 a 20:00 (empieza cuando termina la clase)', { horaInicio: '19:00', horaFin: '20:00' }],
        ['un cierre de 08:00 a 18:00 (termina cuando empieza la clase)', { horaInicio: '08:00', horaFin: '18:00' }],
        [
          'un cierre de 18:00 a 19:00 del lunes siguiente',
          { fecha: '2026-11-23', horaInicio: '18:00', horaFin: '19:00' },
        ],
        ['un cierre anulado de todo el día', { todoElDia: true, estado: 'ANULADO' as const }],
      ])('con %s se acepta', async (_nombre, cierre) => {
        await sembrarCierre({ e }, { fecha: LUNES, ...cierre });
        const alumno = await alumnoNuevo();

        await insertar(alumno);

        expect(await cuantas(alumno)).toBe(1);
      });

      it('un cierre de todo el día de otra academia en la misma fecha no la rechaza', async () => {
        await sembrarCierre({ e }, { academia: 'B', fecha: LUNES, todoElDia: true });
        const alumno = await alumnoNuevo();

        await insertar(alumno);

        expect(await cuantas(alumno)).toBe(1);
      });

      it.each([
        ['de 18:00 a 19:00', { horaInicio: '18:00', horaFin: '19:00' }],
        ['de todo el día', { todoElDia: true }],
      ])(
        'sin clase (038a), con un cierre %s vigente también se rechaza con 23514 por el trigger',
        async (_nombre, cierre) => {
          await sembrarCierre({ e }, { fecha: LUNES, ...cierre });
          const alumno = await alumnoNuevo();

          await expect(insertar(alumno, SIN_CLASE)).rejects.toMatchObject({ code: '23514', constraint: trigger });

          expect(await cuantas(alumno)).toBe(0);
        },
      );

      it('sin clase (038a), con un cierre de 19:00 a 20:00 (empieza cuando termina su hora) se acepta', async () => {
        await sembrarCierre({ e }, { fecha: LUNES, horaInicio: '19:00', horaFin: '20:00' });
        const alumno = await alumnoNuevo();

        await insertar(alumno, SIN_CLASE);

        expect(await cuantas(alumno)).toBe(1);
      });

      it('sin ningún cierre se acepta (las filas de la 009 siguen valiendo)', async () => {
        const alumno = await alumnoNuevo();

        await insertar(alumno);

        expect(await cuantas(alumno)).toBe(1);
      });
    },
  );
});

describe('criterio 3: las filas PARTICULAR sin clase_id no se miran (DR-6)', () => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    await crearCajaDePrueba(e.A.id, e.secretariaA.id);
  });
  beforeEach(exigirTablaDeCierres);

  it('una clase particular REALIZADA con su asistencia en una franja de un cierre de todo el día se siembra (como dueño) sin que el trigger la rechace', async () => {
    await sembrarCierre({ e }, { fecha: '2026-12-15', todoElDia: true });

    const clase = await sembrarClase({ e }, { estado: 'REALIZADA', fecha: '2026-12-15', horaInicio: '10:00' });

    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT count(*)::int AS n FROM asistencias WHERE academia_id = $1::uuid AND clase_particular_id = $2::uuid AND clase_id IS NULL AND tipo = 'PARTICULAR'`,
      [e.A.id, clase.id],
      { academiaId: e.A.id },
    );
    expect((rows[0] as { n: number }).n).toBe(1);
  });
});
