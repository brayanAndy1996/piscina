import type {
  RespuestaAsistenciaAlumno,
  RespuestaAsistenciaGeneral,
  RespuestaMensualidades,
} from '@aquagestion/contratos';
import type { EtiquetasDeAsistencia } from './etiquetas-asistencia';

/** Lo que lee un reporte de asistencia: su respuesta ya validada y los nombres de sus filtros (para decirlos en palabras en los archivos). */
export type LecturaDeAsistencia =
  | {
      readonly reporte: 'ASISTENCIA_GENERAL';
      readonly respuesta: RespuestaAsistenciaGeneral;
      readonly etiquetas: EtiquetasDeAsistencia;
    }
  | {
      readonly reporte: 'ASISTENCIA_ALUMNO';
      readonly respuesta: RespuestaAsistenciaAlumno;
      readonly etiquetas: EtiquetasDeAsistencia;
    }
  | {
      readonly reporte: 'MENSUALIDADES';
      readonly respuesta: RespuestaMensualidades;
      readonly etiquetas: EtiquetasDeAsistencia;
    };
