// spec: 036-auditoria-avanzada (pruebas protegidas)
// Actualizada por la 047a (spec 047-carnets, criterio 14 y «Pruebas protegidas existentes que cambian»; D-44 punto 2, aprobada por Bryan el 30/12/2026): suma `ENTRENADOR_FOTO_ACTUALIZADA` («Cambió la foto de un entrenador», «Usuarios y contraseñas», sin motivo). No se quitó ni se cambió nada más.
// Actualizada por la 047b (spec 047-carnets, criterio 35, DT-7, DT-11 y «Pruebas protegidas existentes que cambian»; D-44 punto 9, aprobada por Bryan el 30/12/2026): suma `CARNETS_DESCARGADOS` («Descargó los carnets», «Consultas y descargas», sin motivo). No se quitó ni se cambió nada más.

/**
 * La tabla «Catálogo» de la spec: operación, nombre en pantalla, tipo y si se ve el motivo. Actualizada por la 036b (criterios 24 y 28): suma sus dos
 * operaciones nuevas, `AUDITORIA_DESCARGADA` y `DATOS_ANTERIORES_CONSULTADOS`. Actualizada por la 048a (spec 048-apariencia-academia, criterio 20): suma
 * `COLORES_DE_ACADEMIA_CAMBIADOS`, del tipo Configuración. No se quitó ni se cambió nada más. Actualizada por la 048b (criterio 28): suma
 * `FONDO_DE_ACADEMIA_ACTUALIZADO` y `FONDO_DE_ACADEMIA_QUITADO`, del tipo Configuración. No se quitó ni se cambió nada más. Actualizada por la 049 (spec 049-limite-alumnos, criterio 25):
 * suma `LIMITE_DE_ALUMNOS_CAMBIADO`, del tipo Configuración. No se quitó ni se cambió nada más.
 */
export type MotivoDelCatalogo = 'SI' | 'PANTALLA' | 'NO' | '-';
export interface Operacion {
  accion: string;
  nombre: string;
  tipo: string;
  motivo: MotivoDelCatalogo;
}

const de = (tipo: string, filas: [string, string, MotivoDelCatalogo?][]): Operacion[] =>
  filas.map(([accion, nombre, motivo]) => ({ accion, nombre, tipo, motivo: motivo ?? '-' }));

