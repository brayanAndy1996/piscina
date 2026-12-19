import { Inject, Injectable } from '@nestjs/common';
import type {
  AgendarRecuperacion,
  CancelarRecuperacion,
  DetalleClaseRecuperable,
  OfertaDeRecuperacion,
  RecuperacionAgendada,
} from '@aquagestion/contratos';
import { detalleClaseRecuperableSchema, ofertaDeRecuperacionSchema } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { diaIsoEnLima } from '../asistencia/dominio/ventana';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearCierresCompartido, leerCierresVigentesDelDia } from '../cierres';
import { bloquearClasesParaCupo, marcarClasesNoVigentes } from '../clases';
import { contarAgendadasDelDia, contarMatriculasQueOcupan, contarReservasDePrioridad } from '../matriculas';
import { mesSiguiente } from '../mensualidades/dominio/ventana';
import {
  claseEnLaOferta,
  cuposRestantesDelDia,
  decidirAgenda,
  decidirCancelacion,
  ofertaPermitida,
  type OcupacionDelDia,
  type RechazoDeAgendar,
} from './dominio/agenda';
import {
  alumnoConSesionEseDia,
  alumnoInactivo,
  claveYaUsada,
  horarioCerrado,
  horarioNoPermitidoParaRecuperar,
  nivelDistinto,
  noEncontrado,
  recuperableNoDisponible,
  recuperacionAsistida,
  recuperacionYaEmpezo,
  sinCupo,
} from './errores';
import {
  aClaseRecuperable,
  bloquearAlumno,
  bloquearHabilitacion,
  contarApartadas,
  leerAlumnoDeLaHabilitacion,
  leerHabilitacion,
} from './lectura';
import {
  aRecuperacionAgendada,
  bloquearAgendada,
  bloquearAlumnoParaAgendar,
  cancelarAgendada,
  type FilaDeAgendada,
  insertarAgendada,
  leerAgendada,
  leerAgendadaPorClave,
  leerAgendadasDeLaHabilitacion,
  leerAlumnoParaAgendar,
  leerClasesCandidatasDeLaOferta,
  leerIdsDeClasesDeLasMatriculas,
  leerMatriculasDelMes,
  leerPrimeraSesionDelDia,
} from './lectura-agenda';

/** Los únicos 23505 que se resuelven volviendo a decidir con lo confirmado: el único parcial «una por día» y la clave de idempotencia (criterio 25). */
const RESTRICCION_UNA_POR_DIA = 'recuperaciones_agendadas_una_por_dia_key';
const RESTRICCION_DE_LA_CLAVE = 'recuperaciones_agendadas_academia_id_clave_idempotencia_key';
const INTENTOS_ANTE_UNA_CARRERA = 2;

/** El mes (`{ anio, mes }`) de una fecha `AAAA-MM-DD`. */
function mesDeLaFecha(fecha: string): { anio: number; mes: number } {
  const [anio = 0, mes = 0] = fecha.split('-').map(Number);
  return { anio, mes };
}

/**
 * La agenda de recuperación (spec 018b, criterios 21 y 24 a 27; HU-36, RN-24, RN-11, D-06, D-14). La academia sale siempre de la sesión. Agendar toma, en este orden (DT-8): `bloquearActorVigente`
 * (`usuarios`) → el consultivo compartido de cierres → el alumno con `FOR UPDATE` → la clave → la habilitación con `FOR UPDATE` → `bloquearClasesParaCupo` → «ahora» → lecturas sin bloqueo → las decisiones →
 * `INSERT` → auditoría. Cancelar toma `usuarios` → el alumno → la habilitación → la agendada, sin el consultivo ni las clases (liberar un lugar no puede pasar del aforo). La oferta y el detalle son lecturas:
 * no bloquean, no escriben y no auditan. Un rechazo no escribe ni audita; un 200 de reintento, tampoco.
 */
