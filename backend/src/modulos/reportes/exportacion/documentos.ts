import type {
  AlcanceDeReporte,
  CajaDeReporte,
  CobroDeReporte,
  MontosDeReporte,
  RespuestaCierresCaja,
  RespuestaIngresos,
  RespuestaIngresosDiarios,
} from '@aquagestion/contratos';
import type { LecturaDeReporte } from '../reportes.service';
import type { EtiquetasDeFiltros } from '../etiquetas';
import type {
  CeldaDeReporte,
  ColumnaDeReporte,
  DocumentoDeReporte,
  FiltroEnPalabras,
  HojaDeReporte,
  TablaDeReporte,
  TipoDeColumna,
} from './documento';
import {
  fechaYHoraEnLima,
  NOMBRE_DE_CONCEPTO,
  NOMBRE_DE_ESTADO_DE_CAJA,
  NOMBRE_DE_METODO,
  NOMBRE_DE_RESULTADO,
  textoDeGeneracion,
  textoDelPeriodo,
} from './formato';

/**
 * Las funciones de documento de R1, R2 y R3 (spec 033, criterios 33 y 34, DT-4): convierten la respuesta ya validada del JSON, la misma que se entrega en pantalla, en un
 * `DocumentoDeReporte` común para el Excel y el PDF. Puras: sin Nest, sin base de datos y sin la zona del servidor. Nada de lo que escribe es un id interno ni un DNI: de la
 * respuesta solo toman lo que se ve (nombres, conceptos en palabras, montos y fechas).
 */

/** Lo que el documento necesita además de la respuesta: la academia, quién lo pide, a qué hora de Lima y el nombre de los filtros. */
export interface ContextoDeDocumento {
  /** El nombre de la academia (`sesion.academia.nombre`). */
  readonly academia: string;
  /** Quién pidió el archivo: la persona de la sesión vigente. */
  readonly usuario: { readonly nombres: string; readonly apellidos: string };
  readonly etiquetas: EtiquetasDeFiltros;
}

const SIN_DATOS = 'Sin datos en el periodo';
const NO_APLICA = 'No aplica con este filtro';

const col = (titulo: string, tipo: TipoDeColumna, ancho: number): ColumnaDeReporte => ({ titulo, tipo, ancho });

const COLUMNAS_DE_MONTOS: readonly ColumnaDeReporte[] = [
  col('Efectivo', 'monto', 14),
  col('Yape', 'monto', 14),
  col('Transferencia', 'monto', 16),
  col('Total', 'monto', 14),
  col('Cantidad', 'entero', 10),
];

const celdasDeMontos = (montos: MontosDeReporte): CeldaDeReporte[] => [
  montos.efectivo,
  montos.yape,
  montos.transferencia,
  montos.total,
  montos.cantidad,
];

/** Una tabla con su fila «Total» (la etiqueta va en la primera columna). Sin filas, ni total ni columnas de más: el texto de «sin datos». */
function tabla(
  titulo: string | null,
  columnas: readonly ColumnaDeReporte[],
  filas: readonly (readonly CeldaDeReporte[])[],
  total: readonly CeldaDeReporte[] | null,
  vacia = SIN_DATOS,
): TablaDeReporte {
  return { titulo, columnas, filas, total: filas.length === 0 ? null : total, vacia };
}

/** La fila «Total» de `largo` celdas: «Total» en la primera y `cola` al final. */
const filaDeTotal = (largo: number, cola: readonly CeldaDeReporte[]): CeldaDeReporte[] => [
  'Total',
  ...Array.from({ length: largo - 1 - cola.length }, () => null),
  ...cola,
];

