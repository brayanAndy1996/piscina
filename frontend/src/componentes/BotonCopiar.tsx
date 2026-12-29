import { useState } from 'react';
import { ESTILO_BOTON } from './ui';

/**
 * Copia un texto al portapapeles y avisa si se pudo o no (DT-1 del lote 046). `detalle` completa el nombre accesible cuando hay varios
 * botones con la misma etiqueta en la pantalla («Copiar» → «Copiar número de Yape»).
 */
export function BotonCopiar({ texto, etiqueta, detalle }: { texto: string; etiqueta: string; detalle?: string }) {
  const [estado, setEstado] = useState<'inicial' | 'copiado' | 'fallo'>('inicial');
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setEstado('copiado');
    } catch {
      setEstado('fallo');
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => void copiar()}
        aria-label={detalle ? `${etiqueta} ${detalle}` : undefined}
        className={ESTILO_BOTON.secundario}
      >
        {etiqueta}
      </button>
      {estado === 'copiado' ? (
        <span role="status" className="text-sm font-medium text-exito">
          Copiado
        </span>
      ) : null}
      {estado === 'fallo' ? (
        <span role="status" className="text-sm font-medium text-error">
          No se pudo copiar. Selecciona el texto y cópialo.
        </span>
      ) : null}
    </div>
  );
}
