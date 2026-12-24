// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 039a (spec 039-cobro, criterio 13; D-43 puntos 11 y 13, aprobada por Bryan el 23/12/2026): R1 cambia el bloque `descuentos` por `ajustes`.
// Actualizada por la 040 (spec 040-cierre-caja, criterios 5, 18 y 20): R3 suma los declarados y las diferencias de Yape y transferencia, la total y quién recibió; el resultado es el de los tres métodos
// (con `MIXTO`), los totales cuentan las cajas que no cuadran y el Excel suma la hoja «Cierres».
import type ExcelJS from 'exceljs';
import { expect } from 'vitest';
import { centimos, montoTexto, type Objeto } from './caja';
import type { EscenarioPagos } from './escenario-pagos';
import {
  CLAVES_DE_CAJA_R3,
  CLAVES_DE_CIERRE_R3,
  CLAVES_DE_COBRO,
  CLAVES_DE_MONTOS,
  CLAVES_DE_TOTALES_R3,
  CLAVES_R1,
  CLAVES_R2,
  CLAVES_R3,
  CONCEPTOS_DE_INGRESO,
  type CajaModelo,
  cajasVisibles,
  claves,
  cobrosOrdenados,
  contieneNumeros,
  diasDe,
  type FiltroDeModelo,
  type FilaLeida,
  fechasDeLaFila,
  filaDeTotal,
  filasDe,
  filasDeDatos,
  hojaDe,
  montosDeLaFila,
  numeroDe,
  ordenados,
  textoDeLaFila,
  horaDeLima,
  egresosDe,
  ingresosDe,
  montoDeEgreso,
  montosDe,
  montosDeCaja,
  type MontosDeModelo,
  type MovimientoModelo,
  movimientosVisibles,
  NOMBRE_DEL_REPORTE,
  type SembradoDeAcademia,
  sumarTextos,
  totalesDeAjustes,
} from './reportes';
import { periodoDe } from './periodo';

/**
 * Las comprobaciones de la forma y de las cifras de R1, R2 y R3 contra el modelo de referencia (`reportes.ts`): lo que recibe cada lector, calculado aparte en
 * céntimos enteros a partir de lo sembrado. Solo usan el contrato de la sección «Contrato» de `spec.md`.
 *
 * En el sembrado, todo cobro con el monto ajustado usa la matrícula de apoyo de las utilidades de la 007 (precio S/ 120.00), así que su monto calculado es S/ 120.00.
 */

export type PersonasPorId = Readonly<Record<string, { nombres: string; apellidos: string }>>;
export type Alcance = 'TODO' | 'SU_CAJA';

/** Los nombres y apellidos de las personas del escenario que abren y cierran cajas, por id. */
export function personasDeEscenario(e: EscenarioPagos): PersonasPorId {
  return Object.fromEntries(
    [e.adminA, e.adminA2, e.secretariaA, e.secretariaA2, e.adminB, e.secretariaB].map((u) => [
      u.id,
      { nombres: u.nombres, apellidos: u.apellidos },
    ]),
  );
}

/** Las claves de una fila de montos más las que se indiquen, ordenadas. */
const clavesDeMontosMas = (...otras: string[]): string[] => [...CLAVES_DE_MONTOS, ...otras].sort();

export function comprobarMontos(json: unknown, esperado: MontosDeModelo, contexto: string): void {
  const fila = json as Objeto;
  expect(
    {
      efectivo: fila['efectivo'],
      yape: fila['yape'],
      transferencia: fila['transferencia'],
      total: fila['total'],
      cantidad: fila['cantidad'],
    },
    contexto,
  ).toEqual(esperado);
}

const CERO: MontosDeModelo = { efectivo: '0.00', yape: '0.00', transferencia: '0.00', total: '0.00', cantidad: 0 };

/** Las semanas de lunes a domingo recortadas al rango: `[desde, hasta][]`. */
export function semanasDe(desde: string, hasta: string): [string, string][] {
  const semanas: [string, string][] = [];
  for (const dia of diasDe(desde, hasta)) {
    const diaDeSemana = new Date(`${dia}T00:00:00Z`).getUTCDay();
    const ultima = semanas[semanas.length - 1];
    if (ultima && diaDeSemana !== 1) ultima[1] = dia;
    else semanas.push([dia, dia]);
  }
  return semanas;
}

/** Los meses calendario recortados al rango: `[mes, desde, hasta][]`. */
export function mesesDe(desde: string, hasta: string): [string, string, string][] {
  const meses: [string, string, string][] = [];
  for (const dia of diasDe(desde, hasta)) {
    const mes = dia.slice(0, 7);
    const ultimo = meses[meses.length - 1];
    if (ultimo && ultimo[0] === mes) ultimo[2] = dia;
    else meses.push([mes, dia, dia]);
  }
  return meses;
}

