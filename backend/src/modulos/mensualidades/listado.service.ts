import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { ConsultaListadoMensualidades, ListadoMensualidades } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { ErrorNegocio } from '../../comun/errores';
import { hoyEnLima } from '../../comun/fechas';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../comun/validacion';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerConfiguracion } from '../configuracion/lectura';
import { armarListado } from './armar-listado';
import { mesAnterior, mesDeTexto, mesSiguiente } from './dominio/ventana';
import { claveDelMes, indiceDelMes, leerMensualidadesParaEstado, leerMesesPagados } from './lectura-de-estado';

/** Como mucho estas filas por respuesta (DT-14); `hayMas` avisa si había más. */
export const MAXIMO_DE_FILAS_DEL_LISTADO = 500;

const clave = claveDelMes;

/**
 * El listado de mensualidades (spec 010b, criterios 25 y 26; HU-11, DT-14). Una sola lectura de la academia de la sesión, sin bloqueos, sin escribir y
 * sin auditar: las matrículas pagadas o en verificación de los meses X−1, X y (si X es el mes en curso) X+1 de los alumnos que no son `CLIENTE` ni
 * `INACTIVO`, con su plan y sus clases. `estadoDeMensualidad` decide el estado de cada alumno en memoria; los filtros y los totales se aplican después
 * y la respuesta corta en `MAXIMO_DE_FILAS_DEL_LISTADO` filas. «Ahora» es el reloj de la aplicación y «hoy» es el de Lima.
 */
@Injectable()
export class ListadoDeMensualidadesService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ListadoDeMensualidadesService.name);
  }

  async listar(academiaId: string, consulta: ConsultaListadoMensualidades): Promise<ListadoMensualidades> {
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const ahora = this.reloj.ahora();
      const hoy = hoyEnLima(ahora);
      const enCurso = mesDeTexto(hoy.slice(0, 7));
      const pedido = consulta.mes === undefined ? enCurso : mesDeTexto(consulta.mes);
      if (indiceDelMes(pedido) > indiceDelMes(enCurso)) {
        throw new ErrorNegocio(HttpStatus.BAD_REQUEST, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, {
          errores: [{ campo: 'mes', mensaje: 'El mes no puede ser posterior al mes en curso.' }],
        });
      }
      const esElMesEnCurso = indiceDelMes(pedido) === indiceDelMes(enCurso);
      const configuracion = await leerConfiguracion(tx, { registro: this.registro });

      const anterior = mesAnterior(pedido);
      const siguiente = mesSiguiente(pedido);
      const filas = await leerMensualidadesParaEstado(
        tx,
        esElMesEnCurso ? [anterior, pedido, siguiente] : [anterior, pedido],
        consulta.alumnoId?.toLowerCase() ?? null,
      );
      const mesesPagados = await leerMesesPagados(tx, enCurso, consulta.alumnoId?.toLowerCase() ?? null);
      const armado = armarListado({
        filas,
        mesesPagados,
        hoy,
        mes: clave(pedido),
        diasPorVencer: configuracion.diasPorVencer,
        filtros: { estado: consulta.estado, planId: consulta.planId, claseId: consulta.claseId, nivel: consulta.nivel },
      });
      return {
        mes: clave(pedido),
        hoy,
        totales: { ...armado.totales },
        alumnos: armado.alumnos.slice(0, MAXIMO_DE_FILAS_DEL_LISTADO).map(({ fila }) => fila),
        hayMas: armado.alumnos.length > MAXIMO_DE_FILAS_DEL_LISTADO,
      };
    });
  }
}
