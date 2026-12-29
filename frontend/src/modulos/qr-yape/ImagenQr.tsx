import { useState } from 'react';

/** Por debajo de este ancho propio, la imagen se agranda en pantalla y el suavizado borraría los bordes de los módulos. */
const ANCHO_QUE_SE_AGRANDA = 600;

/**
 * La imagen de un QR: siempre sobre blanco (la zona de silencio que necesita el lector) y sin suavizado cuando es chica y se agranda, para
 * que se pueda escanear desde otra pantalla (lote 037b, cambio 6).
 */
export function ImagenQr({
  src,
  alt,
  alFallar,
  className = 'h-auto max-h-[70dvh] w-full',
}: {
  src: string;
  alt: string;
  alFallar?: () => void;
  /** El tamaño de la imagen dentro de su cuadro. */
  className?: string;
}) {
  const [chica, setChica] = useState(false);
  return (
    <img
      src={src}
      alt={alt}
      onError={alFallar}
      onLoad={(evento) => {
        const ancho = evento.currentTarget.naturalWidth;
        setChica(ancho > 0 && ancho < ANCHO_QUE_SE_AGRANDA);
      }}
      className={`mx-auto block bg-superficie object-contain ${chica ? '[image-rendering:pixelated]' : ''} ${className}`}
    />
  );
}
