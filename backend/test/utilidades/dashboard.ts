// spec: 032-dashboard (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PinoLogger } from 'nestjs-pino';
import { ENTORNO } from '../../src/infraestructura/entorno';
import type { RelojFijo } from '../../src/infraestructura/reloj';
import { ejecutarComo } from './base-datos';
import {
  crearAlumnoDeCaja,
  crearIngresoDePrueba,
  enLima,
  type CajaDePrueba,
  type MetodoPago,
  type Objeto,
} from './caja';
import { sembrarCajaDelDia } from './caja-resumen-del-dia';
import { escucharAplicacion } from './carreras';
import { type EscenarioPagos } from './escenario-pagos';
import { DICIEMBRE, NOVIEMBRE, OCTUBRE, sembrarAlumno } from './escenario-cierre';
import { INSTANTES } from './escenario-renovacion';
import {
  cargarPrisma,
  type BaseDatosPrueba,
  type OpcionesTransaccionPrueba,
  type TransaccionAcademiaPrueba,
  type TransaccionPlataformaPrueba,
} from './modulos';
import { filaPagoValida, insertarPago } from './pagos';
import { crearClaseDePrueba } from './planes-clases';
import { AHORA_PRUEBAS, crearAppConReloj, rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 032 (spec 032-dashboard, criterios 1 a 6): la dirección del dashboard, un cliente HTTP que también
 * lee cabeceras y bytes, la aplicación con la que se simula "un error de programación" en la RLS (criterio 5), el sembrado de las academias A y B
 * con cifras distintas entre sí (criterio 4) y lo que el dashboard de cada una debe responder.
 *
 * Solo usan SQL, HTTP y los contratos públicos. Lo que todavía no existe (la ruta) falla con un mensaje claro de "falta la funcionalidad de la 032".
 *
 * El instante de las pruebas es el viernes 27/11/2026 a las 10:00 de Lima: `hoy` = 2026-11-27, `mes` = 2026-11 y, con `diasPorVencer` = 5 (el valor por
 * defecto), «por vencer» empieza el 2026-11-26 (último día 30 − 5 + 1).
 */

export const RUTA_DASHBOARD = '/api/dashboard';
export const AHORA_032: Date = INSTANTES.viernes27;
export const HOY_032 = '2026-11-27';
export const MES_032 = '2026-11';
export const POR_VENCER_DESDE_032 = '2026-11-26';

// ---------------------------------------------------------------------------------------------------------------------
// La aplicación
// ---------------------------------------------------------------------------------------------------------------------

export interface RespuestaDashboard {
  status: number;
  body: Objeto | null;
  texto: string;
  headers: Headers;
  cacheControl: string | null;
  cuerpo: Buffer;
}

export interface ClienteDashboard {
  get(ruta: string, cookie?: string): Promise<RespuestaDashboard>;
  enviar(metodo: string, ruta: string, cookie?: string, cuerpo?: unknown): Promise<RespuestaDashboard>;
  cerrar(): Promise<void>;
}

export interface AppDashboard {
  app: NestExpressApplication;
  reloj: RelojFijo;
  http: ClienteDashboard;
  /**
   * Un error de programación simulado (criterio 5): mientras `academiaId` no sea `null`, toda transacción `REPEATABLE READ` que la API abre con
   * `conAcademia` para una academia entrega a su trabajo una transacción cuyo `academiaId` es el indicado, aunque la base siga con el contexto (la RLS)
   * de la academia de la sesión. La del dashboard es la única de la API con ese aislamiento en la ruta de `GET /api/dashboard` (criterio 7).
   */
  torcerRls(academiaId: string | null): void;
  /** Cuántas transacciones `REPEATABLE READ` se torcieron desde la última llamada a `torcerRls`. */
  transaccionesTorcidas(): number;
  baseDatos(): BaseDatosPrueba;
}

interface BaseDatosReal extends BaseDatosPrueba {
  onModuleDestroy?: () => Promise<void>;
}

const almacenSinLimites = {
  increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
};

function leerJson(texto: string): Objeto | null {
  if (!texto) return null;
  try {
    const valor: unknown = JSON.parse(texto);
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Objeto) : null;
  } catch {
    return null;
  }
}

