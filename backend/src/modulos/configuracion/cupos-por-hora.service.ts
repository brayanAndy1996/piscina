import { Inject, Injectable } from '@nestjs/common';
import {
  BLOQUES,
  type CuposPorHora,
  cuposPorHoraSchema,
  type GuardarCuposPorHora,
  horaFinDe,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { ErrorNegocio } from '../../comun/errores';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearHorasParaCupo, leerCuposPorHora } from '../clases/cupo';
import { contarInscritosPorHora } from '../matriculas';

/** 409: el cupo pedido (o cerrar la hora) deja menos lugares que los inscritos de esas horas; `detalles.horas` las lista todas (criterio 19). */
function cupoMenorQueInscritos(horas: readonly { horaInicio: string; inscritos: number }[]): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CUPO_MENOR_QUE_INSCRITOS',
    'El cupo es menor que los alumnos inscritos en alguna hora. Confirma el cambio para guardarlo: nadie pierde su lugar.',
    { horas },
  );
}

/**
 * Los cupos por hora de la academia (spec 038b, criterios 16 a 19 y 34; D-43 punto 9). La academia sale siempre de la sesión. Escribir toma, en este orden: `bloquearActorVigente` → el consultivo
 * `cupos-por-hora:{academia}` (ordena dos `PUT` y la primera escritura de una hora, que todavía no tiene fila que bloquear) → `bloquearHorasParaCupo` de las horas pedidas → contar → escribir → auditar.
 * Bloquear las horas antes de contar ordena el `PUT` con quien ocupa el último lugar: o entra primero y se cuenta, o entra después y ya ve el cupo nuevo.
 */
@Injectable()
export class CuposPorHoraService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(CuposPorHoraService.name);
  }

  /** Las 15 horas en orden, con su cupo (o `null`) y sus inscritos. Una sola foto de la base, sin bloquear ni escribir. */
  async leer(academiaId: string): Promise<CuposPorHora> {
    const ahora = this.reloj.ahora();
    return this.baseDatos.conAcademia(academiaId, (tx) => this.armar(tx, ahora), { aislamiento: 'RepeatableRead' });
  }

  /** `PUT`: escribe solo las horas enviadas que cambian, todo o nada. Sin cambios, 200 sin escribir ni auditar. */
  async guardar(sesion: SesionVerificada, datos: GuardarCuposPorHora, ip: string | null): Promise<CuposPorHora> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      await tx.cliente.$executeRaw`
        SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${`cupos-por-hora:${tx.academiaId}`}::text, 0))`;
      const pedidos = [...datos.cupos].sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
      await bloquearHorasParaCupo(
        tx,
        pedidos.map((fila) => fila.horaInicio),
      );
      const ahora = this.reloj.ahora();
      const actuales = await leerCuposPorHora(tx);
      const cambios = pedidos.filter((fila) => (actuales.get(fila.horaInicio) ?? null) !== fila.cupo);
      if (cambios.length === 0) return this.armar(tx, ahora);

      // Pide confirmación dejar menos cupo que inscritos al bajarlo, al cerrar la hora o al abrir una cerrada (criterio 19). Subir un cupo abierto, aunque siga por debajo, no quita nada.
      // Aquí solo llegan las horas que cambian: enviar el mismo valor no pide nada.
      const inscritos = await contarInscritosPorHora(
        tx,
        cambios.map((fila) => fila.horaInicio),
        ahora,
      );
      const menores = cambios.filter((fila) => {
        const actual = actuales.get(fila.horaInicio) ?? null;
        const nuevo = fila.cupo ?? 0;
        return (actual === null || nuevo < actual) && nuevo < (inscritos.get(fila.horaInicio) ?? 0);
      });
      if (menores.length > 0 && datos.confirmarCupoMenor !== true) {
        throw cupoMenorQueInscritos(
          menores.map(({ horaInicio }) => ({ horaInicio, inscritos: inscritos.get(horaInicio) ?? 0 })),
        );
      }

      await tx.cliente.$executeRaw`
        INSERT INTO cupos_por_hora (academia_id, hora_inicio, cupo, actualizado_por, creado_en, actualizado_en)
        SELECT ${tx.academiaId}::uuid, f.hora, f.cupo, ${actor.id}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz
          FROM unnest(${cambios.map((fila) => fila.horaInicio)}::time(0)[], ${cambios.map((fila) => fila.cupo)}::smallint[]) AS f(hora, cupo)
        ON CONFLICT (academia_id, hora_inicio) DO UPDATE
          SET cupo = EXCLUDED.cupo, actualizado_por = EXCLUDED.actualizado_por, actualizado_en = EXCLUDED.actualizado_en`;
      const confirmadas = new Set(menores.map((fila) => fila.horaInicio));
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CUPOS_POR_HORA_ACTUALIZADOS',
        entidad: 'cupos_por_hora',
        entidadId: tx.academiaId,
        datosAntes: {
          cupos: cambios.map(({ horaInicio }) => ({ horaInicio, cupo: actuales.get(horaInicio) ?? null })),
        },
        datosDespues: {
          cupos: cambios.map(({ horaInicio, cupo }) => ({
            horaInicio,
            cupo,
            ...(confirmadas.has(horaInicio)
              ? { inscritos: inscritos.get(horaInicio) ?? 0, confirmacion: 'CUPO_MENOR_QUE_INSCRITOS' }
              : {}),
          })),
        },
        ip,
      });
      return this.armar(tx, ahora);
    });
  }

  private async armar(tx: TransaccionAcademia, ahora: Date): Promise<CuposPorHora> {
    const cupos = await leerCuposPorHora(tx);
    const inscritos = await contarInscritosPorHora(tx, null, ahora);
    return cuposPorHoraSchema.parse({
      cupos: BLOQUES.map((horaInicio) => ({
        horaInicio,
        horaFin: horaFinDe(horaInicio),
        cupo: cupos.get(horaInicio) ?? null,
        inscritos: inscritos.get(horaInicio) ?? 0,
      })),
    });
  }
}
