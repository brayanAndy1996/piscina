import { randomBytes, randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import sharp from 'sharp';
import { inscribir, llamar, sembrarCapturas, type ResultadoDelSembrado } from '../capturas/sembrar';

// Siembra de la E2E de la 021b-1 (`pruebas/diseno.spec.ts`, criterios 79 a 82 y 62): la academia de las capturas (`capturas/sembrar.ts`: administrador, secretaria, caja abierta con un
// egreso e ingresos por los tres métodos, un cobro en efectivo con su ticket, solicitudes en sus estados y dos comprobantes por verificar) más una función que crea un comprobante
// por verificar propio de cada prueba, para aprobarlo o rechazarlo sin tocar los datos que comparten las demás pruebas. Todo con datos inventados.

export type Recepcion = ResultadoDelSembrado;

/** Siembra la academia de recepción. `publico` es un cliente de la API sin sesión; `iniciarSesion` entra con una cuenta y devuelve un cliente con su sesión. */
export async function sembrarRecepcion(
  publico: APIRequestContext,
  iniciarSesion: (nombreCorto: string, dni: string) => Promise<APIRequestContext>,
): Promise<Recepcion> {
  const sembrado = await sembrarCapturas(publico, iniciarSesion);
  // La E2E necesita estos datos: sin ellos la prueba no comprueba lo que dice, así que falla en vez de omitir pantallas.
  const faltan = [
    sembrado.datos.cajaId ? null : 'la caja abierta',
    sembrado.datos.pagoId ? null : 'el cobro en efectivo con su ticket',
  ].filter((falta) => falta !== null);
  if (faltan.length > 0) {
    throw new Error(`No se pudo sembrar ${faltan.join(' ni ')}: ${sembrado.avisos.join(' | ') || 'sin avisos'}`);
  }
  return sembrado;
}

export interface ComprobantePropio {
  codigo: string;
  monto: string;
}

/**
 * Una solicitud nueva con su comprobante de Yape subido, como lo haría la persona (sin sesión y solo con el token de su solicitud): queda en la bandeja de verificación, lista
 * para que la prueba la apruebe o la rechace por la pantalla.
 */
export async function crearComprobantePropio(
  publico: APIRequestContext,
  admin: APIRequestContext,
  nombreCorto: string,
  numero: number,
): Promise<ComprobantePropio> {
  const solicitud = await inscribir(publico, nombreCorto, numero);
  const lista = await llamar<{ solicitudes: { codigo: string; monto: string }[] }>(
    admin.get('/api/solicitudes'),
    'solicitudes',
  );
  const encontrada = lista.solicitudes.find((s) => s.codigo === solicitud.codigo);
  if (!encontrada) throw new Error('la solicitud propia no aparece en el panel de solicitudes');
  const imagen = await sharp({ create: { width: 360, height: 640, channels: 3, background: '#f4f4f5' } })
    .jpeg()
    .toBuffer();
  await llamar(
    publico.put(`/api/a/${nombreCorto}/solicitudes/comprobante`, {
      data: imagen,
      headers: {
        'Content-Type': 'image/jpeg',
        'X-Token-Solicitud': solicitud.token,
        'X-Pago-Datos': JSON.stringify({
          claveIdempotencia: randomUUID(),
          metodo: 'YAPE',
          numeroOperacion: `PR${randomBytes(4).toString('hex').toUpperCase()}`,
          monto: encontrada.monto,
          fechaOperacion: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date()),
        }),
      },
    }),
    'subir el comprobante propio',
  );
  return { codigo: solicitud.codigo, monto: encontrada.monto };
}