/** Un `BaseDatos` que delega en el real y, si se le pide, tuerce la transacción `REPEATABLE READ` (ver `AppDashboard.torcerRls`). */
class BaseDatosTorcible implements BaseDatosReal {
  torcida: string | null = null;
  cuantas = 0;
  constructor(private readonly real: BaseDatosReal) {}

  conAcademia<T>(
    academiaId: string,
    trabajo: (tx: TransaccionAcademiaPrueba) => Promise<T>,
    opciones?: OpcionesTransaccionPrueba,
  ): Promise<T> {
    if (this.torcida === null || opciones?.aislamiento !== 'RepeatableRead') {
      return this.real.conAcademia(academiaId, trabajo, opciones);
    }
    const otra = this.torcida;
    return this.real.conAcademia(
      academiaId,
      (tx) => {
        this.cuantas += 1;
        return trabajo({ academiaId: otra, cliente: tx.cliente });
      },
      opciones,
    );
  }
  comoPlataforma<T>(
    trabajo: (tx: TransaccionPlataformaPrueba) => Promise<T>,
    opciones?: OpcionesTransaccionPrueba,
  ): Promise<T> {
    return this.real.comoPlataforma(trabajo, opciones);
  }
  resolverAcademia(nombreCorto: string): ReturnType<BaseDatosPrueba['resolverAcademia']> {
    return this.real.resolverAcademia(nombreCorto);
  }
  comprobarConexion(): Promise<void> {
    return this.real.comprobarConexion();
  }
  async onModuleDestroy(): Promise<void> {
    await this.real.onModuleDestroy?.();
  }
}

/** La aplicación completa con `RELOJ` fijo, sin límite de peticiones por IP y con el `BaseDatos` torcible, escuchando en un puerto efímero. */
export async function crearAppDashboard(ahora: Date = AHORA_PRUEBAS): Promise<AppDashboard> {
  const { BaseDatos } = await cargarPrisma();
  let doble: BaseDatosTorcible | undefined;
  const { app, reloj } = await crearAppConReloj(ahora, {
    nivelRegistro: 'silent',
    ajustar: (constructor) =>
      constructor
        .overrideProvider(ThrottlerStorage)
        .useValue(almacenSinLimites)
        .overrideProvider(BaseDatos)
        .useFactory({
          factory: (entorno: unknown, registro: unknown) => {
            const Real = BaseDatos as unknown as new (entorno: unknown, registro: unknown) => BaseDatosReal;
            doble = new BaseDatosTorcible(new Real(entorno, registro));
            return doble;
          },
          inject: [ENTORNO, PinoLogger],
        }),
  });
  const escuchando = await escucharAplicacion(app);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;

  async function enviar(metodo: string, ruta: string, cookie?: string, cuerpo?: unknown): Promise<RespuestaDashboard> {
    const headers: Record<string, string> = {};
    if (cookie) headers['cookie'] = cookie;
    let body: string | undefined;
    if (cuerpo !== undefined) {
      body = JSON.stringify(cuerpo);
      headers['content-type'] = 'application/json';
    }
    const respuesta = await fetch(`${base}${ruta}`, { method: metodo, headers, body });
    const crudo = Buffer.from(await respuesta.arrayBuffer());
    const texto = crudo.toString('utf8');
    return {
      status: respuesta.status,
      body: leerJson(texto),
      texto,
      headers: respuesta.headers,
      cacheControl: respuesta.headers.get('cache-control'),
      cuerpo: crudo,
    };
  }

  const obtenerDoble = (): BaseDatosTorcible => {
    if (!doble) throw new Error('La aplicación de pruebas no creó el BaseDatos.');
    return doble;
  };

  return {
    app,
    reloj,
    http: {
      get: (ruta, cookie) => enviar('GET', ruta, cookie),
      enviar,
      cerrar: () => escuchando.cerrar(),
    },
    torcerRls(academiaId) {
      const actual = obtenerDoble();
      actual.torcida = academiaId;
      actual.cuantas = 0;
    },
    transaccionesTorcidas: () => obtenerDoble().cuantas,
    baseDatos: () => obtenerDoble(),
  };
}

