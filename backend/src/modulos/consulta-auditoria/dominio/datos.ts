import {
  type Contexto,
  entero,
  esObjeto,
  fechaEnPalabras,
  type Formato,
  horaEnPalabras,
  mesEnPalabras,
  monto,
  NO_SE_PUEDE_MOSTRAR,
  nombreDelDia,
  nombreDelNivel,
  type Objeto,
  periodoDeDatos,
  revisarClaves,
  SIN_DATO,
  type TipoDeReferencia,
  YA_NO_EXISTE,
} from './formato';

/**
 * Las piezas con las que el catálogo dice qué datos de un registro se ven (spec 036, DT-2). Cada `Dato` lee una o varias claves de **un** lado (`datos_antes` o
 * `datos_despues`, ya comprobado que es un objeto) y devuelve sus filas «nombre, texto». Lo que ningún `Dato` nombra no tiene por dónde salir.
 */

export type Renglon = readonly [nombre: string, texto: string];

export interface Dato {
  /** El nombre con el que se avisa que no se puede mostrar cuando el lado no es un objeto. */
  readonly nombre: string;
  /** Las claves del JSON guardado que consume. */
  readonly claves: readonly string[];
  /** Solo algunas operaciones lo guardan: si el lado no es un objeto, no se anuncia. */
  readonly opcional?: boolean;
  /** Se calcula solo sobre `datos_despues` (no es un valor de antes ni de después). */
  readonly soloDespues?: boolean;
  /** Lo referido por un id, para buscar su nombre antes de describir. */
  readonly referencia?: { readonly tipo: TipoDeReferencia; readonly clave: string };
  readonly renglones: (lado: Objeto, contexto: Contexto) => readonly Renglon[];
}

interface Opciones {
  readonly opcional?: boolean;
  /** Lo que se escribe cuando el valor guardado es nulo (por omisión, «Sin dato»). */
  readonly vacio?: string;
}

const textoDe = (valor: unknown, formato: Formato, contexto: Contexto, vacio: string): string =>
  valor === null || valor === undefined ? vacio : (formato(valor, contexto) ?? NO_SE_PUEDE_MOSTRAR);

/** Un valor suelto con su nombre. */
export function campo(clave: string, nombre: string, formato: Formato, opciones: Opciones = {}): Dato {
  return {
    nombre,
    claves: [clave],
    ...(opciones.opcional === true ? { opcional: true } : {}),
    renglones: (lado, contexto) =>
      Object.hasOwn(lado, clave) ? [[nombre, textoDe(lado[clave], formato, contexto, opciones.vacio ?? SIN_DATO)]] : [],
  };
}

/** Un id que se muestra por el nombre de hoy de lo que refiere. */
export function referencia(
  clave: string,
  nombre: string,
  tipo: TipoDeReferencia,
  formato: Formato,
  opciones: Opciones = {},
): Dato {
  return { ...campo(clave, nombre, formato, opciones), referencia: { tipo, clave } };
}

const periodo = (valor: unknown, contexto: Contexto): string | null => periodoDeDatos(valor, 'periodo', contexto);

/** «Meses» de un cobro (`periodo`). */
export const meses: Dato = campo('periodo', 'Meses', periodo, { opcional: true });

/** El periodo de una inscripción o una renovación: «Meses» si guarda `periodo` y si no, «Mes» (`mes`). */
export const mesesOMes: Dato = {
  nombre: 'Meses',
  claves: ['periodo', 'mes'],
  opcional: true,
  renglones: (lado, contexto) => {
    if (Object.hasOwn(lado, 'periodo')) {
      return [['Meses', textoDe(lado['periodo'], periodo, contexto, SIN_DATO)]];
    }
    return Object.hasOwn(lado, 'mes')
      ? [['Mes', textoDe(lado['mes'], (v) => mesEnPalabras(v), contexto, SIN_DATO)]]
      : [];
  },
};

/** Los elementos de una lista de objetos con las claves conocidas, o `null` si alguno no tiene esa forma. */
function objetosDe(
  valor: unknown,
  clave: string,
  conocidas: readonly string[],
  contexto: Contexto,
): readonly Objeto[] | null {
  if (!Array.isArray(valor)) return null;
  const objetos: Objeto[] = [];
  for (const uno of valor) {
    if (!esObjeto(uno)) return null;
    revisarClaves(uno, conocidas, clave, contexto);
    objetos.push(uno);
  }
  return objetos;
}

