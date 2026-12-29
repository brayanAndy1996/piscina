import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { leerCuentaDelAlumno } from './lectura';

/**
 * Guarda el bloqueo de quien, estando bloqueado, paga (spec 043a, criterio 11; DT-1): pagar no reactiva la cuenta. Sin Nest, dentro de la transacción de quien llama, **antes** de escribir el pago
 * que la abriría. Precondiciones: el alumno ya está bloqueado con `FOR UPDATE` (así dos pagos no guardan dos) y `ahora` es el de la operación, leído después de los bloqueos. Si no le toca estar
 * bloqueado, o ya hay un bloqueo abierto, no hace nada.
 */
export async function guardarBloqueoSiCorresponde(
  tx: TransaccionAcademia,
  alumnoId: string,
  ahora: Date,
): Promise<void> {
  const cuenta = await leerCuentaDelAlumno(tx, alumnoId, ahora);
  if (cuenta === null || cuenta.estado !== 'BLOQUEADA' || cuenta.hechos.bloqueo !== null) return;
  // Lo pagado al bloquearse: el último día del último mes pagado; nulo si no tenía ninguno (L salió de una liberación).
  const pagadoHasta = cuenta.hechos.ultimoMesPagado === null ? null : cuenta.ultimoDiaCubierto;
  await tx.cliente.$executeRaw`
    INSERT INTO bloqueos_cuenta (academia_id, alumno_id, bloqueada_desde, pagado_hasta, creado_en)
    VALUES (${tx.academiaId}::uuid, ${alumnoId}::uuid, ${cuenta.bloqueadaDesde}::date, ${pagadoHasta}::date, ${ahora}::timestamptz)
    ON CONFLICT DO NOTHING`;
}