/** Falla con un mensaje claro si `GET /api/dashboard` no está registrada: evita que una prueba pase por casualidad (el 401 del guardia global, el 404 de una ruta que no existe). */
export function exigirRutaDelDashboard(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  if (!registradas.includes(`GET ${RUTA_DASHBOARD}`)) {
    throw new Error(`Falta la funcionalidad de la 032: ninguna ruta registrada coincide con GET ${RUTA_DASHBOARD}.`);
  }
}

export const codigoDe = (respuesta: { body: Objeto | null }): string | undefined => {
  const codigo = respuesta.body?.['codigo'];
  return typeof codigo === 'string' ? codigo : undefined;
};

// ---------------------------------------------------------------------------------------------------------------------
// Lo que el dashboard debe responder
// ---------------------------------------------------------------------------------------------------------------------

export interface MontosEsperados {
  efectivo: string;
  yape: string;
  transferencia: string;
  total: string;
}

export interface ClaseEsperada {
  id: string;
  nivel: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  aforo: number;
  ocupados: number;
  libres: number;
  entrenador: { nombres: string; apellidos: string };
}

export interface DashboardEsperado {
  hoy: string;
  mes: string;
  generadoEn: string;
  ingresos: { dia: MontosEsperados; mes: MontosEsperados };
  alumnos: { activos: number; porVencer: number; porVencerDesde: string };
  pagosPorVerificar: { cantidad: number; monto: string; masAntiguoEn: string };
  ocupacion: { clases: ClaseEsperada[] };
}

/**
 * Las fechas de una respuesta, en ISO 8601 normalizado (`toISOString`), para compararlas sin depender del formato exacto (`Z` o `+00:00`, con o sin
 * milisegundos). El resto de la respuesta se deja como llegó.
 */
export function normalizarFechas(cuerpo: Objeto | null): unknown {
  if (cuerpo === null) return null;
  const copia = JSON.parse(JSON.stringify(cuerpo)) as {
    generadoEn?: unknown;
    pagosPorVerificar?: { masAntiguoEn?: unknown };
  };
  if (typeof copia.generadoEn === 'string') copia.generadoEn = new Date(copia.generadoEn).toISOString();
  const pagos = copia.pagosPorVerificar;
  if (pagos && typeof pagos.masAntiguoEn === 'string') pagos.masAntiguoEn = new Date(pagos.masAntiguoEn).toISOString();
  return copia;
}

// ---------------------------------------------------------------------------------------------------------------------
// Sembrado de A y B
// ---------------------------------------------------------------------------------------------------------------------

export interface AcademiaSembrada {
  academiaId: string;
  esperado: DashboardEsperado;
  /** Todo lo que identifica un dato personal, un pago, una matrícula o una caja de esa academia: no debe aparecer en ninguna respuesta del dashboard. */
  datosPrivados: string[];
  /** La caja de hoy, abierta (para agregar un cobro entre dos lecturas), y quien la abrió. */
  cajaDeHoy: CajaDePrueba;
  abiertaPor: string;
  alumnoDeCaja: string;
}

export interface DashboardSembrado {
  A: AcademiaSembrada;
  B: AcademiaSembrada;
}

/** Los montos de texto a céntimos enteros y de vuelta, sin sumar con coma flotante. */
function sumarTextos(...montos: string[]): string {
  let centimos = 0n;
  for (const monto of montos) {
    const [enteros = '0', decimales = ''] = monto.split('.');
    centimos += BigInt(enteros) * 100n + BigInt(decimales.padEnd(2, '0').slice(0, 2));
  }
  const texto = centimos.toString().padStart(3, '0');
  return `${texto.slice(0, -2)}.${texto.slice(-2)}`;
}

function montos(efectivo: string, yape: string, transferencia: string): MontosEsperados {
  return { efectivo, yape, transferencia, total: sumarTextos(efectivo, yape, transferencia) };
}

interface IngresoDeCaja {
  monto: string;
  metodo: MetodoPago;
}

async function renombrarUsuario(academiaId: string, id: string, nombres: string, apellidos: string): Promise<void> {
  await ejecutarComo(
    'propietario',
    'UPDATE usuarios SET nombres = $3, apellidos = $4 WHERE academia_id = $1::uuid AND id = $2::uuid',
    [academiaId, id, nombres, apellidos],
    { academiaId },
  );
}

interface PendienteSembrado {
  estado: 'CLIENTE' | 'ALUMNO_ACTIVO';
  nombres: string;
  apellidos: string;
  monto: string;
  registradoEn: Date;
}

