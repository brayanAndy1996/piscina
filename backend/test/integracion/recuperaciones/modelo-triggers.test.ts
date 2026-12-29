// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3): no hay recuperaciones en domingo; la «otra fecha» de los casos pasa del domingo (sábado + 1) al viernes (sábado − 1). No cambia ninguna comprobación.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 6; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): la falta es única por alumno, fecha y hora (antes por alumno, clase y fecha): la segunda falta sigue respondiendo 23505, sin fijar el nombre del único. No se quitó ni se cambió nada más.
// Actualizada por la 017b, ronda 1 (spec 017-dias-cierre-recuperacion, criterio 41, D-33, A7 y A9, aprobados por Bryan el 05/12/2026): (A7) el caso «la asistencia de la recuperación cuenta para "una por día"» pasa a exigir que una `NORMAL` del mismo día se acepte y que una segunda `RECUPERACION` de la misma clase y fecha responda 23505 `asistencias_una_por_recuperacion_key`; la parte de `inasistencias_una_por_clase_key` no cambia. (A9) el caso «una asistencia de otra clase ese día, o de la misma clase otro día, no impide anular» siembra esas dos asistencias como `NORMAL` (eran `RECUPERACION` sin recuperación vigente, que el trigger nuevo `asistencias_recuperacion_coherente` rechaza). No se quitó ni se cambió nada más.
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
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
  desactivarClase,
  filaAsistenciaValida,
  insertarAsistencia,
  leerAsistencias,
} from '../../utilidades/escenario-asistencia';
import { anularCierreComoDueno, leerCierrePorId, sembrarCierre } from '../../utilidades/escenario-cierres';
import {
  exigirTablaDeRecuperaciones,
  leerRecuperaciones,
  sembrarRecuperacion,
  vaciarRecuperacionesYCierres,
} from '../../utilidades/escenario-recuperaciones';
import { filaInasistenciaValida, insertarInasistencia, leerInasistencias } from '../../utilidades/escenario-faltas';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { crearAlumnoDeNoviembre } from '../../utilidades/escenario-renovacion';

// Criterio 23 (crítico, HU-41, RN-33, D-23), en lo que deciden los triggers: `recuperaciones_cierre_coherente` (`BEFORE INSERT OR UPDATE`, por fila, reglas de función del criterio 2): el cierre está `VIGENTE` y la clase es una de sus clases afectadas; la `fecha` es del mismo mes que la del cierre y su día ISO no es el `dia_semana` de la clase; la ventana no se cruza con un cierre
// vigente; `cierre_id` y `clase_id` no cambian; y no cambia `fecha` ni las horas si ya hay una asistencia o una falta de esa clase en la fecha anterior (si no, 23514); `cierres_sin_superposicion` (criterio 2, [017b]): un cierre no se cruza con la ventana de una recuperación vigente; `cierres_anulacion_sin_asistencias` (`BEFORE UPDATE` de `cierres`): no se anula un cierre si hay una asistencia o una falta
// en la fecha y la clase de una de sus recuperaciones (23514). Criterios 3 y 24 [017b]: los triggers `asistencias_fuera_de_cierre` e `inasistencias_fuera_de_cierre` comparan una fila de una recuperación vigente con la ventana de la recuperación y no con las horas de la clase; `asistencias_un_dia_key` e `inasistencias_una_por_clase_key` siguen valiendo (desde la ronda 1, D-33, la asistencia de la recuperación no cuenta para «una por día»: criterio 41).
// Lecturas estrictas elegidas: (1) «con el nombre del trigger» es `constraint = <trigger>` en el error de PostgreSQL (como en la 017a); (2) la clase afectada es la de los lunes de las 18:00 de A (`e.lunes`), el cierre es de 18:00 a 19:00 del lunes de una ranura y la recuperación es el sábado de esa semana a las 10:00 (el mismo mes, otro día de la semana); (3) cada caso usa su propia ranura (un lunes de 2033 en adelante, cada cuatro semanas, con el día del mes entre el 9 y el 20) para que
// las filas de otros casos no intervengan; los casos de fin y principio de mes usan fechas fijas de 2031 y vacían antes los cierres y las recuperaciones; (4) una recuperación de un cierre anulado «deja de valer» (definición): las filas de esa clase y fecha se juzgan otra vez con las horas de la clase; (5) como app solo se cambian las columnas que la app puede cambiar (`fecha`, `hora_inicio`, `hora_fin`, `actualizado_por` y `actualizado_en`): `cierre_id` y `clase_id` se prueban como dueño.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

