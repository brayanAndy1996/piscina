import { Inject, Injectable } from '@nestjs/common';
import type {
  CotizarRenovacion,
  OfertaRenovacion,
  RenovarEnEfectivo,
  RespuestaCotizacionRenovacion,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { aDecimal } from '../../comun/dinero';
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
import { leerConfiguracion } from '../configuracion/lectura';
import { cotizarDescuento } from '../descuentos/aplicacion';
import { planAplicaAlNivel, validarHorario } from '../inscripciones/dominio/seleccion';
import { leerPlan, leerPlanes } from '../inscripciones/lectura';
import { leerAperturaDelMesSiguiente } from '../inscripciones/aperturas/lectura';
import { leerHorarioDeLaMatricula, LLAVE_DEL_PLAN } from '../matriculas';
import { descuentoAplicadoDe } from '../pagos';
import { compararPlanes, estadoDelPlan } from '../planes/dominio/plan';
import { UsuariosService } from '../usuarios/usuarios.service';
import { cotizarRenovacion } from './dominio/cotizacion';
import {
  inicioInscripcionMesSiguiente,
  mesDeTexto,
  mesesPermitidos,
  mesSiguiente,
  primerDiaDelMes,
  textoDelMes,
  ventanaDeRenovacion,
} from './dominio/ventana';
import {
  claveYaUsada,
  mensualidadYaRegistrada,
  mesNoPermitido,
  planNoDisponible,
  seleccionNoValida,
  sinClasesEnElMes,
} from './errores';
import { aClaseDeMensualidad, leerAlumno, leerMatriculasDelAlumno, registraElMes } from './lectura';
import { aHoraDeLaOferta, horarioDelPlan, unirHorarios } from './cambio-de-clases';
import { cuposDelHorario } from './cupo-del-horario';
import { registrarRenovacion, type ResultadoDelRegistro } from './nucleo';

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
  // GET /api/alumnos/{id}/renovacion?mes= (criterio 2)
  // -------------------------------------------------------------------------------------------------------------------------------

  async oferta(academiaId: string, alumnoIdPedido: string, mesPedido: string | undefined): Promise<OfertaRenovacion> {
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const alumno = await leerAlumno(tx, alumnoIdPedido);
      const ahora = this.reloj.ahora();
      const hoy = hoyEnLima(ahora);
      const configuracion = await leerConfiguracion(tx, { registro: this.registro });
      const ventana = ventanaDeRenovacion(ahora, configuracion.diasPrioridadRenovacion);
      const matriculas = await leerMatriculasDelAlumno(tx, alumno.id);
      const registrados = new Set(matriculas.filter(registraElMes).map((m) => textoDelMes(m)));
      // La apertura anticipada de M+1 (031b, criterio 20): con ella el mes siguiente se puede renovar desde su inicio de inscripción, no solo en la ventana.
      const apertura = await leerAperturaDelMesSiguiente(tx, ahora);
      const permitidos = mesesPermitidos(ahora, configuracion.diasPrioridadRenovacion, apertura).filter(
        (mes) => !registrados.has(mes),
      );
      const enCurso = textoDelMes(ventana.mes);
      const siguiente = textoDelMes(mesSiguiente(ventana.mes));
      // Sin `mes` (031b, criterio 20 b): M si el alumno no lo tiene registrado (está en `permitidos`); si no, M+1 si se permite; si no, M.
      const mes =
        mesPedido ?? (permitidos.includes(enCurso) ? enCurso : permitidos.includes(siguiente) ? siguiente : enCurso);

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
        // `desde` es el inicio de la inscripción de M+1 (DT-12 de 031): el menor entre la apertura y el primer día de la ventana; sin apertura, el de la ventana.
        ventana: {
          desde: inicioInscripcionMesSiguiente(ahora, configuracion.diasPrioridadRenovacion, apertura),
          hasta: ventana.hasta,
        },
        mensualidadActual,
      };
      if (!permitidos.includes(mes)) return { ...base, planes: [], horas: [] };

      const esMesSiguiente = mes !== enCurso;
      const fechaInicio = esMesSiguiente ? primerDiaDelMes(mesDeTexto(mes)) : hoy;
      const planes = (await leerPlanes(tx))
        .filter((plan) => estadoDelPlan(plan, fechaInicio) === 'VIGENTE' && planAplicaAlNivel(plan, alumno.nivel))
        .sort((a, b) => compararPlanes(a, b, COMPARADOR));
      // Las horas abiertas en los días y franjas de algún plan de la oferta (038b, criterio 27).
      const abiertas = await leerHorasAbiertas(tx);
      const horario = unirHorarios(planes.map((plan) => horarioDelPlan(plan, abiertas)));
      const cupos = await cuposDelHorario(tx, {
        renovacion: true,
        alumnoId: alumno.id,
        mesDeLaMatricula: mesDeTexto(mes),
        mesEnCurso: ventana.mes,
        ahora,
        horario,
        cupos: abiertas,
        propias: new Set(),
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
        })),
        horas: horario.map((fila) => aHoraDeLaOferta(fila, cupos)),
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
      const hoy = hoyEnLima(ahora);
      const configuracion = await leerConfiguracion(tx, { registro: this.registro });
      const registrados = new Set(
        (await leerMatriculasDelAlumno(tx, alumno.id)).filter(registraElMes).map((m) => textoDelMes(m)),
      );
      const apertura = await leerAperturaDelMesSiguiente(tx, ahora);
      const permitidos = mesesPermitidos(ahora, configuracion.diasPrioridadRenovacion, apertura);
      if (!permitidos.includes(datos.mes)) throw mesNoPermitido(permitidos.filter((mes) => !registrados.has(mes)));

      const esMesSiguiente =
        datos.mes !== textoDelMes(ventanaDeRenovacion(ahora, configuracion.diasPrioridadRenovacion).mes);
      const fechaInicio = esMesSiguiente ? primerDiaDelMes(mesDeTexto(datos.mes)) : hoy;
      const plan = await leerPlan(tx, datos.planId);
      if (!plan || estadoDelPlan(plan, fechaInicio) !== 'VIGENTE' || !planAplicaAlNivel(plan, alumno.nivel)) {
        throw planNoDisponible();
      }
      const errores = validarHorario(plan, datos.horario, 'horario');
      if (errores.length > 0) throw seleccionNoValida(errores);
      const cotizacion = cotizarRenovacion(plan, datos.horario, datos.mes, ahora);
      if (cotizacion.clasesRestantes === 0) throw sinClasesEnElMes();
      if (datos.codigoDescuento === undefined) return { cotizacion };
      // El código (015, criterio 24): sin bloquear ni escribir, y con `LIMITE_DEL_ALUMNO` porque aquí se conoce al alumno.
      const descuento = await cotizarDescuento(tx, {
        texto: datos.codigoDescuento,
        planId: plan.id,
        alumnoId: alumno.id,
        ahora,
      });
      const aplicado = descuentoAplicadoDe(
        {
          montoCalculado: aDecimal(cotizacion.monto),
          montoAjustado: null,
          descuento: { tipo: descuento.tipo, valor: descuento.valor },
          precioPlan: aDecimal(plan.precio),
          clasesPorMesPlan: plan.clasesPorMes,
          clasesTotales: cotizacion.clasesTotales,
        },
        descuento.codigo,
      );
      if (aplicado === undefined) throw new Error('El descuento de la cotización no se pudo calcular.');
      return { cotizacion, descuento: aplicado };
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/alumnos/{id}/renovacion/efectivo (criterio 6)
  // -------------------------------------------------------------------------------------------------------------------------------

  /**
   * 201 con la renovación cobrada o 200 con la misma respuesta si repite la clave. Con una carrera por la clave o por el mes que otra transacción
   * ya tomó, se vuelve a decidir una vez con lo confirmado (como la 007a); si la restricción sigue chocando, su 409.
   */
  async registrarEnEfectivo(
    sesion: SesionVerificada,
    alumnoIdPedido: string,
    datos: RenovarEnEfectivo,
    ip: string | null,
  ): Promise<ResultadoDelRegistro> {
    const actor = actorDeSesion(sesion);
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
        planId: datos.planId,
        horario: datos.horario,
        via: { tipo: 'EFECTIVO', claveIdempotencia: datos.claveIdempotencia, montoMostrado: datos.montoMostrado },
        ...(datos.codigoDescuento === undefined ? {} : { codigoDescuento: datos.codigoDescuento }),
      },
    );
  }
}
