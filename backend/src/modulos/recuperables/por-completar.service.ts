import { Inject, Injectable } from '@nestjs/common';
import {
  type ClasesPorCompletar,
  clasesPorCompletarSchema,
  MAXIMO_DE_ALUMNOS_POR_COMPLETAR,
} from '@aquagestion/contratos';
import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { mesAnterior, textoDelMes } from '../mensualidades/dominio/ventana';
import { leerClasesDelMes } from './lectura-extras';
import { type FilaDeAlumnoDeLaLista, leerAlumnosDelMesPasado, ordenarPorAsignar } from './lectura-por-completar';

/**
 * «Clases por completar» de recepción (spec 045b, criterio 31; P-4, D-08, D-37): dos listas en pantalla, sin enviar ningún mensaje. `esteMes`, los alumnos a los que les faltan clases por programar, con la
 * **misma** definición de la ficha (`leerClasesDelMes`, criterio 4); `mesPasado`, los que tienen clases no usadas del mes anterior ya cerrado y sin pase vigente. Una sola lectura `RepeatableRead` de la
 * academia de la sesión: no bloquea, no escribe y no audita.
 */
@Injectable()
export class PorCompletarService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async listas(academiaId: string): Promise<ClasesPorCompletar> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const mes = anioYMesEnLima(ahora);
    const limite = MAXIMO_DE_ALUMNOS_POR_COMPLETAR + 1;
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const delMes = await leerClasesDelMes(tx, { mes, ahora, hoy, alumnoId: null });
        const conFaltas = new Map(delMes.filter((d) => d.porAsignar > 0).map((d) => [d.alumnoId, d]));
        const esteMes = await ordenarPorAsignar(tx, [...conFaltas.values()], limite);
        const mesPasado = await leerAlumnosDelMesPasado(tx, mesAnterior(mes), limite);

        const persona = (fila: FilaDeAlumnoDeLaLista) => ({
          alumnoId: fila.alumnoId,
          nombres: fila.nombres,
          apellidos: fila.apellidos,
          nivel: fila.nivel,
        });
        return clasesPorCompletarSchema.parse({
          hoy,
          mes: textoDelMes(mes),
          esteMes: {
            alumnos: esteMes.slice(0, MAXIMO_DE_ALUMNOS_POR_COMPLETAR).map((fila) => {
              const clases = conFaltas.get(fila.alumnoId)!;
              return {
                ...persona(fila),
                restantes: clases.restantes,
                enSuHorario: clases.enSuHorario,
                extras: clases.extras,
                porAsignar: clases.porAsignar,
              };
            }),
            hayMas: esteMes.length > MAXIMO_DE_ALUMNOS_POR_COMPLETAR,
          },
          mesPasado: {
            alumnos: mesPasado
              .slice(0, MAXIMO_DE_ALUMNOS_POR_COMPLETAR)
              .map((fila) => ({ ...persona(fila), noUsadas: fila.noUsadas })),
            hayMas: mesPasado.length > MAXIMO_DE_ALUMNOS_POR_COMPLETAR,
          },
        });
      },
      { aislamiento: 'RepeatableRead' },
    );
  }
}
