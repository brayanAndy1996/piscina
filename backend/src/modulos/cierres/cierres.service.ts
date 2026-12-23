import { Inject, Injectable } from '@nestjs/common';
import type {
  AnularCierre,
  Cierre,
  ConsultaCierres,
  DetalleCierre,
  RegistrarCierre,
  RespuestaCierres,
} from '@aquagestion/contratos';
import { DIAS_MAXIMOS_DEL_RANGO_DE_CIERRES, TOPE_DE_LA_LISTA_DE_CIERRES } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
// DT-25: se importa del archivo y no del `index.ts` de `recuperables`, que importa `cierres` (DT-13).
import { bloquearAgendadasDeLaFranja, cancelarAgendadasPorElCierre } from '../recuperables/cancelar-por-cierre';
import { bloquearCierresExclusivo } from './bloqueo';
import { diasEntre, sumarDias, sumarDiasAcotado } from './dominio/calendario';
import { cierreYaEmpezo as yaEmpezo, motivoDeCierreNoPermitido } from './dominio/permitido';
import { intervaloDelCierre, seCruzan } from './dominio/franja';
import {
  cierreNoPermitido,
  cierreSuperpuesto,
  cierreYaEmpezo,
  claveYaUsada,
  noEncontrado,
  recuperacionEnElCierre,
  recuperacionYaEmpezo,
  solicitudInvalida,
} from './errores';
import { recuperacionYaEmpezo as ventanaYaEmpezo } from './dominio/recuperacion';
import {
  leerCierre,
  leerCierresDelRango,
  leerCierresVigentesDelDia,
  leerCierrePorClave,
  leerClasesAfectadas,
  leerHorariosSinClaseAfectados,
  leerParticularesAfectadas,
  leerRecuperacionesDelCierre,
  leerRecuperacionesQueSeCruzan,
} from './lectura';

/** La restricción única que, al chocar, dice que la clave del registro ya se usó (criterio 7). */
const RESTRICCION_DE_LA_CLAVE = 'cierres_academia_id_clave_idempotencia_key';

/** El ancho del rango por omisión (primer día del mes a hoy + 92), en días, para el extremo que falta cuando solo viene uno (como la 016). */
const ANCHO_DEL_RANGO_POR_OMISION = 123;

/** Si el cierre es el mismo pedido de un registro anterior con la misma clave (criterio 7): la misma fecha, franja, motivo y detalle. */
function esElMismoPedido(previo: Cierre, datos: RegistrarCierre): boolean {
  return (
    previo.fecha === datos.fecha &&
    previo.todoElDia === datos.todoElDia &&
    previo.horaInicio === (datos.horaInicio ?? null) &&
    previo.horaFin === (datos.horaFin ?? null) &&
    previo.motivo === datos.motivo &&
    previo.detalle === (datos.detalle ?? null)
  );
}

/**
 * Los días de cierre (spec 017a, criterios 7 a 12; HU-41, RN-22, RN-33). La academia sale siempre de la sesión. Registrar y anular corren con `conAcademia` y toman, en este orden (criterio 16,
 * DT-16): `bloquearActorVigente` (`usuarios`: el actor) → el bloqueo consultivo exclusivo de los cierres de la academia → la clave → (018b, criterio 35) las agendadas de la franja: sus alumnos y ellas con
 * `FOR UPDATE` → «ahora» (`RELOJ`, después de bloquear) → las decisiones → la escritura → la cancelación de esas agendadas → la auditoría. Sin agendadas en la franja no toman ninguna fila después del consultivo: solo
 * leen y escriben filas de `cierres`; anular nunca toma filas de agendadas (no revive nada). Un rechazo no escribe ni audita; un 200 sin cambios, tampoco. Un cierre no toca
 * asistencias, faltas, matrículas ni clases particulares: afecta a lo que se decide después (el marcado, el registro posterior, la tarea de faltas y las particulares), que lo leen con el bloqueo compartido.
 */
