import type { Multimedia } from '@aquagestion/contratos';
import { useState } from 'react';
import { formatearFecha, formatearMes } from '../../lib/fechas';
import { tituloDelMes } from '../evaluaciones/etiquetas';
import { type OrigenDeFotos, rutaDeFoto } from './api';
import { TEXTO_FOTO_NO_CARGA } from './mensajes';

export function nombreDelAutor(foto: Multimedia): string {
  return `${foto.subidoPor.nombres} ${foto.subidoPor.apellidos}`;
}

/** Las fotos agrupadas por mes en el orden en que llegan (la API las ordena por mes y por hora de subida, de la más nueva a la más vieja). */
export function agruparPorMes(fotos: readonly Multimedia[]): { mes: string; fotos: Multimedia[] }[] {
  const grupos: { mes: string; fotos: Multimedia[] }[] = [];
  for (const foto of fotos) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.mes === foto.mes) ultimo.fotos.push(foto);
    else grupos.push({ mes: foto.mes, fotos: [foto] });
  }
  return grupos;
}

/**
 * Una imagen que se pide con la cookie de la sesión (mismo origen). Si la API responde con un error (la foto se borró, la sesión venció), muestra un
 * recuadro con el aviso en lugar de una imagen rota. Se usa tanto para las miniaturas como para la foto completa.
 */
export function ImagenDeFoto({
  origen,
  id,
  tipo,
  alt,
  className,
}: {
  origen: OrigenDeFotos;
  id: string;
  tipo: 'archivo' | 'miniatura';
  alt: string;
  className: string;
}) {
  const [fallo, setFallo] = useState(false);
  if (fallo) {
    return (
      <span
        role="img"
        aria-label={TEXTO_FOTO_NO_CARGA}
        className={`${className} flex items-center justify-center bg-slate-100 p-2 text-center text-sm text-slate-700`}
      >
        {TEXTO_FOTO_NO_CARGA}
      </span>
    );
  }
  return (
    <img
      src={rutaDeFoto(origen, id, tipo)}
      alt={alt}
      loading={tipo === 'miniatura' ? 'lazy' : 'eager'}
      decoding="async"
      onError={() => setFallo(true)}
      className={className}
    />
  );
}

interface Propiedades {
  fotos: readonly Multimedia[];
  origen: OrigenDeFotos;
  /** Se llama con la foto cuya miniatura se tocó. */
  alAbrir: (foto: Multimedia) => void;
  /** Dice quién subió cada foto debajo de la miniatura (administrador y alumno; el entrenador solo ve las suyas). */
  mostrarAutor: boolean;
  /** Sin esta función no hay botón «Borrar» (el panel del alumno es de solo lectura, D-14). */
  alBorrar?: (foto: Multimedia) => void;
}

/**
 * Las fotos de un alumno por mes (spec 014a, criterios 28 y 29): miniaturas que abren la foto completa, con el nombre de quien la subió si se pide y
 * «Borrar» si se pasa `alBorrar`. La comparten la sección «Fotos» del entrenador y del administrador y «Mis fotos» del alumno. No usa el reloj del
 * navegador: el mes sale de la API y la fecha se muestra en hora de Lima.
 */
export function GaleriaPorMes({ fotos, origen, alAbrir, mostrarAutor, alBorrar }: Propiedades) {
  return (
    <div className="space-y-4">
      {agruparPorMes(fotos).map(({ mes, fotos: delMes }) => (
        <div key={mes} className="space-y-2">
          <h3 className="text-lg font-semibold text-slate-900">{tituloDelMes(mes)}</h3>
          <ul
            aria-label={`Fotos de ${formatearMes(mes)}`}
            className="grid grid-cols-2 gap-3 min-[480px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-5"
          >
            {delMes.map((foto) => {
              const fecha = formatearFecha(foto.subidaEn);
              return (
                <li key={foto.id} className="min-w-0 space-y-1">
                  <button
                    type="button"
                    onClick={() => alAbrir(foto)}
                    aria-label={`Ver la foto del ${fecha}, subida por ${nombreDelAutor(foto)}`}
                    className="block w-full overflow-hidden rounded-lg ring-1 ring-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                  >
                    <ImagenDeFoto
                      origen={origen}
                      id={foto.id}
                      tipo="miniatura"
                      alt=""
                      className="aspect-square w-full bg-slate-100 object-cover"
                    />
                  </button>
                  <p className="text-sm text-slate-700">{fecha}</p>
                  {mostrarAutor ? (
                    <p className="break-words text-sm text-slate-800">Subida por {nombreDelAutor(foto)}</p>
                  ) : null}
                  {alBorrar ? (
                    <button
                      type="button"
                      onClick={() => alBorrar(foto)}
                      aria-label={`Borrar la foto del ${fecha}`}
                      className="min-h-11 w-full rounded-lg px-3 py-2 text-sm font-medium text-red-800 ring-1 ring-red-300 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                    >
                      Borrar
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