/**
 * Siembra la academia `A` o `B` del escenario `e` de modo que cada cifra del dashboard sea distinta de cero y distinta de la de la otra academia
 * (criterio 4). Con «ahora» = viernes 27/11/2026 10:00 de Lima:
 *
 * A: ingresos de hoy 15.15 / 20.20 / 30.30 (efectivo, Yape, transferencia) y del mes 115.15 / 60.20 / 37.30; 4 alumnos activos, 2 por vencer, 2 pagos por
 *    verificar (S/ 200.00); las 7 clases de A, las de los lunes, miércoles y viernes de las 18:00 con 6 ocupados de 20.
 * B: ingresos de hoy 41.00 / 52.00 / 63.00 y del mes 48.00 / 66.00 / 72.00; 2 activos, 1 por vencer, 3 pagos por verificar (S/ 60.00); las 3 clases de B
 *    (lunes, miércoles y viernes de las 18:00) con 5 ocupados de 20.
 *
 * Además, cajas fuera de las cuentas: una del último día del mes anterior con S/ 999.00 (no cuenta en el mes), egresos, un pago rechazado y un alumno vencido.
 */
export async function sembrarDashboard(e: EscenarioPagos): Promise<DashboardSembrado> {
  // Los entrenadores de A y de B con nombres que no se parecen: cualquier mezcla se nota.
  const entrenadorSegundoA = e.intermedioLunes.entrenador_id;
  const entrenadorB = e.lunesB.entrenador_id;
  await renombrarUsuario(e.A.id, entrenadorSegundoA, 'Teresa', 'Uribe Paredes');
  await renombrarUsuario(e.B.id, entrenadorB, 'Bernardo', 'Zavaleta Ponce');

  const sembrarCajas = async (
    academiaId: string,
    abiertaPorHoy: string,
    otras: {
      personaDeHoy?: { id: string; ingresos: IngresoDeCaja[] };
      delMes: { persona: string; fecha: string; ingresos: IngresoDeCaja[]; egresos?: string[] }[];
      hoy: IngresoDeCaja[];
    },
  ): Promise<{ cajaDeHoy: CajaDePrueba; alumnoDeCaja: string; ids: string[] }> => {
    const alumno = await crearAlumnoDeCaja(academiaId, 'Cajera', 'Del cobro');
    const ids: string[] = [alumno.id, alumno.dni];
    for (const caja of otras.delMes) {
      const creada = await sembrarCajaDelDia(academiaId, caja.persona, {
        fecha: caja.fecha,
        abiertaA: '08:00',
        alumnoId: alumno.id,
        ingresos: caja.ingresos,
        ...(caja.egresos ? { egresos: caja.egresos } : {}),
        cierre: { por: caja.persona },
      });
      ids.push(creada.id);
    }
    if (otras.personaDeHoy) {
      const creada = await sembrarCajaDelDia(academiaId, otras.personaDeHoy.id, {
        fecha: HOY_032,
        abiertaA: '08:30',
        alumnoId: alumno.id,
        ingresos: otras.personaDeHoy.ingresos,
        cierre: { por: otras.personaDeHoy.id },
      });
      ids.push(creada.id);
    }
    const cajaDeHoy = await sembrarCajaDelDia(academiaId, abiertaPorHoy, {
      fecha: HOY_032,
      abiertaA: '09:00',
      alumnoId: alumno.id,
      ingresos: otras.hoy,
    });
    ids.push(cajaDeHoy.id);
    return { cajaDeHoy, alumnoDeCaja: alumno.id, ids };
  };

  const sembrarPendientes = async (
    academia: 'A' | 'B',
    academiaId: string,
    pendientes: PendienteSembrado[],
  ): Promise<{ ids: string[]; masAntiguo: Date }> => {
    const ids: string[] = [];
    for (const pendiente of pendientes) {
      const alumno = await sembrarAlumno(
        { e },
        {
          academia,
          estado: pendiente.estado,
          nombres: pendiente.nombres,
          apellidos: pendiente.apellidos,
          matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }],
        },
      );
      const fila = filaPagoValida(
        academiaId,
        { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaIds[0] as string },
        { metodo: 'YAPE', monto: pendiente.monto },
        {
          registrado_en: pendiente.registradoEn,
          creado_en: pendiente.registradoEn,
          actualizado_en: pendiente.registradoEn,
        },
      );
      await insertarPago('propietario', academiaId, fila);
      ids.push(
        alumno.alumnoId,
        alumno.dni,
        pendiente.nombres,
        pendiente.apellidos,
        ...alumno.matriculaIds,
        fila['id'] as string,
        fila['numero_operacion'] as string,
        fila['comprobante_clave'] as string,
      );
    }
    const masAntiguo = pendientes.reduce(
      (menor, pendiente) => (pendiente.registradoEn < menor ? pendiente.registradoEn : menor),
      pendientes[0]?.registradoEn as Date,
    );
    return { ids, masAntiguo };
  };

  const alumnosConMes = async (
    academia: 'A' | 'B',
    lista: {
      nombres: string;
      apellidos: string;
      estado: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO';
      matriculas: { mes: typeof NOVIEMBRE; estado: 'VIGENTE' | 'FINALIZADA'; clasesUsadas?: number }[];
    }[],
  ): Promise<string[]> => {
    const ids: string[] = [];
    for (const alumno of lista) {
      const sembrado = await sembrarAlumno({ e }, { academia, ...alumno });
      ids.push(sembrado.alumnoId, sembrado.dni, alumno.nombres, alumno.apellidos, ...sembrado.matriculaIds);
    }
    return ids;
  };

  // ------------------------------------------------------------------------------------------------ A
  const cajasA = await sembrarCajas(e.A.id, e.adminA.id, {
    delMes: [
      // El último día del mes anterior: no cuenta en el mes.
      { persona: e.adminA.id, fecha: '2026-10-31', ingresos: [{ monto: '999.00', metodo: 'EFECTIVO' }] },
      // Un día anterior del mes, con tres métodos y un egreso (los egresos no restan).
      {
        persona: e.adminA.id,
        fecha: '2026-11-03',
        ingresos: [
          { monto: '100.00', metodo: 'EFECTIVO' },
          { monto: '40.00', metodo: 'YAPE' },
          { monto: '7.00', metodo: 'TRANSFERENCIA' },
        ],
        egresos: ['12.00'],
      },
    ],
    personaDeHoy: { id: e.adminA2.id, ingresos: [{ monto: '5.05', metodo: 'EFECTIVO' }] },
    hoy: [
      { monto: '10.10', metodo: 'EFECTIVO' },
      { monto: '20.20', metodo: 'YAPE' },
      { monto: '30.30', metodo: 'TRANSFERENCIA' },
    ],
  });
  const alumnosA = await alumnosConMes('A', [
    {
      nombres: 'Hortensia',
      apellidos: 'Valdivieso Quintana',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
    },
    {
      nombres: 'Wilfredo',
      apellidos: 'Yaranga Mendoza',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE', clasesUsadas: 12 }],
    },
    {
      nombres: 'Casimira',
      apellidos: 'Ochoa Linares',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [
        { mes: NOVIEMBRE, estado: 'VIGENTE' },
        { mes: DICIEMBRE, estado: 'VIGENTE' },
      ],
    },
    {
      nombres: 'Anselmo',
      apellidos: 'Rengifo Casas',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [
        { mes: NOVIEMBRE, estado: 'VIGENTE' },
        { mes: DICIEMBRE, estado: 'VIGENTE' },
      ],
    },
    {
      nombres: 'Dorotea',
      apellidos: 'Sifuentes Gamarra',
      estado: 'ALUMNO_VENCIDO',
      matriculas: [{ mes: OCTUBRE, estado: 'FINALIZADA' }],
    },
  ]);
  const pendientesA = await sembrarPendientes('A', e.A.id, [
    {
      estado: 'ALUMNO_ACTIVO',
      nombres: 'Eulogio',
      apellidos: 'Pachas Huerta',
      monto: '120.00',
      registradoEn: new Date('2026-11-25T15:00:00.000Z'),
    },
    {
      estado: 'CLIENTE',
      nombres: 'Florinda',
      apellidos: 'Tello Arévalo',
      monto: '80.00',
      registradoEn: new Date('2026-11-20T15:00:00.000Z'),
    },
  ]);

  // ------------------------------------------------------------------------------------------------ B
  const cajasB = await sembrarCajas(e.B.id, e.adminB.id, {
    delMes: [
      {
        persona: e.adminB.id,
        fecha: '2026-11-05',
        ingresos: [
          { monto: '7.00', metodo: 'EFECTIVO' },
          { monto: '14.00', metodo: 'YAPE' },
          { monto: '9.00', metodo: 'TRANSFERENCIA' },
        ],
      },
    ],
    hoy: [
      { monto: '41.00', metodo: 'EFECTIVO' },
      { monto: '52.00', metodo: 'YAPE' },
      { monto: '63.00', metodo: 'TRANSFERENCIA' },
    ],
  });
  const alumnosB = await alumnosConMes('B', [
    {
      nombres: 'Gumersindo',
      apellidos: 'Bocanegra Ticona',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
    },
    {
      nombres: 'Hermelinda',
      apellidos: 'Carhuas Nolasco',
      estado: 'ALUMNO_ACTIVO',
      matriculas: [
        { mes: NOVIEMBRE, estado: 'VIGENTE' },
        { mes: DICIEMBRE, estado: 'VIGENTE' },
      ],
    },
  ]);
  const pendientesB = await sembrarPendientes('B', e.B.id, [
    {
      estado: 'CLIENTE',
      nombres: 'Ignacia',
      apellidos: 'Dextre Morales',
      monto: '10.00',
      registradoEn: new Date('2026-11-24T14:00:00.000Z'),
    },
    {
      estado: 'ALUMNO_ACTIVO',
      nombres: 'Justiniano',
      apellidos: 'Escate Pillaca',
      monto: '20.00',
      registradoEn: new Date('2026-11-22T14:00:00.000Z'),
    },
    {
      estado: 'CLIENTE',
      nombres: 'Karina',
      apellidos: 'Fachín Cárdenas',
      monto: '30.00',
      registradoEn: new Date('2026-11-26T14:00:00.000Z'),
    },
  ]);

  // Un pago rechazado en A sobre la matrícula de octubre del alumno vencido: no cuenta como pago por verificar.
  const rechazadoDeA = await ejecutarComo(
    'propietario',
    `SELECT a.id::text AS alumno_id, m.id::text AS matricula_id
       FROM alumnos a JOIN matriculas m ON m.academia_id = a.academia_id AND m.alumno_id = a.id
      WHERE a.academia_id = $1::uuid AND a.apellidos = 'Sifuentes Gamarra'`,
    [e.A.id],
    { academiaId: e.A.id },
  );
  const filaRechazada = rechazadoDeA.rows[0] as { alumno_id: string; matricula_id: string };
  await insertarPago(
    'propietario',
    e.A.id,
    filaPagoValida(
      e.A.id,
      { alumnoId: filaRechazada.alumno_id, matriculaId: filaRechazada.matricula_id, usuarioId: e.adminA.id },
      { metodo: 'YAPE', estado: 'RECHAZADO', monto: '555.00' },
    ),
  );

  // ------------------------------------------------------------------------------------------------ Lo esperado
  const clase = (
    c: { id: string; nivel: string; dia_semana: number; hora_inicio: string; hora_fin: string; aforo: number },
    ocupados: number,
    entrenador: { nombres: string; apellidos: string },
  ): ClaseEsperada => ({
    id: c.id,
    nivel: c.nivel,
    diaSemana: c.dia_semana,
    horaInicio: c.hora_inicio,
    horaFin: c.hora_fin,
    aforo: c.aforo,
    ocupados,
    libres: Math.max(0, c.aforo - ocupados),
    entrenador,
  });
  const mario = { nombres: 'Mario', apellidos: 'Castro' };
  const teresa = { nombres: 'Teresa', apellidos: 'Uribe Paredes' };
  const bernardo = { nombres: 'Bernardo', apellidos: 'Zavaleta Ponce' };
  // Orden de la grilla: día, hora de inicio, nivel e id. El lunes de las 18:00 de A y el intermedio comparten día y hora: BASICO antes que INTERMEDIO.
  const clasesA = [
    clase(e.lunes08, 0, mario),
    clase(e.lunes17, 0, mario),
    clase(e.lunes, 6, mario),
    clase(e.intermedioLunes, 0, teresa),
    clase(e.martes, 0, mario),
    clase(e.miercoles, 6, mario),
    clase(e.viernes, 6, mario),
  ];
  const clasesB = [clase(e.lunesB, 5, bernardo), clase(e.miercolesB, 5, bernardo), clase(e.viernesB, 5, bernardo)];
  const generadoEn = AHORA_032.toISOString();

  const A: AcademiaSembrada = {
    academiaId: e.A.id,
    esperado: {
      hoy: HOY_032,
      mes: MES_032,
      generadoEn,
      ingresos: {
        dia: montos('15.15', '20.20', '30.30'),
        mes: montos('115.15', '60.20', '37.30'),
      },
      alumnos: { activos: 4, porVencer: 2, porVencerDesde: POR_VENCER_DESDE_032 },
      pagosPorVerificar: {
        cantidad: 2,
        monto: '200.00',
        masAntiguoEn: pendientesA.masAntiguo.toISOString(),
      },
      ocupacion: { clases: clasesA },
    },
    datosPrivados: [
      ...cajasA.ids,
      ...alumnosA,
      ...pendientesA.ids,
      e.adminA.id,
      e.adminA.dni,
      e.adminA2.id,
      e.adminA2.dni,
    ],
    cajaDeHoy: cajasA.cajaDeHoy,
    abiertaPor: e.adminA.id,
    alumnoDeCaja: cajasA.alumnoDeCaja,
  };
  const B: AcademiaSembrada = {
    academiaId: e.B.id,
    esperado: {
      hoy: HOY_032,
      mes: MES_032,
      generadoEn,
      ingresos: {
        dia: montos('41.00', '52.00', '63.00'),
        mes: montos('48.00', '66.00', '72.00'),
      },
      alumnos: { activos: 2, porVencer: 1, porVencerDesde: POR_VENCER_DESDE_032 },
      pagosPorVerificar: {
        cantidad: 3,
        monto: '60.00',
        masAntiguoEn: pendientesB.masAntiguo.toISOString(),
      },
      ocupacion: { clases: clasesB },
    },
    datosPrivados: [...cajasB.ids, ...alumnosB, ...pendientesB.ids, e.adminB.id, e.adminB.dni],
    cajaDeHoy: cajasB.cajaDeHoy,
    abiertaPor: e.adminB.id,
    alumnoDeCaja: cajasB.alumnoDeCaja,
  };
  return { A, B };
}

