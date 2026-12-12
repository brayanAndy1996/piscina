import { CampoFoto } from '../../foto/CampoFoto';
import type { FotoElegida } from '../../foto/hooks';
import { FOTO_MEGABYTES_MAXIMOS } from '../../foto/validacion';

interface Propiedades {
  foto: FotoElegida | null;
  aviso: string | null;
  alElegir: (archivo: File | null) => void;
}

/**
 * Paso de la foto, opcional (HU-01, D-20, D-24; criterio 43 de 005): se puede seguir sin foto. La foto no viaja con el formulario: se sube
 * aparte, después de que la solicitud queda creada (criterio 34).
 */
export function PasoFoto({ foto, aviso, alElegir }: Propiedades) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-pizarra">
        Sube la <strong>foto del alumno para su carnet</strong>: una foto de su rostro. Es opcional: puedes seguir sin
        ella y subirla después desde el enlace de seguimiento de tu solicitud.
      </p>
      <p className="text-sm text-pizarra">
        <strong>No es el comprobante de pago.</strong> El comprobante de Yape o transferencia se envía después de
        inscribirte, desde el enlace de seguimiento.
      </p>
      <p className="text-sm text-pizarra">
        Archivo JPG o PNG de hasta {FOTO_MEGABYTES_MAXIMOS} MB. En el celular puedes tomarla con la cámara.
      </p>
      <CampoFoto foto={foto} aviso={aviso} alElegir={alElegir} />
    </div>
  );
}
