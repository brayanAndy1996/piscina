import type { Request } from 'express';

/**
 * El valor crudo de un parámetro de la consulta, tal como llegó: `undefined` si no viene, el texto si viene una vez (también vacío) y un arreglo
 * si se repite o se escribe con corchetes (`nombre[]=…`, `nombre[x]=…`). Express 5 no arma arreglos ni objetos con esa forma, así que se mira la
 * dirección original. Un arreglo no pasa un esquema de texto: el 400 sale en ese campo (spec 005b criterio 38, spec 006b PQ3).
 */
export function parametroCrudo(solicitud: Request, nombre: string): string | string[] | undefined {
  const posicion = solicitud.originalUrl.indexOf('?');
  const parametros = new URLSearchParams(posicion === -1 ? '' : solicitud.originalUrl.slice(posicion + 1));
  const valores: string[] = [];
  let conCorchetes = false;
  for (const [clave, valor] of parametros) {
    if (clave === nombre) {
      valores.push(valor);
    } else if (clave.startsWith(`${nombre}[`)) {
      valores.push(valor);
      conCorchetes = true;
    }
  }
  if (valores.length === 0) return undefined;
  const [unico] = valores;
  return valores.length === 1 && !conCorchetes && unico !== undefined ? unico : valores;
}

/**
 * Todos los parámetros de la consulta tal como llegaron (para los esquemas estrictos de las listas con varios filtros): un nombre repetido, o escrito con corchetes
 * (`nombre[]=…`, `nombre[x]=…`), pasa a ser un arreglo de ese nombre, que ningún esquema de texto acepta (el 400 sale en ese campo); y uno que la API no define queda en el
 * objeto para que el esquema estricto lo rechace. Express 5 no arma arreglos ni objetos con esa forma (DT-45 de 016, spec 010b criterio 25).
 */
export function consultaCruda(solicitud: Request): Record<string, string | string[]> {
  const posicion = solicitud.originalUrl.indexOf('?');
  const parametros = new URLSearchParams(posicion === -1 ? '' : solicitud.originalUrl.slice(posicion + 1));
  // Un `Map` y no un objeto con claves del usuario: `__proto__` o `constructor` son un nombre más y el esquema estricto los rechaza como desconocidos.
  const consulta = new Map<string, string | string[]>();
  for (const [clave, valor] of parametros) {
    const corchete = clave.indexOf('[');
    const conCorchetes = corchete > 0;
    const nombre = conCorchetes ? clave.slice(0, corchete) : clave;
    const previo = consulta.get(nombre);
    if (previo === undefined) consulta.set(nombre, conCorchetes ? [valor] : valor);
    else consulta.set(nombre, [...(Array.isArray(previo) ? previo : [previo]), valor]);
  }
  return Object.fromEntries(consulta);
}
