import { randomUUID } from 'node:crypto';
import type { FotoTipo } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { type DependenciasDeLaFoto, reemplazarFoto } from './reemplazo-de-foto';

export type { DependenciasDeLaFoto } from './reemplazo-de-foto';

export interface PedidoDeFoto {
  readonly academiaId: string;
  readonly alumnoId: string;
  /** La imagen aceptada por el lector binario, sin recodificar. */
  readonly cuerpo: Buffer;
  readonly tipo: FotoTipo;
  /**
   * La comprobación de cada ruta dentro de la transacción de escritura: los bloqueos que le tocan (siempre `alumnos` `FOR UPDATE`), la lectura de
   * «ahora» **después** de bloquear (DT-10 de la 007: si la transacción esperó, la hora es la de después de esperar), la repetición de sus
   * comprobaciones (puede lanzar 401, 404 o 409) y devuelve la clave anterior de `foto_clave` junto con esa hora. Esta función guarda después
   * `foto_clave` y `actualizado_en` con la misma hora.
   */
  readonly confirmar: (tx: TransaccionAcademia) => Promise<{ readonly anterior: string | null; readonly ahora: Date }>;
  /** Opcional: lo que se escribe en la misma transacción después de guardar la clave (la auditoría de la foto del panel). Recibe la clave anterior. */
  readonly despuesDeGuardar?: (tx: TransaccionAcademia, ahora: Date, anterior: string | null) => Promise<void>;
  /** El mensaje del `info` de la subida correcta (con la academia): lo único que cambia entre la foto pública y las del panel. */
  readonly mensajeGuardada: string;
}

/**
 * Reemplaza la foto de un alumno (spec 005b, criterios 34 a 37 y 61 a 64; 008b, criterio 25, DT-10). La usan la foto pública y las dos del panel;
 * cada una pone su comprobación previa y su `confirmar`. Todo lo demás (recodificar, guardar, confirmar, borrar y la confirmación incierta) es
 * `reemplazarFoto`, que comparte con la foto del entrenador (047). La clave es `academias/{academiaId}/alumnos/{alumnoId}/foto-{uuid}.jpg`.
 */
export async function reemplazarFotoDelAlumno(deps: DependenciasDeLaFoto, pedido: PedidoDeFoto): Promise<void> {
  const { academiaId, alumnoId } = pedido;
  const clave = `academias/${academiaId}/alumnos/${alumnoId}/foto-${randomUUID()}.jpg`;
  await reemplazarFoto(deps, {
    academiaId,
    clave,
    cuerpo: pedido.cuerpo,
    tipo: pedido.tipo,
    mensajeGuardada: pedido.mensajeGuardada,
    mensajeSinGuardar: 'No se pudo guardar la foto del alumno.',
    confirmar: pedido.confirmar,
    escribir: async (tx, ahora, anterior) => {
      await tx.cliente.$executeRaw`
        UPDATE alumnos SET foto_clave = ${clave}, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid`;
      if (pedido.despuesDeGuardar) await pedido.despuesDeGuardar(tx, ahora, anterior);
    },
    leerClaveGuardada: async (tx) => {
      const filas = await tx.cliente.$queryRaw<{ foto_clave: string | null }[]>`
        SELECT foto_clave FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid
           FOR SHARE`;
      return filas[0]?.foto_clave ?? null;
    },
  });
}

/** De dónde viene la foto del panel: la ruta del alumno o la de la solicitud (008b, criterio 27). */
export type OrigenDeLaFotoDelPanel = 'PANEL_ALUMNO' | 'PANEL_SOLICITUD';

/**
 * La auditoría `ALUMNO_FOTO_ACTUALIZADA` de la foto del panel (008b, criterio 27, DT-10), dentro de la transacción de escritura y después de guardar
 * `foto_clave`: quién (el usuario de la sesión), cuándo, la IP y si el alumno ya tenía foto. Sin la imagen, la clave, el DNI ni datos médicos. La
 * foto pública no la usa: sigue sin auditar (criterio 37 de 005).
 */
export async function auditarFotoDelPanel(
  tx: TransaccionAcademia,
  ahora: Date,
  datos: {
    readonly actorId: string;
    readonly alumnoId: string;
    readonly tuvoFoto: boolean;
    readonly origen: OrigenDeLaFotoDelPanel;
    readonly ip: string | null;
  },
): Promise<void> {
  await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
    actorTipo: 'USUARIO',
    actorId: datos.actorId,
    accion: 'ALUMNO_FOTO_ACTUALIZADA',
    entidad: 'alumno',
    entidadId: datos.alumnoId,
    datosAntes: { tieneFoto: datos.tuvoFoto },
    datosDespues: { tieneFoto: true, origen: datos.origen },
    ip: datos.ip,
  });
}