const enRango = (movimientos: readonly MovimientoModelo[], desde: string, hasta: string) =>
  movimientos.filter((m) => m.fecha >= desde && m.fecha <= hasta);

/** La cabecera común de toda respuesta (criterio 15). */
export function comprobarCabecera(
  cuerpo: Objeto,
  reporte: keyof typeof NOMBRE_DEL_REPORTE,
  f: FiltroDeModelo,
  alcance: Alcance,
): void {
  expect(cuerpo['reporte']).toBe(NOMBRE_DEL_REPORTE[reporte]);
  expect(cuerpo['desde']).toBe(f.desde);
  expect(cuerpo['hasta']).toBe(f.hasta);
  expect(cuerpo['alcance']).toBe(alcance);
  expect(typeof cuerpo['generadoEn']).toBe('string');
}

// ---------------------------------------------------------------------------------------------------------------------
// R1
// ---------------------------------------------------------------------------------------------------------------------

/** R1 contra el modelo: forma exacta, totales por método y concepto, días, semanas, meses, ajustes, egresos y neto. */
export function comprobarR1(cuerpo: Objeto, a: SembradoDeAcademia, f: FiltroDeModelo, alcance: Alcance): void {
  expect(claves(cuerpo)).toEqual(CLAVES_R1);
  comprobarCabecera(cuerpo, 'ingresos', f, alcance);
  const movimientos = movimientosVisibles(a, f);
  const ingresos = ingresosDe(movimientos);
  const egresos = egresosDe(movimientos);

  const bloqueDeIngresos = cuerpo['ingresos'] as Objeto;
  expect(claves(bloqueDeIngresos)).toEqual(['porConcepto', 'total']);
  expect(claves(bloqueDeIngresos['total'])).toEqual(clavesDeMontosMas());
  comprobarMontos(bloqueDeIngresos['total'], montosDe(ingresos), 'ingresos.total');
  const porConcepto = bloqueDeIngresos['porConcepto'] as Objeto[];
  expect(
    porConcepto.map((fila) => fila['concepto']),
    'los cuatro conceptos de ingreso, siempre y en ese orden',
  ).toEqual([...CONCEPTOS_DE_INGRESO]);
  for (const fila of porConcepto) {
    expect(claves(fila)).toEqual(clavesDeMontosMas('concepto'));
    comprobarMontos(
      fila,
      montosDe(ingresos.filter((m) => m.concepto === fila['concepto'])),
      `ingresos.porConcepto ${String(fila['concepto'])}`,
    );
  }

  const porDia = cuerpo['porDia'] as Objeto[];
  expect(
    porDia.map((fila) => fila['fecha']),
    'una fila por cada día del rango, también los días en cero',
  ).toEqual(diasDe(f.desde, f.hasta));
  for (const fila of porDia) {
    expect(claves(fila)).toEqual(clavesDeMontosMas('fecha'));
    comprobarMontos(
      fila,
      montosDe(ingresos.filter((m) => m.fecha === fila['fecha'])),
      `porDia ${String(fila['fecha'])}`,
    );
  }

  const porSemana = cuerpo['porSemana'] as Objeto[];
  expect(porSemana.map((fila) => [fila['desde'], fila['hasta']])).toEqual(semanasDe(f.desde, f.hasta));
  for (const fila of porSemana) {
    expect(claves(fila)).toEqual(clavesDeMontosMas('desde', 'hasta'));
    comprobarMontos(
      fila,
      montosDe(enRango(ingresos, String(fila['desde']), String(fila['hasta']))),
      `porSemana ${String(fila['desde'])}`,
    );
  }
  const porMes = cuerpo['porMes'] as Objeto[];
  expect(porMes.map((fila) => [fila['mes'], fila['desde'], fila['hasta']])).toEqual(mesesDe(f.desde, f.hasta));
  for (const fila of porMes) {
    expect(claves(fila)).toEqual(clavesDeMontosMas('desde', 'hasta', 'mes'));
    comprobarMontos(
      fila,
      montosDe(enRango(ingresos, String(fila['desde']), String(fila['hasta']))),
      `porMes ${String(fila['mes'])}`,
    );
  }
  for (const [nombre, filas] of [
    ['días', porDia],
    ['semanas', porSemana],
    ['meses', porMes],
  ] as const) {
    comprobarMontos(
      {
        efectivo: sumarTextos(...filas.map((fila) => String(fila['efectivo']))),
        yape: sumarTextos(...filas.map((fila) => String(fila['yape']))),
        transferencia: sumarTextos(...filas.map((fila) => String(fila['transferencia']))),
        total: sumarTextos(...filas.map((fila) => String(fila['total']))),
        cantidad: filas.reduce((suma, fila) => suma + Number(fila['cantidad']), 0),
      },
      montosDe(ingresos),
      `la suma de las ${nombre} es el total`,
    );
  }

  expect(cuerpo['ajustes'], 'los totales de los ajustes de monto (039, criterio 13)').toEqual(
    totalesDeAjustes(ingresos),
  );

  const bloqueDeEgresos = cuerpo['egresos'] as Objeto;
  expect(claves(bloqueDeEgresos)).toEqual(['porConcepto', 'total']);
  expect(bloqueDeEgresos['total']).toBe(montosDe(egresos).total);
  const conceptosDeEgreso = new Map<string, { monto: string; cantidad: number }>();
  for (const fila of bloqueDeEgresos['porConcepto'] as Objeto[]) {
    expect(claves(fila)).toEqual(['cantidad', 'concepto', 'monto']);
    if (centimos(String(fila['monto'])) !== 0n || Number(fila['cantidad']) !== 0)
      conceptosDeEgreso.set(String(fila['concepto']), {
        monto: String(fila['monto']),
        cantidad: Number(fila['cantidad']),
      });
  }
  const esperadosDeEgreso = new Map<string, { monto: string; cantidad: number }>();
  for (const concepto of ['EGRESO_MENOR', 'PAGO_ENTRENADOR', 'AJUSTE']) {
    const deConcepto = egresos.filter((m) => m.concepto === concepto);
    if (deConcepto.length > 0)
      esperadosDeEgreso.set(concepto, { monto: montosDe(deConcepto).total, cantidad: deConcepto.length });
  }
  expect(Object.fromEntries(conceptosDeEgreso), 'egresos.porConcepto').toEqual(Object.fromEntries(esperadosDeEgreso));
  expect(cuerpo['neto']).toBe(montoTexto(centimos(montosDe(ingresos).total) - centimos(montosDe(egresos).total)));
}

