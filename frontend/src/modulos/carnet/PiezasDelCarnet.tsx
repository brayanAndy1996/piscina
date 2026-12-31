import { Distintivo } from '../../componentes/Distintivo';
import { formatearFechaHora } from '../../lib/fechas';
import { useUsuario } from '../sesion/contexto';
import { QrDelCarnet } from './QrDelCarnet';

/** Las piezas que comparten la tarjeta del alumno (`VistaCarnet`) y la del entrenador (`VistaCarnetEntrenador`, spec 047a, criterio 25). */

/** El encabezado, con el color de los encabezados de la academia (048a, criterio 16): su logo o, sin él, el símbolo de Mybra Tech (046, criterio 5.1), el título y la academia. */
export function EncabezadoDelCarnet({ titulo, academia }: { titulo: string; academia: string }) {
  const { nombreCorto } = useUsuario().academia;
  return (
    <header className="flex items-center justify-center gap-3 bg-encabezado px-4 py-3 text-center text-sobre-aqua">
      {/* El logo de la academia (spec 022b, criterio 32) o, sin él, el símbolo de Mybra Tech (046, criterio 5.1). */}
      <Distintivo nombreCorto={nombreCorto} />
      <div className="min-w-0">
        <p className="break-words text-etiqueta font-semibold uppercase tracking-wide">{titulo}</p>
        <p className="titulo-tarjeta break-words text-sobre-aqua">{academia}</p>
      </div>
    </header>
  );
}

/** La foto de la persona o «Foto pendiente» (D-24). */
export function FotoDelCarnet({ foto, nombre }: { foto: string | null; nombre: string }) {
  return foto ? (
    <img
      src={foto}
      alt={`Foto de ${nombre}`}
      className="h-28 w-24 shrink-0 rounded-control border border-borde-suave object-cover"
    />
  ) : (
    <div
      role="img"
      aria-label="Foto pendiente"
      className="flex h-28 w-24 shrink-0 items-center justify-center rounded-control bg-hundido p-2 text-center text-sm font-medium text-pizarra border border-borde-suave"
    >
      Foto pendiente
    </div>
  );
}

/** El QR grande con sus dos textos, o el aviso de que todavía no se generó. El contenido solo se dibuja. */
export function SeccionDelQr({ qr }: { qr: { contenido: string; generadoEn: string } | null }) {
  return (
    <section
      aria-label="Código QR"
      className="flex flex-col items-center gap-2 border-t border-dashed border-borde-campo pt-5"
    >
      {qr ? (
        <>
          <QrDelCarnet contenido={qr.contenido} />
          <p className="text-center text-sm text-pizarra">Muestra este QR en la entrada de la piscina.</p>
          <p className="text-center text-etiqueta text-pizarra">QR generado el {formatearFechaHora(qr.generadoEn)}</p>
        </>
      ) : (
        <p className="rounded-control border border-atencion/30 bg-atencion-fondo p-3 text-center text-atencion">
          QR sin generar: pide en recepción que lo generen
        </p>
      )}
    </section>
  );
}
