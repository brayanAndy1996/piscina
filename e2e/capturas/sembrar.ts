// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`; las asistencias y faltas sembradas llevan `nivel` y `hora_inicio`; sin domingo y con las horas de 06:00 a 20:00. No cambia lo que comprueban las pruebas que la usan.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import type { APIRequestContext } from '@playwright/test';
import sharp from 'sharp';
import { dniInventado } from '../ayudas-caja';
import { conLaAcademia } from '../utilidades/sembrar-evaluaciones';
import { sembrarClasePagada } from '../utilidades/sembrar-clases-particulares';
import { fotoConUbicacion, sembrarMultimedia, type DatosDeLasFotos } from '../utilidades/sembrar-multimedia';
import type { DatosDeCapturas } from './pantallas';
import { sqlMatriculaConCobro } from '../utilidades/cobros';
import { diaDeClase, fueraDeDomingo, SQL_COPIAR_HORARIO, SQL_HORARIO_DE_LA_CLASE } from '../utilidades/horarios';

// Sembrado de las capturas (spec 021, criterio 46). Parte del escenario de la E2E de la multimedia (`sembrar-multimedia.ts`: academia propia con nombre único, administrador,
// secretaria, entrenadores, una alumna con su cuenta y su apoderado, planes, clases, matrículas y asistencias, todo por SQL y con datos inventados) y le suma, por la API real y con
// la sesión del administrador, lo que cada pantalla necesita para no verse vacía: la caja abierta con un egreso y con ingresos por los tres métodos (efectivo, Yape y transferencia),
// siete solicitudes de inscripción (una cobrada en efectivo, con su ticket; una con Yape y otra con transferencia ya aprobadas; una con Yape y otra con transferencia por verificar;
// una con el pago rechazado; una pendiente de pago, con su enlace de seguimiento), y un día de cierre (spec 021b, criterio 85).
// Para la ficha del alumno y las clases particulares (021b-2, criterios 73, 75 y 85) suma: dos fotos y la autorización de uso de imagen de la alumna, la mensualidad del mes anterior de
// ella y de un segundo alumno (para las clases recuperables), una habilitación de recuperables para la alumna y tres clases particulares (creada, autorizada y pagada de hoy).
// Para las páginas públicas, el ingreso y la plataforma (021d, criterio 159; DT-69) suma: los datos de Yape y de transferencia de la academia (`PATCH /api/configuracion`), una solicitud en
// cada estado del seguimiento (pendiente, en verificación, rechazada y confirmada, que ya salen de lo anterior; cancelada por la API de recepción y vencida con la reserva movida al pasado
// por SQL, porque el reloj de la API no se fija), una cuenta recién creada que conserva el cambio de contraseña obligatorio y una academia creada y suspendida por el Superadmin.
// Para administración y configuración (021e, criterio 204; DT-84) suma, siempre con la sesión del administrador o del entrenador y sin inscripciones públicas nuevas: otra clase
// a las 11:00, un cambio de nivel pendiente, un cierre anulado y un usuario inactivo.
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
    meses: string[];
  }[];
  horas: { diaSemana: number; horaInicio: string; cuposRestantes: number }[];
  consentimientos: { version: string };
}