// ---------------------------------------------------------------------------------------------------------------------
// R2
// ---------------------------------------------------------------------------------------------------------------------

/** R2 contra el modelo: los cobros uno por uno y en su orden, los totales por día y el total del rango. */
export function comprobarR2(
  cuerpo: Objeto,
  a: SembradoDeAcademia,
  f: FiltroDeModelo,
  alcance: Alcance,
  personas: PersonasPorId,
): void {
  expect(claves(cuerpo)).toEqual(CLAVES_R2);
  comprobarCabecera(cuerpo, 'ingresos-diarios', f, alcance);
  const movimientos = movimientosVisibles(a, f);
  const esperados = cobrosOrdenados(movimientos);
  const cobros = cuerpo['cobros'] as Objeto[];
  expect(cobros).toHaveLength(esperados.length);
  for (const [i, esperado] of esperados.entries()) {
    const cobro = cobros[i] as Objeto;
    const contexto = `cobro ${i + 1} (${esperado.monto} ${esperado.metodo} ${esperado.concepto})`;
    expect(claves(cobro), contexto).toEqual(CLAVES_DE_COBRO);
    expect(cobro['fecha'], contexto).toBe(esperado.fecha);
    expect(cobro['hora'], contexto).toBe(horaDeLima(esperado.instante));
    expect(cobro['persona'], contexto).toEqual(personas[esperado.abiertaPor]);
    expect(cobro['concepto'], contexto).toBe(esperado.concepto);
    expect(cobro['metodo'], contexto).toBe(esperado.metodo);
    expect(cobro['monto'], contexto).toBe(esperado.monto);
    expect(cobro['alumno'], contexto).toEqual(esperado.alumno);
    expect(cobro['detalle'], contexto).toBe(esperado.motivo);
    if (esperado.metodo === 'EFECTIVO') expect(cobro['numeroOperacion'], contexto).toBeNull();
    else expect(typeof cobro['numeroOperacion'], contexto).toBe('string');
    if (esperado.concepto === 'AJUSTE') {
      expect(cobro['plan'], contexto).toBeNull();
      expect(cobro['periodo'], contexto).toBeNull();
    } else if (esperado.concepto !== 'CLASE_PARTICULAR') {
      expect(typeof cobro['plan'], contexto).toBe('string');
      expect(cobro['periodo'], contexto).toEqual(periodoDe('2026-11'));
    }
  }
  const ingresos = ingresosDe(movimientos);
  const porDia = cuerpo['porDia'] as Objeto[];
  expect(porDia.map((fila) => fila['fecha'])).toEqual(diasDe(f.desde, f.hasta));
  for (const fila of porDia) {
    expect(claves(fila)).toEqual(clavesDeMontosMas('fecha'));
    comprobarMontos(
      fila,
      montosDe(ingresos.filter((m) => m.fecha === fila['fecha'])),
      `porDia ${String(fila['fecha'])}`,
    );
  }
  expect(claves(cuerpo['totales'])).toEqual(clavesDeMontosMas());
  comprobarMontos(cuerpo['totales'], montosDe(ingresos), 'totales');
}

