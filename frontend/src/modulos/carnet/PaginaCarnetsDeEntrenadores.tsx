import type { CarnetDeEntrenadorEnLista } from '@aquagestion/contratos';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE, Insignia, Modal } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { DialogoCambiarQr } from '../asistencia/entrenadores/DialogoCambiarQr';
import { DialogoFoto } from '../foto/DialogoFoto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { BotonDescargarPdfDeEntrenador } from './BotonDescargarPdf';
import { useCarnetDeEntrenador, useCarnetsDeEntrenadores, useClavesCarnet } from './hooks';
import { mensajeDeCarnetDeEntrenador } from './mensajes';
import { VistaCarnetEntrenador } from './VistaCarnetEntrenador';

/** Qué diálogo está abierto y de quién. Se guarda la fila de cuando se abrió: si el entrenador sale de la lista, el aviso del error no se pierde. */
interface Abierto {
  entrenador: CarnetDeEntrenadorEnLista;
  vista: 'carnet' | 'foto' | 'qr';
  aviso: string | null;
  /** Si el carnet ya tenía foto al pedir cambiarla: decide el título del diálogo. */
  tieneFoto: boolean;
}

const nombreDe = ({ nombres, apellidos }: CarnetDeEntrenadorEnLista) => `${nombres} ${apellidos}`;

/**
 * `/panel/carnets-de-entrenadores` (spec 047a, criterios 26 y 27): los entrenadores activos con su foto, nombre y DNI, para el personal. «Ver
 * carnet» abre la tarjeta con «Descargar PDF», «Agregar foto» o «Cambiar foto» y «Cambiar su QR» (el diálogo de la 035). Se abre desde «Alumnos y
 * carnets», no desde el menú.
 */
export function PaginaCarnetsDeEntrenadores() {
  return (
    <RequierePermiso permiso="VER_CARNET" alcance="TODO">
      <ContenidoCarnets />
    </RequierePermiso>
  );
}

