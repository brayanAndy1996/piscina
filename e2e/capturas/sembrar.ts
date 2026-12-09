import { randomBytes, randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import sharp from 'sharp';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';
import { sembrarMultimedia, type DatosDeLasFotos } from '../utilidades/sembrar-multimedia';
import type { DatosDeCapturas } from './pantallas';

// Sembrado de las capturas (spec 021, criterio 46). Parte del escenario de la E2E de la multimedia (`sembrar-multimedia.ts`: academia propia con nombre único, administrador,
// secretaria, entrenadores, una alumna con su cuenta y su apoderado, planes, clases, matrículas y asistencias, todo por SQL y con datos inventados) y le suma, por la API real y con
// la sesión del administrador, lo que cada pantalla necesita para no verse vacía: la caja abierta con un egreso y con ingresos por los tres métodos (efectivo, Yape y transferencia),
// siete solicitudes de inscripción (una cobrada en efectivo, con su ticket; una con Yape y otra con transferencia ya aprobadas; una con Yape y otra con transferencia por verificar;
// una con el pago rechazado; una pendiente de pago, con su enlace de seguimiento), un código de descuento y un día de cierre (spec 021b, criterio 85).
// Todo lo que viene por la API es de mejor esfuerzo: si una parte falla se anota en `avisos` y la pantalla se captura igual, sin esos datos.

/** Una llamada a la API que debe responder 2xx; si no, falla con el estado y el cuerpo (para el aviso). */
export async function llamar<T>(
  respuesta: Promise<{ ok(): boolean; status(): number; text(): Promise<string>; json(): Promise<unknown> }>,
  que: string,
): Promise<T> {
  const r = await respuesta;
  if (!r.ok()) throw new Error(`${que}: ${r.status()} ${(await r.text()).slice(0, 300)}`);
  return (await r.json()) as T;
}

const NOMBRES = [
  'Lucía Valeria',
  'Diego Alonso',
  'Mía Fernanda',
  'Mateo Andrés',
  'Camila Sofía',
  'Renzo Gabriel',
  'Valentina Isabel',
];
const APELLIDOS = [
  'Torres Huamán',
  'Chávez Ríos',
  'Salas Pinto',
  'Quispe Mamani',
  'Paredes Vega',
  'Rojas Delgado',
  'Núñez Campos',
];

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
export async function inscribir(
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
          nombres: NOMBRES[numero % NOMBRES.length],
          apellidos: APELLIDOS[numero % APELLIDOS.length],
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

  type Solicitud = { codigo: string; token: string; dni: string };
  const hoy = new Date();
  const hoyLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(hoy);

  // Las solicitudes salen del formulario público, que no necesita sesión. Hay un límite de reservas sin pagar por conexión (cinco), así que se inscribe por tandas: la primera se
  // cobra y se aprueba antes de inscribir la segunda.
  const inscribirTanda = async (cuantas: number, desde: number): Promise<(Solicitud | undefined)[]> => {
    const tanda: (Solicitud | undefined)[] = [];
    for (let numero = desde; numero < desde + cuantas; numero += 1) {
      await intentar(`inscripción ${numero + 1}`, async () => {
        tanda[numero - desde] = await inscribir(publico, base.nombreCorto, numero);
      });
    }
    return tanda;
  };
  const [paraCobrar, yapeAprobado, transferenciaAprobada] = await inscribirTanda(3, 0);
  datos.tokenSeguimiento = paraCobrar?.token ?? null;

  // Lo que sigue lo hace el administrador con su sesión.
  let admin: APIRequestContext | null = null;
  await intentar('sesión del administrador', async () => {
    admin = await iniciarSesion(base.nombreCorto, base.administrador.dni);
  });
  if (admin) {
    const api: APIRequestContext = admin;

    /** Sube el comprobante de una solicitud como lo haría la persona: sin sesión, solo con el token de su solicitud. */
    const subirComprobante = async (solicitud: Solicitud, metodo: 'YAPE' | 'TRANSFERENCIA', prefijo: string) => {
      const imagen = await sharp({ create: { width: 360, height: 640, channels: 3, background: '#f4f4f5' } })
        .jpeg()
        .toBuffer();
      const lista = await llamar<{ solicitudes: { codigo: string; monto: string }[] }>(
        api.get('/api/solicitudes'),
        'solicitudes',
      );
      const encontrada = lista.solicitudes.find((s) => s.codigo === solicitud.codigo);
      if (!encontrada) throw new Error('no aparece en el panel de solicitudes');
      await llamar(
        publico.put(`/api/a/${base.nombreCorto}/solicitudes/comprobante`, {
          data: imagen,
          headers: {
            'Content-Type': 'image/jpeg',
            'X-Token-Solicitud': solicitud.token,
            'X-Pago-Datos': JSON.stringify({
              claveIdempotencia: randomUUID(),
              metodo,
              numeroOperacion: `${prefijo}${randomBytes(4).toString('hex').toUpperCase()}`,
              monto: encontrada.monto,
              fechaOperacion: hoyLima,
            }),
          },
        }),
        'subir comprobante',
      );
    };

    /** El id del pago que espera en la bandeja de verificación, por el código de su solicitud. */
    const pagoPendienteDe = async (codigo: string): Promise<string> => {
      const bandeja = await llamar<{ pagos: { id: string; solicitud: { codigo: string } | null }[] }>(
        api.get('/api/pagos/pendientes'),
        'bandeja de comprobantes',
      );
      const pago = bandeja.pagos.find((p) => p.solicitud?.codigo === codigo);
      if (!pago) throw new Error(`no aparece en la bandeja: ${codigo}`);
      return pago.id;
    };

    // Los comprobantes de la primera tanda se suben antes de abrir la caja: quedan pendientes hasta que se aprueban.
    if (yapeAprobado)
      await intentar('comprobante de Yape por aprobar', () => subirComprobante(yapeAprobado, 'YAPE', 'YP'));
    if (transferenciaAprobada)
      await intentar('comprobante de transferencia por aprobar', () =>
        subirComprobante(transferenciaAprobada, 'TRANSFERENCIA', 'TR'),
      );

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

    // Un Yape entra a la caja abierta al verificarlo (RN-17): así la caja tiene ingresos por los tres métodos.
    for (const [que, solicitud] of [
      ['aprobar el Yape', yapeAprobado],
      ['aprobar la transferencia', transferenciaAprobada],
    ] as const) {
      if (!solicitud) continue;
      await intentar(que, async () => {
        const pagoId = await pagoPendienteDe(solicitud.codigo);
        await llamar(api.post(`/api/pagos/${pagoId}/aprobacion`, { data: {} }), que);
      });
    }

    // Segunda tanda, ya sin reservas sin pagar de la primera: dos por verificar, una rechazada y una pendiente de pago (la del enlace de seguimiento).
    const [yapePorVerificar, transferenciaPorVerificar, paraRechazar, pendiente] = await inscribirTanda(4, 3);
    datos.tokenSeguimiento = pendiente?.token ?? yapePorVerificar?.token ?? paraCobrar?.token ?? null;
    if (yapePorVerificar)
      await intentar('comprobante de Yape por verificar', () => subirComprobante(yapePorVerificar, 'YAPE', 'YQ'));
    if (transferenciaPorVerificar)
      await intentar('comprobante de transferencia por verificar', () =>
        subirComprobante(transferenciaPorVerificar, 'TRANSFERENCIA', 'TS'),
      );
    if (paraRechazar) {
      await intentar('rechazar un comprobante', async () => {
        await subirComprobante(paraRechazar, 'YAPE', 'YR');
        const pagoId = await pagoPendienteDe(paraRechazar.codigo);
        await llamar(
          api.post(`/api/pagos/${pagoId}/rechazo`, { data: { motivo: 'El número de operación no coincide' } }),
          'rechazar el comprobante',
        );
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
