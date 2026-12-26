/**
 * Los textos de la cuenta y la falta de pago. Los de la D-43 (punto 20) van literales: no se reescriben. La web no cuenta días: el número sale de
 * `diasParaBloqueo`.
 */

export const TEXTO_EN_REVISION = 'Estamos revisando tu pago.';
export const TEXTO_RENUEVA = 'Renueva tu plan o tu cuenta será bloqueada';

export function textoPorBloquear(diasParaBloqueo: number): string {
  const cuando = diasParaBloqueo === 1 ? 'mañana' : `en ${diasParaBloqueo} días`;
  return `Tu cuenta se bloqueará ${cuando}. Por favor, cancela tu pago o acércate a la academia`;
}

export const TEXTO_CUENTA_BLOQUEADA = 'Tu cuenta está bloqueada por falta de pago';
export const TEXTO_PARA_VOLVER = 'Para volver a entrar, paga tu mensualidad en la academia';
export const TEXTO_PAGO_RECIBIDO = 'Ya recibimos tu pago. Pide en recepción que reactiven tu cuenta.';
