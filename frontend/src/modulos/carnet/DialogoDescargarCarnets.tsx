import type { ResumenDeCarnets } from '@aquagestion/contratos';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, Cargando, ESTILO_BOTON, ESTILO_ENLACE, Modal } from '../../componentes/ui';
import { DescargaCanceladaError } from '../../lib/descargas-en-curso';
import { mensajeGeneral } from '../../lib/errores';
import { formatearMes } from '../../lib/fechas';
import { alcanceDe } from '../../lib/permisos';
import { type ObtenerArchivo, useDescargaDeArchivo } from '../reportes/hooks';
import { useUsuario } from '../sesion/contexto';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import * as api from './api';
import { useClavesCarnet, useResumenDeCarnets } from './hooks';
import { mensajeDeDescargaDeTodos } from './mensajes';

interface ParteElegida {
  parte: number;
  partes: number;
}

/** Solo si la API no manda el nombre: el mismo que ella pone, sin nombres ni DNI. */
const nombreDeRespaldo = ({ parte, partes }: ParteElegida) =>
  partes === 1 ? 'carnets.pdf' : `carnets-${parte}-de-${partes}.pdf`;

const contar = (cantidad: number, uno: string, varios: string) => `${cantidad} ${cantidad === 1 ? uno : varios}`;

/**
 * «Descargar carnets» (spec 047b, criterio 41): cuántos entran, qué les falta, cómo imprimir y el archivo, entero o por partes, una a la vez. Lo
 * que se descarga lo decide la API, no los filtros de la lista. Con un 401 o un 403, del resumen o de la descarga, no dibuja nada y lo avisa a
 * la pantalla para que tampoco quede la lista de atrás.
 */
