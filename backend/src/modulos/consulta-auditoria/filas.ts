import {
  type DatoDeAuditoria,
  type FilaDeAuditoria,
  type MotivoDeAuditoria,
  TIPOS_DE_AUDITORIA,
} from '@aquagestion/contratos';
import { CATALOGO, NOMBRE_DE_OPERACION_DESCONOCIDA } from './dominio/catalogo';
import { describirDatos, motivoVisible } from './dominio/descripcion';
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

/**
 * Lo que dice el detalle de un registro además de su fila (criterios 11 a 16). La usan el detalle y el Excel, así no pueden decir cosas distintas (036b,
 * criterio 27). `referencias` se leyó con los datos.
 */
export interface ContenidoDelRegistro {
  readonly datos: DatoDeAuditoria[];
  readonly motivo: MotivoDeAuditoria | null;
  readonly hayOtrosDatos: boolean;
  /** Los nombres (nunca los valores) de lo guardado que el catálogo no conoce, para el registro técnico. */
  readonly desconocidos: string[];
}

export function contenidoDelRegistro(registro: Registro, referencias: Referencias): ContenidoDelRegistro {
  const operacion = CATALOGO.get(registro.accion);
  const { datos, desconocidos } =
    operacion === undefined
      ? { datos: [], desconocidos: [] }
      : describirDatos(operacion, registro, {
          nombre: referencias.nombre,
          pago: () => referencias.pago(registro),
          desconocido: () => undefined,
        });
  // De una operación que no está en el catálogo no se sabe qué guarda: no se muestra nada y se dice que hay algo.
  const hayOtrosDatos =
    operacion === undefined ? registro.antes !== null || registro.despues !== null : desconocidos.length > 0;
  return { datos, motivo: motivoVisible(operacion, registro.motivo), hayOtrosDatos, desconocidos };
}
