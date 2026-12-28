import type { FilaDeAuditoria } from '@aquagestion/contratos';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { useHoyEnLima } from '../caja/hooks';
import { useAnchoDePagina } from '../panel/ancho';
import { rangoEnPalabras } from '../reportes/formato';
import { esSinAcceso } from '../reportes/mensajes';
import { useUsuario } from '../sesion/contexto';
import { claveDeIdentidad, useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { camposPorOmision, consultaDeCampos, type ErroresDeAuditoria } from './consulta';
import { DescargarExcel } from './DescargarExcel';
import { DetalleDeOperacion } from './DetalleDeOperacion';
import { type FiltrosAplicados, FiltrosDeAuditoria } from './FiltrosDeAuditoria';
import {
  type FiltrosGuardados,
  guardarFiltros,
  leerFiltrosGuardados,
  MARCA_DE_FILTROS,
  tieneMarcaDeFiltros,
} from './guardados';
import {
  type PedidoDeAuditoria,
  useDescargarAuditoria,
  useDetalleDeAuditoria,
  useListaDeAuditoria,
  useOpcionesDeAuditoria,
} from './hooks';
import { ListaDeOperaciones } from './ListaDeOperaciones';

/**
 * `/panel/auditoria` (spec 036, criterio 19; D-42 punto 6): quién hizo cada operación, cuándo y qué cambió. Solo el administrador y solo para consultar: la
 * pantalla no tiene nada que edite ni borre. Todo llega de la API ya en palabras.
 */
export function PaginaAuditoria() {
  return (
    <RequierePermiso permiso="VER_AUDITORIA">
      <ContenidoDeAuditoria />
    </RequierePermiso>
  );
}

/** Los mensajes de un 400 de la API para los filtros (el primero de cada campo). */
function erroresDeLosFiltros(error: unknown): ErroresDeAuditoria {
  const salida: ErroresDeAuditoria = {};
  for (const { campo, mensaje } of erroresPorCampo(error)) salida[campo as keyof ErroresDeAuditoria] ??= mensaje;
  return salida;
}

/**
 * Con lo que se abre la pantalla: lo aplicado antes, si se vuelve a ella y sigue valiendo (pasan los días y un rango puede superar los 12 meses); si no, lo de
 * siempre, tanto en el formulario como en lo que se pide.
 */
function filtrosIniciales(guardados: FiltrosGuardados | null, hoy: string): FiltrosAplicados {
  if (guardados) {
    const resultado = consultaDeCampos(guardados.campos, guardados.alumno?.id, hoy);
    if (resultado.ok) return { ...guardados, consulta: resultado.consulta };
  }
  const campos = camposPorOmision(hoy);
  const resultado = consultaDeCampos(campos, undefined, hoy);
  return { campos, alumno: null, consulta: resultado.ok ? resultado.consulta : {} };
}

function ContenidoDeAuditoria() {
  useAnchoDePagina('amplio');
  const identidad = claveDeIdentidad(useUsuario());
  const hoy = useHoyEnLima();
  const navegar = useNavigate();
  const ubicacion = useLocation();
  const cliente = useQueryClient();
  // Al volver desde la ficha de un alumno, los filtros siguen puestos (criterio 19 f).
  const [inicial] = useState(() =>
    filtrosIniciales(tieneMarcaDeFiltros(ubicacion.state) ? leerFiltrosGuardados(cliente, identidad) : null, hoy),
  );
  const [pedido, setPedido] = useState<PedidoDeAuditoria>({ numero: 0, consulta: inicial.consulta });
  const opciones = useOpcionesDeAuditoria();
  const lista = useListaDeAuditoria(pedido);
  const [abierta, setAbierta] = useState<FilaDeAuditoria | null>(null);
  const detalle = useDetalleDeAuditoria(abierta?.id ?? null);
  const zonaDeLaLista = useRef<HTMLDivElement>(null);
  const descarga = useDescargarAuditoria();
  const [errorDeLosAnteriores, setErrorDeLosAnteriores] = useState<unknown>(null);
  const errores = [opciones.error, lista.error, detalle.error, descarga.error, errorDeLosAnteriores];
  useAlPerderSesion(...errores);

  // Ante un 401 o un 403 no queda ningún dato a la vista (criterio 19 g).
  const sinAcceso = esSinAcceso(...errores);

  const aplicar = ({ campos, alumno, consulta }: FiltrosAplicados) => {
    setPedido((anterior) => ({ numero: anterior.numero + 1, consulta }));
    guardarFiltros(cliente, identidad, { campos, alumno });
    // El mensaje de la descarga anterior era de otros filtros.
    descarga.reiniciar();
    void navegar({ pathname: ubicacion.pathname }, { replace: true, state: MARCA_DE_FILTROS });
    zonaDeLaLista.current?.scrollIntoView?.({ block: 'start' });
  };

  const paginas = lista.data?.pages ?? [];
  const vistas = new Set<string>();
  // Sin filas repetidas aunque dos páginas se crucen.
  const operaciones = paginas
    .flatMap((pagina) => pagina.operaciones)
    .filter((operacion) => !vistas.has(operacion.id) && vistas.add(operacion.id));
  const primera = paginas[0];

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Auditoría</h1>

      {sinAcceso ? (
        <p className="seccion p-5 text-pizarra">No se puede mostrar la auditoría.</p>
      ) : (
        <>
          <p className="text-pizarra">Quién hizo cada operación, cuándo y qué cambió. Aquí solo se consulta.</p>
          <FiltrosDeAuditoria
            opciones={opciones.data}
            inicial={inicial}
            hoy={hoy}
            erroresDelServidor={{ ...erroresDeLosFiltros(descarga.error), ...erroresDeLosFiltros(lista.error) }}
            alAplicar={aplicar}
          />
          {opciones.isError ? (
            <div className="space-y-3">
              <Alerta>No se pudo cargar la lista de personas. {mensajeGeneral(opciones.error)}</Alerta>
              <button type="button" onClick={() => void opciones.refetch()} className={ESTILO_BOTON.secundario}>
                Cargar las personas de nuevo
              </button>
            </div>
          ) : null}

          <div ref={zonaDeLaLista} className="flex scroll-mt-4 flex-col gap-3">
            {primera ? (
              <DescargarExcel
                consulta={{ ...pedido.consulta, desde: primera.desde, hasta: primera.hasta }}
                descarga={descarga}
                periodo={`Del ${rangoEnPalabras(primera.desde, primera.hasta)}.`}
              />
            ) : null}
            {lista.isPending ? (
              <Cargando texto="Cargando las operaciones…" />
            ) : !primera ? (
              <div className="space-y-3">
                <Alerta>No se pudieron cargar las operaciones. {mensajeGeneral(lista.error)}</Alerta>
                <button type="button" onClick={() => void lista.refetch()} className={ESTILO_BOTON.secundario}>
                  Reintentar
                </button>
              </div>
            ) : operaciones.length === 0 ? (
              <p role="status" className="tarjeta p-6 text-center text-pizarra">
                No hay operaciones con esos filtros
              </p>
            ) : (
              <>
                <ListaDeOperaciones
                  key={pedido.numero}
                  operaciones={operaciones}
                  hayMas={lista.hasNextPage}
                  cargandoMas={lista.isFetchingNextPage}
                  alVerMas={() => void lista.fetchNextPage({ cancelRefetch: false })}
                  alAbrir={setAbierta}
                />
                {lista.isFetchNextPageError ? (
                  <Alerta>No se pudieron cargar más operaciones. {mensajeGeneral(lista.error)}</Alerta>
                ) : null}
              </>
            )}
          </div>
          {abierta ? (
            <DetalleDeOperacion
              fila={abierta}
              detalle={detalle}
              alCerrar={() => setAbierta(null)}
              alPerderAcceso={setErrorDeLosAnteriores}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
