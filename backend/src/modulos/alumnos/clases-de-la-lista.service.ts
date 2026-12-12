import { Inject, Injectable } from '@nestjs/common';
import { type ClasesDeLaLista, clasesDeLaListaSchema, type NivelNatacion } from '@aquagestion/contratos';
import { anioYMesEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { ordenDeClases } from '../clases/dominio/clase';
import { leerMatriculasQueOcupan } from '../matriculas';
import { textoDelMes } from '../mensualidades/dominio/ventana';

interface FilaDeClase {
  id: string;
  nivel: NivelNatacion;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
}

/**
 * Las clases para filtrar y contar (spec 025b, criterio 29; P16, DT-8): las clases **activas** de la academia de la sesión, por día, hora de inicio, nivel e id, cada una con cuántas personas tienen una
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
    const { clases, ocupan } = await this.baseDatos.conAcademia(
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
        return { clases: filas, ocupan: personas };
      },
      { aislamiento: 'RepeatableRead' },
    );

    const total = new Map<string, number>();
    const pendientes = new Map<string, number>();
    for (const persona of ocupan) {
      total.set(persona.claseId, (total.get(persona.claseId) ?? 0) + 1);
      if (persona.reservada) pendientes.set(persona.claseId, (pendientes.get(persona.claseId) ?? 0) + 1);
    }
    return clasesDeLaListaSchema.parse({
      mes: textoDelMes(mes),
      clases: clases
        .map((fila) => ({
          id: fila.id,
          nivel: fila.nivel,
          diaSemana: fila.dia_semana,
          horaInicio: fila.hora_inicio,
          horaFin: fila.hora_fin,
        }))
        .sort(ordenDeClases)
        .map((clase) => ({
          ...clase,
          total: total.get(clase.id) ?? 0,
          pagoPendiente: pendientes.get(clase.id) ?? 0,
        })),
    });
  }
}
