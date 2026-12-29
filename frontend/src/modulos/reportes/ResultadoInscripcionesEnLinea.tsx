import type { InscripcionEnLineaDeReporte, RespuestaInscripcionesEnLinea } from '@aquagestion/contratos';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario, formatearFechaHora, formatearPeriodo } from '../../lib/fechas';
import { ETIQUETA_METODO } from '../caja/montos';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

/** Como en el Excel: «Apellidos, Nombres» para el alumno y su apoderado. */
function apellidosYNombres(persona: { nombres: string; apellidos: string }): string {
  return `${persona.apellidos}, ${persona.nombres}`;
}

const sinPartir = (texto: string) => <span className="whitespace-nowrap">{texto}</span>;

const COLUMNAS: readonly Columna<InscripcionEnLineaDeReporte>[] = [
  { titulo: 'Fecha', celda: (fila) => formatearFechaCalendario(fila.fecha) },
  { titulo: 'Enviado', celda: (fila) => formatearFechaHora(fila.enviadoEn) },
  { titulo: 'Alumno', celda: (fila) => apellidosYNombres(fila.alumno) },
  { titulo: 'DNI', celda: (fila) => fila.dni },
  { titulo: 'Apoderado', celda: (fila) => (fila.apoderado === null ? '—' : apellidosYNombres(fila.apoderado)) },
  { titulo: 'Celular', celda: (fila) => sinPartir(fila.celular) },
  { titulo: 'Plan', celda: (fila) => fila.plan },
  { titulo: 'Periodo', celda: (fila) => sinPartir(formatearPeriodo(fila.periodo)) },
  { titulo: 'Método', celda: (fila) => ETIQUETA_METODO[fila.metodo] },
  { titulo: 'N.º de operación', celda: (fila) => fila.numeroOperacion },
  { titulo: 'Fecha de la operación', celda: (fila) => formatearFechaCalendario(fila.fechaOperacion) },
  { titulo: 'Monto', numerica: true, celda: (fila) => <strong>{formatearSoles(fila.monto)}</strong> },
  {
    titulo: 'Comprobante enviado por',
    celda: (fila) => (fila.comprobantePor === 'PERSONA' ? 'La persona' : 'Recepción'),
  },
  { titulo: 'Verificado por', celda: (fila) => nombreCompleto(fila.verificadoPor) },
  { titulo: 'Foto', celda: (fila) => sinPartir(fila.conFoto ? 'Con foto' : 'Sin foto') },
];

/**
 * «Inscripciones en línea» (spec 044, criterios 10 y 16): la cantidad y los totales arriba y la tabla debajo. En pantalla no hay imágenes: la respuesta solo dice si
 * el alumno tiene foto. Las cifras son las de la API.
 */
export function ResultadoInscripcionesEnLinea({ datos }: { datos: RespuestaInscripcionesEnLinea }) {
  if (datos.inscripciones.length === 0) return <SinDatos />;
  const { totales } = datos;
  return (
    <div className="space-y-5">
      <BloqueDeTotales titulo="Totales del periodo" indice={1}>
        <Dato titulo="Inscripciones">{String(totales.cantidad)}</Dato>
        <Dato titulo="Por Yape">{formatearSoles(totales.yape)}</Dato>
        <Dato titulo="Por transferencia">{formatearSoles(totales.transferencia)}</Dato>
        <Dato titulo="Monto total">{formatearSoles(totales.monto)}</Dato>
      </BloqueDeTotales>

      <Tabla
        titulo="Inscripciones"
        filas={datos.inscripciones}
        clave={(_fila, indice) => String(indice)}
        columnas={COLUMNAS}
      />
    </div>
  );
}