/** «Lunes 18:00», o `null`. */
function diaYHora(fila: Objeto): string | null {
  const nombre = nombreDelDia(fila['diaSemana']);
  const hora = horaEnPalabras(fila['horaInicio']);
  return nombre === null || hora === null ? null : `${nombre} ${hora}`;
}

/** Un horario `[{ diaSemana, horaInicio, nivel? }]`: «Lunes 18:00, Miércoles 18:00» y, si lo guarda, su nivel. */
export const horario: Dato = {
  nombre: 'Horario',
  claves: ['horario'],
  renglones: (lado, contexto) => {
    if (!Object.hasOwn(lado, 'horario')) return [];
    const filas = objetosDe(lado['horario'], 'horario', ['diaSemana', 'horaInicio', 'nivel'], contexto);
    const palabras = filas?.map(diaYHora) ?? null;
    if (filas === null || palabras === null || palabras.some((una) => una === null)) {
      return [['Horario', NO_SE_PUEDE_MOSTRAR]];
    }
    const renglones: Renglon[] = [['Horario', palabras.length === 0 ? SIN_DATO : palabras.join(', ')]];
    const conNivel = filas.filter((fila) => Object.hasOwn(fila, 'nivel'));
    if (conNivel.length > 0) {
      const niveles = [...new Set(conNivel.map((fila) => nombreDelNivel(fila['nivel']) ?? NO_SE_PUEDE_MOSTRAR))];
      renglones.push(['Nivel', niveles.join(', ')]);
    }
    return renglones;
  },
};

/** Si conservó su horario al renovar: las filas que lo conservaron (o, en registros antiguos, sus ids) o un sí o no. */
export const conPrioridad: Dato = {
  nombre: 'Conservó su horario',
  claves: ['conPrioridad'],
  renglones: (lado, contexto) => {
    if (!Object.hasOwn(lado, 'conPrioridad')) return [];
    const valor = lado['conPrioridad'];
    if (typeof valor === 'boolean') return [['Conservó su horario', valor ? 'Sí' : 'No']];
    if (!Array.isArray(valor)) return [['Conservó su horario', NO_SE_PUEDE_MOSTRAR]];
    for (const uno of valor) {
      if (esObjeto(uno)) revisarClaves(uno, ['diaSemana', 'horaInicio', 'nivel'], 'conPrioridad', contexto);
    }
    return [['Conservó su horario', valor.length === 0 ? 'No' : 'Sí']];
  },
};

/** Las clases extra de una matrícula: la fecha y la hora de cada una. */
export const clasesExtra: Dato = {
  nombre: 'Clases',
  claves: ['clases'],
  renglones: (lado, contexto) => {
    if (!Object.hasOwn(lado, 'clases')) return [];
    const filas = objetosDe(
      lado['clases'],
      'clases',
      ['recuperacionAgendadaId', 'claseId', 'fecha', 'horaInicio'],
      contexto,
    );
    const palabras = filas?.map((fila) => {
      const dia = fechaEnPalabras(fila['fecha']);
      const hora = horaEnPalabras(fila['horaInicio']);
      return dia === null || hora === null ? null : `${dia} ${hora}`;
    });
    if (palabras === undefined || palabras.some((una) => una === null)) return [['Clases', NO_SE_PUEDE_MOSTRAR]];
    return [['Clases', palabras.length === 0 ? SIN_DATO : palabras.join('; ')]];
  },
};

/** Cuántos elementos hay en una lista de ids, sin mostrarlos. */
export function cuantos(clave: string, nombre: string): Dato {
  return {
    nombre,
    claves: [clave],
    renglones: (lado) => {
      if (!Object.hasOwn(lado, clave)) return [];
      const valor = lado[clave];
      return [[nombre, Array.isArray(valor) ? String(valor.length) : NO_SE_PUEDE_MOSTRAR]];
    },
  };
}