export const OPERACIONES: readonly Operacion[] = [
  ...de('Caja', [
    ['CAJA_ABIERTA', 'Abrió la caja'],
    ['CAJA_INGRESO_REGISTRADO', 'Ingreso en la caja'],
    ['CAJA_EGRESO_REGISTRADO', 'Egreso de la caja'],
    ['CAJA_AJUSTE_REGISTRADO', 'Ajuste de caja', 'SI'],
    ['CAJA_CERRADA', 'Cerró la caja'],
  ]),
  ...de('Pagos', [
    ['PAGO_REGISTRADO', 'Cobro en efectivo'],
    ['PAGO_COMPROBANTE_REGISTRADO', 'Comprobante de pago recibido'],
    ['PAGO_APROBADO', 'Aprobó un pago'],
    ['PAGO_RECHAZADO', 'Rechazó un pago', 'SI'],
    ['RENOVACION_REGISTRADA', 'Renovó la mensualidad'],
    ['MESES_PAGADOS_LIBERADOS', 'Liberó meses pagados', 'PANTALLA'],
    ['PAGO_ENTRENADOR_REGISTRADO', 'Pago a un entrenador'],
    ['PAGO_ENTRENADOR_ANULADO', 'Anuló un pago a un entrenador', 'SI'],
  ]),
  ...de('Ajustes de monto', [['MATRICULA_MONTO_AJUSTADO', 'Ajustó el monto de un cobro', 'SI']]),
  ...de('Horarios y clases del alumno', [
    ['MATRICULA_HORARIO_CAMBIADO', 'Cambió el horario de un alumno', 'PANTALLA'],
    ['CLASES_EXTRA_ASIGNADAS', 'Asignó clases extra'],
    ['CLASES_EXTRA_QUITADAS', 'Quitó clases extra', 'PANTALLA'],
    ['CLASES_RECUPERABLES_HABILITADAS', 'Pasó clases al mes siguiente', 'PANTALLA'],
    ['CLASES_RECUPERABLES_ANULADAS', 'Anuló el pase de clases', 'PANTALLA'],
    ['RECUPERACION_AGENDADA', 'Agendó una recuperación'],
    ['RECUPERACION_AGENDADA_CANCELADA', 'Canceló una recuperación', 'PANTALLA'],
  ]),
  ...de('Asistencia', [
    ['ASISTENCIA_POSTERIOR_REGISTRADA', 'Registró una asistencia después de la clase', 'PANTALLA'],
    ['ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA', 'Autorizó asistir en otro horario', 'PANTALLA'],
    ['PERMISO_SIN_PAGO_ACTIVADO', 'Permitió asistir sin pagar'],
    ['PERMISO_SIN_PAGO_RETIRADO', 'Quitó el permiso de asistir sin pagar'],
    ['ASISTENCIAS_SIN_PAGO_AVISADAS', 'Avisó a la familia de clases sin pagar'],
    ['ASISTENCIA_ENTRENADOR_REGISTRADA', 'Registró la llegada de un entrenador', 'NO'],
    ['ASISTENCIA_ENTRENADOR_ANULADA', 'Anuló la llegada de un entrenador', 'NO'],
  ]),
  ...de('Inscripciones', [
    ['SOLICITUD_INSCRIPCION_CREADA', 'Solicitud de inscripción'],
    ['SOLICITUD_INSCRIPCION_CANCELADA', 'Canceló una solicitud', 'PANTALLA'],
  ]),
  ...de('Datos del alumno', [
    ['ALUMNO_DATOS_EDITADOS', 'Editó los datos de un alumno'],
    ['ALUMNO_FOTO_ACTUALIZADA', 'Cambió la foto de un alumno'],
    ['CONSENTIMIENTO_IMAGEN_REGISTRADO', 'Registró el permiso de uso de imagen'],
    ['NIVEL_CAMBIADO', 'Cambió el nivel de un alumno', 'PANTALLA'],
    ['CUENTA_REACTIVADA', 'Reactivó la cuenta de un alumno'],
    ['CARNET_QR_REGENERADO', 'Cambió el QR de un alumno', 'PANTALLA'],
  ]),
  ...de('Aprobaciones', [
    ['CAMBIO_NIVEL_RECHAZADO', 'Rechazó un cambio de nivel', 'NO'],
    ['EVALUACION_CONFIRMADA', 'Confirmó una evaluación'],
    ['EVALUACION_RECHAZADA', 'Rechazó una evaluación', 'NO'],
    ['COMENTARIO_CONFIRMADO', 'Confirmó un comentario'],
    ['COMENTARIO_RECHAZADO', 'Rechazó un comentario', 'NO'],
    ['COMENTARIO_ANULADO', 'Anuló un comentario', 'NO'],
    ['MULTIMEDIA_APROBADA', 'Aprobó una foto'],
    ['MULTIMEDIA_RECHAZADA', 'Rechazó una foto', 'NO'],
    ['MULTIMEDIA_ELIMINADA', 'Borró una foto'],
  ]),
  ...de('Clases particulares', [
    ['CLASE_PARTICULAR_CREADA', 'Creó una clase particular'],
    ['CLASE_PARTICULAR_ACTUALIZADA', 'Editó una clase particular'],
    ['CLASE_PARTICULAR_AUTORIZADA', 'Autorizó una clase particular'],
    ['CLASE_PARTICULAR_REPROGRAMADA', 'Reprogramó una clase particular', 'PANTALLA'],
    ['CLASE_PARTICULAR_CANCELADA', 'Canceló una clase particular', 'PANTALLA'],
    ['ASISTENCIA_PARTICULAR_REGISTRADA', 'Registró la asistencia a una clase particular', 'PANTALLA'],
  ]),
  ...de('Planes, clases y cierres', [
    ['PLAN_CREADO', 'Creó un plan'],
    ['PLAN_ACTUALIZADO', 'Editó un plan'],
    ['PLAN_ELIMINADO', 'Eliminó un plan'],
    ['CLASE_CREADA', 'Creó una clase'],
    ['CLASE_ACTUALIZADA', 'Editó una clase'],
    ['CIERRE_REGISTRADO', 'Registró un cierre'],
    ['CIERRE_ANULADO', 'Anuló un cierre', 'SI'],
    ['RECUPERACION_ASIGNADA', 'Puso fecha a la recuperación de un cierre'],
    ['RECUPERACION_CAMBIADA', 'Cambió la recuperación de un cierre', 'SI'],
  ]),
  ...de('Configuración', [
    ['CONFIGURACION_ACTUALIZADA', 'Cambió la configuración'],
    ['CUPOS_POR_HORA_ACTUALIZADOS', 'Cambió los cupos por hora'],
    ['LOGO_ACADEMIA_ACTUALIZADO', 'Cambió el logo'],
    ['LOGO_ACADEMIA_QUITADO', 'Quitó el logo'],
    ['QR_YAPE_ACTUALIZADO', 'Cambió el QR de Yape'],
    ['QR_YAPE_QUITADO', 'Quitó el QR de Yape'],
    ['COLORES_DE_ACADEMIA_CAMBIADOS', 'Cambió los colores de la academia'],
    ['FONDO_DE_ACADEMIA_ACTUALIZADO', 'Cambió la imagen de fondo'],
    ['FONDO_DE_ACADEMIA_QUITADO', 'Quitó la imagen de fondo'],
    ['LIMITE_DE_ALUMNOS_CAMBIADO', 'Cambió el límite de alumnos'],
  ]),
  ...de('Usuarios y contraseñas', [
    ['USUARIO_CREADO', 'Creó una cuenta'],
    ['USUARIO_DESACTIVADO', 'Desactivó una cuenta'],
    ['USUARIO_REACTIVADO', 'Reactivó una cuenta'],
    ['USUARIO_CLAVE_RESTABLECIDA', 'Restableció una contraseña'],
    ['USUARIO_CLAVE_CAMBIADA', 'Cambió su contraseña'],
    ['QR_ENTRENADOR_REGENERADO', 'Cambió el QR de un entrenador', 'PANTALLA'],
    ['ENTRENADOR_FOTO_ACTUALIZADA', 'Cambió la foto de un entrenador'],
  ]),
  ...de('Consultas y descargas', [
    ['FICHA_CONSULTADA', 'Un entrenador vio la ficha de un alumno que no es de sus clases'],
    ['REPORTE_INSCRIPCIONES_EN_LINEA_DESCARGADO', 'Descargó «Inscripciones en línea»'],
    ['AUDITORIA_DESCARGADA', 'Descargó la auditoría'],
    ['DATOS_ANTERIORES_CONSULTADOS', 'Vio los datos anteriores de un alumno'],
    ['CARNETS_DESCARGADOS', 'Descargó los carnets'],
  ]),
];

export const operacion = (accion: string): Operacion => {
  const encontrada = OPERACIONES.find((o) => o.accion === accion);
  if (!encontrada) throw new Error(`La operación ${accion} no está en el catálogo de la spec.`);
  return encontrada;
};