@Injectable()
export class AgendaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(AgendaService.name);
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // GET /api/clases-recuperables/{id} (criterio 24)
  // -------------------------------------------------------------------------------------------------------------------------------

  async detalle(academiaId: string, id: string): Promise<DetalleClaseRecuperable> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const habilitacion = await leerHabilitacion(tx, id, ahora);
        if (habilitacion === null) throw noEncontrado();
        const agendadas = await leerAgendadasDeLaHabilitacion(tx, habilitacion.id);
        return { habilitacion, agendadas };
      },
      { aislamiento: 'RepeatableRead' },
    );
    return detalleClaseRecuperableSchema.parse({
      claseRecuperable: {
        ...aClaseRecuperable(leido.habilitacion, hoy),
        agendadas: leido.agendadas.map((fila) => aRecuperacionAgendada(fila, ahora)),
      },
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // GET /api/clases-recuperables/{id}/oferta?fecha= (criterios 21 y 24)
  // -------------------------------------------------------------------------------------------------------------------------------

  async oferta(academiaId: string, id: string, fecha: string): Promise<OfertaDeRecuperacion> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const clases = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const habilitacion = await leerHabilitacion(tx, id, ahora);
        if (habilitacion === null) throw noEncontrado();
        const alumno = await leerAlumnoParaAgendar(tx, habilitacion.alumno_id);
        if (alumno === null) throw noEncontrado();
        const datos = {
          estado: habilitacion.estado,
          cantidad: habilitacion.cantidad,
          usadas: habilitacion.usadas,
          fechaLimite: habilitacion.fecha_limite,
        } as const;
        if (!ofertaPermitida(datos, habilitacion.apartadas ?? 0, hoy, fecha)) return [];
        const mes = mesDeLaFecha(fecha);
        const candidatas = await leerClasesCandidatasDeLaOferta(tx, {
          nivel: alumno.nivel,
          diaIso: diaIsoEnLima(fecha),
          mes,
        });
        if (candidatas.length === 0) return [];
        const cierres = await leerCierresVigentesDelDia(tx, fecha);
        const matriculas = await leerMatriculasDelMes(tx, alumno.id, mes, ahora);
        const propias = await leerIdsDeClasesDeLasMatriculas(
          tx,
          matriculas.map((m) => m.id),
        );
        const ofrecidas = candidatas.filter(
          (clase) => !propias.has(clase.id) && claseEnLaOferta(clase, alumno.nivel, fecha, ahora, cierres),
        );
        if (ofrecidas.length === 0) return [];
        const ocupaciones = await this.ocupacionesDelDia(
          tx,
          ofrecidas.map((clase) => clase.id),
          fecha,
          ahora,
        );
        return ofrecidas.map((clase) => ({
          id: clase.id,
          horaInicio: clase.horaInicio,
          horaFin: clase.horaFin,
          cuposRestantes: cuposRestantesDelDia(clase.aforo, ocupaciones.get(clase.id) ?? vacia(fecha, ahora)),
          entrenador: { nombres: clase.entrenadorNombres, apellidos: clase.entrenadorApellidos },
        }));
      },
      { aislamiento: 'RepeatableRead' },
    );
    return ofertaDeRecuperacionSchema.parse({ fecha, clases });
  }

  /** Lo que cuenta para el cupo de cada clase en `fecha` (criterio 21): matrículas del mes, agendadas del día y, si es del mes siguiente, las reservas de prioridad. Cuenta sin bloquear. */
  private async ocupacionesDelDia(
    tx: TransaccionAcademia,
    claseIds: readonly string[],
    fecha: string,
    ahora: Date,
  ): Promise<Map<string, OcupacionDelDia>> {
    const enCurso = anioYMesEnLima(ahora);
    const siguiente = mesSiguiente(enCurso);
    const mes = mesDeLaFecha(fecha);
    const esMesSiguiente = mes.anio === siguiente.anio && mes.mes === siguiente.mes;
    const matriculas = await contarMatriculasQueOcupan(tx, claseIds, mes, ahora);
    const agendadas = await contarAgendadasDelDia(tx, claseIds, fecha);
    const reservas = esMesSiguiente
      ? await contarReservasDePrioridad(tx, claseIds, enCurso, ahora)
      : new Map<string, number>();
    const resultado = new Map<string, OcupacionDelDia>();
    for (const id of claseIds) {
      resultado.set(id, {
        matriculas: matriculas.get(id) ?? 0,
        agendadas: agendadas.get(id) ?? 0,
        reservas: reservas.get(id) ?? 0,
        esMesSiguiente,
      });
    }
    return resultado;
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/clases-recuperables/{id}/recuperaciones (criterios 25 y 27)
  // -------------------------------------------------------------------------------------------------------------------------------

  /** 201 con la agendada nueva; 200 con la misma si repite la clave y el pedido (doble clic o reintento, criterio 25). */
  async agendar(
    sesion: SesionVerificada,
    habilitacionId: string,
    datos: AgendarRecuperacion,
    ip: string | null,
  ): Promise<{ recuperacionAgendada: RecuperacionAgendada; creada: boolean }> {
    const actor = actorDeSesion(sesion);
    for (let intento = 1; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.agendarEnTransaccion(tx, actor, habilitacionId, datos, ip),
        );
      } catch (error) {
        // Con el alumno bloqueado no hay dos agendas del mismo alumno a la vez; esto cubre una escritura hecha fuera de la API. La segunda vuelta decide con lo que se confirmó.
        const restriccion = restriccionDeUnicidadViolada(error);
        const reintentable = restriccion === RESTRICCION_UNA_POR_DIA || restriccion === RESTRICCION_DE_LA_CLAVE;
        if (reintentable && intento < INTENTOS_ANTE_UNA_CARRERA) continue;
        if (restriccion === RESTRICCION_DE_LA_CLAVE) throw claveYaUsada();
        throw error;
      }
    }
  }

  private async agendarEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    habilitacionId: string,
    datos: AgendarRecuperacion,
    ip: string | null,
  ): Promise<{ recuperacionAgendada: RecuperacionAgendada; creada: boolean }> {
    // 1. El actor sigue vigente: su 401 gana a cualquier 404 o 409. Después, el consultivo compartido de cierres (un cierre y una agenda se serializan).
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    await bloquearCierresCompartido(tx);
    // 2. La habilitación leída sin bloquear para saber su alumno (404) y el alumno con `FOR UPDATE`: el orden `alumnos` → `clases_recuperables`.
    const alumnoDeLaHabilitacion = await leerAlumnoDeLaHabilitacion(tx, habilitacionId);
    if (alumnoDeLaHabilitacion === null) throw noEncontrado();
    const alumno = await bloquearAlumnoParaAgendar(tx, alumnoDeLaHabilitacion);
    if (alumno === null) throw noEncontrado();
    // 3. La clave de idempotencia: antes que el resto de las reglas (misma clave y mismo pedido, 200; otro pedido, 409).
    const clave = datos.claveIdempotencia.toLowerCase();
    const claseId = datos.claseId.toLowerCase();
    const previa = await leerAgendadaPorClave(tx, clave);
    if (previa !== null) {
      if (!esElMismoPedido(previa, habilitacionId.toLowerCase(), claseId, datos.fecha)) throw claveYaUsada();
      return { recuperacionAgendada: aRecuperacionAgendada(previa, this.reloj.ahora()), creada: false };
    }
    // 4. La habilitación con `FOR UPDATE`, ya con el alumno, y las clases para el cupo (404 si no devuelve la clase: no existe o es de otra academia).
    const habilitacion = await bloquearHabilitacion(tx, habilitacionId);
    if (habilitacion === null) throw noEncontrado();
    const bloqueada = (await bloquearClasesParaCupo(tx, [claseId]))[0];
    if (bloqueada === undefined) throw noEncontrado();
    // Una clase que no se dicta en el mes del día pedido se trata como inactiva (031a, criterio 9, DT-3 y DT-8): `CLASE_INACTIVA`.
    const clase = (await marcarClasesNoVigentes(tx, [bloqueada], mesDeLaFecha(datos.fecha)))[0] ?? bloqueada;
    // 5. «Ahora», después de bloquear: toda decisión de la transacción usa este instante.
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    // 6. Las lecturas sin bloqueo (ya están bloqueados el alumno, la habilitación y la clase) y las decisiones, en el orden del criterio 25.
    const apartadas = await contarApartadas(tx, habilitacion.id, ahora);
    const cierres = await leerCierresVigentesDelDia(tx, datos.fecha);
    const matriculas = await leerMatriculasDelMes(tx, alumno.id, mesDeLaFecha(datos.fecha), ahora);
    const sesionDelDia = await leerPrimeraSesionDelDia(tx, {
      alumnoId: alumno.id,
      dia: datos.fecha,
      diaIso: diaIsoEnLima(datos.fecha),
      matriculas,
    });
    const ocupacion = (await this.ocupacionesDelDia(tx, [clase.id], datos.fecha, ahora)).get(clase.id);
    if (ocupacion === undefined) throw new Error('La ocupación del día de la clase no se calculó.');
    const decision = decidirAgenda({
      alumnoInactivo: alumno.estado === 'INACTIVO',
      habilitacion: {
        estado: habilitacion.estado,
        cantidad: habilitacion.cantidad,
        usadas: habilitacion.usadas,
        fechaLimite: habilitacion.fecha_limite,
      },
      apartadas,
      ahora,
      hoy,
      fecha: datos.fecha,
      clase: {
        nivel: clase.nivel,
        diaSemana: clase.diaSemana,
        horaInicio: clase.horaInicio,
        horaFin: clase.horaFin,
        activo: clase.activo,
        aforo: clase.aforo,
      },
      nivelDelAlumno: alumno.nivel,
      cierres,
      sesionDelDia,
      ocupacion,
    });
    if (decision.tipo === 'RECHAZO') throw errorDelRechazo(decision.rechazo, clase.id);

    // 7. La agendada, `AGENDADA` y sin asistencia. No toca matrículas, asistencias, pagos ni caja.
    const id = await insertarAgendada(tx, {
      habilitacionId: habilitacion.id,
      alumnoId: alumno.id,
      claseId: clase.id,
      fecha: datos.fecha,
      agendadaPor: actor.id,
      ahora,
      clave,
    });
    // 8. La auditoría, en la misma transacción: quién, cuándo (la fila), qué y sobre qué habilitación.
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'RECUPERACION_AGENDADA',
      entidad: 'clase_recuperable',
      entidadId: habilitacion.id,
      datosDespues: { recuperacionAgendadaId: id, claseId: clase.id, fecha: datos.fecha },
      ip,
    });
    return { recuperacionAgendada: await this.agendada(tx, id, ahora), creada: true };
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/recuperaciones-agendadas/{id}/cancelacion (criterios 26 y 27)
  // -------------------------------------------------------------------------------------------------------------------------------

  /** 200 con la agendada cancelada; ya cancelada, 200 con lo que quedó con la primera cancelación, sin escribir ni auditar. */
  async cancelar(
    sesion: SesionVerificada,
    id: string,
    datos: CancelarRecuperacion,
    ip: string | null,
  ): Promise<RecuperacionAgendada> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      // 1. El actor sigue vigente.
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      // 2. La agendada leída sin bloquear para saber su alumno y su habilitación (404); el alumno con `FOR UPDATE`, la habilitación y después la agendada: `alumnos` → `clases_recuperables` → `recuperaciones_agendadas`.
      const leida = await leerAgendada(tx, id);
      if (leida === null) throw noEncontrado();
      const alumno = await bloquearAlumno(tx, leida.alumno_id);
      if (alumno === null) throw noEncontrado();
      const habilitacion = await bloquearHabilitacion(tx, leida.clase_recuperable_id);
      if (habilitacion === null) throw noEncontrado();
      const agendada = await bloquearAgendada(tx, id);
      if (agendada === null) throw noEncontrado();
      // 3. «Ahora», después de bloquear, y las decisiones: ya cancelada (200) → asistida → su ventana ya empezó.
      const ahora = this.reloj.ahora();
      const decision = decidirCancelacion(
        {
          estado: agendada.estado,
          asistida: agendada.asistencia_id !== null,
          fecha: agendada.fecha,
          horaInicio: agendada.hora_inicio,
        },
        ahora,
      );
      if (decision.tipo === 'YA_CANCELADA') return aRecuperacionAgendada(agendada, ahora);
      if (decision.tipo === 'RECHAZO') {
        throw decision.codigo === 'RECUPERACION_ASISTIDA' ? recuperacionAsistida() : recuperacionYaEmpezo();
      }
      // 4. La cancelación: la unidad vuelve a estar disponible y el lugar en la clase se libera (no se cuenta más).
      await cancelarAgendada(tx, { id: agendada.id, canceladaPor: actor.id, ahora, motivo: datos.motivo });
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'RECUPERACION_AGENDADA_CANCELADA',
        entidad: 'clase_recuperable',
        entidadId: habilitacion.id,
        motivo: datos.motivo,
        datosAntes: { estado: 'AGENDADA' },
        datosDespues: {
          estado: 'CANCELADA',
          recuperacionAgendadaId: agendada.id,
          claseId: agendada.clase_id,
          fecha: agendada.fecha,
        },
        ip,
      });
      return this.agendada(tx, agendada.id, ahora);
    });
  }

  /** La agendada como la API la muestra, leída con la `tx` de quien llama. */
  private async agendada(tx: TransaccionAcademia, id: string, ahora: Date): Promise<RecuperacionAgendada> {
    const fila = await leerAgendada(tx, id);
    if (fila === null) throw new Error('La agendada no existe después de escribirla.');
    return aRecuperacionAgendada(fila, ahora);
  }
}

