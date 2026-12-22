import type { Multimedia } from '@aquagestion/contratos';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { entregarArchivo } from '../caja/descarga';
import { nombreDeFoto, pedirFotoPropia } from './descarga';
import { mensajeDeDescarga } from './mensajes';
import { useDescargaDeFotos } from './useDescargaDeFotos';

/** «Descargar» una foto propia (lote 037, criterio 8.1): la pide con la ruta de siempre y la guarda con la fecha y la hora de Lima. */
export function DescargarFoto({ foto }: { foto: Multimedia }) {
  const { pendiente, mensaje, cerrandoLaSesion, descargar } = useDescargaDeFotos(mensajeDeDescarga);

  const empezar = () =>
    void descargar(async ({ senal, sigue }) => {
      const contenido = await pedirFotoPropia(foto.id, senal);
      if (sigue()) entregarArchivo(contenido, nombreDeFoto(foto.subidaEn));
      return null;
    });

  return (
    <>
      <button
        type="button"
        onClick={empezar}
        disabled={pendiente || cerrandoLaSesion}
        className={ESTILO_BOTON.primario}
      >
        {pendiente ? 'Descargando…' : 'Descargar'}
      </button>
      {mensaje ? (
        <div className="order-first w-full">
          <Alerta>{mensaje}</Alerta>
        </div>
      ) : null}
    </>
  );
}