const CLAVES_DE_METODOS = ['efectivo', 'yape', 'transferencia'] as const;

/** Lo esperado de cada método al cerrar la caja. */
export const esperadoDelCierre: Dato = {
  nombre: 'Esperado',
  claves: ['esperado'],
  renglones: (lado, contexto) => {
    if (!Object.hasOwn(lado, 'esperado')) return [];
    const valor = lado['esperado'];
    if (!esObjeto(valor)) return [['Esperado', NO_SE_PUEDE_MOSTRAR]];
    revisarClaves(valor, CLAVES_DE_METODOS, 'esperado', contexto);
    const nombres = {
      efectivo: 'Esperado en efectivo',
      yape: 'Esperado en Yape',
      transferencia: 'Esperado en transferencia',
    };
    return CLAVES_DE_METODOS.filter((clave) => Object.hasOwn(valor, clave)).map((clave) => [
      nombres[clave],
      textoDe(valor[clave], monto, contexto, SIN_DATO),
    ]);
  },
};

const DENOMINACIONES_EN_PALABRAS: Readonly<Record<string, string>> = {
  moneda010: 'S/ 0.10',
  moneda020: 'S/ 0.20',
  moneda050: 'S/ 0.50',
  moneda1: 'S/ 1',
  moneda2: 'S/ 2',
  moneda5: 'S/ 5',
  billete10: 'S/ 10',
  billete20: 'S/ 20',
  billete50: 'S/ 50',
  billete100: 'S/ 100',
  billete200: 'S/ 200',
};

/** El conteo de monedas y billetes: solo las que hubo. */
export const conteo: Dato = {
  nombre: 'Conteo',
  claves: ['desglose'],
  renglones: (lado, contexto) => {
    if (!Object.hasOwn(lado, 'desglose')) return [];
    const valor = lado['desglose'];
    if (!esObjeto(valor)) return [['Conteo', NO_SE_PUEDE_MOSTRAR]];
    revisarClaves(valor, Object.keys(DENOMINACIONES_EN_PALABRAS), 'desglose', contexto);
    const partes: string[] = [];
    for (const [clave, nombre] of Object.entries(DENOMINACIONES_EN_PALABRAS)) {
      const cantidad = valor[clave];
      if (cantidad === undefined || cantidad === 0) continue;
      if (typeof cantidad !== 'number' || !Number.isSafeInteger(cantidad) || cantidad < 0) {
        return [['Conteo', NO_SE_PUEDE_MOSTRAR]];
      }
      partes.push(`${cantidad} de ${nombre}`);
    }
    return [['Conteo', partes.length === 0 ? 'Sin monedas ni billetes' : partes.join(', ')]];
  },
};

/** El cupo de cada hora que cambió y, si quedó por debajo, cuántos había inscritos. */
export const cuposPorHora: Dato = {
  nombre: 'Cupos',
  claves: ['cupos'],
  renglones: (lado, contexto) => {
    if (!Object.hasOwn(lado, 'cupos')) return [];
    const filas = objetosDe(lado['cupos'], 'cupos', ['horaInicio', 'cupo', 'inscritos', 'confirmacion'], contexto);
    if (filas === null) return [['Cupos', NO_SE_PUEDE_MOSTRAR]];
    return filas.map((fila): Renglon => {
      const hora = horaEnPalabras(fila['horaInicio']);
      if (hora === null) return ['Cupos', NO_SE_PUEDE_MOSTRAR];
      const { cupo, inscritos } = fila;
      const base = textoDe(cupo, entero, contexto, SIN_DATO);
      const resto =
        typeof inscritos === 'number' && Number.isSafeInteger(inscritos) ? ` (inscritos: ${inscritos})` : '';
      return [`Cupo de las ${hora}`, `${base}${resto}`];
    });
  },
};