// ---------------------------------------------------------------------------------------------------------------------
// R3
// ---------------------------------------------------------------------------------------------------------------------

const tresMetodos = (valor: unknown): { efectivo: unknown; yape: unknown; transferencia: unknown } => {
  const objeto = valor as Objeto;
  return { efectivo: objeto['efectivo'], yape: objeto['yape'], transferencia: objeto['transferencia'] };
};

/** El resultado por las diferencias de los tres métodos (spec 040, «Definiciones»): la diferencia total no decide. */
export function resultadoDe(...diferencias: string[]): 'CUADRA' | 'SOBRANTE' | 'FALTANTE' | 'MIXTO' {
  const sobra = diferencias.some((diferencia) => centimos(diferencia) > 0n);
  const falta = diferencias.some((diferencia) => centimos(diferencia) < 0n);
  return sobra && falta ? 'MIXTO' : sobra ? 'SOBRANTE' : falta ? 'FALTANTE' : 'CUADRA';
}

/** Las tres diferencias y la total de una caja cerrada del modelo. */
export function diferenciasDe(caja: CajaModelo) {
  const efectivo = caja.diferencia as string;
  const yape = caja.diferenciaYape as string;
  const transferencia = caja.diferenciaTransferencia as string;
  return { efectivo, yape, transferencia, total: sumarTextos('0.00', efectivo, yape, transferencia) };
}

/** Las cajas visibles en el orden de R3: fecha, hora de apertura e id. */
export function cajasEnElOrdenDeR3(a: SembradoDeAcademia, f: FiltroDeModelo): CajaModelo[] {
  return cajasVisibles(a, f).sort(
    (x, y) =>
      x.fecha.localeCompare(y.fecha) || x.abiertaEn.getTime() - y.abiertaEn.getTime() || x.id.localeCompare(y.id),
  );
}

