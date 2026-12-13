import { formatearSoles } from '../../lib/dinero';
import { ESTILO_BOTON } from '../../componentes/ui';

/** Lo que lleva el mensaje: el código de la solicitud, el primer nombre del alumno y el total a pagar. Nada más (D-34 P6). */
export interface DatosDelMensaje {
  codigo: string;
  nombre: string;
  /** El total a pagar como texto (`"88.00"`): se formatea con el formato de la web. */
  monto: string;
}

/**
 * El mensaje que la persona le envía a la academia con su comprobante (criterio 27 de 023). Nunca lleva el DNI, el enlace de seguimiento, el
 * token ni datos de salud: solo el código, el primer nombre y el monto.
 */
export function mensajeDeWhatsApp({ codigo, nombre, monto }: DatosDelMensaje): string {
  return `Hola, les envío el comprobante de pago de la solicitud ${codigo} de ${nombre}, por ${formatearSoles(monto)}.`;
}

/** `https://wa.me/51{celular}?text={mensaje}`, con el texto codificado: ni `&`, ni `#`, ni `?` del nombre quedan sueltos en la dirección. */
export function enlaceDeWhatsApp(celular: string, datos: DatosDelMensaje): string {
  return `https://wa.me/51${celular}?text=${encodeURIComponent(mensajeDeWhatsApp(datos))}`;
}

/**
 * «¿Prefieres enviarlo por WhatsApp?», el número de la academia y el enlace para abrir la conversación (criterios 27 a 29 de 023, D-08). El
 * sistema no envía nada: solo abre WhatsApp en otra pestaña. `noopener noreferrer` evita que WhatsApp reciba la dirección de esta página,
 * que en el seguimiento lleva el token.
 */
export function BloqueWhatsApp({ celular, datos }: { celular: string; datos: DatosDelMensaje }) {
  return (
    <div className="hundido space-y-2 p-4">
      <h3 className="titulo-tarjeta">¿Prefieres enviarlo por WhatsApp?</h3>
      <p className="text-sm text-noche">
        Envía la foto del comprobante al <span className="font-mono font-semibold tabular-nums">{celular}</span>.
      </p>
      <a
        href={enlaceDeWhatsApp(celular, datos)}
        target="_blank"
        rel="noopener noreferrer"
        className={`${ESTILO_BOTON.secundario} w-full sm:w-auto`}
      >
        Enviar comprobante por WhatsApp<span className="sr-only"> (se abre en otra pestaña)</span>
      </a>
    </div>
  );
}
