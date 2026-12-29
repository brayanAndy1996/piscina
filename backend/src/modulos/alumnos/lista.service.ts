import { Inject, Injectable } from '@nestjs/common';
import {
  ALUMNOS_POR_PAGINA,
  type AlumnoDeLaLista,
  type ConsultaListaAlumnos,
  type ListaAlumnos,
  listaAlumnosSchema,
  type NivelNatacion,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerConfiguracion } from '../configuracion/lectura';
import { leerMatriculasQueOcupan, leerMatriculasQueOcupanElBloque } from '../matriculas';
import { elegirMensualidades } from '../mensualidades/dominio/mensualidad-elegida';
import { mesAnterior, mesSiguiente } from '../mensualidades/dominio/ventana';
import { agruparPorMes, claveDelMes, leerMensualidadesParaEstado } from '../mensualidades/lectura-de-estado';
import { type AlumnoParaLista, dniBuscado, filtrarAlumnos, ordenarAlumnos, paginar } from './dominio/lista';

interface FilaDeAlumno {
  id: string;
  nombres: string;
  apellidos: string;
  nivel: NivelNatacion;
  estado: AlumnoDeLaLista['estado'];
  tiene_foto: boolean;
  coincide_dni: boolean;
}

interface FilaDeClase {
  id: string;
  nivel: NivelNatacion;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  activo: boolean;
}

/**
 * La lista de alumnos de recepción (spec 025a, criterios 3 a 14; DT-1 a DT-6, DT-18) y su vista por clase (025b, criterios 25 a 28; DT-7). Una sola lectura de la academia de la sesión en `REPEATABLE READ`
 * (los alumnos y las matrículas de M−1, M y M+1 son una misma foto), sin bloqueos, sin escribir y sin auditar. El estado de la mensualidad
 * es el de `GET /api/mensualidades` (`elegirMensualidades`, una sola fuente); los filtros, el orden y la página se aplican en memoria con funciones puras. El DNI
 * se compara dentro de la base y nunca se lee hacia la aplicación (DT-5). El texto buscado no se registra en ninguna parte. «Ahora» es el reloj de la aplicación y
 * «hoy» y M son los de Lima, calculados una sola vez por petición.
 *
 * Sin `claseId`, la población son los alumnos que no son `CLIENTE`. Con `claseId`, son las personas con una matrícula que ocupa cupo en esa clase en M o M+1
 * (`leerMatriculasQueOcupan`, la misma condición con la que se cuenta la ocupación): una fila por persona, con `pagoPendiente` si la matrícula está `RESERVADA`;
 * incluye al `CLIENTE` de una inscripción nueva (P-1) y al `INACTIVO`. Una clase que no existe o es de otra academia responde con `clase: null` y nadie (criterio 28). Con `horario` (038b, criterio 39), las
 * personas de ese día y hora (de un nivel, si se pide), con `clase: null`.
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
    const claseId = consulta.claseId;
    const horario = consulta.horario;
    const porBloque = claseId !== undefined || horario !== undefined;
    const mesPedido = consulta.mes === 'SIGUIENTE' ? mesSiguiente(mes) : mes;

    const { filas, clase, pendientes, diasPorVencer, mensualidades } = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const configuracion = await leerConfiguracion(tx, { registro: this.registro });
        let clase: FilaDeClase | null = null;
        let pendientes = new Set<string>();
        let alumnos: FilaDeAlumno[];
        if (!porBloque) {
          alumnos = await tx.cliente.$queryRaw<FilaDeAlumno[]>`
            SELECT id::text AS id, nombres, apellidos, nivel::text AS nivel, estado::text AS estado, (foto_clave IS NOT NULL) AS tiene_foto,
                   (${buscado}::text IS NOT NULL AND dni = ${buscado}::text) AS coincide_dni
              FROM alumnos
             WHERE academia_id = ${tx.academiaId}::uuid AND estado <> 'CLIENTE'`;
        } else {
          const clases =
            claseId === undefined
              ? []
              : await tx.cliente.$queryRaw<FilaDeClase[]>`
            SELECT id::text AS id, nivel::text AS nivel, dia_semana::int AS dia_semana, to_char(hora_inicio, 'HH24:MI') AS hora_inicio,
                   to_char(hora_fin, 'HH24:MI') AS hora_fin, activo
              FROM clases
             WHERE academia_id = ${tx.academiaId}::uuid AND id = ${claseId}::uuid`;
          clase = clases[0] ?? null;
          // La vista por día y hora (038b, criterio 39): todos los de la hora o, con nivel, su clase o su grupo sin entrenador. Una clase inactiva ya no tiene filas unidas en la vista: se buscan las
          // de su nivel, día y hora (038a, DT-13).
          const ocupan =
            horario !== undefined
              ? await leerMatriculasQueOcupanElBloque(
                  tx,
                  { nivel: horario.nivel ?? null, diaSemana: horario.diaSemana, horaInicio: horario.horaInicio },
                  mesPedido,
                  ahora,
                )
              : clase === null
                ? []
                : clase.activo
                  ? await leerMatriculasQueOcupan(tx, [clase.id], mesPedido, ahora)
                  : await leerMatriculasQueOcupanElBloque(
                      tx,
                      { nivel: clase.nivel, diaSemana: clase.dia_semana, horaInicio: clase.hora_inicio },
                      mesPedido,
                      ahora,
                    );
          pendientes = new Set(
            ocupan.filter((matricula) => matricula.reservada).map((matricula) => matricula.alumnoId),
          );
          const ids = ocupan.map((matricula) => matricula.alumnoId);
          alumnos =
            ids.length === 0
              ? []
              : await tx.cliente.$queryRaw<FilaDeAlumno[]>`
                  SELECT id::text AS id, nombres, apellidos, nivel::text AS nivel, estado::text AS estado, (foto_clave IS NOT NULL) AS tiene_foto,
                         (${buscado}::text IS NOT NULL AND dni = ${buscado}::text) AS coincide_dni
                    FROM alumnos
                   WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${ids}::uuid[])`;
        }
        const matriculas = await leerMensualidadesParaEstado(tx, [mesAnterior(mes), mes, mesSiguiente(mes)], null);
        return {
          filas: alumnos,
          clase,
          pendientes,
          diasPorVencer: configuracion.diasPorVencer,
          mensualidades: agruparPorMes(matriculas),
        };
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
        // Como en el listado de mensualidades (010b): sin la fila que el estado pide, el alumno no sale ahí y aquí es «sin mensualidad». El `CLIENTE` nunca tiene mensualidad.
        mensualidad: fila.estado === 'CLIENTE' || estado === null || actual === null ? null : estado,
        tieneFoto: fila.tiene_foto,
        pagoPendiente: pendientes.has(fila.id),
        coincideDni: fila.coincide_dni,
      };
    });

    const filtrados = ordenarAlumnos(filtrarAlumnos(conEstado, consulta));
    return listaAlumnosSchema.parse({
      mes: porBloque ? claveDelMes(mesPedido) : claveDeM,
      pagina: consulta.pagina,
      porPagina: ALUMNOS_POR_PAGINA,
      total: filtrados.length,
      clase:
        clase === null
          ? null
          : {
              id: clase.id,
              nivel: clase.nivel,
              diaSemana: clase.dia_semana,
              horaInicio: clase.hora_inicio,
              horaFin: clase.hora_fin,
              activo: clase.activo,
            },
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
