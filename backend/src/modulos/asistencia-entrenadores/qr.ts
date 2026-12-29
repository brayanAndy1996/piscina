import { randomBytes } from 'node:crypto';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/** El token del QR de un entrenador: 32 bytes al azar en base64url (43 caracteres), sin ningún dato de la persona. */
export const nuevoTokenDeQr = (): string => randomBytes(32).toString('base64url');

/** Le da su QR a un entrenador que todavía no lo tiene, dentro de la transacción que crea su cuenta (criterio 3). */
export async function crearQrDeEntrenador(tx: TransaccionAcademia, entrenadorId: string, ahora: Date): Promise<void> {
  await tx.cliente.$executeRaw`
    INSERT INTO qr_entrenadores (academia_id, entrenador_id, token, generado_en)
    VALUES (${tx.academiaId}::uuid, ${entrenadorId}::uuid, ${nuevoTokenDeQr()}, ${ahora}::timestamptz)`;
}
