import {
  type ActualizarClase,
  actualizarClaseSchema,
  type Clase,
  type CrearClasesLote,
  crearClasesLoteSchema,
  type DiaSemana,
  detallesVigenciaConInscritosSchema,
  MENSAJE_VIGENCIA_DE_CLASE_INVERTIDA,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
} from '@aquagestion/contratos';

import { formatearMes, formatearMesCorto } from '../../lib/fechas';
import { numeroODeTexto } from '../../lib/numeros';

/**
 * Los campos del formulario de una clase. Los selectores guardan el valor de su opción y el aforo, el texto de la entrada. Los días son
 * las casillas marcadas (spec 024): al crear, uno o más; al editar, el único día de la clase, que no se cambia.
 */
export interface CamposClase {
  nivel: string;
  diasSemana: number[];
  horaInicio: string;
  entrenadorId: string;
  aforo: string;
  activo: boolean;
  /** Los meses `AAAA-MM` de «Se dicta desde» y «Hasta» (031a); vacío: sin inicio o sin fin. */
  vigenciaInicio: string;
  vigenciaFin: string;
}

export type CampoClase = keyof CamposClase;

export const CAMPOS_CLASE: readonly CampoClase[] = [
  'nivel',
  'diasSemana',
  'horaInicio',
  'entrenadorId',
  'aforo',
  'activo',
  'vigenciaInicio',
  'vigenciaFin',
];

export function esCampoClase(nombre: unknown): nombre is CampoClase {
  return CAMPOS_CLASE.some((campo) => campo === nombre);
}

/** Los campos con los valores de una clase (`null`: clase nueva, con lo que se eligió en la grilla si se indica). */
export function aCamposClase(clase: Clase | null): CamposClase {
  if (!clase) {
    return {
      nivel: '',
      diasSemana: [],
      horaInicio: '',
      entrenadorId: '',
      aforo: '',
      activo: true,
      vigenciaInicio: '',
      vigenciaFin: '',
    };
  }
  return {
    nivel: clase.nivel,
    diasSemana: [clase.diaSemana],
    horaInicio: clase.horaInicio,
    entrenadorId: clase.entrenador.id,
    aforo: String(clase.aforo),
    activo: clase.activo,
    vigenciaInicio: clase.vigenciaInicio ?? '',
    vigenciaFin: clase.vigenciaFin ?? '',
  };
}

/** Un mes vacío del formulario es «sin límite»: `null` en la API. */
function mesONulo(texto: string): string | null {
  return texto === '' ? null : texto;
}

/** Los campos que el formulario cambió frente a la clase con la que se llenó: el entrenador, el aforo, el estado (DR-4 de 004) y la vigencia (031a). */
export function cambiosDeClase(campos: CamposClase, base: Clase): Record<string, unknown> {
  const cambios: Record<string, unknown> = {};
  if (campos.entrenadorId !== base.entrenador.id) cambios['entrenadorId'] = campos.entrenadorId;
  const aforo = numeroODeTexto(campos.aforo);
  if (aforo !== base.aforo) cambios['aforo'] = aforo;
  if (campos.activo !== base.activo) cambios['activo'] = campos.activo;
  const inicio = mesONulo(campos.vigenciaInicio);
  if (inicio !== base.vigenciaInicio) cambios['vigenciaInicio'] = inicio;
  const fin = mesONulo(campos.vigenciaFin);
  if (fin !== base.vigenciaFin) cambios['vigenciaFin'] = fin;
  return cambios;
}

export function camposEditadosDeClase(campos: CamposClase, base: Clase | null): string[] {
  return base ? Object.keys(cambiosDeClase(campos, base)) : [];
}

/** Si dos clases valen lo mismo en lo que el formulario edita y muestra (el nombre del entrenador no cuenta: es un dato suyo). */
export function sonIgualesClases(a: Clase | null, b: Clase | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.id === b.id &&
    a.nivel === b.nivel &&
    a.diaSemana === b.diaSemana &&
    a.horaInicio === b.horaInicio &&
    a.aforo === b.aforo &&
    a.activo === b.activo &&
    a.vigenciaInicio === b.vigenciaInicio &&
    a.vigenciaFin === b.vigenciaFin &&
    a.entrenador.id === b.entrenador.id &&
    a.entrenador.activo === b.entrenador.activo
  );
}

export type ErroresClase = Partial<Record<CampoClase, string>>;
export type ResultadoValidacion<T> = { correcto: true; datos: T } | { correcto: false; errores: ErroresClase };

function erroresDe(problemas: readonly { path: readonly PropertyKey[]; message: string }[]): ErroresClase {
  const errores: ErroresClase = {};
  for (const problema of problemas) {
    const campo = problema.path[0];
    if (esCampoClase(campo) && errores[campo] === undefined) errores[campo] = problema.message;
  }
  return errores;
}

const MENSAJES_VACIO: Partial<Record<CampoClase, string>> = {
  nivel: 'Elige un nivel.',
  horaInicio: 'Elige un bloque.',
  entrenadorId: 'Elige un entrenador.',
};

/**
 * Valida las clases nuevas con el esquema compartido de la API (`POST /api/clases/lote`, DT-4 de 024: también con un solo día). Los días
 * van en orden ascendente. Un selector sin elegir da un mensaje claro y no el del esquema.
 */
