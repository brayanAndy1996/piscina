import { Injectable } from '@nestjs/common';
import {
  type AlcanceDeReporte,
  type NombreDeReporte,
  type RespuestaOpcionesDeReportes,
  respuestaOpcionesDeReportesSchema,
} from '@aquagestion/contratos';
import { BaseDatos } from '../../infraestructura/prisma';
import type { SesionVerificada } from '../autenticacion/tipos';
import { type ConsultaCruda, resolverOpciones } from './acceso';

/**
 * Los reportes que cada alcance puede ver, en el orden de la tabla del criterio 1. R8 lo ven los dos alcances; R9 y R14 (033b) y las inscripciones en línea (044), solo `TODO`.
 */
const REPORTES_POR_ALCANCE: Readonly<Record<AlcanceDeReporte, readonly NombreDeReporte[]>> = {
  TODO: [
    'INGRESOS',
    'INGRESOS_DIARIOS',
    'CIERRES_CAJA',
    'PAGOS_YAPE_TRANSFERENCIA',
    'AJUSTES_DE_MONTO',
    'PAGOS_ENTRENADORES',
    'INSCRIPCIONES_EN_LINEA',
  ],
  SU_CAJA: ['INGRESOS', 'INGRESOS_DIARIOS', 'CIERRES_CAJA', 'PAGOS_YAPE_TRANSFERENCIA'],
};

const colador = new Intl.Collator('es');
const porApellidosYNombres = <T extends { nombres: string; apellidos: string }>(lista: readonly T[]): T[] =>
  [...lista].sort((a, b) => colador.compare(a.apellidos, b.apellidos) || colador.compare(a.nombres, b.nombres));

interface FilaDePersona {
  id: string;
  nombres: string;
  apellidos: string;
}

/**
 * `GET /api/reportes/opciones` (spec 033, criterio 40; DT-11): lo que cada alcance puede elegir en los filtros. Una sola lectura `REPEATABLE READ` de la academia de la sesión,
 * sin bloqueos ni auditoría. Para `TODO`: los administradores y secretarias (activos o no), los planes, los entrenadores y quienes hicieron algún ajuste de monto (039, criterio
 * 13); para `SU_CAJA`: solo ella, los planes y dos listas vacías. Nunca el DNI ni nada de otra academia.
 */
@Injectable()
export class OpcionesDeReportesService {
  constructor(private readonly baseDatos: BaseDatos) {}

  async leer(sesion: SesionVerificada, cruda: ConsultaCruda): Promise<RespuestaOpcionesDeReportes> {
    const alcance = resolverOpciones(sesion, cruda);
    const lectura = await this.baseDatos.conAcademia(
      sesion.usuario.academiaId,
      async (tx) => {
        const personas =
          alcance === 'TODO'
            ? await tx.cliente.$queryRaw<FilaDePersona[]>`
                SELECT id::text AS id, nombres, apellidos FROM usuarios
                 WHERE academia_id = ${tx.academiaId}::uuid AND rol IN ('ADMIN'::rol_usuario, 'SECRETARIA'::rol_usuario)`
            : await tx.cliente.$queryRaw<FilaDePersona[]>`
                SELECT id::text AS id, nombres, apellidos FROM usuarios
                 WHERE academia_id = ${tx.academiaId}::uuid AND id = ${sesion.usuario.id}::uuid`;
        const planes = await tx.cliente.$queryRaw<{ id: string; nombre: string; activo: boolean }[]>`
          SELECT id::text AS id, nombre, activo FROM planes WHERE academia_id = ${tx.academiaId}::uuid`;
        const entrenadores =
          alcance === 'TODO'
            ? await tx.cliente.$queryRaw<FilaDePersona[]>`
                SELECT id::text AS id, nombres, apellidos FROM usuarios
                 WHERE academia_id = ${tx.academiaId}::uuid AND rol = 'ENTRENADOR'::rol_usuario`
            : [];
        const ajustadores =
          alcance === 'TODO'
            ? await tx.cliente.$queryRaw<FilaDePersona[]>`
                SELECT u.id::text AS id, u.nombres, u.apellidos FROM usuarios u
                 WHERE u.academia_id = ${tx.academiaId}::uuid
                   AND EXISTS (SELECT 1 FROM cobros c WHERE c.academia_id = u.academia_id AND c.ajustado_por = u.id)`
            : [];
        return { personas, planes, entrenadores, ajustadores };
      },
      { aislamiento: 'RepeatableRead' },
    );
    return respuestaOpcionesDeReportesSchema.parse({
      reportes: [...REPORTES_POR_ALCANCE[alcance]],
      personas: porApellidosYNombres(lectura.personas),
      planes: [...lectura.planes].sort((a, b) => colador.compare(a.nombre, b.nombre)),
      entrenadores: porApellidosYNombres(lectura.entrenadores),
      ajustadores: porApellidosYNombres(lectura.ajustadores),
    });
  }
}
