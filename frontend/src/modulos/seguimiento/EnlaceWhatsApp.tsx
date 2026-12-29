import { ESTILO_BOTON } from '../../componentes/ui';
import { celularParaWhatsApp } from '../../lib/celular';
import { formatearSoles } from '../../lib/dinero';

/** Lo que lleva el mensaje: el código de la solicitud, el primer nombre del alumno y el total a pagar. Nada más (D-34 P6). */
export interface DatosDelMensaje {
  codigo: string;
  nombre: string;
  /** El total a pagar como texto (`"88.00"`): se formatea con el formato de la web. */
  monto: string;
}

/**
 * El mensaje con el que la persona le escribe a la academia, para consultar o para enviar su comprobante (criterio 27 de 023; lote 037b,
 * criterio 5.3). Nunca lleva el DNI, el enlace de seguimiento, el token ni datos de salud: solo el código, el primer nombre y el monto.
 */
export function mensajeDeWhatsApp({ codigo, nombre, monto }: DatosDelMensaje): string {
  return `Hola, les escribo por la solicitud ${codigo} de ${nombre}, por ${formatearSoles(monto)}.`;
}

/** `https://wa.me/51{celular}?text={mensaje}`, con el texto codificado: ni `&`, ni `#`, ni `?` del nombre quedan sueltos en la dirección. */
export function enlaceDeWhatsApp(celular: string, datos: DatosDelMensaje): string {
  return `https://wa.me/51${celular}?text=${encodeURIComponent(mensajeDeWhatsApp(datos))}`;
}

/**
 * El único bloque de WhatsApp de la confirmación y del seguimiento, arriba de los datos de pago (lote 037b, criterios 5.1 a 5.3; D-08). El
 * número es el de comprobantes y, si no hay, el teléfono de la academia solo si es un celular; con un fijo se ofrece llamar. El sistema no
 * envía nada: solo abre WhatsApp en otra pestaña. `noopener noreferrer` evita que WhatsApp reciba la dirección de esta página, que en el
 * seguimiento lleva el token.
 */
export function BloqueWhatsApp({
  whatsappComprobantes,
  telefono,
  mensaje,
  className = 'hundido',
}: {
  whatsappComprobantes: string | undefined;
  telefono: string | null;
  mensaje: DatosDelMensaje;
  /** La superficie del bloque: `hundido` dentro de una tarjeta, `tarjeta` suelto en la página. */
  className?: string;
}) {
  const celular = whatsappComprobantes || celularParaWhatsApp(telefono);
  if (!celular) {
    if (!telefono) return null;
    return (
      <p className={`${className} p-4 break-words text-noche`}>
        ¿Dudas o ya pagaste? Llama a la academia al {telefono}.
      </p>
    );
  }
  return (
    <div className={`${className} space-y-2 p-4`}>
      <h2 className="titulo-tarjeta">¿Dudas o ya pagaste? Escríbenos por WhatsApp</h2>
      <p className="text-sm text-noche">
        Envía la foto del comprobante o tu consulta al{' '}
        <span className="font-mono font-semibold tabular-nums">{celular}</span>.
      </p>
      <a
        href={enlaceDeWhatsApp(celular, mensaje)}
        target="_blank"
        rel="noopener noreferrer"
        className={`${ESTILO_BOTON.secundario} w-full py-2 text-center sm:w-auto`}
      >
        Escribir por WhatsApp al {celular}
        <span className="sr-only"> (se abre en otra pestaña)</span>
      </a>
    </div>
  );
}
