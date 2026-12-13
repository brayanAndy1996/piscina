import type { ThrottlerStorage } from '@nestjs/throttler';
import type { Response } from 'express';
import type { AvisosDeLimites } from './avisos-de-limites';
import { LIMITE_FALLOS_INGRESO, LIMITE_INGRESO } from './limite-inicio-sesion';
import { ahoraDelAlmacen } from './reloj-del-almacen';

/** Intentos de una conexión en la ventana: su contador solo cuenta, nunca bloquea (límite máximo y sin tiempo de bloqueo). */
const INTENTOS = { name: 'ingreso-intentos', ttl: LIMITE_FALLOS_INGRESO.ttl, limit: Number.MAX_SAFE_INTEGER };

/** Lo que dura el 429 directo después de un rechazo (DT-13): el fin de un bloqueo puede llegar hasta este tiempo tarde. */
const PAUSA_DE_RECHAZO_MS = 1000;

/**
 * Los dos límites del ingreso a una academia, por clave de conexión y sumando todas las academias (spec 027, criterios 11 a 18): 60
 * peticiones por minuto y 10 fallos por minuto. Solo usa `ThrottlerStorage.increment` (DT-4): un almacén que nunca bloquea (las pruebas) los
 * apaga a los dos. No lee el DNI, la academia ni las cuentas: el bloqueo de cada usuario sigue en la base (criterio 17).
 *
 * - Peticiones: toda petición que no rechaza el límite de fallos cuenta antes de leer el cuerpo; pasadas 60, 429.
 * - Fallos (se evalúan primero): un fallo es un ingreso que pasó el límite anterior y no terminó en 200 (DT-5). Se cuentan al llegar (todo intento) y se
 *   descuentan cuando terminan en 200 o cuando los rechaza este mismo límite (marcas locales con la hora de llegada, que vencen a la vez que el
 *   intento del almacén). Así, con 30 peticiones simultáneas solo 10 llegan a verificar una clave (criterio 13) y un rechazo no alarga el
 *   bloqueo ni cuenta como fallo (criterio 14).
 */
export class LimitadorDeIngreso {
  /** Clave de conexión → horas de llegada de los intentos que no son fallos (ingresos con éxito y rechazos de este límite). */
  private readonly neutros = new Map<string, number[]>();
  /** Clave de conexión → hasta cuándo responde 429 directo, sin tocar el almacén (DT-13): acota el estado de una conexión bloqueada. */
  private readonly rechazadaHasta = new Map<string, number>();
  private ultimaLimpieza = 0;

  constructor(
    private readonly almacen: Pick<ThrottlerStorage, 'increment'>,
    private readonly avisos: AvisosDeLimites,
  ) {}

  /**
   * Cuenta la petición. Devuelve `true` si debe responder 429; si no, deja la respuesta preparada para descontar el intento cuando
   * termine en 200.
   */
  async rechaza(clave: string, respuesta: Response): Promise<boolean> {
    // Primero los fallos: la petición que este límite rechaza no suma en el de peticiones (así no alarga ningún bloqueo, criterio 14). Los
    // intentos se cuentan al llegar y de forma síncrona, antes de cualquier espera (criterio 13).
    const llegada = ahoraDelAlmacen();
    // Rechazo reciente (criterio 31 e, DT-13): durante 1 s después de un 429 la conexión sigue rechazada sin llamar al almacén ni guardar marcas;
    // sin esto, cada reintento de una conexión bloqueada sumaría un intento y una marca.
    if ((this.rechazadaHasta.get(clave) ?? 0) > llegada) return true;
    const intentos = await this.almacen.increment(
      `ingreso-intentos:${clave}`,
      INTENTOS.ttl,
      INTENTOS.limit,
      0,
      INTENTOS.name,
    );
    const previos = intentos.totalHits - 1 - this.contarNeutros(clave, ahoraDelAlmacen());
    if (previos >= LIMITE_FALLOS_INGRESO.limit) {
      this.marcarNeutro(clave, llegada);
      this.rechazadaHasta.set(clave, llegada + PAUSA_DE_RECHAZO_MS);
      this.avisos.bloqueo(LIMITE_FALLOS_INGRESO.name, clave, LIMITE_FALLOS_INGRESO.ttl);
      return true;
    }
    const peticiones = await this.almacen.increment(
      `ingreso:${clave}`,
      LIMITE_INGRESO.ttl,
      LIMITE_INGRESO.limit,
      LIMITE_INGRESO.ttl,
      LIMITE_INGRESO.name,
    );
    if (peticiones.isBlocked) {
      // Tampoco es un fallo: el rechazo del límite de peticiones no cuenta en el de fallos.
      this.marcarNeutro(clave, llegada);
      this.rechazadaHasta.set(clave, llegada + PAUSA_DE_RECHAZO_MS);
      this.avisos.bloqueo(LIMITE_INGRESO.name, clave, LIMITE_INGRESO.ttl);
      return true;
    }
    this.descontarSiTerminaEn200(clave, llegada, respuesta);
    return false;
  }

  /** Marca el intento como neutro justo antes de que salga la respuesta 200, para que la petición siguiente ya lo vea descontado. */
  private descontarSiTerminaEn200(clave: string, llegada: number, respuesta: Response): void {
    const original = respuesta.writeHead.bind(respuesta) as (...argumentos: unknown[]) => Response;
    const marcar = (): void => this.marcarNeutro(clave, llegada);
    let hecho = false;
    respuesta.writeHead = function envuelta(this: Response, ...argumentos: unknown[]): Response {
      if (!hecho) {
        hecho = true;
        const estado = typeof argumentos[0] === 'number' ? argumentos[0] : this.statusCode;
        if (estado === 200) marcar();
      }
      return original(...argumentos);
    } as typeof respuesta.writeHead;
  }

  private marcarNeutro(clave: string, llegada: number): void {
    const marcas = this.neutros.get(clave);
    if (marcas) marcas.push(llegada);
    else this.neutros.set(clave, [llegada]);
  }

  /** Cuántos intentos neutros siguen vigentes (los que llegaron hace menos de la ventana, igual que los intentos del almacén). */
  private contarNeutros(clave: string, ahora: number): number {
    this.limpiar(ahora);
    const marcas = this.neutros.get(clave);
    if (!marcas) return 0;
    const vigentes = marcas.filter((llegada) => llegada + LIMITE_FALLOS_INGRESO.ttl > ahora);
    if (vigentes.length === 0) this.neutros.delete(clave);
    else if (vigentes.length !== marcas.length) this.neutros.set(clave, vigentes);
    return vigentes.length;
  }

  /** Una vez por ventana quita las marcas vencidas de todas las claves, para que la memoria no crezca con conexiones que no vuelven. */
  private limpiar(ahora: number): void {
    if (ahora - this.ultimaLimpieza < LIMITE_FALLOS_INGRESO.ttl) return;
    this.ultimaLimpieza = ahora;
    for (const [clave, hasta] of this.rechazadaHasta) if (hasta <= ahora) this.rechazadaHasta.delete(clave);
    for (const [clave, marcas] of this.neutros) {
      const vigentes = marcas.filter((llegada) => llegada + LIMITE_FALLOS_INGRESO.ttl > ahora);
      if (vigentes.length === 0) this.neutros.delete(clave);
      else this.neutros.set(clave, vigentes);
    }
  }
}