interface Funcion {
  tabla: string;
  trigger: string;
  insertar: boolean;
  actualizar: boolean;
}

const TRIGGERS: readonly Funcion[] = [
  { tabla: 'recuperaciones_cierre', trigger: 'recuperaciones_cierre_coherente', insertar: true, actualizar: true },
  { tabla: 'cierres', trigger: 'cierres_anulacion_sin_asistencias', insertar: false, actualizar: true },
  { tabla: 'cierres', trigger: 'cierres_sin_superposicion', insertar: true, actualizar: false },
  { tabla: 'asistencias', trigger: 'asistencias_fuera_de_cierre', insertar: true, actualizar: false },
  { tabla: 'inasistencias', trigger: 'inasistencias_fuera_de_cierre', insertar: true, actualizar: false },
];

describe.each(TRIGGERS)(
  'criterios 2, 3 y 23: el trigger $trigger de $tabla existe y es seguro',
  ({ tabla, trigger, insertar, actualizar }) => {
    beforeEach(exigirTablaDeRecuperaciones);

    it('es BEFORE por fila, del evento que le toca (no de DELETE), un trigger común y habilitado para el dueño también', async () => {
      const encontrado = (await triggersDe(tabla)).find((t) => t.nombre === trigger);

      expect(encontrado, `falta el trigger ${trigger}`).toBeDefined();
      expect(encontrado!.tipo & POR_FILA, 'por fila').toBeTruthy();
      expect(encontrado!.tipo & ANTES, 'BEFORE').toBeTruthy();
      expect(Boolean(encontrado!.tipo & AL_INSERTAR), 'INSERT').toBe(insertar);
      expect(Boolean(encontrado!.tipo & AL_ACTUALIZAR), 'UPDATE').toBe(actualizar);
      expect(encontrado!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
      expect(encontrado!.es_restriccion).toBe(false);
      expect(encontrado!.habilitado).toBe('O');
    });

    it('su función es SECURITY INVOKER, con search_path = pg_catalog, public y sin EXECUTE para PUBLIC (también la nueva versión de las funciones de la 017a)', async () => {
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
// Utilidades de los casos
// ---------------------------------------------------------------------------------------------------------------------

const DIA = 24 * 60 * 60 * 1000;
const texto = (fecha: Date): string => fecha.toISOString().slice(0, 10);
const sumar = (fecha: string, dias: number): string => texto(new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * DIA));
let contadorDeRanuras = 0;

/** Un lunes de 2033 en adelante (cada cuatro semanas, con el día del mes entre el 9 y el 20) y el sábado de esa semana (el mismo mes). */
function ranuraNueva(): { lunes: string; sabado: string } {
  for (;;) {
    const lunes = new Date(Date.UTC(2033, 0, 3 + 28 * contadorDeRanuras++));
    if (lunes.getUTCDate() < 9 || lunes.getUTCDate() > 20) continue;
    return { lunes: texto(lunes), sabado: sumar(texto(lunes), 5) };
  }
}

async function errorDe(operacion: Promise<unknown>): Promise<{ code?: string; constraint?: string } | undefined> {
  try {
    await operacion;
    return undefined;
  } catch (error) {
    return error as { code?: string; constraint?: string };
  }
}

/** Debe fallar con 23514 por el trigger (`constraint`) indicado. */
async function rechazadaPor(operacion: Promise<unknown>, trigger: string): Promise<void> {
  const error = await errorDe(operacion);
  expect(error, `debía fallar por ${trigger}`).toBeDefined();
  expect([error?.code, error?.constraint]).toEqual(['23514', trigger]);
}

const ASIGNADA = '2026-11-10T16:00:00.000Z';

// ---------------------------------------------------------------------------------------------------------------------
// recuperaciones_cierre_coherente
// ---------------------------------------------------------------------------------------------------------------------

describe.each(ROLES)('criterio 23: recuperaciones_cierre_coherente, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(async () => {
    await exigirTablaDeRecuperaciones();
    // Los casos de fin y principio de mes usan fechas fijas: cada caso parte sin cierres ni recuperaciones.
    await vaciarRecuperacionesYCierres();
  });

  /** El `INSERT` de una recuperación como `rol`. */
  function insertar(cierreId: string, claseId: string, fecha: string, horaInicio = '10:00'): Promise<unknown> {
    const fin = `${String(Number(horaInicio.slice(0, 2)) + 1).padStart(2, '0')}:00`;
    return ejecutarComo(
      rol,
      `INSERT INTO recuperaciones_cierre (id, academia_id, cierre_id, clase_id, fecha, hora_inicio, hora_fin, asignada_por, asignada_en, actualizado_por, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, $6::time(0), $7::time(0), $8::uuid, $9::timestamptz, $8::uuid, $9::timestamptz)`,
      [randomUUID(), e.A.id, cierreId, claseId, fecha, horaInicio, fin, e.adminA.id, ASIGNADA],
      { academiaId: e.A.id },
    );
  }

  const aceptada = async (operacion: Promise<unknown>, mensaje: string): Promise<void> => {
    expect(await errorDe(operacion), mensaje).toBeUndefined();
  };

  it('el cierre vigente y la clase afectada, con la fecha de otro día de la semana y del mismo mes, se aceptan', async () => {
    const { lunes, sabado } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '18:00', horaFin: '19:00' });

    await aceptada(insertar(cierre.id, e.lunes.id, sabado), 'la recuperación válida');

    expect(await leerRecuperaciones(e.A.id)).toHaveLength(1);
  });

  it('un cierre ANULADO se rechaza con 23514 por el trigger', async () => {
    const { lunes, sabado } = ranuraNueva();
    const cierre = await sembrarCierre(
      { e },
      { fecha: lunes, horaInicio: '18:00', horaFin: '19:00', estado: 'ANULADO' },
    );

    await rechazadaPor(insertar(cierre.id, e.lunes.id, sabado), 'recuperaciones_cierre_coherente');

    expect(await leerRecuperaciones(e.A.id)).toEqual([]);
  });

  it.each([
    ['una clase de otro día de la semana (la del martes de las 18:00)', 'martes', '18:00', '19:00'],
    [
      'una clase del mismo día que no cruza la franja del cierre (la del lunes de las 18:00 con un cierre de 19:00 a 20:00)',
      'lunes',
      '19:00',
      '20:00',
    ],
  ])('%s no es una clase afectada: 23514 por el trigger', async (_nombre, clase, horaInicio, horaFin) => {
    const { lunes, sabado } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio, horaFin });

    await rechazadaPor(
      insertar(cierre.id, clase === 'martes' ? e.martes.id : e.lunes.id, sabado),
      'recuperaciones_cierre_coherente',
    );
  });

  it('una clase desactivada tampoco es afectada: 23514 por el trigger, y la activa del mismo cierre se acepta', async () => {
    const { lunes, sabado } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '17:00', horaFin: '19:00' });
    await desactivarClase(e.A.id, e.lunes17.id);

    await rechazadaPor(insertar(cierre.id, e.lunes17.id, sabado), 'recuperaciones_cierre_coherente');
    await aceptada(insertar(cierre.id, e.lunes.id, sabado), 'la clase activa sigue valiendo');
  });

  it('un cierre de todo el día afecta a todas las clases de ese día de la semana', async () => {
    const { lunes, sabado } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, todoElDia: true });

    await aceptada(insertar(cierre.id, e.lunes.id, sabado), 'la de las 18:00');
    await aceptada(insertar(cierre.id, e.lunes08.id, sabado, '12:00'), 'la de las 08:00');
  });

  it('el mismo día de la semana de la clase (otro lunes del mes) se rechaza con 23514 por el trigger', async () => {
    const { lunes } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '18:00', horaFin: '19:00' });

    await rechazadaPor(insertar(cierre.id, e.lunes.id, sumar(lunes, 7)), 'recuperaciones_cierre_coherente');
    await rechazadaPor(insertar(cierre.id, e.lunes.id, sumar(lunes, -7)), 'recuperaciones_cierre_coherente');
  });

  it('antes y después del cierre, dentro del mes, se acepta; el último día del mes se acepta y el último del mes anterior y el primero del siguiente, no', async () => {
    // El martes 1/4/2031: la clase de los martes de las 18:00. El último día de abril (miércoles 30/4) es del mismo mes; el 31/3 y el 1/5 no.
    const cierreDeAbril = await sembrarCierre({ e }, { fecha: '2031-04-01', horaInicio: '18:00', horaFin: '19:00' });

    await rechazadaPor(insertar(cierreDeAbril.id, e.martes.id, '2031-03-31'), 'recuperaciones_cierre_coherente');
    await rechazadaPor(insertar(cierreDeAbril.id, e.martes.id, '2031-05-01'), 'recuperaciones_cierre_coherente');
    await aceptada(insertar(cierreDeAbril.id, e.martes.id, '2031-04-30'), 'el último día del mes');
    // El martes 6/5/2031: el jueves 1/5 es el primer día del mes (antes del cierre) y el miércoles 30/4, el último del mes anterior.
    const cierreDeMayo = await sembrarCierre({ e }, { fecha: '2031-05-06', horaInicio: '18:00', horaFin: '19:00' });

    await rechazadaPor(insertar(cierreDeMayo.id, e.martes.id, '2031-04-30'), 'recuperaciones_cierre_coherente');
    await aceptada(insertar(cierreDeMayo.id, e.martes.id, '2031-05-01'), 'el primer día del mes');
  });

  it('una ventana que se cruza con un cierre vigente (de la franja o de todo el día) se rechaza; la que lo toca sin cruzarlo y la de un cierre anulado se aceptan', async () => {
    const { lunes, sabado } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '18:00', horaFin: '19:00' });
    await sembrarCierre({ e }, { fecha: sabado, horaInicio: '10:00', horaFin: '12:00' });

    await rechazadaPor(insertar(cierre.id, e.lunes.id, sabado, '10:00'), 'recuperaciones_cierre_coherente');
    await rechazadaPor(insertar(cierre.id, e.lunes.id, sabado, '11:00'), 'recuperaciones_cierre_coherente');
    await aceptada(insertar(cierre.id, e.lunes.id, sabado, '09:00'), 'termina cuando empieza el cierre');
    const otro = ranuraNueva();
    const cierre2 = await sembrarCierre({ e }, { fecha: otro.lunes, horaInicio: '18:00', horaFin: '19:00' });
    await sembrarCierre({ e }, { fecha: otro.sabado, todoElDia: true });
    await sembrarCierre({ e }, { fecha: sumar(otro.sabado, -1), todoElDia: true, estado: 'ANULADO' });

    await rechazadaPor(insertar(cierre2.id, e.lunes.id, otro.sabado, '15:00'), 'recuperaciones_cierre_coherente');
    await aceptada(insertar(cierre2.id, e.lunes.id, sumar(otro.sabado, -1), '15:00'), 'el cierre anulado no cuenta');
  });

  it('el cierre y la clase de una recuperación no cambian (como dueño): 23514 por el trigger y la fila queda como estaba', async () => {
    if (rol !== 'propietario') return;
    const { lunes, sabado } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '18:00', horaFin: '19:00' });
    const otroCierre = await sembrarCierre({ e }, { fecha: sumar(lunes, 7), horaInicio: '18:00', horaFin: '19:00' });
    const recuperacion = await sembrarRecuperacion({ e }, { cierreId: cierre.id, claseId: e.lunes.id, fecha: sabado });
    const antes = await leerRecuperaciones(e.A.id);

    await rechazadaPor(
      ejecutarComo(
        rol,
        'UPDATE recuperaciones_cierre SET cierre_id = $2::uuid WHERE id = $1::uuid',
        [recuperacion.id, otroCierre.id],
        { academiaId: e.A.id },
      ),
      'recuperaciones_cierre_coherente',
    );
    await rechazadaPor(
      ejecutarComo(
        rol,
        'UPDATE recuperaciones_cierre SET clase_id = $2::uuid WHERE id = $1::uuid',
        [recuperacion.id, e.lunes17.id],
        { academiaId: e.A.id },
      ),
      'recuperaciones_cierre_coherente',
    );

    expect(await leerRecuperaciones(e.A.id)).toEqual(antes);
  });

  describe('el cambio de fecha y de hora', () => {
    const cambiar = (id: string, fecha: string, horaInicio: string) =>
      ejecutarComo(
        rol,
        `UPDATE recuperaciones_cierre SET fecha = $2::date, hora_inicio = $3::time(0), hora_fin = ($3::time(0) + interval '1 hour')::time(0), actualizado_por = $4::uuid, actualizado_en = $5::timestamptz
          WHERE academia_id = $6::uuid AND id = $1::uuid`,
        [id, fecha, horaInicio, e.adminA2.id, '2026-11-10T17:00:00.000Z', e.A.id],
        { academiaId: e.A.id },
      );

    async function armar() {
      const { lunes, sabado } = ranuraNueva();
      const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '18:00', horaFin: '19:00' });
      const recuperacion = await sembrarRecuperacion(
        { e },
        { cierreId: cierre.id, claseId: e.lunes.id, fecha: sabado, horaInicio: '10:00' },
      );
      const alumno = await crearAlumnoDeNoviembre(undefined, { e }, { claseIds: [e.lunes.id] });
      return { lunes, sabado, cierre, recuperacion, alumno };
    }

    const padres = (alumno: AlumnoDeAsistencia) => ({
      alumnoId: alumno.alumnoId,
      matriculaId: alumno.matriculaId,
      claseId: e.lunes.id,
      usuarioId: e.secretariaA.id,
    });

    it('sin asistencias ni faltas, la fecha y la hora cambian a otra fecha y hora válidas', async () => {
      const { sabado, recuperacion } = await armar();

      await aceptada(cambiar(recuperacion.id, sumar(sabado, -1), '12:00'), 'un cambio válido');

      expect((await leerRecuperaciones(e.A.id)).find((r) => r.id === recuperacion.id)).toMatchObject({
        fecha: sumar(sabado, -1),
        hora_inicio: '12:00',
        hora_fin: '13:00',
      });
    });

    it('con una asistencia de esa clase en la fecha anterior, la fecha y las horas no cambian (23514), y la fila queda como estaba', async () => {
      const { sabado, recuperacion, alumno } = await armar();
      await insertarAsistencia(
        'propietario',
        e.A.id,
        filaAsistenciaValida(padres(alumno), {
          fecha: sabado,
          llegada_en: enLima(sabado, '10:05'),
          registrado_en: enLima(sabado, '10:05'),
          tipo: 'RECUPERACION',
        }),
      );
      const antes = await leerRecuperaciones(e.A.id);

      await rechazadaPor(cambiar(recuperacion.id, sumar(sabado, -1), '10:00'), 'recuperaciones_cierre_coherente');
      await rechazadaPor(cambiar(recuperacion.id, sabado, '12:00'), 'recuperaciones_cierre_coherente');

      expect(await leerRecuperaciones(e.A.id)).toEqual(antes);
    });

    it('con una falta de esa clase en la fecha anterior, tampoco cambian', async () => {
      const { sabado, recuperacion, alumno } = await armar();
      await insertarInasistencia(
        'propietario',
        e.A.id,
        filaInasistenciaValida(padres(alumno), { fecha: sabado, registrada_en: enLima(sabado, '11:05') }),
      );
      const antes = await leerRecuperaciones(e.A.id);

      await rechazadaPor(cambiar(recuperacion.id, sumar(sabado, -1), '10:00'), 'recuperaciones_cierre_coherente');

      expect(await leerRecuperaciones(e.A.id)).toEqual(antes);
    });

    it('una asistencia de otra clase en esa fecha no impide el cambio', async () => {
      const { sabado, recuperacion } = await armar();
      const deOtraClase = await crearAlumnoDeNoviembre(undefined, { e }, { claseIds: [e.martes.id] });
      await insertarAsistencia(
        'propietario',
        e.A.id,
        filaAsistenciaValida(
          {
            alumnoId: deOtraClase.alumnoId,
            matriculaId: deOtraClase.matriculaId,
            claseId: e.martes.id,
            usuarioId: e.secretariaA.id,
          },
          { fecha: sabado, llegada_en: enLima(sabado, '10:05'), registrado_en: enLima(sabado, '10:05') },
        ),
      );

      await aceptada(cambiar(recuperacion.id, sumar(sabado, -1), '10:00'), 'otra clase');
    });

    it('la nueva fecha debe ser coherente: otro mes, el día de la semana de la clase o una ventana en un cierre vigente se rechazan con 23514', async () => {
      const { lunes, sabado, recuperacion } = await armar();
      await sembrarCierre({ e }, { fecha: sumar(sabado, -1), horaInicio: '14:00', horaFin: '16:00' });

      await rechazadaPor(cambiar(recuperacion.id, sumar(lunes, 40), '10:00'), 'recuperaciones_cierre_coherente');
      await rechazadaPor(cambiar(recuperacion.id, sumar(lunes, 7), '10:00'), 'recuperaciones_cierre_coherente');
      await rechazadaPor(cambiar(recuperacion.id, sumar(sabado, -1), '15:00'), 'recuperaciones_cierre_coherente');
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// cierres_sin_superposicion con las recuperaciones, y cierres_anulacion_sin_asistencias
// ---------------------------------------------------------------------------------------------------------------------

describe.each(ROLES)('criterios 2 y 23: los cierres y las recuperaciones, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeRecuperaciones);

  type Franja = { todoElDia: true } | { horaInicio: string; horaFin: string };

  /** Un `INSERT` de un cierre `VIGENTE` de A como `rol`. */
  function insertarCierre(fecha: string, franja: Franja): Promise<unknown> {
    const todoElDia = 'todoElDia' in franja;
    return ejecutarComo(
      rol,
      `INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
       VALUES (gen_random_uuid(), $1::uuid, $2::date, $3::boolean, $4::time(0), $5::time(0), 'FERIADO', 'VIGENTE', $6::uuid, TIMESTAMPTZ '2026-11-10 10:00:00-05', gen_random_uuid(), TIMESTAMPTZ '2026-11-10 10:00:00-05')`,
      [
        e.A.id,
        fecha,
        todoElDia,
        'horaInicio' in franja ? franja.horaInicio : null,
        'horaFin' in franja ? franja.horaFin : null,
        e.adminA.id,
      ],
      { academiaId: e.A.id },
    );
  }

  /** Un cierre del lunes de una ranura con la recuperación del sábado a las 10:00. */
  async function armar() {
    const { lunes, sabado } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '18:00', horaFin: '19:00' });
    const recuperacion = await sembrarRecuperacion(
      { e },
      { cierreId: cierre.id, claseId: e.lunes.id, fecha: sabado, horaInicio: '10:00' },
    );
    return { lunes, sabado, cierre, recuperacion };
  }

  /** `UPDATE` de la anulación de un cierre como `rol`. */
  const anular = (cierreId: string) =>
    ejecutarComo(
      rol,
      `UPDATE cierres SET estado = 'ANULADO'::estado_cierre, anulado_por = $2::uuid, anulado_en = TIMESTAMPTZ '2026-11-10 12:00:00-05', motivo_anulacion = 'Se anuló por una prueba', actualizado_en = TIMESTAMPTZ '2026-11-10 12:00:00-05'
        WHERE academia_id = $3::uuid AND id = $1::uuid`,
      [cierreId, e.adminA.id, e.A.id],
      { academiaId: e.A.id },
    );

  describe('cierres_sin_superposicion con la ventana de una recuperación vigente (criterio 2, 017b)', () => {
    it.each([
      ['todo el día', { todoElDia: true as const }],
      ['una franja que la contiene (09:00 a 12:00)', { horaInicio: '09:00', horaFin: '12:00' }],
      ['una franja que la cruza al principio (09:00 a 11:00)', { horaInicio: '09:00', horaFin: '11:00' }],
      ['una franja que la cruza al final (10:00 a 12:00)', { horaInicio: '10:00', horaFin: '12:00' }],
      ['la misma hora (10:00 a 11:00)', { horaInicio: '10:00', horaFin: '11:00' }],
    ])(
      'un cierre de %s el día de la recuperación se rechaza con 23514 por cierres_sin_superposicion',
      async (_nombre, franja) => {
        const { sabado } = await armar();

        await rechazadaPor(insertarCierre(sabado, franja), 'cierres_sin_superposicion');
      },
    );

    it.each([
      ['08:00 a 10:00 (termina cuando empieza la recuperación)', { horaInicio: '08:00', horaFin: '10:00' }],
      ['11:00 a 13:00 (empieza cuando termina la recuperación)', { horaInicio: '11:00', horaFin: '13:00' }],
    ])('un cierre de %s se acepta', async (_nombre, franja) => {
      const { sabado } = await armar();

      expect(await errorDe(insertarCierre(sabado, franja))).toBeUndefined();
    });

    it('la recuperación de un cierre anulado no cuenta, y la de otro día tampoco', async () => {
      const { sabado, cierre } = await armar();
      const otro = await armar();
      await anularCierreComoDueno(e.A.id, cierre.id);

      expect(await errorDe(insertarCierre(sabado, { todoElDia: true }))).toBeUndefined();
      expect(await errorDe(insertarCierre(sumar(otro.sabado, -1), { todoElDia: true }))).toBeUndefined();
    });
  });

  describe('cierres_anulacion_sin_asistencias', () => {
    const alumnoDeLaClase = () => crearAlumnoDeNoviembre(undefined, { e }, { claseIds: [e.lunes.id] });
    const asistir = (alumno: AlumnoDeAsistencia, fecha: string, claseId = e.lunes.id, tipo = 'RECUPERACION') =>
      insertarAsistencia(
        'propietario',
        e.A.id,
        filaAsistenciaValida(
          { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId, usuarioId: e.secretariaA.id },
          { fecha, llegada_en: enLima(fecha, '10:05'), registrado_en: enLima(fecha, '10:05'), tipo },
        ),
      );

    it('sin asistencias ni faltas en la recuperación, el cierre se anula', async () => {
      const { cierre } = await armar();

      expect(await errorDe(anular(cierre.id))).toBeUndefined();

      expect((await leerCierrePorId(e.A.id, cierre.id)).estado).toBe('ANULADO');
    });

    it('con una asistencia en la fecha y la clase de una de sus recuperaciones, no se anula (23514) y el cierre queda vigente', async () => {
      const { cierre, sabado } = await armar();
      await asistir(await alumnoDeLaClase(), sabado);

      await rechazadaPor(anular(cierre.id), 'cierres_anulacion_sin_asistencias');

      expect((await leerCierrePorId(e.A.id, cierre.id)).estado).toBe('VIGENTE');
    });

    it('con una falta en la fecha y la clase de una de sus recuperaciones, tampoco', async () => {
      const { cierre, sabado } = await armar();
      const alumno = await alumnoDeLaClase();
      await insertarInasistencia(
        'propietario',
        e.A.id,
        filaInasistenciaValida(
          { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: e.lunes.id },
          { fecha: sabado, registrada_en: enLima(sabado, '11:05') },
        ),
      );

      await rechazadaPor(anular(cierre.id), 'cierres_anulacion_sin_asistencias');

      expect((await leerCierrePorId(e.A.id, cierre.id)).estado).toBe('VIGENTE');
    });

    it('una asistencia de otra clase ese día, o de la misma clase otro día, no impide anular', async () => {
      const unCierre = await armar();
      const otraClase = await crearAlumnoDeNoviembre(undefined, { e }, { claseIds: [e.martes.id] });
      await asistir(otraClase, unCierre.sabado, e.martes.id, 'NORMAL');
      const otroDia = await armar();
      await asistir(await alumnoDeLaClase(), sumar(otroDia.sabado, 1), e.lunes.id, 'NORMAL');

      expect(await errorDe(anular(unCierre.cierre.id))).toBeUndefined();
      expect(await errorDe(anular(otroDia.cierre.id))).toBeUndefined();
    });

    it('un cierre sin recuperaciones se anula aunque la clase tenga asistencias esa fecha', async () => {
      const { lunes } = ranuraNueva();
      const alumno = await alumnoDeLaClase();
      await insertarAsistencia(
        'propietario',
        e.A.id,
        filaAsistenciaValida(
          {
            alumnoId: alumno.alumnoId,
            matriculaId: alumno.matriculaId,
            claseId: e.lunes.id,
            usuarioId: e.secretariaA.id,
          },
          { fecha: lunes, llegada_en: enLima(lunes, '18:05'), registrado_en: enLima(lunes, '18:05') },
        ),
      );
      const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '18:00', horaFin: '19:00' });

      expect(await errorDe(anular(cierre.id))).toBeUndefined();
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterios 3 y 24: las filas de una recuperación en la base
// ---------------------------------------------------------------------------------------------------------------------

describe.each(ROLES)('criterios 3 y 24 (017b): asistencias y faltas de una recuperación, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeRecuperaciones);

  async function armar() {
    const { lunes, sabado } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '18:00', horaFin: '19:00' });
    const recuperacion = await sembrarRecuperacion(
      { e },
      { cierreId: cierre.id, claseId: e.lunes.id, fecha: sabado, horaInicio: '10:00' },
    );
    const alumno = await crearAlumnoDeNoviembre(undefined, { e }, { claseIds: [e.lunes.id] });
    return {
      lunes,
      sabado,
      cierre,
      recuperacion,
      padres: {
        alumnoId: alumno.alumnoId,
        matriculaId: alumno.matriculaId,
        claseId: e.lunes.id,
        usuarioId: e.secretariaA.id,
      },
    };
  }

  const asistencia = (
    padres: { alumnoId: string; matriculaId: string; claseId: string; usuarioId: string },
    fecha: string,
    hora: string,
    tipo = 'RECUPERACION',
  ) =>
    insertarAsistencia(
      rol,
      e.A.id,
      filaAsistenciaValida(padres, {
        fecha,
        llegada_en: enLima(fecha, hora),
        registrado_en: enLima(fecha, hora),
        tipo,
      }),
    );
  const falta = (padres: { alumnoId: string; matriculaId: string; claseId: string }, fecha: string, hora: string) =>
    insertarInasistencia(rol, e.A.id, filaInasistenciaValida(padres, { fecha, registrada_en: enLima(fecha, hora) }));

  it('la asistencia y la falta de la recuperación se juzgan con la ventana de la recuperación y no con las horas de la clase: un cierre de 18:00 a 19:00 ese sábado no las rechaza', async () => {
    const { sabado, padres } = await armar();
    await sembrarCierre({ e }, { fecha: sabado, horaInicio: '18:00', horaFin: '19:00' });

    expect(await errorDe(asistencia(padres, sabado, '10:05'))).toBeUndefined();
    const otro = await crearAlumnoDeNoviembre(undefined, { e }, { claseIds: [e.lunes.id] });
    expect(
      await errorDe(
        falta({ alumnoId: otro.alumnoId, matriculaId: otro.matriculaId, claseId: e.lunes.id }, sabado, '11:05'),
      ),
    ).toBeUndefined();

    expect((await leerAsistencias(e.A.id)).filter((a) => a.tipo === 'RECUPERACION' && a.fecha === sabado)).toHaveLength(
      1,
    );
    expect((await leerInasistencias(e.A.id)).filter((f) => f.fecha === sabado)).toHaveLength(1);
  });

  it('sin una recuperación vigente de esa clase y fecha, las filas se juzgan con las horas de la clase: el mismo cierre de 18:00 a 19:00 ese sábado las rechaza con 23514', async () => {
    const { padres } = await armar();
    const { sabado: otroSabado } = ranuraNueva();
    await sembrarCierre({ e }, { fecha: otroSabado, horaInicio: '18:00', horaFin: '19:00' });

    await rechazadaPor(asistencia(padres, otroSabado, '18:05'), 'asistencias_fuera_de_cierre');
    await rechazadaPor(
      falta({ alumnoId: padres.alumnoId, matriculaId: padres.matriculaId, claseId: e.lunes.id }, otroSabado, '19:05'),
      'inasistencias_fuera_de_cierre',
    );
  });

  it('la recuperación de un cierre anulado deja de valer: las filas de esa clase y fecha se juzgan otra vez con las horas de la clase', async () => {
    const { sabado, cierre, padres } = await armar();
    await sembrarCierre({ e }, { fecha: sabado, horaInicio: '18:00', horaFin: '19:00' });
    await anularCierreComoDueno(e.A.id, cierre.id);

    await rechazadaPor(asistencia(padres, sabado, '18:05'), 'asistencias_fuera_de_cierre');
  });

  it('la asistencia de la recuperación no cuenta para «una por día» (D-33): una NORMAL del mismo alumno ese día se acepta, una segunda RECUPERACION de la misma clase y fecha responde 23505 por asistencias_una_por_recuperacion_key, y una segunda falta de la misma clase y fecha, también 23505', async () => {
    const { sabado, padres } = await armar();
    await asistencia(padres, sabado, '10:05');

    expect(await errorDe(asistencia(padres, sabado, '10:30', 'NORMAL'))).toBeUndefined();
    const segunda = await errorDe(asistencia(padres, sabado, '10:40'));
    expect([segunda?.code, segunda?.constraint]).toEqual(['23505', 'asistencias_una_por_recuperacion_key']);

    const sinAsistencia = await crearAlumnoDeNoviembre(undefined, { e }, { claseIds: [e.lunes.id] });
    const dePadres = { alumnoId: sinAsistencia.alumnoId, matriculaId: sinAsistencia.matriculaId, claseId: e.lunes.id };
    await falta(dePadres, sabado, '11:05');
    const repetida = await errorDe(falta(dePadres, sabado, '11:10'));
    expect(repetida?.code).toBe('23505');
  });
});
