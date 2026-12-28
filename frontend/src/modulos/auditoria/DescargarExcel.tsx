import { Alerta } from '../../componentes/ui';
import { ESTILO_DESCARGA } from '../reportes/DescargasPorPartes';
import type { useDescargarAuditoria } from './hooks';
import { mensajeDeLaDescarga } from './mensajes';
import type { ConsultaDeAuditoria } from './consulta';

/**
 * «Descargar Excel» (spec 036, criterios 25 a 30): baja lo que se está viendo, con los filtros aplicados y el rango que respondió la lista, aunque en el
 * formulario ya se esté escribiendo otra cosa. Mientras se arma, el botón sigue en el teclado y un segundo clic no hace nada.
 */
export function DescargarExcel({
  consulta,
  descarga,
  periodo,
}: {
  consulta: ConsultaDeAuditoria;
  descarga: ReturnType<typeof useDescargarAuditoria>;
  /** «Del 01/03/2027 al 10/03/2027.» */
  periodo: string;
}) {
  const ocupada = descarga.isPending || descarga.cerrandoLaSesion;
  const mensaje = mensajeDeLaDescarga(descarga.error);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-pizarra">{periodo}</p>
        <button
          type="button"
          aria-disabled={ocupada}
          onClick={() => {
            if (!ocupada) descarga.descargar(consulta);
          }}
          className={ESTILO_DESCARGA}
        >
          {descarga.isPending ? 'Preparando el archivo…' : 'Descargar Excel'}
        </button>
      </div>
      {/* La región está siempre en la página para que el lector de pantalla anuncie lo que aparece en ella; vacía, no suma espacio. */}
      <p role="status" className="text-sm text-pizarra empty:-mt-3">
        {descarga.isPending ? 'Puede tardar unos segundos; no cierres la página.' : ''}
      </p>
      {mensaje === null ? null : <Alerta>{mensaje}</Alerta>}
    </div>
  );
}
