import { mesDeTexto, primerDiaDelMes, textoDelMes, ultimoDiaDelMes } from '../../mensualidades/dominio/ventana';

/**
 * Vigencia de las clases (spec 031a, D-40): una clase se dicta desde un mes y hasta un mes. Dominio puro, sin base de datos ni Nest, y la
 * **única** definición de «clase vigente en el mes X» (DT-6 del plan): `claseVigenteEnMesSql` (`../vigencia.ts`) la repite en SQL y las pruebas
 * recorren los mismos casos con las dos.
 *
 * Hay dos formas de escribir la vigencia, y no se mezclan:
 * - **en fechas** (`VigenciaEnFechas`), como la guarda la base: `vigencia_inicio` es el día 1 de un mes y `vigencia_fin` el último día de un mes,
 *   `AAAA-MM-DD`, o `null` (sin inicio, sin fin);
 * - **en meses** (`VigenciaEnMeses`), como la usa la API: `AAAA-MM` o `null`.
 *
 * La vigencia es por mes: «el mes X» es el mes de calendario de Lima (quien llama lo calcula con `anioYMesEnLima` o `fechaEnLima`), así que ni la
 * zona del servidor ni la hora del día intervienen aquí.
 */

export interface MesDeVigencia {
  readonly anio: number;
  readonly mes: number;
}

/** La vigencia como la guarda la base: fechas `AAAA-MM-DD` (el día 1 del mes de inicio y el último día del mes de fin) o `null`. */
export interface VigenciaEnFechas {
  readonly vigenciaInicio: string | null;
  readonly vigenciaFin: string | null;
}

/** La vigencia como la usa la API: meses `AAAA-MM` o `null`. */
export interface VigenciaEnMeses {
  readonly vigenciaInicio: string | null;
  readonly vigenciaFin: string | null;
}

export interface ClaseConVigencia extends VigenciaEnFechas {
  readonly activo: boolean;
}

/** ¿La vigencia cubre el mes? Solo las fechas: una vigencia sin inicio ni fin cubre todos los meses. */
export function vigenciaCubreElMes(vigencia: VigenciaEnFechas, mes: MesDeVigencia): boolean {
  const dia1 = primerDiaDelMes(mes);
  // Las fechas `AAAA-MM-DD` se comparan como texto: el orden alfabético es el cronológico.
  if (vigencia.vigenciaInicio !== null && vigencia.vigenciaInicio > dia1) return false;
  if (vigencia.vigenciaFin !== null && vigencia.vigenciaFin < dia1) return false;
  return true;
}

/**
 * Una clase vigente en el mes X (spec 031a, definición): activa, con `vigencia_inicio` nula o ≤ el día 1 de X, y con `vigencia_fin` nula o ≥ el
 * día 1 de X (criterio 2).
 */
export function claseVigenteEnMes(clase: ClaseConVigencia, mes: MesDeVigencia): boolean {
  return clase.activo && vigenciaCubreElMes(clase, mes);
}

/** El día 1 del mes de inicio (`AAAA-MM` → `AAAA-MM-01`), o `null`. */
export function fechaDeInicioDeVigencia(mes: string | null): string | null {
  return mes === null ? null : primerDiaDelMes(mesDeTexto(mes));
}

/** El último día del mes de fin (`AAAA-MM` → `AAAA-MM-DD`), o `null`. */
export function fechaDeFinDeVigencia(mes: string | null): string | null {
  return mes === null ? null : ultimoDiaDelMes(mesDeTexto(mes));
}

/** El mes de una fecha de vigencia (`AAAA-MM-DD` → `AAAA-MM`), o `null`. */
export function mesDeFechaDeVigencia(fecha: string | null): string | null {
  return fecha === null ? null : textoDelMes(mesDeTexto(fecha.slice(0, 7)));
}

export function vigenciaEnMeses(vigencia: VigenciaEnFechas): VigenciaEnMeses {
  return {
    vigenciaInicio: mesDeFechaDeVigencia(vigencia.vigenciaInicio),
    vigenciaFin: mesDeFechaDeVigencia(vigencia.vigenciaFin),
  };
}

export function vigenciaEnFechas(vigencia: VigenciaEnMeses): VigenciaEnFechas {
  return {
    vigenciaInicio: fechaDeInicioDeVigencia(vigencia.vigenciaInicio),
    vigenciaFin: fechaDeFinDeVigencia(vigencia.vigenciaFin),
  };
}

export type CampoDeVigencia = 'vigenciaInicio' | 'vigenciaFin';
const CAMPOS_DE_VIGENCIA: readonly CampoDeVigencia[] = ['vigenciaInicio', 'vigenciaFin'];

export interface CambiosDeVigencia {
  /** Los campos cuyo valor cambia, en el orden de la auditoría. */
  campos: CampoDeVigencia[];
  /** Solo los campos que cambian, con los meses `AAAA-MM`: es lo que se guarda en la auditoría. */
  antes: Record<string, unknown>;
  despues: Record<string, unknown>;
  /** La vigencia como quedaría (lo guardado más los cambios). */
  resultante: VigenciaEnMeses;
  /**
   * El campo que tiene el error si el fin queda antes del inicio (criterio 4): `vigenciaFin` si vienen los dos o solo el fin, y `vigenciaInicio` si
   * solo viene el inicio; `null` si la vigencia resultante es válida.
   */
  invertida: CampoDeVigencia | null;
}

/**
 * Qué cambia al aplicar `pedido` sobre `guardada` (criterio 4): solo los campos enviados cuyo valor es distinto del guardado (`null` quita la
 * vigencia). Sin cambios, `campos` queda vacío.
 */
export function cambiosDeVigencia(
  guardada: VigenciaEnMeses,
  pedido: { vigenciaInicio?: string | null | undefined; vigenciaFin?: string | null | undefined },
): CambiosDeVigencia {
  const resultante: VigenciaEnMeses = {
    vigenciaInicio: pedido.vigenciaInicio === undefined ? guardada.vigenciaInicio : pedido.vigenciaInicio,
    vigenciaFin: pedido.vigenciaFin === undefined ? guardada.vigenciaFin : pedido.vigenciaFin,
  };
  const campos: CampoDeVigencia[] = [];
  const antes: Record<string, unknown> = {};
  const despues: Record<string, unknown> = {};
  for (const campo of CAMPOS_DE_VIGENCIA) {
    if (resultante[campo] === guardada[campo]) continue;
    campos.push(campo);
    antes[campo] = guardada[campo];
    despues[campo] = resultante[campo];
  }
  const { vigenciaInicio, vigenciaFin } = resultante;
  const invertida = vigenciaInicio !== null && vigenciaFin !== null && vigenciaFin < vigenciaInicio;
  const campoConError: CampoDeVigencia | null = !invertida
    ? null
    : pedido.vigenciaFin !== undefined
      ? 'vigenciaFin'
      : 'vigenciaInicio';
  return { campos, antes, despues, resultante, invertida: campoConError };
}

/**
 * De los meses `AAAA-MM` dados, los que quedan fuera de la vigencia (criterio 4), en el mismo orden. Con `meses` los de la ocupación de la clase,
 * es lo que dice el 409 `VIGENCIA_CON_INSCRITOS`.
 */
export function mesesFueraDeVigencia(meses: readonly string[], vigencia: VigenciaEnMeses): string[] {
  const { vigenciaInicio, vigenciaFin } = vigencia;
  return meses.filter(
    (mes) => (vigenciaInicio !== null && mes < vigenciaInicio) || (vigenciaFin !== null && mes > vigenciaFin),
  );
}
