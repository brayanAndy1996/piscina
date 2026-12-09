import { Icono, Waves } from './iconos';

/**
 * El distintivo genérico de la marca (spec 021d, criterio 121; DR-3, DR-10): un cuadro aqua profundo con una ola. Es decorativo (sin texto ni
 * rol): el nombre va al lado. `normal` mide 44 px (la cabecera y la marca del panel); `grande` mide 56 px (las tarjetas centradas). El lugar
 * del logo queda preparado: la historia 022 lo mostrará aquí.
 */
export function Distintivo({ tamano = 'normal' }: { tamano?: 'normal' | 'grande' }) {
  return (
    <span
      aria-hidden="true"
      className={`grid ${tamano === 'grande' ? 'size-14' : 'size-11'} shrink-0 place-items-center rounded-marca bg-aqua-profundo text-sobre-aqua shadow-relieve`}
    >
      <Icono icono={Waves} className={tamano === 'grande' ? 'size-8' : 'size-6'} />
    </span>
  );
}
