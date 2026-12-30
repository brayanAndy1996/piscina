import simboloMybraTech from '../assets/mybratech-simbolo.png';
import { useLogoCargado } from '../lib/logo';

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
 * Solo el logo de la academia (spec 022b, criterio 33): el cuadro del logo en cuanto carga y, sin logo, nada (a diferencia de
 * `Distintivo`, que cae al símbolo de Mybra Tech). Lo usa el ticket, que sin logo se ve como siempre.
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
 * El distintivo de la marca (spec 021d, criterio 121; 046, criterios 5.1 y 5.3): el símbolo de Mybra Tech en un cuadro blanco,
 * decorativo (sin texto ni rol): el nombre va al lado. `normal` mide 44 px (la cabecera y la marca del panel); `grande` mide 56 px
 * (las tarjetas centradas).
 *
 * Con `nombreCorto` (spec 022a, criterios 24 a 29) muestra el logo de esa academia en cuanto carga, en un cuadro del mismo tamaño; sin
 * logo, o sin nombre corto, es el símbolo de Mybra Tech y no pide nada.
 */
export function Distintivo({ tamano = 'normal', nombreCorto }: { tamano?: Tamano; nombreCorto?: string }) {
  const logo = useLogoCargado(nombreCorto);
  return <CuadroDeLogo src={logo ?? simboloMybraTech} tamano={tamano} />;
}