export function validarClasesNuevas(campos: CamposClase): ResultadoValidacion<CrearClasesLote> {
  const vacios: ErroresClase = {};
  for (const campo of ['nivel', 'horaInicio', 'entrenadorId'] as const) {
    if (campos[campo] === '') vacios[campo] = MENSAJES_VACIO[campo] ?? 'Elige una opción.';
  }
  const resultado = crearClasesLoteSchema.safeParse({
    nivel: campos.nivel,
    diasSemana: [...campos.diasSemana].sort((a, b) => a - b),
    horaInicio: campos.horaInicio,
    entrenadorId: campos.entrenadorId,
    aforo: numeroODeTexto(campos.aforo),
    // Sin vigencia no se envía nada: la clase se dicta todos los meses, como siempre (criterio 3 de 031a).
    ...(campos.vigenciaInicio === '' ? {} : { vigenciaInicio: campos.vigenciaInicio }),
    ...(campos.vigenciaFin === '' ? {} : { vigenciaFin: campos.vigenciaFin }),
  });
  if (resultado.success) return { correcto: true, datos: resultado.data };
  return { correcto: false, errores: { ...erroresDe(resultado.error.issues), ...vacios } };
}

/** Los días en español y en minúscula, como en una frase: "lunes", "lunes y miércoles", "lunes, miércoles y viernes". */
export function listaDeDias(dias: readonly DiaSemana[]): string {
  const nombres = dias.map((dia) => NOMBRE_DIA[dia].toLowerCase());
  if (nombres.length <= 1) return nombres.join('');
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

/** El aviso de éxito de "Nueva clase": en singular con una clase y en plural con varias (criterio 19 de 024). */
export function avisoDeClasesCreadas(clases: readonly Clase[]): string {
  const primera = clases[0];
  if (!primera) return '';
  const nivel = NOMBRE_NIVEL[primera.nivel];
  const horario = `de ${primera.horaInicio} a ${primera.horaFin}`;
  if (clases.length === 1) return `Clase creada: ${nivel}, ${listaDeDias([primera.diaSemana])} ${horario}.`;
  const dias = [...clases].map((clase) => clase.diaSemana).sort((a, b) => a - b);
  return `Se crearon ${clases.length} clases: ${nivel}, ${listaDeDias(dias)} ${horario}.`;
}

export const MENSAJE_SIN_CREAR = 'No se creó ninguna clase.';

/** El 409 de un choque de horario del lote, con el día que chocó (criterio 18 de 024). */
export function mensajeDeChoqueDeLote(codigo: 'CLASE_DUPLICADA' | 'ENTRENADOR_OCUPADO', dia: DiaSemana): string {
  const nombre = NOMBRE_DIA[dia].toLowerCase();
  return codigo === 'CLASE_DUPLICADA'
    ? `El ${nombre} ya hay una clase activa de ese nivel a esa hora. No se creó ninguna clase: quita ese día o cambia el nivel o la hora.`
    : `El ${nombre} ese entrenador ya tiene otra clase activa a esa hora. No se creó ninguna clase: quita ese día o elige otro entrenador.`;
}

/** Valida los cambios de una clase con el esquema compartido. */
export function validarCambiosDeClase(campos: CamposClase, base: Clase): ResultadoValidacion<ActualizarClase> {
  const cambios = cambiosDeClase(campos, base);
  const resultado = actualizarClaseSchema.safeParse(cambios);
  const errores: ErroresClase = resultado.success ? {} : erroresDe(resultado.error.issues);
  // El esquema solo ve lo que cambió: un fin anterior al inicio que no se tocó se comprueba aquí con los dos meses del formulario. El servidor
  // responde en el campo que vino, y aquí también (criterio 4 de 031a).
  const { vigenciaInicio, vigenciaFin } = campos;
  const cambioElInicio = 'vigenciaInicio' in cambios;
  const cambioElFin = 'vigenciaFin' in cambios;
  if (vigenciaInicio !== '' && vigenciaFin !== '' && vigenciaFin < vigenciaInicio && (cambioElInicio || cambioElFin)) {
    const campo = cambioElFin ? 'vigenciaFin' : 'vigenciaInicio';
    errores[campo] ??= MENSAJE_VIGENCIA_DE_CLASE_INVERTIDA;
  }
  if (Object.keys(errores).length > 0) return { correcto: false, errores };
  return resultado.success ? { correcto: true, datos: resultado.data } : { correcto: false, errores };
}

/** Los meses con una conjunción: "diciembre de 2026", "diciembre de 2026 y enero de 2027", "a, b y c". */
function listaDeMeses(meses: readonly string[]): string {
  const nombres = meses.map(formatearMes);
  if (nombres.length <= 1) return nombres.join('');
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

/** Lo que se dice ante `VIGENCIA_CON_INSCRITOS` (criterio 12 de 031a): los meses que la vigencia nueva dejaría sin sus alumnos. */
export function mensajeVigenciaConInscritos(detalles: unknown): string {
  const leidos = detallesVigenciaConInscritosSchema.safeParse(detalles);
  const donde = leidos.success ? `en ${listaDeMeses(leidos.data.meses)}` : 'en meses que la vigencia deja fuera';
  return `Tiene alumnos ${donde}: muévelos antes de cambiar la vigencia.`;
}

/**
 * Lo que dice la grilla de la vigencia de una clase (criterio 12 de 031a): «Desde ene. 2027» y «Hasta dic. 2026», o «Terminó en nov. 2026» si el
 * último mes ya pasó. `mesEnCurso` es el de hoy en Lima (`AAAA-MM`). Una clase sin vigencia no dice nada.
 */
export function textosDeVigencia(clase: Pick<Clase, 'vigenciaInicio' | 'vigenciaFin'>, mesEnCurso: string): string[] {
  const textos: string[] = [];
  if (clase.vigenciaInicio) textos.push(`Desde ${formatearMesCorto(clase.vigenciaInicio)}`);
  if (clase.vigenciaFin) {
    const fin = formatearMesCorto(clase.vigenciaFin);
    textos.push(clase.vigenciaFin < mesEnCurso ? `Terminó en ${fin}` : `Hasta ${fin}`);
  }
  return textos;
}
