import {
  type ActualizarDescuento,
  actualizarDescuentoSchema,
  type CrearDescuento,
  crearDescuentoSchema,
  type Descuento,
  type TipoDescuento,
} from '@aquagestion/contratos';
import { sonMismoMonto } from '../../lib/dinero';
import { hoyEnLima } from '../../lib/fechas';
import { numeroODeTexto } from '../../lib/numeros';

/**
 * Los campos del formulario de un código de descuento (HU-10, RN-12): los números y el valor son el texto de la entrada y nunca
 * pasan por `number` (el valor es dinero o un porcentaje); los esquemas compartidos de la API los validan antes de enviar.
 */
export interface CamposDescuento {
  codigo: string;
  descripcion: string;
  tipo: TipoDescuento;
  valor: string;
  /** `AAAA-MM-DD` o vacío. */
  fechaInicio: string;
  fechaFin: string;
  usosMaximos: string;
  /** Vacío: sin límite por alumno. */
  usosPorAlumno: string;
  /** `true`: el código vale para todos los planes (`planIds: null`). */
  todosLosPlanes: boolean;
  planIds: string[];
  activo: boolean;
}

export type CampoDescuento = keyof CamposDescuento;

export const CAMPOS_DESCUENTO: readonly CampoDescuento[] = [
  'codigo',
  'descripcion',
  'tipo',
  'valor',
  'fechaInicio',
  'fechaFin',
  'usosMaximos',
  'usosPorAlumno',
  'todosLosPlanes',
  'planIds',
  'activo',
];

export function esCampoDescuento(nombre: unknown): nombre is CampoDescuento {
  return CAMPOS_DESCUENTO.some((campo) => campo === nombre);
}

/** Los campos de un código nuevo: porcentaje, vigente desde hoy (Lima), para todos los planes. */
export function camposDeDescuentoNuevo(): CamposDescuento {
  return {
    codigo: '',
    descripcion: '',
    tipo: 'PORCENTAJE',
    valor: '',
    fechaInicio: hoyEnLima(),
    fechaFin: '',
    usosMaximos: '',
    usosPorAlumno: '',
    todosLosPlanes: true,
    planIds: [],
    activo: true,
  };
}

/** El valor como lo escribe la persona: un porcentaje sin decimales (`"10"`), un monto con sus dos (`"20.00"`). */
export function valorParaEscribir(tipo: TipoDescuento, valor: string): string {
  return tipo === 'PORCENTAJE' ? valor.replace(/\.0+$/, '') : valor;
}

/** Los campos del formulario con los valores de un código. */
export function aCamposDescuento(descuento: Descuento): CamposDescuento {
  return {
    codigo: descuento.codigo,
    descripcion: descuento.descripcion ?? '',
    tipo: descuento.tipo,
    valor: valorParaEscribir(descuento.tipo, descuento.valor),
    fechaInicio: descuento.fechaInicio,
    fechaFin: descuento.fechaFin,
    usosMaximos: String(descuento.usosMaximos),
    usosPorAlumno: descuento.usosPorAlumno === null ? '' : String(descuento.usosPorAlumno),
    todosLosPlanes: descuento.planes === null,
    planIds: descuento.planes?.map((plan) => plan.id) ?? [],
    activo: descuento.activo,
  };
}

/** El valor tal como lo pide la API: sin espacios y, en un porcentaje, sin los ceros decimales (`"10.00"` es `"10"`). */
function valorParaEnviar(campos: Pick<CamposDescuento, 'tipo' | 'valor'>): string {
  return valorParaEscribir(campos.tipo, campos.valor.trim());
}

function mismosIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

function mismoValor(tipo: TipoDescuento, a: string, b: string): boolean {
  return tipo === 'MONTO_FIJO' ? sonMismoMonto(a, b) : a === b;
}

/** Los ids de los planes elegidos, o `null` para todos. */
function planesParaEnviar(campos: CamposDescuento): string[] | null {
  return campos.todosLosPlanes ? null : [...campos.planIds];
}

/**
 * Los campos que el formulario cambió frente al código (un `PATCH`), con el valor como lo pide la API. Cambiar el tipo manda también el
 * valor (DT-29). Vaciar la descripción manda `null` (DT-34); vaciar «Usos por alumno» manda `null` (sin límite).
 */
export function cambiosDeDescuento(campos: CamposDescuento, base: Descuento): Record<string, unknown> {
  const cambios: Record<string, unknown> = {};
  const descripcion = campos.descripcion.trim();
  if (descripcion === '') {
    if (base.descripcion !== null) cambios['descripcion'] = null;
  } else if (descripcion !== base.descripcion) {
    cambios['descripcion'] = descripcion;
  }
  const valor = valorParaEnviar(campos);
  const tipoCambio = campos.tipo !== base.tipo;
  if (tipoCambio) cambios['tipo'] = campos.tipo;
  if (tipoCambio || !mismoValor(campos.tipo, valor, valorParaEscribir(base.tipo, base.valor))) cambios['valor'] = valor;
  const inicio = campos.fechaInicio.trim();
  if (inicio !== base.fechaInicio) cambios['fechaInicio'] = inicio;
  const fin = campos.fechaFin.trim();
  if (fin !== base.fechaFin) cambios['fechaFin'] = fin;
  const usosMaximos = numeroODeTexto(campos.usosMaximos);
  if (usosMaximos !== base.usosMaximos) cambios['usosMaximos'] = usosMaximos;
  const usosPorAlumno = campos.usosPorAlumno.trim() === '' ? null : numeroODeTexto(campos.usosPorAlumno);
  if (usosPorAlumno !== base.usosPorAlumno) cambios['usosPorAlumno'] = usosPorAlumno;
  const planes = planesParaEnviar(campos);
  const planesBase = base.planes?.map((plan) => plan.id) ?? null;
  const igualesLosPlanes =
    planes === null || planesBase === null ? planes === planesBase : mismosIds(planes, planesBase);
  if (!igualesLosPlanes) cambios['planIds'] = planes;
  if (campos.activo !== base.activo) cambios['activo'] = campos.activo;
  return cambios;
}