/** R3 contra el modelo: una fila por caja visible con sus montos, su esperado y su cierre vigente, y los totales. */
export function comprobarR3(
  cuerpo: Objeto,
  a: SembradoDeAcademia,
  f: FiltroDeModelo,
  alcance: Alcance,
  personas: PersonasPorId,
): void {
  expect(claves(cuerpo)).toEqual(CLAVES_R3);
  comprobarCabecera(cuerpo, 'cierres-caja', f, alcance);
  const esperadas = cajasEnElOrdenDeR3(a, f);
  const cajas = cuerpo['cajas'] as Objeto[];
  expect(
    cajas.map((caja) => caja['id']),
    'las cajas visibles, ordenadas por fecha, hora de apertura e id',
  ).toEqual(esperadas.map((caja) => caja.id));
  for (const [i, esperada] of esperadas.entries()) {
    const caja = cajas[i] as Objeto;
    const contexto = `caja ${esperada.clave}`;
    const montos = montosDeCaja(esperada, a.movimientos);
    expect(claves(caja), contexto).toEqual([...CLAVES_DE_CAJA_R3].sort());
    expect(caja['fecha'], contexto).toBe(esperada.fecha);
    expect(caja['persona'], contexto).toEqual(personas[esperada.abiertaPor]);
    expect(caja['estado'], contexto).toBe(esperada.estado);
    expect(new Date(String(caja['abiertaEn'])).getTime(), contexto).toBe(esperada.abiertaEn.getTime());
    expect(caja['montoInicial'], contexto).toBe(esperada.montoInicial);
    expect(tresMetodos(caja['ingresos']), contexto).toEqual({
      efectivo: montos.ingresos.efectivo,
      yape: montos.ingresos.yape,
      transferencia: montos.ingresos.transferencia,
    });
    expect(montoDeEgreso(caja['egresos']), contexto).toBe(montos.egresos);
    expect(tresMetodos(caja['esperado']), contexto).toEqual(montos.esperado);
    if (esperada.estado === 'ABIERTA') {
      expect(caja['cierre'], `${contexto}: una caja abierta no tiene cierre`).toBeNull();
    } else {
      const cierre = caja['cierre'] as Objeto;
      expect(claves(cierre), contexto).toEqual([...CLAVES_DE_CIERRE_R3].sort());
      expect(cierre['montoDeclarado'], contexto).toBe(esperada.declarado);
      expect(cierre['diferencia'], contexto).toBe(esperada.diferencia);
      const diferencias = diferenciasDe(esperada);
      expect(cierre['declaradoYape'], contexto).toBe(esperada.declaradoYape);
      expect(cierre['declaradoTransferencia'], contexto).toBe(esperada.declaradoTransferencia);
      expect(cierre['diferenciaYape'], contexto).toBe(diferencias.yape);
      expect(cierre['diferenciaTransferencia'], contexto).toBe(diferencias.transferencia);
      expect(cierre['diferenciaTotal'], contexto).toBe(diferencias.total);
      expect(cierre['recibidoPor'], contexto).toBe(esperada.recibidoPor);
      expect(cierre['resultado'], contexto).toBe(
        resultadoDe(diferencias.efectivo, diferencias.yape, diferencias.transferencia),
      );
      expect(cierre['tardio'], contexto).toBe(false);
      expect(cierre['cerradoPor'], contexto).toEqual(personas[esperada.cerradaPor as string]);
      expect(new Date(String(cierre['cerradoEn'])).getTime(), contexto).toBe((esperada.cerradoEn as Date).getTime());
    }
  }

  const totales = cuerpo['totales'] as Objeto;
  expect(claves(totales)).toEqual([...CLAVES_DE_TOTALES_R3].sort());
  const cerradas = esperadas.filter((caja) => caja.estado === 'CERRADA');
  const delRango = movimientosVisibles(a, f);
  const sumaPorMetodo = (campo: 'efectivo' | 'yape' | 'transferencia') =>
    sumarTextos('0.00', ...esperadas.map((caja) => montosDeCaja(caja, a.movimientos).ingresos[campo]));
  expect(totales['cajas']).toBe(esperadas.length);
  expect(totales['abiertas']).toBe(esperadas.length - cerradas.length);
  expect(totales['cerradas']).toBe(cerradas.length);
  expect(totales['montoInicial']).toBe(sumarTextos('0.00', ...esperadas.map((caja) => caja.montoInicial)));
  expect(tresMetodos(totales['ingresos'])).toEqual({
    efectivo: sumaPorMetodo('efectivo'),
    yape: sumaPorMetodo('yape'),
    transferencia: sumaPorMetodo('transferencia'),
  });
  expect(montoDeEgreso(totales['egresos'])).toBe(montosDe(egresosDe(delRango)).total);
  expect(tresMetodos(totales['esperado'])).toEqual({
    efectivo: sumarTextos('0.00', ...esperadas.map((caja) => montosDeCaja(caja, a.movimientos).esperado.efectivo)),
    yape: sumaPorMetodo('yape'),
    transferencia: sumaPorMetodo('transferencia'),
  });
  expect(totales['declarado']).toBe(sumarTextos('0.00', ...cerradas.map((caja) => caja.declarado as string)));
  expect(totales['diferencia']).toBe(sumarTextos('0.00', ...cerradas.map((caja) => caja.diferencia as string)));
  const sumaDeCerradas = (valor: (caja: CajaModelo) => string) => sumarTextos('0.00', ...cerradas.map(valor));
  expect(totales['declaradoYape']).toBe(sumaDeCerradas((caja) => caja.declaradoYape as string));
  expect(totales['declaradoTransferencia']).toBe(sumaDeCerradas((caja) => caja.declaradoTransferencia as string));
  expect(totales['diferenciaYape']).toBe(sumaDeCerradas((caja) => diferenciasDe(caja).yape));
  expect(totales['diferenciaTransferencia']).toBe(sumaDeCerradas((caja) => diferenciasDe(caja).transferencia));
  expect(totales['diferenciaTotal']).toBe(sumaDeCerradas((caja) => diferenciasDe(caja).total));
  expect(totales['cajasConDiferencia']).toBe(
    cerradas.filter((caja) => {
      const d = diferenciasDe(caja);
      return resultadoDe(d.efectivo, d.yape, d.transferencia) !== 'CUADRA';
    }).length,
  );
}

export { CERO as MONTOS_EN_CERO };

// ---------------------------------------------------------------------------------------------------------------------
// El Excel contra el JSON (criterios 33 y 34)
// ---------------------------------------------------------------------------------------------------------------------

/** El texto sin tildes y en minúsculas: «Inscripción» y `INSCRIPCION` se comparan igual. */
export const sinTildes = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const PALABRAS: Readonly<Record<string, string>> = {
  INSCRIPCION: 'inscripcion',
  MENSUALIDAD: 'mensualidad',
  CLASE_PARTICULAR: 'clase particular',
  AJUSTE: 'ajuste',
  EFECTIVO: 'efectivo',
  YAPE: 'yape',
  TRANSFERENCIA: 'transferencia',
  CUADRA: 'cuadra',
  SOBRANTE: 'sobrante',
  FALTANTE: 'faltante',
  MIXTO: 'sobra y falta',
};

