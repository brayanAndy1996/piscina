import type { Multimedia } from '@aquagestion/contratos';
import { ESTILO_BOTON, Modal } from '../../componentes/ui';
import { formatearFecha, formatearFechaHora } from '../../lib/fechas';
import type { OrigenDeFotos } from './api';
import { DescargarFoto } from './DescargarFoto';
import { ImagenDeFoto, nombreDelAutor } from './GaleriaPorMes';

interface Propiedades {
  foto: Multimedia;
  origen: OrigenDeFotos;
  alCerrar: () => void;
}

/**
 * La foto completa en una ventana (spec 014a, criterios 28 y 29): la carga con la cookie de la sesión desde `/archivo`, dice quién la subió y cuándo
 * (hora de Lima) y se cierra con «Cerrar», con Escape o tocando el fondo. No edita: borrar se hace desde la lista (con su confirmación).
 */
export function VisorDeFoto({ foto, origen, alCerrar }: Propiedades) {
  return (
    <Modal titulo={`Foto del ${formatearFecha(foto.subidaEn)}`} alCerrar={alCerrar} ancho="amplio">
      <div className="mt-3 space-y-3">
        <ImagenDeFoto
          origen={origen}
          id={foto.id}
          tipo="archivo"
          alt={`Foto subida el ${formatearFecha(foto.subidaEn)} por ${nombreDelAutor(foto)}`}
          className="mx-auto max-h-[65vh] w-auto max-w-full rounded-control bg-hundido object-contain"
        />
        <p className="break-words text-noche">
          Subida por {nombreDelAutor(foto)} el {formatearFechaHora(foto.subidaEn)}
        </p>
        <div className="flex flex-wrap justify-end gap-3">
          {/* Solo el alumno y el apoderado descargan sus fotos; la galería del personal no cambia (lote 037, criterio 8.1). */}
          {origen === 'propio' ? <DescargarFoto foto={foto} /> : null}
          <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}
