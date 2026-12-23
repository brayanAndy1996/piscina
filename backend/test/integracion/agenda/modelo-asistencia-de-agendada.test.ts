// spec: 018-clases-recuperables (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 29; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo; el cupo se siembra en la hora.
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RolPruebas } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { sembrarAlumno } from '../../utilidades/escenario-cierre';
import {
  actualizarAgendadaCruda,
  errorDe,
  exigirTablaDeAgendadas,
  filaDeAsistenciaDeAgendada,
  insertarAsistenciaCruda,
  LUNES_14_DIC,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { actualizarCruda, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import { leerAsistencias } from '../../utilidades/escenario-asistencia';
import { crearClaseDePrueba, type ClaseDePrueba } from '../../utilidades/planes-clases';

// Criterio 20 (crítico, D-07, RN-16, D-33), la parte de la base: la migración `<marca>_asistencia_de_agendada` reemplaza la función de `asistencias_recuperacion_coherente` (mismo trigger y mismo nombre de restricción): una fila `RECUPERACION` con `clase_id`, sin `clase_particular_id`, de una clase que
// la transacción ve, se acepta si cumple la regla de la 017 (recuperación de cierre vigente de esa clase y fecha, llegada en su ventana) o si existe una agendada `AGENDADA`, sin `asistencia_id`, de ese alumno, `clase_id` y `fecha`, con su habilitación `VIGENTE`, `NEW.matricula_id = matricula_origen_id`
// y `llegada_en` en `[fecha + hora_inicio, fecha + hora_fin)` de la clase en Lima; si no, 23514 `asistencias_recuperacion_coherente`. Como app y como dueño, con la sesión de la base en `Asia/Tokyo`: la agendada del lunes 14/12/2026 de 19:00 a 20:00 acepta `llegada_en` `2026-12-15T00:59:59.999Z` y rechaza
// `01:00:00.000Z`; con otra matrícula, de una agendada `CANCELADA` o ya asistida o de una habilitación anulada, también 23514. Las pruebas de la 017 sobre este trigger siguen valiendo.
// Lecturas estrictas elegidas: (1) el inicio de la ventana también es borde: `2026-12-14T23:59:59.999Z` (18:59:59.999 en Lima) se rechaza y `2026-12-15T00:00:00.000Z` se acepta; (2) «ya asistida» se prueba después de llenar `asistencia_id` de la agendada con su primera asistencia (la segunda no tiene ya una agendada sin asistencia: 23514
// por el trigger, que se decide antes que el único de `asistencias`); (3) «habilitación anulada» se siembra anulando la habilitación después de agendar (la base no mira las agendadas al anular: eso lo decide la API, criterio 8); (4) una recuperación sin agendada ni cierre del mismo alumno responde 23514 como hoy (017).

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const TRIGGER = 'asistencias_recuperacion_coherente';
const TOKIO = 'Asia/Tokyo';

describe.each(ROLES)('criterio 20: la asistencia de una agendada en la base, como %s', (rol) => {
  let e: EscenarioPagos;
  let lunes19: ClaseDePrueba;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    lunes19 = await crearClaseDePrueba(
      e.A.id,
      e.entrenadorA.id,
      {
        nivel: 'BASICO',
        dia_semana: 1,
        hora_inicio: '19:00',
      },
      { cupo: 20 },
    );
  });
  beforeEach(exigirTablaDeAgendadas);

  /** Un alumno de A con su origen de noviembre `FINALIZADA`, una matrícula de diciembre `VIGENTE`, una habilitación y su agendada del 14/12 en el lunes de 19:00 a 20:00. */
  async function escenario(sobreAgendada: { estado?: 'AGENDADA' | 'CANCELADA' } = {}) {
    const alumno = await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [
          { mes: { anio: 2026, mes: 11 }, estado: 'FINALIZADA', clasesUsadas: 8 },
          { mes: { anio: 2026, mes: 12 }, estado: 'VIGENTE' },
        ],
      },
    );
    const [origenId, diciembreId] = alumno.matriculaIds as [string, string];
    const h = await sembrarHabilitacion({ e }, { alumnoId: alumno.alumnoId, matriculaOrigenId: origenId });
    const agendada = await sembrarAgendada(
      { e },
      { habilitacionId: h.id, alumnoId: alumno.alumnoId, claseId: lunes19.id, fecha: LUNES_14_DIC, ...sobreAgendada },
    );
    const padres = {
      alumnoId: alumno.alumnoId,
      matriculaId: origenId,
      claseId: lunes19.id,
      usuarioId: e.secretariaA.id,
    };
    return { alumno, origenId, diciembreId, h, agendada, padres };
  }

  const conLlegada = (instante: string): Record<string, unknown> => ({ llegada_en: instante, registrado_en: instante });
  const insertar = (columnas: Record<string, unknown>) => insertarAsistenciaCruda(rol, e.A.id, columnas, TOKIO);
  async function rechazada(columnas: Record<string, unknown>): Promise<void> {
    const antes = (await leerAsistencias(e.A.id)).length;
    const error = await errorDe(insertar(columnas));
    expect([error?.code, error?.constraint]).toEqual(['23514', TRIGGER]);
    expect(await leerAsistencias(e.A.id)).toHaveLength(antes);
  }

  it('criterio 20: con la sesión de la base en Asia/Tokyo, llegada_en 2026-12-15T00:59:59.999Z (19:59:59.999 en Lima) se acepta', async () => {
    const c = await escenario();
    const fila = filaDeAsistenciaDeAgendada(c.padres, conLlegada('2026-12-15T00:59:59.999Z'));

    await insertar(fila);

    expect((await leerAsistencias(e.A.id)).find((a) => a.id === fila['id'])).toMatchObject({
      tipo: 'RECUPERACION',
      clase_id: lunes19.id,
      fecha: LUNES_14_DIC,
      matricula_id: c.origenId,
    });
  });

  it('criterio 20: llegada_en 2026-12-15T01:00:00.000Z (20:00 en Lima, el fin de la ventana) se rechaza con 23514 por asistencias_recuperacion_coherente', async () => {
    const c = await escenario();

    await rechazada(filaDeAsistenciaDeAgendada(c.padres, conLlegada('2026-12-15T01:00:00.000Z')));
  });

  it('criterio 20: el inicio de la ventana en Lima: 2026-12-14T23:59:59.999Z se rechaza y 2026-12-15T00:00:00.000Z se acepta', async () => {
    const antes = await escenario();
    const justo = await escenario();

    await rechazada(filaDeAsistenciaDeAgendada(antes.padres, conLlegada('2026-12-14T23:59:59.999Z')));
    const fila = filaDeAsistenciaDeAgendada(justo.padres, conLlegada('2026-12-15T00:00:00.000Z'));
    await insertar(fila);

    expect((await leerAsistencias(e.A.id)).some((a) => a.id === fila['id'])).toBe(true);
  });

  it('criterio 20: con otra matrícula (la de diciembre en vez de la de origen) se rechaza con 23514', async () => {
    const c = await escenario();

    await rechazada(
      filaDeAsistenciaDeAgendada({ ...c.padres, matriculaId: c.diciembreId }, conLlegada('2026-12-15T00:05:00.000Z')),
    );
  });

  it('criterio 20: de una agendada CANCELADA se rechaza con 23514', async () => {
    const c = await escenario({ estado: 'CANCELADA' });

    await rechazada(filaDeAsistenciaDeAgendada(c.padres, conLlegada('2026-12-15T00:05:00.000Z')));
  });

  it('criterio 20: de una agendada ya asistida se rechaza con 23514 (la segunda no tiene una agendada sin asistencia)', async () => {
    const c = await escenario();
    const primera = filaDeAsistenciaDeAgendada(c.padres, conLlegada('2026-12-15T00:05:00.000Z'));
    await insertar(primera);
    await actualizarAgendadaCruda(rol, e.A.id, c.agendada.id, {
      asistencia_id: primera['id'],
      actualizado_en: '2026-12-15T00:06:00.000Z',
    });

    await rechazada(filaDeAsistenciaDeAgendada(c.padres, conLlegada('2026-12-15T00:30:00.000Z')));
  });

  it('criterio 20: de una habilitación anulada se rechaza con 23514', async () => {
    const c = await escenario();
    await actualizarCruda('propietario', e.A.id, c.h.id, {
      estado: 'ANULADA',
      anulado_por: e.adminA.id,
      anulado_en: '2026-12-02T16:00:00.000Z',
      motivo_anulacion: 'Se anuló para la prueba',
      actualizado_en: '2026-12-02T16:00:00.000Z',
    });

    await rechazada(filaDeAsistenciaDeAgendada(c.padres, conLlegada('2026-12-15T00:05:00.000Z')));
  });

  it('criterio 20: de otra clase, de otra fecha o de otro alumno que la agendada se rechaza con 23514 (no hay agendada de esa clase, fecha y alumno)', async () => {
    const c = await escenario();
    const otraClase = await crearClaseDePrueba(
      e.A.id,
      e.entrenadorA.id,
      {
        nivel: 'BASICO',
        dia_semana: 1,
        hora_inicio: '09:00',
      },
      { cupo: 20 },
    );

    await rechazada(
      filaDeAsistenciaDeAgendada({ ...c.padres, claseId: otraClase.id }, conLlegada('2026-12-15T00:05:00.000Z')),
    );
    await rechazada(
      filaDeAsistenciaDeAgendada(c.padres, {
        fecha: '2026-12-21',
        llegada_en: enLima('2026-12-21', '19:05'),
        registrado_en: enLima('2026-12-21', '19:05'),
      }),
    );
    // La asistencia de un alumno sin agendada ese día no se acepta, aunque otro alumno tenga la suya en la misma clase y fecha.
    const sinAgendada = await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_VENCIDO',
        matriculas: [{ mes: { anio: 2026, mes: 11 }, estado: 'FINALIZADA', clasesUsadas: 8 }],
      },
    );
    await rechazada(
      filaDeAsistenciaDeAgendada(
        {
          alumnoId: sinAgendada.alumnoId,
          matriculaId: sinAgendada.matriculaIds[0] as string,
          claseId: lunes19.id,
          usuarioId: e.secretariaA.id,
        },
        conLlegada('2026-12-15T00:05:00.000Z'),
      ),
    );
  });

  it('criterio 20: sin ninguna agendada ni recuperación de cierre, una RECUPERACION se rechaza con 23514 como hoy (017)', async () => {
    const alumno = await sembrarAlumno(
      { e },
      { estado: 'ALUMNO_ACTIVO', matriculas: [{ mes: { anio: 2026, mes: 12 }, estado: 'VIGENTE' }] },
    );

    await rechazada(
      filaDeAsistenciaDeAgendada(
        {
          alumnoId: alumno.alumnoId,
          matriculaId: alumno.matriculaIds[0] as string,
          claseId: lunes19.id,
          usuarioId: e.secretariaA.id,
        },
        { id: randomUUID(), ...conLlegada('2026-12-15T00:05:00.000Z') },
      ),
    );
  });
});
