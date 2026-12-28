import { Inject, Injectable } from '@nestjs/common';
import {
  respuestaAsistenciaAlumnoSchema,
  respuestaAsistenciaEntrenadoresSchema,
  respuestaAsistenciaGeneralSchema,
  respuestaMensualidadesSchema,
  TOPE_DE_FILAS_DE_REPORTE,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../../comun/fechas';
import { PATRON_UUID } from '../../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../../infraestructura/reloj';
import { alumnoNoEncontrado } from '../../alumnos';
import { leerRegistrosDeEntrenadores } from '../../asistencia-entrenadores';
import { leerAlumnoParaReporte, leerAsistenciaDelMes, leerSesionesPorRango } from '../../asistencia';
import { leerCuposPorHora } from '../../clases';
import type { SesionVerificada } from '../../autenticacion/tipos';
import { leerConfiguracion } from '../../configuracion';
import { armarListado, leerMensualidadesParaEstado, mesAnterior, mesDeTexto, mesSiguiente } from '../../mensualidades';
import {
  type ConsultaResueltaDeAsistencia,
  type ConsultaResueltaDeAsistenciaAlumno,
  type ConsultaResueltaDeAsistenciaEntrenadores,
  type ConsultaResueltaDeAsistenciaGeneral,
  type ConsultaResueltaDeMensualidades,
  type ReporteDeAsistencia,
  resolverConsultaDeAsistencia,
} from '../acceso-asistencia';
import { armarAsistenciaGeneral, mesesDelPeriodo, totalesDelPeriodo, totalesDeRegistros } from '../dominio/asistencia';
import { reporteDemasiadoGrande } from '../errores';
import type { DefinicionDeReporte } from '../exportacion/definicion';
import { documentoDeLecturaDeAsistencia } from '../exportacion/documentos-operacion';
import { filtrosDeAsistenciaParaLaRespuesta, leerEtiquetasDeAsistencia } from './etiquetas-asistencia';
import type { LecturaDeAsistencia } from './lectura-de-asistencia';
import { ReportesDeOperacionService } from './reportes-operacion.service';

const OPCIONES_DE_LECTURA = { aislamiento: 'RepeatableRead' } as const;

/** El nombre de la ruta de cada reporte en el nombre del archivo. */
const NOMBRE_EN_EL_ARCHIVO: Readonly<Record<ReporteDeAsistencia, string>> = {
  ASISTENCIA_GENERAL: 'asistencia-general',
  ASISTENCIA_ALUMNO: 'asistencia-alumno',
  MENSUALIDADES: 'mensualidades',
  CLASES_PARTICULARES: 'clases-particulares',
  OCUPACION_AFORO: 'ocupacion-aforo',
  EXCEPCIONES: 'excepciones',
  CIERRES_RECUPERACIONES: 'cierres-recuperaciones',
  ASISTENCIA_ENTRENADORES: 'asistencia-entrenadores',
};

/**
 * Los reportes de asistencia y mensualidades R4, R5 y R7 (spec 034a) y R6 de los entrenadores (035b); los de operación R10, R11, R13 y R15 (034b) los lee `ReportesDeOperacionService`, con la misma definición y el mismo despacho. Cada uno corre en una sola transacción `REPEATABLE READ` de la academia de la sesión (una sola foto de la base,
 * criterio 13), sin `bloquearActorVigente`, sin `FOR UPDATE` y sin auditoría, con el «ahora» de la lectura tomado dentro de la transacción. Las cifras salen de las lecturas de cada
 * módulo (asistencia y mensualidades) y se arman con `Decimal` en el dominio; cada respuesta se valida con su esquema estricto antes de salir. Antes de responder se cuentan las
 * filas de detalle y, pasadas 5 000, responde 422 (criterio 13). La respuesta del JSON y la de los archivos son la misma lectura.
 */
@Injectable()
export class ReportesDeAsistenciaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
    private readonly operacion: ReportesDeOperacionService,
  ) {
    this.registro.setContext(ReportesDeAsistenciaService.name);
  }

  /** Las comprobaciones de acceso y de parámetros de un reporte, antes de leer nada (criterio 2). */
  resolver(reporte: ReporteDeAsistencia, sesion: SesionVerificada, cruda: Record<string, string | string[]>) {
    return resolverConsultaDeAsistencia(reporte, sesion, cruda, this.reloj.ahora());
  }

  /** La definición de un reporte de asistencia para `ExportacionService` (034, DT-5): `VER_REPORTES_ASISTENCIA`. */
  definicion(reporte: ReporteDeAsistencia): DefinicionDeReporte<ConsultaResueltaDeAsistencia, LecturaDeAsistencia> {
    return {
      permiso: 'VER_REPORTES_ASISTENCIA',
      nombreEnArchivo: NOMBRE_EN_EL_ARCHIVO[reporte],
      resolver: (sesion, cruda) => this.resolver(reporte, sesion, cruda),
      leer: (academiaId, consulta) => this.leer(academiaId, consulta),
      documento: (lectura, contexto) => documentoDeLecturaDeAsistencia(lectura, contexto),
      // R7 es de un solo mes: `mensualidades-{mes}` (criterio 31); los demás, `{desde}-al-{hasta}` (R5 con meses).
      periodoEnElNombre: ({ respuesta }) =>
        respuesta.reporte === 'MENSUALIDADES' ? respuesta.desde : `${respuesta.desde}-al-${respuesta.hasta}`,
    };
  }

  /** `GET /api/reportes/{reporte}`: la respuesta en JSON. */
  async leerEnJson(
    reporte: ReporteDeAsistencia,
    sesion: SesionVerificada,
    cruda: Record<string, string | string[]>,
  ): Promise<LecturaDeAsistencia['respuesta']> {
    const lectura = await this.leer(sesion.usuario.academiaId, this.resolver(reporte, sesion, cruda));
    return lectura.respuesta;
  }

  /** La lectura de una consulta ya resuelta, en la academia dada (la de la sesión). */
  leer(academiaId: string, consulta: ConsultaResueltaDeAsistencia): Promise<LecturaDeAsistencia> {
    switch (consulta.reporte) {
      case 'ASISTENCIA_GENERAL':
        return this.leerAsistenciaGeneral(academiaId, consulta);
      case 'ASISTENCIA_ALUMNO':
        return this.leerAsistenciaAlumno(academiaId, consulta);
      case 'ASISTENCIA_ENTRENADORES':
        return this.leerAsistenciaDeEntrenadores(academiaId, consulta);
      case 'MENSUALIDADES':
        return this.leerMensualidades(academiaId, consulta);
      case 'CLASES_PARTICULARES':
        return this.operacion.leerClasesParticulares(academiaId, consulta);
      case 'OCUPACION_AFORO':
        return this.operacion.leerOcupacionDeAforo(academiaId, consulta);
      case 'EXCEPCIONES':
        return this.operacion.leerExcepciones(academiaId, consulta);
      case 'CIERRES_RECUPERACIONES':
        return this.operacion.leerCierresYRecuperaciones(academiaId, consulta);
    }
  }

  /**
   * R4 (criterios 15 a 18): las sesiones del rango de las clases que cumplen los filtros; con `SUS_CLASES`, solo las clases activas del entrenador de la sesión (DR-4), por su id
   * y no por su nombre. Pide una sesión más que el tope para saber si se pasó, sin traer nunca más.
   */
  private leerAsistenciaGeneral(
    academiaId: string,
    consulta: ConsultaResueltaDeAsistenciaGeneral,
  ): Promise<LecturaDeAsistencia> {
    const { filtros } = consulta;
    const soloDelEntrenador = consulta.alcance === 'SUS_CLASES' ? consulta.usuarioId : undefined;
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const sesiones = await leerSesionesPorRango(tx, {
          desde: consulta.desde,
          hasta: consulta.hasta,
          claseId: filtros.claseId,
          nivel: filtros.nivel,
          horaInicio: filtros.horaInicio,
          entrenadorId: filtros.entrenadorId,
          soloDelEntrenador,
          limite: TOPE_DE_FILAS_DE_REPORTE + 1,
        });
        if (sesiones.length > TOPE_DE_FILAS_DE_REPORTE) throw reporteDemasiadoGrande();
        const etiquetas = await leerEtiquetasDeAsistencia(tx, filtros, soloDelEntrenador);
        // El bloque por hora y su porcentaje solo valen sobre toda la hora (038b, criterio 36): con un filtro de clase, nivel o entrenador, o con `SUS_CLASES`, son `null`.
        const parcial =
          consulta.alcance === 'SUS_CLASES' ||
          filtros.claseId !== undefined ||
          filtros.nivel !== undefined ||
          filtros.entrenadorId !== undefined;
        const cupos = parcial ? null : await leerCuposPorHora(tx);
        const respuesta = respuestaAsistenciaGeneralSchema.parse({
          reporte: 'ASISTENCIA_GENERAL',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosDeAsistenciaParaLaRespuesta(filtros, etiquetas),
          ...armarAsistenciaGeneral(sesiones, cupos),
        });
        return { reporte: 'ASISTENCIA_GENERAL' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  /**
   * R5 (criterios 8, 19 y 20): primero el alumno (el mismo 404 de la 009b si no se puede mostrar) y después, por cada mes del periodo, la lectura del mes de la 009b en la misma
   * transacción: la matrícula y los registros son exactamente los de la ficha y los del panel del alumno.
   */
  private leerAsistenciaAlumno(
    academiaId: string,
    consulta: ConsultaResueltaDeAsistenciaAlumno,
  ): Promise<LecturaDeAsistencia> {
    // Un texto que no es un UUID es el mismo 404 que uno que no existe, sin abrir la transacción.
    if (!PATRON_UUID.test(consulta.alumnoId)) return Promise.reject(alumnoNoEncontrado());
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const alumno = await leerAlumnoParaReporte(tx, consulta.alumnoId);
        if (alumno === null) throw alumnoNoEncontrado();
        const meses = [];
        let registros = 0;
        for (const mes of mesesDelPeriodo(consulta.desde, consulta.hasta)) {
          const delMes = await leerAsistenciaDelMes(tx, consulta.alumnoId, mes);
          registros += delMes.registros.length;
          if (registros > TOPE_DE_FILAS_DE_REPORTE) throw reporteDemasiadoGrande();
          meses.push({
            mes: delMes.mes,
            matricula: delMes.matricula,
            registros: delMes.registros,
            totales: totalesDeRegistros(delMes.registros),
          });
        }
        const respuesta = respuestaAsistenciaAlumnoSchema.parse({
          reporte: 'ASISTENCIA_ALUMNO',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: null,
          alumno,
          meses,
          totales: totalesDelPeriodo(meses),
        });
        return { reporte: 'ASISTENCIA_ALUMNO' as const, respuesta, etiquetas: {} };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  /**
   * R6 (spec 035b, criterios 23 a 27): lo registrado del periodo (asistencias y faltas de los entrenadores, con las particulares realizadas de R10), la misma lectura de «Mi asistencia». El tope de 5 000 es de
   * los registros (y el de R10 para sus particulares).
   */
  private leerAsistenciaDeEntrenadores(
    academiaId: string,
    consulta: ConsultaResueltaDeAsistenciaEntrenadores,
  ): Promise<LecturaDeAsistencia> {
    const { filtros } = consulta;
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const leido = await leerRegistrosDeEntrenadores(
          tx,
          { desde: consulta.desde, hasta: consulta.hasta },
          ahora,
          filtros.entrenadorId,
        );
        if (leido.registros.length > TOPE_DE_FILAS_DE_REPORTE || leido.demasiadasParticulares) {
          throw reporteDemasiadoGrande();
        }
        const etiquetas = await leerEtiquetasDeAsistencia(tx, filtros);
        const respuesta = respuestaAsistenciaEntrenadoresSchema.parse({
          reporte: 'ASISTENCIA_ENTRENADORES',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosDeAsistenciaParaLaRespuesta(filtros, etiquetas),
          porEntrenador: leido.porEntrenador,
          registros: leido.registros,
          totales: leido.totales,
        });
        return { reporte: 'ASISTENCIA_ENTRENADORES' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  /**
   * R7 (criterios 21 y 22): los alumnos del listado de mensualidades de la 010b con el estado de `estadoDeMensualidad` y los `diasPorVencer` de la academia, armados con la
   * misma función (`armarListado`) pero sin el corte de 500: el tope es el de los reportes (5 000, con 422).
   */
  private leerMensualidades(
    academiaId: string,
    consulta: ConsultaResueltaDeMensualidades,
  ): Promise<LecturaDeAsistencia> {
    const { filtros } = consulta;
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const hoy = hoyEnLima(ahora);
        const mes = consulta.desde;
        const pedido = mesDeTexto(mes);
        const configuracion = await leerConfiguracion(tx, { registro: this.registro });
        const filas = await leerMensualidadesParaEstado(
          tx,
          mes === hoy.slice(0, 7) ? [mesAnterior(pedido), pedido, mesSiguiente(pedido)] : [mesAnterior(pedido), pedido],
          null,
        );
        const armado = armarListado({
          filas,
          hoy,
          mes,
          diasPorVencer: configuracion.diasPorVencer,
          filtros,
        });
        if (armado.alumnos.length > TOPE_DE_FILAS_DE_REPORTE) throw reporteDemasiadoGrande();
        const etiquetas = await leerEtiquetasDeAsistencia(tx, filtros);
        const respuesta = respuestaMensualidadesSchema.parse({
          reporte: 'MENSUALIDADES',
          desde: mes,
          hasta: mes,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosDeAsistenciaParaLaRespuesta(filtros, etiquetas),
          alumnos: armado.alumnos.map(({ fila, mesPagado }) => ({
            alumnoId: fila.alumnoId,
            nombres: fila.nombres,
            apellidos: fila.apellidos,
            nivel: fila.nivel,
            estado: fila.estado,
            mesPagado,
            mensualidad: {
              mes: fila.mensualidad.mes,
              plan: { nombre: fila.mensualidad.plan.nombre },
              clases: fila.mensualidad.clases.map(({ diaSemana, horaInicio, horaFin }) => ({
                diaSemana,
                horaInicio,
                horaFin,
              })),
              clasesUsadas: fila.mensualidad.clasesUsadas,
              clasesTotales: fila.mensualidad.clasesTotales,
            },
            siguiente: fila.siguiente,
          })),
          totales: { ...armado.totales, conMesPagado: armado.conMesPagado },
        });
        return { reporte: 'MENSUALIDADES' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }
}
