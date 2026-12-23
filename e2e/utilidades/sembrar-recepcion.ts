import { randomBytes, randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import sharp from 'sharp';
import { inscribir, llamar, sembrarCapturas, type ResultadoDelSembrado } from '../capturas/sembrar';
import { conLaAcademia } from './sembrar-evaluaciones';
import { fueraDeDomingo } from './horarios';

// Siembra de la E2E de la 021b (`pruebas/diseno.spec.ts`, criterios 79 a 82 y 62; la parte 2 usa además `exigirDatosDeLaParte2` y `crearClaseParticularPropia`): la academia de las capturas (`capturas/sembrar.ts`: administrador, secretaria, caja abierta con un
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
    sembrado.datos.cajaIdSecretaria ? null : 'la caja abierta de la secretaria',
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

/**
 * Lo que la parte 2 de la 021b (alumnos, mensualidades y clases particulares) necesita del sembrado de las capturas. Si falta algo, la prueba falla con el motivo en vez de
 * revisar pantallas vacías: un `axe` limpio sobre una ficha sin sus secciones no comprueba lo que dice.
 */
export function exigirDatosDeLaParte2(recepcion: Recepcion): void {
  const delSembrado = [
    'mensualidad del mes anterior',
    'clases recuperables',
    'uso de imagen',
    'foto 1',
    'foto 2',
    'clases particulares',
  ];
  const faltan = [
    recepcion.datos.alumnoARenovarId ? null : 'el alumno sin mensualidad que se puede renovar',
    ...recepcion.avisos.filter((aviso) => delSembrado.some((parte) => aviso.startsWith(parte))),
  ].filter((falta) => falta !== null);
  if (faltan.length > 0) throw new Error(`No se pudo sembrar lo de la parte 2 de la 021b: ${faltan.join(' | ')}`);
}

/** Una clase particular nueva, autorizada y por cobrar, de la persona sembrada, para cobrarla sin tocar las que comparten las demás pruebas. */
export async function crearClaseParticularPropia(
  admin: APIRequestContext,
  recepcion: Recepcion,
  diasAdelante: number,
  horaInicio: string,
): Promise<{ id: string; precio: string; fecha: string }> {
  const entrenador = await conLaAcademia(recepcion.base.academiaId, async (cliente) =>
    cliente.query<{ id: string }>('SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = $2', [
      recepcion.base.academiaId,
      recepcion.datos.cuentas.ENTRENADOR.dni,
    ]),
  );
  const entrenadorId = entrenador.rows[0]?.id;
  if (!entrenadorId) throw new Error('no se encontró al entrenador sembrado');
  // Sin particulares en domingo (038a, criterio 14).
  const fecha = fueraDeDomingo(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(
      new Date(Date.now() + diasAdelante * 86_400_000),
    ),
    1,
  );
  const creada = await llamar<{ claseParticular: { id: string; precio: string } }>(
    admin.post('/api/clases-particulares', {
      data: {
        claveIdempotencia: randomUUID(),
        alumnoId: recepcion.datos.segundoAlumnoId,
        entrenadorId,
        fecha,
        horaInicio,
        duracionMinutos: 60,
        precio: '55',
        autorizar: true,
      },
    }),
    'crear la clase particular propia',
  );
  return { id: creada.claseParticular.id, precio: creada.claseParticular.precio, fecha };
}