/** «Recuperación o extra» de una asistencia registrada después de la clase. */
export const recuperacionOExtra: Dato = {
  nombre: 'Recuperación o extra',
  claves: ['recuperacion', 'recuperacionAgendada', 'claseExtra'],
  opcional: true,
  renglones: (lado) => {
    const marcas = ['claseExtra', 'recuperacion', 'recuperacionAgendada'].filter((clave) => Object.hasOwn(lado, clave));
    if (marcas.some((clave) => typeof lado[clave] !== 'boolean')) {
      return [['Recuperación o extra', NO_SE_PUEDE_MOSTRAR]];
    }
    if (lado['claseExtra'] === true) return [['Recuperación o extra', 'Clase extra']];
    return marcas.some((clave) => lado[clave] === true) ? [['Recuperación o extra', 'Recuperación']] : [];
  },
};

/** Los 21 campos que guarda una edición (042), con su nombre, en el orden en que se muestran. Los usan el detalle y «Ver datos anteriores». */
export const CAMPOS_EDITABLES_EN_PALABRAS: Readonly<Record<string, string>> = {
  'alumno.dni': 'DNI',
  'alumno.nombres': 'Nombres',
  'alumno.apellidos': 'Apellidos',
  'alumno.fechaNacimiento': 'Fecha de nacimiento',
  'alumno.telefono': 'Teléfono',
  'alumno.correo': 'Correo',
  'alumno.direccion': 'Dirección',
  'alumno.gradoColegio': 'Grado del colegio',
  'fichaMedica.tipoSangre': 'Tipo de sangre',
  'fichaMedica.enfermedades': 'Enfermedades',
  'fichaMedica.alergias': 'Alergias',
  'fichaMedica.medicamentos': 'Medicamentos',
  'fichaMedica.seguro': 'Seguro',
  'fichaMedica.contactoEmergencia.nombre': 'Nombre del contacto de emergencia',
  'fichaMedica.contactoEmergencia.telefono': 'Teléfono del contacto de emergencia',
  'apoderado.nombres': 'Nombres del apoderado',
  'apoderado.apellidos': 'Apellidos del apoderado',
  'apoderado.dni': 'DNI del apoderado',
  'apoderado.telefono': 'Celular del apoderado',
  'apoderado.parentesco': 'Parentesco del apoderado',
  'apoderado.correo': 'Correo del apoderado',
};

/** Qué campos cambiaron en una edición de datos, por su nombre y sin valores. Un campo que no se conoce no se nombra. */
export const camposEditados: Dato = {
  nombre: 'Campos que cambiaron',
  claves: ['campos'],
  renglones: (lado, contexto) => {
    if (!Object.hasOwn(lado, 'campos')) return [];
    const valor = lado['campos'];
    if (!Array.isArray(valor)) return [['Campos que cambiaron', NO_SE_PUEDE_MOSTRAR]];
    const nombres: string[] = [];
    for (const uno of valor) {
      if (typeof uno === 'string' && Object.hasOwn(CAMPOS_EDITABLES_EN_PALABRAS, uno)) {
        nombres.push(CAMPOS_EDITABLES_EN_PALABRAS[uno] ?? '');
      } else {
        contexto.desconocido('campos');
      }
    }
    return [['Campos que cambiaron', nombres.length === 0 ? SIN_DATO : nombres.join(', ')]];
  },
};

/** Un sí o no calculado sobre `datos_despues`. */
export function marca(clave: string, nombre: string, vale: (valor: unknown) => boolean): Dato {
  return {
    nombre,
    claves: [clave],
    soloDespues: true,
    renglones: (lado) => [[nombre, vale(lado[clave]) ? 'Sí' : 'No']],
  };
}

/** El concepto, el método y el monto del pago, que el registro de una aprobación o un rechazo no guarda (ya no cambian). */
export function delPago(conceptos: Formato, metodos: Formato): Dato[] {
  const dato = (nombre: string, formato: Formato, clave: 'concepto' | 'metodo' | 'monto'): Dato => ({
    nombre,
    claves: [],
    soloDespues: true,
    renglones: (_lado, contexto) => {
      const pago = contexto.pago();
      if (pago === null) return [[nombre, NO_SE_PUEDE_MOSTRAR]];
      return [[nombre, pago === 'NO_EXISTE' ? YA_NO_EXISTE : textoDe(pago[clave], formato, contexto, SIN_DATO)]];
    },
  });
  return [dato('Concepto', conceptos, 'concepto'), dato('Método', metodos, 'metodo'), dato('Monto', monto, 'monto')];
}
