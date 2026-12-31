import { type CarnetDeEntrenador, carnetDeEntrenadorSchema, contenidoQrEntrenador } from '@aquagestion/contratos';
import { fechaDeBaseONula } from '../../comun/fechas';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { ESTADO_CON_CARNET, ROL_CON_CARNET } from './entrenador-con-carnet';

/**
 * La consulta y el armado del carnet de un entrenador (spec 047a, criterios 3 a 8), para uno o para varios: los usan el carnet individual y «descargar todos»
 * (047b, criterio 34), de modo que las dos tarjetas de una persona no se puedan separar. Solo trae a quien tiene carnet.
 */
export interface FilaDelEntrenadorDelCarnet {
  id: string;
  nombres: string;
  apellidos: string;
  dni: string;
  foto_clave: string | null;
  qr_token: string | null;
  qr_generado_en: Date | null;
  academia_nombre: string;
}

export function leerEntrenadoresParaCarnet(
  tx: TransaccionAcademia,
  ids: readonly string[],
): Promise<FilaDelEntrenadorDelCarnet[]> {
  return tx.cliente.$queryRaw<FilaDelEntrenadorDelCarnet[]>`
    SELECT u.id::text AS id, u.nombres, u.apellidos, u.dni, f.clave AS foto_clave,
           q.token AS qr_token, q.generado_en AS qr_generado_en, ac.nombre AS academia_nombre
      FROM usuarios u
      JOIN academias ac ON ac.id = u.academia_id
      LEFT JOIN qr_entrenadores q ON q.academia_id = u.academia_id AND q.entrenador_id = u.id
      LEFT JOIN fotos_entrenadores f ON f.academia_id = u.academia_id AND f.entrenador_id = u.id
     WHERE u.academia_id = ${tx.academiaId}::uuid AND u.id = ANY(${[...ids]}::uuid[])
       AND u.rol::text = ${ROL_CON_CARNET} AND u.estado::text = ${ESTADO_CON_CARNET}`;
}

/** El carnet a partir de su fila y su foto ya leída. Se valida con su esquema: si sobrara un campo, falla en lugar de filtrarlo. */
export function armarCarnetDeEntrenador(fila: FilaDelEntrenadorDelCarnet, foto: string | null): CarnetDeEntrenador {
  const generadoEn = fechaDeBaseONula(fila.qr_generado_en);
  return carnetDeEntrenadorSchema.parse({
    academia: { nombre: fila.academia_nombre },
    entrenador: { id: fila.id, nombres: fila.nombres, apellidos: fila.apellidos, dni: fila.dni },
    foto,
    qr:
      fila.qr_token !== null && generadoEn !== null
        ? { contenido: contenidoQrEntrenador(fila.qr_token), generadoEn: generadoEn.toISOString() }
        : null,
  });
}
