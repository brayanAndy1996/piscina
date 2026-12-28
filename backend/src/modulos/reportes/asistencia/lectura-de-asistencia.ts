import type {
  RespuestaAsistenciaAlumno,
  RespuestaAsistenciaEntrenadores,
  RespuestaAsistenciaGeneral,
  RespuestaCierresYRecuperaciones,
  RespuestaClasesParticularesDeReporte,
  RespuestaExcepciones,
  RespuestaMensualidades,
  RespuestaOcupacionDeAforo,
} from '@aquagestion/contratos';
import type { EtiquetasDeAsistencia } from './etiquetas-asistencia';

/** Lo que lee un reporte de asistencia y operación: su respuesta ya validada y los nombres de sus filtros (para decirlos en palabras en los archivos). */
export type LecturaDeAsistencia =
  | {
      readonly reporte: 'ASISTENCIA_ENTRENADORES';
      readonly respuesta: RespuestaAsistenciaEntrenadores;
      readonly etiquetas: EtiquetasDeAsistencia;
    }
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
    }
  | {
      readonly reporte: 'CLASES_PARTICULARES';
      readonly respuesta: RespuestaClasesParticularesDeReporte;
      readonly etiquetas: EtiquetasDeAsistencia;
    }
  | {
      readonly reporte: 'OCUPACION_AFORO';
      readonly respuesta: RespuestaOcupacionDeAforo;
      readonly etiquetas: EtiquetasDeAsistencia;
    }
  | {
      readonly reporte: 'EXCEPCIONES';
      readonly respuesta: RespuestaExcepciones;
      readonly etiquetas: EtiquetasDeAsistencia;
    }
  | {
      readonly reporte: 'CIERRES_RECUPERACIONES';
      readonly respuesta: RespuestaCierresYRecuperaciones;
      readonly etiquetas: EtiquetasDeAsistencia;
    };
