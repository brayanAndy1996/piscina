import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos, errorParaRegistro, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { ventanaDeLaClase } from '../asistencia/dominio/ventana';
import { bloquearCierresCompartido } from '../cierres/bloqueo';
import { leerConfiguracion } from '../configuracion/lectura';
import { diaAnterior } from './dominio/decision';
import { type Pendiente, planificarPendientes } from './dominio/pendientes';
import { claveDeSesion } from './dominio/tipos';
import { insertarAsistencia, insertarFalta } from './escritura';
import { leerConAlumnos, leerEntrenadores, leerSesionesDeEntrenadores } from './lectura';

export interface PendientesRegistrados {
  readonly seguidas: number;
  readonly faltas: number;
}

const NADA: PendientesRegistrados = { seguidas: 0, faltas: 0 };

/**
 * Al terminar cada sesión de hoy o de ayer (spec 035a, criterios 8, 17 y 18): la asistencia de las seguidas y, si no hay asistencia válida del titular, su falta. La llama la tarea `faltas` cada 5 minutos para cada
 * academia activa y, antes de cambiar o desactivar una clase o a un entrenador, quien hace ese cambio (DT-7), en una transacción aparte para no mezclar sus bloqueos.
 *
 * Cada academia: primero, sin bloquear nada, se mira si hay algo pendiente. Si lo hay, en otra transacción: el consultivo `faltas-entrenadores:{academia}` (la tarea se salta la academia si otra instancia lo tiene; un
 * cambio lo espera) → las filas de los usuarios afectados con `FOR KEY SHARE` (así las marcas, que las toman `FOR UPDATE`, se ordenan con esto) → el compartido de los cierres → la cuenta otra vez → los `INSERT`, con
 * `ON CONFLICT DO NOTHING`, así que repetir o correr dos a la vez no duplica.
 */
@Injectable()
export class PendientesService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(PendientesService.name);
  }

  /** La vuelta de la tarea: una academia activa tras otra. No lanza: el error de una no frena a las demás. */
  async registrarDeTodas(): Promise<void> {
    const ahora = this.reloj.ahora();
    let academias: string[];
    try {
      academias = await this.baseDatos.comoPlataforma(async (tx) => {
        const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM academias WHERE estado = 'ACTIVA' ORDER BY id`;
        return filas.map((fila) => fila.id);
      });
    } catch (error) {
      this.registro.error(
        { err: errorParaRegistro(error) },
        'No se pudo leer la lista de academias para la asistencia de los entrenadores',
      );
      return;
    }
    for (const academiaId of academias) await this.registrarSinFallar(academiaId, ahora, false);
  }

  /** Lo pendiente de una academia antes de un cambio que lo alteraría (criterio 18). Si falla, se registra el error y el cambio sigue. */
  async registrarAntesDeUnCambio(academiaId: string): Promise<void> {
    await this.registrarSinFallar(academiaId, this.reloj.ahora(), true);
  }

  private async registrarSinFallar(academiaId: string, ahora: Date, esperar: boolean): Promise<void> {
    try {
      const { seguidas, faltas } = await this.registrar(academiaId, ahora, esperar);
      if (seguidas + faltas > 0) {
        this.registro.info({ academiaId, seguidas, faltas }, 'Asistencia de entrenadores registrada');
      }
    } catch (error) {
      this.registro.error(
        { err: errorParaRegistro(error), academiaId },
        'No se pudo registrar la asistencia pendiente de los entrenadores de una academia',
      );
    }
  }

  private async registrar(academiaId: string, ahora: Date, esperar: boolean): Promise<PendientesRegistrados> {
    const previstos = await this.baseDatos.conAcademia(academiaId, (tx) => this.calcular(tx, ahora));
    if (previstos.length === 0) return NADA;
    const usuarios = [
      ...new Set(
        previstos.flatMap((pendiente) =>
          pendiente.tipo === 'SEGUIDA'
            ? [pendiente.marca.entrenadorId, pendiente.marca.registradoPor]
            : [pendiente.sesion.titularId],
        ),
      ),
    ];
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      if (!(await this.tomarElConsultivo(tx, esperar))) return NADA;
      await tx.cliente.$queryRaw`
        SELECT id FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${usuarios}::uuid[]) ORDER BY id FOR KEY SHARE`;
      await bloquearCierresCompartido(tx);
      return this.guardar(tx, ahora, await this.calcular(tx, ahora));
    });
  }

  private async tomarElConsultivo(tx: TransaccionAcademia, esperar: boolean): Promise<boolean> {
    const llave = `faltas-entrenadores:${tx.academiaId}`;
    if (esperar) {
      // `$executeRaw` y no `$queryRaw`: la función devuelve `void`, que Prisma no sabe leer.
      await tx.cliente
        .$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${llave}::text, 0))`;
      return true;
    }
    const filas = await tx.cliente.$queryRaw<{ tomado: boolean }[]>`
      SELECT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(${llave}::text, 0)) AS tomado`;
    return filas[0]?.tomado === true;
  }

  /** Lo pendiente de ayer y de hoy, sin escribir. */
  private async calcular(tx: TransaccionAcademia, ahora: Date): Promise<Pendiente[]> {
    const hoy = hoyEnLima(ahora);
    const datos = await leerSesionesDeEntrenadores(tx, { desde: diaAnterior(hoy), hasta: hoy });
    const porResolver = datos.sesiones.filter(
      (sesion) =>
        !sesion.cerrada &&
        (sesion.marca === null || (sesion.marca.tipo === 'REEMPLAZO' && !sesion.conFalta)) &&
        ventanaDeLaClase(sesion.fecha, sesion.horaInicio, sesion.horaFin).fin <= ahora,
    );
    if (porResolver.length === 0) return [];
    const conAlumnos = await leerConAlumnos(
      tx,
      porResolver.filter((sesion) => !sesion.conFalta),
      datos.clases,
    );
    const configuracion = await leerConfiguracion(tx, { registro: this.registro });
    return planificarPendientes({
      ahora,
      sesiones: datos.sesiones,
      particulares: datos.particulares,
      entrenadores: await leerEntrenadores(tx),
      conAlumnos,
      toleranciaMinutos: configuracion.toleranciaTardanzaMinutos,
      nuevoId: randomUUID,
    });
  }

  private async guardar(
    tx: TransaccionAcademia,
    ahora: Date,
    pendientes: readonly Pendiente[],
  ): Promise<PendientesRegistrados> {
    let seguidas = 0;
    let faltas = 0;
    /** Las marcas que no se pudieron crear (otra transacción llegó antes): lo que las seguía se vuelve a calcular en la vuelta siguiente. */
    const sinCrear = new Set<string>();
    const sesionesSinCrear = new Set<string>();
    for (const pendiente of pendientes) {
      const clave = claveDeSesion(pendiente.sesion.claseId, pendiente.sesion.fecha);
      if (pendiente.tipo === 'SEGUIDA') {
        const creada =
          !sinCrear.has(pendiente.marca.continuaDe ?? '') &&
          (await insertarAsistencia(
            tx,
            { marca: pendiente.marca, sesion: pendiente.sesion, registradoEn: ahora, clave: null },
            true,
          ));
        if (creada) seguidas++;
        else {
          sinCrear.add(pendiente.marca.id);
          sesionesSinCrear.add(clave);
        }
      } else if (!sesionesSinCrear.has(clave) && (await insertarFalta(tx, pendiente.sesion, ahora))) {
        faltas++;
      }
    }
    return { seguidas, faltas };
  }
}