function ContenidoCarnets() {
  const consulta = useCarnetsDeEntrenadores();
  useAlPerderSesion(consulta.error);
  const cliente = useQueryClient();
  const claves = useClavesCarnet();
  const [abierto, setAbierto] = useState<Abierto | null>(null);
  // Un diálogo cambia por otro (carnet, foto, QR): al cerrar del todo, el foco vuelve al botón que abrió el primero.
  const disparador = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (abierto) return;
    disparador.current?.focus();
    disparador.current = null;
  }, [abierto]);

  // Ante un 401 o 403 no queda ningún dato a la vista: ni la lista que se había cargado ni un diálogo abierto.
  const sinPermiso = esErrorDeApi(consulta.error, 403);
  const sinAcceso = sinPermiso || esErrorDeApi(consulta.error, 401);
  const entrenadores = sinAcceso ? undefined : consulta.data?.entrenadores;
  const volverAlCarnet = (aviso: string | null = null) =>
    setAbierto((actual) => actual && { ...actual, vista: 'carnet', aviso });

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel/alumnos" className={ESTILO_ENLACE}>
        ← Volver a Alumnos
      </Link>
      <h1 className="titulo-pagina">Carnets de entrenadores</h1>
      <p className="max-w-3xl text-pizarra">
        Los entrenadores activos de la academia, por apellidos. Usa «Ver carnet» para descargarlo, poner la foto o
        cambiar su QR.
      </p>

      {entrenadores ? (
        <>
          {consulta.isError ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {entrenadores.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">Todavía no hay entrenadores</p>
          ) : (
            <ul aria-label="Entrenadores" className="grid gap-3 md:grid-cols-2">
              {entrenadores.map((entrenador) => (
                <li key={entrenador.id} className="tarjeta flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
                  <Miniatura foto={entrenador.foto} nombre={nombreDe(entrenador)} />
                  <div className="min-w-0 flex-1 basis-40 space-y-1">
                    <h2 className="titulo-tarjeta break-words">{nombreDe(entrenador)}</h2>
                    <p className="text-pizarra">
                      DNI <span className="font-semibold tabular-nums text-noche">{entrenador.dni}</span>
                    </p>
                    {entrenador.tieneQr ? null : <Insignia color="ambar">QR sin generar</Insignia>}
                  </div>
                  <button
                    type="button"
                    aria-label={`Ver carnet de ${nombreDe(entrenador)}`}
                    onClick={(evento) => {
                      disparador.current = evento.currentTarget;
                      setAbierto({ entrenador, vista: 'carnet', aviso: null, tieneFoto: false });
                    }}
                    className={`${ESTILO_BOTON.secundario} w-full sm:w-auto`}
                  >
                    Ver carnet
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : sinPermiso ? (
        <Alerta>No tienes permiso para ver los carnets de entrenadores.</Alerta>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>No se pudo cargar la lista de entrenadores. {mensajeGeneral(consulta.error)}</Alerta>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        )
      ) : (
        <Cargando texto="Cargando los entrenadores…" />
      )}

      {abierto && !sinAcceso ? (
        abierto.vista === 'carnet' ? (
          <DialogoCarnet
            entrenador={abierto.entrenador}
            aviso={abierto.aviso}
            alCerrar={() => setAbierto(null)}
            alPedir={(vista, tieneFoto) => setAbierto({ ...abierto, vista, tieneFoto, aviso: null })}
          />
        ) : abierto.vista === 'foto' ? (
          <DialogoFoto
            titulo={abierto.tieneFoto ? 'Cambiar foto' : 'Agregar foto'}
            destino={{ tipo: 'entrenador', id: abierto.entrenador.id }}
            nombre={nombreDe(abierto.entrenador)}
            alCerrar={() => volverAlCarnet()}
            alGuardar={() => volverAlCarnet(`Se guardó la foto de ${nombreDe(abierto.entrenador)}.`)}
          />
        ) : (
          <DialogoCambiarQr
            entrenador={abierto.entrenador}
            alCerrar={() => volverAlCarnet()}
            // Igual que al abrir un carnet: la lista se vuelve a pedir y, si responde 403, no queda ningún dato.
            alQuedarSinPermiso={() => void cliente.invalidateQueries({ queryKey: claves.entrenadores })}
            alCambiar={() => {
              void cliente.invalidateQueries({ queryKey: claves.todas });
              volverAlCarnet(
                `Se cambió el QR de ${nombreDe(abierto.entrenador)}. Si tiene un carnet impreso, imprime uno nuevo.`,
              );
            }}
          />
        )
      ) : null}
    </div>
  );
}

/** La miniatura de la lista, o «Foto pendiente». */
function Miniatura({ foto, nombre }: { foto: string | null; nombre: string }) {
  return foto ? (
    <img
      src={foto}
      alt={`Foto de ${nombre}`}
      className="h-24 w-20 shrink-0 rounded-control border border-borde-suave object-cover"
    />
  ) : (
    <div
      role="img"
      aria-label="Foto pendiente"
      className="flex h-24 w-20 shrink-0 items-center justify-center rounded-control border border-borde-suave bg-hundido p-1 text-center text-etiqueta font-medium text-pizarra"
    >
      Foto pendiente
    </div>
  );
}

function DialogoCarnet({
  entrenador,
  aviso,
  alCerrar,
  alPedir,
}: {
  entrenador: CarnetDeEntrenadorEnLista;
  aviso: string | null;
  alCerrar: () => void;
  alPedir: (vista: 'foto' | 'qr', tieneFoto: boolean) => void;
}) {
  const consulta = useCarnetDeEntrenador(entrenador.id);
  useAlPerderSesion(consulta.error);
  const cliente = useQueryClient();
  const claves = useClavesCarnet();
  // Un 401 o 403 aquí también vacía la lista de atrás: se vuelve a pedir y responde lo mismo.
  const sinPermiso = esErrorDeApi(consulta.error, 403);
  useEffect(() => {
    if (sinPermiso) void cliente.invalidateQueries({ queryKey: claves.entrenadores });
    // Solo reacciona a una falla nueva: las claves se arman de nuevo en cada dibujo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sinPermiso]);
  const sinAcceso = sinPermiso || esErrorDeApi(consulta.error, 401);
  const carnet = sinAcceso ? undefined : consulta.data;

  return (
    <Modal titulo={`Carnet de ${nombreDe(entrenador)}`} alCerrar={alCerrar}>
      <div className="mt-3 space-y-4">
        {aviso ? (
          <p role="status" className="rounded-control border border-exito/30 bg-exito-fondo p-3 font-medium text-exito">
            {aviso}
          </p>
        ) : null}
        {carnet ? (
          <>
            {consulta.isError ? (
              <Alerta>No pudimos actualizar el carnet. Lo que ves puede estar desactualizado.</Alerta>
            ) : null}
            <VistaCarnetEntrenador
              carnet={carnet}
              acciones={
                <>
                  <BotonDescargarPdfDeEntrenador entrenadorId={carnet.entrenador.id} />
                  <button
                    type="button"
                    onClick={() => alPedir('foto', carnet.foto !== null)}
                    className={ESTILO_BOTON.secundario}
                  >
                    {carnet.foto ? 'Cambiar foto' : 'Agregar foto'}
                  </button>
                  <button
                    type="button"
                    onClick={() => alPedir('qr', carnet.foto !== null)}
                    className={ESTILO_BOTON.secundario}
                  >
                    Cambiar su QR
                  </button>
                </>
              }
            />
          </>
        ) : consulta.isError ? (
          esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>{mensajeDeCarnetDeEntrenador(consulta.error)}</Alerta>
          )
        ) : (
          <Cargando texto="Cargando el carnet…" />
        )}
        <div className="flex justify-end">
          <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}
