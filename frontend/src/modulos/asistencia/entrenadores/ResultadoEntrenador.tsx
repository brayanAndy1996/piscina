import {
  type AsistenciaDeEntrenador,
  CODIGOS_RECHAZO_ENTRENADOR,
  type EntrenadorDeAsistencia,
} from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import { Insignia } from '../../../componentes/ui';
import { MarcoDeResultado } from '../MarcoDeResultado';
import { ETIQUETA_ESTADO_LLEGADA } from '../mensajes';
import { numeroDeRespuesta } from '../numero-de-respuesta';
import type { SalidaDeEntrenador } from './api';
import { claseEnTexto, nombreDeEntrenador } from './textos';

/**
 * El resultado de marcar a un entrenador (spec 035a, criterio 22 a): verde con su nombre grande, la clase, la hora y «Vale hasta»; rojo si está
 * inactivo y amarillo en los demás rechazos, con el mensaje de la API. Aquí no se calcula nada: todo sale de la respuesta.
 */
export function ResultadoEntrenador({ respuesta, acciones }: { respuesta: SalidaDeEntrenador; acciones?: ReactNode }) {
  const clave = numeroDeRespuesta(respuesta);

  if (respuesta.tipo === 'REGISTRADA') {
    const { entrenador, asistencia, clase, continuaHasta, repetida } = respuesta.resultado;
    return (
      <MarcoDeResultado
        color="verde"
        titulo={asistencia.tipo === 'REEMPLAZO' ? 'Reemplazo registrado' : 'Asistencia registrada'}
        claveDelIcono={clave}
      >
        <div className="space-y-2 p-4 sm:p-5">
          <Nombre entrenador={entrenador} />
          <p className="text-lg font-medium">Clase de {claseEnTexto(clase)}</p>
          <Llegada asistencia={asistencia} />
          {continuaHasta ? <p className="text-lg font-semibold">Vale hasta las {continuaHasta}</p> : null}
          {repetida ? <p className="text-sm">Esta llegada ya estaba registrada con el mismo intento.</p> : null}
        </div>
      </MarcoDeResultado>
    );
  }

  const { codigo, rechazo, mensaje } = respuesta;
  const rojo = CODIGOS_RECHAZO_ENTRENADOR[codigo] === 'ROJA';
  return (
    <MarcoDeResultado
      color={rojo ? 'rojo' : 'amarillo'}
      titulo={rojo ? 'No se registró' : 'Atención'}
      claveDelIcono={clave}
    >
      <div className="space-y-2 p-4 sm:p-5">
        {rechazo.entrenador ? <Nombre entrenador={rechazo.entrenador} /> : null}
        <p className="text-lg font-semibold">{mensaje}</p>
        {rechazo.clase ? <p>Clase de {claseEnTexto(rechazo.clase)}</p> : null}
        {rechazo.asistencia ? <Llegada asistencia={rechazo.asistencia} /> : null}
        {acciones}
      </div>
    </MarcoDeResultado>
  );
}

function Nombre({ entrenador }: { entrenador: EntrenadorDeAsistencia }) {
  return (
    <div>
      <p className="break-words text-3xl font-bold">{nombreDeEntrenador(entrenador)}</p>
      <p className="text-lg">Entrenador</p>
    </div>
  );
}

function Llegada({ asistencia }: { asistencia: AsistenciaDeEntrenador }) {
  const { estadoLlegada, horaLlegada, tipo } = asistencia;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg">
      {estadoLlegada ? (
        <Insignia color={estadoLlegada === 'PUNTUAL' ? 'verde' : 'ambar'}>
          {ETIQUETA_ESTADO_LLEGADA[estadoLlegada]}
        </Insignia>
      ) : tipo === 'REEMPLAZO' ? (
        <Insignia color="azul">Reemplazo</Insignia>
      ) : null}
      <span>Llegó a las {horaLlegada}</span>
    </p>
  );
}
