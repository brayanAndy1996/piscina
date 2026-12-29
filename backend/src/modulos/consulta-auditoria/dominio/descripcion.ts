import type { DatoDeAuditoria, MotivoDeAuditoria } from '@aquagestion/contratos';
import type { Operacion } from './catalogo';
import type { Dato, Renglon } from './datos';
import { type Contexto, esObjeto, idValido, NO_SE_PUEDE_MOSTRAR, type TipoDeReferencia } from './formato';

/**
 * De lo guardado en un registro a las palabras (spec 036, criterios 11 a 14 y 16). Recorre **el catálogo, no el JSON**: una clave que nadie nombró no tiene por dónde
 * salir. Puro: los nombres de lo referido llegan en el contexto.
 */

export interface DatosGuardados {
  readonly antes: unknown;
  readonly despues: unknown;
}

export interface Descripcion {
  readonly datos: DatoDeAuditoria[];
  /** Los nombres (nunca los valores) de los datos guardados que el catálogo no conoce. */
  readonly desconocidos: string[];
}

/** Sin nombres raros en el registro técnico: un nombre de dato es un identificador corto. */
const claveParaElRegistro = (clave: string): string =>
  /^[A-Za-z_][A-Za-z0-9_.]{0,60}$/.test(clave) ? clave : '(nombre no válido)';

/** Los renglones de un lado. `lado` es lo guardado: nulo si la operación no lo guarda. */
function renglonesDe(dato: Dato, lado: unknown, contexto: Contexto): readonly Renglon[] {
  if (lado === null || lado === undefined) return [];
  if (!esObjeto(lado)) return dato.opcional === true ? [] : [[dato.nombre, NO_SE_PUEDE_MOSTRAR]];
  return dato.renglones(lado, contexto);
}

/**
 * Une el antes y el después de un dato por el nombre de cada renglón. Si solo lo guarda un lado, va como valor (sin «antes»): una operación que solo guarda el «antes»
 * muestra el valor una sola vez.
 */
function unir(antes: readonly Renglon[], despues: readonly Renglon[]): DatoDeAuditoria[] {
  const nuevos = new Map(despues);
  const usados = new Set<string>();
  const datos: DatoDeAuditoria[] = antes.map(([dato, anterior]) => {
    const nuevo = nuevos.get(dato);
    usados.add(dato);
    return nuevo === undefined ? { dato, despues: anterior } : { dato, antes: anterior, despues: nuevo };
  });
  for (const [dato, texto] of despues) {
    if (!usados.has(dato)) datos.push({ dato, despues: texto });
  }
  return datos;
}

export function describirDatos(operacion: Operacion, guardados: DatosGuardados, contexto: Contexto): Descripcion {
  const desconocidos = new Set<string>();
  const anotando: Contexto = {
    ...contexto,
    desconocido: (clave) => desconocidos.add(claveParaElRegistro(clave)),
  };

  const conocidas = new Set([...operacion.datos.flatMap((dato) => dato.claves), ...operacion.ocultos]);
  for (const lado of [guardados.antes, guardados.despues]) {
    if (!esObjeto(lado)) continue;
    for (const clave of Object.keys(lado)) {
      if (!conocidas.has(clave)) anotando.desconocido(clave);
    }
  }

  const datos: DatoDeAuditoria[] = [];
  const ladosIlegibles = [guardados.antes, guardados.despues].filter(
    (lado) => lado !== null && lado !== undefined && !esObjeto(lado),
  );
  for (const dato of operacion.datos) {
    const antes = dato.soloDespues === true ? [] : renglonesDe(dato, guardados.antes, anotando);
    datos.push(...unir(antes, renglonesDe(dato, guardados.despues, anotando)));
  }
  // Una operación cuyos datos son todos opcionales no tiene un nombre fijo que anunciar.
  if (ladosIlegibles.length > 0 && datos.length === 0 && operacion.datos.length > 0) {
    datos.push({ dato: 'Datos', despues: NO_SE_PUEDE_MOSTRAR });
  }
  return { datos, desconocidos: [...desconocidos] };
}

/** Los ids que los datos de un registro refieren, para buscar sus nombres por lotes. */
export function referenciasDeLosDatos(
  operacion: Operacion,
  guardados: DatosGuardados,
): { tipo: TipoDeReferencia; id: string }[] {
  const referencias: { tipo: TipoDeReferencia; id: string }[] = [];
  for (const { referencia } of operacion.datos) {
    if (referencia === undefined) continue;
    for (const lado of [guardados.antes, guardados.despues]) {
      const id = esObjeto(lado) ? idValido(lado[referencia.clave]) : null;
      if (id !== null) referencias.push({ tipo: referencia.tipo, id });
    }
  }
  return referencias;
}

/**
 * El motivo que se ve según el catálogo (criterio 13). Una operación desconocida no trae ninguno, y una que no guarda motivo (`-`), tampoco, aunque hubiera uno
 * guardado: así el detalle y el Excel dicen lo mismo (036b, criterios 26 y 27).
 */
export function motivoVisible(operacion: Operacion | undefined, motivo: string | null): MotivoDeAuditoria | null {
  if (motivo === null || operacion === undefined || operacion.motivo === '-') return null;
  return operacion.motivo === 'SI' || operacion.motivo === 'PANTALLA'
    ? { visible: true, texto: motivo }
    : { visible: false };
}
