import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { FotoTipo } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { reemplazarFoto } from '../inscripciones';
import { ESTADO_CON_CARNET, esEntrenadorConCarnet, ROL_CON_CARNET } from './entrenador-con-carnet';
import { entrenadorNoEncontrado } from './errores';

/** Desde dónde se subió la foto: la del propio entrenador o la que pone el personal (047a, criterio 14). */
export type OrigenDeLaFotoDeEntrenador = 'PROPIA' | 'PERSONAL';

/**
 * La foto del entrenador (spec 047a, criterios 9 a 14): la suya (`PUT /api/mi-carnet-entrenador/foto`) o la que pone el personal (`PUT /api/carnets/entrenadores/{id}/foto`). Orden de las comprobaciones, el de la
 * 008b: las de la sesión, el permiso, el tipo y el tamaño ya las decidieron el middleware, el guard y el lector binario; aquí siguen:
 *
 * 1. Una transacción corta, sin archivos: `bloquearActorVigente` (401) y el entrenador (404 `NO_ENCONTRADO` si no es un `ENTRENADOR` `ACTIVO` de la academia).
 * 2. `reemplazarFoto` (la función común con la foto del alumno): la imagen (400), el archivo y la transacción de escritura, con `bloquearActorVigente` sobre el actor y el entrenador (`FOR UPDATE`, también
 *    cuando son la misma persona: la fila de `usuarios` es el bloqueo, porque la de la foto puede no existir todavía), la fila de `fotos_entrenadores` y la auditoría `ENTRENADOR_FOTO_ACTUALIZADA`.
 */
@Injectable()
export class FotoEntrenadorService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(FotoEntrenadorService.name);
  }

  async subir(
    sesion: SesionVerificada,
    idPedido: string,
    cuerpo: Buffer,
    tipo: FotoTipo,
    origen: OrigenDeLaFotoDeEntrenador,
    ip: string | null,
  ): Promise<void> {
    const actor = actorDeSesion(sesion);
    const bloqueo = { id: actor.id, versionToken: actor.versionToken };
    const opciones = { registro: this.registro, ip };

    // Comprobación previa (actor vigente y 404), sin tocar archivos.
    const entrenadorId = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(tx, bloqueo, opciones);
      if (!PATRON_UUID.test(idPedido)) throw entrenadorNoEncontrado();
      const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM usuarios
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${idPedido}::uuid
           AND rol::text = ${ROL_CON_CARNET} AND estado::text = ${ESTADO_CON_CARNET}`;
      if (!filas[0]) throw entrenadorNoEncontrado();
      return filas[0].id;
    });

    const version = randomUUID();
    const clave = `academias/${actor.academiaId}/entrenadores/${entrenadorId}/foto-${version}.jpg`;
    await reemplazarFoto(
      { baseDatos: this.baseDatos, reloj: this.reloj, almacen: this.almacen, registro: this.registro },
      {
        academiaId: actor.academiaId,
        clave,
        cuerpo,
        tipo,
        mensajeGuardada: 'Foto del entrenador guardada',
        mensajeSinGuardar: 'No se pudo guardar la foto del entrenador.',
        confirmar: async (tx) => {
          const { objetivo } = await bloquearActorVigente(tx, bloqueo, { ...opciones, objetivoId: entrenadorId });
          if (!esEntrenadorConCarnet(objetivo)) throw entrenadorNoEncontrado();
          const anterior = await this.claveGuardada(tx, entrenadorId);
          // «Ahora» después de los bloqueos (DT-10 de la 007).
          return { anterior, ahora: this.reloj.ahora() };
        },
        escribir: async (tx, ahora, anterior) => {
          await tx.cliente.$executeRaw`
            INSERT INTO fotos_entrenadores (academia_id, entrenador_id, clave, version, actualizado_en, actualizado_por)
            VALUES (${tx.academiaId}::uuid, ${entrenadorId}::uuid, ${clave}, ${version}::uuid, ${ahora}::timestamptz, ${actor.id}::uuid)
            ON CONFLICT (academia_id, entrenador_id)
            DO UPDATE SET clave = EXCLUDED.clave, version = EXCLUDED.version,
                          actualizado_en = EXCLUDED.actualizado_en, actualizado_por = EXCLUDED.actualizado_por`;
          await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
            actorTipo: 'USUARIO',
            actorId: actor.id,
            accion: 'ENTRENADOR_FOTO_ACTUALIZADA',
            entidad: 'usuario',
            entidadId: entrenadorId,
            datosAntes: { tieneFoto: anterior !== null },
            datosDespues: { tieneFoto: true, origen },
            ip,
          });
        },
        // Confirmación incierta: primero la fila del entrenador, que la transacción de escritura tiene bloqueada. Un bloqueo sobre `fotos_entrenadores` no esperaría a una primera foto sin confirmar, porque
        // esa fila todavía no se ve, y se borraría un archivo que sí quedó.
        leerClaveGuardada: async (tx) => {
          await tx.cliente.$queryRaw`
            SELECT id FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ${entrenadorId}::uuid FOR SHARE`;
          return this.claveGuardada(tx, entrenadorId);
        },
      },
    );
  }

  private async claveGuardada(tx: TransaccionAcademia, entrenadorId: string): Promise<string | null> {
    const filas = await tx.cliente.$queryRaw<{ clave: string }[]>`
      SELECT clave FROM fotos_entrenadores
       WHERE academia_id = ${tx.academiaId}::uuid AND entrenador_id = ${entrenadorId}::uuid`;
    return filas[0]?.clave ?? null;
  }
}
