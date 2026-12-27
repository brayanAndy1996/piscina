import type {
  AsistenciaDeEntrenador,
  ClaseDeAsistenciaEntrenador,
  EntrenadorDeAsistencia,
} from '@aquagestion/contratos';
import { horaEnLima } from '../../comun/fechas';
import type { ClaseBase } from './dominio/sesiones';
import type { MarcaDeSesion, SesionDeEntrenador } from './dominio/tipos';

/** Lo que sale en las respuestas de recepción: solo lo del contrato (sin DNI, motivo ni quién registró). */

export const aEntrenador = (entrenador: {
  id: string;
  nombres: string;
  apellidos: string;
}): EntrenadorDeAsistencia => ({ id: entrenador.id, nombres: entrenador.nombres, apellidos: entrenador.apellidos });

export const aAsistenciaDeRespuesta = (marca: MarcaDeSesion, fecha: string): AsistenciaDeEntrenador => ({
  id: marca.id,
  fecha,
  horaLlegada: horaEnLima(marca.llegadaEn),
  tipo: marca.tipo,
  estadoLlegada: marca.estadoLlegada,
  metodo: marca.metodo,
});

export const aClaseDeRespuesta = (sesion: SesionDeEntrenador): ClaseDeAsistenciaEntrenador => ({
  id: sesion.claseId,
  nivel: sesion.nivel,
  horaInicio: sesion.horaInicio,
  horaFin: sesion.horaFin,
});

/** La clase de una asistencia guardada cuya sesión ya no se arma (por ejemplo, anulada en una clase que ya no se dicta). */
export const claseGuardada = (
  clase: ClaseBase,
  horas: { horaInicio: string; horaFin: string },
): ClaseDeAsistenciaEntrenador => ({
  id: clase.id,
  nivel: clase.nivel,
  horaInicio: horas.horaInicio,
  horaFin: horas.horaFin,
});
