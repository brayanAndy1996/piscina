import {
  type CajaDelDia,
  fechaSchema,
  MENSAJE_FECHA_FUTURA_DEL_RESUMEN,
  type TotalesDelDia,
} from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  Cargando,
  CampoTexto,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  Insignia,
  retrasoEscalonado,
} from '../../componentes/ui';
import { useRecienPedida } from '../../lib/base-de-llenado';
import { formatearSoles } from '../../lib/dinero';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { formatearFecha, formatearFechaCalendario, formatearFechaHora, formatearHora } from '../../lib/fechas';
import { alcanceDe } from '../../lib/permisos';
import { useAnchoDePagina } from '../panel/ancho';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { etiquetaDelEstado } from './estado';
import { useHoyEnLima, useResumenDelDia } from './hooks';
import { describirCierre, describirSumaDeDiferencias, sinCorte } from './montos';

/**
 * `/panel/cajas/dia`: las cajas de un día, una fila por caja y sus totales (030b, criterio 37; D-39 punto 4). Quien tiene
 * `VER_REPORTES_FINANCIEROS`: el administrador ve todas las de la academia y la secretaria, las suyas. Todos los montos los calcula la API.
 */
export function PaginaCajasDelDia() {
  return (
    <RequierePermiso permiso="VER_REPORTES_FINANCIEROS">
      <ContenidoDelDia />
    </RequierePermiso>
  );
}

/** El mensaje de lo escrito en el campo "Fecha", o `null` si vale: una fecha que existe y que no es posterior a hoy en Lima. */
function mensajeDeLaFecha(fecha: string, hoy: string): string | null {
  if (fecha === '') return 'Elige una fecha.';
  const valida = fechaSchema.safeParse(fecha);
  if (!valida.success) return 'La fecha no existe en el calendario.';
  return fecha > hoy ? MENSAJE_FECHA_FUTURA_DEL_RESUMEN : null;
}

function ContenidoDelDia() {
  useAnchoDePagina('amplio');
  const usuario = useUsuario();
  const hoy = useHoyEnLima();
  // Mientras no se elija otra, la fecha es la de hoy en Lima (y sigue a "hoy" pasada la medianoche).
  const [elegida, setElegida] = useState<string | null>(null);
  const fecha = elegida ?? hoy;
  const errorDeLaFecha = mensajeDeLaFecha(fecha, hoy);
  const consulta = useResumenDelDia(errorDeLaFecha === null ? fecha : null);
  useAlPerderSesion(consulta.error);
  const verResumen = useRecienPedida(consulta);
  const respuesta = errorDeLaFecha === null ? consulta.data : undefined;
  // Una validación del servidor que la web no vio (el reloj de la PC se atrasó, por ejemplo) se muestra junto a su campo.
  const errorDelServidor = erroresPorCampo(consulta.error).find(({ campo }) => campo === 'fecha')?.mensaje;
  const soloLasSuyas = alcanceDe(usuario.rol, 'VER_REPORTES_FINANCIEROS') === 'SU_CAJA';

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Cajas del día</h1>

      <form
        onSubmit={(evento) => evento.preventDefault()}
        noValidate
        aria-label="Día de las cajas"
        className="seccion space-y-3 p-4 sm:p-6"
      >
        <div className="max-w-xs">
          <CampoTexto
            etiqueta="Fecha"
            type="date"
            max={hoy}
            value={fecha}
            onChange={(evento) => setElegida(evento.target.value)}
            error={errorDeLaFecha ?? errorDelServidor}
          />
        </div>
        <p className="text-sm text-pizarra">
          Cada caja cuenta en el día en que se abrió, aunque se haya cerrado después.
          {soloLasSuyas ? ' Ves las cajas que abriste o cerraste tú.' : ''}
        </p>
      </form>

      {errorDeLaFecha !== null ? null : verResumen && respuesta !== undefined ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) && errorDelServidor === undefined ? (
            <Alerta>No pudimos actualizar las cajas. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <p role="status" className="text-noche">
            Mostrando las cajas del {formatearFechaCalendario(respuesta.fecha)}.
          </p>
          {respuesta.cajas.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">No hay cajas en esta fecha</p>
          ) : (
            <>
              <ul aria-label="Cajas" className="grid gap-3 lg:tarjeta lg:gap-0 lg:divide-y lg:divide-separador">
                {respuesta.cajas.map((caja, indice) => (
                  <FilaDeCaja key={caja.id} caja={caja} fecha={respuesta.fecha} hoy={hoy} indice={indice} />
                ))}
              </ul>
              <Totales totales={respuesta.totales} />
            </>
          )}
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) || errorDelServidor !== undefined ? null : (
            <Alerta>No se pudieron cargar las cajas. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando las cajas del día…" />
      )}
    </div>
  );
}

function Dato({ titulo, children }: { titulo: string; children: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-pizarra">{titulo}</dt>
      <dd className="break-words font-semibold tabular-nums text-noche">{children}</dd>
    </div>
  );
}

/** La hora del cierre; con la fecha si se cerró otro día que el de la apertura (una caja tardía). */
function cuandoSeCerro(cerradoEn: string, fecha: string): string {
  return formatearFecha(cerradoEn) === formatearFechaCalendario(fecha)
    ? formatearHora(cerradoEn)
    : formatearFechaHora(cerradoEn);
}

