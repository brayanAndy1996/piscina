import { type FilaDeAuditoria, TIPOS_DE_AUDITORIA } from '@aquagestion/contratos';
import { CATALOGO, NOMBRE_DE_OPERACION_DESCONOCIDA } from './dominio/catalogo';
import type { Registro } from './lectura';
import type { Referencias } from './referencias';

/** La fila de un registro (criterio 6): la misma en la lista y en el detalle, sin valores, motivos ni IP. */

const NOMBRE_DE_TIPO: ReadonlyMap<string, string> = new Map(TIPOS_DE_AUDITORIA.map((t) => [t.valor, t.nombre]));

export function filaDelRegistro(registro: Registro, referencias: Referencias): FilaDeAuditoria {
  // Una operación que no está en el catálogo se muestra, sin decir sobre qué fue: «Otras» (criterio 15).
  const operacion = CATALOGO.get(registro.accion);
  return {
    id: registro.id,
    fechaHora: registro.fechaHora.toISOString(),
    quien: referencias.quien(registro),
    tipo: NOMBRE_DE_TIPO.get(operacion?.tipo ?? 'OTRAS') ?? 'Otras',
    operacion: operacion?.nombre ?? NOMBRE_DE_OPERACION_DESCONOCIDA,
    sobre: operacion === undefined ? null : referencias.sobre(registro),
    alumno: referencias.alumno(registro),
  };
}
