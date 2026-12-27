import { Inject, Injectable } from '@nestjs/common';
import {
  type CambiarClasesExtra,
  type ClasesExtraDelAlumno,
  clasesExtraDelAlumnoSchema,
  type OfertaDeClasesExtra,
  ofertaDeClasesExtraSchema,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { sinCupoEnFechas } from '../../comun/errores';
import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { bloquearMatriculaDelDia, cubreElDia } from '../asistencia/lectura';
import { diaIsoEnLima } from '../asistencia/dominio/ventana';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { bloquearCierresCompartido, leerCierresVigentesDelRango } from '../cierres';
import { sumarDias } from '../cierres/dominio/calendario';
import {
  bloquearClases,
  bloquearHorasParaCupo,
  leerCuposPorHora,
  leerHorasDeClases,
  marcarClasesNoVigentes,
} from '../clases';
import { leerOcupacionDeDias } from '../matriculas';
import { ultimoDiaDelMes } from '../mensualidades/dominio/ventana';
import { cuposLibres } from '../asistencia/dominio/autorizacion';
import { decidirCancelacion } from './dominio/agenda';
import { claseEnLaOfertaDeExtras, decidirExtras, type ClasePedida, type RechazoDeExtras } from './dominio/extras';
import {
  alumnoConSesionAEsaHora,
  alumnoInactivo,
  claveYaUsada,
  clasesExtraDeMas,
  horarioCerrado,
  horarioNoPermitidoParaRecuperar,
  mensualidadNoVigente,
  nivelDistinto,
  noEncontrado,
  recuperacionAsistida,
  recuperacionYaEmpezo,
} from './errores';
import {
  bloquearAlumnoParaAgendar,
  cancelarAgendada,
  leerAlumnoParaAgendar,
  leerClasesCandidatasDeLaOferta,
} from './lectura-agenda';
import {
  bloquearExtras,
  type ExtraBloqueada,
  insertarExtra,
  leerAgendadasPorClaves,
  leerClasesDelMes,
  leerExtrasDeLaMatricula,
  leerSesionesOcupadas,
} from './lectura-extras';
import {
  ACCION_CLASES_EXTRA_ASIGNADAS,
  auditarExtrasQuitadas,
  clasesParaAuditar,
  type ExtraDeAuditoria,
  MOTIVO_QUITADA_A_MANO,
} from './quitar-extras';

/** Los 23505 que se resuelven volviendo a decidir con lo confirmado: la clave de idempotencia y el único por alumno, clase y fecha (una escritura hecha a la vez fuera de este orden). */
const RESTRICCION_DE_LA_CLAVE = 'recuperaciones_agendadas_academia_id_clave_idempotencia_key';
const RESTRICCION_POR_CLASE_Y_FECHA = 'recuperaciones_agendadas_una_por_clase_y_fecha_key';
const INTENTOS_ANTE_UNA_CARRERA = 2;

type Actor = ReturnType<typeof actorDeSesion>;

/**
 * Las clases extra de un alumno (spec 045a, criterios 4 a 10, 19 a 21; D-43 punto 15). La academia sale siempre de la sesión. Cambiar (asignar, mover y quitar en un solo pedido, todo o nada) toma, en este
 * orden (plan 3 y 4): `bloquearActorVigente` → el consultivo compartido de cierres → el alumno `FOR UPDATE` → la clave → la matrícula `VIGENTE` de M `FOR UPDATE` → las extras que se quitan `FOR UPDATE` →
 * `bloquearHorasParaCupo` con las horas pedidas → sus clases `FOR UPDATE` → «ahora» → quitar → decidir → `INSERT` → auditoría. Las lecturas no bloquean ni escriben. Un rechazo no escribe ni audita.
 */
@Injectable()
export class ExtrasService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ExtrasService.name);
  }

  /** `GET /api/alumnos/{id}/clases-extra` (criterio 23): el mes y las extras de la mensualidad en curso. */
  async ver(academiaId: string, alumnoId: string): Promise<ClasesExtraDelAlumno> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoParaAgendar(tx, alumnoId);
        if (alumno === null) throw noEncontrado();
        return this.leerRespuesta(tx, alumno.id, this.reloj.ahora());
      },
      { aislamiento: 'RepeatableRead' },
    );
  }

  /** `GET /api/alumnos/{id}/clases-extra/oferta` (criterio 23): las clases que se pueden asignar de hoy a fin de la mensualidad, con su cupo por fecha. */
  async oferta(academiaId: string, alumnoId: string): Promise<OfertaDeClasesExtra> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoParaAgendar(tx, alumnoId);
        if (alumno === null) throw noEncontrado();
        const ahora = this.reloj.ahora();
        const hoy = hoyEnLima(ahora);
        const mes = anioYMesEnLima(ahora);
        const [delMes] = await leerClasesDelMes(tx, { mes, ahora, hoy, alumnoId: alumno.id });
        const hasta = delMes?.fechaFin ?? ultimoDiaDelMes(mes);
        if (delMes === undefined || alumno.estado === 'INACTIVO') return { hoy, hasta, dias: [] };
        const candidatas = await leerClasesCandidatasDeLaOferta(tx, { nivel: alumno.nivel, diaIso: null, mes });
        if (candidatas.length === 0) return { hoy, hasta, dias: [] };
        const contexto = {
          ahora,
          hasta,
          nivelDelAlumno: alumno.nivel,
          cierres: await leerCierresVigentesDelRango(tx, hoy, hasta),
          sesiones: await leerSesionesOcupadas(tx, {
            alumnoId: alumno.id,
            matriculaId: delMes.matriculaId,
            desde: hoy,
            hasta,
          }),
        };
        const dias: { fecha: string; clases: typeof candidatas }[] = [];
        for (let fecha = hoy; fecha <= hasta; fecha = sumarDias(fecha, 1)) {
          const diaIso = diaIsoEnLima(fecha);
          const clases = candidatas.filter(
            (clase) => clase.diaSemana === diaIso && claseEnLaOfertaDeExtras(clase, fecha, contexto),
          );
          if (clases.length > 0) dias.push({ fecha, clases });
        }
        if (dias.length === 0) return { hoy, hasta, dias: [] };
        const horas = [...new Set(dias.flatMap((dia) => dia.clases.map((clase) => clase.horaInicio)))];
        const cupos = await leerCuposPorHora(tx);
        const ocupados = await leerOcupacionDeDias(tx, horas, hoy, hasta, ahora);
        return ofertaDeClasesExtraSchema.parse({
          hoy,
          hasta,
          dias: dias.map(({ fecha, clases }) => ({
            fecha,
            clases: clases.map((clase) => ({
              id: clase.id,
              horaInicio: clase.horaInicio,
              horaFin: clase.horaFin,
              cuposRestantes: cuposLibres(cupos.get(clase.horaInicio) ?? 0, ocupados(fecha, clase.horaInicio)),
              entrenador: { nombres: clase.entrenadorNombres, apellidos: clase.entrenadorApellidos },
            })),
          })),
        });
      },
      { aislamiento: 'RepeatableRead' },
    );
  }

  /** `POST /api/alumnos/{id}/clases-extra` (criterios 5 a 10 y 21): 201 si asignó; 200 si solo quitó o si repite las claves y el pedido. */
  async cambiar(
    sesion: SesionVerificada,
    alumnoId: string,
    datos: CambiarClasesExtra,
    ip: string | null,
  ): Promise<{ respuesta: ClasesExtraDelAlumno; asignadas: boolean }> {
    const actor = actorDeSesion(sesion);
    for (let intento = 1; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.cambiarEnTransaccion(tx, actor, alumnoId, datos, ip),
        );
      } catch (error) {
        const restriccion = restriccionDeUnicidadViolada(error);
        const reintentable = restriccion === RESTRICCION_DE_LA_CLAVE || restriccion === RESTRICCION_POR_CLASE_Y_FECHA;
        if (reintentable && intento < INTENTOS_ANTE_UNA_CARRERA) continue;
        if (restriccion === RESTRICCION_DE_LA_CLAVE) throw claveYaUsada();
        if (restriccion === RESTRICCION_POR_CLASE_Y_FECHA) throw alumnoConSesionAEsaHora();
        throw error;
      }
    }
  }

  private async cambiarEnTransaccion(
    tx: TransaccionAcademia,
    actor: Actor,
    alumnoIdPedido: string,
    datos: CambiarClasesExtra,
    ip: string | null,
  ): Promise<{ respuesta: ClasesExtraDelAlumno; asignadas: boolean }> {
    const pedidas = datos.asignar.map((pedida) => ({
      claseId: pedida.claseId.toLowerCase(),
      fecha: pedida.fecha,
      clave: pedida.claveIdempotencia.toLowerCase(),
    }));
    const quitar = [...new Set(datos.quitar.map((id) => id.toLowerCase()))];

    // 1. El actor sigue vigente (su 401 gana a todo), el consultivo compartido de cierres y el alumno `FOR UPDATE`.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    await bloquearCierresCompartido(tx);
    const alumno = await bloquearAlumnoParaAgendar(tx, alumnoIdPedido);
    if (alumno === null) throw noEncontrado();

    // 2. Las claves: todas usadas con el mismo pedido, 200 sin escribir ni quitar otra vez; si no, alguna usada, 409.
    if (pedidas.length > 0) {
      const previas = await leerAgendadasPorClaves(
        tx,
        pedidas.map((pedida) => pedida.clave),
      );
      if (previas.length > 0) {
        const porClave = new Map(previas.map((previa) => [previa.clave, previa]));
        const elMismo = pedidas.every((pedida) => {
          const previa = porClave.get(pedida.clave);
          return (
            previa !== undefined &&
            previa.esExtra &&
            previa.alumnoId === alumno.id &&
            previa.claseId === pedida.claseId &&
            previa.fecha === pedida.fecha
          );
        });
        // Lo que ese pedido quitó sigue quitado (una cancelada no cambia): un `quitar` con una extra todavía agendada es otro pedido.
        const quitadasAntes = await bloquearExtras(tx, alumno.id, quitar);
        const yaQuitadas =
          quitadasAntes.length === quitar.length && quitadasAntes.every((extra) => extra.estado === 'CANCELADA');
        if (!elMismo || !yaQuitadas) throw claveYaUsada();
        return { respuesta: await this.leerRespuesta(tx, alumno.id, this.reloj.ahora()), asignadas: false };
      }
    }

    // 3. La matrícula del día `FOR UPDATE` (con un «ahora» provisional) y las extras que se quitan.
    const diaProvisional = hoyEnLima(this.reloj.ahora());
    const matricula = await bloquearMatriculaDelDia(tx, alumno.id, diaProvisional);
    const porQuitar = await bloquearExtras(tx, alumno.id, quitar);
    if (porQuitar.length !== quitar.length) throw noEncontrado();

    // 4. Las horas y después las clases pedidas (038b, criterio 33): una sola llamada y una sola sentencia.
    let cupos = new Map<string, number>();
    let clases: Awaited<ReturnType<typeof bloquearClases>> = [];
    if (pedidas.length > 0) {
      const claseIds = pedidas.map((pedida) => pedida.claseId);
      const horas = await leerHorasDeClases(tx, claseIds);
      if (horas.size > 0) cupos = await bloquearHorasParaCupo(tx, [...new Set(horas.values())]);
      clases = await bloquearClases(tx, claseIds);
    }

    // 5. «Ahora», después de todos los bloqueos.
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    if (pedidas.length > 0) {
      if (alumno.estado === 'INACTIVO') throw alumnoInactivo();
      if (matricula === null || !cubreElDia(matricula, hoy)) throw mensualidadNoVigente();
    }

    // Quitar primero: libera su lugar y F sube (criterio 10).
    const quitadas = this.decidirQuitar(porQuitar, ahora);
    for (const extra of quitadas) {
      await cancelarAgendada(tx, { id: extra.id, canceladaPor: actor.id, ahora, motivo: MOTIVO_QUITADA_A_MANO });
    }

    const nuevas: ExtraDeAuditoria[] = [];
    if (pedidas.length > 0 && matricula !== null) {
      // Con la matrícula bloqueada y vigente hoy, las lecturas y la decisión.
      const [delMes] = await leerClasesDelMes(tx, {
        mes: anioYMesEnLima(ahora),
        ahora,
        hoy,
        alumnoId: alumno.id,
      });
      if (delMes === undefined) throw new Error('La matrícula bloqueada no se lee.');
      const hasta = delMes.fechaFin;
      const vigentes = await marcarClasesNoVigentes(tx, clases, anioYMesEnLima(ahora));
      const porId = new Map(vigentes.map((clase) => [clase.id, clase]));
      const conSuClase: ClasePedida[] = pedidas.map((pedida) => ({
        claseId: pedida.claseId,
        fecha: pedida.fecha,
        clase: porId.get(pedida.claseId) ?? null,
      }));
      const horas = [...new Set(vigentes.map((clase) => clase.horaInicio))];
      const decision = decidirExtras({
        pedidas: conSuClase,
        ahora,
        hasta,
        nivelDelAlumno: alumno.nivel,
        cierres: await leerCierresVigentesDelRango(tx, hoy, hasta),
        sesiones: await leerSesionesOcupadas(tx, {
          alumnoId: alumno.id,
          matriculaId: matricula.id,
          desde: hoy,
          hasta,
        }),
        porAsignar: delMes.porAsignar,
        cupos,
        ocupados: await leerOcupacionDeDias(tx, horas, hoy, hasta, ahora),
      });
      if (decision.tipo === 'RECHAZO') throw errorDelRechazo(decision.rechazo);

      for (const pedida of pedidas) {
        const clase = porId.get(pedida.claseId);
        if (clase === undefined) throw new Error('Una clase decidida existe.');
        const id = await insertarExtra(tx, {
          matriculaId: matricula.id,
          alumnoId: alumno.id,
          claseId: clase.id,
          fecha: pedida.fecha,
          agendadaPor: actor.id,
          ahora,
          clave: pedida.clave,
        });
        nuevas.push({ id, claseId: clase.id, fecha: pedida.fecha, horaInicio: clase.horaInicio });
      }
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_CLASES_EXTRA_ASIGNADAS,
        entidad: 'matricula',
        entidadId: matricula.id,
        datosDespues: { alumnoId: alumno.id, clases: clasesParaAuditar(nuevas) },
        ip,
      });
    }

    for (const matriculaId of new Set(quitadas.map((extra) => extra.matriculaId))) {
      await auditarExtrasQuitadas(tx, {
        matriculaId,
        alumnoId: alumno.id,
        extras: quitadas.filter((extra) => extra.matriculaId === matriculaId),
        actorId: actor.id,
        ahora,
        ip,
      });
    }
    return { respuesta: await this.leerRespuesta(tx, alumno.id, ahora), asignadas: nuevas.length > 0 };
  }

  /** Las que de verdad se quitan (criterio 10): una ya quitada no se toca; asistida o ya empezada, 409. */
  private decidirQuitar(extras: readonly ExtraBloqueada[], ahora: Date): ExtraBloqueada[] {
    return extras.filter((extra) => {
      const decision = decidirCancelacion(
        { estado: extra.estado, asistida: extra.asistida, fecha: extra.fecha, horaInicio: extra.horaInicio },
        ahora,
      );
      if (decision.tipo === 'RECHAZO') {
        throw decision.codigo === 'RECUPERACION_ASISTIDA' ? recuperacionAsistida() : recuperacionYaEmpezo();
      }
      return decision.tipo === 'CANCELAR';
    });
  }

  /** `{ hoy, mes, clasesExtra }` del alumno, con la `tx` de quien llama. */
  private async leerRespuesta(tx: TransaccionAcademia, alumnoId: string, ahora: Date): Promise<ClasesExtraDelAlumno> {
    const hoy = hoyEnLima(ahora);
    const [delMes] = await leerClasesDelMes(tx, { mes: anioYMesEnLima(ahora), ahora, hoy, alumnoId });
    return clasesExtraDelAlumnoSchema.parse({
      hoy,
      mes:
        delMes === undefined
          ? null
          : {
              clasesTotales: delMes.clasesTotales,
              clasesUsadas: delMes.clasesUsadas,
              restantes: delMes.restantes,
              enSuHorario: delMes.enSuHorario,
              extras: delMes.extras,
              porAsignar: delMes.porAsignar,
              hasta: delMes.fechaFin,
            },
      clasesExtra: delMes === undefined ? [] : await leerExtrasDeLaMatricula(tx, delMes.matriculaId, ahora),
    });
  }
}

function errorDelRechazo(rechazo: RechazoDeExtras<Parameters<typeof horarioCerrado>[0]>): Error {
  switch (rechazo.codigo) {
    case 'NO_ENCONTRADO':
      return noEncontrado();
    case 'HORARIO_NO_PERMITIDO':
      return horarioNoPermitidoParaRecuperar(rechazo.motivo);
    case 'NIVEL_DISTINTO':
      return nivelDistinto();
    case 'HORARIO_CERRADO':
      return horarioCerrado(rechazo.cierre);
    case 'ALUMNO_CON_SESION_A_ESA_HORA':
      return alumnoConSesionAEsaHora(rechazo.sesion, rechazo.fecha);
    case 'CLASES_EXTRA_DE_MAS':
      return clasesExtraDeMas(rechazo.porAsignar);
    case 'SIN_CUPO':
      return sinCupoEnFechas(rechazo.horas);
  }
}
