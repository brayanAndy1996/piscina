import { NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { ESTILO_BOTON, Insignia, Modal } from '../../componentes/ui';
import { formatearFechaHora } from '../../lib/fechas';
import { ImagenDeFoto } from '../multimedia/GaleriaPorMes';
import { nombreDelAlumno, type PendienteDeFoto } from './TarjetaDeAprobacion';

interface Propiedades {
  /** Fotos seguidas del mismo alumno y entrenador, de la más antigua a la más nueva. */
  fotos: readonly [PendienteDeFoto, ...PendienteDeFoto[]];
  /** Hay una resolución en camino: no se envía otra. */
  ocupado: boolean;
  /** La foto cuya aprobación va en camino. */
  aprobando: string | null;
  /** «Aprobando 2 de 4…» mientras «Aprobar las {n}» va en camino en este grupo. */
  avance: string | null;
  alAprobar: (foto: PendienteDeFoto) => void;
  alRechazar: (foto: PendienteDeFoto) => void;
  alAprobarTodas: (fotos: readonly PendienteDeFoto[]) => void;
}

/**
 * Las fotos que un entrenador envió de un alumno (spec 041b, criterio 48): cada una con su imagen (grande al tocarla), «Rechazar» y «Aprobar»; con dos o más,
 * «Aprobar las {n}», que las manda una por una. La imagen se pide a la ruta de siempre con la sesión.
 */
export function GrupoDeFotos({
  fotos,
  ocupado,
  aprobando,
  avance,
  alAprobar,
  alRechazar,
  alAprobarTodas,
}: Propiedades) {
  const [primera] = fotos;
  const nombre = nombreDelAlumno(primera);
  const entrenador = `${primera.entrenador.nombres} ${primera.entrenador.apellidos}`;
  const varias = fotos.length > 1;
  const [abierta, setAbierta] = useState<PendienteDeFoto | null>(null);
  // La que se ve grande deja de estar si se resolvió mientras tanto.
  const enGrande = abierta && fotos.some((foto) => foto.id === abierta.id) ? abierta : null;

  return (
    <article aria-label={`${varias ? 'Fotos' : 'Foto'} de ${nombre}`} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="titulo-tarjeta break-words">{nombre}</p>
          <p className="text-sm text-pizarra">
            {varias ? `${fotos.length} fotos` : 'Foto'} · Nivel {NOMBRE_NIVEL[primera.alumno.nivel]}
          </p>
        </div>
        <Insignia color="ambar" latido>
          Pendiente
        </Insignia>
      </div>
      <p className="text-sm break-words text-noche">
        <span className="font-medium text-pizarra">Enviado por </span>
        {entrenador}
      </p>

      <ul
        aria-label={`Fotos por aprobar de ${nombre}`}
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
      >
        {fotos.map((foto, indice) => {
          const cual = varias ? `la foto ${indice + 1} de ${nombre}` : `la foto de ${nombre}`;
          return (
            <li key={foto.id} className="flex min-w-0 flex-col gap-2">
              <button
                type="button"
                onClick={() => setAbierta(foto)}
                aria-label={`Ver grande ${cual}`}
                className="block w-full overflow-hidden rounded-control border border-borde-suave focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
              >
                <ImagenDeFoto
                  origen="personal"
                  id={foto.id}
                  tipo="miniatura"
                  alt=""
                  className="aspect-square w-full bg-hundido object-cover"
                />
              </button>
              <p className="text-sm text-pizarra tabular-nums">{formatearFechaHora(foto.creadaEn)}</p>
              <div className="mt-auto flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => alAprobar(foto)}
                  disabled={ocupado}
                  aria-label={`Aprobar ${cual}`}
                  className={varias ? ESTILO_BOTON.secundario : ESTILO_BOTON.primario}
                >
                  {aprobando === foto.id ? 'Aprobando…' : 'Aprobar'}
                </button>
                <button
                  type="button"
                  onClick={() => alRechazar(foto)}
                  disabled={ocupado}
                  aria-label={`Rechazar ${cual}`}
                  className={ESTILO_BOTON.secundario}
                >
                  Rechazar
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
        <Link
          to={`/panel/alumnos/${encodeURIComponent(primera.alumno.id)}`}
          aria-label={`Ver la ficha de ${nombre}`}
          className={ESTILO_BOTON.secundario}
        >
          Ver la ficha
        </Link>
        {varias ? (
          <button
            type="button"
            onClick={() => alAprobarTodas(fotos)}
            disabled={ocupado}
            className={ESTILO_BOTON.primario}
          >
            {avance ?? `Aprobar las ${fotos.length}`}
          </button>
        ) : null}
      </div>

      {enGrande ? (
        <Modal titulo={`Foto de ${nombre}`} alCerrar={() => setAbierta(null)} ancho="amplio">
          <div className="mt-3 space-y-3">
            <ImagenDeFoto
              key={enGrande.id}
              origen="personal"
              id={enGrande.id}
              tipo="archivo"
              alt={`Foto de ${nombre} enviada por ${entrenador}`}
              className="mx-auto max-h-[65vh] w-auto max-w-full rounded-control bg-hundido object-contain"
            />
            <p className="break-words text-noche">
              Enviada por {entrenador} el {formatearFechaHora(enGrande.creadaEn)}
            </p>
            <div className="flex justify-end">
              <button type="button" onClick={() => setAbierta(null)} className={ESTILO_BOTON.secundario}>
                Cerrar
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </article>
  );
}
