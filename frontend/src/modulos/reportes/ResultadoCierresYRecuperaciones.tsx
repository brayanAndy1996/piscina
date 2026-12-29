import type {
  CierreDeReporteDeAsistencia,
  ClaseAfectadaDeReporte,
  RespuestaCierresYRecuperaciones,
} from '@aquagestion/contratos';
import { Insignia } from '../../componentes/ui';
import { formatearFechaCalendario, formatearFechaHora } from '../../lib/fechas';
import { ETIQUETA_MOTIVO, horarioDelCierre, INSIGNIA_ESTADO } from '../cierres/etiquetas';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { clasePorEscrito, nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

/** Una clase afectada con la fecha del cierre al que pertenece (la tabla «Clases afectadas» junta las de todos los cierres). */
interface FilaDeClaseAfectada extends ClaseAfectadaDeReporte {
  fechaDelCierre: string;
}

const COLUMNAS_DE_CIERRES: readonly Columna<CierreDeReporteDeAsistencia>[] = [
  {
    titulo: 'Fecha',
    celda: (fila) => <span className="whitespace-nowrap">{formatearFechaCalendario(fila.fecha)}</span>,
  },
  { titulo: 'Horario', celda: (fila) => horarioDelCierre(fila) },
  {
    titulo: 'Motivo',
    celda: (fila) => (
      <span className="block min-w-36">
        {ETIQUETA_MOTIVO[fila.motivo]}
        {fila.detalle === null ? null : <span className="block text-pizarra">{fila.detalle}</span>}
      </span>
    ),
  },
  {
    titulo: 'Estado',
    celda: (fila) => (
      <span className="block min-w-36">
        <Insignia color={INSIGNIA_ESTADO[fila.estado].color}>{INSIGNIA_ESTADO[fila.estado].texto}</Insignia>
        {fila.anulacion === null ? null : (
          <span className="mt-1 block text-pizarra">
            Anulado el {formatearFechaHora(fila.anulacion.en)}: {fila.anulacion.motivo}
          </span>
        )}
      </span>
    ),
  },
  {
    titulo: 'Clases afectadas',
    numerica: true,
    celda: (fila) => (fila.estado === 'ANULADO' ? '—' : String(fila.clases.length)),
  },
];

const COLUMNAS_DE_CLASES: readonly Columna<FilaDeClaseAfectada>[] = [
  {
    titulo: 'Fecha del cierre',
    celda: (fila) => <span className="whitespace-nowrap">{formatearFechaCalendario(fila.fechaDelCierre)}</span>,
  },
  { titulo: 'Clase', celda: (fila) => clasePorEscrito(fila.clase) },
  { titulo: 'Entrenador', celda: (fila) => nombreCompleto(fila.entrenador) },
  { titulo: 'Alumnos afectados', numerica: true, celda: (fila) => String(fila.alumnosAfectados) },
  {
    titulo: 'Recuperación',
    celda: (fila) =>
      fila.recuperacion === null ? (
        <Insignia color="ambar">Sin recuperación</Insignia>
      ) : (
        <span className="block min-w-40">
          {formatearFechaCalendario(fila.recuperacion.fecha)}
          <span className="block text-pizarra">
            {fila.recuperacion.horaInicio} a {fila.recuperacion.horaFin}
          </span>
        </span>
      ),
  },
];

/**
 * R15 · Cierres y recuperaciones (spec 034, criterios 29, 30 y 36): las cifras de los cierres del periodo arriba y, debajo, cada cierre y las clases que afectó
 * con su recuperación. Un cierre anulado sale sin clases y con el motivo de la anulación (su recuperación ya no cuenta).
 */
export function ResultadoCierresYRecuperaciones({ datos }: { datos: RespuestaCierresYRecuperaciones }) {
  if (datos.cierres.length === 0) return <SinDatos />;
  const { totales } = datos;
  const clases: FilaDeClaseAfectada[] = datos.cierres.flatMap((cierre) =>
    cierre.clases.map((clase) => ({ ...clase, fechaDelCierre: cierre.fecha })),
  );
  return (
    <div className="space-y-5">
      <BloqueDeTotales
        titulo="Totales del periodo"
        indice={1}
        nota="Los cierres anulados no cuentan clases afectadas ni recuperaciones."
      >
        <Dato titulo="Cierres">{String(totales.cierres)}</Dato>
        <Dato titulo="Anulados">{String(totales.anulados)}</Dato>
        <Dato titulo="Clases afectadas">{String(totales.clasesAfectadas)}</Dato>
        <Dato titulo="Con recuperación">{String(totales.conRecuperacion)}</Dato>
        <Dato titulo="Sin recuperación">{String(totales.sinRecuperacion)}</Dato>
      </BloqueDeTotales>

      <Tabla
        titulo="Cierres"
        filas={datos.cierres}
        clave={(fila, indice) => `${fila.fecha}-${fila.horaInicio ?? 'dia'}-${indice}`}
        columnas={COLUMNAS_DE_CIERRES}
      />
      {clases.length === 0 ? (
        <p className="tarjeta p-6 text-center text-pizarra">Ningún cierre vigente del periodo afecta clases.</p>
      ) : (
        <Tabla
          titulo="Clases afectadas"
          filas={clases}
          clave={(fila, indice) => `${fila.fechaDelCierre}-${fila.clase.id}-${indice}`}
          columnas={COLUMNAS_DE_CLASES}
        />
      )}
    </div>
  );
}
