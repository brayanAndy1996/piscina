import { useEffect, useState } from 'react';
import { direccionDelLogo, useVersionDeLogo } from '../lib/logo';
import { Icono, Waves } from './iconos';

type Tamano = 'normal' | 'grande';

const MEDIDA: Record<Tamano, string> = { normal: 'size-11', grande: 'size-14' };

/**
 * El cuadro del logo de la academia (spec 022a, criterio 24; DT-9, PQ-5): del mismo tamaño que el distintivo, con fondo de superficie, el
 * radio de la marca y la sombra de relieve, y la imagen entera dentro (`object-contain`, sin recortar ni deformar). Sin `alt` es decorativo
 * (`aria-hidden`): el nombre de la academia va al lado. Con `alt` (la vista previa de la configuración) lo lee el lector de pantalla.
 */
export function CuadroDeLogo({
  src,
  tamano = 'normal',
  alt = '',
  className = '',
}: {
  src: string;
  tamano?: Tamano;
  alt?: string;
  className?: string;
}) {
  return (
    <span
      {...(alt === '' ? { 'aria-hidden': true } : {})}
      className={`grid ${MEDIDA[tamano]} shrink-0 place-items-center overflow-hidden rounded-marca bg-superficie shadow-relieve${className ? ` ${className}` : ''}`}
    >
      <img src={src} alt={alt} className="size-full object-contain p-1" />
    </span>
  );
}

/**
 * El logo ya cargado: la dirección que se pidió con un objeto `Image`, fuera del DOM (no con `fetch`: las peticiones del marco no
 * cambian, criterio 27). Solo cuando carga se dibuja; mientras carga, si responde 404, 403 o 429 o si falla, no hay nada: el DOM del
 * distintivo es el de la 021 (DT-8). Con un logo nuevo (otra versión) sigue a la vista el anterior hasta que cargue el nuevo.
 */
function useLogoCargado(nombreCorto: string | undefined): string | null {
  const version = useVersionDeLogo(nombreCorto);
  const [cargado, setCargado] = useState<{ nombreCorto: string; direccion: string } | null>(null);

  useEffect(() => {
    if (nombreCorto === undefined) return;
    const direccion = direccionDelLogo(nombreCorto, version);
    const imagen = new Image();
    let vigente = true;
    imagen.onload = () => {
      if (vigente) setCargado({ nombreCorto, direccion });
    };
    imagen.onerror = () => {
      if (vigente) setCargado(null);
    };
    imagen.src = direccion;
    return () => {
      vigente = false;
      imagen.onload = null;
      imagen.onerror = null;
    };
  }, [nombreCorto, version]);

  return nombreCorto !== undefined && cargado?.nombreCorto === nombreCorto ? cargado.direccion : null;
}

/**
 * Solo el logo de la academia (spec 022b, criterios 32 y 33): el cuadro del logo en cuanto carga y, sin logo, nada (a diferencia de
 * `Distintivo`, que cae al distintivo genérico). Lo usan el carnet en pantalla y el ticket, que sin logo se ven como siempre.
 */
export function LogoDeAcademia({
  nombreCorto,
  tamano = 'normal',
  className = '',
}: {
  nombreCorto: string;
  tamano?: Tamano;
  className?: string;
}) {
  const logo = useLogoCargado(nombreCorto);
  return logo ? <CuadroDeLogo src={logo} tamano={tamano} className={className} /> : null;
}

/**
 * El distintivo de la marca (spec 021d, criterio 121; DR-3, DR-10): un cuadro aqua profundo con una ola, decorativo (sin texto ni rol): el
 * nombre va al lado. `normal` mide 44 px (la cabecera y la marca del panel); `grande` mide 56 px (las tarjetas centradas).
 *
 * Con `nombreCorto` (spec 022a, criterios 24 a 29) muestra el logo de esa academia en cuanto carga, en un cuadro del mismo tamaño; sin
 * logo, o sin nombre corto, es el distintivo genérico y no pide nada.
 */
export function Distintivo({ tamano = 'normal', nombreCorto }: { tamano?: Tamano; nombreCorto?: string }) {
  const logo = useLogoCargado(nombreCorto);
  if (logo) return <CuadroDeLogo src={logo} tamano={tamano} />;
  return (
    <span
      aria-hidden="true"
      className={`grid ${MEDIDA[tamano]} shrink-0 place-items-center rounded-marca bg-aqua-profundo text-sobre-aqua shadow-relieve`}
    >
      <Icono icono={Waves} className={tamano === 'grande' ? 'size-8' : 'size-6'} />
    </span>
  );
}
