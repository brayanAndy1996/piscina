import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { ESTADO_CON_CARNET, ROL_CON_CARNET } from './entrenador-con-carnet';

/**
 * Quién entra en «descargar todos» (spec 047b, criterios 29 y 31) y en qué orden (criterio 36). La usan el resumen y la descarga: no leen nada más que lo necesario
 * para ordenar y contar, y ningún archivo.
 */
export interface PersonaDelLote {
  readonly id: string;
  readonly nombres: string;
  readonly apellidos: string;
  readonly tieneFoto: boolean;
  readonly tieneQr: boolean;
}

export interface QuienEntra {
  /** Quien tiene una matrícula `VIGENTE` del mes en curso, sea cual sea su `alumnos.estado`, salvo `CLIENTE`: no tiene carnet (RN-05, DT-15). */
  readonly alumnos: PersonaDelLote[];
  /** Los entrenadores con carnet; van después de los alumnos. */
  readonly entrenadores: PersonaDelLote[];
}

interface FilaDePersona {
  id: string;
  nombres: string;
  apellidos: string;
  tiene_foto: boolean;
  tiene_qr: boolean;
}

const COLADOR = new Intl.Collator('es');

function ordenadas(filas: readonly FilaDePersona[]): PersonaDelLote[] {
  return filas
    .map((fila) => ({
      id: fila.id,
      nombres: fila.nombres,
      apellidos: fila.apellidos,
      tieneFoto: fila.tiene_foto,
      tieneQr: fila.tiene_qr,
    }))
    .sort(
      (a, b) =>
        COLADOR.compare(a.apellidos, b.apellidos) || COLADOR.compare(a.nombres, b.nombres) || a.id.localeCompare(b.id),
    );
}

export async function leerQuienEntra(tx: TransaccionAcademia, anio: number, mes: number): Promise<QuienEntra> {
  const alumnos = await tx.cliente.$queryRaw<FilaDePersona[]>`
    SELECT a.id::text AS id, a.nombres, a.apellidos, (a.foto_clave IS NOT NULL) AS tiene_foto,
           (a.qr_token IS NOT NULL AND a.qr_generado_en IS NOT NULL) AS tiene_qr
      FROM alumnos a
     WHERE a.academia_id = ${tx.academiaId}::uuid AND a.estado <> 'CLIENTE'
       AND EXISTS (SELECT 1 FROM matriculas m
                    WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = a.id
                      AND m.estado = 'VIGENTE' AND m.anio = ${anio} AND m.mes = ${mes})`;
  const entrenadores = await tx.cliente.$queryRaw<FilaDePersona[]>`
    SELECT u.id::text AS id, u.nombres, u.apellidos, (f.clave IS NOT NULL) AS tiene_foto, (q.token IS NOT NULL) AS tiene_qr
      FROM usuarios u
      LEFT JOIN qr_entrenadores q ON q.academia_id = u.academia_id AND q.entrenador_id = u.id
      LEFT JOIN fotos_entrenadores f ON f.academia_id = u.academia_id AND f.entrenador_id = u.id
     WHERE u.academia_id = ${tx.academiaId}::uuid AND u.rol::text = ${ROL_CON_CARNET} AND u.estado::text = ${ESTADO_CON_CARNET}`;
  return { alumnos: ordenadas(alumnos), entrenadores: ordenadas(entrenadores) };
}

/** La clave del logo de la academia, o `null` sin logo. No lee el archivo. */
export async function leerClaveDeLogo(tx: TransaccionAcademia): Promise<string | null> {
  const filas = await tx.cliente.$queryRaw<{ clave: string }[]>`
    SELECT clave FROM logos_academia WHERE academia_id = ${tx.academiaId}::uuid AND clave IS NOT NULL`;
  return filas[0]?.clave ?? null;
}