function filtrosEnPalabras(
  filtros: Readonly<Record<string, string | undefined>> | null,
  etiquetas: EtiquetasDeFiltros,
  alcance: AlcanceDeReporte,
): FiltroEnPalabras[] {
  const palabras: FiltroEnPalabras[] = [];
  const dice = (etiqueta: string, valor: string | undefined) => {
    if (valor !== undefined) palabras.push({ etiqueta, valor });
  };
  const SIN_COINCIDENCIA = 'No se encontró';
  const metodo = filtros?.['metodo'];
  const concepto = filtros?.['concepto'];
  dice('Método', metodo === undefined ? undefined : NOMBRE_DE_METODO[metodo as keyof typeof NOMBRE_DE_METODO]);
  dice(
    'Concepto',
    concepto === undefined ? undefined : NOMBRE_DE_CONCEPTO[concepto as keyof typeof NOMBRE_DE_CONCEPTO],
  );
  // El plan, la persona y el código salen de las etiquetas leídas en la misma lectura: la respuesta no devuelve los que no existen en la academia.
  dice('Plan', etiquetas.plan === undefined ? undefined : (etiquetas.plan ?? SIN_COINCIDENCIA));
  // Con `SU_CAJA` la persona solo puede ser la propia y la línea del alcance ya dice de quién son las cajas: no se repite (el archivo es igual con o sin ese filtro, criterio 7 e).
  if (alcance !== 'SU_CAJA') {
    dice('Persona', etiquetas.persona === undefined ? undefined : (etiquetas.persona ?? SIN_COINCIDENCIA));
  }
  dice('Código', etiquetas.codigo === undefined ? undefined : (etiquetas.codigo ?? SIN_COINCIDENCIA));
  return palabras;
}

