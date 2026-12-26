import { ESTILO_BOTON, Modal } from '../../componentes/ui';
import { formatearFechaHora } from '../../lib/fechas';
import { ImagenDeFoto } from '../multimedia/GaleriaPorMes';
import { nombreDelAlumno, type PendienteDeFoto } from './TarjetaDeAprobacion';

/**
 * La foto por aprobar en grande (spec 041b, criterio 48). Va fuera de la lista: las tarjetas entran con una animación que las transforma, y dentro de ellas la
 * ventana no quedaría fija sobre la pantalla.
 */
export function VisorDeFotoPendiente({ foto, alCerrar }: { foto: PendienteDeFoto; alCerrar: () => void }) {
  const nombre = nombreDelAlumno(foto);
  const entrenador = `${foto.entrenador.nombres} ${foto.entrenador.apellidos}`;
  return (
    <Modal titulo={`Foto de ${nombre}`} alCerrar={alCerrar} ancho="amplio">
      <div className="mt-3 space-y-3">
        <ImagenDeFoto
          key={foto.id}
          origen="personal"
          id={foto.id}
          tipo="archivo"
          alt={`Foto de ${nombre} enviada por ${entrenador}`}
          className="mx-auto max-h-[60dvh] w-auto max-w-full rounded-control bg-hundido object-contain"
        />
        <p className="break-words text-noche">
          Enviada por {entrenador} el {formatearFechaHora(foto.creadaEn)}
        </p>
        <div className="flex justify-end">
          <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}
