import type { InscripcionEnLineaDeReporte, RespuestaInscripcionesEnLinea } from '@aquagestion/contratos';
import { aTextoMonto } from '../../../comun/dinero';
import { Decimal } from '../../../infraestructura/prisma';
import type { ContextoDelArchivo } from './definicion';
import type { CeldaDeReporte, ColumnaDeReporte, DocumentoDeReporte, ImagenDeReporte } from './documento';
import { col, tabla } from './documentos';
import { fechaYHoraEnLima, mesesEnPalabras, NOMBRE_DE_METODO, textoDeGeneracion, textoDelPeriodo } from './formato';

/**
 * El documento del Excel de «Inscripciones en línea» (spec 044, criterios 10, 11 y 15): las mismas columnas que la respuesta más las dos imágenes, la fila «Total» y el
 * aviso de que lleva datos personales y fotos. Puro: las imágenes llegan ya leídas y reducidas.
 */

export const AVISO_DE_DATOS_PERSONALES =
  'Contiene datos personales y fotos, también de menores de edad. No lo compartas.';
export const SIN_FOTO = 'Sin foto';
export const IMAGEN_NO_DISPONIBLE = 'No disponible';

/** Una celda de imagen: la posición en la lista de imágenes, o el texto que la reemplaza. */
export type CeldaDeImagen = number | typeof SIN_FOTO | typeof IMAGEN_NO_DISPONIBLE;

/** Las imágenes de un archivo y, por fila y en el mismo orden que las inscripciones, las celdas del voucher y de la foto. */
export interface ImagenesDeInscripciones {
  readonly imagenes: readonly ImagenDeReporte[];
  readonly filas: readonly { readonly voucher: CeldaDeImagen; readonly foto: CeldaDeImagen }[];
}

const COLUMNAS: readonly ColumnaDeReporte[] = [
  col('Fecha', 'fecha', 12),
  col('Enviado', 'fechaHora', 17),
  col('Alumno', 'texto', 28),
  col('DNI', 'texto', 11),
  col('Apoderado', 'texto', 26),
  col('Celular', 'texto', 12),
  col('Plan', 'texto', 20),
  col('Periodo', 'texto', 22),
  col('Método', 'texto', 13),
  col('N.º de operación', 'texto', 18),
  col('Fecha de operación', 'fecha', 14),
  col('Monto', 'monto', 12),
  col('Comprobante enviado por', 'texto', 16),
  col('Verificado por', 'texto', 22),
  col('Voucher', 'imagen', 24),
  col('Foto del alumno', 'imagen', 16),
];
const COLUMNA_DE_ALUMNO = 2;
const COLUMNA_DE_MONTO = 11;

const apellidosYNombres = (persona: { nombres: string; apellidos: string }): string =>
  `${persona.apellidos}, ${persona.nombres}`;

function filaDe(
  inscripcion: InscripcionEnLineaDeReporte,
  celdas: { voucher: CeldaDeImagen; foto: CeldaDeImagen },
): CeldaDeReporte[] {
  return [
    inscripcion.fecha,
    fechaYHoraEnLima(inscripcion.enviadoEn),
    apellidosYNombres(inscripcion.alumno),
    inscripcion.dni,
    inscripcion.apoderado === null ? null : apellidosYNombres(inscripcion.apoderado),
    inscripcion.celular,
    inscripcion.plan,
    mesesEnPalabras(inscripcion.periodo),
    NOMBRE_DE_METODO[inscripcion.metodo],
    inscripcion.numeroOperacion,
    inscripcion.fechaOperacion,
    inscripcion.monto,
    inscripcion.comprobantePor === 'PERSONA' ? 'La persona' : 'Recepción',
    `${inscripcion.verificadoPor.nombres} ${inscripcion.verificadoPor.apellidos}`,
    celdas.voucher,
    celdas.foto,
  ];
}

/** La fila «Total» de este archivo: cuántas inscripciones y cuánto suman. */
function filaDeTotal(totales: RespuestaInscripcionesEnLinea['totales']): CeldaDeReporte[] {
  const fila: CeldaDeReporte[] = COLUMNAS.map(() => null);
  fila[0] = 'Total';
  fila[COLUMNA_DE_ALUMNO] = `${totales.cantidad} ${totales.cantidad === 1 ? 'inscripción' : 'inscripciones'}`;
  fila[COLUMNA_DE_MONTO] = aTextoMonto(new Decimal(totales.monto));
  return fila;
}

export function documentoDeInscripciones(
  respuesta: RespuestaInscripcionesEnLinea,
  { imagenes, filas }: ImagenesDeInscripciones,
  contexto: ContextoDelArchivo,
): DocumentoDeReporte {
  const titulo = 'Inscripciones en línea';
  return {
    titulo,
    tituloDelArchivo: `${titulo} ${respuesta.desde} ${respuesta.hasta}`,
    academia: contexto.academia,
    periodo: textoDelPeriodo(respuesta.desde, respuesta.hasta),
    filtros: [],
    alcance: null,
    generado: textoDeGeneracion(respuesta.generadoEn, contexto.usuario),
    instante: respuesta.generadoEn,
    aviso: AVISO_DE_DATOS_PERSONALES,
    imagenes,
    hojas: [
      {
        nombre: 'Inscripciones',
        tablas: [
          tabla(
            null,
            COLUMNAS,
            respuesta.inscripciones.map((inscripcion, indice) =>
              filaDe(inscripcion, filas[indice] ?? { voucher: IMAGEN_NO_DISPONIBLE, foto: IMAGEN_NO_DISPONIBLE }),
            ),
            filaDeTotal(respuesta.totales),
          ),
        ],
      },
    ],
  };
}
