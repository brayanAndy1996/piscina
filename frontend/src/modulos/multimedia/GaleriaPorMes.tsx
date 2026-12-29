import type { Multimedia, MultimediaDelPersonal } from '@aquagestion/contratos';
import { useState } from 'react';
import { ESTILO_BOTON } from '../../componentes/ui';
import { formatearFecha, formatearMes } from '../../lib/fechas';
import { EstadoDePropuesta } from '../aprobaciones/EstadoDePropuesta';
import { tituloDelMes } from '../evaluaciones/etiquetas';
import { type OrigenDeFotos, rutaDeFoto } from './api';
import { TEXTO_FOTO_NO_CARGA, TEXTO_FOTO_RECHAZADA } from './mensajes';

/**
 * Una foto de la galería. El personal recibe además su estado (041b, criterio 46): `PENDIENTE` espera a recepción y `RECHAZADA` (solo en la lista de su autor)
 * ya no tiene imagen. La galería de la familia no los trae: todo lo que recibe está aprobado.
 */
export type FotoDeGaleria = Multimedia & Partial<Pick<MultimediaDelPersonal, 'estado' | 'motivoRechazo'>>;

export function nombreDelAutor(foto: Multimedia): string {
  return `${foto.subidoPor.nombres} ${foto.subidoPor.apellidos}`;
}

/** Las fotos agrupadas por mes en el orden en que llegan (la API las ordena por mes y por hora de subida, de la más nueva a la más vieja). */
export function agruparPorMes<F extends Multimedia>(fotos: readonly F[]): { mes: string; fotos: F[] }[] {
  const grupos: { mes: string; fotos: F[] }[] = [];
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
        className={`${className} flex items-center justify-center bg-hundido p-2 text-center text-sm text-pizarra`}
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

interface Propiedades<F extends FotoDeGaleria> {
  fotos: readonly F[];
  origen: OrigenDeFotos;
  /** Se llama con la foto cuya miniatura se tocó. */
  alAbrir: (foto: F) => void;
  /** Dice quién subió cada foto debajo de la miniatura (el personal y el alumno). */
  mostrarAutor: boolean;
  /** Sin esta función no hay botón «Borrar» (la secretaria y el panel del alumno son de solo lectura, D-14). */
  alBorrar?: (foto: F) => void;
  /** Cuáles se pueden borrar cuando hay `alBorrar`; sin ella, todas. */
  puedeBorrar?: (foto: F) => boolean;
}

/**
 * Las fotos de un alumno por mes (spec 014a, criterios 28 y 29; 041b, criterio 48): miniaturas que abren la foto completa, con el nombre de quien la subió
 * si se pide, «Pendiente» o «Rechazada: {motivo}» en lo que no está aprobado (una rechazada no tiene imagen ni se pide) y «Borrar» donde se puede. La
 * comparten la sección «Fotos» del personal y «Mis fotos» del alumno. No usa el reloj del navegador: el mes sale de la API y la fecha se muestra en hora
 * de Lima.
 */
export function GaleriaPorMes<F extends FotoDeGaleria>({
  fotos,
  origen,
  alAbrir,
  mostrarAutor,
  alBorrar,
  puedeBorrar,
}: Propiedades<F>) {
  return (
    <div className="space-y-4">
      {agruparPorMes(fotos).map(({ mes, fotos: delMes }) => (
        <div key={mes} className="space-y-2">
          <h3 className="titulo-tarjeta">{tituloDelMes(mes)}</h3>
          <ul
            aria-label={`Fotos de ${formatearMes(mes)}`}
            className="grid grid-cols-2 gap-3 min-[480px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-5"
          >
            {delMes.map((foto) => {
              const fecha = formatearFecha(foto.subidaEn);
              const pendiente = foto.estado === 'PENDIENTE';
              const rechazada = foto.estado === 'RECHAZADA';
              return (
                <li key={foto.id} className="min-w-0 space-y-1">
                  {rechazada ? (
                    <p className="flex aspect-square w-full items-center justify-center rounded-control border border-dashed border-borde-campo bg-hundido p-2 text-center text-sm text-pizarra">
                      {TEXTO_FOTO_RECHAZADA}
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => alAbrir(foto)}
                      aria-label={`Ver la foto del ${fecha}, subida por ${nombreDelAutor(foto)}${pendiente ? ', pendiente' : ''}`}
                      className="block w-full overflow-hidden rounded-control border border-borde-suave focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
                    >
                      <ImagenDeFoto
                        origen={origen}
                        id={foto.id}
                        tipo="miniatura"
                        alt=""
                        className="aspect-square w-full bg-hundido object-cover"
                      />
                    </button>
                  )}
                  <p className="text-sm text-pizarra">{fecha}</p>
                  {mostrarAutor ? (
                    <p className="break-words text-sm text-noche">Subida por {nombreDelAutor(foto)}</p>
                  ) : null}
                  {pendiente || rechazada ? (
                    <EstadoDePropuesta estado={pendiente ? 'PENDIENTE' : 'RECHAZADA'} motivo={foto.motivoRechazo} />
                  ) : null}
                  {alBorrar && !rechazada && (puedeBorrar?.(foto) ?? true) ? (
                    <button
                      type="button"
                      onClick={() => alBorrar(foto)}
                      aria-label={`Borrar la foto del ${fecha}`}
                      className={`${ESTILO_BOTON.peligro} w-full`}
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
