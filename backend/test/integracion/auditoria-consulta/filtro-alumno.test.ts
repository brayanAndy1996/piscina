// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppReportes } from '../../utilidades/reportes';
import {
  type AlumnoCompleto,
  cerrarApp036,
  cookieDe,
  crearAlumnoConTodo,
  crearApp036,
  crearEscenario036,
  type Escenario036,
  exigirRutas036,
  MARZO,
  sembrar,
  sql,
  todasLasFilas,
} from './utilidades';

// Criterio 10 (crítico, RNF-05): `alumnoId` trae todo lo registrado sobre X y solo sobre X, con un registro de cada clase para X y otro igual para otro
// alumno de A; también con X inactivo. Los cambios de una clase, un plan o un cierre no salen, aunque le afecten.

interface Clase {
  accion: string;
  entidad: string;
  id: (a: AlumnoCompleto) => string;
  actor?: (a: AlumnoCompleto, e: Escenario036) => string;
  datos?: (a: AlumnoCompleto) => { antes?: unknown; despues?: unknown };
}

const CLASES: Clase[] = [
  { accion: 'ALUMNO_DATOS_EDITADOS', entidad: 'alumno', id: (a) => a.alumnoId },
  { accion: 'ALUMNO_FOTO_ACTUALIZADA', entidad: 'alumno', id: (a) => a.alumnoId },
  { accion: 'CARNET_QR_REGENERADO', entidad: 'alumno', id: (a) => a.alumnoId },
  { accion: 'NIVEL_CAMBIADO', entidad: 'alumno', id: (a) => a.alumnoId },
  { accion: 'CUENTA_REACTIVADA', entidad: 'alumno', id: (a) => a.alumnoId },
  { accion: 'MESES_PAGADOS_LIBERADOS', entidad: 'alumno', id: (a) => a.alumnoId },
  { accion: 'PERMISO_SIN_PAGO_ACTIVADO', entidad: 'alumno', id: (a) => a.alumnoId },
  { accion: 'ASISTENCIAS_SIN_PAGO_AVISADAS', entidad: 'alumno', id: (a) => a.alumnoId },
  { accion: 'FICHA_CONSULTADA', entidad: 'alumno', id: (a) => a.alumnoId, actor: (_a, e) => e.entrenadorA.id },
  // Su cuenta de ingreso.
  { accion: 'USUARIO_CLAVE_RESTABLECIDA', entidad: 'usuario', id: (a) => a.usuario.id },
  { accion: 'USUARIO_CLAVE_CAMBIADA', entidad: 'usuario', id: (a) => a.usuario.id, actor: (a) => a.usuario.id },
  { accion: 'SOLICITUD_INSCRIPCION_CREADA', entidad: 'solicitud_inscripcion', id: (a) => a.solicitudId },
  { accion: 'SOLICITUD_INSCRIPCION_CANCELADA', entidad: 'solicitud_inscripcion', id: (a) => a.solicitudId },
  { accion: 'MATRICULA_MONTO_AJUSTADO', entidad: 'cobro', id: (a) => a.cobroId },
  { accion: 'MATRICULA_HORARIO_CAMBIADO', entidad: 'matricula', id: (a) => a.matriculaId },
  { accion: 'RENOVACION_REGISTRADA', entidad: 'matricula', id: (a) => a.matriculaId },
  {
    accion: 'CLASES_EXTRA_ASIGNADAS',
    entidad: 'matricula',
    id: (a) => a.matriculaId,
    datos: (a) => ({ despues: { alumnoId: a.alumnoId, clases: [] } }),
  },
  { accion: 'CLASES_EXTRA_QUITADAS', entidad: 'matricula', id: (a) => a.matriculaId },
  { accion: 'PAGO_APROBADO', entidad: 'pago', id: (a) => a.pagoId },
  { accion: 'PAGO_COMPROBANTE_REGISTRADO', entidad: 'pago', id: (a) => a.pagoId },
  // El pago de una clase particular no tiene cobro.
  { accion: 'PAGO_REGISTRADO', entidad: 'pago', id: (a) => a.pagoParticularId },
  { accion: 'CAJA_INGRESO_REGISTRADO', entidad: 'movimiento_caja', id: (a) => a.movimientoId },
  { accion: 'ASISTENCIA_POSTERIOR_REGISTRADA', entidad: 'asistencia', id: (a) => a.asistenciaId },
  { accion: 'CLASE_PARTICULAR_CREADA', entidad: 'clase_particular', id: (a) => a.clasePartId },
  { accion: 'CLASE_PARTICULAR_CANCELADA', entidad: 'clase_particular', id: (a) => a.clasePartId },
  { accion: 'CLASES_RECUPERABLES_HABILITADAS', entidad: 'clase_recuperable', id: (a) => a.recuperableId },
  { accion: 'RECUPERACION_AGENDADA', entidad: 'clase_recuperable', id: (a) => a.recuperableId },
  { accion: 'CAMBIO_NIVEL_RECHAZADO', entidad: 'solicitud_cambio_nivel', id: (a) => a.cambioNivelId },
  { accion: 'EVALUACION_CONFIRMADA', entidad: 'propuesta_evaluacion', id: (a) => a.evaluacionId },
  { accion: 'COMENTARIO_ANULADO', entidad: 'comentario_alumno', id: (a) => a.comentarioId },
  {
    accion: 'MULTIMEDIA_ELIMINADA',
    entidad: 'multimedia',
    id: (a) => a.multimediaId,
    datos: (a) => ({ antes: { estado: 'VISIBLE', alumnoId: a.alumnoId, mes: '2027-02' } }),
  },
  { accion: 'CONSENTIMIENTO_IMAGEN_REGISTRADO', entidad: 'consentimientos', id: (a) => a.consentimientoId },
];