const montosDeJson = (fila: Objeto, campos: readonly string[]): number[] =>
  campos.map((campo) => numeroDe(fila[campo]));
const CAMPOS_DE_MONTOS = ['efectivo', 'yape', 'transferencia', 'total'] as const;

/** Las hojas del libro, por nombre y en orden. */
export function comprobarHojas(libro: ExcelJS.Workbook, nombres: readonly string[]): void {
  expect(libro.worksheets.map((hoja) => hoja.name)).toEqual([...nombres]);
}

/** Ninguna celda de monto es un texto con «S/» (los montos son celdas numéricas, no texto: criterio 33 a). */
export function comprobarQueLosMontosSonNumeros(libro: ExcelJS.Workbook): void {
  for (const hoja of libro.worksheets) {
    for (const fila of filasDe(hoja)) {
      for (const celda of fila.celdas) {
        if (typeof celda.valor === 'string')
          expect(celda.valor, `${hoja.name}: un monto escrito como texto`).not.toMatch(/^\s*-?S\/\s*[\d,.]+\s*$/);
      }
    }
  }
}

function filaConTodo(fila: FilaLeida, textos: readonly (string | undefined)[], contexto: string) {
  const texto = sinTildes(textoDeLaFila(fila));
  for (const parte of textos) {
    if (parte !== undefined) expect(texto, `${contexto}: «${parte}»`).toContain(sinTildes(parte));
  }
}

function sinCodigosCrudos(fila: FilaLeida, contexto: string) {
  for (const celda of fila.celdas) {
    if (typeof celda.valor === 'string')
      expect(celda.valor, `${contexto}: los conceptos y métodos van en palabras`).not.toMatch(
        /^(INSCRIPCION|MENSUALIDAD|CLASE_PARTICULAR|AJUSTE|EFECTIVO|YAPE|TRANSFERENCIA|CUADRA|SOBRANTE|FALTANTE|MIXTO|ABIERTA|CERRADA)$/,
      );
  }
}

/** El Excel de R2 coincide con su JSON: cada cobro y cada total, sin filas de más ni de menos. */
export function comprobarExcelDeR2(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, ['Cobros', 'Por día']);
  comprobarQueLosMontosSonNumeros(libro);
  const cobros = json['cobros'] as Objeto[];
  const hoja = hojaDe(libro, 'Cobros');
  const filas = filasDeDatos(hoja);
  expect(filas, 'una fila por cobro, sin filas de más ni de menos').toHaveLength(cobros.length);
  for (const [i, cobro] of cobros.entries()) {
    const fila = filas[i] as (typeof filas)[number];
    const contexto = `Cobros, fila ${i + 1}`;
    expect(montosDeLaFila(fila), `${contexto}: el monto del cobro`).toEqual([numeroDe(cobro['monto'])]);
    expect(fechasDeLaFila(fila), `${contexto}: la fecha de la caja`).toContain(String(cobro['fecha']));
    const alumno = cobro['alumno'] as Objeto | null;
    const persona = cobro['persona'] as Objeto;
    filaConTodo(
      fila,
      [
        PALABRAS[String(cobro['concepto'])],
        PALABRAS[String(cobro['metodo'])],
        String(persona['nombres']),
        String(persona['apellidos']),
        alumno ? String(alumno['nombres']) : undefined,
        alumno ? String(alumno['apellidos']) : undefined,
        typeof cobro['detalle'] === 'string' ? cobro['detalle'] : undefined,
        typeof cobro['numeroOperacion'] === 'string' ? cobro['numeroOperacion'] : undefined,
      ],
      contexto,
    );
    sinCodigosCrudos(fila, contexto);
  }
  const total = filaDeTotal(hoja);
  expect(total, 'la fila «Total» de Cobros').toBeDefined();
  expect(montosDeLaFila(total as NonNullable<typeof total>), 'el total de Cobros').toEqual([
    numeroDe((json['totales'] as Objeto)['total']),
  ]);

  const porDia = json['porDia'] as Objeto[];
  const filasPorDia = filasDeDatos(hojaDe(libro, 'Por día'), 3);
  expect(filasPorDia, 'Por día: una fila por día del rango').toHaveLength(porDia.length);
  for (const [i, dia] of porDia.entries()) {
    const fila = filasPorDia[i] as (typeof filasPorDia)[number];
    expect(fechasDeLaFila(fila), `Por día ${String(dia['fecha'])}`).toContain(String(dia['fecha']));
    expect(ordenados(montosDeLaFila(fila)), `Por día ${String(dia['fecha'])}`).toEqual(
      ordenados(montosDeJson(dia, CAMPOS_DE_MONTOS)),
    );
  }
}

