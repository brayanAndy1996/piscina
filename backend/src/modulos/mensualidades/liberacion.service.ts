import { Inject, Injectable } from '@nestjs/common';
import type { LiberarMeses, RespuestaLiberarMeses } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearHorasParaCupo } from '../clases';
import { solicitudInvalida } from '../inscripciones/errores';
import { leerDiasYHorasDeMatriculas } from '../matriculas';
import { indiceDeMes } from './dominio/meses';
import { mesDeTexto, textoDelMes } from './dominio/ventana';
import { sinMesesPagados } from './errores';
import { leerAlumno } from './lectura';
import { bloquearAlumno } from './nucleo';

export const ACCION_MESES_LIBERADOS = 'MESES_PAGADOS_LIBERADOS';

interface MatriculaParaLiberar {
  id: string;
  anio: number;
  mes: number;
  estado: string;
  liberada: boolean;
}

/**
 * «Liberar meses» (spec 039c, criterio 45; P-4; D-23): el administrador cancela las matrículas `VIGENTE` desde un mes posterior a M. El lugar queda libre en esos meses y tampoco queda apartado como reserva (la
 * matrícula queda con `liberada_en`, que escribe un disparador con el `actualizado_en` de esta operación; `titularesDelMesSql` la mira). El pago, el ticket, la caja y los reportes de dinero no cambian: si se
 * devuelve dinero, es un egreso aparte. Los meses en verificación no se tocan.
 *
 * Una transacción con el orden de bloqueos de la 039c: `bloquearActorVigente` → el alumno con `FOR UPDATE` → sus matrículas con `FOR UPDATE`, por id → las horas de las que se liberan
 * (`bloquearHorasParaCupo`, en una sola llamada) → «ahora» → decisiones → escrituras y auditoría. Repetirlo no escribe ni audita (`mesesLiberados: []`); sin ningún mes pagado que liberar, 409.
 */
@Injectable()
export class LiberacionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(LiberacionService.name);
  }

  async liberar(
    sesion: SesionVerificada,
    alumnoIdPedido: string,
    datos: LiberarMeses,
    ip: string | null,
  ): Promise<RespuestaLiberarMeses> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, (tx) =>
      this.enTransaccion(tx, actor, alumnoIdPedido, datos, ip),
    );
  }

  private async enTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    alumnoIdPedido: string,
    datos: LiberarMeses,
    ip: string | null,
  ): Promise<RespuestaLiberarMeses> {
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    const alumno = await bloquearAlumno(tx, (await leerAlumno(tx, alumnoIdPedido)).id);
    const matriculas = await tx.cliente.$queryRaw<MatriculaParaLiberar[]>`
      SELECT id::text AS id, anio::int AS anio, mes::int AS mes, estado::text AS estado, (liberada_en IS NOT NULL) AS liberada
        FROM matriculas
       WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumno.id}::uuid
       ORDER BY id
         FOR UPDATE`;
    const desde = indiceDeMes(mesDeTexto(datos.desde));
    const posteriores = matriculas.filter((m) => indiceDeMes(m) >= desde);
    const aLiberar = posteriores.filter((m) => m.estado === 'VIGENTE').sort((a, b) => indiceDeMes(a) - indiceDeMes(b));
    const horas = await leerDiasYHorasDeMatriculas(
      tx,
      aLiberar.map((m) => m.id),
    );
    await bloquearHorasParaCupo(
      tx,
      horas.map((fila) => fila.horaInicio),
    );
    // «Ahora», después de todos los bloqueos.
    const ahora = this.reloj.ahora();
    if (desde <= indiceDeMes(anioYMesEnLima(ahora))) {
      throw solicitudInvalida([
        { campo: 'desde', mensaje: 'Solo se pueden liberar meses posteriores al mes en curso.' },
      ]);
    }
    if (aLiberar.length === 0) {
      // Repetir una liberación responde 200 sin escribir; no haber tenido nada que liberar, 409 (DT-16).
      if (posteriores.some((m) => m.liberada)) return { mesesLiberados: [] };
      throw sinMesesPagados();
    }
    const ids = aLiberar.map((m) => m.id);
    // La app no escribe `liberada_en`: un disparador la toma de `actualizado_en` en el paso de `VIGENTE` a `CANCELADA`.
    const canceladas = await tx.cliente.$executeRaw`
      UPDATE matriculas SET estado = 'CANCELADA'::estado_matricula, actualizado_en = ${ahora}::timestamptz
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${ids}::uuid[]) AND estado = 'VIGENTE'::estado_matricula`;
    if (canceladas !== ids.length) throw new Error('No se liberaron todas las matrículas bloqueadas.');
    const mesesLiberados = aLiberar.map(textoDelMes);
    await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: ACCION_MESES_LIBERADOS,
      entidad: 'alumno',
      entidadId: alumno.id,
      motivo: datos.motivo,
      datosDespues: { desde: datos.desde, meses: mesesLiberados, matriculaIds: ids },
      ip,
    });
    return { mesesLiberados };
  }
}
