import { Inject, Injectable } from '@nestjs/common';
import {
  ALUMNOS_POR_PAGINA,
  type ConsultaListaAlumnos,
  type EstadoConCarnet,
  type ListaAlumnos,
  listaAlumnosSchema,
  type NivelNatacion,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerConfiguracion } from '../configuracion/lectura';
import { elegirMensualidades } from '../mensualidades/dominio/mensualidad-elegida';
import { mesAnterior, mesSiguiente } from '../mensualidades/dominio/ventana';
import { agruparPorMes, claveDelMes, leerMensualidadesParaEstado } from '../mensualidades/lectura-de-estado';
import { type AlumnoParaLista, dniBuscado, filtrarAlumnos, ordenarAlumnos, paginar } from './dominio/lista';

interface FilaDeAlumno {
  id: string;
  nombres: string;
  apellidos: string;
  nivel: NivelNatacion;
  estado: EstadoConCarnet;
  tiene_foto: boolean;
  coincide_dni: boolean;
}

/**
 * La lista de alumnos de recepción (spec 025a, criterios 3 a 14; DT-1 a DT-6, DT-18). Una sola lectura de la academia de la sesión en `REPEATABLE READ`
 * (los alumnos que no son `CLIENTE` y las matrículas de M−1, M y M+1 son una misma foto), sin bloqueos, sin escribir y sin auditar. El estado de la mensualidad
 * es el de `GET /api/mensualidades` (`elegirMensualidades`, una sola fuente); los filtros, el orden y la página se aplican en memoria con funciones puras. El DNI
 * se compara dentro de la base y nunca se lee hacia la aplicación (DT-5). El texto buscado no se registra en ninguna parte. «Ahora» es el reloj de la aplicación y
 * «hoy» y M son los de Lima, calculados una sola vez por petición.
 */
@Injectable()
export class ListaDeAlumnosService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ListaDeAlumnosService.name);
  }

  async listar(academiaId: string, consulta: ConsultaListaAlumnos): Promise<ListaAlumnos> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const mes = anioYMesEnLima(ahora);
    const claveDeM = claveDelMes(mes);
    const buscado = dniBuscado(consulta.texto);

    const { filas, diasPorVencer, mensualidades } = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const configuracion = await leerConfiguracion(tx, { registro: this.registro });
        const alumnos = await tx.cliente.$queryRaw<FilaDeAlumno[]>`
          SELECT id::text AS id, nombres, apellidos, nivel::text AS nivel, estado::text AS estado, (foto_clave IS NOT NULL) AS tiene_foto,
                 (${buscado}::text IS NOT NULL AND dni = ${buscado}::text) AS coincide_dni
            FROM alumnos
           WHERE academia_id = ${tx.academiaId}::uuid AND estado <> 'CLIENTE'`;
        const matriculas = await leerMensualidadesParaEstado(tx, [mesAnterior(mes), mes, mesSiguiente(mes)], null);
        return { filas: alumnos, diasPorVencer: configuracion.diasPorVencer, mensualidades: agruparPorMes(matriculas) };
      },
      { aislamiento: 'RepeatableRead' },
    );

    const conEstado: AlumnoParaLista[] = filas.map((fila) => {
      const meses = mensualidades.get(fila.id);
      const { estado, actual } =
        meses === undefined
          ? { estado: null, actual: null }
          : elegirMensualidades({ hoy, mes: claveDeM, diasPorVencer, meses });
      return {
        id: fila.id,
        nombres: fila.nombres,
        apellidos: fila.apellidos,
        nivel: fila.nivel,
        estado: fila.estado,
        // Como en el listado de mensualidades (010b): sin la fila que el estado pide, el alumno no sale ahí y aquí es «sin mensualidad».
        mensualidad: estado === null || actual === null ? null : estado,
        tieneFoto: fila.tiene_foto,
        pagoPendiente: false,
        coincideDni: fila.coincide_dni,
      };
    });

    const filtrados = ordenarAlumnos(filtrarAlumnos(conEstado, consulta));
    return listaAlumnosSchema.parse({
      mes: claveDeM,
      pagina: consulta.pagina,
      porPagina: ALUMNOS_POR_PAGINA,
      total: filtrados.length,
      clase: null,
      alumnos: paginar(filtrados, consulta.pagina).map((alumno) => ({
        id: alumno.id,
        nombres: alumno.nombres,
        apellidos: alumno.apellidos,
        nivel: alumno.nivel,
        estado: alumno.estado,
        mensualidad: alumno.mensualidad,
        tieneFoto: alumno.tieneFoto,
        pagoPendiente: alumno.pagoPendiente,
      })),
    });
  }
}
