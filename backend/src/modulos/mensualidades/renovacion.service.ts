import { Inject, Injectable } from '@nestjs/common';
import {
  type CotizarRenovacion,
  horaFinDe,
  type OfertaRenovacion,
  type RenovarEnEfectivo,
  type RespuestaCotizacionRenovacion,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import {
  BaseDatos,
  restriccionDeLlaveForaneaViolada,
  restriccionDeUnicidadViolada,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { actorDeSesion } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { leerHorasAbiertas } from '../clases';
import { validarHorario, validarTotalDeLaRacha } from '../inscripciones/dominio/seleccion';
import { leerPlan, leerPlanes } from '../inscripciones/lectura';
import { claveDeDiaYHora, leerHorarioDeLaMatricula, LLAVE_DEL_PLAN } from '../matriculas';
import { compararPlanes } from '../planes/dominio/plan';
import { UsuariosService } from '../usuarios/usuarios.service';
import { cotizarRenovacion } from './dominio/cotizacion';
import {
  coberturaPagada,
  estaEnElRango,
  mesesDelRango,
  mesesElegibles,
  mesesSinPlan,
  rachaDeMeses,
} from './dominio/meses';
import { mesDeTexto, mesEnCurso, textoDelMes } from './dominio/ventana';
import {
  claveYaUsada,
  mensualidadYaRegistrada,
  mesNoPermitido,
  planNoDisponible,
  seleccionNoValida,
  sinClasesEnElMes,
} from './errores';
import { aClaseDeMensualidad, leerAlumno, leerMatriculasDelAlumno, registraElMes } from './lectura';
import { horarioDelPlan, unirHorarios } from './cambio-de-clases';
import { cuposDelHorario, mesesSinLugar } from './cupo-del-horario';
import { asistioSinPagar } from './sin-pago-por-cobrar';
import { leerMesesPagados } from './lectura-de-estado';
import { exigirPermisoDeAjuste, registrarRenovacion, type ResultadoDelRegistro } from './nucleo';

/** El orden del español para ordenar los planes por nombre. */
const COMPARADOR = new Intl.Collator('es');

/**
 * Las restricciones únicas que, al chocar, indican que otra transacción llegó antes (criterio 12): se vuelve a decidir una vez con lo que ya se
 * confirmó (el reintento con la misma clave responde 200 y el segundo del mes, `MENSUALIDAD_YA_REGISTRADA`). Se reconocen por su nombre.
 */
export const RESTRICCIONES_DE_CARRERA: readonly string[] = [
  'pagos_academia_id_clave_idempotencia_key',
  'matriculas_alumno_mes_ocupa_cupo_key',
];

/**
 * El 409 que corresponde a una restricción de la base: la única que sigue chocando después de decidir otra vez, o la llave de la matrícula
 * hacia su plan, que choca si el plan se eliminó mientras se registraba la renovación (037, criterio 7.4).
 */
export function errorDeRestriccion(error: unknown): Error | null {
  if (restriccionDeLlaveForaneaViolada(error) === LLAVE_DEL_PLAN) return planNoDisponible();
  const restriccion = restriccionDeUnicidadViolada(error);
  if (restriccion === 'matriculas_alumno_mes_ocupa_cupo_key') return mensualidadYaRegistrada();
  if (restriccion === 'pagos_academia_id_clave_idempotencia_key') return claveYaUsada();
  return null;
}

/**
 * La renovación de la mensualidad en recepción (spec 010a, criterios 2, 5 y 6; HU-12, D-03, D-04, D-06). La academia sale siempre de la sesión. La
 * oferta y la cotización son lecturas informativas: no bloquean, no escriben, no auditan y no comprueban el cupo ni la mensualidad ya registrada
 * (DT-21); el registro lo decide todo con las filas bloqueadas (`registrarRenovacion`).
 */
@Injectable()
export class RenovacionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly usuarios: UsuariosService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(RenovacionService.name);
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // GET /api/alumnos/{id}/renovacion?mes=&meses= (criterio 2; 039c, criterios 37, 39 y 46)
  // -------------------------------------------------------------------------------------------------------------------------------

  /**
   * Los meses que se pueden renovar son los de M a M+12 sin los ya registrados; el `mes` propuesto es el primero de ellos. Los planes son los elegibles en toda la racha pedida para el nivel del alumno y las
   * horas traen el menor cupo libre de la racha y los meses sin lugar.
   */
  async oferta(
    academiaId: string,
    alumnoIdPedido: string,
    mesPedido: string | undefined,
    mesesPedidos = 1,
  ): Promise<OfertaRenovacion> {
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const alumno = await leerAlumno(tx, alumnoIdPedido);
      const ahora = this.reloj.ahora();
      const hoy = hoyEnLima(ahora);
      const enCurso = mesEnCurso(ahora);
      const matriculas = await leerMatriculasDelAlumno(tx, alumno.id);
      const registrados = new Set(matriculas.filter(registraElMes).map((m) => textoDelMes(m)));
      const permitidos = mesesDelRango(ahora).filter((mes) => !registrados.has(mes));
      const mes = mesPedido ?? permitidos[0] ?? enCurso;
      const pagados = await leerMesesPagados(tx, mesDeTexto(enCurso), alumno.id);
      const cobertura = coberturaPagada(pagados.get(alumno.id) ?? [], hoy);

      const actual = matriculas.find((m) => textoDelMes(m) === enCurso && registraElMes(m)) ?? null;
      const planActual = actual === null ? null : await leerPlan(tx, actual.planId);
      const horarioActual = actual === null ? [] : await leerHorarioDeLaMatricula(tx, actual.id);
      const mensualidadActual =
        actual === null || planActual === null
          ? null
          : {
              mes: enCurso,
              plan: { id: planActual.id, nombre: planActual.nombre },
              clases: horarioActual.map(aClaseDeMensualidad),
            };

      const base = {
        alumno: {
          id: alumno.id,
          nombres: alumno.nombres,
          apellidos: alumno.apellidos,
          nivel: alumno.nivel,
          estado: alumno.estado as 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO',
        },
        mesesPermitidos: permitidos,
        mes,
        pagadoHasta: cobertura.pagadoHasta,
        proximoInicio: cobertura.proximoInicio,
        mensualidadActual,
      };
      if (!permitidos.includes(mes)) return { ...base, planes: [], horas: [] };

      const racha = rachaDeMeses(mes, mesesPedidos);
      const textos = racha.map(textoDelMes);
      const planes = (await leerPlanes(tx))
        .filter((plan) => mesesSinPlan(plan, alumno.nivel, textos, ahora)?.length === 0)
        .sort((a, b) => compararPlanes(a, b, COMPARADOR));
      // Las horas abiertas en los días y franjas de algún plan de la oferta (038b, criterio 27).
      const abiertas = await leerHorasAbiertas(tx);
      const horario = unirHorarios(planes.map((plan) => horarioDelPlan(plan, abiertas)));
      const { libres, titulares } = await cuposDelHorario(tx, {
        renovacion: true,
        alumnoId: alumno.id,
        meses: racha,
        mesEnCurso: mesDeTexto(enCurso),
        ahora,
        horario,
        cupos: abiertas,
        propias: new Map(),
      });
      return {
        ...base,
        planes: planes.map((plan) => ({
          id: plan.id,
          nombre: plan.nombre,
          vecesPorSemana: plan.vecesPorSemana,
          clasesPorMes: plan.clasesPorMes,
          duracionMinutos: plan.duracionMinutos,
          precio: plan.precio,
          diasPermitidos: plan.diasPermitidos,
          franjasPermitidas: plan.franjasPermitidas,
          nivelesAplicables: plan.nivelesAplicables,
          meses: mesesElegibles(plan, ahora),
        })),
        horas: horario.map((fila) => {
          const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
          const porMes = libres.get(clave) ?? [];
          return {
            diaSemana: fila.diaSemana,
            horaInicio: fila.horaInicio,
            horaFin: horaFinDe(fila.horaInicio),
            cuposRestantes: Math.max(0, Math.min(...porMes)),
            conPrioridad: titulares.some((delMes) => delMes.has(clave)),
            mesesSinCupo: mesesSinLugar(porMes, racha),
          };
        }),
      };
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/alumnos/{id}/renovacion/cotizacion (criterio 5)
  // -------------------------------------------------------------------------------------------------------------------------------

  /**
   * Las mismas validaciones del registro, en su orden (alumno → mes → plan → selección → clases restantes) y el mismo cálculo; sin bloquear, sin
   * escribir y sin exigir cupo ni caja (DT-21).
   */
  async cotizar(
    academiaId: string,
    alumnoIdPedido: string,
    datos: CotizarRenovacion,
  ): Promise<RespuestaCotizacionRenovacion> {
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const alumno = await leerAlumno(tx, alumnoIdPedido);
      const ahora = this.reloj.ahora();
      if (!estaEnElRango(datos.mes, ahora)) {
        const registrados = new Set(
          (await leerMatriculasDelAlumno(tx, alumno.id)).filter(registraElMes).map((m) => textoDelMes(m)),
        );
        throw mesNoPermitido(mesesDelRango(ahora).filter((mes) => !registrados.has(mes)));
      }
      const textos = rachaDeMeses(datos.mes, datos.meses).map(textoDelMes);
      const plan = await leerPlan(tx, datos.planId);
      const faltan = mesesSinPlan(plan, alumno.nivel, textos, ahora);
      if (plan === null || faltan === null) throw planNoDisponible();
      if (faltan.length > 0) throw planNoDisponible(datos.meses >= 2 ? faltan : undefined);
      const cotizacion = cotizarRenovacion(plan, datos.horario, datos.mes, ahora, datos.meses);
      const errores = [
        ...validarHorario(plan, datos.horario, 'horario'),
        ...validarTotalDeLaRacha(cotizacion.monto, datos.meses, 'meses'),
      ];
      if (errores.length > 0) throw seleccionNoValida(errores);
      // Como en el registro: quien ya asistió sin pagar este mes puede pagar aunque no le queden fechas (043b, criterio 35).
      if (cotizacion.clasesRestantes === 0 && !(await asistioSinPagar(tx, alumno.id, datos.mes, ahora))) {
        throw sinClasesEnElMes();
      }
      return { cotizacion };
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/alumnos/{id}/renovacion/efectivo (criterio 6)
  // -------------------------------------------------------------------------------------------------------------------------------

  /**
   * 201 con la renovación cobrada o 200 con la misma respuesta si repite la clave. Con una carrera por la clave o por el mes que otra transacción
   * ya tomó, se vuelve a decidir una vez con lo confirmado (como la 007a); si la restricción sigue chocando, su 409. Con `ajuste` (039, criterio 10) exige además
   * `AJUSTAR_MONTO_COBRO`.
   */
  async registrarEnEfectivo(
    sesion: SesionVerificada,
    alumnoIdPedido: string,
    datos: RenovarEnEfectivo,
    ip: string | null,
  ): Promise<ResultadoDelRegistro> {
    const actor = actorDeSesion(sesion);
    exigirPermisoDeAjuste(sesion.usuario.rol, datos.ajuste);
    for (let intento = 0; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.enTransaccion(tx, actor, alumnoIdPedido, datos, ip),
        );
      } catch (error) {
        const restriccion = restriccionDeUnicidadViolada(error);
        if (restriccion !== null && RESTRICCIONES_DE_CARRERA.includes(restriccion) && intento === 0) continue;
        throw errorDeRestriccion(error) ?? error;
      }
    }
  }

  private enTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    alumnoIdPedido: string,
    datos: RenovarEnEfectivo,
    ip: string | null,
  ): Promise<ResultadoDelRegistro> {
    return registrarRenovacion(
      tx,
      { reloj: this.reloj, usuarios: this.usuarios, registro: this.registro },
      {
        actor: { id: actor.id, versionToken: actor.versionToken },
        ip,
        alumnoIdPedido,
        mes: datos.mes,
        meses: datos.meses,
        planId: datos.planId,
        horario: datos.horario,
        via: { tipo: 'EFECTIVO', claveIdempotencia: datos.claveIdempotencia, montoMostrado: datos.montoMostrado },
        ...(datos.ajuste === undefined ? {} : { ajuste: datos.ajuste }),
      },
    );
  }
}
