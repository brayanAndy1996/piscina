import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { DescargaCanceladaError } from '../../lib/descargas-en-curso';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useClavesCarnet, useDescargarPdfDelCarnet, useDescargarPdfDelCarnetDeEntrenador } from './hooks';
import { mensajeDeCarnetDeEntrenador, mensajeDeDescarga } from './mensajes';

/** «Descargar PDF» del carnet (criterio 11 de 008). Con `alumnoId` nulo descarga el de la propia persona. El aviso de error va debajo del botón. */
export function BotonDescargarPdf({ alumnoId }: { alumnoId: string | null }) {
  const descarga = useDescargarPdfDelCarnet(alumnoId);
  return <Boton descarga={descarga} mensaje={mensajeDeDescarga} />;
}

/**
 * El mismo botón para el carnet de un entrenador (spec 047a, criterio 15). Con `entrenadorId` nulo es el propio. Con un 403 vuelve a pedir lo
 * que se ve: si ya no hay permiso, no queda ningún dato a la vista (criterio 26).
 */
export function BotonDescargarPdfDeEntrenador({ entrenadorId }: { entrenadorId: string | null }) {
  const descarga = useDescargarPdfDelCarnetDeEntrenador(entrenadorId);
  const cliente = useQueryClient();
  const claves = useClavesCarnet();
  const sinPermiso = esErrorDeApi(descarga.error, 403);
  useEffect(() => {
    if (sinPermiso) void cliente.invalidateQueries({ queryKey: claves.todas });
    // Solo reacciona a una falla nueva: las claves se arman de nuevo en cada dibujo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sinPermiso]);
  return (
    <Boton
      descarga={descarga}
      mensaje={(error) => `No pudimos descargar el PDF. ${mensajeDeCarnetDeEntrenador(error)}`}
    />
  );
}

function Boton({
  descarga,
  mensaje,
}: {
  descarga: ReturnType<typeof useDescargarPdfDelCarnet>;
  mensaje: (error: unknown) => string;
}) {
  useAlPerderSesion(descarga.error);
  const ocupado = descarga.isPending || descarga.cerrandoLaSesion;
  const mostrarError =
    descarga.isError &&
    !(descarga.error instanceof DescargaCanceladaError) &&
    !esErrorDeApi(descarga.error, 401) &&
    !esErrorDeCambioDeSesion(descarga.error);

  return (
    <>
      <button type="button" onClick={descarga.descargar} disabled={ocupado} className={ESTILO_BOTON.primario}>
        {descarga.isPending ? 'Preparando el PDF…' : 'Descargar PDF'}
      </button>
      {mostrarError ? (
        <div className="w-full">
          <Alerta>{mensaje(descarga.error)}</Alerta>
        </div>
      ) : null}
    </>
  );
}
