import type { MontosDeReporte, RespuestaIngresos } from '@aquagestion/contratos';
import { useState } from 'react';
import { ESTILO_SEGMENTADO, estiloSegmento } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { formatearDiaYMes, formatearFechaCalendario } from '../../lib/fechas';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { ETIQUETA_DE_CONCEPTO, formatearSolesConSigno, mesEnPalabras, rangoEnPalabras } from './formato';
import { type Columna, Tabla } from './Tabla';

const NO_APLICA = 'No aplica con este filtro';

/** Las columnas de montos que comparten todas las tablas de ingresos: los tres métodos, el total y la cantidad de cobros. */
function columnasDeMontos<Fila extends MontosDeReporte>(): Columna<Fila>[] {
  return [
    { titulo: 'Efectivo', numerica: true, celda: (fila) => formatearSoles(fila.efectivo) },
    { titulo: 'Yape', numerica: true, celda: (fila) => formatearSoles(fila.yape) },
    { titulo: 'Transferencia', numerica: true, celda: (fila) => formatearSoles(fila.transferencia) },
    { titulo: 'Total', numerica: true, celda: (fila) => <strong>{formatearSoles(fila.total)}</strong> },
    { titulo: 'Cobros', numerica: true, celda: (fila) => String(fila.cantidad) },
  ];
}

type Periodo = 'DIA' | 'SEMANA' | 'MES';

const PERIODOS: readonly { valor: Periodo; texto: string }[] = [
  { valor: 'DIA', texto: 'Por día' },
  { valor: 'SEMANA', texto: 'Por semana' },
  { valor: 'MES', texto: 'Por mes' },
];

/**
 * R1 · Ingresos y finanzas (spec 033, criterios 16 a 20 y 42): los totales por método y concepto, los descuentos, los egresos y el neto arriba, y
 * los ingresos por día, semana o mes debajo. Todas las cifras las calcula la API; aquí solo se escriben, los montos con `formatearSoles`.
 */
export function ResultadoIngresos({ datos }: { datos: RespuestaIngresos }) {
  const [periodo, setPeriodo] = useState<Periodo>('DIA');
  const egresos = datos.egresos;
  const sinMovimientos =
    datos.ingresos.total.cantidad === 0 && (egresos === null || egresos.porConcepto.every((c) => c.cantidad === 0));
  if (sinMovimientos) return <SinDatos />;

  return (
    <div className="space-y-5">
      <BloqueDeTotales titulo="Ingresos" indice={1}>
        <Dato titulo="Total">{formatearSoles(datos.ingresos.total.total)}</Dato>
        <Dato titulo="Efectivo">{formatearSoles(datos.ingresos.total.efectivo)}</Dato>
        <Dato titulo="Yape">{formatearSoles(datos.ingresos.total.yape)}</Dato>
        <Dato titulo="Transferencia">{formatearSoles(datos.ingresos.total.transferencia)}</Dato>
        <Dato titulo="Cobros">{String(datos.ingresos.total.cantidad)}</Dato>
      </BloqueDeTotales>

      <BloqueDeTotales
        titulo="Egresos y neto"
        indice={2}
        nota="El neto es el total de ingresos menos los egresos, con su signo."
      >
        <Dato titulo="Egresos">{egresos === null ? NO_APLICA : formatearSoles(egresos.total)}</Dato>
        <Dato titulo="Neto">{datos.neto === null ? NO_APLICA : formatearSolesConSigno(datos.neto)}</Dato>
      </BloqueDeTotales>

      <BloqueDeTotales titulo="Descuentos otorgados" indice={3}>
        <Dato titulo="Cobros con código">{String(datos.descuentos.cantidad)}</Dato>
        <Dato titulo="Total sin descuento">{formatearSoles(datos.descuentos.totalSinDescuento)}</Dato>
        <Dato titulo="Monto descontado">{formatearSoles(datos.descuentos.montoDescontado)}</Dato>
        <Dato titulo="Total cobrado">{formatearSoles(datos.descuentos.totalCobrado)}</Dato>
      </BloqueDeTotales>

      <Tabla
        titulo="Ingresos por concepto"
        filas={datos.ingresos.porConcepto}
        clave={(fila) => fila.concepto}
        columnas={[
          { titulo: 'Concepto', celda: (fila) => ETIQUETA_DE_CONCEPTO[fila.concepto] },
          ...columnasDeMontos<RespuestaIngresos['ingresos']['porConcepto'][number]>(),
        ]}
      />

      {egresos === null ? null : (
        <Tabla
          titulo="Egresos por concepto"
          filas={egresos.porConcepto}
          clave={(fila) => fila.concepto}
          columnas={[
            { titulo: 'Concepto', celda: (fila) => ETIQUETA_DE_CONCEPTO[fila.concepto] },
            { titulo: 'Monto', numerica: true, celda: (fila) => formatearSoles(fila.monto) },
            { titulo: 'Cantidad', numerica: true, celda: (fila) => String(fila.cantidad) },
          ]}
        />
      )}

      <div className="flex flex-col gap-3">
        <div role="group" aria-label="Ingresos por periodo" className={ESTILO_SEGMENTADO}>
          {PERIODOS.map(({ valor, texto }) => (
            <button
              key={valor}
              type="button"
              aria-pressed={periodo === valor}
              onClick={() => setPeriodo(valor)}
              className={estiloSegmento(periodo === valor)}
            >
              {texto}
            </button>
          ))}
        </div>
        {periodo === 'DIA' ? (
          <Tabla
            key={periodo}
            titulo="Ingresos por día"
            filas={datos.porDia}
            clave={(fila) => fila.fecha}
            columnas={[
              { titulo: 'Día', celda: (fila) => formatearFechaCalendario(fila.fecha) },
              ...columnasDeMontos<RespuestaIngresos['porDia'][number]>(),
            ]}
          />
        ) : periodo === 'SEMANA' ? (
          <Tabla
            key={periodo}
            titulo="Ingresos por semana"
            filas={datos.porSemana}
            clave={(fila) => fila.desde}
            nota="Las semanas van de lunes a domingo y se recortan al periodo elegido."
            columnas={[
              { titulo: 'Semana', celda: (fila) => rangoEnPalabras(fila.desde, fila.hasta) },
              ...columnasDeMontos<RespuestaIngresos['porSemana'][number]>(),
            ]}
          />
        ) : (
          <Tabla
            key={periodo}
            titulo="Ingresos por mes"
            filas={datos.porMes}
            clave={(fila) => fila.mes}
            nota="Los meses se recortan al periodo elegido."
            columnas={[
              { titulo: 'Mes', celda: (fila) => mesEnPalabras(fila.mes) },
              {
                titulo: 'Días',
                celda: (fila) => `${formatearDiaYMes(fila.desde)} al ${formatearDiaYMes(fila.hasta)}`,
              },
              ...columnasDeMontos<RespuestaIngresos['porMes'][number]>(),
            ]}
          />
        )}
      </div>
    </div>
  );
}
