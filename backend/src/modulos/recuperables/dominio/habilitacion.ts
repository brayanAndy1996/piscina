/**
 * Las decisiones de habilitar clases recuperables (spec 018a, criterio 5; HU-35, RN-23, DR-1 a DR-3), sobre datos ya leídos y en este orden: alumno inactivo → sin clases no usadas (`SIN_MATRICULA`,
 * `MES_NO_CERRADO`, `TODAS_USADAS`) → ya habilitadas → cantidad mayor que las no usadas → fecha límite fuera de `[desde, hasta]`. Funciones puras, sin base de datos.
 */

export type MotivoSinClasesNoUsadas = 'SIN_MATRICULA' | 'MES_NO_CERRADO' | 'TODAS_USADAS';

export interface MatriculaDeOrigen {
  readonly id: string;
  readonly estado: 'VIGENTE' | 'FINALIZADA';
  readonly clasesTotales: number;
  readonly clasesUsadas: number;
}

export interface EntradaDeHabilitar {
  readonly alumnoInactivo: boolean;
  /** La matrícula del alumno de M−1 (`VIGENTE` o `FINALIZADA`), o `null` si no tiene. */
  readonly matricula: MatriculaDeOrigen | null;
  /** Ya hay una habilitación `VIGENTE` de esa matrícula. */
  readonly yaHabilitada: boolean;
  readonly cantidad: number;
  readonly fechaLimite: string;
  /** El rango permitido de la fecha límite: hoy de Lima y el último día de M+1. */
  readonly desde: string;
  readonly hasta: string;
}

export type RechazoDeHabilitar =
  | { readonly codigo: 'ALUMNO_INACTIVO' }
  | { readonly codigo: 'SIN_CLASES_NO_USADAS'; readonly motivo: MotivoSinClasesNoUsadas }
  | { readonly codigo: 'YA_HABILITADAS' }
  | { readonly codigo: 'CANTIDAD_MAYOR_QUE_NO_USADAS'; readonly noUsadas: number }
  | { readonly codigo: 'FECHA_LIMITE_NO_PERMITIDA'; readonly desde: string; readonly hasta: string };

export type DecisionDeHabilitar =
  | { readonly tipo: 'HABILITAR'; readonly noUsadas: number }
  | { readonly tipo: 'RECHAZO'; readonly rechazo: RechazoDeHabilitar };

/** Las clases no usadas de una matrícula: `clases_totales − clases_usadas`, nunca negativas. */
export function noUsadasDe(matricula: Pick<MatriculaDeOrigen, 'clasesTotales' | 'clasesUsadas'>): number {
  return Math.max(0, matricula.clasesTotales - matricula.clasesUsadas);
}

export function decidirHabilitacion(entrada: EntradaDeHabilitar): DecisionDeHabilitar {
  const rechazo = (r: RechazoDeHabilitar): DecisionDeHabilitar => ({ tipo: 'RECHAZO', rechazo: r });
  if (entrada.alumnoInactivo) return rechazo({ codigo: 'ALUMNO_INACTIVO' });
  const { matricula } = entrada;
  if (matricula === null) return rechazo({ codigo: 'SIN_CLASES_NO_USADAS', motivo: 'SIN_MATRICULA' });
  if (matricula.estado === 'VIGENTE') return rechazo({ codigo: 'SIN_CLASES_NO_USADAS', motivo: 'MES_NO_CERRADO' });
  const noUsadas = noUsadasDe(matricula);
  if (noUsadas === 0) return rechazo({ codigo: 'SIN_CLASES_NO_USADAS', motivo: 'TODAS_USADAS' });
  if (entrada.yaHabilitada) return rechazo({ codigo: 'YA_HABILITADAS' });
  if (entrada.cantidad > noUsadas) return rechazo({ codigo: 'CANTIDAD_MAYOR_QUE_NO_USADAS', noUsadas });
  if (entrada.fechaLimite < entrada.desde || entrada.fechaLimite > entrada.hasta) {
    return rechazo({ codigo: 'FECHA_LIMITE_NO_PERMITIDA', desde: entrada.desde, hasta: entrada.hasta });
  }
  return { tipo: 'HABILITAR', noUsadas };
}
