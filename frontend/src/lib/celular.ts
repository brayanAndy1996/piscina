/**
 * El celular al que se puede escribir por WhatsApp a partir del teléfono de la academia (lote 037b, criterio 5.3; D-43, P2): sin espacios,
 * guiones ni paréntesis y sin un `+51` o `51` delante, tienen que quedar 9 dígitos que empiecen con 9. Con un fijo u otro texto, `null`.
 */
export function celularParaWhatsApp(telefono: string | null | undefined): string | null {
  if (!telefono) return null;
  const numero = telefono.replace(/[\s()-]/g, '').replace(/^\+?51/, '');
  return /^9[0-9]{8}$/.test(numero) ? numero : null;
}
