// spec: 025-lista-alumnos (pruebas protegidas)
import { enLima, filaAsistenciaValida, insertarAsistencia } from './escenario-asistencia';
import { filaInasistenciaValida, insertarInasistencia } from './escenario-faltas';
import type { EscenarioDelEntrenador } from './escenario-entrenador';

/**
 * Ayudas de las pruebas protegidas de la 025b para la asistencia del día del entrenador (`GET /api/mi-horario/asistencia-de-hoy`). Reutilizan el escenario de la 012
 * (`prepararEscenarioDelEntrenador`: E1 con c1 el lunes de 18:00 a 19:00 y c1b el miércoles; E2 con c2 el martes y c2b el jueves) y siembran, como dueño de las tablas,
 * las asistencias y las faltas del día: no importan nada de la implementación.
 *
 * El «hoy» de estas pruebas es el lunes 16/11/2026 a las 19:30 de Lima (las 00:30 UTC del martes 17/11): la clase c1 de 18:00 a 19:00 ya terminó y la tarea de faltas pudo
 * correr; M = 2026-11.
 */

export const HOY_025B = '2026-11-16';
export const AHORA_025B = enLima(HOY_025B, '19:30:00.000');
export const MOTIVO_POSTERIOR = 'La secretaria no estaba en la entrada';

export interface PersonaConMatricula {
  alumnoId: string;
  matriculaId: string;
}

export interface OpcionesDeAsistenciaDeLaClase {
  /** `HH:MM` de Lima (por defecto, 18:04). */
  hora?: string;
  /** `AAAA-MM-DD` (por defecto, hoy). */
  fecha?: string;
  estado?: 'PUNTUAL' | 'TARDE';
  tipo?: 'NORMAL' | 'RECUPERACION' | 'FUERA_HORARIO' | 'PARTICULAR';
  /** Un registro posterior de la secretaria (D-16): manual, con motivo y registrado una hora después. */
  posterior?: boolean;
  academia?: 'A' | 'B';
}

/** Una asistencia del alumno en la clase, como dueño de las tablas. Devuelve su id. */
export async function insertarAsistenciaDeLaClase(
  esc: Pick<EscenarioDelEntrenador, 'e'>,
  persona: PersonaConMatricula,
  claseId: string,
  opciones: OpcionesDeAsistenciaDeLaClase = {},
): Promise<string> {
  const { e } = esc;
  const esB = opciones.academia === 'B';
  const academiaId = esB ? e.B.id : e.A.id;
  const fecha = opciones.fecha ?? HOY_025B;
  const llegada = enLima(fecha, opciones.hora ?? '18:04');
  const registrado = opciones.posterior === true ? new Date(llegada.getTime() + 60 * 60 * 1000) : llegada;
  const fila = filaAsistenciaValida(
    {
      alumnoId: persona.alumnoId,
      matriculaId: persona.matriculaId,
      claseId,
      usuarioId: esB ? e.secretariaB.id : e.secretariaA.id,
    },
    {
      fecha,
      llegada_en: llegada,
      registrado_en: registrado,
      estado_llegada: opciones.estado ?? 'PUNTUAL',
      tipo: opciones.tipo ?? 'NORMAL',
      ...(opciones.posterior === true ? { metodo: 'MANUAL', registro_posterior: true, motivo: MOTIVO_POSTERIOR } : {}),
    },
  );
  await insertarAsistencia('propietario', academiaId, fila);
  return fila['id'] as string;
}

/** La falta de la clase que la tarea registra al terminar (sin cubrir), o cubierta por una asistencia posterior si se da `cubiertaPor`. */
export async function insertarFaltaDeLaClase(
  esc: Pick<EscenarioDelEntrenador, 'e'>,
  persona: PersonaConMatricula,
  claseId: string,
  opciones: { fecha?: string; cubiertaPor?: string; academia?: 'A' | 'B' } = {},
): Promise<void> {
  const { e } = esc;
  const academiaId = opciones.academia === 'B' ? e.B.id : e.A.id;
  const fecha = opciones.fecha ?? HOY_025B;
  await insertarInasistencia(
    'propietario',
    academiaId,
    filaInasistenciaValida(
      { alumnoId: persona.alumnoId, matriculaId: persona.matriculaId, claseId },
      {
        fecha,
        registrada_en: enLima(fecha, '19:05'),
        ...(opciones.cubiertaPor === undefined
          ? {}
          : { asistencia_id: opciones.cubiertaPor, cubierta_en: enLima(fecha, '19:20') }),
      },
    ),
  );
}
