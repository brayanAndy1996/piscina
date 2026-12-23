import { type Caja, type CierreCaja, DENOMINACIONES } from '@aquagestion/contratos';
import { Insignia } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaHora } from '../../lib/fechas';
import {
  describirCierre,
  describirDiferencia,
  describirSumaDeDiferencias,
  ETIQUETA_RESULTADO,
  nombreDeDenominacion,
  resultadoDeDiferencia,
  sinCorte,
  subtotalDe,
} from './montos';

const COLOR_RESULTADO = { CUADRA: 'verde', SOBRANTE: 'azul', FALTANTE: 'ambar', MIXTO: 'rojo' } as const;

/** Las insignias de un cierre: "Cierre tardío" (si lo es) y la palabra de su resultado. Se comparten con el detalle del historial. */
export function InsigniasDelCierre({ cierre }: { cierre: CierreCaja }) {
  return (
    <div className="flex flex-wrap gap-2">
      {cierre.tardio ? <Insignia color="ambar">Cierre tardío</Insignia> : null}
      <Insignia color={COLOR_RESULTADO[cierre.resultado]}>{ETIQUETA_RESULTADO[cierre.resultado]}</Insignia>
    </div>
  );
}

/**
 * Lo que dejó un cierre (spec 040, criterio 25): por cada método, lo esperado, lo declarado y su diferencia en palabras; la diferencia total, el
 * efectivo contado por denominación, quién lo recibió, la observación y quién cerró. Se comparte con el detalle del historial.
 */
export function DatosDelCierre({ cierre }: { cierre: CierreCaja }) {
  const metodos = [
    {
      titulo: 'Efectivo',
      esperado: ['Efectivo esperado', cierre.esperado.efectivo],
      declarado: ['Efectivo contado', cierre.montoDeclarado],
      diferencia: ['Diferencia en efectivo', cierre.diferencia],
    },
    {
      titulo: 'Yape',
      esperado: ['Yape esperado', cierre.esperado.yape],
      declarado: ['Yape declarado', cierre.declaradoYape],
      diferencia: ['Diferencia de Yape', cierre.diferenciaYape],
    },
    {
      titulo: 'Transferencia',
      esperado: ['Transferencia esperada', cierre.esperado.transferencia],
      declarado: ['Transferencia declarada', cierre.declaradoTransferencia],
      diferencia: ['Diferencia de transferencia', cierre.diferenciaTransferencia],
    },
  ] as const;
  return (
    <div className="space-y-3 text-noche">
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-2">
        {metodos.map(({ titulo, esperado, declarado, diferencia }) => (
          <li key={titulo} className="hundido p-3">
            <dl className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1 text-sm">
              <dt className="text-pizarra">{esperado[0]}</dt>
              <dd className="text-right tabular-nums">{formatearSoles(esperado[1])}</dd>
              <dt className="text-pizarra">{declarado[0]}</dt>
              <dd className="text-right tabular-nums">{formatearSoles(declarado[1])}</dd>
              <dt className="col-span-2 text-pizarra">{diferencia[0]}</dt>
              <dd className="col-span-2 text-base font-bold tabular-nums">
                {sinCorte(describirDiferencia(diferencia[1]))}
              </dd>
            </dl>
          </li>
        ))}
      </ul>
      <EfectivoPorDenominacion cierre={cierre} />
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr] sm:gap-x-8">
        {/* Con un solo método que no cuadra, la total repetiría su diferencia. */}
        {metodos.filter(({ diferencia }) => resultadoDeDiferencia(diferencia[1]) !== 'CUADRA').length > 1 ? (
          <>
            <dt className="font-semibold text-pizarra">Diferencia total</dt>
            <dd className="text-right font-bold tabular-nums sm:text-left">
              {describirSumaDeDiferencias(cierre.diferenciaTotal, false)}
            </dd>
          </>
        ) : null}
        <dt className="font-semibold text-pizarra">Recibido por</dt>
        <dd className="break-words text-right sm:text-left">{cierre.recibidoPor}</dd>
        {cierre.observacion ? (
          <>
            <dt className="font-semibold text-pizarra">Observación</dt>
            <dd className="col-span-2 break-words sm:col-span-1">{cierre.observacion}</dd>
          </>
        ) : null}
        <dt className="font-semibold text-pizarra">Cerrada por</dt>
        <dd className="break-words text-right tabular-nums sm:text-left">
          {cierre.cerradoPor.nombres} {cierre.cerradoPor.apellidos}, {formatearFechaHora(cierre.cerradoEn)}
        </dd>
      </dl>
    </div>
  );
}

/** Las monedas y los billetes que se contaron, sin las denominaciones en cero. */
function EfectivoPorDenominacion({ cierre }: { cierre: CierreCaja }) {
  const contadas = DENOMINACIONES.filter(({ clave }) => cierre.desglose[clave] > 0);
  return (
    <div>
      <h4 className="text-etiqueta font-semibold text-pizarra">Efectivo por monedas y billetes</h4>
      {contadas.length === 0 ? (
        <p className="text-sm text-pizarra">No se contó ninguna moneda ni billete.</p>
      ) : (
        <ul aria-label="Monedas y billetes contados" className="mt-1 max-w-sm divide-y divide-separador text-sm">
          {contadas.map(({ clave, centimos, tipo }) => (
            <li key={clave} className="flex justify-between gap-3 py-1 tabular-nums">
              <span className="min-w-0 break-words">
                {cierre.desglose[clave]} × {tipo === 'MONEDA' ? 'moneda' : 'billete'} de{' '}
                {nombreDeDenominacion(centimos)}
              </span>
              <span className="font-semibold">{formatearSoles(subtotalDe(clave, cierre.desglose[clave]))}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * El resultado del cierre vigente de una caja cerrada (criterio 38 d de 006 y 25 de 040): la insignia del resultado de los tres métodos y sus
 * datos. Si la caja se reabrió antes, los cierres anteriores quedan debajo con su motivo.
 */
export function ResultadoDelCierre({ caja }: { caja: Caja }) {
  const vigente = caja.cierres.at(-1);
  const anteriores = caja.cierres.slice(0, -1);
  if (!vigente) return null;
  return (
    <section aria-label="Resultado del cierre" className="seccion space-y-3 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="titulo-seccion">Cierre de caja</h2>
        <InsigniasDelCierre cierre={vigente} />
      </div>
      <DatosDelCierre cierre={vigente} />
      {anteriores.length > 0 ? (
        <div>
          <h3 className="titulo-tarjeta text-base">Cierres anteriores de esta caja</h3>
          <ul className="mt-1 space-y-1 text-sm tabular-nums text-pizarra">
            {anteriores.map((cierre) => (
              <li key={cierre.numero} className="break-words">
                {textoDeCierreAnterior(cierre)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function textoDeCierreAnterior(cierre: CierreCaja): string {
  const base = `Cierre ${cierre.numero}: ${describirCierre(cierre)}, contado ${formatearSoles(cierre.montoDeclarado)}.`;
  if (!cierre.reapertura) return base;
  const { reabiertaPor, reabiertaEn, motivo } = cierre.reapertura;
  return `${base} Reabierto por ${reabiertaPor.nombres} ${reabiertaPor.apellidos} el ${formatearFechaHora(reabiertaEn)}: ${motivo}`;
}
