import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos, errorParaRegistro, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { ventanaDeLaClase } from '../asistencia/dominio/ventana';
import { bloquearCierresCompartido } from '../cierres/bloqueo';
import { leerConfiguracion } from '../configuracion/lectura';
import { bloquearPendientes, bloquearUsuariosEnOrden } from './bloqueos';
import { diaAnterior } from './dominio/decision';
import { type Pendiente, planificarPendientes } from './dominio/pendientes';
import { claveDeSesion, type SesionDeEntrenador } from './dominio/tipos';
import { insertarAsistencia, insertarFalta } from './escritura';
import { leerConAlumnos, leerEntrenadores, leerSesionesDeEntrenadores } from './lectura';

export interface PendientesRegistrados {
  readonly seguidas: number;
  readonly faltas: number;
}

const NADA: PendientesRegistrados = { seguidas: 0, faltas: 0 };

/** El cambio que está por hacerse: la clase cuyo entrenador, estado o vigencia cambia, o el entrenador que se desactiva. */
export interface CambioPrevisto {
  readonly claseId?: string;
  readonly entrenadorId?: string;
}

/** Cuántas veces se vuelve a bloquear si, al recalcular, aparece alguien más a quien nombrar. */
const INTENTOS_DE_BLOQUEO = 3;

/** Las filas de `usuarios` que nombran las llaves foráneas de lo que se va a insertar. */
function usuariosDe(pendientes: readonly Pendiente[]): string[] {
  return pendientes.flatMap((pendiente) =>
    pendiente.tipo === 'SEGUIDA'
      ? [pendiente.marca.entrenadorId, pendiente.marca.registradoPor]
      : [pendiente.sesion.titularId],
  );
}

/**
 * Al terminar cada sesión de hoy o de ayer (spec 035a, criterios 8, 17 y 18): la asistencia de las seguidas y, si no hay asistencia válida del titular, su falta. La llama la tarea `faltas` cada 5 minutos para cada
 * academia activa y, antes de cambiar o desactivar una clase o a un entrenador, quien hace ese cambio (DT-7), en una transacción aparte para no mezclar sus bloqueos. En ese caso resuelve además lo del titular de
 * antes en la sesión en curso que el cambio toca (criterio 18, b y c).
 *
 * Cada academia: primero, sin bloquear nada, se mira si hay algo pendiente. Si lo hay, en otra transacción: el consultivo `faltas-entrenadores:{academia}` (la tarea se salta la academia si otra instancia lo tiene; un
 * cambio lo espera) → las filas de los usuarios afectados con `FOR KEY SHARE` (así las marcas, que las toman `FOR UPDATE`, se ordenan con esto) → el compartido de los cierres → la cuenta otra vez → los `INSERT`, con
 * `ON CONFLICT DO NOTHING`, así que repetir o correr dos a la vez no duplica (`bloqueos.ts`).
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
  async registrarAntesDeUnCambio(academiaId: string, cambio?: CambioPrevisto): Promise<void> {
    await this.registrarSinFallar(academiaId, this.reloj.ahora(), true, cambio);
  }

  private async registrarSinFallar(
    academiaId: string,
    ahora: Date,
    esperar: boolean,
    cambio?: CambioPrevisto,
  ): Promise<void> {
    try {
      const { seguidas, faltas } = await this.registrar(academiaId, ahora, esperar, cambio);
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

  private async registrar(
    academiaId: string,
    ahora: Date,
    esperar: boolean,
    cambio: CambioPrevisto | undefined,
  ): Promise<PendientesRegistrados> {
    const previstos = await this.baseDatos.conAcademia(academiaId, (tx) => this.calcular(tx, ahora, cambio));
    if (previstos.length === 0) return NADA;
    const usuarios = new Set(usuariosDe(previstos));
    for (let intento = 1; ; intento++) {
      const registrados = await this.baseDatos.conAcademia(academiaId, async (tx) => {
        if (!(await bloquearPendientes(tx, esperar))) return NADA;
        await bloquearUsuariosEnOrden(tx, { soloLlaves: [...usuarios] });
        await bloquearCierresCompartido(tx);
        const pendientes = await this.calcular(tx, ahora, cambio);
        const sinBloquear = usuariosDe(pendientes).filter((id) => !usuarios.has(id));
        // Alguien más marcó mientras se esperaba: sin escribir nada, se vuelve a bloquear con él, en orden.
        if (sinBloquear.length > 0 && intento < INTENTOS_DE_BLOQUEO) {
          for (const id of sinBloquear) usuarios.add(id);
          return null;
        }
        return this.guardar(tx, ahora, pendientes);
      });
      if (registrados) return registrados;
    }
  }

  /** Lo pendiente de ayer y de hoy, sin escribir. */
  private async calcular(
    tx: TransaccionAcademia,
    ahora: Date,
    cambio: CambioPrevisto | undefined,
  ): Promise<Pendiente[]> {
    const hoy = hoyEnLima(ahora);
    const datos = await leerSesionesDeEntrenadores(tx, { desde: diaAnterior(hoy), hasta: hoy });
    const seVaACambiar = (sesion: SesionDeEntrenador): boolean =>
      sesion.claseId === cambio?.claseId || sesion.titularId === cambio?.entrenadorId;
    const porResolver = datos.sesiones.filter((sesion) => {
      if (sesion.cerrada || !(sesion.marca === null || (sesion.marca.tipo === 'REEMPLAZO' && !sesion.conFalta))) {
        return false;
      }
      const { inicio, fin } = ventanaDeLaClase(sesion.fecha, sesion.horaInicio, sesion.horaFin);
      return fin <= ahora || (inicio <= ahora && seVaACambiar(sesion));
    });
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
      seVaACambiar,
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