/**
 * La hoja «Cierres» del Excel de R3 (spec 040, criterio 20): una fila con montos por cada caja cerrada, en el orden del JSON (fecha, persona, los tres declarados, las cuatro diferencias, resultado y
 * recibido por) y la fila «Total». Las cajas abiertas, si aparecen, no llevan montos.
 */
export function comprobarHojaDeCierres(libro: ExcelJS.Workbook, json: Objeto): void {
  const cerradas = (json['cajas'] as Objeto[]).filter((caja) => caja['cierre'] !== null);
  const hoja = hojaDe(libro, 'Cierres');
  const filas = filasDeDatos(hoja);
  expect(filas, 'Cierres: una fila por caja cerrada').toHaveLength(cerradas.length);
  for (const [i, caja] of cerradas.entries()) {
    const fila = filas[i] as (typeof filas)[number];
    const contexto = `Cierres, fila ${i + 1}`;
    const cierre = caja['cierre'] as Objeto;
    expect(ordenados(montosDeLaFila(fila)), `${contexto}: tres declarados y cuatro diferencias`).toEqual(
      ordenados(
        montosDeJson(cierre, [
          'montoDeclarado',
          'declaradoYape',
          'declaradoTransferencia',
          'diferencia',
          'diferenciaYape',
          'diferenciaTransferencia',
          'diferenciaTotal',
        ]),
      ),
    );
    expect(fechasDeLaFila(fila), `${contexto}: la fecha de la caja`).toContain(String(caja['fecha']));
    const persona = caja['persona'] as Objeto;
    filaConTodo(
      fila,
      [
        String(persona['nombres']),
        String(persona['apellidos']),
        PALABRAS[String(cierre['resultado'])],
        String(cierre['recibidoPor']),
      ],
      contexto,
    );
    sinCodigosCrudos(fila, contexto);
  }
  const total = filaDeTotal(hoja);
  expect(total, 'la fila «Total» de Cierres').toBeDefined();
  expect(ordenados(montosDeLaFila(total as NonNullable<typeof total>)), 'el total de Cierres').toEqual(
    ordenados(
      montosDeJson(json['totales'] as Objeto, [
        'declarado',
        'declaradoYape',
        'declaradoTransferencia',
        'diferencia',
        'diferenciaYape',
        'diferenciaTransferencia',
        'diferenciaTotal',
      ]),
    ),
  );
}

/** El Excel de R3 coincide con su JSON: cada caja con sus montos y su cierre, la fila «Total» y la hoja «Cierres». */
export function comprobarExcelDeR3(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, ['Cajas', 'Cierres']);
  comprobarQueLosMontosSonNumeros(libro);
  const cajas = json['cajas'] as Objeto[];
  const hoja = hojaDe(libro, 'Cajas');
  const encabezados = filasDe(hoja).map((fila) => sinTildes(textoDeLaFila(fila)));
  expect(
    encabezados.some((texto) => texto.includes('efectivo contado') && texto.includes('diferencia en efectivo')),
    'los títulos «Efectivo contado» y «Diferencia en efectivo» de la hoja Cajas',
  ).toBe(true);
  const filas = filasDeDatos(hoja);
  expect(filas, 'una fila por caja, sin filas de más ni de menos').toHaveLength(cajas.length);
  for (const [i, caja] of cajas.entries()) {
    const fila = filas[i] as (typeof filas)[number];
    const contexto = `Cajas, fila ${i + 1}`;
    const ingresos = caja['ingresos'] as Objeto;
    const esperado = caja['esperado'] as Objeto;
    const cierre = caja['cierre'] as Objeto | null;
    const montos = [
      numeroDe(caja['montoInicial']),
      numeroDe(ingresos['efectivo']),
      numeroDe(ingresos['yape']),
      numeroDe(ingresos['transferencia']),
      numeroDe(montoDeEgreso(caja['egresos'])),
      numeroDe(esperado['efectivo']),
      numeroDe(esperado['yape']),
      numeroDe(esperado['transferencia']),
      ...(cierre ? [numeroDe(cierre['montoDeclarado']), numeroDe(cierre['diferencia'])] : []),
    ];
    expect(contieneNumeros(montosDeLaFila(fila), montos).falta, `${contexto}: montos que faltan en la fila`).toEqual(
      [],
    );
    expect(fechasDeLaFila(fila), `${contexto}: la fecha de la caja`).toContain(String(caja['fecha']));
    const persona = caja['persona'] as Objeto;
    filaConTodo(
      fila,
      [
        String(persona['nombres']),
        String(persona['apellidos']),
        cierre ? PALABRAS[String(cierre['resultado'])] : 'abierta',
        cierre ? String((cierre['cerradoPor'] as Objeto)['nombres']) : undefined,
      ],
      contexto,
    );
    sinCodigosCrudos(fila, contexto);
  }
  const total = filaDeTotal(hoja);
  expect(total, 'la fila «Total» de Cajas').toBeDefined();
  const totales = json['totales'] as Objeto;
  const ingresos = totales['ingresos'] as Objeto;
  expect(
    contieneNumeros(montosDeLaFila(total as NonNullable<typeof total>), [
      numeroDe(totales['montoInicial']),
      numeroDe(ingresos['efectivo']),
      numeroDe(ingresos['yape']),
      numeroDe(ingresos['transferencia']),
      numeroDe(montoDeEgreso(totales['egresos'])),
      numeroDe(totales['declarado']),
      numeroDe(totales['diferencia']),
    ]).falta,
    'la fila «Total» de Cajas',
  ).toEqual([]);
  comprobarHojaDeCierres(libro, json);
}

