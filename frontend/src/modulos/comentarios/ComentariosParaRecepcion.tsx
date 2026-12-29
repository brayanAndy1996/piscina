import type { ComentarioDelPersonal } from '@aquagestion/contratos';
import { puede } from '@aquagestion/contratos';
import { useId, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { formatearFechaHora } from '../../lib/fechas';
import { mensajeGeneral } from '../../lib/errores';
import { anularComentario } from '../aprobaciones/api';
import { DialogoConMotivo } from '../aprobaciones/DialogoConMotivo';
import { mensajeDeResolver } from '../aprobaciones/mensajes';
import { CargaDelProgreso } from '../evaluaciones/CargaDelProgreso';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { useComentariosDelPersonal } from './hooks';

const nombreDe = ({ entrenador }: ComentarioDelPersonal) => `${entrenador.nombres} ${entrenador.apellidos}`;

/**
 * La sección «Comentarios» de `/panel/alumnos/{id}` (spec 041a, criterios 21, 28 y 33; P-3): los comentarios confirmados, los que hoy ve la familia, con
 * «Anular» para quien puede aprobar. Lo pendiente está en «Aprobaciones».
 */
export function ComentariosParaRecepcion({ alumnoId }: { alumnoId: string }) {
  const id = useId();
  const usuario = useUsuario();
  const consulta = useComentariosDelPersonal(alumnoId);
  useAlPerderSesion(consulta.error);
  const [anulando, setAnulando] = useState<ComentarioDelPersonal | null>(null);
  const [hecho, setHecho] = useState(false);
  const datos = consulta.data;
  const puedeAnular = puede(usuario.rol, 'APROBAR_PROPUESTAS');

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
          Se anuló el comentario. La familia ya no lo ve.
        </p>
      ) : null}
      {datos.comentarios.length === 0 ? (
        <p className="text-noche">Todavía no hay comentarios confirmados de este alumno.</p>
      ) : (
        <ul aria-label="Comentarios" className="space-y-2">
          {datos.comentarios.map((comentario) => (
            <li
              key={comentario.id}
              className="flex flex-col gap-2 rounded-control border border-separador bg-suave p-3 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <p className="break-words whitespace-pre-line text-noche">{comentario.texto}</p>
                <p className="text-sm text-pizarra">
                  {nombreDe(comentario)} · {formatearFechaHora(comentario.escritoEn)}
                </p>
              </div>
              {puedeAnular ? (
                <button
                  type="button"
                  onClick={() => {
                    setHecho(false);
                    setAnulando(comentario);
                  }}
                  aria-label={`Anular el comentario de ${nombreDe(comentario)} del ${formatearFechaHora(comentario.escritoEn)}`}
                  className={`${ESTILO_BOTON.secundario} shrink-0`}
                >
                  Anular
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {datos.hayMas ? <p className="text-sm text-pizarra">Se muestran solo los más recientes.</p> : null}
      {anulando ? (
        <DialogoConMotivo
          key={anulando.id}
          titulo="Anular el comentario"
          descripcion={`Comentario de ${nombreDe(anulando)}: «${anulando.texto}». La familia dejará de verlo y su autor leerá el motivo.`}
          etiqueta="Motivo de la anulación"
          ayuda="De 3 a 200 caracteres."
          textoDelBoton="Anular el comentario"
          textoEnviando="Anulando…"
          enviar={(datosDelMotivo) => anularComentario(anulando.id, datosDelMotivo)}
          mensajeDeError={(error) => mensajeDeResolver(error, 'COMENTARIO')}
          alCerrar={() => setAnulando(null)}
          alTerminar={() => {
            setAnulando(null);
            setHecho(true);
          }}
        />
      ) : null}
    </section>
  );
}