/** El cuerpo de `POST /api/descuentos` con los campos del formulario. `usosPorAlumno` y `planIds` van siempre, con `null` si no hay límite (DT-38). */
function pedidoDeCreacion(campos: CamposDescuento): Record<string, unknown> {
  const pedido: Record<string, unknown> = {
    codigo: campos.codigo,
    tipo: campos.tipo,
    valor: valorParaEnviar(campos),
    fechaInicio: campos.fechaInicio.trim(),
    fechaFin: campos.fechaFin.trim(),
    usosMaximos: numeroODeTexto(campos.usosMaximos),
    usosPorAlumno: campos.usosPorAlumno.trim() === '' ? null : numeroODeTexto(campos.usosPorAlumno),
    planIds: planesParaEnviar(campos),
    activo: campos.activo,
  };
  if (campos.descripcion.trim() !== '') pedido['descripcion'] = campos.descripcion.trim();
  return pedido;
}

export type ErroresDescuento = Partial<Record<CampoDescuento, string>>;

function erroresDe(problemas: readonly { path: readonly PropertyKey[]; message: string }[]): ErroresDescuento {
  const errores: ErroresDescuento = {};
  for (const problema of problemas) {
    const campo = problema.path[0];
    // Un solo mensaje por campo: el primero es el más claro.
    if (esCampoDescuento(campo) && errores[campo] === undefined) errores[campo] = problema.message;
  }
  return errores;
}

/** Lo que el esquema compartido no puede decir bien: un campo vacío o los planes sin elegir tienen un mensaje claro. */
function camposSinLlenar(campos: CamposDescuento, errores: ErroresDescuento, conCodigo: boolean): ErroresDescuento {
  if (conCodigo && campos.codigo.trim() === '') errores.codigo = 'Escribe el código.';
  if (campos.valor.trim() === '') {
    errores.valor = campos.tipo === 'PORCENTAJE' ? 'Escribe el porcentaje.' : 'Escribe el monto en soles.';
  }
  if (campos.fechaInicio.trim() === '') errores.fechaInicio = 'Elige la fecha en que empieza.';
  if (campos.fechaFin.trim() === '') errores.fechaFin = 'Elige la fecha en que termina.';
  if (campos.usosMaximos.trim() === '') errores.usosMaximos = 'Indica cuántas veces se puede usar.';
  if (!campos.todosLosPlanes && campos.planIds.length === 0) {
    errores.planIds = 'Elige al menos un plan, o marca «Todos los planes».';
  }
  return errores;
}

export type ResultadoValidacion<T> = { correcto: true; datos: T } | { correcto: false; errores: ErroresDescuento };

/** Valida un código nuevo con el esquema compartido de la API, antes de enviar. */
export function validarDescuentoNuevo(campos: CamposDescuento): ResultadoValidacion<CrearDescuento> {
  const resultado = crearDescuentoSchema.safeParse(pedidoDeCreacion(campos));
  const errores = camposSinLlenar(campos, resultado.success ? {} : erroresDe(resultado.error.issues), true);
  if (Object.keys(errores).length > 0 || !resultado.success) return { correcto: false, errores };
  return { correcto: true, datos: resultado.data };
}

/**
 * Valida los cambios de un código con el esquema compartido. Las reglas que cruzan lo guardado (el valor contra el tipo, las fechas)
 * las completa aquí con los campos del formulario, como hace la API con el resultado completo.
 */
export function validarCambiosDeDescuento(
  campos: CamposDescuento,
  base: Descuento,
): ResultadoValidacion<ActualizarDescuento> {
  const cambios = cambiosDeDescuento(campos, base);
  const resultado = actualizarDescuentoSchema.safeParse(cambios);
  const errores = camposSinLlenar(campos, resultado.success ? {} : erroresDe(resultado.error.issues), false);
  const valor = valorParaEnviar(campos);
  if (errores.valor === undefined && !('tipo' in cambios) && 'valor' in cambios) {
    // El esquema solo comprueba la forma de un monto cuando el tipo no cambia: con un porcentaje guardado, el valor debe ser entero de 1 a 99.
    const sinDecimales = /^[1-9][0-9]?$/.test(valor);
    if (campos.tipo === 'PORCENTAJE' && !sinDecimales) errores.valor = 'El porcentaje debe ser un entero de 1 a 99.';
  }
  if (
    errores.fechaFin === undefined &&
    ('fechaInicio' in cambios || 'fechaFin' in cambios) &&
    campos.fechaFin.trim() < campos.fechaInicio.trim()
  ) {
    errores.fechaFin = 'La fecha final no puede ser anterior a la fecha inicial.';
  }
  if (Object.keys(errores).length > 0 || !resultado.success) return { correcto: false, errores };
  return { correcto: true, datos: resultado.data };
}
