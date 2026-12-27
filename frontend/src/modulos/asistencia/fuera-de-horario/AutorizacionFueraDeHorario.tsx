import { puede } from '@aquagestion/contratos';
import { useState } from 'react';
import { ESTILO_BOTON } from '../../../componentes/ui';
import { useUsuario } from '../../sesion/contexto';
import type { SalidaDeMarcado } from '../api';
import type { RespuestaDeMarcado } from '../hooks';
import type { IdentidadDelIntento } from './api';
import { DialogoAutorizar } from './DialogoAutorizar';

interface Propiedades {
  /** Lo que muestra la zona de resultado. El botón solo sale con la tarjeta amarilla de `FUERA_DE_HORARIO` o de `ASISTENCIA_YA_REGISTRADA`. */
  respuesta: RespuestaDeMarcado;
  /** El contenido del QR o el alumno de la búsqueda del intento que produjo `respuesta`. */
  identidad: IdentidadDelIntento;
  /** La autorización terminó: la asistencia registrada o uno de los rechazos de negocio, que la zona de resultado muestra como el escaneo. */
  alRegistrar: (salida: SalidaDeMarcado) => void;
}

/**
 * El botón debajo de la tarjeta amarilla y el diálogo que abre (spec 020, criterios 29 a 32): «Autorizar» con «fuera de su horario» y, desde que se puede
 * más de una clase por día (045a, criterio 24), «Autorizar otra clase» con «ya registró su asistencia». Solo lo ve quien
 * tiene `AUTORIZAR_ASISTENCIA_OTRO_HORARIO`; la API lo vuelve a comprobar. Si llega otra respuesta con el diálogo abierto, el diálogo se cierra.
 */
export function AutorizacionFueraDeHorario({ respuesta, identidad, alRegistrar }: Propiedades) {
  const usuario = useUsuario();
  const [abiertaPara, setAbiertaPara] = useState<RespuestaDeMarcado | null>(null);

  if (
    respuesta.tipo !== 'RECHAZADA' ||
    (respuesta.codigo !== 'FUERA_DE_HORARIO' && respuesta.codigo !== 'ASISTENCIA_YA_REGISTRADA') ||
    !puede(usuario.rol, 'AUTORIZAR_ASISTENCIA_OTRO_HORARIO')
  ) {
    return null;
  }

  return (
    <>
      <div>
        <button
          type="button"
          onClick={() => setAbiertaPara(respuesta)}
          className={`${ESTILO_BOTON.primario} w-full sm:w-auto`}
        >
          {respuesta.codigo === 'ASISTENCIA_YA_REGISTRADA' ? 'Autorizar otra clase' : 'Autorizar'}
        </button>
      </div>
      {abiertaPara === respuesta ? (
        <DialogoAutorizar
          alumno={respuesta.rechazo.alumno}
          identidad={identidad}
          alCerrar={() => setAbiertaPara(null)}
          alTerminar={(salida) => {
            setAbiertaPara(null);
            alRegistrar(salida);
          }}
        />
      ) : null}
    </>
  );
}