/** Si la agendada de una clave anterior es el mismo pedido: la misma habilitación, la misma clase y la misma fecha. */
function esElMismoPedido(previa: FilaDeAgendada, habilitacionId: string, claseId: string, fecha: string): boolean {
  return previa.clase_recuperable_id === habilitacionId && previa.clase_id === claseId && previa.fecha === fecha;
}

/** Una ocupación sin matrículas ni agendadas (una clase de la oferta sin conteos, que no ocurre: `ocupacionesDelDia` llena todas). */
function vacia(fecha: string, ahora: Date): OcupacionDelDia {
  const siguiente = mesSiguiente(anioYMesEnLima(ahora));
  const mes = mesDeLaFecha(fecha);
  return {
    matriculas: 0,
    agendadas: 0,
    reservas: 0,
    esMesSiguiente: mes.anio === siguiente.anio && mes.mes === siguiente.mes,
  };
}

function errorDelRechazo(rechazo: RechazoDeAgendar<Parameters<typeof horarioCerrado>[0]>, claseId: string): Error {
  switch (rechazo.codigo) {
    case 'ALUMNO_INACTIVO':
      return alumnoInactivo();
    case 'RECUPERABLE_NO_DISPONIBLE':
      return recuperableNoDisponible(rechazo.motivo);
    case 'HORARIO_NO_PERMITIDO':
      return horarioNoPermitidoParaRecuperar(rechazo.motivo);
    case 'NIVEL_DISTINTO':
      return nivelDistinto();
    case 'HORARIO_CERRADO':
      return horarioCerrado(rechazo.cierre);
    case 'ALUMNO_CON_SESION_ESE_DIA':
      return alumnoConSesionEseDia(rechazo.sesion);
    case 'SIN_CUPO':
      return sinCupo([claseId]);
  }
}
