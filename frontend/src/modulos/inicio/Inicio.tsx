import { TarjetaCentrada } from '../../componentes/TarjetaCentrada';
import { PuntoLatido } from '../../componentes/ui';
import { type EstadoSistema, useSalud } from './useSalud';

/** Un punto de color por estado (`null`: el punto que late de «Comprobando»): el significado lo lleva el texto y el color solo lo refuerza (criterio 123; DT-68). */
const PRESENTACION: Record<EstadoSistema, { texto: string; punto: string | null }> = {
  comprobando: { texto: 'Comprobando el sistema…', punto: null },
  'en-linea': { texto: 'Sistema en línea', punto: 'bg-exito' },
  'sin-base': { texto: 'Sin conexión con la base de datos', punto: 'bg-atencion' },
  'sin-servidor': { texto: 'No se pudo contactar al servidor', punto: 'bg-error' },
};

export function Inicio() {
  const estado = useSalud();
  const { texto, punto } = PRESENTACION[estado];

  return (
    <TarjetaCentrada>
      <h1 className="titulo-pagina text-center">AquaGestión</h1>
      <p
        role="status"
        aria-live="polite"
        className="mt-4 flex items-center justify-center gap-2.5 font-medium text-noche"
      >
        {punto === null ? (
          <PuntoLatido className="size-2.5" />
        ) : (
          <span aria-hidden="true" className={`inline-block size-2.5 shrink-0 rounded-full ${punto}`} />
        )}
        <span>{texto}</span>
      </p>
    </TarjetaCentrada>
  );
}
