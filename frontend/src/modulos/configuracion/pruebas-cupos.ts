import { BLOQUES, horaFinDe } from '@aquagestion/contratos';
import type { Respuesta } from '../../pruebas-api';

/** La ruta de los cupos por hora para las pruebas de Configuración que no tratan de ellos: todas las horas abiertas, sin inscritos. */
export const RUTA_CUPOS = 'GET /api/configuracion/cupos-por-hora';

export const cuposAbiertos = (): Respuesta => ({
  estado: 200,
  cuerpo: {
    cupos: BLOQUES.map((horaInicio) => ({ horaInicio, horaFin: horaFinDe(horaInicio), cupo: 20, inscritos: 0 })),
  },
});
