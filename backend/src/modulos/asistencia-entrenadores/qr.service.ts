import { Inject, Injectable } from '@nestjs/common';
import {
  contenidoQrEntrenador,
  type MiQrDeEntrenador,
  miQrDeEntrenadorSchema,
  type QrEntrenadorRegenerado,
  type RegenerarQrEntrenador,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { fechaDeBase, fechaDeBaseONula } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { noEncontrado } from './errores';
import { nuevoTokenDeQr } from './qr';

/** «Mi QR» del entrenador y la regeneración por recepción (spec 035a, criterios 4 y 5). El token solo sale por «Mi QR»; no va a la auditoría ni al registro técnico. */
@Injectable()
export class QrEntrenadorService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
    private readonly auditoria: AuditoriaService,
  ) {
    this.registro.setContext(QrEntrenadorService.name);
  }

  /** El nombre y el QR del entrenador de la sesión; `qr: null` si todavía no tiene. No escribe. */
  miQr(academiaId: string, entrenadorId: string): Promise<MiQrDeEntrenador> {
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const filas = await tx.cliente.$queryRaw<
        { nombres: string; apellidos: string; token: string | null; generado_en: Date | null }[]
      >`
        SELECT u.nombres, u.apellidos, q.token, q.generado_en
          FROM usuarios u
          LEFT JOIN qr_entrenadores q ON q.academia_id = u.academia_id AND q.entrenador_id = u.id
         WHERE u.academia_id = ${tx.academiaId}::uuid AND u.id = ${entrenadorId}::uuid`;
      const fila = filas[0];
      if (!fila) throw noEncontrado();
      const generadoEn = fechaDeBaseONula(fila.generado_en);
      return miQrDeEntrenadorSchema.parse({
        entrenador: { nombres: fila.nombres, apellidos: fila.apellidos },
        qr:
          fila.token === null || generadoEn === null
            ? null
            : { contenido: contenidoQrEntrenador(fila.token), generadoEn: generadoEn.toISOString() },
      });
    });
  }

  /**
   * Cambia el QR de un entrenador (o se lo crea): el anterior deja de servir al confirmar. La misma clave no lo cambia otra vez. La fila del usuario se bloquea, así que una lectura que espera ve el QR nuevo.
   */
  regenerar(
    sesion: SesionVerificada,
    entrenadorId: string,
    datos: RegenerarQrEntrenador,
    ip: string | null,
  ): Promise<QrEntrenadorRegenerado> {
    const actor = actorDeSesion(sesion);
    const clave = datos.claveIdempotencia.toLowerCase();
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      const { objetivo } = await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { objetivoId: entrenadorId, registro: this.registro, ip },
      );
      if (!PATRON_UUID.test(entrenadorId) || objetivo?.rol !== 'ENTRENADOR') throw noEncontrado();
      const actuales = await tx.cliente.$queryRaw<{ clave: string | null; generado_en: Date }[]>`
        SELECT clave_idempotencia::text AS clave, generado_en FROM qr_entrenadores
         WHERE academia_id = ${tx.academiaId}::uuid AND entrenador_id = ${objetivo.id}::uuid`;
      const actual = actuales[0];
      if (actual?.clave === clave) return { generadoEn: fechaDeBase(actual.generado_en).toISOString() };
      const ahora = this.reloj.ahora();
      await tx.cliente.$executeRaw`
        INSERT INTO qr_entrenadores (academia_id, entrenador_id, token, generado_en, clave_idempotencia)
        VALUES (${tx.academiaId}::uuid, ${objetivo.id}::uuid, ${nuevoTokenDeQr()}, ${ahora}::timestamptz, ${clave}::uuid)
        ON CONFLICT (academia_id, entrenador_id)
        DO UPDATE SET token = EXCLUDED.token, generado_en = EXCLUDED.generado_en, clave_idempotencia = EXCLUDED.clave_idempotencia`;
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'QR_ENTRENADOR_REGENERADO',
        entidad: 'usuario',
        entidadId: objetivo.id,
        motivo: datos.motivo,
        datosDespues: { generadoEn: ahora.toISOString() },
        ip,
      });
      return { generadoEn: ahora.toISOString() };
    });
  }
}
