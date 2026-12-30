import type { CarnetDeEntrenador } from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import { EncabezadoDelCarnet, FotoDelCarnet, SeccionDelQr } from './PiezasDelCarnet';

interface Propiedades {
  carnet: CarnetDeEntrenador;
  /** Los botones que le tocan a quien mira (descargar, foto, QR). */
  acciones?: ReactNode;
}

/**
 * La tarjeta del carnet del entrenador (spec 047a, criterios 19 y 25; D-44.2): la academia, la foto o «Foto pendiente», el nombre, el DNI,
 * «Entrenador» y el QR. Sin nivel, estado, plan, horario ni vigencia. El texto del QR solo se usa para dibujarlo.
 */
export function VistaCarnetEntrenador({ carnet, acciones }: Propiedades) {
  const { academia, entrenador, foto, qr } = carnet;
  const nombre = `${entrenador.nombres} ${entrenador.apellidos}`;

  return (
    <article aria-label={`Carnet de ${nombre}`} className="tarjeta destacada mx-auto w-full max-w-md overflow-hidden">
      <EncabezadoDelCarnet titulo="Carnet de entrenador" academia={academia.nombre} />

      <div className="space-y-5 p-4 sm:p-5">
        <div className="flex items-center gap-4">
          <FotoDelCarnet foto={foto} nombre={nombre} />
          <div className="min-w-0 space-y-1">
            <h2 className="titulo-seccion break-words">{nombre}</h2>
            <p className="text-pizarra">
              DNI <span className="font-semibold tabular-nums text-noche">{entrenador.dni}</span>
            </p>
            <p className="text-pizarra">Entrenador</p>
          </div>
        </div>

        <SeccionDelQr qr={qr} />

        {acciones ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-center">{acciones}</div>
        ) : null}
      </div>
    </article>
  );
}
