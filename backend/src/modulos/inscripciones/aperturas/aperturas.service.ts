import { Inject, Injectable } from '@nestjs/common';
import type { AperturasInscripcion, MesDeApertura } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima, hoyEnLima } from '../../../comun/fechas';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../../infraestructura/reloj';
import { AuditoriaService } from '../../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../../autenticacion/actor-vigente';
import type { SesionVerificada } from '../../autenticacion/tipos';
import { leerConfiguracion } from '../../configuracion';
import {
  inicioDelMesEnLima,
  inicioInscripcionMesSiguiente,
  mesAnterior,
  mesDeTexto,
  mesSiguiente,
  mesSiguienteAbierto,
  textoDelMes,
  ventanaDeRenovacion,
  type MesDeCalendario,
} from '../../mensualidades/dominio/ventana';
import { aperturaFueraDelMesAnterior, mesNoPermitidoParaApertura } from './errores';
import { leerAperturasDe } from './lectura';

/** La restricción única que detiene a dos `PUT` a la vez sobre un mes sin fila: el segundo repite la transacción entera (criterio 15). */
const UNICA_DEL_MES = 'aperturas_inscripcion_academia_id_anio_mes_key';

interface FilaDeApertura {
  id: string;
  abre_el: string | null;
}

/**
 * Las aperturas anticipadas del mes siguiente (spec 031b, D-40; criterios 15, 22 y 23). La academia sale siempre de la sesión. Lo que escribe el administrador es una fecha del mes
 * anterior al que se abre; `null` la quita sin borrar la fila (el rol de la API no tiene `DELETE`).
 */
