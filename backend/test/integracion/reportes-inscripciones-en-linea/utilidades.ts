// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type ExcelJS from 'exceljs';
import { expect } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { cerrarCajaDePrueba, crearCajaDePrueba, enLima, type Objeto } from '../../utilidades/caja';
import { codigoAleatorio, sha256, tokenAleatorio } from '../../utilidades/inscripciones';
import {
  borrarDirectorio,
  cargarAlmacen,
  cargarSharp,
  directorioTemporal,
  jpeg,
  type AlmacenArchivosPrueba,
} from '../../utilidades/inscripciones-005b';
import { normalizadoDeReferencia } from '../../utilidades/escenario-pagos-007b';
import { ejecutarTransaccion, numeroDeOperacionInventado, type Paso } from '../../utilidades/pagos';
import {
  claves,
  type AppReportes,
  AHORA_033,
  CLAVES_DE_CABECERA,
  crearAppReportes,
  type GeneradorSustituto,
  leerExcel,
  textoDeCelda,
} from '../../utilidades/reportes';
import { dniInventado, rutasRegistradas } from '../../utilidades/usuarios';

/**
 * Utilidades de las pruebas protegidas de la 044 (spec 044-reporte-inscripciones-en-linea): las dos rutas del reporte, un `AlmacenArchivos` sobre disco que anota
 * cada lectura y puede retenerlas, el sembrado por SQL de inscripciones (también pendientes, rechazadas, vencidas, en efectivo, de recepción y renovaciones) y la
 * lectura del `.xlsx` en memoria, con sus imágenes y las entradas del zip.
 *
 * Solo usan SQL, HTTP, la interfaz `AlmacenArchivos` y los contratos públicos: no importan nada de la implementación del reporte.
 */

export const RUTA_044 = '/api/reportes/inscripciones-en-linea';
export const ACCION_DESCARGA = 'REPORTE_INSCRIPCIONES_EN_LINEA_DESCARGADO';
export const HOJA_044 = 'Inscripciones';
export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const rutaJson = (consulta?: string): string => (consulta ? `${RUTA_044}?${consulta}` : RUTA_044);
export const rutaXlsx = (consulta?: string): string => (consulta ? `${RUTA_044}/xlsx?${consulta}` : `${RUTA_044}/xlsx`);

export const CLAVES_DE_RESPUESTA = [...CLAVES_DE_CABECERA, 'archivos', 'inscripciones', 'totales'].sort();
export const CLAVES_DE_FILA = [
  'alumno',
  'apoderado',
  'celular',
  'comprobantePor',
  'conFoto',
  'dni',
  'enviadoEn',
  'fecha',
  'fechaOperacion',
  'metodo',
  'monto',
  'numeroOperacion',
  'periodo',
  'plan',
  'verificadoPor',
];
export const CLAVES_DE_TOTALES = ['cantidad', 'monto', 'transferencia', 'yape'];
export const CLAVES_DE_ARCHIVO = ['cantidad', 'desde', 'hasta'];

