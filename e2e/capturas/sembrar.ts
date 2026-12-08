import { randomBytes, randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import sharp from 'sharp';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';
import { sembrarMultimedia, type DatosDeLasFotos } from '../utilidades/sembrar-multimedia';
import type { DatosDeCapturas } from './pantallas';

// Sembrado de las capturas (spec 021, criterio 46). Parte del escenario de la E2E de la multimedia (`sembrar-multimedia.ts`: academia propia con nombre único, administrador,
// secretaria, entrenadores, una alumna con su cuenta y su apoderado, planes, clases, matrículas y asistencias, todo por SQL y con datos inventados) y le suma, por la API real y con
// la sesión del administrador, lo que cada pantalla necesita para no verse vacía: la caja abierta con un egreso, tres solicitudes de inscripción (una cobrada en efectivo, con su ticket;
// una con comprobante de Yape por verificar; una pendiente de pago, con su enlace de seguimiento), un código de descuento y un día de cierre.
// Todo lo que viene por la API es de mejor esfuerzo: si una parte falla se anota en `avisos` y la pantalla se captura igual, sin esos datos.

/** Una llamada a la API que debe responder 2xx; si no, falla con el estado y el cuerpo (para el aviso). */
async function llamar<T>(
  respuesta: Promise<{ ok(): boolean; status(): number; text(): Promise<string>; json(): Promise<unknown> }>,
  que: string,
): Promise<T> {
  const r = await respuesta;
  if (!r.ok()) throw new Error(`${que}: ${r.status()} ${(await r.text()).slice(0, 300)}`);
  return (await r.json()) as T;
}

interface FormularioInscripcion {
  mes: string;
  hoy: string;
  planes: {
    id: string;
    vecesPorSemana: number;
    diasPermitidos: number[];
    franjasPermitidas: string[];
    nivelesAplicables: string[];
  }[];
  clases: { id: string; nivel: string; diaSemana: number; horaInicio: string; cuposRestantes: number }[];
  consentimientos: { version: string };
}

/** Una solicitud de inscripción nueva por el formulario público (sin sesión); devuelve el código y el token del enlace de seguimiento. */
async function inscribir(
  publico: APIRequestContext,
  nombreCorto: string,
  numero: number,
): Promise<{ codigo: string; token: string; dni: string }> {
  const formulario = await llamar<FormularioInscripcion>(
    publico.get(`/api/a/${nombreCorto}/inscripcion`),
    'formulario',
  );
  const plan = formulario.planes[0];
  if (!plan) throw new Error('no hay planes vigentes');
  const nivel = plan.nivelesAplicables[0] ?? 'BASICO';
  // Las clases del plan: una por día distinto (el plan de las pruebas es de 2 veces por semana), de ese nivel y con cupo.
  const elegidas: string[] = [];
  const dias = new Set<number>();
  for (const clase of formulario.clases) {
    if (elegidas.length >= plan.vecesPorSemana) break;
    if (clase.nivel !== nivel || clase.cuposRestantes < 1 || dias.has(clase.diaSemana)) continue;
    if (!plan.diasPermitidos.includes(clase.diaSemana) || !plan.franjasPermitidas.includes(clase.horaInicio)) continue;
    dias.add(clase.diaSemana);
    elegidas.push(clase.id);
  }
  if (elegidas.length === 0) throw new Error('no hay clases con cupo para el plan');
  const cotizacion = await llamar<{ cotizacion: { monto: string } }>(
    publico.post(`/api/a/${nombreCorto}/inscripcion/cotizacion`, {
      data: { planId: plan.id, nivel, claseIds: elegidas, mes: formulario.mes },
    }),
    'cotización',
  );
  const dni = dniInventado();
  const creada = await llamar<{ solicitud: { codigo: string; token: string } }>(
    publico.post(`/api/a/${nombreCorto}/inscripcion`, {
      data: {
        claveIdempotencia: randomUUID(),
        alumno: {
          nombres: ['Lucía Valeria', 'Diego Alonso', 'Mía Fernanda'][numero % 3],
          apellidos: ['Torres Huamán', 'Chávez Ríos', 'Salas Pinto'][numero % 3],
          dni,
          fechaNacimiento: '1994-06-15',
          telefono: `9${String(10_000_000 + numero * 1111).slice(0, 8)}`,
          nivel,
        },
        fichaMedica: {
          tipoSangre: 'O_POSITIVO',
          contactoEmergencia: { nombre: 'Marta Huamán Rojas', telefono: '988777666' },
        },
        inscripcion: {
          planId: plan.id,
          claseIds: elegidas,
          mes: formulario.mes,
          montoMostrado: cotizacion.cotizacion.monto,
        },
        consentimientos: { version: formulario.consentimientos.version, datosPersonales: true, deslinde: true },
      },
    }),
    'inscripción',
  );
  return { ...creada.solicitud, dni };
}

export interface ResultadoDelSembrado {
  datos: DatosDeCapturas;
  /** Lo que no se pudo sembrar por la API: la pantalla se captura igual, sin esos datos. */
  avisos: string[];
  /** Para borrar nada: solo informativo (la base de pruebas se comparte con las E2E y cada corrida usa su propia academia). */
  base: DatosDeLasFotos;
}

/**
 * Siembra la academia de las capturas. `publico` es un cliente de la API sin sesión; `iniciarSesion` entra con una cuenta y devuelve un cliente con su sesión
 * (lo da `capturas.spec.ts`, que es quien conserva las sesiones por rol).
 */
export async function sembrarCapturas(
  publico: APIRequestContext,
  iniciarSesion: (nombreCorto: string, dni: string) => Promise<APIRequestContext>,
): Promise<ResultadoDelSembrado> {
  const base = await sembrarMultimedia();
  const avisos: string[] = [];

  // Todas las cuentas entran directo al panel: sin el cambio obligatorio de la primera vez (RN-02), que ya tiene su propia E2E.
  await conLaAcademia(base.academiaId, async (cliente) => {
    await cliente.query('UPDATE usuarios SET debe_cambiar_clave = false WHERE academia_id = $1::uuid', [
      base.academiaId,
    ]);
  });

  const datos: DatosDeCapturas = {
    nombreCorto: base.nombreCorto,
    nombreAcademia: base.nombreAcademia,
    alumnoId: base.alumnoConAlergia.id,
    pagoId: null,
    cajaId: null,
    cierreId: null,
    tokenSeguimiento: null,
    cuentas: {
      ADMIN: { dni: base.administrador.dni },
      SECRETARIA: { dni: base.secretaria.dni },
      ENTRENADOR: { dni: base.entrenador.dni },
      ALUMNO: { dni: base.alumnoConAlergia.dni },
    },
  };

  const intentar = async (que: string, trabajo: () => Promise<void>) => {
    try {
      await trabajo();
    } catch (error) {
      avisos.push(`${que}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  // Las tres solicitudes salen del formulario público, que no necesita sesión.
  const solicitudes: { codigo: string; token: string; dni: string }[] = [];
  for (let numero = 0; numero < 3; numero += 1) {
    await intentar(`inscripción ${numero + 1}`, async () => {
      solicitudes.push(await inscribir(publico, base.nombreCorto, numero));
    });
  }
  const [paraCobrar, paraYape, pendiente] = solicitudes;
  datos.tokenSeguimiento = pendiente?.token ?? paraYape?.token ?? paraCobrar?.token ?? null;

  const hoy = new Date();
  const hoyLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(hoy);

  // Lo que sigue lo hace el administrador con su sesión.
  let admin: APIRequestContext | null = null;
  await intentar('sesión del administrador', async () => {
    admin = await iniciarSesion(base.nombreCorto, base.administrador.dni);
  });
  if (admin) {
    const api: APIRequestContext = admin;

    if (paraYape) {
      await intentar('comprobante de Yape', async () => {
        const imagen = await sharp({ create: { width: 360, height: 640, channels: 3, background: '#f4f4f5' } })
          .jpeg()
          .toBuffer();
        const lista = await llamar<{ solicitudes: { codigo: string; monto: string }[] }>(
          api.get('/api/solicitudes'),
          'solicitudes',
        );
        const solicitud = lista.solicitudes.find((s) => s.codigo === paraYape.codigo);
        if (!solicitud) throw new Error('no aparece en el panel de solicitudes');
        // El comprobante lo sube la persona, sin sesión: solo necesita el token de su solicitud.
        await llamar(
          publico.put(`/api/a/${base.nombreCorto}/solicitudes/comprobante`, {
            data: imagen,
            headers: {
              'Content-Type': 'image/jpeg',
              'X-Token-Solicitud': paraYape.token,
              'X-Pago-Datos': JSON.stringify({
                claveIdempotencia: randomUUID(),
                metodo: 'YAPE',
                numeroOperacion: `YP${randomBytes(4).toString('hex').toUpperCase()}`,
                monto: solicitud.monto,
                fechaOperacion: hoyLima,
              }),
            },
          }),
          'subir comprobante',
        );
      });
    }

    await intentar('abrir la caja', async () => {
      const abierta = await llamar<{ caja: { id: string } }>(
        api.post('/api/cajas', { data: { claveIdempotencia: randomUUID(), montoInicial: '100.00' } }),
        'abrir la caja',
      );
      datos.cajaId = abierta.caja.id;
    });

    if (paraCobrar) {
      await intentar('cobro en efectivo', async () => {
        const lista = await llamar<{ solicitudes: { id: string; codigo: string; monto: string }[] }>(
          api.get('/api/solicitudes'),
          'solicitudes',
        );
        const solicitud = lista.solicitudes.find((s) => s.codigo === paraCobrar.codigo);
        if (!solicitud) throw new Error('no aparece en el panel de solicitudes');
        const cobro = await llamar<{ pago: { id: string } }>(
          api.post(`/api/solicitudes/${solicitud.id}/pago-efectivo`, {
            data: { claveIdempotencia: randomUUID(), montoMostrado: solicitud.monto },
          }),
          'cobrar en efectivo',
        );
        datos.pagoId = cobro.pago.id;
      });
    }

    if (datos.cajaId) {
      const cajaId = datos.cajaId;
      await intentar('egreso de la caja', async () => {
        await llamar(
          api.post(`/api/cajas/${cajaId}/egresos`, {
            data: {
              claveIdempotencia: randomUUID(),
              descripcion: 'Compra de tizas y gorros',
              monto: '15.50',
              comprobante: 'Boleta B001-123',
            },
          }),
          'registrar el egreso',
        );
      });
    }

    await intentar('código de descuento', async () => {
      const anio = Number(hoyLima.slice(0, 4));
      await llamar(
        api.post('/api/descuentos', {
          data: {
            codigo: 'VERANO10',
            descripcion: 'Descuento de verano',
            tipo: 'PORCENTAJE',
            valor: '10',
            fechaInicio: `${anio}-01-01`,
            fechaFin: `${anio + 1}-12-31`,
            usosMaximos: 50,
            usosPorAlumno: 1,
            planIds: null,
          },
        }),
        'crear el descuento',
      );
    });

    await intentar('día de cierre', async () => {
      // Un día de dentro de dos semanas, que no sea hoy: un feriado de todo el día.
      const futuro = new Date(hoy.getTime() + 14 * 86_400_000);
      const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(futuro);
      const creado = await llamar<{ cierre: { id: string } }>(
        api.post('/api/cierres', {
          data: {
            claveIdempotencia: randomUUID(),
            fecha,
            todoElDia: true,
            motivo: 'FERIADO',
            detalle: 'Feriado de ejemplo',
          },
        }),
        'registrar el cierre',
      );
      datos.cierreId = creado.cierre.id;
    });
  }

  return { datos, avisos, base };
}
