// El aislamiento entre academias visto desde k6 (spec 026, criterio 40): cada persona de una respuesta debe ser de la academia de la
// sesión. La siembra da a cada academia su propia lista de apellidos maternos (criterio 17), sin repetirlos entre academias.
import { Counter } from 'k6/metrics';

export const cruceAcademia = new Counter('cruce_academia');

/** El apellido materno de un texto de apellidos (la última palabra). */
export function apellidoMaterno(apellidos) {
  const palabras = String(apellidos || '')
    .trim()
    .split(/\s+/);
  return palabras[palabras.length - 1] || '';
}

/** ¿El apellido materno es de la lista de la academia? */
export function esDeLaAcademia(apellidos, apellidosMaternos) {
  return apellidosMaternos.includes(apellidoMaterno(apellidos));
}

/** Cuenta un cruce si la persona no es de la academia. Devuelve `true` si es de la academia. */
export function comprobarPersona(persona, apellidosMaternos, etiquetas) {
  if (!persona || typeof persona.apellidos !== 'string') return true;
  const propia = esDeLaAcademia(persona.apellidos, apellidosMaternos);
  if (!propia) cruceAcademia.add(1, etiquetas);
  return propia;
}