function documento(
  titulo: string,
  respuesta: { desde: string; hasta: string; generadoEn: string; alcance: AlcanceDeReporte; filtros: object | null },
  contexto: ContextoDeDocumento,
  hojas: readonly HojaDeReporte[],
): DocumentoDeReporte {
  return {
    titulo,
    tituloDelArchivo: `${titulo} ${respuesta.desde} ${respuesta.hasta}`,
    academia: contexto.academia,
    periodo: textoDelPeriodo(respuesta.desde, respuesta.hasta),
    filtros: filtrosEnPalabras(
      respuesta.filtros as Record<string, string | undefined> | null,
      contexto.etiquetas,
      respuesta.alcance,
    ),
    alcance:
      respuesta.alcance === 'SU_CAJA'
        ? `Solo las cajas de ${contexto.usuario.nombres} ${contexto.usuario.apellidos}`
        : null,
    generado: textoDeGeneracion(respuesta.generadoEn, contexto.usuario),
    instante: respuesta.generadoEn,
    hojas,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// R1 · Ingresos y finanzas
// ---------------------------------------------------------------------------------------------------------------------

export function documentoDeIngresos(respuesta: RespuestaIngresos, contexto: ContextoDeDocumento): DocumentoDeReporte {
  const { ingresos, egresos, neto, descuentos } = respuesta;
  // Criterio 13: sin ningún ingreso ni egreso en el rango, el JSON trae las filas en cero pero el documento dice «Sin datos en el periodo» en cada tabla.
  const sinDatos = ingresos.total.cantidad === 0 && (egresos === null || egresos.porConcepto.length === 0);
  const filasSiHay = <T>(filas: readonly T[]): readonly T[] => (sinDatos ? [] : filas);
  const resumen: HojaDeReporte = {
    nombre: 'Resumen',
    tablas: [
      tabla(
        'Ingresos por concepto',
        [col('Concepto', 'texto', 22), ...COLUMNAS_DE_MONTOS],
        filasSiHay(ingresos.porConcepto).map((fila) => [NOMBRE_DE_CONCEPTO[fila.concepto], ...celdasDeMontos(fila)]),
        ['Total', ...celdasDeMontos(ingresos.total)],
      ),
      tabla(
        'Descuentos otorgados',
        [
          col('Cobros con código', 'entero', 18),
          col('Total sin descuento', 'monto', 20),
          col('Monto descontado', 'monto', 20),
          col('Total cobrado', 'monto', 18),
        ],
        filasSiHay([
          [descuentos.cantidad, descuentos.totalSinDescuento, descuentos.montoDescontado, descuentos.totalCobrado],
        ]),
        null,
      ),
      tabla(
        'Egresos',
        [col('Concepto', 'texto', 22), col('Cantidad', 'entero', 10), col('Monto', 'monto', 14)],
        egresos === null
          ? []
          : egresos.porConcepto.map((fila) => [NOMBRE_DE_CONCEPTO[fila.concepto], fila.cantidad, fila.monto]),
        egresos === null ? null : ['Total', null, egresos.total],
        egresos === null ? NO_APLICA : SIN_DATOS,
      ),
      tabla(
        'Neto',
        [col('Concepto', 'texto', 28), col('Monto', 'montoConSigno', 16)],
        neto === null ? [] : filasSiHay([['Ingresos menos egresos', neto]]),
        null,
        neto === null ? NO_APLICA : SIN_DATOS,
      ),
    ],
  };
  const porDia: HojaDeReporte = {
    nombre: 'Por día',
    tablas: [
      tabla(
        null,
        [col('Fecha', 'fecha', 14), ...COLUMNAS_DE_MONTOS],
        filasSiHay(respuesta.porDia).map((fila) => [fila.fecha, ...celdasDeMontos(fila)]),
        ['Total', ...celdasDeMontos(ingresos.total)],
      ),
    ],
  };
  const porSemana: HojaDeReporte = {
    nombre: 'Por semana',
    tablas: [
      tabla(
        null,
        [col('Desde', 'fecha', 14), col('Hasta', 'fecha', 14), ...COLUMNAS_DE_MONTOS],
        filasSiHay(respuesta.porSemana).map((fila) => [fila.desde, fila.hasta, ...celdasDeMontos(fila)]),
        ['Total', null, ...celdasDeMontos(ingresos.total)],
      ),
    ],
  };
  const porMes: HojaDeReporte = {
    nombre: 'Por mes',
    tablas: [
      tabla(
        null,
        [col('Mes', 'mes', 18), col('Desde', 'fecha', 14), col('Hasta', 'fecha', 14), ...COLUMNAS_DE_MONTOS],
        filasSiHay(respuesta.porMes).map((fila) => [fila.mes, fila.desde, fila.hasta, ...celdasDeMontos(fila)]),
        ['Total', null, null, ...celdasDeMontos(ingresos.total)],
      ),
    ],
  };
  return documento('Ingresos y finanzas', respuesta, contexto, [resumen, porDia, porSemana, porMes]);
}

// ---------------------------------------------------------------------------------------------------------------------
// R2 · Ingresos diarios
// ---------------------------------------------------------------------------------------------------------------------

function celdasDeCobro(cobro: CobroDeReporte): CeldaDeReporte[] {
  return [
    cobro.fecha,
    cobro.hora,
    `${cobro.persona.nombres} ${cobro.persona.apellidos}`,
    NOMBRE_DE_CONCEPTO[cobro.concepto],
    NOMBRE_DE_METODO[cobro.metodo],
    cobro.alumno?.nombres ?? null,
    cobro.alumno?.apellidos ?? null,
    cobro.plan,
    cobro.mes,
    cobro.numeroOperacion,
    cobro.detalle,
    cobro.monto,
  ];
}

const COLUMNAS_DE_COBRO: readonly ColumnaDeReporte[] = [
  col('Fecha', 'fecha', 12),
  col('Hora', 'texto', 8),
  col('Persona', 'texto', 24),
  col('Concepto', 'texto', 18),
  col('Método', 'texto', 14),
  col('Alumno (nombres)', 'texto', 20),
  col('Alumno (apellidos)', 'texto', 20),
  col('Plan', 'texto', 22),
  col('Mes', 'mes', 16),
  col('N.° de operación', 'texto', 18),
  col('Detalle', 'texto', 30),
  col('Monto', 'monto', 14),
];

export function documentoDeIngresosDiarios(
  respuesta: RespuestaIngresosDiarios,
  contexto: ContextoDeDocumento,
): DocumentoDeReporte {
  const cobros: HojaDeReporte = {
    nombre: 'Cobros',
    tablas: [
      tabla(
        null,
        COLUMNAS_DE_COBRO,
        respuesta.cobros.map(celdasDeCobro),
        filaDeTotal(COLUMNAS_DE_COBRO.length, [respuesta.totales.total]),
      ),
    ],
  };
  const porDia: HojaDeReporte = {
    nombre: 'Por día',
    tablas: [
      tabla(
        null,
        [col('Fecha', 'fecha', 14), ...COLUMNAS_DE_MONTOS],
        respuesta.porDia.map((fila) => [fila.fecha, ...celdasDeMontos(fila)]),
        ['Total', ...celdasDeMontos(respuesta.totales)],
      ),
    ],
  };
  return documento('Ingresos diarios', respuesta, contexto, [cobros, porDia]);
}

// ---------------------------------------------------------------------------------------------------------------------
// R3 · Cierres de caja
// ---------------------------------------------------------------------------------------------------------------------

const COLUMNAS_DE_CAJA: readonly ColumnaDeReporte[] = [
  col('Fecha', 'fecha', 12),
  col('Persona', 'texto', 24),
  col('Estado', 'texto', 10),
  col('Abierta a las', 'texto', 10),
  col('Monto inicial', 'monto', 14),
  col('Ingresos en efectivo', 'monto', 14),
  col('Ingresos por Yape', 'monto', 14),
  col('Ingresos por transferencia', 'monto', 16),
  col('Egresos', 'monto', 14),
  col('Esperado en efectivo', 'monto', 14),
  col('Esperado en Yape', 'monto', 14),
  col('Esperado en transferencia', 'monto', 16),
  col('Declarado', 'monto', 14),
  col('Diferencia', 'montoConSigno', 14),
  col('Resultado', 'texto', 12),
  col('Cerrada por', 'texto', 24),
  col('Cerrada el', 'fechaHora', 18),
  col('Cierre tardío', 'texto', 10),
  col('Observación', 'texto', 30),
];

function celdasDeCaja(caja: CajaDeReporte): CeldaDeReporte[] {
  const cierre = caja.cierre;
  return [
    caja.fecha,
    `${caja.persona.nombres} ${caja.persona.apellidos}`,
    NOMBRE_DE_ESTADO_DE_CAJA[caja.estado],
    fechaYHoraEnLima(caja.abiertaEn).split(' ')[1] ?? null,
    caja.montoInicial,
    caja.ingresos.efectivo,
    caja.ingresos.yape,
    caja.ingresos.transferencia,
    caja.egresos,
    caja.esperado.efectivo,
    caja.esperado.yape,
    caja.esperado.transferencia,
    cierre?.montoDeclarado ?? null,
    cierre?.diferencia ?? null,
    cierre === null ? null : NOMBRE_DE_RESULTADO[cierre.resultado],
    cierre === null ? null : `${cierre.cerradoPor.nombres} ${cierre.cerradoPor.apellidos}`,
    cierre === null ? null : fechaYHoraEnLima(cierre.cerradoEn),
    cierre === null ? null : cierre.tardio ? 'Sí' : 'No',
    cierre?.observacion ?? null,
  ];
}

export function documentoDeCierresDeCaja(
  respuesta: RespuestaCierresCaja,
  contexto: ContextoDeDocumento,
): DocumentoDeReporte {
  const { totales } = respuesta;
  const total: CeldaDeReporte[] = [
    'Total',
    null,
    null,
    null,
    totales.montoInicial,
    totales.ingresos.efectivo,
    totales.ingresos.yape,
    totales.ingresos.transferencia,
    totales.egresos,
    totales.esperado.efectivo,
    totales.esperado.yape,
    totales.esperado.transferencia,
    totales.declarado,
    totales.diferencia,
    null,
    null,
    null,
    null,
    null,
  ];
  const cajas: HojaDeReporte = {
    nombre: 'Cajas',
    tablas: [tabla(null, COLUMNAS_DE_CAJA, respuesta.cajas.map(celdasDeCaja), total)],
  };
  return documento('Cierres de caja', respuesta, contexto, [cajas]);
}

/** El documento de cualquier lectura de la 033a. */
export function documentoDeLectura(
  lectura: LecturaDeReporte,
  contexto: Omit<ContextoDeDocumento, 'etiquetas'>,
): DocumentoDeReporte {
  const completo = { ...contexto, etiquetas: lectura.etiquetas };
  switch (lectura.reporte) {
    case 'INGRESOS':
      return documentoDeIngresos(lectura.respuesta, completo);
    case 'INGRESOS_DIARIOS':
      return documentoDeIngresosDiarios(lectura.respuesta, completo);
    case 'CIERRES_CAJA':
      return documentoDeCierresDeCaja(lectura.respuesta, completo);
  }
}
