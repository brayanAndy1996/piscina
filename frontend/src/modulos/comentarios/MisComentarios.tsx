import { useId } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { formatearFecha } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { useMisComentarios } from './hooks';

/**
 * «Comentarios de los entrenadores» dentro de «Mi progreso» (spec 041a, criterios 26 y 34; D-14): solo los confirmados, con la fecha y el nombre, en solo
 * lectura. Sin ninguno, no aparece.
 */
export function MisComentarios() {
  const id = useId();
  const consulta = useMisComentarios();
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;

  if (!datos) {
    if (!consulta.isError || esErrorDeApi(consulta.error, 401)) return null;
    return (
      <div className="space-y-2">
        <Alerta>No pudimos cargar los comentarios de los entrenadores.</Alerta>
        <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
          Volver a intentar
        </button>
      </div>
    );
  }
  if (datos.comentarios.length === 0) return null;

  return (
    <div className="space-y-2">
      <h3 id={id} className="titulo-tarjeta">
        Comentarios de los entrenadores
      </h3>
      <ul aria-labelledby={id} className="space-y-2">
        {datos.comentarios.map((comentario, indice) => (
          <li
            key={`${comentario.escritoEn}-${indice}`}
            className="space-y-1 rounded-control border border-separador bg-suave p-3"
          >
            <p className="break-words whitespace-pre-line text-noche">{comentario.texto}</p>
            <p className="text-sm text-pizarra">
              {comentario.entrenador.nombres} {comentario.entrenador.apellidos} · {formatearFecha(comentario.escritoEn)}
            </p>
          </li>
        ))}
      </ul>
      {datos.hayMas ? <p className="text-sm text-pizarra">Se muestran solo los más recientes.</p> : null}
    </div>
  );
}
