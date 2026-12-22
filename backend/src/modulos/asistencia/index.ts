// Contrato público del módulo de asistencia (spec 009): el marcado por QR y manual y el registro posterior, las faltas y su tarea programada, y la consulta del mes (`ConsultaDeAsistenciaService`: `delMes` para el personal y, desde la 011, `delMesDelUsuario` para el alumno de la sesión) y, desde la 034, las lecturas de los reportes: `leerAsistenciaDelMes(tx, alumnoId, mes)` (el cuerpo de `delMes` dentro de la transacción de quien llama), `leerAlumnoParaReporte`, `leerSesionesPorRango` y (034b) `leerAsistenciasEnOtroHorario`.
export { AsistenciaModule } from './asistencia.module';
export { AutorizacionService } from './autorizacion.service';
export { ConsultaDeAsistenciaService, leerAsistenciaDelMes } from './consulta.service';
export {
  leerAlumnoParaReporte,
  leerAsistenciasEnOtroHorario,
  leerSesionesPorRango,
  type AlumnoParaReporte,
  type AsistenciaEnOtroHorario,
  type FiltrosDeSesiones,
  type SesionLeida,
} from './lectura-por-rango';
export { FaltasService } from './faltas.service';
export { MarcadoService } from './marcado.service';
export { TareasAsistenciaModule } from './tareas-asistencia.module';
