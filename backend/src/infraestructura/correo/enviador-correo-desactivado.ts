import { Injectable } from '@nestjs/common';
import type { EnviadorCorreo } from './enviador-correo';

/**
 * Enviador con `CORREO_PROVEEDOR=ninguno` (spec 028, D-37): no hace nada. No lee el mensaje, no registra y no guarda nada, así que ningún
 * dato del mensaje (destinatario, enlace, token) sale ni queda en el registro. Los servicios siguen armando los mensajes igual.
 */
@Injectable()
export class EnviadorCorreoDesactivado implements EnviadorCorreo {
  /** Ni siquiera declara el parámetro: no hay forma de que lea el mensaje (DT-8). */
  readonly enviar: EnviadorCorreo['enviar'] = () => Promise.resolve();
}