/**
 * Lo que alguien de B haría entre dos lecturas del dashboard de A: un cobro en Yape, un pago por verificar de otro alumno, una matrícula de noviembre
 * pagada y una clase nueva. Nada de eso puede cambiar la respuesta de A.
 */
export async function agregarMovimientoEnB(
  e: EscenarioPagos,
  b: AcademiaSembrada,
): Promise<{ claseNueva: string; alumnos: string[] }> {
  await crearIngresoDePrueba(e.B.id, b.cajaDeHoy.id, b.abiertaPor, b.alumnoDeCaja, {
    monto: '500.00',
    metodo: 'YAPE',
    registrado_en: enLima(HOY_032, '09:50'),
  });
  const alumno = await sembrarAlumno(
    { e },
    {
      academia: 'B',
      estado: 'CLIENTE',
      nombres: 'Lucrecia',
      apellidos: 'Gallardo Inga',
      matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }],
    },
  );
  await insertarPago(
    'propietario',
    e.B.id,
    filaPagoValida(
      e.B.id,
      { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaIds[0] as string },
      { metodo: 'YAPE', monto: '333.00' },
    ),
  );
  const activo = await sembrarAlumno(
    { e },
    {
      academia: 'B',
      estado: 'ALUMNO_ACTIVO',
      nombres: 'Macario',
      apellidos: 'Huamán Ibáñez',
      matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
    },
  );
  const nueva = await crearClaseDePrueba(e.B.id, e.lunesB.entrenador_id, {
    nivel: 'BASICO',
    dia_semana: 2,
    hora_inicio: '10:00',
    aforo: 20,
  });
  return { claseNueva: nueva.id, alumnos: [alumno.alumnoId, activo.alumnoId] };
}

/** Un identificador aleatorio que no existe en ninguna tabla. */
export const idAjeno = (): string => randomUUID();
