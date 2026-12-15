import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ahoraDelAlmacen } from './reloj-del-almacen';

const MINUTO = 60_000;

/**
 * Líneas del registro técnico de los límites de peticiones (spec 027, criterios 22 a 24). Solo escribe en el registro de pino: nada va a la
 * tabla de auditoría (DR-9 de 002). Nunca recibe ni escribe el DNI, el usuario, la clave, el cuerpo, el token, las cookies, el nombre corto
 * ni el texto de `X-Forwarded-For`: solo la regla, la clave de conexión (una IP o su bloque /64, P-7) y la ventana. El estado es de la
 * instancia, como los contadores (PO-6 de 002), y se limpia al consultar (sin temporizadores).
 */
@Injectable()
export class AvisosDeLimites {
  /** `regla|clave` → hasta cuándo ya se avisó del bloqueo vigente (milisegundos del reloj del proceso). */
  private readonly avisados = new Map<string, number>();
  private ultimaLimpieza = 0;
  private ultimoAvisoDeIp = Number.NEGATIVE_INFINITY;

  constructor(private readonly registro: PinoLogger) {
    this.registro.setContext(AvisosDeLimites.name);
  }

  /**
   * Una línea `warn` cuando una clave de conexión pasa a estar bloqueada por una regla: la primera petición rechazada de ese bloqueo, no cada
   * 429 (DT-7). `ventanaMs` es lo que dura el bloqueo; mientras no pase, no se vuelve a avisar de esa regla y esa clave.
   */
  bloqueo(regla: string, clave: string, ventanaMs: number): void {
    const ahora = ahoraDelAlmacen();
    this.limpiar(ahora);
    const id = `${regla}|${clave}`;
    const hasta = this.avisados.get(id);
    if (hasta !== undefined && hasta > ahora) return;
    this.avisados.set(id, ahora + ventanaMs);
    this.registro.warn(
      { evento: 'limite_de_peticiones', regla, clave, ventanaSegundos: Math.round(ventanaMs / 1000) },
      'Límite de peticiones alcanzado: la conexión queda bloqueada hasta que termine la ventana',
    );
  }

  /** Aviso del criterio 23: la dirección elegida no es una IP. Sin el valor recibido y como mucho una línea por minuto por instancia. */
  ipNoValida(): void {
    const ahora = ahoraDelAlmacen();
    if (ahora - this.ultimoAvisoDeIp < MINUTO) return;
    this.ultimoAvisoDeIp = ahora;
    this.registro.warn(
      { evento: 'ip_de_cliente_no_valida' },
      'La dirección del cliente no es una IP: los límites la cuentan con una clave compartida',
    );
  }

  /** Línea de arranque del criterio 24: cuántos proxies de confianza hay (no la lista) y que los contadores están en la memoria de la instancia. */
  arranque(proxies: number, produccion: boolean): void {
    if (proxies === 0 && produccion) {
      this.registro.warn(
        { evento: 'limite_de_peticiones_arranque', proxies },
        'Límites de peticiones: 0 proxies de confianza, los contadores están en la memoria de esta instancia. La API usa la dirección de la conexión como IP del cliente: detrás de un proxy hay que configurar PROXIES_DE_CONFIANZA',
      );
      return;
    }
    this.registro.info(
      { evento: 'limite_de_peticiones_arranque', proxies },
      `Límites de peticiones: ${proxies} proxies de confianza, los contadores están en la memoria de esta instancia`,
    );
  }

  private limpiar(ahora: number): void {
    if (ahora - this.ultimaLimpieza < MINUTO) return;
    this.ultimaLimpieza = ahora;
    for (const [id, hasta] of this.avisados) if (hasta <= ahora) this.avisados.delete(id);
  }
}
