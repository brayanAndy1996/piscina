import { Inject, Injectable } from '@nestjs/common';
import {
  type ClasesDeLaLista,
  clasesDeLaListaSchema,
  type DiaSemana,
  type NivelNatacion,
} from '@aquagestion/contratos';
import { anioYMesEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { ordenDeClases } from '../clases/dominio/clase';
import { leerHorariosSinClase, leerMatriculasQueOcupan } from '../matriculas';
import { textoDelMes } from '../mensualidades/dominio/ventana';

interface FilaDeClase {
  id: string;
  nivel: NivelNatacion;
  dia_semana: DiaSemana;
  hora_inicio: string;
  hora_fin: string;
}

/**
 * Las clases para filtrar y contar (spec 025b, criterio 29; P16, DT-8; 038b, criterio 39): las clases **activas** de la academia de la sesión y, con ellas, los grupos «Sin entrenador asignado» (`id: null`)
 * con alumnos en el mes, por día, hora de inicio, nivel e id, cada una con cuántas personas tienen una
 * matrícula que ocupa cupo en ella en el mes en curso (`total`) y cuántas de ellas con el pago pendiente (`pagoPendiente`, la matrícula `RESERVADA`). Cuenta con `leerMatriculasQueOcupan`, la misma lectura
 * de la vista por clase de `POST /api/alumnos/lista`, así que `total` coincide con el de esa vista leída en el mismo instante. Una sola lectura de la academia en `REPEATABLE READ`, sin bloqueos, sin escribir
 * y sin auditar. Sin entrenador, aforo ni nombres. «Ahora» y M son los del reloj de la aplicación en America/Lima.
 */
@Injectable()
export class ClasesDeLaListaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async leer(academiaId: string): Promise<ClasesDeLaLista> {
    const ahora = this.reloj.ahora();
    const mes = anioYMesEnLima(ahora);
    const { clases, ocupan, sinClase } = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const filas = await tx.cliente.$queryRaw<FilaDeClase[]>`
          SELECT id::text AS id, nivel::text AS nivel, dia_semana::int AS dia_semana, to_char(hora_inicio, 'HH24:MI') AS hora_inicio,
                 to_char(hora_fin, 'HH24:MI') AS hora_fin
            FROM clases
           WHERE academia_id = ${tx.academiaId}::uuid AND activo`;
        const personas = await leerMatriculasQueOcupan(
          tx,
          filas.map((fila) => fila.id),
          mes,
          ahora,
        );
        const sinClase = (await leerHorariosSinClase(tx, mes, ahora)).filter((fila) => fila.mes === textoDelMes(mes));
        return { clases: filas, ocupan: personas, sinClase };
      },
      { aislamiento: 'RepeatableRead' },
    );

    const total = new Map<string, number>();
    const pendientes = new Map<string, number>();
    for (const persona of ocupan) {
      total.set(persona.claseId, (total.get(persona.claseId) ?? 0) + 1);
      if (persona.reservada) pendientes.set(persona.claseId, (pendientes.get(persona.claseId) ?? 0) + 1);
    }
    const deClases: ClasesDeLaLista['clases'] = clases.map((fila) => ({
      id: fila.id,
      nivel: fila.nivel,
      diaSemana: fila.dia_semana,
      horaInicio: fila.hora_inicio,
      horaFin: fila.hora_fin,
      total: total.get(fila.id) ?? 0,
      pagoPendiente: pendientes.get(fila.id) ?? 0,
    }));
    const grupos: ClasesDeLaLista['clases'] = sinClase.map((fila) => ({
      id: null,
      nivel: fila.nivel,
      diaSemana: fila.diaSemana,
      horaInicio: fila.horaInicio,
      horaFin: fila.horaFin,
      total: fila.alumnos,
      pagoPendiente: fila.pagoPendiente,
    }));
    return clasesDeLaListaSchema.parse({
      mes: textoDelMes(mes),
      clases: [...deClases, ...grupos].sort((a, b) =>
        ordenDeClases({ ...a, id: a.id ?? '' }, { ...b, id: b.id ?? '' }),
      ),
    });
  }
}
