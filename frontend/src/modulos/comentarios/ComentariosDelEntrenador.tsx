import type { ComentarioDelEntrenador } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { formatearFecha, mesActualEnLima } from '../../lib/fechas';
import { mensajeGeneral } from '../../lib/errores';
import { alcanceDe } from '../../lib/permisos';
import { EstadoDePropuesta } from '../aprobaciones/EstadoDePropuesta';
import { CargaDelProgreso } from '../evaluaciones/CargaDelProgreso';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { DialogoComentario } from './DialogoComentario';
import { useComentariosDelEntrenador } from './hooks';

interface Propiedades {
  alumnoId: string;
  nombre: string;
  /** El mes en curso de Lima, `AAAA-MM`, del día de la API. */
  mesEnCurso: string;
}

/**
 * La sección «Comentarios» de la ficha del entrenador (spec 041a, criterios 19, 27 y 32): los confirmados de todos y los suyos en cualquier estado, del más nuevo
 * al más antiguo, y «Escribir un comentario». Un rechazado de este mes se puede corregir y enviar de nuevo (es un comentario nuevo).
 */
export function ComentariosDelEntrenador({ alumnoId, nombre, mesEnCurso }: Propiedades) {
  const id = useId();
  const usuario = useUsuario();
  const consulta = useComentariosDelEntrenador(alumnoId);
  useAlPerderSesion(consulta.error);
  const [dialogo, setDialogo] = useState<{ textoInicial?: string } | null>(null);
  const [hecho, setHecho] = useState(false);
  const datos = consulta.data;
  const puedeEnviar = alcanceDe(usuario.rol, 'EDITAR_RENDIMIENTO') === 'CON_APROBACION';

  if (!datos) {
    return (
      <CargaDelProgreso
        titulo="Comentarios"
        cargando="los comentarios"
        error={consulta.error}
        mensaje={mensajeGeneral}
        reintentar={() => void consulta.refetch()}
      />
    );
  }

  const escribir = (textoInicial?: string) => {
    setHecho(false);
    setDialogo(textoInicial === undefined ? {} : { textoInicial });
  };

  return (
    <section aria-labelledby={id} className="seccion space-y-3 p-4 sm:p-6">
      <h2 id={id} className="titulo-seccion">
        Comentarios
      </h2>
      {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
        <Alerta>No pudimos actualizar los comentarios. Lo que ves puede estar desactualizado.</Alerta>
      ) : null}
      {hecho ? (
        <p role="status" className="rounded-control border border-exito/30 bg-exito-fondo p-3 font-medium text-exito">
          Enviamos tu comentario a recepción. La familia lo verá cuando lo confirmen.
        </p>
      ) : null}
      {puedeEnviar ? (
        <button type="button" onClick={() => escribir()} className={`${ESTILO_BOTON.primario} max-sm:w-full`}>
          Escribir un comentario
        </button>
      ) : null}
      {datos.comentarios.length === 0 ? (
        <p className="text-noche">Todavía no hay comentarios de este alumno.</p>
      ) : (
        <ul aria-label="Comentarios" className="space-y-2">
          {datos.comentarios.map((comentario) => (
            <Comentario
              key={comentario.id}
              comentario={comentario}
              alCorregir={
                puedeEnviar &&
                comentario.esMio &&
                comentario.estado === 'RECHAZADA' &&
                mesActualEnLima(new Date(comentario.escritoEn)) === mesEnCurso
                  ? () => escribir(comentario.texto)
                  : null
              }
            />
          ))}
        </ul>
      )}
      {datos.hayMas ? <p className="text-sm text-pizarra">Se muestran solo los más recientes.</p> : null}
      {dialogo ? (
        <DialogoComentario
          alumnoId={alumnoId}
          nombre={nombre}
          {...(dialogo.textoInicial === undefined ? {} : { textoInicial: dialogo.textoInicial })}
          alCerrar={() => setDialogo(null)}
          alEnviado={() => {
            setDialogo(null);
            setHecho(true);
          }}
        />
      ) : null}
    </section>
  );
}

function Comentario({
  comentario,
  alCorregir,
}: {
  comentario: ComentarioDelEntrenador;
  alCorregir: (() => void) | null;
}) {
  const { entrenador, esMio, estado } = comentario;
  return (
    <li className="space-y-2 rounded-control border border-separador bg-suave p-3">
      <p className="break-words whitespace-pre-line text-noche">{comentario.texto}</p>
      <p className="text-sm text-pizarra">
        {entrenador.nombres} {entrenador.apellidos} · {formatearFecha(comentario.escritoEn)}
      </p>
      {esMio ? (
        <div className="flex flex-wrap items-center gap-2">
          <Insignia color="gris">Tuyo</Insignia>
          <EstadoDePropuesta
            estado={estado}
            motivo={estado === 'ANULADA' ? comentario.motivoAnulacion : comentario.motivoRechazo}
          />
        </div>
      ) : null}
      {alCorregir ? (
        <button
          type="button"
          onClick={alCorregir}
          aria-label={`Corregir y enviar de nuevo el comentario del ${formatearFecha(comentario.escritoEn)}`}
          className={ESTILO_BOTON.secundario}
        >
          Corregir y enviar de nuevo
        </button>
      ) : null}
    </li>
  );
}
