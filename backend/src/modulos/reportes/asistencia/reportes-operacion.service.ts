import { Inject, Injectable } from '@nestjs/common';
import {
  type ClaseDeReporte,
  type ExcepcionDeReporte,
  montoDeLecturaSchema,
  type RespuestaCierresYRecuperaciones,
  respuestaCierresYRecuperacionesSchema,
  respuestaClasesParticularesDeReporteSchema,
  respuestaExcepcionesSchema,
  respuestaOcupacionDeAforoSchema,
  TOPE_DE_FILAS_DE_REPORTE,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { fechaDeBase, horaEnLima, hoyEnLima } from '../../../comun/fechas';
import { BaseDatos, type TransaccionAcademia } from '../../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../../infraestructura/reloj';
import { leerAsistenciasEnOtroHorario } from '../../asistencia';
import { leerAjustesDeMontoAuditados, leerAutorizacionesDeOtroHorario } from '../../auditoria';
import { leerCierresDelRango, leerClasesAfectadasParaReporte } from '../../cierres';
import { leerClasesVigentesDelMes } from '../../clases';
import { leerClasesDelRango } from '../../clases-particulares';
import { leerMatriculasAjustadas, leerMatriculasQueOcupan, contarOcupacion } from '../../matriculas';
import { mesDeTexto } from '../../mensualidades';
import { aClaseRecuperable, leerAgendadasDelRango, leerHabilitacionesDelRango } from '../../recuperables';
import type {
  ConsultaResueltaDeCierresYRecuperaciones,
  ConsultaResueltaDeClasesParticulares,
  ConsultaResueltaDeExcepciones,
  ConsultaResueltaDeOcupacionDeAforo,
} from '../acceso-asistencia';
import {
  armarExcepciones,
  armarOcupacionDeAforo,
  cifrasDeClasesParticulares,
  clasesParticularesPorEntrenador,
  type ExcepcionConId,
  filaDeClaseParticular,
  type PersonasDeLaClase,
  totalesDeCierres,
} from '../dominio/operacion';
import { reporteDemasiadoGrande } from '../errores';
import { filtrosDeAsistenciaParaLaRespuesta, leerEtiquetasDeAsistencia } from './etiquetas-asistencia';
import type { LecturaDeAsistencia } from './lectura-de-asistencia';

const OPCIONES_DE_LECTURA = { aislamiento: 'RepeatableRead' } as const;

/** Se piden `tope + 1` filas para saber si el reporte se pasó, sin traer nunca más. */
const LIMITE_DE_LECTURA = TOPE_DE_FILAS_DE_REPORTE + 1;

/**
 * Los reportes de operación R10, R11, R13 y R15 (spec 034b). Cada uno corre en una sola transacción `REPEATABLE READ` de la academia de la sesión (criterio 13), sin bloqueos de filas y sin
 * auditoría, con el «ahora» de la lectura tomado dentro de la transacción. Las cifras salen de las lecturas de cada módulo dueño de la tabla (DT-21): la lista de la 016, la ocupación de la
 * 005 y las clases del dashboard, las habilitaciones y agendadas de la 018, las asistencias en otro horario de la 020, la auditoría de los ajustes de monto y los cierres de la 017. Se
 * arman con `Decimal` en el dominio y cada respuesta se valida con su esquema estricto antes de salir. Pasadas 5 000 filas de detalle responde 422 (criterio 13).
 */
@Injectable()
export class ReportesDeOperacionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ReportesDeOperacionService.name);
  }

  /**
   * R10 (criterios 23 y 24): las clases particulares con fecha en el rango, con las mismas filas y el mismo último pago de `GET /api/clases-particulares` (la misma lectura), pero con el
   * tope de los reportes y no el de 500; con las cifras por entrenador y las totales.
   */
  leerClasesParticulares(
    academiaId: string,
    consulta: ConsultaResueltaDeClasesParticulares,
  ): Promise<LecturaDeAsistencia> {
    const { filtros } = consulta;
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const { clases, hayMas } = await leerClasesDelRango(
          tx,
          {
            desde: consulta.desde,
            hasta: consulta.hasta,
            ...(filtros.estado === undefined ? {} : { estado: filtros.estado }),
            ...(filtros.entrenadorId === undefined ? {} : { entrenadorId: filtros.entrenadorId }),
          },
          TOPE_DE_FILAS_DE_REPORTE,
        );
        if (hayMas) throw reporteDemasiadoGrande();
        const etiquetas = await leerEtiquetasDeAsistencia(tx, filtros);
        const respuesta = respuestaClasesParticularesDeReporteSchema.parse({
          reporte: 'CLASES_PARTICULARES',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosDeAsistenciaParaLaRespuesta(filtros, etiquetas),
          clases: clases.map(filaDeClaseParticular),
          porEntrenador: clasesParticularesPorEntrenador(clases),
          totales: cifrasDeClasesParticulares(clases),
        });
        return { reporte: 'CLASES_PARTICULARES' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  /**
   * R11 (criterios 25 y 26): las clases vigentes en M (las del dashboard), con `contarOcupacion` (la misma cuenta del dashboard y de `GET /api/clases/ocupacion`) y las personas detrás de
   * esa cuenta (`leerMatriculasQueOcupan`, con su mismo fragmento SQL) para separar los pagados de los reservados; lo que sobra son los extras. Las matrículas de M+1 y los lugares
   * apartados para los titulares no cuentan.
   */
  leerOcupacionDeAforo(academiaId: string, consulta: ConsultaResueltaDeOcupacionDeAforo): Promise<LecturaDeAsistencia> {
    const { filtros } = consulta;
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const mes = hoyEnLima(ahora).slice(0, 7);
        const mesEnCurso = mesDeTexto(mes);
        const clases = await leerClasesVigentesDelMes(tx, mesEnCurso, filtros);
        if (clases.length > TOPE_DE_FILAS_DE_REPORTE) throw reporteDemasiadoGrande();
        const ids = clases.map((clase) => clase.id);
        const ocupacion = await contarOcupacion(tx, ids, mesEnCurso, ahora);
        const personas = new Map<string, PersonasDeLaClase>();
        for (const fila of await leerMatriculasQueOcupan(tx, ids, mesEnCurso, ahora)) {
          const antes = personas.get(fila.claseId) ?? { pagados: 0, reservados: 0 };
          personas.set(
            fila.claseId,
            fila.reservada
              ? { pagados: antes.pagados, reservados: antes.reservados + 1 }
              : { pagados: antes.pagados + 1, reservados: antes.reservados },
          );
        }
        const etiquetas = await leerEtiquetasDeAsistencia(tx, filtros);
        const respuesta = respuestaOcupacionDeAforoSchema.parse({
          reporte: 'OCUPACION_AFORO',
          desde: mes,
          hasta: mes,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosDeAsistenciaParaLaRespuesta(filtros, etiquetas),
          ...armarOcupacionDeAforo(clases, ocupacion, personas),
        });
        return { reporte: 'OCUPACION_AFORO' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  /**
   * R13 (criterios 27 y 28): las excepciones con la fecha de Lima de su acto en el rango. Cuatro lecturas en la misma transacción, una por tipo (solo la del tipo pedido): las habilitaciones
   * de la 018a por `autorizado_en`, las agendadas de la 018b por `agendada_en`, las asistencias `FUERA_HORARIO` de la 020 por su fecha, con quién las autorizó y por qué en la auditoría
   * (`ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA`), y los ajustes de monto de la auditoría `MATRICULA_MONTO_AJUSTADO` (un ajuste repetido sale una vez por cada vez que se hizo). Los montos
   * de la auditoría se leen como texto y se validan: una fila que no cumple se registra y el reporte responde 500, nunca una cifra inventada.
   */
  leerExcepciones(academiaId: string, consulta: ConsultaResueltaDeExcepciones): Promise<LecturaDeAsistencia> {
    const tipo = consulta.filtros.tipo;
    const rango = { desde: consulta.desde, hasta: consulta.hasta };
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const hoy = hoyEnLima(ahora);
        const excepciones: ExcepcionConId[] = [];
        if (tipo === undefined || tipo === 'RECUPERABLE') {
          for (const fila of await leerHabilitacionesDelRango(tx, rango, LIMITE_DE_LECTURA)) {
            const habilitacion = aClaseRecuperable(fila, hoy);
            const cuando = fechaDeBase(fila.autorizado_en);
            excepciones.push({
              id: fila.id,
              fila: {
                fecha: hoyEnLima(cuando),
                hora: horaEnLima(cuando),
                tipo: 'RECUPERABLE',
                alumno: { nombres: fila.alumno_nombres, apellidos: fila.alumno_apellidos },
                registradoPor: habilitacion.autorizadoPor,
                motivo: habilitacion.motivo,
                detalle: {
                  mesOrigen: habilitacion.mesOrigen,
                  cantidad: habilitacion.cantidad,
                  usadas: habilitacion.usadas,
                  fechaLimite: habilitacion.fechaLimite,
                  estado: habilitacion.estadoVisible,
                },
              },
            });
          }
        }
        if (tipo === undefined || tipo === 'RECUPERACION') {
          for (const agendada of await leerAgendadasDelRango(tx, rango, ahora, LIMITE_DE_LECTURA)) {
            const cuando = fechaDeBase(agendada.agendadaEn);
            excepciones.push({
              id: agendada.id,
              fila: {
                fecha: hoyEnLima(cuando),
                hora: horaEnLima(cuando),
                tipo: 'RECUPERACION',
                alumno: agendada.alumno,
                registradoPor: agendada.agendadaPor,
                motivo: null,
                detalle: {
                  clase: agendada.clase as ClaseDeReporte,
                  fecha: agendada.fecha,
                  estado: agendada.estadoVisible,
                },
              },
            });
          }
        }
        if (tipo === undefined || tipo === 'FUERA_HORARIO') {
          const asistencias = await leerAsistenciasEnOtroHorario(tx, rango, LIMITE_DE_LECTURA);
          const autorizaciones = await leerAutorizacionesDeOtroHorario(
            tx,
            asistencias.map((asistencia) => asistencia.id),
          );
          for (const asistencia of asistencias) {
            const autorizacion = autorizaciones.get(asistencia.id);
            const llegada = horaEnLima(fechaDeBase(asistencia.llegadaEn));
            excepciones.push({
              id: asistencia.id,
              fila: {
                fecha: asistencia.fecha,
                hora: llegada,
                tipo: 'FUERA_HORARIO',
                alumno: asistencia.alumno,
                registradoPor: autorizacion?.actor ?? asistencia.registradaPor,
                motivo: autorizacion?.motivo ?? null,
                detalle: { clase: asistencia.clase, horaLlegada: llegada },
              },
            });
          }
        }
        if (tipo === undefined || tipo === 'AJUSTE_MONTO') {
          excepciones.push(...(await this.ajustesDeMonto(tx, rango)));
        }
        if (excepciones.length > TOPE_DE_FILAS_DE_REPORTE) throw reporteDemasiadoGrande();
        const respuesta = respuestaExcepcionesSchema.parse({
          reporte: 'EXCEPCIONES',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: Object.keys(consulta.filtros).length === 0 ? null : consulta.filtros,
          ...armarExcepciones(excepciones),
        });
        return { reporte: 'EXCEPCIONES' as const, respuesta, etiquetas: {} };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  /** Los ajustes de monto del rango con su matrícula, su plan y su persona; los montos de la auditoría se validan como texto con dos decimales. */
  private async ajustesDeMonto(
    tx: TransaccionAcademia,
    rango: { desde: string; hasta: string },
  ): Promise<ExcepcionConId[]> {
    const ajustes = await leerAjustesDeMontoAuditados(tx, rango, LIMITE_DE_LECTURA);
    const matriculas = await leerMatriculasAjustadas(
      tx,
      ajustes.map((ajuste) => ajuste.matriculaId),
    );
    const excepciones: ExcepcionConId[] = [];
    for (const ajuste of ajustes) {
      const matricula = matriculas.get(ajuste.matriculaId.toLowerCase());
      const montoAjustado = montoDeLecturaSchema.safeParse(ajuste.montoAjustado);
      const montoAnterior =
        ajuste.montoAnterior === null
          ? ({ success: true, data: null } as const)
          : montoDeLecturaSchema.safeParse(ajuste.montoAnterior);
      if (matricula === undefined || ajuste.actor === null || !montoAjustado.success || !montoAnterior.success) {
        // La auditoría no tiene la forma que escribe `cobros.service`: nunca se inventa una cifra (plan, riesgos).
        this.registro.error(
          { ajusteId: ajuste.id },
          'Un ajuste de monto de la auditoría no se puede leer para el reporte de excepciones.',
        );
        throw new Error('Un ajuste de monto de la auditoría no tiene la forma esperada.');
      }
      excepciones.push({
        id: ajuste.id,
        fila: {
          fecha: hoyEnLima(fechaDeBase(ajuste.fechaHora)),
          hora: horaEnLima(fechaDeBase(ajuste.fechaHora)),
          tipo: 'AJUSTE_MONTO',
          alumno: matricula.alumno,
          registradoPor: ajuste.actor,
          motivo: ajuste.motivo,
          detalle: {
            mes: matricula.mes,
            plan: matricula.plan,
            montoCalculado: matricula.montoCalculado,
            montoAnterior: montoAnterior.data,
            montoAjustado: montoAjustado.data,
          },
        } satisfies ExcepcionDeReporte,
      });
    }
    return excepciones;
  }

  /**
   * R15 (criterios 29 y 30): los cierres con fecha en el rango (de los dos estados) con la lectura de `GET /api/cierres` y, de los vigentes, las clases afectadas con la lectura de `GET
   * /api/cierres/{id}`: la cantidad de alumnos afectados (sin nombres) y su recuperación. Un cierre anulado sale con las clases vacías. El tope cuenta las clases afectadas, que se saben
   * antes de leerlas (la lista ya trae cuántas son).
   */
  leerCierresYRecuperaciones(
    academiaId: string,
    consulta: ConsultaResueltaDeCierresYRecuperaciones,
  ): Promise<LecturaDeAsistencia> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const { cierres, hayMas } = await leerCierresDelRango(
          tx,
          { desde: consulta.desde, hasta: consulta.hasta },
          TOPE_DE_FILAS_DE_REPORTE,
        );
        if (hayMas) throw reporteDemasiadoGrande();
        const afectadas = cierres.reduce(
          (suma, cierre) => suma + (cierre.estado === 'VIGENTE' ? cierre.clasesAfectadas : 0),
          0,
        );
        if (afectadas > TOPE_DE_FILAS_DE_REPORTE) throw reporteDemasiadoGrande();
        const filas: RespuestaCierresYRecuperaciones['cierres'] = [];
        for (const cierre of cierres) {
          const clases =
            cierre.estado === 'VIGENTE' && cierre.clasesAfectadas > 0
              ? await leerClasesAfectadasParaReporte(tx, cierre, ahora)
              : [];
          filas.push({
            fecha: cierre.fecha,
            todoElDia: cierre.todoElDia,
            horaInicio: cierre.horaInicio,
            horaFin: cierre.horaFin,
            motivo: cierre.motivo,
            detalle: cierre.detalle,
            estado: cierre.estado,
            anulacion: cierre.anulacion,
            clases: clases.map((clase) => ({
              clase: {
                id: clase.id,
                nivel: clase.nivel,
                diaSemana: clase.diaSemana as ClaseDeReporte['diaSemana'],
                horaInicio: clase.horaInicio,
                horaFin: clase.horaFin,
              },
              entrenador: clase.entrenador,
              alumnosAfectados: clase.alumnosAfectados,
              recuperacion: clase.recuperacion,
            })),
          });
        }
        const respuesta = respuestaCierresYRecuperacionesSchema.parse({
          reporte: 'CIERRES_RECUPERACIONES',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: null,
          cierres: filas,
          totales: totalesDeCierres(filas),
        });
        return { reporte: 'CIERRES_RECUPERACIONES' as const, respuesta, etiquetas: {} };
      },
      OPCIONES_DE_LECTURA,
    );
  }
}