/** Una caja del día: el enlace del título cubre toda la tarjeta, así el nombre accesible del enlace es corto. */
function FilaDeCaja({ caja, fecha, hoy, indice }: { caja: CajaDelDia; fecha: string; hoy: string; indice: number }) {
  const estado = etiquetaDelEstado({ ...caja, fecha }, hoy);
  const cierre = caja.cierre;
  const cerroOtraPersona = cierre !== null && cierre.cerradoPor.id !== caja.abiertaPor.id;
  return (
    <li
      className="relative animate-entrar p-4 max-lg:tarjeta sm:p-5 lg:px-6 lg:hover:bg-suave"
      style={retrasoEscalonado(indice)}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="titulo-tarjeta">
            <Link
              to={`/panel/cajas/${encodeURIComponent(caja.id)}`}
              className="inline-flex min-h-11 items-center break-words rounded-control text-noche after:absolute after:inset-0 after:content-['']"
            >
              Caja de {caja.abiertaPor.nombres} {caja.abiertaPor.apellidos}
            </Link>
          </h2>
          {cerroOtraPersona ? (
            <p className="break-words text-sm text-pizarra">
              Cerrada por {cierre.cerradoPor.nombres} {cierre.cerradoPor.apellidos}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Insignia color={estado.color}>{estado.texto}</Insignia>
          {cierre?.tardio ? <Insignia color="ambar">Tardío</Insignia> : null}
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Dato titulo="Apertura">{formatearHora(caja.abiertaEn)}</Dato>
        <Dato titulo="Cierre">{cierre ? cuandoSeCerro(cierre.cerradoEn, fecha) : 'Sin cerrar'}</Dato>
        <Dato titulo="Efectivo esperado">{formatearSoles(caja.esperado.efectivo)}</Dato>
        <Dato titulo="Yape esperado">{formatearSoles(caja.esperado.yape)}</Dato>
        <Dato titulo="Transferencia esperada">{formatearSoles(caja.esperado.transferencia)}</Dato>
        <Dato titulo="Efectivo contado">{cierre ? formatearSoles(cierre.montoDeclarado) : '—'}</Dato>
        <Dato titulo="Yape declarado">{cierre ? formatearSoles(cierre.declaradoYape) : '—'}</Dato>
        <Dato titulo="Transferencia declarada">{cierre ? formatearSoles(cierre.declaradoTransferencia) : '—'}</Dato>
        <Dato titulo="Diferencia">{cierre ? sinCorte(describirCierre(cierre)) : '—'}</Dato>
      </dl>
    </li>
  );
}

function textoDeCajas(abiertas: number, cerradas: number): string {
  const abierta = `${abiertas} ${abiertas === 1 ? 'abierta' : 'abiertas'}`;
  const cerrada = `${cerradas} ${cerradas === 1 ? 'cerrada' : 'cerradas'}`;
  return `${abierta} y ${cerrada}`;
}

/** La fila de totales: la suma exacta que calculó la API; lo declarado y las diferencias suman solo las cajas cerradas. */
function Totales({ totales }: { totales: TotalesDelDia }) {
  // Con cajas que no cuadran, una suma en cero no es «Cuadra»: un sobrante de una no tapa el faltante de otra.
  const todoCuadra = totales.cajasCerradas > 0 && totales.cajasConDiferencia === 0;
  return (
    <section aria-label="Totales del día" className="tarjeta destacada p-4 sm:p-5">
      <h2 className="titulo-tarjeta">Totales del día</h2>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Dato titulo="Cajas">{textoDeCajas(totales.cajasAbiertas, totales.cajasCerradas)}</Dato>
        <Dato titulo="Monto inicial">{formatearSoles(totales.montoInicial)}</Dato>
        <Dato titulo="Efectivo esperado">{formatearSoles(totales.esperado.efectivo)}</Dato>
        <Dato titulo="Yape esperado">{formatearSoles(totales.esperado.yape)}</Dato>
        <Dato titulo="Transferencia esperada">{formatearSoles(totales.esperado.transferencia)}</Dato>
        <Dato titulo="Efectivo contado">{formatearSoles(totales.declarado)}</Dato>
        <Dato titulo="Yape declarado">{formatearSoles(totales.declaradoYape)}</Dato>
        <Dato titulo="Transferencia declarada">{formatearSoles(totales.declaradoTransferencia)}</Dato>
        <Dato titulo="Diferencia en efectivo">
          {sinCorte(describirSumaDeDiferencias(totales.diferencia, todoCuadra))}
        </Dato>
        <Dato titulo="Diferencia de Yape">
          {sinCorte(describirSumaDeDiferencias(totales.diferenciaYape, todoCuadra))}
        </Dato>
        <Dato titulo="Diferencia de transferencia">
          {sinCorte(describirSumaDeDiferencias(totales.diferenciaTransferencia, todoCuadra))}
        </Dato>
        <Dato titulo="Diferencia total">
          {sinCorte(describirSumaDeDiferencias(totales.diferenciaTotal, todoCuadra))}
        </Dato>
        <Dato titulo="Cajas que no cuadran">{String(totales.cajasConDiferencia)}</Dato>
      </dl>
      <p className="mt-3 text-sm text-pizarra">Lo declarado y las diferencias suman solo las cajas ya cerradas.</p>
    </section>
  );
}
