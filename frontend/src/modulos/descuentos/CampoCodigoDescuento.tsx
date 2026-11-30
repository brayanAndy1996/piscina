import { codigoDescuentoEntradaSchema, LONGITUD_MAXIMA_CODIGO_DESCUENTO_ENTRADA } from '@aquagestion/contratos';
import { type KeyboardEvent, useId, useState } from 'react';
import { CampoTexto, ESTILO_BOTON } from '../../componentes/ui';

interface Propiedades {
  /** El código que está aplicado (el texto normalizado que devolvió la API), o `null`. */
  aplicado: string | null;
  /** Hay una petición en curso: los botones esperan. */
  ocupado?: boolean;
  /** El motivo por el que la API no aceptó el código (DR-10), junto al campo. */
  error?: string | null;
  /** Se llama con lo que escribió la persona, tal cual; la API lo normaliza y decide. */
  alAplicar: (texto: string) => void;
  alQuitar: () => void;
  titulo?: string;
  etiquetaAplicar?: string;
  etiquetaQuitar?: string;
}

/**
 * El código de descuento opcional (HU-10, 4.1 de los requerimientos): un campo con «Aplicar» y, ya aplicado, el código con «Quitar». La web no valida el
 * código ni calcula el descuento: manda lo que escribió la persona y muestra lo que decide la API. Enter aplica y no envía el formulario que lo contiene.
 */
export function CampoCodigoDescuento({
  aplicado,
  ocupado = false,
  error = null,
  alAplicar,
  alQuitar,
  titulo = '¿Tienes un código de descuento?',
  etiquetaAplicar = 'Aplicar',
  etiquetaQuitar = 'Quitar',
}: Propiedades) {
  const idTitulo = useId();
  return (
    <section aria-labelledby={idTitulo} className="space-y-2 rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <h3 id={idTitulo} className="text-base font-semibold text-slate-900">
        {titulo}
      </h3>
      {aplicado ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p role="status" className="text-slate-900">
            Código <strong className="font-mono">{aplicado}</strong> aplicado.
          </p>
          <button type="button" onClick={alQuitar} disabled={ocupado} className={ESTILO_BOTON.secundario}>
            {etiquetaQuitar}
          </button>
        </div>
      ) : (
        <EntradaDelCodigo ocupado={ocupado} error={error} alAplicar={alAplicar} etiquetaAplicar={etiquetaAplicar} />
      )}
    </section>
  );
}

/** El campo y su botón. Vive aparte para que el texto escrito se borre solo cuando el código se aplica (el campo se desmonta). */
function EntradaDelCodigo({
  ocupado,
  error,
  alAplicar,
  etiquetaAplicar,
}: Pick<Propiedades, 'ocupado' | 'error' | 'alAplicar'> & { etiquetaAplicar: string }) {
  const [texto, setTexto] = useState('');
  const [errorLocal, setErrorLocal] = useState<string | null>(null);

  const aplicar = () => {
    const valido = codigoDescuentoEntradaSchema.safeParse(texto.trim());
    if (!valido.success) {
      setErrorLocal(valido.error.issues[0]?.message ?? 'Escribe el código.');
      return;
    }
    setErrorLocal(null);
    alAplicar(valido.data);
  };
  const alPulsar = (evento: KeyboardEvent<HTMLInputElement>) => {
    if (evento.key !== 'Enter') return;
    evento.preventDefault();
    if (!ocupado) aplicar();
  };

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <CampoTexto
          etiqueta="Código de descuento"
          value={texto}
          onChange={(evento) => {
            setTexto(evento.target.value);
            setErrorLocal(null);
          }}
          onKeyDown={alPulsar}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={LONGITUD_MAXIMA_CODIGO_DESCUENTO_ENTRADA}
          error={errorLocal ?? error ?? undefined}
        />
      </div>
      <button type="button" onClick={aplicar} disabled={ocupado} className={`${ESTILO_BOTON.secundario} sm:mt-6`}>
        {etiquetaAplicar}
      </button>
    </div>
  );
}