let ctx: AppReportes | undefined;
let e: Escenario036;
let y: AlumnoCompleto;
const deX: string[] = [];
const deY: string[] = [];
const app = (): AppReportes => ctx!;

const registrar = async (a: AlumnoCompleto, clase: Clase): Promise<string> =>
  sembrar({
    academiaId: e.A.id,
    accion: clase.accion,
    actorId: clase.actor ? clase.actor(a, e) : e.adminA.id,
    entidad: clase.entidad,
    entidadId: clase.id(a),
    ...clase.datos?.(a),
  });

beforeAll(async () => {
  ctx = await crearApp036();
  e = await crearEscenario036();
  y = await crearAlumnoConTodo(
    {
      academiaId: e.A.id,
      planId: e.planId,
      claseId: e.claseId,
      entrenadorId: e.entrenadorA.id,
      personalId: e.secretariaA.id,
      cajaId: e.cajaId,
    },
    { nombres: 'Valeria', apellidos: 'Rojas' },
  );
  for (const clase of CLASES) {
    deX.push(await registrar(e.x, clase));
    deY.push(await registrar(y, clase));
  }
  // Lo que les afecta pero no es sobre ninguno de los dos, y lo que es de otras cosas.
  const ajenos: [string, string, string | null][] = [
    ['CLASE_ACTUALIZADA', 'clase', e.claseId],
    ['CLASE_CREADA', 'clase', e.claseId],
    ['PLAN_ACTUALIZADO', 'plan', e.planId],
    ['CIERRE_REGISTRADO', 'cierre', e.cierreId],
    ['RECUPERACION_ASIGNADA', 'cierre', e.cierreId],
    ['CONFIGURACION_ACTUALIZADA', 'configuracion', null],
    ['CUPOS_POR_HORA_ACTUALIZADOS', 'cupos_por_hora', e.A.id],
    ['CAJA_ABIERTA', 'caja', e.cajaId],
    ['CAJA_CERRADA', 'caja', e.cajaId],
    ['CAJA_EGRESO_REGISTRADO', 'movimiento_caja', randomUUID()],
    ['REPORTE_INSCRIPCIONES_EN_LINEA_DESCARGADO', 'reporte', null],
    ['PAGO_ENTRENADOR_REGISTRADO', 'pago_entrenador', e.pagoEntrenadorId],
    ['USUARIO_CREADO', 'usuario', e.secretariaA.id],
    ['QR_ENTRENADOR_REGENERADO', 'usuario', e.entrenadorA.id],
    ['ASISTENCIA_ENTRENADOR_REGISTRADA', 'asistencia_entrenador', randomUUID()],
    ['OPERACION_INVENTADA', 'prueba', randomUUID()],
  ];
  for (const [accion, entidad, entidadId] of ajenos) {
    await sembrar({ academiaId: e.A.id, accion, actorId: e.adminA.id, entidad, entidadId });
  }
});
afterAll(async () => {
  await cerrarApp036(ctx);
});

const delAlumno = async (alumnoId: string) => todasLasFilas(app(), cookieDe(e.adminA), `${MARZO}&alumnoId=${alumnoId}`);

describe('criterio 10: el filtro por alumno', () => {
  it.each(['X', 'Y'])('trae todo lo registrado sobre %s y nada más', async (cual) => {
    exigirRutas036(app().app);
    const [alumno, esperados] = cual === 'X' ? [e.x, deX] : [y, deY];
    const filas = await delAlumno(alumno.alumnoId);
    expect(filas.map((f) => f.id).sort()).toEqual([...esperados].sort());
    for (const fila of filas) {
      expect(fila.alumno, fila.operacion).toEqual({
        id: alumno.alumnoId,
        nombres: alumno.nombres,
        apellidos: alumno.apellidos,
        inactivo: false,
      });
    }
  });

  it('sirve también con X inactivo', async () => {
    exigirRutas036(app().app);
    await sql(e.A.id, "UPDATE alumnos SET estado = 'INACTIVO' WHERE id = $1::uuid", [e.x.alumnoId]);
    try {
      const filas = await delAlumno(e.x.alumnoId);
      expect(filas.map((f) => f.id).sort()).toEqual([...deX].sort());
      for (const fila of filas) expect(fila.alumno?.inactivo, fila.operacion).toBe(true);
    } finally {
      await sql(e.A.id, "UPDATE alumnos SET estado = 'ALUMNO_ACTIVO' WHERE id = $1::uuid", [e.x.alumnoId]);
    }
  });

  it('un alumno sin nada registrado, lista vacía', async () => {
    exigirRutas036(app().app);
    expect(await delAlumno(randomUUID())).toEqual([]);
  });
});