@Injectable()
export class AperturasService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(AperturasService.name);
  }

  /** `GET /api/inscripciones/aperturas`: M+1 y M+2 con su apertura y su inicio de inscripción, con «ahora» y la configuración de la misma transacción. */
  async listar(academiaId: string): Promise<AperturasInscripcion> {
    return this.baseDatos.conAcademia(academiaId, (tx) => this.leerRespuesta(tx, this.reloj.ahora()));
  }

  /**
   * `PUT /api/inscripciones/aperturas/{mes}`: en una transacción que empieza con `bloquearActorVigente`, valida el mes (M+1 o M+2, 409) y la fecha (un día del mes anterior, 400),
   * bloquea la fila del mes (`FOR UPDATE`) antes de leerla y la crea o la actualiza; audita solo si el valor cambia. Dos `PUT` a la vez sobre un mes sin fila: el segundo choca con la
   * restricción única, la transacción se revierte y se repite entera una vez (la segunda vez la fila existe y se bloquea). No se usa `ON CONFLICT DO NOTHING`.
   */
  async programar(
    sesion: SesionVerificada,
    mes: string,
    abreEl: string | null,
    ip: string | null,
  ): Promise<AperturasInscripcion> {
    const actor = actorDeSesion(sesion);
    for (let intento = 1; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.programarEnTransaccion(tx, actor, mes, abreEl, ip),
        );
      } catch (error) {
        if (intento < 2 && restriccionDeUnicidadViolada(error) === UNICA_DEL_MES) continue;
        throw error;
      }
    }
  }

  private async programarEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    mesPedido: string,
    abreEl: string | null,
    ip: string | null,
  ): Promise<AperturasInscripcion> {
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    const ahora = this.reloj.ahora();
    const enCurso = anioYMesEnLima(ahora);
    const permitidos = [mesSiguiente(enCurso), mesSiguiente(mesSiguiente(enCurso))].map(textoDelMes);
    if (!permitidos.includes(mesPedido)) throw mesNoPermitidoParaApertura(permitidos);
    const mes = mesDeTexto(mesPedido);
    if (abreEl !== null && abreEl.slice(0, 7) !== textoDelMes(mesAnterior(mes))) throw aperturaFueraDelMesAnterior();

    // La fila del mes, bloqueada antes de leerla: dos cambios del mismo mes se encadenan (`FOR UPDATE` aunque no cambie nada).
    const filas = await tx.cliente.$queryRaw<FilaDeApertura[]>`
      SELECT id::text AS id, to_char(abre_el, 'YYYY-MM-DD') AS abre_el
        FROM aperturas_inscripcion
       WHERE academia_id = ${tx.academiaId}::uuid AND anio = ${mes.anio}::smallint AND mes = ${mes.mes}::smallint
         FOR UPDATE`;
    const fila = filas[0];
    const antes = fila?.abre_el ?? null;
    if (antes !== abreEl) {
      let entidadId: string;
      if (fila) {
        await tx.cliente.$executeRaw`
          UPDATE aperturas_inscripcion
             SET abre_el = ${abreEl}::date, actualizado_por = ${actor.id}::uuid, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${fila.id}::uuid`;
        entidadId = fila.id;
      } else {
        const creadas = await tx.cliente.$queryRaw<{ id: string }[]>`
          INSERT INTO aperturas_inscripcion (id, academia_id, anio, mes, abre_el, actualizado_por, creado_en, actualizado_en)
          VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${mes.anio}::smallint, ${mes.mes}::smallint, ${abreEl}::date,
                  ${actor.id}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)
          RETURNING id::text AS id`;
        const creada = creadas[0];
        if (!creada) throw new Error('La inserción de una apertura no devolvió ninguna fila.');
        entidadId = creada.id;
      }
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'APERTURA_INSCRIPCION_ACTUALIZADA',
        entidad: 'apertura_inscripcion',
        entidadId,
        datosAntes: { mes: mesPedido, abreEl: antes },
        datosDespues: { mes: mesPedido, abreEl },
        ip,
      });
    }
    return this.leerRespuesta(tx, ahora);
  }

  /** La respuesta del `GET` con la configuración y las aperturas leídas en la transacción dada. */
  private async leerRespuesta(tx: TransaccionAcademia, ahora: Date): Promise<AperturasInscripcion> {
    const { diasPrioridadRenovacion: dias } = await leerConfiguracion(tx, { registro: this.registro });
    const siguiente = mesSiguiente(ventanaDeRenovacion(ahora, dias).mes);
    const subsiguiente = mesSiguiente(siguiente);
    const aperturas = await leerAperturasDe(tx, [siguiente, subsiguiente]);
    return {
      hoy: hoyEnLima(ahora),
      meses: [
        mesDeApertura(ahora, dias, siguiente, aperturas.get(textoDelMes(siguiente)) ?? null, true),
        mesDeApertura(ahora, dias, subsiguiente, aperturas.get(textoDelMes(subsiguiente)) ?? null, false),
      ],
    };
  }
}

/**
 * Un mes de la respuesta. `ventanaDesde` es el primer día de la ventana del mes anterior a `mes` (con el `dias` de hoy); `inscripcionDesde`, el menor entre ese día y `abreEl`; y solo M+1
 * puede estar `abierta`.
 */
function mesDeApertura(
  ahora: Date,
  dias: number,
  mes: MesDeCalendario,
  abreEl: string | null,
  esElSiguiente: boolean,
): MesDeApertura {
  // La ventana del mes anterior a `mes`: se calcula con un instante dentro de ese mes (el primer día, 00:00 de Lima).
  const ventanaDesde = ventanaDeRenovacion(inicioDelMesEnLima(mesAnterior(mes)), dias).desde;
  return {
    mes: textoDelMes(mes),
    abreEl,
    ventanaDesde,
    inscripcionDesde: esElSiguiente ? inicioInscripcionMesSiguiente(ahora, dias, abreEl) : menor(abreEl, ventanaDesde),
    abierta: esElSiguiente && mesSiguienteAbierto(ahora, dias, abreEl),
  };
}

function menor(abreEl: string | null, ventanaDesde: string): string {
  return abreEl !== null && abreEl < ventanaDesde ? abreEl : ventanaDesde;
}
