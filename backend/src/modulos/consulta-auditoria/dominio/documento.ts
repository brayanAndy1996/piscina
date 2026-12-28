import type { FilaDeAuditoria } from '@aquagestion/contratos';
import {
  type ContextoDelArchivo,
  type DocumentoDeReporte,
  type FiltroEnPalabras,
  fechaYHoraEnLima,
  textoDeGeneracion,
  textoDelPeriodo,
} from '../../reportes';
import type { ContenidoDelRegistro } from '../filas';

/**
 * El Excel de la auditoría como documento de reporte (spec 036, criterios 26 y 27): una hoja «Auditoría» de diez columnas. Cada fila dice lo mismo que la
 * fila de la lista y su detalle, porque se arma con ellos. Puro.
 */

export const AVISO_DE_LA_AUDITORIA = 'Contiene datos del personal y de los alumnos. No lo compartas.';
const SIN_DATOS = 'Sin datos en el periodo';
const VER_EN_EL_SISTEMA = 'Ver en el sistema';
const NO_SE_MUESTRA = 'No se muestra';

/** Lo más que admite una celda de Excel: un texto más largo dañaría el archivo. */
export const MAXIMO_DE_UNA_CELDA = 32_767;

const celda = (texto: string): string | null =>
  texto === '' ? null : texto.length > MAXIMO_DE_UNA_CELDA ? `${texto.slice(0, MAXIMO_DE_UNA_CELDA - 1)}…` : texto;

const conMarca = (nombre: string, inactivo: boolean): string => (inactivo ? `${nombre} (inactivo)` : nombre);

/**
 * Las diez celdas de un registro. `motivoEnElArchivo` es la columna «Motivo» del catálogo: el texto sale solo con «Sí»; con «Pantalla» se manda al sistema y con
 * «No», nunca (P-2).
 */
export function filaDelArchivo(
  fila: FilaDeAuditoria,
  { datos, motivo }: ContenidoDelRegistro,
  motivoEnElArchivo: boolean,
): (string | null)[] {
  const antes = datos.flatMap((dato) => (dato.antes === undefined ? [] : [`${dato.dato}: ${dato.antes}`]));
  return [
    fechaYHoraEnLima(fila.fechaHora),
    celda(conMarca(fila.quien.nombre, fila.quien.inactivo)),
    celda(fila.quien.rol ?? ''),
    fila.tipo,
    fila.operacion,
    celda(fila.sobre ?? ''),
    fila.alumno === null
      ? null
      : celda(conMarca(`${fila.alumno.nombres} ${fila.alumno.apellidos}`, fila.alumno.inactivo)),
    celda(antes.join('; ')),
    celda(datos.map((dato) => `${dato.dato}: ${dato.despues}`).join('; ')),
    motivo === null
      ? null
      : !motivo.visible
        ? NO_SE_MUESTRA
        : motivoEnElArchivo
          ? celda(motivo.texto)
          : VER_EN_EL_SISTEMA,
  ];
}

export interface LecturaDeAuditoria {
  readonly desde: string;
  readonly hasta: string;
  /** El instante de la lectura (ISO 8601). */
  readonly instante: string;
  /** Los filtros en palabras. */
  readonly filtros: readonly FiltroEnPalabras[];
  readonly filas: readonly (readonly (string | null)[])[];
}

export function documentoDeAuditoria(lectura: LecturaDeAuditoria, contexto: ContextoDelArchivo): DocumentoDeReporte {
  const columna = (titulo: string, ancho: number, tipo: 'texto' | 'fechaHora' = 'texto') => ({ titulo, tipo, ancho });
  return {
    titulo: 'Auditoría',
    tituloDelArchivo: `Auditoría ${lectura.desde} ${lectura.hasta}`,
    academia: contexto.academia,
    periodo: textoDelPeriodo(lectura.desde, lectura.hasta),
    filtros: lectura.filtros,
    alcance: null,
    generado: textoDeGeneracion(lectura.instante, contexto.usuario),
    instante: lectura.instante,
    aviso: AVISO_DE_LA_AUDITORIA,
    hojas: [
      {
        nombre: 'Auditoría',
        tablas: [
          {
            titulo: null,
            columnas: [
              columna('Fecha y hora', 18, 'fechaHora'),
              columna('Quién', 26),
              columna('Rol', 14),
              columna('Tipo', 24),
              columna('Operación', 34),
              columna('Sobre qué', 30),
              columna('Alumno', 28),
              columna('Antes', 50),
              columna('Después', 60),
              columna('Motivo', 40),
            ],
            filas: lectura.filas,
            total: null,
            vacia: SIN_DATOS,
          },
        ],
      },
    ],
  };
}