@Injectable()
export class CierresService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(CierresService.name);
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // Lecturas (criterios 11 y 12): sin bloqueos, sin escribir y sin auditar
  // -------------------------------------------------------------------------------------------------------------------------------

  /**
   * `GET /api/cierres` (criterio 11): los cierres con fecha en el rango, por omisión del primer día del mes en curso a hoy más 92 días; con un solo extremo, el otro está a 123 días; `desde ≤ hasta`
   * y como mucho 366 días de ancho (un rango que no cumple es un 400 en `hasta`).
   */
  async listar(academiaId: string, consulta: ConsultaCierres): Promise<RespuestaCierres> {
    const hoy = hoyEnLima(this.reloj.ahora());
    const desde =
      consulta.desde ??
      (consulta.hasta === undefined
        ? `${hoy.slice(0, 7)}-01`
        : sumarDiasAcotado(consulta.hasta, -ANCHO_DEL_RANGO_POR_OMISION));
    const hasta =
      consulta.hasta ??
      (consulta.desde === undefined
        ? sumarDias(hoy, 92)
        : sumarDiasAcotado(consulta.desde, ANCHO_DEL_RANGO_POR_OMISION));
    const dias = diasEntre(desde, hasta);
    if (dias < 0) {
      throw solicitudInvalida([{ campo: 'hasta', mensaje: 'La fecha final no puede ser anterior a la inicial.' }]);
    }
    if (dias > DIAS_MAXIMOS_DEL_RANGO_DE_CIERRES) {
      throw solicitudInvalida([
        { campo: 'hasta', mensaje: `El rango no puede pasar de ${DIAS_MAXIMOS_DEL_RANGO_DE_CIERRES} días.` },
      ]);
    }
    const { cierres, hayMas } = await this.baseDatos.conAcademia(academiaId, (tx) =>
      leerCierresDelRango(tx, { desde, hasta }, TOPE_DE_LA_LISTA_DE_CIERRES),
    );
    return { desde, hasta, cierres, hayMas };
  }

  /** `GET /api/cierres/{id}` (criterio 12): el cierre con sus clases, particulares y horarios sin clase (038a, criterio 10) afectados; un cierre anulado responde sus datos con las listas vacías. */
  async detalle(academiaId: string, id: string): Promise<DetalleCierre> {
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const cierre = await leerCierre(tx, id);
      if (cierre === null) throw noEncontrado();
      if (cierre.estado === 'ANULADO') return { cierre, clases: [], clasesParticulares: [], horariosSinClase: [] };
      const ahora = this.reloj.ahora();
      const clases = await leerClasesAfectadas(tx, cierre, ahora);
      const clasesParticulares = await leerParticularesAfectadas(tx, cierre);
      const horariosSinClase = await leerHorariosSinClaseAfectados(tx, cierre, ahora);
      return { cierre, clases, clasesParticulares, horariosSinClase };
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/cierres (criterio 7)
  // -------------------------------------------------------------------------------------------------------------------------------

  /** 201 con el cierre nuevo; 200 con el mismo cierre si la clave y el pedido ya se usaron (doble clic o reintento). */
  async registrar(
    sesion: SesionVerificada,
    datos: RegistrarCierre,
    ip: string | null,
  ): Promise<{ cierre: Cierre; creado: boolean }> {
    const actor = actorDeSesion(sesion);
    try {
      return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
        this.registrarEnTransaccion(tx, actor, datos, ip),
      );
    } catch (error) {
      // Con el consultivo exclusivo no hay dos registros a la vez; esto solo cubre un registro hecho fuera de la API con la misma clave.
      if (restriccionDeUnicidadViolada(error) === RESTRICCION_DE_LA_CLAVE) throw claveYaUsada();
      throw error;
    }
  }

  private async registrarEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    datos: RegistrarCierre,
    ip: string | null,
  ): Promise<{ cierre: Cierre; creado: boolean }> {
    // 1. El actor sigue vigente: su 401 gana a cualquier 404 o 409.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // 2. El consultivo exclusivo de los cierres de la academia: ordena los registros y las anulaciones, y espera a los marcados y a las faltas en curso.
    await bloquearCierresExclusivo(tx);
    // 3. La clave de idempotencia: antes que la fecha, el cruce y el resto.
    const previo = await leerCierrePorClave(tx, datos.claveIdempotencia);
    if (previo !== null) {
      if (!esElMismoPedido(previo, datos)) throw claveYaUsada();
      return { cierre: previo, creado: false };
    }
    // 3b. [018b, criterio 35, DT-25] Las agendadas `AGENDADA` sin asistencia de la franja, que este cierre va a cancelar: los alumnos y después ellas con `FOR UPDATE`, antes de «ahora». Sin agendadas en la
    // franja no bloquea ninguna fila. Si el registro se rechaza más abajo, la transacción se revierte y no queda nada.
    const franja = {
      fecha: datos.fecha,
      todoElDia: datos.todoElDia,
      horaInicio: datos.horaInicio ?? null,
      horaFin: datos.horaFin ?? null,
    };
    const agendadas = await bloquearAgendadasDeLaFranja(tx, franja);
    // 4. «Ahora», después de bloquear: toda decisión de la transacción usa este instante.
    const ahora = this.reloj.ahora();
    const motivoDeRechazo = motivoDeCierreNoPermitido(franja, ahora);
    if (motivoDeRechazo !== null) throw cierreNoPermitido(motivoDeRechazo);
    // 5. Los cierres vigentes de ese día: el primero que se cruza.
    const nuevo = intervaloDelCierre(franja);
    const vigentes = await leerCierresVigentesDelDia(tx, datos.fecha);
    const cruzado = vigentes.find((otro) => seCruzan(nuevo, intervaloDelCierre(otro)));
    if (cruzado !== undefined) throw cierreSuperpuesto(cruzado);
    // 5b. [017b] Las recuperaciones vigentes de ese día que se cruzan con la franja nueva: el cierre no cierra una recuperación ya asignada (criterio 7).
    const recuperaciones = await leerRecuperacionesQueSeCruzan(tx, franja);
    if (recuperaciones.length > 0) {
      throw recuperacionEnElCierre(
        recuperaciones.map((recuperacion) => ({
          cierreId: recuperacion.cierreId,
          claseId: recuperacion.claseId,
          fecha: recuperacion.fecha,
          horaInicio: recuperacion.horaInicio,
          horaFin: recuperacion.horaFin,
        })),
      );
    }

    // 6. El cierre, `VIGENTE`.
    const creados = await tx.cliente.$queryRaw<{ id: string }[]>`
      INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, detalle, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
      VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${datos.fecha}::date, ${datos.todoElDia}::boolean, ${franja.horaInicio}::time(0), ${franja.horaFin}::time(0),
              ${datos.motivo}::motivo_cierre, ${datos.detalle ?? null}::text, 'VIGENTE'::estado_cierre, ${actor.id}::uuid, ${ahora}::timestamptz,
              ${datos.claveIdempotencia.toLowerCase()}::uuid, ${ahora}::timestamptz)
      RETURNING id::text AS id`;
    const creado = creados[0];
    if (!creado) throw new Error('La inserción del cierre no devolvió ninguna fila.');
    // 7. [018b] Las agendadas de la franja pasan a `CANCELADA`, cada una con su auditoría, en esta misma transacción (criterio 35).
    await cancelarAgendadasPorElCierre(tx, this.auditoria, {
      agendadas,
      cierre: { id: creado.id, fecha: datos.fecha, motivo: datos.motivo },
      actorId: actor.id,
      ahora,
      ip,
    });
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'CIERRE_REGISTRADO',
      entidad: 'cierre',
      entidadId: creado.id,
      datosDespues: {
        fecha: datos.fecha,
        todoElDia: datos.todoElDia,
        horaInicio: franja.horaInicio,
        horaFin: franja.horaFin,
        motivo: datos.motivo,
        detalle: datos.detalle ?? null,
        estado: 'VIGENTE',
      },
      ip,
    });
    return { cierre: await this.cierre(tx, creado.id), creado: true };
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/cierres/{id}/anulacion (criterio 9)
  // -------------------------------------------------------------------------------------------------------------------------------

  /** 200 con el cierre anulado; ya anulado, 200 con lo que quedó con la primera anulación, sin escribir ni auditar. */
  async anular(sesion: SesionVerificada, id: string, datos: AnularCierre, ip: string | null): Promise<Cierre> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      await bloquearCierresExclusivo(tx);
      const cierre = await leerCierre(tx, id);
      if (cierre === null) throw noEncontrado();
      // Ya anulado: 200 sin escribir ni auditar (aunque ya haya empezado).
      if (cierre.estado === 'ANULADO') return cierre;
      const ahora = this.reloj.ahora();
      if (yaEmpezo(cierre, ahora)) throw cierreYaEmpezo();
      // [017b] Si la ventana de una de sus recuperaciones ya empezó (hubo o pudo haber asistencias), el cierre ya no se anula (criterio 9).
      const recuperaciones = await leerRecuperacionesDelCierre(tx, cierre.id);
      if (recuperaciones.some((recuperacion) => ventanaYaEmpezo(recuperacion.fecha, recuperacion.horaInicio, ahora))) {
        throw recuperacionYaEmpezo();
      }

      await tx.cliente.$executeRaw`
        UPDATE cierres
           SET estado = 'ANULADO'::estado_cierre, anulado_por = ${actor.id}::uuid, anulado_en = GREATEST(${ahora}::timestamptz, registrado_en),
               motivo_anulacion = ${datos.motivo}, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${cierre.id}::uuid AND estado = 'VIGENTE'::estado_cierre`;
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CIERRE_ANULADO',
        entidad: 'cierre',
        entidadId: cierre.id,
        motivo: datos.motivo,
        datosAntes: { estado: 'VIGENTE' },
        datosDespues: { estado: 'ANULADO' },
        ip,
      });
      return this.cierre(tx, cierre.id);
    });
  }

  /** El cierre como la API lo muestra, leído con la `tx` de quien llama. */
  private async cierre(tx: TransaccionAcademia, id: string): Promise<Cierre> {
    const cierre = await leerCierre(tx, id);
    if (cierre === null) throw new Error('El cierre no existe después de escribirlo.');
    return cierre;
  }
}