export function DialogoDescargarCarnets({
  alCerrar,
  alQuedarSinAcceso,
}: {
  alCerrar: () => void;
  alQuedarSinAcceso: (estado: 401 | 403) => void;
}) {
  const resumen = useResumenDeCarnets();
  const cliente = useQueryClient();
  const claves = useClavesCarnet();

  // Después de cada parte (y si esa parte ya no existe) las cantidades se vuelven a pedir: pudo cambiar quién entra.
  const obtener: ObtenerArchivo<ParteElegida> = useCallback(
    async ({ parte }, senal) => {
      const actualizar = () => void cliente.invalidateQueries({ queryKey: claves.resumenDeTodos });
      try {
        const archivo = await api.obtenerPdfDeTodosLosCarnets(parte, senal);
        actualizar();
        return archivo;
      } catch (error) {
        if (esErrorDeApi(error, 404)) actualizar();
        throw error;
      }
    },
    // Las claves se arman de nuevo en cada dibujo, pero son las mismas mientras no cambie la sesión.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cliente],
  );
  const descarga = useDescargaDeArchivo(obtener, nombreDeRespaldo);
  useAlPerderSesion(resumen.error, descarga.error);

  const rechazo = [resumen.error, descarga.error].some((error) => esErrorDeApi(error, 401))
    ? 401
    : [resumen.error, descarga.error].some((error) => esErrorDeApi(error, 403))
      ? 403
      : null;
  useEffect(() => {
    if (rechazo !== null) alQuedarSinAcceso(rechazo);
    // Solo reacciona a un rechazo nuevo: `alQuedarSinAcceso` cambia en cada dibujo de la pantalla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rechazo]);
  if (rechazo !== null) return null;

  const variasPartes = (resumen.data?.partes.length ?? 0) > 1;
  const mostrarErrorDeDescarga =
    descarga.isError && !(descarga.error instanceof DescargaCanceladaError) && !esErrorDeCambioDeSesion(descarga.error);

  return (
    <Modal titulo="Descargar carnets" alCerrar={alCerrar}>
      <div className="mt-3 space-y-4">
        {resumen.data ? (
          <>
            {resumen.isError ? (
              <Alerta>No pudimos actualizar las cantidades. Lo que ves puede estar desactualizado.</Alerta>
            ) : null}
            <Contenido resumen={resumen.data} />
          </>
        ) : resumen.isError ? (
          <div className="space-y-3">
            <Alerta>No se pudo preparar la descarga. {mensajeGeneral(resumen.error)}</Alerta>
            <button type="button" onClick={() => void resumen.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        ) : (
          <Cargando texto="Contando los carnets…" />
        )}

        {mostrarErrorDeDescarga ? <Alerta>{mensajeDeDescargaDeTodos(descarga.error)}</Alerta> : null}
        {descarga.isPending ? (
          <p role="status" className="text-sm text-pizarra">
            Armando el archivo. Puede tardar unos segundos: no cierres esta ventana.
          </p>
        ) : null}

        {/* Con una parte, «Descargar» a la derecha en la PC y arriba en el celular; con varias, una debajo de otra, en orden. */}
        <div className={`flex flex-col gap-2 ${variasPartes ? '' : 'sm:flex-row-reverse'}`}>
          {resumen.data ? (
            <BotonesDeDescarga
              partes={resumen.data.partes}
              ocupado={descarga.isPending || descarga.cerrandoLaSesion}
              preparando={descarga.isPending ? (descarga.pedido?.parte ?? null) : null}
              alDescargar={descarga.descargar}
            />
          ) : null}
          <button
            type="button"
            onClick={alCerrar}
            className={`${ESTILO_BOTON.secundario} ${variasPartes ? 'sm:self-end' : ''}`}
          >
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Contenido({ resumen }: { resumen: ResumenDeCarnets }) {
  const usuario = useUsuario();
  const puedeConfigurar = alcanceDe(usuario.rol, 'CONFIGURAR_ACADEMIA') !== undefined;
  const sinNada = resumen.partes.length === 0;

  return (
    <>
      <ul aria-label="Carnets que se descargan" className="hundido space-y-1 p-4 text-noche">
        <li className="font-semibold">
          {contar(resumen.alumnos, 'alumno activo', 'alumnos activos')} de {formatearMes(resumen.mes)}
        </li>
        <li className="font-semibold">{contar(resumen.entrenadores, 'entrenador', 'entrenadores')}</li>
        <li>
          {resumen.sinFoto} sin foto
          {resumen.sinFoto > 0 ? <span className="text-pizarra">: salen con «Foto pendiente»</span> : null}
        </li>
        <li>
          {resumen.sinQr} sin QR
          {resumen.sinQr > 0 ? <span className="text-pizarra">: salen con «QR sin generar»</span> : null}
        </li>
      </ul>

      {sinNada ? <p className="font-medium text-noche">No hay carnets que descargar.</p> : null}

      {resumen.conDorso ? null : (
        <div className="space-y-1">
          <p className="text-noche">Los carnets salen sin dorso porque la academia no tiene logo.</p>
          {puedeConfigurar ? (
            <Link to="/panel/configuracion" className={ESTILO_ENLACE}>
              Sube el logo en Configuración
            </Link>
          ) : (
            <p className="text-pizarra">«Sube el logo en Configuración»: solo lo puede hacer el administrador.</p>
          )}
        </div>
      )}

      <p className="text-noche">
        {resumen.conDorso
          ? 'Imprime en A4, a doble cara por el borde largo y en tamaño real (100 %). Luego corta por las líneas.'
          : 'Imprime en A4, a una sola cara y en tamaño real (100 %). Luego corta por las líneas.'}
      </p>
      <p className="text-sm text-pizarra">
        La búsqueda y los filtros de la lista no cambian lo que se descarga. Si después cambias el QR de alguien, su
        carnet impreso deja de servir.
      </p>
      <Aviso>
        Este archivo tiene DNI y fotos, también de menores de edad. No lo compartas. Queda registrado quién lo descarga.
      </Aviso>
    </>
  );
}

/** «Descargar» con una sola parte (o desactivado sin carnets); con varias, un botón por parte. */
function BotonesDeDescarga({
  partes,
  ocupado,
  preparando,
  alDescargar,
}: {
  partes: ResumenDeCarnets['partes'];
  ocupado: boolean;
  preparando: number | null;
  alDescargar: (parte: ParteElegida) => void;
}) {
  if (partes.length <= 1) {
    return (
      <button
        type="button"
        disabled={ocupado || partes.length === 0}
        onClick={() => alDescargar({ parte: 1, partes: 1 })}
        className={ESTILO_BOTON.primario}
      >
        {preparando === null ? 'Descargar' : 'Preparando el PDF…'}
      </button>
    );
  }
  return partes.map(({ parte, cantidad }) => (
    <button
      key={parte}
      type="button"
      disabled={ocupado}
      onClick={() => alDescargar({ parte, partes: partes.length })}
      className={ESTILO_BOTON.primario}
    >
      {preparando === parte
        ? `Preparando la parte ${parte}…`
        : `Parte ${parte} de ${partes.length} · ${contar(cantidad, 'carnet', 'carnets')}`}
    </button>
  ));
}
