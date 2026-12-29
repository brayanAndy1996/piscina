import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import {
  ALUMNOS_ENCONTRADOS_MAXIMOS,
  edadEnFecha,
  type NivelNatacion,
  type ResultadoDeMisAlumnos,
  resultadoDeMisAlumnosSchema,
} from '@aquagestion/contratos';
import { normalizarPalabra } from '../../comun/busqueda/normalizar';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { coincidePorNombre, ordenarAlumnos } from './dominio/lista';

/** Como mucho 30 búsquedas por minuto de un mismo usuario (criterio 7). */
export const LIMITE_DE_BUSQUEDAS = 30;
const VENTANA_DE_BUSQUEDAS_MS = 60_000;

interface FilaDeBusqueda {
  id: string;
  nombres: string;
  apellidos: string;
  nivel: NivelNatacion;
  fecha_nacimiento: string;
}

/**
 * La búsqueda de alumnos del entrenador (spec 041a, criterios 6 y 7; DT-5): solo por nombre, sobre los alumnos visibles de la academia. Lee `id`, nombres, apellidos, nivel y fecha de
 * nacimiento (nunca el DNI ni el contacto) y compara en memoria con las funciones de la 025 (sin mayúsculas ni tildes, `%` y `_` son texto). Todas las palabras del texto tienen que estar:
 * aquí no se ignoran las de más, para que «a a a a a xyz» no liste a casi todos. Sin páginas ni total: como mucho 20 y `hayMas`. El límite por usuario va antes de la base.
 */
@Injectable()
export class BusquedaDelEntrenadorService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ThrottlerStorage) private readonly limites: ThrottlerStorage,
  ) {}

  async buscar(academiaId: string, usuarioId: string, texto: string): Promise<ResultadoDeMisAlumnos> {
    await this.contar(usuarioId);
    const hoy = hoyEnLima(this.reloj.ahora());
    const palabras = texto
      .split(/\s+/)
      .filter((palabra) => palabra !== '')
      .map(normalizarPalabra);
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      (tx) => tx.cliente.$queryRaw<FilaDeBusqueda[]>`
        SELECT id::text AS id, nombres, apellidos, nivel::text AS nivel, to_char(fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento
          FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND estado NOT IN ('CLIENTE', 'INACTIVO')`,
    );
    const encontrados = ordenarAlumnos(
      filas.filter((fila) => coincidePorNombre(fila.nombres, fila.apellidos, palabras)),
    );
    return resultadoDeMisAlumnosSchema.parse({
      alumnos: encontrados.slice(0, ALUMNOS_ENCONTRADOS_MAXIMOS).map((fila) => ({
        id: fila.id,
        nombres: fila.nombres,
        apellidos: fila.apellidos,
        edad: edadEnFecha(fila.fecha_nacimiento, hoy),
        nivel: fila.nivel,
      })),
      hayMas: encontrados.length > ALUMNOS_ENCONTRADOS_MAXIMOS,
    });
  }

  private async contar(usuarioId: string): Promise<void> {
    const registro = await this.limites.increment(
      `buscar-alumnos:${usuarioId}`,
      VENTANA_DE_BUSQUEDAS_MS,
      LIMITE_DE_BUSQUEDAS,
      VENTANA_DE_BUSQUEDAS_MS,
      'buscar-alumnos',
    );
    if (registro.isBlocked) throw new HttpException('Demasiadas solicitudes', HttpStatus.TOO_MANY_REQUESTS);
  }
}
