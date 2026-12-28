import { Injectable } from '@nestjs/common';
import {
  consultaOpcionesDeAuditoriaSchema,
  respuestaOpcionesDeAuditoriaSchema,
  type RespuestaOpcionesDeAuditoria,
  type RolUsuario,
  TIPOS_DE_AUDITORIA,
} from '@aquagestion/contratos';
import { ValidarCon } from '../../comun/validacion';
import { BaseDatos } from '../../infraestructura/prisma';
import type { SesionVerificada } from '../autenticacion/tipos';
import { NOMBRE_DE_ROL } from './dominio/catalogo';

const colador = new Intl.Collator('es');

/**
 * `GET /api/auditoria/opciones` (spec 036, criterio 18): los tipos con su nombre y las personas del personal de la academia, también las inactivas, sin DNI. El alumno
 * se busca con el buscador de los reportes. Sin parámetros, solo lectura.
 */
@Injectable()
export class OpcionesDeAuditoriaService {
  constructor(private readonly baseDatos: BaseDatos) {}

  async leer(
    sesion: SesionVerificada,
    cruda: Record<string, string | string[]>,
  ): Promise<RespuestaOpcionesDeAuditoria> {
    new ValidarCon(consultaOpcionesDeAuditoriaSchema).transform(cruda);
    const personas = await this.baseDatos.conAcademia(
      sesion.usuario.academiaId,
      (tx) => tx.cliente.$queryRaw<
        { id: string; nombres: string; apellidos: string; rol: RolUsuario; activo: boolean }[]
      >`
        SELECT id::text AS id, nombres, apellidos, rol::text AS rol, (estado = 'ACTIVO'::estado_usuario) AS activo
          FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND rol <> 'ALUMNO'::rol_usuario`,
      { aislamiento: 'RepeatableRead' },
    );
    return respuestaOpcionesDeAuditoriaSchema.parse({
      tipos: TIPOS_DE_AUDITORIA,
      personas: [...personas]
        .sort((a, b) => colador.compare(a.apellidos, b.apellidos) || colador.compare(a.nombres, b.nombres))
        .map((persona) => ({ ...persona, rol: NOMBRE_DE_ROL[persona.rol] })),
    });
  }
}