/** `AAAA-MM` del mes que sigue a `mes`. */
function mesSiguienteDe(mes: string): string {
  const [anio = 0, numero = 1] = mes.split('-').map(Number);
  return numero === 12 ? `${anio + 1}-01` : `${anio}-${String(numero + 1).padStart(2, '0')}`;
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
  // Se inscribe para el mes siguiente: desde el día 15 el mes en curso ya no se elige en línea (039, criterio 30) y así funciona cualquier día del mes.
  const mes = mesSiguienteDe(formulario.mes);
  const delMes = await llamar<FormularioInscripcion>(
    publico.get(`/api/a/${nombreCorto}/inscripcion?mes=${mes}&meses=1`),
    'formulario del mes siguiente',
  );
  // El formulario trae todos los planes (038c): solo sirve uno que se pueda elegir en ese mes.
  const plan = formulario.planes.find((p) => p.meses.includes(mes));
  if (!plan) throw new Error('no hay planes que se puedan elegir el mes siguiente');
  const nivel = plan.nivelesAplicables[0] ?? 'BASICO';
  // El horario (038b): tantos días como veces por semana, todos a la primera hora del plan que tenga lugar en ellos.
  const horario = plan.franjasPermitidas
    .map((horaInicio) =>
      plan.diasPermitidos
        .filter((diaSemana) =>
          delMes.horas.some((h) => h.diaSemana === diaSemana && h.horaInicio === horaInicio && h.cuposRestantes > 0),
        )
        .slice(0, plan.vecesPorSemana)
        .map((diaSemana) => ({ diaSemana, horaInicio })),
    )
    .find((filas) => filas.length === plan.vecesPorSemana);
  if (!horario) throw new Error('no hay horas con cupo para el plan');
  const cotizacion = await llamar<{ cotizacion: { monto: string } }>(
    publico.post(`/api/a/${nombreCorto}/inscripcion/cotizacion`, {
      data: { planId: plan.id, nivel, horario, mes, meses: 1 },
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
          horario,
          mes,
          meses: 1,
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
  iniciarSesionPlataforma?: () => Promise<APIRequestContext>,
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
    segundoAlumnoId: base.alumnoSinAviso.id,
    alumnoARenovarId: null,
    pagoId: null,
    cajaId: null,
    cajaIdSecretaria: null,
    cierreId: null,
    tokenSeguimiento: null,
    seguimientos: {},
    nombreAcademiaSuspendida: null,
    mesDeLaAutorizada: null,
    dniDelAlumnoSinMensualidad: null,
    dniDelAlumnoEnOtroDia: null,
    cuentas: {
      ADMIN: { dni: base.administrador.dni },
      SECRETARIA: { dni: base.secretaria.dni },
      ENTRENADOR: { dni: base.entrenador.dni },
      ALUMNO: { dni: base.alumnoConAlergia.dni },
      // Se crea por la API más abajo; sin ella, el ingreso de esta cuenta falla y su pantalla se omite.
      NUEVO: { dni: '' },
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
  const inscribirTanda = async (
    cliente: APIRequestContext,
    cuantas: number,
    desde: number,
  ): Promise<(Solicitud | undefined)[]> => {
    const tanda: (Solicitud | undefined)[] = [];
    for (let numero = desde; numero < desde + cuantas; numero += 1) {
      await intentar(`inscripción ${numero + 1}`, async () => {
        tanda[numero - desde] = await inscribir(cliente, base.nombreCorto, numero);
      });
    }
    return tanda;
  };
  const [paraCobrar, yapeAprobado, transferenciaAprobada] = await inscribirTanda(publico, 3, 0);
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

    // Cada persona tiene su propia caja (D-39): la secretaria abre la suya con su sesión (la primera de la academia: la siembra de clases particulares, que registra su cobro por SQL a nombre de ella, usa la primera caja y el movimiento tiene que ser de quien la abrió), porque cobra y aprueba comprobantes con ella y solo ve las cajas que abrió o cerró.
    await intentar('abrir la caja de la secretaria', async () => {
      const secretaria = await iniciarSesion(base.nombreCorto, base.secretaria.dni);
      const abierta = await llamar<{ caja: { id: string } }>(
        secretaria.post('/api/cajas', { data: { claveIdempotencia: randomUUID(), montoInicial: '50.00' } }),
        'abrir la caja de la secretaria',
      );
      datos.cajaIdSecretaria = abierta.caja.id;
    });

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
        datos.seguimientos.CONFIRMADA = paraCobrar;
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
    // Se inscribe por recepción (la cookie del administrador): con la primera tanda, los envíos públicos de toda la corrida E2E no llegan a los 10 por hora.
    const [yapePorVerificar, transferenciaPorVerificar, paraRechazar, pendiente] = await inscribirTanda(api, 4, 3);
    datos.tokenSeguimiento = pendiente?.token ?? yapePorVerificar?.token ?? paraCobrar?.token ?? null;
    if (pendiente) datos.seguimientos.PENDIENTE_PAGO = pendiente;
    if (yapePorVerificar)
      await intentar('comprobante de Yape por verificar', async () => {
        await subirComprobante(yapePorVerificar, 'YAPE', 'YQ');
        datos.seguimientos.EN_VERIFICACION = yapePorVerificar;
      });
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
        datos.seguimientos.PAGO_RECHAZADO = paraRechazar;
      });
    }

    // --- Lo que suma la 021d (criterio 159) ---
    // Los datos de pago de la academia: el seguimiento de una solicitud pendiente los muestra junto al formulario del comprobante.
    await intentar('datos de pago de la academia', async () => {
      await llamar(
        api.patch('/api/configuracion', {
          data: {
            yapeNumero: '987654321',
            yapeTitular: 'Academia de Natación Delfines',
            transferenciaBanco: 'Banco de Crédito del Perú',
            transferenciaCuenta: '191-12345678-0-12',
            transferenciaCci: '002-191-001234567801-55',
            transferenciaTitular: 'Academia de Natación Delfines S.A.C.',
          },
        }),
        'guardar los datos de pago',
      );
    });

    // Cancelada y vencida se inscriben por recepción (la cookie del Admin): no gastan el límite de 10 envíos públicos por hora por IP, que comparten
    // todas las inscripciones públicas de una corrida de la E2E (`crearComprobantePropio` de la 021b-1 lo necesita).
    // Cancelada: una solicitud nueva que recepción cancela por la API (con el motivo obligatorio). Libera su reserva, así que no cuenta para el límite de reservas sin pagar.
    await intentar('solicitud cancelada', async () => {
      const cancelada = await inscribir(api, base.nombreCorto, 7);
      const lista = await llamar<{ solicitudes: { id: string; codigo: string }[] }>(
        api.get('/api/solicitudes'),
        'solicitudes',
      );
      const encontrada = lista.solicitudes.find((s) => s.codigo === cancelada.codigo);
      if (!encontrada) throw new Error('no aparece en el panel de solicitudes');
      await llamar(
        api.post(`/api/solicitudes/${encontrada.id}/cancelar`, {
          data: { motivo: 'El cliente avisó que ya no asistirá' },
        }),
        'cancelar la solicitud',
      );
      datos.seguimientos.CANCELADA = cancelada;
    });

    // Vencida: una solicitud nueva con su reserva movida al pasado por SQL. La API calcula «vencida» al leer, con su reloj, que las pruebas no fijan.
    await intentar('solicitud vencida', async () => {
      const vencida = await inscribir(api, base.nombreCorto, 8);
      await conLaAcademia(base.academiaId, async (cliente) => {
        const movida = await cliente.query(
          `UPDATE matriculas SET reserva_vence_en = now() - interval '2 hours'
            WHERE academia_id = $1::uuid
              AND cobro_id IN (SELECT id FROM cobros WHERE academia_id = $1::uuid AND solicitud_id =
              (SELECT id FROM solicitudes_inscripcion WHERE academia_id = $1::uuid AND codigo = $2))`,
          [base.academiaId, vencida.codigo],
        );
        if (movida.rowCount !== 1) throw new Error('no se encontró la reserva de la solicitud');
      });
      datos.seguimientos.VENCIDA = vencida;
    });

    // Una cuenta recién creada por el administrador: conserva la contraseña inicial (su DNI) y el cambio obligatorio, que es lo que muestra «Cambiar contraseña» en ese modo.
    await intentar('cuenta con cambio de contraseña obligatorio', async () => {
      const dni = dniInventado();
      await llamar(
        api.post('/api/usuarios', { data: { dni, nombres: 'Rosa', apellidos: 'Quispe Mamani', rol: 'SECRETARIA' } }),
        'crear la cuenta',
      );
      datos.cuentas.NUEVO = { dni };
    });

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

    // --- La ficha del alumno (021b-2) ---
    const [anioHoy = 0, mesHoy = 1] = hoyLima.split('-').map(Number);
    const anteriorEsDiciembre = mesHoy === 1;
    const anioAnterior = anteriorEsDiciembre ? anioHoy - 1 : anioHoy;
    const mesAnterior = anteriorEsDiciembre ? 12 : mesHoy - 1;
    const dosDigitos = (n: number) => String(n).padStart(2, '0');
    const ultimoDelMesAnterior = new Date(Date.UTC(anioAnterior, mesAnterior, 0)).getUTCDate();
    const ultimoDelMesEnCurso = new Date(Date.UTC(anioHoy, mesHoy, 0)).getUTCDate();

    // La mensualidad del mes anterior, ya finalizada y con clases sin usar, de la alumna y del segundo alumno (los mismos plan y clases de su mensualidad de este mes).
    await intentar('mensualidad del mes anterior', async () => {
      await conLaAcademia(base.academiaId, async (cliente) => {
        // Un tercer alumno, activo y sin mensualidad de este mes: es el único al que «Renovar» le deja elegir el mes en curso (a los otros les falta la ventana del mes siguiente).
        const dniDelTercero = dniInventado();
        const tercero = await cliente.query<{ id: string }>(
          `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado)
           VALUES ($1::uuid, $2, 'Renzo Gabriel', 'Núñez Campos', '1998-03-12'::date, '999000222', 'BASICO', 'ALUMNO_ACTIVO') RETURNING id::text AS id`,
          [base.academiaId, dniDelTercero],
        );
        const terceroId = tercero.rows[0]?.id as string;
        datos.alumnoARenovarId = terceroId;
        // Sin mensualidad de este mes: al marcarlo en la asistencia, el resultado es el rojo «No puede ingresar» (021c, criterio 118).
        datos.dniDelAlumnoSinMensualidad = dniDelTercero;
        const alumnos = [
          { alumnoId: base.alumnoConAlergia.id, copiarDe: base.alumnoConAlergia.id },
          { alumnoId: base.alumnoSinAviso.id, copiarDe: base.alumnoSinAviso.id },
          { alumnoId: terceroId, copiarDe: base.alumnoSinAviso.id },
        ];
        for (const { alumnoId, copiarDe } of alumnos) {
          const existente = await cliente.query(
            'SELECT 1 FROM matriculas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3 AND mes = $4',
            [base.academiaId, alumnoId, anioAnterior, mesAnterior],
          );
          if (existente.rowCount) continue;
          const actual = await cliente.query<{ id: string; plan_id: string }>(
            `SELECT id::text AS id, plan_id::text AS plan_id FROM matriculas
             WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3 AND mes = $4`,
            [base.academiaId, copiarDe, anioHoy, mesHoy],
          );
          const origen = actual.rows[0];
          if (!origen) throw new Error('el alumno no tiene la mensualidad de este mes');
          const nueva = await cliente.query<{ id: string }>(
            `${sqlMatriculaConCobro({
              academia: '$1',
              alumno: '$2',
              plan: '$3',
              anio: '$4',
              mes: '$5',
              inicio: '$6',
              fin: '$7',
              clasesTotales: '8',
              clasesUsadas: '5',
              monto: '80.00',
              estado: "'VIGENTE'",
            })}`,
            [
              base.academiaId,
              alumnoId,
              origen.plan_id,
              anioAnterior,
              mesAnterior,
              `${anioAnterior}-${dosDigitos(mesAnterior)}-01`,
              `${anioAnterior}-${dosDigitos(mesAnterior)}-${dosDigitos(ultimoDelMesAnterior)}`,
            ],
          );
          const nuevaId = nueva.rows[0]?.id as string;
          // Las clases de una matrícula solo cambian mientras está abierta: se copian antes de finalizarla.
          await cliente.query(SQL_COPIAR_HORARIO, [base.academiaId, nuevaId, origen.id]);
          await cliente.query(
            "UPDATE matriculas SET estado = 'FINALIZADA' WHERE academia_id = $1::uuid AND id = $2::uuid",
            [base.academiaId, nuevaId],
          );
        }
      });
    });

    // --- Lo que suma la 021c (criterio 118): los estados del alumno, del entrenador y de la asistencia ---
    const diaDeHoy = Number(hoyLima.slice(8, 10));
    const diaIsoDe = (anio: number, mes: number, dia: number) =>
      ((new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() + 6) % 7) + 1;
    const hoyIso = diaIsoDe(anioHoy, mesHoy, diaDeHoy);
    const idDelUsuario = async (dni: string): Promise<string> => {
      const fila = await conLaAcademia(base.academiaId, (cliente) =>
        cliente.query<{ id: string }>('SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = $2', [
          base.academiaId,
          dni,
        ]),
      );
      const id = fila.rows[0]?.id;
      if (!id) throw new Error(`no se encontró al usuario ${dni}`);
      return id;
    };

    // Una evaluación del mes en curso de la alumna, hecha por su entrenador por la API (la ficha, «Mi progreso» y el formulario de evaluación dejan de verse vacíos).
    await intentar('evaluación de la alumna', async () => {
      const entrenador = await iniciarSesion(base.nombreCorto, base.entrenador.dni);
      await llamar(
        entrenador.put(`/api/mis-alumnos/${base.alumnoConAlergia.id}/evaluacion`, {
          data: {
            mes: `${anioHoy}-${dosDigitos(mesHoy)}`,
            crol: 'INTERMEDIO',
            espalda: 'BASICO',
            pecho: 'BASICO',
            mariposa: null,
            resistencia: 'INTERMEDIO',
            respiracion: 'AVANZADO',
            tiempo25m: 3250,
            tiempo50m: 7410,
            observaciones: 'Mejoró la respiración lateral. Falta trabajar la patada de pecho.',
          },
        }),
        'guardar la evaluación',
      );
    });

    // Los registros del mes de la alumna: el primer día de clase del mes sin asistencia, con una llegada tarde, y el siguiente, con una falta.
    await intentar('asistencia tarde y falta de la alumna', async () => {
      const secretariaId = await idDelUsuario(base.secretaria.dni);
      await conLaAcademia(base.academiaId, async (cliente) => {
        const matricula = await cliente.query<{ id: string }>(
          'SELECT id::text AS id FROM matriculas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3 AND mes = $4',
          [base.academiaId, base.alumnoConAlergia.id, anioHoy, mesHoy],
        );
        const matriculaId = matricula.rows[0]?.id;
        if (!matriculaId) throw new Error('la alumna no tiene la mensualidad de este mes');
        const clases = await cliente.query<{ id: string; dia_semana: number }>(
          `SELECT c.id::text AS id, c.dia_semana FROM horarios_con_clase mc
             JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id
            WHERE mc.academia_id = $1::uuid AND mc.matricula_id = $2::uuid`,
          [base.academiaId, matriculaId],
        );
        const marcadas = await cliente.query<{ dia: string }>(
          "SELECT to_char(fecha, 'YYYY-MM-DD') AS dia FROM asistencias WHERE academia_id = $1::uuid AND alumno_id = $2::uuid",
          [base.academiaId, base.alumnoConAlergia.id],
        );
        const ocupados = new Set(marcadas.rows.map((fila) => fila.dia));
        let conTarde = false;
        let conFalta = false;
        for (let dia = 1; dia < diaDeHoy && !(conTarde && conFalta); dia += 1) {
          const fecha = `${anioHoy}-${dosDigitos(mesHoy)}-${dosDigitos(dia)}`;
          const clase = clases.rows.find((c) => Number(c.dia_semana) === diaIsoDe(anioHoy, mesHoy, dia));
          if (ocupados.has(fecha) || !clase) continue;
          if (!conTarde) {
            await cliente.query(
              `INSERT INTO asistencias (academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, estado_llegada,
                                        registrado_por, clave_idempotencia, nivel, hora_inicio)
               SELECT $1::uuid, $2::uuid, $3::uuid, c.id, $5::date, (($5::date + c.hora_inicio + interval '15 minutes') AT TIME ZONE 'America/Lima'),
                      (($5::date + c.hora_inicio + interval '15 minutes') AT TIME ZONE 'America/Lima'), 'QR', 'TARDE', $6::uuid, $7::uuid, c.nivel, c.hora_inicio
                 FROM clases c WHERE c.academia_id = $1::uuid AND c.id = $4::uuid`,
              [base.academiaId, base.alumnoConAlergia.id, matriculaId, clase.id, fecha, secretariaId, randomUUID()],
            );
            conTarde = true;
          } else {
            await cliente.query(
              `INSERT INTO inasistencias (academia_id, alumno_id, matricula_id, clase_id, fecha, registrada_en, nivel, hora_inicio)
               SELECT $1::uuid, $2::uuid, $3::uuid, c.id, $5::date, (($5::date + c.hora_fin) AT TIME ZONE 'America/Lima'), c.nivel, c.hora_inicio
                 FROM clases c WHERE c.academia_id = $1::uuid AND c.id = $4::uuid`,
              [base.academiaId, base.alumnoConAlergia.id, matriculaId, clase.id, fecha],
            );
            conFalta = true;
          }
        }
        if (!conTarde || !conFalta)
          throw new Error('el mes no tiene dos días de clase pasados sin asistencia (los primeros días del mes)');
      });
    });

    // La asistencia autorizada fuera de horario de la alumna, el día 14 del mes anterior, en una clase de 12:00 (hora dentro de los bloques de 08:00 a 19:00 que ninguna otra siembra usa, para no chocar con clases_nivel_bloque_activo_key) que no es de su mensualidad (como la E2E de la 020): «Mi asistencia»
    // la muestra con su marca en ese mes. Se siembra por SQL: la API solo autoriza con una clase en curso. El mes anterior no depende del día en que corre.
    await intentar('asistencia autorizada fuera de horario', async () => {
      const secretariaId = await idDelUsuario(base.secretaria.dni);
      const entrenadorId = await idDelUsuario(base.entrenador.dni);
      const fecha = `${anioAnterior}-${dosDigitos(mesAnterior)}-14`;
      await conLaAcademia(base.academiaId, async (cliente) => {
        const matricula = await cliente.query<{ id: string }>(
          'SELECT id::text AS id FROM matriculas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3 AND mes = $4',
          [base.academiaId, base.alumnoConAlergia.id, anioAnterior, mesAnterior],
        );
        const matriculaId = matricula.rows[0]?.id;
        if (!matriculaId) throw new Error('la alumna no tiene la mensualidad del mes anterior');
        const clase = await cliente.query<{ id: string }>(
          `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
           VALUES ($1::uuid, 'BASICO', $2, '12:00', '13:00', $3::uuid) RETURNING id::text AS id`,
          [base.academiaId, diaDeClase(diaIsoDe(anioAnterior, mesAnterior, 14)), entrenadorId],
        );
        await cliente.query(
          `INSERT INTO asistencias (academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, estado_llegada,
                                    registrado_por, clave_idempotencia, tipo, nivel, hora_inicio)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, (($5::date + '12:10'::time) AT TIME ZONE 'America/Lima'),
                   (($5::date + '12:10'::time) AT TIME ZONE 'America/Lima'), 'MANUAL', 'PUNTUAL', $6::uuid, $7::uuid, 'FUERA_HORARIO',
                   (SELECT nivel FROM clases WHERE id = $4::uuid), (SELECT hora_inicio FROM clases WHERE id = $4::uuid))`,
          [
            base.academiaId,
            base.alumnoConAlergia.id,
            matriculaId,
            clase.rows[0]?.id,
            fecha,
            secretariaId,
            randomUUID(),
          ],
        );
      });
      datos.mesDeLaAutorizada = `${anioAnterior}-${dosDigitos(mesAnterior)}`;
    });

    // Un alumno con mensualidad cuya única clase es mañana (otro día que hoy): al marcarlo hoy, el resultado es el amarillo `FUERA_DE_HORARIO`, con «Autorizar», a cualquier hora.
    await intentar('alumno con su clase en otro día', async () => {
      const entrenadorId = await idDelUsuario(base.entrenador.dni);
      const dni = dniInventado();
      await conLaAcademia(base.academiaId, async (cliente) => {
        const origen = await cliente.query<{ plan_id: string }>(
          'SELECT plan_id::text AS plan_id FROM matriculas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3 AND mes = $4',
          [base.academiaId, base.alumnoSinAviso.id, anioHoy, mesHoy],
        );
        const planId = origen.rows[0]?.plan_id;
        if (!planId) throw new Error('el escenario no trae el plan de la mensualidad');
        const alumno = await cliente.query<{ id: string }>(
          `INSERT INTO alumnos (academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado)
           VALUES ($1::uuid, $2, 'Mateo Andrés', 'Rojas Delgado', '1996-08-02'::date, '999000333', 'BASICO', 'ALUMNO_ACTIVO') RETURNING id::text AS id`,
          [base.academiaId, dni],
        );
        const alumnoId = alumno.rows[0]?.id as string;
        const clase = await cliente.query<{ id: string }>(
          `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
           VALUES ($1::uuid, 'BASICO', $2, '17:00', '18:00', $3::uuid) RETURNING id::text AS id`,
          [base.academiaId, (hoyIso % 6) + 1, entrenadorId],
        );
        const matricula = await cliente.query<{ id: string }>(
          `${sqlMatriculaConCobro({
            academia: '$1',
            alumno: '$2',
            plan: '$3',
            anio: '$4',
            mes: '$5',
            inicio: '$6',
            fin: '$7',
            clasesTotales: '8',
            clasesUsadas: '0',
            monto: '80.00',
            estado: "'VIGENTE'",
          })}`,
          [
            base.academiaId,
            alumnoId,
            planId,
            anioHoy,
            mesHoy,
            `${anioHoy}-${dosDigitos(mesHoy)}-01`,
            `${anioHoy}-${dosDigitos(mesHoy)}-${dosDigitos(ultimoDelMesEnCurso)}`,
          ],
        );
        await cliente.query(SQL_HORARIO_DE_LA_CLASE, [base.academiaId, matricula.rows[0]?.id, clase.rows[0]?.id]);
      });
      datos.dniDelAlumnoEnOtroDia = dni;
    });

    // Una clase de hoy que esté en curso ahora (el bloque de la hora de Lima, de 08:00 a 19:00), sin alumnos: el diálogo de autorizar lista las clases en curso.
    // La dicta un entrenador propio de esta siembra, sin otras clases: así ningún índice de `clases` (entrenador y bloque activo) puede chocar a ninguna hora, ni con la clase de
    // hoy de 17:00 de Beatriz ni con las demás. Nadie inicia sesión con él; igual lleva su clave con argon2 y el cambio obligatorio, como las demás cuentas sembradas.
    // Fuera de ese horario no hay clase que sembrar y el diálogo dice «No hay clases en curso en este momento.».
    await intentar('clase en curso ahora', async () => {
      const horaDeLima =
        Number(
          new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', hour: '2-digit', hour12: false }).format(hoy),
        ) % 24;
      if (horaDeLima < 8 || horaDeLima > 19) return;
      const inicio = `${dosDigitos(horaDeLima)}:00`;
      const fin = `${dosDigitos(horaDeLima + 1)}:00`;
      const dniDelEntrenador = dniInventado();
      const claveHash = await hash(dniDelEntrenador);
      await conLaAcademia(base.academiaId, async (cliente) => {
        const entrenador = await cliente.query<{ id: string }>(
          `INSERT INTO usuarios (academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave)
           VALUES ($1::uuid, $2, 'Gonzalo Martín', 'Sandoval Pacheco', 'ENTRENADOR'::rol_usuario, $3, true) RETURNING id::text AS id`,
          [base.academiaId, dniDelEntrenador, claveHash],
        );
        await cliente.query(
          `INSERT INTO clases (academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id)
           VALUES ($1::uuid, 'INTERMEDIO', $2, $3::time, $4::time, $5::uuid)`,
          [base.academiaId, diaDeClase(hoyIso), inicio, fin, entrenador.rows[0]?.id],
        );
      });
    });

    // Dos pagos al entrenador, registrados por el administrador con origen externo (sin tocar la caja): uno cancelado (pagado) y otro anulado por error.
    await intentar('pagos al entrenador', async () => {
      const entrenadorId = await idDelUsuario(base.entrenador.dni);
      const registrar = (periodo: string, monto: string, concepto: string, fechaPago: string) =>
        llamar<{ pagoEntrenador: { id: string } }>(
          api.post('/api/pagos-entrenadores', {
            data: {
              claveIdempotencia: randomUUID(),
              origen: 'EXTERNO',
              entrenadorId,
              periodo,
              monto,
              concepto,
              fechaPago,
            },
          }),
          'registrar el pago al entrenador',
        );
      const periodoAnterior = `${anioAnterior}-${dosDigitos(mesAnterior)}`;
      await registrar(
        periodoAnterior,
        '480.00',
        'Clases del mes anterior',
        `${periodoAnterior}-${dosDigitos(ultimoDelMesAnterior)}`,
      );
      const porError = await registrar(
        `${anioHoy}-${dosDigitos(mesHoy)}`,
        '150.00',
        'Clases particulares (pago repetido)',
        hoyLima,
      );
      await llamar(
        api.post(`/api/pagos-entrenadores/${porError.pagoEntrenador.id}/anulacion`, {
          data: { motivo: 'Se registró dos veces el mismo pago' },
        }),
        'anular el pago al entrenador',
      );
    });

    // Dos clases recuperables habilitadas a la alumna: su ficha muestra «Agendar» y «Anular». El segundo alumno queda sin habilitación, con «Pasar clases de <mes>».
    await intentar('clases recuperables de la alumna', async () => {
      await llamar(
        api.post(`/api/alumnos/${base.alumnoConAlergia.id}/clases-recuperables`, {
          data: {
            claveIdempotencia: randomUUID(),
            cantidad: 2,
            fechaLimite: `${anioHoy}-${dosDigitos(mesHoy)}-${dosDigitos(ultimoDelMesEnCurso)}`,
            motivo: 'Lluvias de fin de mes: la academia cerró dos días',
          },
        }),
        'habilitar las clases recuperables',
      );
    });

    // La autorización de uso de imagen y dos fotos de la alumna (la galería por mes y los botones «Borrar»).
    await intentar('uso de imagen de la alumna', async () => {
      await llamar(
        api.post(`/api/alumnos/${base.alumnoConAlergia.id}/consentimiento-imagen`, { data: { aceptado: true } }),
        'registrar el uso de imagen',
      );
    });
    for (let numero = 1; numero <= 2; numero += 1) {
      await intentar(`foto ${numero} de la alumna`, async () => {
        await llamar(
          api.post(`/api/multimedia/alumnos/${base.alumnoConAlergia.id}`, {
            data: await fotoConUbicacion(),
            headers: { 'Content-Type': 'image/jpeg', 'X-Clave-Idempotencia': randomUUID() },
          }),
          'subir la foto',
        );
      });
    }

    // --- Clases particulares (021b-2): una creada, una autorizada para mañana (por cobrar) y una pagada de hoy (por registrar) ---
    await intentar('clases particulares', async () => {
      const entrenador = await conLaAcademia(base.academiaId, async (cliente) =>
        cliente.query<{ id: string }>('SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = $2', [
          base.academiaId,
          base.entrenador.dni,
        ]),
      );
      const entrenadorId = entrenador.rows[0]?.id;
      if (!entrenadorId) throw new Error('no se encontró al entrenador');
      // Sin particulares en domingo (038a, criterio 14).
      const enDias = (dias: number) =>
        fueraDeDomingo(
          new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(
            new Date(hoy.getTime() + dias * 86_400_000),
          ),
          1,
        );
      const manana = enDias(1);
      const pasadoManana = enDias(2);
      const crear = (fecha: string, horaInicio: string, precio: string, autorizar: boolean) =>
        llamar<{ claseParticular: { id: string; precio: string } }>(
          api.post('/api/clases-particulares', {
            data: {
              claveIdempotencia: randomUUID(),
              alumnoId: base.alumnoSinAviso.id,
              entrenadorId,
              fecha,
              horaInicio,
              duracionMinutos: 60,
              precio,
              autorizar,
            },
          }),
          'crear la clase particular',
        );
      await crear(pasadoManana, '09:00', '60', false);
      await crear(manana, '10:00', '60', true);
      // La de hoy (la del sábado si hoy es domingo, que no tiene particulares), ya pagada y sin asistencia (la lista «Por registrar»): la API no deja crear una
      // clase que ya empezó, así que se siembra por SQL.
      await sembrarClasePagada(
        {
          nombreCorto: base.nombreCorto,
          nombreAcademia: base.nombreAcademia,
          academiaId: base.academiaId,
          administrador: base.administrador,
          secretaria: base.secretaria,
          entrenador: base.entrenador,
          persona: base.alumnoSinAviso,
        },
        { fecha: fueraDeDomingo(hoyLima, -1), horaInicio: '09:00', duracionMinutos: 60, precio: '50' },
      );
    });

    await intentar('día de cierre', async () => {
      // Un día de dentro de dos semanas, que no sea hoy: un feriado de todo el día. Si cae en domingo, que no tiene clases, es el sábado anterior (el día de
      // la clase «de hoy» cuando hoy es domingo): así el cierre siempre afecta clases.
      const futuro = new Date(hoy.getTime() + 14 * 86_400_000);
      const fecha = fueraDeDomingo(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(futuro), -1);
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

    // --- Lo que suma la 021e (criterio 204): administración y configuración ---
    // Todo por la API con la sesión del administrador o del entrenador (recepción y entrenador no gastan el límite de 10 inscripciones públicas por hora y por conexión).
    // Una clase de la otra entrenadora, de otro nivel, para que la grilla tenga más de una clase por ver.
    await intentar('clase de las 11:00', async () => {
      const otraEntrenadoraId = await idDelUsuario(base.otroEntrenador.dni);
      await llamar(
        api.post('/api/clases', {
          data: {
            nivel: 'AVANZADO',
            diaSemana: ((hoyIso + 1) % 6) + 1,
            horaInicio: '11:00',
            entrenadorId: otraEntrenadoraId,
          },
        }),
        'crear la clase de las 11:00',
      );
    });

    // Un cambio de nivel pendiente de resolver: el entrenador recomienda subir de nivel a su alumno Diego (la bandeja de recepción y «Rechazar el cambio de nivel de …»).
    await intentar('cambio de nivel pendiente', async () => {
      const nivelActual = await conLaAcademia(base.academiaId, (cliente) =>
        cliente.query<{ nivel: string }>(
          'SELECT nivel::text AS nivel FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid',
          [base.academiaId, base.alumnoSinAviso.id],
        ),
      );
      const propuesto = nivelActual.rows[0]?.nivel === 'INTERMEDIO' ? 'AVANZADO' : 'INTERMEDIO';
      const entrenador = await iniciarSesion(base.nombreCorto, base.entrenador.dni);
      await llamar(
        entrenador.post(`/api/mis-alumnos/${base.alumnoSinAviso.id}/recomendacion-nivel`, {
          data: { nivelPropuesto: propuesto, motivo: 'Domina la respiración lateral y nada 50 m sin parar' },
        }),
        'recomendar el cambio de nivel',
      );
    });

    // Un segundo cierre, de dentro de tres semanas, ya anulado (la lista de cierres muestra uno vigente y uno anulado).
    await intentar('cierre anulado', async () => {
      const futuro = new Date(hoy.getTime() + 21 * 86_400_000);
      const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(futuro);
      const creado = await llamar<{ cierre: { id: string } }>(
        api.post('/api/cierres', {
          data: {
            claveIdempotencia: randomUUID(),
            fecha,
            todoElDia: true,
            motivo: 'MANTENIMIENTO',
            detalle: 'Mantenimiento de la bomba de agua',
          },
        }),
        'registrar el cierre por mantenimiento',
      );
      await llamar(
        api.post(`/api/cierres/${creado.cierre.id}/anulacion`, {
          data: { motivo: 'El mantenimiento se pasó a otra fecha' },
        }),
        'anular el cierre',
      );
    });

    // Un usuario inactivo (la lista de usuarios con «Reactivar»).
    await intentar('usuario inactivo', async () => {
      const creado = await llamar<{ usuario: { id: string } }>(
        api.post('/api/usuarios', {
          data: { dni: dniInventado(), nombres: 'Luis Alberto', apellidos: 'Paredes Vega', rol: 'SECRETARIA' },
        }),
        'crear el usuario',
      );
      await llamar(api.post(`/api/usuarios/${creado.usuario.id}/desactivar`, { data: {} }), 'desactivar el usuario');
    });
  }

  // Una academia creada y suspendida por el Superadmin (la fila «Suspendida» y el diálogo «Reactivar» de la plataforma).
  if (iniciarSesionPlataforma) {
    await intentar('academia suspendida', async () => {
      const plataforma = await iniciarSesionPlataforma();
      const sufijo = randomBytes(3).toString('hex');
      const creada = await llamar<{ academia: { id: string; nombre: string } }>(
        plataforma.post('/api/plataforma/academias', {
          data: { nombre: `Academia Suspendida ${sufijo}`, nombreCorto: `suspendida-${sufijo}` },
        }),
        'crear la academia',
      );
      await llamar(
        plataforma.post(`/api/plataforma/academias/${creada.academia.id}/suspender`, {
          data: { motivo: 'Falta de pago de la mensualidad del sistema' },
        }),
        'suspender la academia',
      );
      datos.nombreAcademiaSuspendida = creada.academia.nombre;
    });
  }

  return { datos, avisos, base };
}