/** Falla con un mensaje claro si las dos rutas todavía no existen: así ninguna prueba pasa por casualidad con un 404 o con el 401 del guardia global. */
export function exigirRutasDe044(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  const faltan = [RUTA_044, `${RUTA_044}/xlsx`].filter((ruta) => !registradas.includes(`GET ${ruta}`));
  if (faltan.length > 0) {
    throw new Error(`Falta la funcionalidad de la 044: no está registrada la ruta GET ${faltan.join(' ni GET ')}.`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// El almacén vigilado
// ---------------------------------------------------------------------------------------------------------------------

export interface LecturaDeArchivo {
  academiaId: string;
  clave: string;
}

/**
 * El `AlmacenArchivosDisco` real (con su validación de la clave por academia) envuelto para anotar cada llamada de la API y, si la prueba lo pide, retener las
 * lecturas hasta `liberar()`. Lo que siembra la prueba (`sembrar`) no se anota.
 */
export class AlmacenVigilado implements AlmacenArchivosPrueba {
  readonly lecturas: LecturaDeArchivo[] = [];
  readonly guardados: string[] = [];
  readonly borrados: string[] = [];
  private puerta: Promise<void> | null = null;
  private abrir: () => void = () => undefined;

  constructor(
    readonly raiz: string,
    private readonly disco: AlmacenArchivosPrueba,
  ) {}

  retener(): void {
    this.liberar();
    this.puerta = new Promise<void>((resolver) => {
      this.abrir = resolver;
    });
  }
  liberar(): void {
    this.abrir();
    this.puerta = null;
  }
  /** Las lecturas ya retenidas siguen colgadas (hasta `liberar`), pero las nuevas responden: una sola lectura que no termina. */
  dejarColgadas(): void {
    this.puerta = null;
  }
  restablecer(): void {
    this.liberar();
    this.lecturas.length = 0;
    this.guardados.length = 0;
    this.borrados.length = 0;
  }
  sembrar(academiaId: string, clave: string, contenido: Buffer): Promise<void> {
    return this.disco.guardar(academiaId, clave, contenido, 'image/jpeg');
  }
  async guardar(academiaId: string, clave: string, contenido: Buffer, tipo: 'image/jpeg' | 'image/png'): Promise<void> {
    this.guardados.push(clave);
    await this.disco.guardar(academiaId, clave, contenido, tipo);
  }
  async leer(academiaId: string, clave: string): Promise<Buffer> {
    this.lecturas.push({ academiaId, clave });
    if (this.puerta) await this.puerta;
    return this.disco.leer(academiaId, clave);
  }
  async borrar(academiaId: string, clave: string): Promise<void> {
    this.borrados.push(clave);
    await this.disco.borrar(academiaId, clave);
  }
}

export async function crearAlmacenVigilado(): Promise<AlmacenVigilado> {
  const modulo = await cargarAlmacen();
  const raiz = directorioTemporal();
  return new AlmacenVigilado(raiz, new modulo.AlmacenArchivosDisco(raiz));
}

export type App044 = AppReportes & { almacen: AlmacenVigilado; cerrar(): Promise<void> };

/** La aplicación de los reportes (033) con el almacén vigilado. `excel` reemplaza al generador del Excel (`GENERADOR_EXCEL_REPORTE`). */
export async function crearApp044(opciones: { ahora?: Date; excel?: GeneradorSustituto } = {}): Promise<App044> {
  const almacen = await crearAlmacenVigilado();
  const ctx = await crearAppReportes({ ahora: opciones.ahora ?? AHORA_033, almacen, excel: opciones.excel });
  return {
    ...ctx,
    almacen,
    async cerrar() {
      almacen.liberar();
      await ctx.http.cerrar();
      borrarDirectorio(almacen.raiz);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Imágenes distintas y reconocibles
// ---------------------------------------------------------------------------------------------------------------------

export interface Color {
  r: number;
  g: number;
  b: number;
}

/** Colores bien separados entre sí: cada imagen de una prueba usa uno distinto. */
export const COLORES: readonly Color[] = [
  { r: 220, g: 30, b: 30 },
  { r: 30, g: 180, b: 30 },
  { r: 30, g: 30, b: 220 },
  { r: 225, g: 215, b: 30 },
  { r: 215, g: 30, b: 215 },
  { r: 30, g: 210, b: 215 },
  { r: 240, g: 130, b: 20 },
  { r: 110, g: 20, b: 140 },
  { r: 20, g: 110, b: 60 },
  { r: 128, g: 128, b: 128 },
  { r: 250, g: 250, b: 250 },
  { r: 10, g: 10, b: 10 },
  { r: 150, g: 80, b: 40 },
  { r: 250, g: 160, b: 190 },
];
export const color = (indice: number): Color => {
  const elegido = COLORES[indice];
  if (!elegido) throw new Error(`No hay un color ${indice}.`);
  return elegido;
};

/** Texto metido en los metadatos de las imágenes sembradas: no puede salir en el `.xlsx`. */
export const MARCA_DE_METADATOS = 'METADATO-SECRETO-044';

/** Un JPEG de un solo color con EXIF (GPS), XMP y comentario. */
export function imagen(indiceDeColor: number, ancho = 400, alto = 300): Promise<Buffer> {
  return jpeg(ancho, alto, {
    color: color(indiceDeColor),
    gps: true,
    comentario: MARCA_DE_METADATOS,
    xmp: MARCA_DE_METADATOS,
  });
}

/** El color medio de una imagen (RGB). */
export async function colorMedio(bytes: Buffer): Promise<Color> {
  const sharp = await cargarSharp();
  const { channels } = await sharp(bytes).stats();
  const [r, g, b] = channels.map((canal) => canal.mean);
  return { r: r ?? 0, g: g ?? r ?? 0, b: b ?? r ?? 0 };
}

export const mismoColor = (a: Color, b: Color): boolean =>
  Math.abs(a.r - b.r) < 20 && Math.abs(a.g - b.g) < 20 && Math.abs(a.b - b.b) < 20;

// ---------------------------------------------------------------------------------------------------------------------
// El sembrado
// ---------------------------------------------------------------------------------------------------------------------

export interface CajaSembrada {
  id: string;
  academiaId: string;
  /** Quien la abrió: es quien verifica los pagos que entran en ella. */
  persona: string;
  fecha: string;
}

/** Una caja abierta de `persona` en `fecha` (una sola abierta por persona). */
export async function abrirCaja044(
  academiaId: string,
  persona: string,
  fecha: string,
  hora = '07:00',
): Promise<CajaSembrada> {
  const caja = await crearCajaDePrueba(academiaId, persona, { fecha, abierta_en: enLima(fecha, hora) });
  return { id: caja.id, academiaId, persona, fecha };
}

export async function cerrarCaja044(caja: CajaSembrada, cerradoEn: Date): Promise<void> {
  await cerrarCajaDePrueba(caja.academiaId, caja.id, caja.persona, { cerradoEn });
}

export type SituacionDeInscripcion =
  /** Pago confirmado, con su ingreso en la caja. */
  | 'CONFIRMADA'
  /** Comprobante en verificación. */
  | 'PENDIENTE'
  /** Comprobante rechazado, sin otro. */
  | 'RECHAZADA'
  /** La solicitud venció sin pagar. */
  | 'VENCIDA'
  /** La solicitud se canceló sin pagar. */
  | 'CANCELADA';

export interface DatosDeInscripcion {
  nombres?: string;
  apellidos?: string;
  dni?: string;
  telefono?: string;
  fechaNacimiento?: string;
  correo?: string;
  direccion?: string;
  gradoColegio?: string;
  ficha?: Record<string, string>;
  apoderado?: {
    nombres: string;
    apellidos: string;
    telefono: string;
    dni?: string;
    parentesco?: string;
    correo?: string;
  };
  /** Otra solicitud de una persona ya sembrada (no crea alumno, ficha ni apoderado). */
  alumnoId?: string;
  situacion?: SituacionDeInscripcion;
  metodo?: 'YAPE' | 'TRANSFERENCIA' | 'EFECTIVO';
  /** El monto pagado (texto con dos decimales). */
  monto?: string;
  /** El monto ajustado del cobro (entero de soles); el pagado es este. */
  montoAjustado?: string;
  mes?: { anio: number; mes: number };
  meses?: number;
  /** Quien inscribió desde recepción (`registrada_por`); sin él, la solicitud es en línea. */
  registradaPor?: string;
  /** Quien registró el comprobante desde recepción (`pagos.registrado_por`); sin él, lo subió la persona. */
  enviadoPor?: string;
  enviadoEn?: Date;
  aprobadoEn?: Date;
  fechaOperacion?: string;
  numeroOperacion?: string;
  /** La caja de quien aprobó (obligatoria con la situación `CONFIRMADA`). */
  caja?: CajaSembrada;
  /** Quien rechazó (obligatorio con `RECHAZADA` o con `rechazadoAntes`). */
  rechazadoPor?: string;
  /** Un primer comprobante rechazado del mismo cobro. */
  rechazadoAntes?: { numeroOperacion?: string; voucher?: Buffer };
  /** Una renovación: el cobro no tiene solicitud y el concepto es `MENSUALIDAD`. */
  renovacion?: boolean;
  voucher?: Buffer;
  foto?: Buffer;
  /** La clave guardada de la foto o del comprobante, aunque no haya archivo o sea de otra academia. */
  claveFoto?: string;
  claveVoucher?: string;
}

export interface InscripcionSembrada {
  alumnoId: string;
  solicitudId: string;
  cobroId: string;
  matriculaIds: string[];
  pagoId: string;
  dni: string;
  nombres: string;
  apellidos: string;
  telefono: string;
  apoderado: { nombres: string; apellidos: string; telefono: string; dni: string } | null;
  metodo: 'YAPE' | 'TRANSFERENCIA' | 'EFECTIVO';
  monto: string;
  numeroOperacion: string;
  numeroRechazado: string | null;
  fechaOperacion: string;
  enviadoEn: Date;
  fechaDeCaja: string | null;
  verificadoPor: string | null;
  codigo: string;
  token: string;
  claveFoto: string | null;
  claveVoucher: string;
}

const dos = (n: number) => String(n).padStart(2, '0');

/** La fecha de Lima (UTC-5) de un instante. */
export const diaDeLima = (instante: Date): string =>
  new Date(instante.getTime() - 5 * 3600_000).toISOString().slice(0, 10);

function insertar(tabla: string, columnas: readonly string[], filas: readonly Objeto[]): Paso[] {
  if (filas.length === 0) return [];
  const lista = columnas.join(', ');
  return [
    {
      sql: `INSERT INTO ${tabla} (${lista}) SELECT ${lista} FROM jsonb_populate_recordset(NULL::${tabla}, $1::jsonb)`,
      valores: [JSON.stringify(filas)],
    },
  ];
}

async function maximo(academiaId: string, sql: string, valores: unknown[]): Promise<number> {
  const { rows } = await ejecutarComo('propietario', sql, valores, { academiaId });
  return (rows[0] as { n: number }).n;
}

/** Siembra, como dueño y en una sola transacción, las inscripciones de una academia (todas con el mismo plan) y, si hay almacén, sus imágenes. */
export async function sembrarInscripciones(
  academia: { academiaId: string; planId: string },
  casos: readonly DatosDeInscripcion[],
  almacen?: AlmacenVigilado,
): Promise<InscripcionSembrada[]> {
  const { academiaId, planId } = academia;
  const tablas: Record<
    'alumnos' | 'fichas' | 'apoderados' | 'solicitudes' | 'cobros' | 'matriculas' | 'movimientos' | 'pagos',
    Objeto[]
  > = {
    alumnos: [],
    fichas: [],
    apoderados: [],
    solicitudes: [],
    cobros: [],
    matriculas: [],
    movimientos: [],
    pagos: [],
  };
  const archivos: { clave: string; contenido: Buffer }[] = [];
  let ticket = await maximo(
    academiaId,
    'SELECT coalesce(max(numero_ticket), 0)::int AS n FROM pagos WHERE academia_id = $1::uuid',
    [academiaId],
  );
  const numeroEnCaja = new Map<string, number>();
  const sembradas: InscripcionSembrada[] = [];

  for (const caso of casos) {
    const situacion = caso.situacion ?? 'CONFIRMADA';
    const metodo = caso.metodo ?? 'YAPE';
    const efectivo = metodo === 'EFECTIVO';
    const enviadoEn = caso.enviadoEn ?? enLima('2026-11-10', '09:00');
    const aprobadoEn = caso.aprobadoEn ?? new Date(enviadoEn.getTime() + 30 * 60_000);
    const alumnoId = caso.alumnoId ?? randomUUID();
    const solicitudId = randomUUID();
    const cobroId = randomUUID();
    const pagoId = randomUUID();
    const dni = caso.dni ?? dniInventado();
    const nombres = caso.nombres ?? 'Persona';
    const apellidos = caso.apellidos ?? 'De Prueba';
    const telefono = caso.telefono ?? '900000001';
    const monto = caso.montoAjustado !== undefined ? `${caso.montoAjustado}.00` : (caso.monto ?? '120.00');
    const meses = caso.meses ?? 1;
    const mes = caso.mes ?? { anio: 2026, mes: 11 };
    const numeroOperacion = caso.numeroOperacion ?? numeroDeOperacionInventado();
    const fechaOperacion = caso.fechaOperacion ?? diaDeLima(enviadoEn);
    const codigo = codigoAleatorio();
    const token = tokenAleatorio();
    const claveFoto =
      caso.claveFoto ?? (caso.foto ? `academias/${academiaId}/alumnos/${alumnoId}/foto-${randomUUID()}.jpg` : null);
    const claveVoucher = caso.claveVoucher ?? `academias/${academiaId}/pagos/${pagoId}/comprobante-${randomUUID()}.jpg`;
    const creado = { creado_en: enviadoEn, actualizado_en: enviadoEn };
    const apoderado = caso.apoderado ? { ...caso.apoderado, dni: caso.apoderado.dni ?? dniInventado() } : null;

    if (caso.alumnoId === undefined) {
      tablas.alumnos.push({
        id: alumnoId,
        academia_id: academiaId,
        dni,
        nombres,
        apellidos,
        fecha_nacimiento: caso.fechaNacimiento ?? (apoderado ? '2014-03-10' : '1995-05-20'),
        telefono,
        correo: caso.correo ?? null,
        direccion: caso.direccion ?? null,
        grado_colegio: caso.gradoColegio ?? null,
        nivel: 'BASICO',
        foto_clave: claveFoto,
        estado: 'CLIENTE',
        ...creado,
      });
      tablas.fichas.push({
        alumno_id: alumnoId,
        academia_id: academiaId,
        tipo_sangre: 'O_POSITIVO',
        enfermedades: null,
        alergias: null,
        medicamentos: null,
        seguro: null,
        contacto_emergencia_nombre: 'Contacto',
        contacto_emergencia_telefono: '912345678',
        ...caso.ficha,
        ...creado,
      });
      if (apoderado) {
        tablas.apoderados.push({
          alumno_id: alumnoId,
          academia_id: academiaId,
          nombres: apoderado.nombres,
          apellidos: apoderado.apellidos,
          dni: apoderado.dni,
          telefono: apoderado.telefono,
          parentesco: apoderado.parentesco ?? 'MADRE',
          correo: apoderado.correo ?? null,
          ...creado,
        });
      }
    }

    if (!caso.renovacion) {
      tablas.solicitudes.push({
        id: solicitudId,
        academia_id: academiaId,
        alumno_id: alumnoId,
        codigo,
        token_hash: `\\x${sha256(token).toString('hex')}`,
        clave_idempotencia: randomUUID(),
        estado:
          situacion === 'CONFIRMADA'
            ? 'CONFIRMADA'
            : situacion === 'VENCIDA' || situacion === 'CANCELADA'
              ? situacion
              : 'PENDIENTE_PAGO',
        ip_origen: '198.51.100.9',
        registrada_por: caso.registradaPor ?? null,
        ...creado,
      });
    }
    tablas.cobros.push({
      id: cobroId,
      academia_id: academiaId,
      alumno_id: alumnoId,
      plan_id: planId,
      solicitud_id: caso.renovacion ? null : solicitudId,
      anio: mes.anio,
      mes: mes.mes,
      meses,
      precio_plan: '120.00',
      monto_calculado: `${120 * meses}.00`,
      monto_ajustado: caso.montoAjustado ?? null,
      motivo_ajuste: caso.montoAjustado === undefined ? null : 'Ajuste de la prueba',
      ajustado_por: caso.montoAjustado === undefined ? null : (caso.caja?.persona ?? null),
      ajustado_en: caso.montoAjustado === undefined ? null : enviadoEn,
      ...creado,
    });
    const matriculaIds: string[] = [];
    for (let i = 0; i < meses; i += 1) {
      const indice = mes.anio * 12 + (mes.mes - 1) + i;
      const anio = Math.floor(indice / 12);
      const numeroDeMes = (indice % 12) + 1;
      const matriculaId = randomUUID();
      matriculaIds.push(matriculaId);
      tablas.matriculas.push({
        id: matriculaId,
        academia_id: academiaId,
        alumno_id: alumnoId,
        plan_id: planId,
        cobro_id: cobroId,
        anio,
        mes: numeroDeMes,
        fecha_inicio: `${anio}-${dos(numeroDeMes)}-01`,
        fecha_fin: `${anio}-${dos(numeroDeMes)}-${new Date(Date.UTC(anio, numeroDeMes, 0)).getUTCDate()}`,
        clases_totales: 12,
        clases_usadas: 0,
        estado: situacion === 'CONFIRMADA' ? 'VIGENTE' : situacion === 'PENDIENTE' ? 'RESERVADA' : 'CANCELADA',
        reserva_vence_en: null,
        ...creado,
      });
    }

    const pagoBase = {
      academia_id: academiaId,
      alumno_id: alumnoId,
      cobro_id: cobroId,
      concepto: caso.renovacion ? 'MENSUALIDAD' : 'INSCRIPCION',
      metodo,
      monto,
      ip_origen: efectivo ? null : '203.0.113.7',
      registrado_por: caso.enviadoPor ?? (efectivo ? (caso.caja?.persona ?? null) : null),
    };
    const pago = (id: string, numero: string | null, comprobante: string | null, extra: Objeto): Objeto => ({
      ...pagoBase,
      id,
      numero_operacion: numero,
      numero_operacion_normalizado: numero === null ? null : normalizadoDeReferencia(numero),
      fecha_operacion: numero === null ? null : fechaOperacion,
      comprobante_clave: comprobante,
      clave_idempotencia: randomUUID(),
      verificado_por: null,
      verificado_en: null,
      motivo_rechazo: null,
      numero_ticket: null,
      registrado_en: enviadoEn,
      ...creado,
      ...extra,
    });
    const rechazado = (): Objeto => ({
      estado: 'RECHAZADO',
      verificado_por: caso.rechazadoPor ?? caso.caja?.persona,
      verificado_en: new Date(enviadoEn.getTime() + 5 * 60_000),
      motivo_rechazo: 'La imagen no se lee',
    });

    let numeroRechazado: string | null = null;
    if (caso.rechazadoAntes) {
      const id = randomUUID();
      numeroRechazado = caso.rechazadoAntes.numeroOperacion ?? numeroDeOperacionInventado();
      const clave = `academias/${academiaId}/pagos/${id}/comprobante-${randomUUID()}.jpg`;
      tablas.pagos.push(pago(id, numeroRechazado, clave, rechazado()));
      if (caso.rechazadoAntes.voucher) archivos.push({ clave, contenido: caso.rechazadoAntes.voucher });
    }

    const numeroDelPago = efectivo ? null : numeroOperacion;
    const clave = efectivo ? null : claveVoucher;
    if (situacion === 'PENDIENTE') {
      tablas.pagos.push(pago(pagoId, numeroDelPago, clave, { estado: 'PENDIENTE_VERIFICACION' }));
    } else if (situacion === 'RECHAZADA') {
      tablas.pagos.push(pago(pagoId, numeroDelPago, clave, rechazado()));
    } else if (situacion === 'CONFIRMADA') {
      const caja = caso.caja;
      if (!caja) throw new Error('Una inscripción pagada necesita la caja en la que entró el pago.');
      if (!numeroEnCaja.has(caja.id)) {
        numeroEnCaja.set(
          caja.id,
          await maximo(
            academiaId,
            'SELECT coalesce(max(numero), 0)::int AS n FROM movimientos_caja WHERE academia_id = $1::uuid AND caja_id = $2::uuid',
            [academiaId, caja.id],
          ),
        );
      }
      const numero = (numeroEnCaja.get(caja.id) ?? 0) + 1;
      numeroEnCaja.set(caja.id, numero);
      ticket += 1;
      tablas.movimientos.push({
        id: randomUUID(),
        academia_id: academiaId,
        caja_id: caja.id,
        numero,
        tipo: 'INGRESO',
        concepto: pagoBase.concepto,
        metodo,
        monto,
        alumno_id: alumnoId,
        pago_id: pagoId,
        registrado_por: caja.persona,
        registrado_en: aprobadoEn,
      });
      tablas.pagos.push(
        pago(pagoId, numeroDelPago, clave, {
          estado: 'CONFIRMADO',
          verificado_por: caja.persona,
          verificado_en: efectivo ? enviadoEn : aprobadoEn,
          numero_ticket: ticket,
        }),
      );
    }

    if (caso.foto && claveFoto) archivos.push({ clave: claveFoto, contenido: caso.foto });
    if (caso.voucher) archivos.push({ clave: claveVoucher, contenido: caso.voucher });

    sembradas.push({
      alumnoId,
      solicitudId,
      cobroId,
      matriculaIds,
      pagoId,
      dni,
      nombres,
      apellidos,
      telefono,
      apoderado,
      metodo,
      monto,
      numeroOperacion,
      numeroRechazado,
      fechaOperacion,
      enviadoEn,
      fechaDeCaja: situacion === 'CONFIRMADA' ? (caso.caja?.fecha ?? null) : null,
      verificadoPor: situacion === 'CONFIRMADA' ? (caso.caja?.persona ?? null) : null,
      codigo,
      token,
      claveFoto,
      claveVoucher,
    });
  }

  const tiempos = ['creado_en', 'actualizado_en'];
  await ejecutarTransaccion('propietario', { academiaId }, [
    ...insertar(
      'alumnos',
      [
        'id',
        'academia_id',
        'dni',
        'nombres',
        'apellidos',
        'fecha_nacimiento',
        'telefono',
        'correo',
        'direccion',
        'grado_colegio',
        'nivel',
        'foto_clave',
        'estado',
        ...tiempos,
      ],
      tablas.alumnos,
    ),
    ...insertar(
      'fichas_medicas',
      [
        'alumno_id',
        'academia_id',
        'tipo_sangre',
        'enfermedades',
        'alergias',
        'medicamentos',
        'seguro',
        'contacto_emergencia_nombre',
        'contacto_emergencia_telefono',
        ...tiempos,
      ],
      tablas.fichas,
    ),
    ...insertar(
      'apoderados',
      ['alumno_id', 'academia_id', 'nombres', 'apellidos', 'dni', 'telefono', 'parentesco', 'correo', ...tiempos],
      tablas.apoderados,
    ),
    ...insertar(
      'solicitudes_inscripcion',
      [
        'id',
        'academia_id',
        'alumno_id',
        'codigo',
        'token_hash',
        'clave_idempotencia',
        'estado',
        'ip_origen',
        'registrada_por',
        ...tiempos,
      ],
      tablas.solicitudes,
    ),
    ...insertar(
      'cobros',
      [
        'id',
        'academia_id',
        'alumno_id',
        'plan_id',
        'solicitud_id',
        'anio',
        'mes',
        'meses',
        'precio_plan',
        'monto_calculado',
        'monto_ajustado',
        'motivo_ajuste',
        'ajustado_por',
        'ajustado_en',
        ...tiempos,
      ],
      tablas.cobros,
    ),
    ...insertar(
      'matriculas',
      [
        'id',
        'academia_id',
        'alumno_id',
        'plan_id',
        'cobro_id',
        'anio',
        'mes',
        'fecha_inicio',
        'fecha_fin',
        'clases_totales',
        'clases_usadas',
        'estado',
        'reserva_vence_en',
        ...tiempos,
      ],
      tablas.matriculas,
    ),
    ...insertar(
      'movimientos_caja',
      [
        'id',
        'academia_id',
        'caja_id',
        'numero',
        'tipo',
        'concepto',
        'metodo',
        'monto',
        'alumno_id',
        'pago_id',
        'registrado_por',
        'registrado_en',
      ],
      tablas.movimientos,
    ),
    ...insertar(
      'pagos',
      [
        'id',
        'academia_id',
        'alumno_id',
        'cobro_id',
        'concepto',
        'metodo',
        'estado',
        'monto',
        'numero_operacion',
        'numero_operacion_normalizado',
        'fecha_operacion',
        'comprobante_clave',
        'ip_origen',
        'registrado_por',
        'verificado_por',
        'registrado_en',
        'verificado_en',
        'motivo_rechazo',
        'numero_ticket',
        'clave_idempotencia',
        ...tiempos,
      ],
      tablas.pagos,
    ),
  ]);

  if (almacen) {
    for (const { clave, contenido } of archivos) await almacen.sembrar(academiaId, clave, contenido);
  }
  return sembradas;
}

/** `cantidad` inscripciones en línea pagadas en la caja dada, sin imágenes (para los topes). */
export function sembrarEnCantidad(
  academia: { academiaId: string; planId: string },
  caja: CajaSembrada,
  cantidad: number,
): Promise<InscripcionSembrada[]> {
  return sembrarInscripciones(
    academia,
    Array.from({ length: cantidad }, (_, i) => ({
      nombres: 'Persona',
      apellidos: `En Masa ${caja.fecha} ${i + 1}`,
      caja,
      enviadoEn: enLima(caja.fecha, '08:00'),
      aprobadoEn: new Date(enLima(caja.fecha, '08:00').getTime() + (i + 1) * 1000),
    })),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// La respuesta JSON
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaDeRespuesta {
  fecha: string;
  enviadoEn: string;
  alumno: { nombres: string; apellidos: string };
  dni: string;
  apoderado: { nombres: string; apellidos: string } | null;
  celular: string;
  plan: string;
  periodo: { desde: string; hasta: string; cantidad: number };
  metodo: string;
  numeroOperacion: string;
  fechaOperacion: string;
  monto: string;
  comprobantePor: string;
  verificadoPor: { nombres: string; apellidos: string };
  conFoto: boolean;
}

export interface CuerpoDelReporte {
  reporte: string;
  desde: string;
  hasta: string;
  alcance: string;
  filtros: null;
  inscripciones: FilaDeRespuesta[];
  totales: { cantidad: number; yape: string; transferencia: string; monto: string };
  archivos: { desde: string; hasta: string; cantidad: number }[];
}

/** El cuerpo de un 200 con la forma exacta del contrato en todos los niveles. */
export function reporteDe(respuesta: { status: number; texto: string; body: Objeto | null }): CuerpoDelReporte {
  expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
  const cuerpo = respuesta.body as unknown as CuerpoDelReporte;
  expect(claves(cuerpo)).toEqual(CLAVES_DE_RESPUESTA);
  expect(cuerpo.reporte).toBe('INSCRIPCIONES_EN_LINEA');
  expect(cuerpo.filtros).toBeNull();
  expect(claves(cuerpo.totales)).toEqual(CLAVES_DE_TOTALES);
  for (const fila of cuerpo.inscripciones) expect(claves(fila)).toEqual(CLAVES_DE_FILA);
  for (const archivo of cuerpo.archivos) expect(claves(archivo)).toEqual(CLAVES_DE_ARCHIVO);
  return cuerpo;
}

export const numerosDe = (cuerpo: CuerpoDelReporte): string[] =>
  cuerpo.inscripciones.map((fila) => fila.numeroOperacion).sort();

export const numerosEsperados = (sembradas: readonly InscripcionSembrada[]): string[] =>
  sembradas.map((s) => s.numeroOperacion).sort();

export function filaPorNumero(cuerpo: CuerpoDelReporte, numero: string): FilaDeRespuesta {
  const filas = cuerpo.inscripciones.filter((fila) => fila.numeroOperacion === numero);
  expect(filas, `una sola fila con la operación ${numero}`).toHaveLength(1);
  return filas[0] as FilaDeRespuesta;
}

// ---------------------------------------------------------------------------------------------------------------------
// El Excel
// ---------------------------------------------------------------------------------------------------------------------

export interface ImagenEnCelda {
  columna: number;
  contenido: Buffer;
  color: Color;
  ancho: number;
  alto: number;
}

export interface Libro044 {
  libro: ExcelJS.Workbook;
  hoja: ExcelJS.Worksheet;
}

export async function abrirLibro044(respuesta: { status: number; texto: string; cuerpo: Buffer }): Promise<Libro044> {
  expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
  const libro = await leerExcel(respuesta.cuerpo);
  const hoja = libro.getWorksheet(HOJA_044);
  expect(hoja, `el libro no tiene la hoja «${HOJA_044}»`).toBeDefined();
  return { libro, hoja: hoja as ExcelJS.Worksheet };
}

/** Los valores de las celdas de una fila, como texto. */
export function celdasDe(hoja: ExcelJS.Worksheet, fila: number): string[] {
  const textos: string[] = [];
  hoja.getRow(fila).eachCell({ includeEmpty: false }, (celda) => textos.push(textoDeCelda(celda.value)));
  return textos;
}

/** Los números de las filas que tienen una celda exactamente igual a `texto`. */
export function filasCon(hoja: ExcelJS.Worksheet, texto: string): number[] {
  const filas: number[] = [];
  hoja.eachRow((_fila, numero) => {
    if (celdasDe(hoja, numero).includes(texto)) filas.push(numero);
  });
  return filas;
}

export function filaDeOperacion(hoja: ExcelJS.Worksheet, numero: string): number {
  const filas = filasCon(hoja, numero);
  expect(filas, `una sola fila del Excel con la operación ${numero}, como texto`).toHaveLength(1);
  return filas[0] as number;
}

export const textoDeFilaDeOperacion = (hoja: ExcelJS.Worksheet, numero: string): string =>
  celdasDe(hoja, filaDeOperacion(hoja, numero)).join(' | ');

/** Las imágenes ancladas en una fila (por la esquina superior izquierda), de izquierda a derecha. */
export async function imagenesDeFila({ libro, hoja }: Libro044, fila: number): Promise<ImagenEnCelda[]> {
  const sharp = await cargarSharp();
  const imagenes: ImagenEnCelda[] = [];
  for (const ancla of hoja.getImages()) {
    if (ancla.range.tl.nativeRow + 1 !== fila) continue;
    const contenido = Buffer.from(libro.getImage(Number(ancla.imageId)).buffer as unknown as Uint8Array);
    const { width, height } = await sharp(contenido).metadata();
    imagenes.push({
      columna: ancla.range.tl.nativeCol + 1,
      contenido,
      color: await colorMedio(contenido),
      ancho: width ?? 0,
      alto: height ?? 0,
    });
  }
  return imagenes.sort((a, b) => a.columna - b.columna);
}

export interface EntradaDelZip {
  nombre: string;
  /** El contenido leído como texto (las imágenes, byte a byte en latin1). */
  texto: string;
  contenido: Buffer;
}

interface ZipLeido {
  files: Record<string, { dir: boolean; async(tipo: 'nodebuffer'): Promise<Buffer> }>;
}

/** Todas las entradas del `.xlsx` descomprimido (`jszip` es la dependencia con la que `exceljs` lo arma). */
export async function entradasDelZip(archivo: Buffer): Promise<EntradaDelZip[]> {
  const nombre = 'jszip';
  const modulo = (await import(/* @vite-ignore */ nombre)) as { default: { loadAsync(a: Buffer): Promise<ZipLeido> } };
  const zip = await modulo.default.loadAsync(archivo);
  const entradas: EntradaDelZip[] = [];
  for (const [ruta, entrada] of Object.entries(zip.files)) {
    const contenido = entrada.dir ? Buffer.alloc(0) : await entrada.async('nodebuffer');
    const binario = ruta.startsWith('xl/media/');
    entradas.push({ nombre: ruta, contenido, texto: contenido.toString(binario ? 'latin1' : 'utf8') });
  }
  return entradas;
}

/** Los valores de `prohibidos` que aparecen en algún nombre o contenido de una entrada del zip. */
export function halladosEnElZip(entradas: readonly EntradaDelZip[], prohibidos: readonly string[]): string[] {
  return entradas.flatMap((entrada) =>
    prohibidos
      .filter((valor) => entrada.nombre.includes(valor) || entrada.texto.includes(valor))
      .map((valor) => `${entrada.nombre}: ${valor}`),
  );
}
