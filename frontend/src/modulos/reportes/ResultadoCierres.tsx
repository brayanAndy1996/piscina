import type { CajaDeReporte, RespuestaCierresCaja } from '@aquagestion/contratos';
import { Link } from 'react-router';
import { Insignia } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { formatearFecha, formatearFechaCalendario, formatearFechaHora, formatearHora } from '../../lib/fechas';
import { describirCierre, describirSumaDeDiferencias, sinCorte } from '../caja/montos';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { type Columna, Tabla } from './Tabla';

const SIN_VALOR = '—';

function nombreDe(persona: { nombres: string; apellidos: string }): string {
  return `${persona.nombres} ${persona.apellidos}`;
}

function textoDeCajas(abiertas: number, cerradas: number): string {
  const abierta = `${abiertas} ${abiertas === 1 ? 'abierta' : 'abiertas'}`;
  const cerrada = `${cerradas} ${cerradas === 1 ? 'cerrada' : 'cerradas'}`;
  return `${abierta} y ${cerrada}`;
}

/** La hora del cierre; con la fecha si se cerró otro día que el de la apertura (una caja tardía). */
function cuandoSeCerro(cerradoEn: string, fecha: string): string {
  return formatearFecha(cerradoEn) === formatearFechaCalendario(fecha)
    ? formatearHora(cerradoEn)
    : formatearFechaHora(cerradoEn);
}

const COLUMNAS_DE_CAJA: readonly Columna<CajaDeReporte>[] = [
  {
    titulo: 'Fecha',
    celda: (caja) => (
      <Link
        to={`/panel/cajas/${encodeURIComponent(caja.id)}`}
        aria-label={`Caja del ${formatearFechaCalendario(caja.fecha)} de ${nombreDe(caja.persona)}`}
        className="inline-flex min-h-11 items-center whitespace-nowrap rounded-control font-semibold text-aqua-profundo underline underline-offset-2 hover:text-aqua-oscuro focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
      >
        {formatearFechaCalendario(caja.fecha)}
      </Link>
    ),
  },
  { titulo: 'Persona', celda: (caja) => nombreDe(caja.persona) },
  {
    titulo: 'Estado',
    celda: (caja) => (
      <span className="flex flex-wrap gap-1.5">
        <Insignia color={caja.estado === 'ABIERTA' ? 'verde' : 'gris'}>
          {caja.estado === 'ABIERTA' ? 'Abierta' : 'Cerrada'}
        </Insignia>
        {caja.cierre?.tardio ? <Insignia color="ambar">Tardío</Insignia> : null}
      </span>
    ),
  },
  { titulo: 'Apertura', celda: (caja) => formatearHora(caja.abiertaEn) },
  {
    titulo: 'Cierre',
    celda: (caja) =>
      caja.cierre === null ? (
        'Sin cerrar'
      ) : (
        <>
          {cuandoSeCerro(caja.cierre.cerradoEn, caja.fecha)}
          {nombreDe(caja.cierre.cerradoPor) === nombreDe(caja.persona) ? null : (
            <span className="block text-pizarra">por {nombreDe(caja.cierre.cerradoPor)}</span>
          )}
        </>
      ),
  },
  { titulo: 'Monto inicial', numerica: true, celda: (caja) => formatearSoles(caja.montoInicial) },
  { titulo: 'Ingresos en efectivo', numerica: true, celda: (caja) => formatearSoles(caja.ingresos.efectivo) },
  { titulo: 'Ingresos por Yape', numerica: true, celda: (caja) => formatearSoles(caja.ingresos.yape) },
  {
    titulo: 'Ingresos por transferencia',
    numerica: true,
    celda: (caja) => formatearSoles(caja.ingresos.transferencia),
  },
  { titulo: 'Egresos', numerica: true, celda: (caja) => formatearSoles(caja.egresos) },
  { titulo: 'Efectivo esperado', numerica: true, celda: (caja) => formatearSoles(caja.esperado.efectivo) },
  { titulo: 'Yape esperado', numerica: true, celda: (caja) => formatearSoles(caja.esperado.yape) },
  {
    titulo: 'Transferencia esperada',
    numerica: true,
    celda: (caja) => formatearSoles(caja.esperado.transferencia),
  },
  {
    titulo: 'Efectivo contado',
    numerica: true,
    celda: (caja) => (caja.cierre === null ? SIN_VALOR : formatearSoles(caja.cierre.montoDeclarado)),
  },
  {
    titulo: 'Yape declarado',
    numerica: true,
    celda: (caja) => (caja.cierre === null ? SIN_VALOR : formatearSoles(caja.cierre.declaradoYape)),
  },
  {
    titulo: 'Transferencia declarada',
    numerica: true,
    celda: (caja) => (caja.cierre === null ? SIN_VALOR : formatearSoles(caja.cierre.declaradoTransferencia)),
  },
  {
    titulo: 'Diferencia',
    // Con un ancho mínimo: en una columna angosta de esta tabla, «qué sobra y qué falta» alargaría toda la fila.
    celda: (caja) =>
      caja.cierre === null ? (
        SIN_VALOR
      ) : (
        <span className="block min-w-60">{sinCorte(describirCierre(caja.cierre))}</span>
      ),
  },
];

/**
 * R3 · Cierres de caja (spec 033, criterios 25, 26 y 42; 040, criterio 25): una fila por caja con lo que entró, lo esperado, lo declarado y qué método
 * sobra o falta; el enlace de la
 * fecha lleva al detalle de la caja. Una caja que sigue abierta sale marcada «Abierta» y sin cierre.
 */
export function ResultadoCierres({ datos }: { datos: RespuestaCierresCaja }) {
  if (datos.cajas.length === 0) return <SinDatos />;
  const { totales } = datos;
  // Con cajas que no cuadran, una suma en cero no es «Cuadra»: un sobrante de una no tapa el faltante de otra.
  const todoCuadra = totales.cerradas > 0 && totales.cajasConDiferencia === 0;
  return (
    <div className="space-y-5">
      <BloqueDeTotales
        titulo="Totales del periodo"
        indice={1}
        nota="Lo declarado y las diferencias suman solo las cajas ya cerradas."
      >
        <Dato titulo="Cajas">{textoDeCajas(totales.abiertas, totales.cerradas)}</Dato>
        <Dato titulo="Monto inicial">{formatearSoles(totales.montoInicial)}</Dato>
        <Dato titulo="Ingresos en efectivo">{formatearSoles(totales.ingresos.efectivo)}</Dato>
        <Dato titulo="Ingresos por Yape">{formatearSoles(totales.ingresos.yape)}</Dato>
        <Dato titulo="Ingresos por transferencia">{formatearSoles(totales.ingresos.transferencia)}</Dato>
        <Dato titulo="Egresos">{formatearSoles(totales.egresos)}</Dato>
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
        <Dato titulo="Cajas que no cuadran">{totales.cajasConDiferencia}</Dato>
      </BloqueDeTotales>

      <Tabla titulo="Cajas" filas={datos.cajas} clave={(caja) => caja.id} columnas={COLUMNAS_DE_CAJA} />
    </div>
  );
}