/** El Excel de R1 coincide con su JSON: resumen, días, semanas y meses. */
export function comprobarExcelDeR1(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, ['Resumen', 'Por día', 'Por semana', 'Por mes']);
  comprobarQueLosMontosSonNumeros(libro);
  const ingresos = json['ingresos'] as Objeto;
  const ajustes = json['ajustes'] as Objeto;
  const egresos = json['egresos'] as Objeto | null;
  const esperados = [
    ...montosDeJson(ingresos['total'] as Objeto, CAMPOS_DE_MONTOS),
    ...(ingresos['porConcepto'] as Objeto[]).flatMap((fila) => montosDeJson(fila, CAMPOS_DE_MONTOS)),
    numeroDe(ajustes['montoCalculado']),
    numeroDe(ajustes['rebajas']),
    numeroDe(ajustes['recargos']),
    numeroDe(ajustes['montoCobrado']),
    ...(egresos
      ? [numeroDe(egresos['total']), ...(egresos['porConcepto'] as Objeto[]).map((fila) => numeroDe(fila['monto']))]
      : []),
    ...(json['neto'] === null ? [] : [numeroDe(json['neto'])]),
  ];
  const delResumen = filasDe(hojaDe(libro, 'Resumen')).flatMap(montosDeLaFila);
  expect(contieneNumeros(delResumen, esperados).falta, 'Resumen: montos del JSON que faltan en la hoja').toEqual([]);

  for (const [hojaNombre, filasJson, extra] of [
    ['Por día', json['porDia'] as Objeto[], (fila: Objeto) => [String(fila['fecha'])]],
    ['Por semana', json['porSemana'] as Objeto[], (fila: Objeto) => [String(fila['desde']), String(fila['hasta'])]],
    ['Por mes', json['porMes'] as Objeto[], (fila: Objeto) => [String(fila['desde']), String(fila['hasta'])]],
  ] as const) {
    const filas = filasDeDatos(hojaDe(libro, hojaNombre), 3);
    expect(filas, `${hojaNombre}: una fila por cada una del JSON`).toHaveLength(filasJson.length);
    for (const [i, fila] of filasJson.entries()) {
      const leida = filas[i] as (typeof filas)[number];
      expect(ordenados(montosDeLaFila(leida)), `${hojaNombre}, fila ${i + 1}`).toEqual(
        ordenados(montosDeJson(fila, CAMPOS_DE_MONTOS)),
      );
      for (const fecha of extra(fila)) expect(fechasDeLaFila(leida), `${hojaNombre}, fila ${i + 1}`).toContain(fecha);
    }
  }
}

/** El encabezado de cada hoja (criterio 33): academia, periodo, generación y, si es `SU_CAJA`, la persona. */
export function comprobarEncabezado(
  libro: ExcelJS.Workbook,
  esperado: { academia: string; periodo: string; generado: string; solo?: string },
): void {
  for (const hoja of libro.worksheets) {
    const arriba = filasDe(hoja).slice(0, 12).map(textoDeLaFila).join('\n');
    expect(arriba, `${hoja.name}: la academia`).toContain(esperado.academia);
    expect(arriba, `${hoja.name}: el periodo`).toContain(esperado.periodo);
    expect(arriba, `${hoja.name}: quién y cuándo generó`).toContain(esperado.generado);
    if (esperado.solo) expect(arriba, `${hoja.name}: el alcance`).toContain(esperado.solo);
  }
}
