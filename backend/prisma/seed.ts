// Semilla de datos de ejemplo para desarrollo (spec 001, criterio 61): las academias `delfines` y `tiburones` y el
// superadmin de desarrollo. Solo agrega lo que falta: repetirla no falla ni duplica ni modifica lo que ya existe.
// Nunca corre con NODE_ENV=production. No imprime la contraseña.
import { sumarDesglose, VERSION_CONSENTIMIENTOS, type Desglose } from '@aquagestion/contratos';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import QRCode from 'qrcode';
import sharp from 'sharp';
import {
  cargarEnvDeLaRaiz,
  crearClienteDelDueno,
  enAcademia,
  enPlataforma,
  leerVariable,
  problemaDeUrlDeConexion,
} from '../src/cli/conexion';
import { mensajeSeguro } from '../src/cli/mensaje-seguro';
import { aTextoMonto } from '../src/comun/dinero';
import { hoyEnLima } from '../src/comun/fechas';
import { AlmacenArchivosDisco } from '../src/infraestructura/almacen-archivos';
import { resolverAlmacenDirectorio } from '../src/infraestructura/entorno/entorno';
import { Decimal } from '../src/infraestructura/prisma';
import { calcularDiferencia, calcularResumen } from '../src/modulos/caja/dominio/esperado';
import { totalDelCobro } from '../src/modulos/matriculas/dominio/cobro';
import { finDelMesEnLima } from '../src/modulos/matriculas/dominio/reserva';
import { guardarSuperadmin, hayDatosDeSuperadmin, leerDatosSuperadmin } from '../src/cli/superadmin-datos';
import { leerNodeEnv } from '../src/infraestructura/entorno/node-env';
import { hashearClave } from '../src/infraestructura/seguridad/claves';
import { sembrarCuentasDeEjemplo, sembrarPermisoDeEjemplo } from './semilla-cuentas';
import { sembrarAsistenciaDeEntrenadores } from './semilla-entrenadores';

const ACADEMIAS_DE_EJEMPLO = [
  { nombreCorto: 'delfines', nombre: 'Academia de Natación Los Delfines' },
  { nombreCorto: 'tiburones', nombre: 'Club de Natación Tiburones' },
] as const;

/**
 * Usuarios de ejemplo (spec 002, criterio 45; spec 004, criterio 30): uno por rol en `delfines`, más un segundo entrenador, y un administrador en `tiburones` con el mismo DNI que el de
 * `delfines` (D-28: la misma persona en dos academias es dos cuentas). DNIs inventados. La contraseña inicial es el DNI y deben
 * cambiarla al entrar (RN-02); por eso la salida de la semilla no los muestra: están en `docs/guia-local-windows.md`.
 */
const USUARIOS_DE_EJEMPLO = [
  { academia: 'delfines', dni: '10000001', rol: 'ADMIN', nombres: 'Rosa', apellidos: 'Alvarez Prado' },
  { academia: 'delfines', dni: '10000002', rol: 'SECRETARIA', nombres: 'Lucia', apellidos: 'Benites Rojas' },
  { academia: 'delfines', dni: '10000003', rol: 'ENTRENADOR', nombres: 'Mario', apellidos: 'Castro Vega' },
  { academia: 'delfines', dni: '10000005', rol: 'ENTRENADOR', nombres: 'Paula', apellidos: 'Fuentes Ibarra' },
  { academia: 'delfines', dni: '10000004', rol: 'ALUMNO', nombres: 'Diego', apellidos: 'Delgado Soto' },
  { academia: 'tiburones', dni: '10000001', rol: 'ADMIN', nombres: 'Elena', apellidos: 'Espinoza Luna' },
] as const;

/**
 * Configuración de ejemplo (spec 003, criterio 25): `delfines` tiene un teléfono inventado y `tiburones` queda sin filas, con los
 * valores por defecto. El valor de `configuraciones.valor` es el JSON del valor (un texto).
 */
const TELEFONO_DE_DELFINES = '+51 999 000 111';

/**
 * Planes de ejemplo de `delfines` (spec 004, criterio 30): con todas las franjas y los tres niveles. Los precios ya incluyen IGV
 * (D-03). `tiburones` queda sin planes ni clases.
 */
const PLANES_DE_EJEMPLO = [
  { nombre: '3 veces por semana', vecesPorSemana: 3, clasesPorMes: 12, precio: '120.00', dias: [1, 3, 5] },
  { nombre: '2 veces por semana', vecesPorSemana: 2, clasesPorMes: 8, precio: '90.00', dias: [2, 4] },
] as const;
const FRANJAS_DE_EJEMPLO = [
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
  '18:00',
  '19:00',
];
const NIVELES_DE_EJEMPLO = ['BASICO', 'INTERMEDIO', 'AVANZADO'];
/** El cupo de ejemplo de cada hora de `delfines` (spec 038b, criterio 43): todas las horas de sus planes quedan abiertas. `tiburones` queda con sus horas cerradas. */
const CUPO_DE_EJEMPLO = 30;

/**
 * Clases de ejemplo de `delfines` (spec 004, criterio 30; spec 005, criterio 47 a): los tres niveles y, el lunes a las 18:00, dos clases en
 * el mismo bloque con entrenadores distintos (10000003 y 10000005; RN-10, HU-17). Además, Básico martes, miércoles y jueves a las 18:00
 * con el entrenador 10000005: así el plan de 3 veces (lunes, miércoles y viernes) tiene Básico los tres días y el de 2 veces (martes y
 * jueves), Básico los dos, y se puede completar una inscripción con cada plan de ejemplo.
 */
const CLASES_DE_EJEMPLO = [
  { nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', dniEntrenador: '10000003' },
  { nivel: 'INTERMEDIO', diaSemana: 1, horaInicio: '18:00', dniEntrenador: '10000005' },
  { nivel: 'INTERMEDIO', diaSemana: 1, horaInicio: '19:00', dniEntrenador: '10000003' },
  { nivel: 'AVANZADO', diaSemana: 3, horaInicio: '18:00', dniEntrenador: '10000003' },
  { nivel: 'BASICO', diaSemana: 5, horaInicio: '18:00', dniEntrenador: '10000003' },
  { nivel: 'BASICO', diaSemana: 2, horaInicio: '18:00', dniEntrenador: '10000005' },
  { nivel: 'BASICO', diaSemana: 3, horaInicio: '18:00', dniEntrenador: '10000005' },
  { nivel: 'BASICO', diaSemana: 4, horaInicio: '18:00', dniEntrenador: '10000005' },
] as const;

/**
 * Clientes de ejemplo de `delfines` (spec 005, criterio 47), inventados, sobre los planes y las clases de la 004: uno con una solicitud
 * en espera de pago con su reserva vigente, uno con la reserva vencida y uno menor de edad con apoderado. `tiburones` queda sin
 * solicitudes. Cada cliente se reconoce por su DNI: repetir la semilla no duplica ni pisa lo que ya existe. Del token solo se guarda su
 * SHA-256 (de un texto de ejemplo que no tiene el formato de un token, así que ningún enlace los abre); nada se imprime. Los datos
 * médicos son inventados y neutros. La semilla no usa `RELOJ`: las matrículas son del mes en curso en Lima, la reserva vigente vence al
 * fin de ese mes (el tope de DR-12: el `CHECK` `matriculas_reserva_dentro_del_mes` no deja una reserva que cruce el mes) y la vencida,
 * una hora antes de sembrar.
 */
const CLIENTES_DE_EJEMPLO = [
  {
    dni: '20000001',
    nombres: 'Valeria Andrea',
    apellidos: 'Mendoza Salas',
    fechaNacimiento: '1996-04-12',
    codigo: 'AQ-SM0001',
    textoDelToken: 'semilla-delfines-solicitud-1',
    estado: 'VIGENTE',
    apoderado: null,
    // Un ajuste del administrador de ejemplo (spec 007, criterio 57): soles enteros, con su motivo (RN-25, DR-11).
    ajuste: { monto: '60', motivo: 'Descuento de ejemplo autorizado por la dirección' },
  },
  {
    dni: '20000002',
    nombres: 'Rodrigo',
    apellidos: 'Paredes Linares',
    fechaNacimiento: '1989-09-30',
    codigo: 'AQ-SM0002',
    textoDelToken: 'semilla-delfines-solicitud-2',
    estado: 'VENCIDA',
    apoderado: null,
    ajuste: null,
  },
  {
    dni: '20000003',
    nombres: 'Mateo',
    apellidos: 'Quispe Rojas',
    fechaNacimiento: '2014-03-10',
    codigo: 'AQ-SM0003',
    textoDelToken: 'semilla-delfines-solicitud-3',
    estado: 'VIGENTE',
    apoderado: {
      dni: '20000013',
      nombres: 'Rosa',
      apellidos: 'Rojas Vega',
      telefono: '955123456',
      parentesco: 'MADRE',
    },
    ajuste: null,
  },
] as const;
/** Las clases de ejemplo que eligen los clientes (BASICO, lunes, miércoles y viernes a las 18:00: las del plan de 3 veces por semana). */
const CLASES_DE_LOS_CLIENTES = [
  { dia: 1, hora: '18:00' },
  { dia: 3, hora: '18:00' },
  { dia: 5, hora: '18:00' },
] as const;
const PLAN_DE_LOS_CLIENTES = '3 veces por semana';

/** La administradora de ejemplo de `delfines` (10000001): quien escribe los cupos y los ajustes de monto de ejemplo. */
const ADMINISTRADORA_DE_EJEMPLO = '10000001';

/**
 * La renovación con rebaja de ejemplo de `delfines` (spec 039, criterio 14), inventada: la mensualidad del mes en curso de la alumna de ejemplo sin entrenador (una renovación, sin
 * solicitud) con S/ 100.00 en lugar de S/ 120.00, cobrada en efectivo por la administradora en su caja de hoy: así R9 «Ajustes de monto» tiene un cobro que mostrar. Se agrega
 * junto con esa caja y solo si su cobro sigue sin ajuste y sin pagos; sin auditoría.
 */
const RENOVACION_CON_REBAJA_DE_EJEMPLO = {
  monto: '100',
  motivo: 'Rebaja de ejemplo por hermanos',
  claveDelPago: '039a0001-0000-4000-8000-000000000001',
} as const;

/**
 * Clases particulares de ejemplo de `delfines` (spec 016, criterio 41), inventadas: una `AUTORIZADA` (la alumna de ejemplo Valeria, con el entrenador de ejemplo, el 15/01/2027 a las
 * 10:00, 60 minutos, S/ 50) y una `CREADA` (el cliente de ejemplo Rodrigo, el 16/01/2027 a las 11:00, 45 minutos, S/ 40). Las crea la administradora de ejemplo. Cada una lleva una clave
 * de idempotencia fija: repetir la semilla no las duplica ni pisa lo que el administrador haya editado (`ON CONFLICT DO NOTHING`), y no deja auditoría. Si falta la persona, el
 * entrenador o la administradora de ejemplo, no se agrega. `tiburones` queda sin clases particulares.
 */
const ENTRENADOR_DE_LAS_CLASES_PARTICULARES = '10000003';
const CLASES_PARTICULARES_DE_EJEMPLO = [
  {
    claveIdempotencia: '016a0001-0000-4000-8000-000000000001',
    dni: '20000001',
    fecha: '2027-01-15',
    horaInicio: '10:00',
    duracionMinutos: 60,
    precio: '50',
    estado: 'AUTORIZADA',
  },
  {
    claveIdempotencia: '016a0001-0000-4000-8000-000000000002',
    dni: '20000002',
    fecha: '2027-01-16',
    horaInicio: '11:00',
    duracionMinutos: 45,
    precio: '40',
    estado: 'CREADA',
  },
] as const;

/**
 * Cierre de ejemplo de `delfines` (spec 017a, criterio 21), inventado: un `FERIADO` de todo el día el lunes 18/01/2027 (una fecha futura fija, como las clases particulares de ejemplo), día en que
 * la semilla tiene clases de Básico e Intermedio. Lo registra la administradora de ejemplo con una clave de idempotencia fija: repetir la semilla no lo duplica ni pisa lo que el administrador
 * haya hecho con él (anularlo, por ejemplo), y no deja auditoría. `tiburones` queda sin cierres.
 */
const CIERRES_DE_EJEMPLO = [
  {
    claveIdempotencia: '017a0001-0000-4000-8000-000000000001',
    fecha: '2027-01-18',
    motivo: 'FERIADO',
    detalle: 'Feriado de ejemplo',
  },
] as const;

/**
 * Recuperación de ejemplo de `delfines` (spec 017b, criterio 38), inventada: la clase Intermedio de los lunes a las 19:00 (con el entrenador 10000003) que cierra el feriado del 18/01/2027 se recupera el
 * sábado 23/01/2027 a las 10:00 (del mismo mes, otro día de la semana y una hora en punto). La asigna la administradora de ejemplo; repetir la semilla no la duplica ni pisa lo que se haya hecho con ella
 * (cambiarla, por ejemplo), y no deja auditoría. Las demás clases del feriado quedan sin recuperación, para ver «Falta definir» en el panel.
 */
const RECUPERACIONES_DE_EJEMPLO = [
  {
    fechaDelCierre: '2027-01-18',
    clase: { nivel: 'INTERMEDIO', diaSemana: 1, horaInicio: '19:00', dniEntrenador: '10000003' },
    fecha: '2027-01-23',
    horaInicio: '10:00',
    horaFin: '11:00',
  },
] as const;

/** La hora sin clase de ejemplo (038a, P4): a las 08:00 no hay clases, así que quien tiene ese horario queda «sin entrenador asignado». */
const HORA_SIN_ENTRENADOR_DE_EJEMPLO = '08:00';

/**
 * Alumna vigente de ejemplo de `delfines` (spec 038b, criterio 43), inventada: con la mensualidad del mes en curso del plan de 3 veces por semana a una hora sin clase, para ver «Sin entrenador asignado»
 * en un alumno vigente. Se crea solo si no existía (se reconoce por su DNI), sin pago ni auditoría.
 */
const ALUMNA_SIN_ENTRENADOR_DE_EJEMPLO = {
  dni: '20000005',
  nombres: 'Camila',
  apellidos: 'Huaman Torres',
  fechaNacimiento: '1998-07-21',
} as const;

/**
 * Alumnos de ejemplo de `delfines` con meses pagados por delante (spec 039c, criterio 53), inventados: uno con tres meses seguidos desde el mes en curso (un cobro de tres) y otro con un solo mes, el siguiente,
 * para ver «Pagado hasta» y «próximo inicio». Cada uno se crea solo si no existía (se reconoce por su DNI), sin pago ni auditoría, con su horario en las clases de los clientes.
 */
const ALUMNOS_CON_MESES_DE_EJEMPLO = [
  { dni: '20000006', nombres: 'Lucía', apellidos: 'Ramos Ortiz', fechaNacimiento: '1993-11-05', desde: 0, meses: 3 },
  {
    dni: '20000007',
    nombres: 'Joaquín',
    apellidos: 'Salazar Nieto',
    fechaNacimiento: '2001-02-17',
    desde: 1,
    meses: 1,
  },
] as const;

/**
 * La alumna de ejemplo de «Clases por completar» (spec 045b, criterio 34), inventada: sale en las dos listas cualquier día del mes en que se siembre. En «Este mes», porque su horario tiene a propósito solo dos de
 * los tres días de su plan de 12 clases (lunes y miércoles), que nunca pasan de 10 en un mes: siempre le faltan al menos 2 por programar. En «Del mes pasado», porque su matrícula del mes anterior está `FINALIZADA`
 * con 3 clases sin usar y nadie las pasó. Se crea solo si no existía (se reconoce por su DNI), sin pago ni auditoría: al cambiar de mes deja de salir (hay que sembrar una base nueva para volver a verla).
 */
const POR_COMPLETAR_DE_EJEMPLO = {
  dni: '20000011',
  nombres: 'Ximena',
  apellidos: 'Torres Campos',
  fechaNacimiento: '1999-03-08',
  noUsadas: 3,
  diasDelHorario: [1, 3],
} as const;

/**
 * Clases extra de ejemplo de `delfines` (spec 045a, criterio 24): hasta dos, en días distintos, para Lucía Ramos (la de los meses pagados) en su mensualidad del mes en curso, en clases de su nivel fuera de su
 * horario, sin empezar, sin cierre y con lugar. No mira cuántas le faltan: siempre se quiere ver alguna. Sin agregar alumnos ni usuarios, sin pago ni auditoría. Se crean una sola vez (se reconocen por sus claves fijas): repetir la semilla no
 * las duplica ni pisa lo que el administrador haya hecho. Al principio del mes su horario ya completa el plan y el panel muestra «faltan 0»; si no quedan clases por delante en el mes, no se crea ninguna.
 */
const EXTRAS_DE_EJEMPLO = {
  dni: '20000006',
  claves: ['045a0001-0000-4000-8000-000000000001', '045a0001-0000-4000-8000-000000000002'],
} as const;

/**
 * Clase recuperable de ejemplo de `delfines` (spec 018a, criterio 16), inventada: una alumna con la mensualidad vencida (`ALUMNO_VENCIDO`, el caso de DR-8: sin matrícula del mes en curso) con su matrícula del mes anterior `FINALIZADA` (con 4 clases sin usar) y una habilitación `VIGENTE`
 * de 2 clases hasta el último día del mes siguiente (DR-2; ataque ronda 1 de la 018b, F2: así siempre queda un día hábil para su agendada de ejemplo, también el último día del mes), autorizada por la administradora de ejemplo. Todo se crea junto y solo si la alumna no existía (se reconoce por su DNI): repetir la semilla no la duplica ni
 * pisa lo que el administrador haya hecho (anular la habilitación, por ejemplo), y no deja auditoría. `tiburones` queda sin habilitaciones.
 */
const RECUPERABLE_DE_EJEMPLO = {
  dni: '20000004',
  nombres: 'Camila Sofía',
  apellidos: 'Huamán Torres',
  fechaNacimiento: '1994-07-21',
  noUsadas: 4,
  cantidad: 2,
  motivo: 'Clases perdidas por enfermedad (ejemplo)',
  claveIdempotencia: '018a0001-0000-4000-8000-000000000001',
} as const;

/**
 * La recuperación agendada de ejemplo de `delfines` (spec 018b, criterio 40), inventada: la alumna de la clase recuperable de ejemplo agenda una clase activa de su nivel en la primera ocurrencia que la API aceptaría
 * hoy: con el inicio posterior a «ahora» en Lima (nunca una clase ya empezada, que después dejaría una falta), hasta la fecha límite de su habilitación (el último día del mes siguiente), con la ocurrencia no cerrada por
 * un cierre vigente (la semilla de la 017 tiene uno de todo el día) y con cupo en la clase. Prefiere un día distinto de hoy. Se crea una sola vez (se reconoce por su clave de idempotencia): repetir la semilla no la duplica
 * ni pisa lo que el administrador haya hecho (cancelarla, por ejemplo), y no deja auditoría. Funciona cualquier día, también el último del mes o un fin de semana. `tiburones` queda sin agendadas.
 */
const AGENDADA_DE_EJEMPLO = {
  claveIdempotencia: '018b0001-0000-4000-8000-000000000001',
} as const;

/**
 * Pagos a entrenadores de ejemplo de `delfines` (spec 019, criterio 26; DT-18), inventados: dos pagos externos `CANCELADO` a Mario Castro Vega (entrenador 10000003) por octubre y noviembre de 2026 y uno
 * `ANULADO` (noviembre, «Monto equivocado»). Ninguno sale de la caja: la caja de ejemplo ya está cerrada con sus montos (criterio 45 de la 006) y un egreso más cambiaría su cierre. Los registra la
 * administradora de ejemplo (10000001), con una clave de idempotencia fija y la hora de registro fija (el mediodía de Lima de su fecha de pago, para que la base acepte la fecha cualquier día en que se
 * ejecute la semilla). Repetir la semilla no duplica ni pisa nada, y no deja auditoría. `tiburones` queda sin pagos.
 */
const PAGOS_A_ENTRENADORES_DE_EJEMPLO = {
  dniAdministradora: '10000001',
  dniEntrenador: '10000003',
  pagos: [
    {
      claveIdempotencia: '019a0001-0000-4000-8000-000000000001',
      periodo: '2026-10-01',
      monto: '1200.00',
      fechaPago: '2026-10-31',
      concepto: 'Sueldo de octubre',
      motivoDeAnulacion: null,
    },
    {
      claveIdempotencia: '019a0001-0000-4000-8000-000000000002',
      periodo: '2026-11-01',
      monto: '1200.00',
      fechaPago: '2026-11-30',
      concepto: 'Sueldo de noviembre',
      motivoDeAnulacion: null,
    },
    {
      claveIdempotencia: '019a0001-0000-4000-8000-000000000003',
      periodo: '2026-11-01',
      monto: '1500.00',
      fechaPago: '2026-11-28',
      concepto: 'Adelanto de noviembre',
      motivoDeAnulacion: 'Monto equivocado',
    },
  ],
} as const;

/**
 * Los datos de pago de ejemplo de `delfines` (spec 007b, criterio 57; el WhatsApp, 023b criterio 36): inventados. Se agregan solo si la academia no tiene ninguna de estas
 * claves, así repetir la semilla no los duplica ni vuelve a poner uno que el administrador quitó o cambió.
 */
const DATOS_DE_PAGO_DE_EJEMPLO = [
  { clave: 'yape_numero', valor: '987000333' },
  { clave: 'yape_titular', valor: 'Academia de ejemplo (Yape)' },
  { clave: 'transferencia_banco', valor: 'Banco de ejemplo' },
  { clave: 'transferencia_cuenta', valor: '000-0000000000-00' },
  { clave: 'transferencia_cci', valor: '00000000000000000000' },
  { clave: 'transferencia_titular', valor: 'Academia de ejemplo (cuenta)' },
  // 023b, criterio 36: el WhatsApp para enviar comprobantes (inventado, 9 y ocho dígitos).
  { clave: 'whatsapp_comprobantes', valor: '987000444' },
] as const;

/**
 * El QR de Yape de ejemplo de `delfines` (lote 037b): inventado, no sirve para pagar (solo lleva un texto que lo dice). Se agrega solo si la academia nunca tuvo una fila
 * de QR, así repetir la semilla no vuelve a poner uno que el administrador quitó o cambió. `tiburones` queda sin QR.
 */
const QR_DE_EJEMPLO = {
  version: '7b0a0000-0000-4000-8000-000000000037',
  contenido: 'QR de ejemplo de AquaGestion: no es un QR de pago',
} as const;

/** El PNG del QR de ejemplo, como los que guarda la API: sin canal alfa. */
async function imagenDelQrDeEjemplo(): Promise<{ png: Buffer; ancho: number; alto: number }> {
  const codigo = await QRCode.toBuffer(QR_DE_EJEMPLO.contenido, { width: 600, margin: 4 });
  const { data, info } = await sharp(codigo)
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { png: data, ancho: info.width, alto: info.height };
}

/**
 * El Yape pendiente de verificación de ejemplo (spec 007b, criterio 57): el cliente de este DNI, con su matrícula todavía reservada y sin
 * cambios desde que se sembró, envió un comprobante (una imagen generada, sin datos reales). Los identificadores son fijos: repetir la semilla
 * ni duplica el pago ni el archivo, y no toca lo que el administrador haya hecho después (aprobarlo o rechazarlo). Un pago confirmado no se
 * siembra (exigiría un movimiento en una caja abierta).
 */
const YAPE_DE_EJEMPLO = {
  dniDelCliente: '20000003',
  pagoId: '7b0a0000-0000-4000-8000-000000000001',
  claveDeIdempotencia: '7b0a0000-0000-4000-8000-000000000002',
  archivoId: '7b0a0000-0000-4000-8000-000000000003',
  numeroDeOperacion: '00123456',
  numeroNormalizado: '123456',
} as const;

/** Un comprobante inventado: una imagen con formas simples (sin texto: no depende de las fuentes del sistema), de 600 por 800 píxeles. */
async function imagenDeEjemploDelComprobante(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">
    <rect width="600" height="800" fill="#f5f0fa"/>
    <rect x="40" y="40" width="520" height="110" rx="16" fill="#742284"/>
    <circle cx="100" cy="95" r="30" fill="#ffffff"/>
    <rect x="160" y="75" width="260" height="14" rx="7" fill="#ffffff"/>
    <rect x="160" y="105" width="180" height="14" rx="7" fill="#d9c2e4"/>
    <rect x="40" y="190" width="520" height="470" rx="16" fill="#ffffff" stroke="#d9c2e4" stroke-width="2"/>
    <rect x="80" y="240" width="200" height="16" rx="8" fill="#b9a3c6"/>
    <rect x="80" y="280" width="440" height="40" rx="8" fill="#ece3f2"/>
    <rect x="80" y="350" width="160" height="16" rx="8" fill="#b9a3c6"/>
    <rect x="80" y="390" width="440" height="40" rx="8" fill="#ece3f2"/>
    <rect x="80" y="460" width="200" height="16" rx="8" fill="#b9a3c6"/>
    <rect x="80" y="500" width="300" height="40" rx="8" fill="#ece3f2"/>
    <rect x="80" y="580" width="440" height="3" fill="#d9c2e4"/>
    <rect x="80" y="610" width="120" height="16" rx="8" fill="#b9a3c6"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();
}

/** Sin monedas ni billetes: la base de cada desglose de ejemplo (spec 040, criterio 28). */
const DESGLOSE_EN_CERO: Desglose = {
  moneda010: 0,
  moneda020: 0,
  moneda050: 0,
  moneda1: 0,
  moneda2: 0,
  moneda5: 0,
  billete10: 0,
  billete20: 0,
  billete50: 0,
  billete100: 0,
  billete200: 0,
};

/**
 * Caja de ejemplo de `delfines` (spec 006, criterio 45): una caja cerrada en una fecha fija pasada (no depende del día en que se ejecuta la
 * semilla), abierta y cerrada por la secretaria de ejemplo, con un egreso y un cierre con un sobrante pequeño y su observación. Ninguna caja
 * queda abierta por esta (la de la administradora de ejemplo, `CAJA_DEL_ADMINISTRADOR_DE_EJEMPLO`, también queda cerrada), y `tiburones` queda sin cajas. Las claves de idempotencia son fijas: repetir la semilla no duplica ni falla.
 */
const CAJA_DE_EJEMPLO = {
  fecha: '2026-11-02',
  dniSecretaria: '10000002',
  montoInicial: '100.00',
  abiertaEn: new Date('2026-11-02T09:00:00-05:00'),
  egreso: {
    monto: '15.50',
    descripcion: 'Compra de útiles de limpieza',
    comprobante: 'Boleta B001-123',
    registradoEn: new Date('2026-11-02T10:30:00-05:00'),
  },
  // Lo contado (S/ 85.00): el efectivo se escribe por monedas y billetes, nunca como total.
  desglose: { ...DESGLOSE_EN_CERO, billete50: 1, billete20: 1, billete10: 1, moneda5: 1 },
  recibidoPor: 'Carmen Salazar',
  observacion: 'Sobró medio sol del vuelto de la compra',
  cerradoEn: new Date('2026-11-02T18:00:00-05:00'),
  claveDeLaCaja: '6a1c0000-0000-4000-8000-000000000001',
  claveDelEgreso: '6a1c0000-0000-4000-8000-000000000002',
  claveDelCierre: '6a1c0000-0000-4000-8000-000000000003',
} as const;

/**
 * Caja del administrador de ejemplo de `delfines` (spec 030, criterio 38; D-39): una caja cerrada de hoy (la fecha de Lima del momento en que se ejecuta la
 * semilla), abierta y cerrada por la administradora de ejemplo, con un ajuste de ejemplo que corrige la caja cerrada de la secretaria (`CAJA_DE_EJEMPLO`). El ajuste
 * es un ingreso en efectivo; el cierre cuadra. Las claves de idempotencia son fijas: repetir la semilla no duplica ni falla, y si la administradora ya tiene una caja
 * abierta (la abrió quien probó el sistema), no se agrega nada.
 */
const CAJA_DEL_ADMINISTRADOR_DE_EJEMPLO = {
  dniAdministradora: '10000001',
  montoInicial: '50.00',
  ajuste: { monto: '20.00', motivo: 'Faltó registrar un sobre de efectivo de la caja del 2 de noviembre' },
  claveDeLaCaja: '6a1c0000-0000-4000-8000-000000000004',
  claveDelAjuste: '6a1c0000-0000-4000-8000-000000000005',
  // Lo que queda en la caja, contado: los S/ 70.00 (los S/ 50.00 iniciales más el ajuste) o, con la renovación con rebaja cobrada en ella, S/ 170.00.
  desglose: { ...DESGLOSE_EN_CERO, billete50: 1, billete20: 1 },
  desgloseConRenovacion: { ...DESGLOSE_EN_CERO, billete100: 1, billete50: 1, billete20: 1 },
  recibidoPor: 'Carmen Salazar',
  claveDelCierre: '6a1c0000-0000-4000-8000-000000000006',
} as const;

async function sembrar(): Promise<number> {
  cargarEnvDeLaRaiz();

  // NODE_ENV, si está definida (aunque sea vacía), debe ser exactamente development, test o production (criterio 78).
  const nodeEnv = leerNodeEnv(process.env);
  if (!nodeEnv.ok) {
    console.error(`No se hizo ningún cambio. ${nodeEnv.problema}`);
    return 1;
  }
  if (nodeEnv.valor === 'production') {
    console.error('La semilla no se ejecuta con NODE_ENV=production: solo agrega datos de ejemplo para desarrollo.');
    return 1;
  }
  const url = leerVariable(process.env, 'DATABASE_URL');
  if (url === undefined) {
    console.error('Falta la variable DATABASE_URL.');
    return 1;
  }
  const problemaUrl = problemaDeUrlDeConexion(url, 'DATABASE_URL');
  if (problemaUrl) {
    console.error(`No se hizo ningún cambio. ${problemaUrl}`);
    return 1;
  }

  // Si las tres variables SUPERADMIN_* están definidas, deben ser válidas; se comprueba antes de escribir nada.
  const quiereSuperadmin = hayDatosDeSuperadmin(process.env);
  const superadmin = quiereSuperadmin ? leerDatosSuperadmin(process.env) : undefined;
  if (superadmin && !superadmin.ok) {
    console.error(
      `No se hizo ningún cambio. Corrige la configuración:\n${superadmin.problemas.map((p) => `- ${p}`).join('\n')}`,
    );
    return 1;
  }

  const cliente = crearClienteDelDueno(url);
  try {
    const ahora = new Date();
    const claveHash = superadmin?.ok ? await hashearClave(superadmin.datos.clave) : undefined;
    // La clave inicial de cada usuario de ejemplo es su DNI (RN-02): el hash se calcula antes de abrir las transacciones.
    const hashesDeUsuarios = new Map<string, string>();
    for (const usuario of USUARIOS_DE_EJEMPLO) hashesDeUsuarios.set(usuario.dni, await hashearClave(usuario.dni));
    const resumen = await enPlataforma(cliente, async (tx) => {
      const lineas: string[] = [];
      for (const academia of ACADEMIAS_DE_EJEMPLO) {
        const creadas = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO academias (id, nombre, nombre_corto, estado, creada_en, actualizada_en)
          VALUES (gen_random_uuid(), ${academia.nombre}, ${academia.nombreCorto}, 'ACTIVA'::estado_academia,
                  ${ahora}::timestamptz, ${ahora}::timestamptz)
          ON CONFLICT (nombre_corto) DO NOTHING
          RETURNING id::text AS id`;
        lineas.push(
          creadas.length > 0
            ? `Academia de ejemplo creada: ${academia.nombreCorto}`
            : `La academia de ejemplo ya existía: ${academia.nombreCorto}`,
        );
      }
      if (superadmin?.ok && claveHash) {
        const resultado = await guardarSuperadmin(tx, superadmin.datos, claveHash, ahora, { restablecer: false });
        lineas.push(
          resultado === 'CREADO'
            ? `Superadmin de desarrollo creado: ${superadmin.datos.correo}`
            : `El superadmin de desarrollo ya existía: ${superadmin.datos.correo}`,
        );
      } else {
        lineas.push(
          'No se creó el superadmin de desarrollo: define SUPERADMIN_CORREO, SUPERADMIN_NOMBRE y SUPERADMIN_CLAVE ' +
            '(npm run env:completar los agrega al .env).',
        );
      }
      return lineas;
    });
    for (const linea of resumen) console.log(linea);
    // Los usuarios van en transacciones de cada academia (RLS forzada): la de la plataforma no ve `usuarios`.
    for (const usuario of USUARIOS_DE_EJEMPLO) {
      const academias = await enPlataforma(
        cliente,
        (tx) =>
          tx.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM academias WHERE nombre_corto = ${usuario.academia}`,
      );
      const academiaId = academias[0]?.id;
      if (!academiaId) throw new Error(`No se encontró la academia de ejemplo ${usuario.academia}.`);
      const claveDelUsuario = hashesDeUsuarios.get(usuario.dni);
      if (!claveDelUsuario) throw new Error('Falta el hash de un usuario de ejemplo.');
      const creados = await enAcademia(
        cliente,
        academiaId,
        (tx) =>
          tx.$queryRaw<{ id: string }[]>`
          INSERT INTO usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave, estado,
                                version_token, intentos_fallidos, creado_en, actualizado_en)
          VALUES (gen_random_uuid(), ${academiaId}::uuid, ${usuario.dni}, ${usuario.nombres}, ${usuario.apellidos},
                  ${usuario.rol}::rol_usuario, ${claveDelUsuario}, true, 'ACTIVO'::estado_usuario, 0, 0,
                  ${ahora}::timestamptz, ${ahora}::timestamptz)
          ON CONFLICT (academia_id, dni) DO NOTHING
          RETURNING id::text AS id`,
      );
      console.log(
        creados.length > 0
          ? `Usuario de ejemplo creado: ${usuario.academia}, ${usuario.rol}`
          : `El usuario de ejemplo ya existía: ${usuario.academia}, ${usuario.rol}`,
      );
    }
    // La configuración va en la transacción de su academia (RLS forzada). Solo se agrega si falta: repetir la semilla no la pisa.
    const delfines = await enPlataforma(
      cliente,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM academias WHERE nombre_corto = 'delfines'`,
    );
    const delfinesId = delfines[0]?.id;
    if (!delfinesId) throw new Error('No se encontró la academia de ejemplo delfines.');
    const telefono = await enAcademia(
      cliente,
      delfinesId,
      (tx) =>
        tx.$queryRaw<{ clave: string }[]>`
          INSERT INTO configuraciones (academia_id, clave, valor, actualizado_en)
          VALUES (${delfinesId}::uuid, 'telefono', ${JSON.stringify(TELEFONO_DE_DELFINES)}::jsonb, ${ahora}::timestamptz)
          ON CONFLICT (academia_id, clave) DO NOTHING
          RETURNING clave`,
    );
    console.log(
      telefono.length > 0
        ? 'Teléfono de ejemplo agregado a la configuración de delfines'
        : 'La configuración de ejemplo de delfines ya existía',
    );
    // Los planes y las clases también van en la transacción de su academia. Solo se agregan si faltan: repetir la semilla no duplica
    // ni pisa lo que el administrador haya cambiado (un plan se reconoce por su nombre y una clase por su nivel, día y hora).
    let planesCreados = 0;
    for (const plan of PLANES_DE_EJEMPLO) {
      const creados = await enAcademia(
        cliente,
        delfinesId,
        (tx) =>
          tx.$queryRaw<{ id: string }[]>`
          INSERT INTO planes (id, academia_id, nombre, veces_por_semana, clases_por_mes, duracion_minutos, precio, dias_permitidos,
                              franjas_permitidas, niveles_aplicables, activo, creado_en, actualizado_en)
          VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${plan.nombre}, ${plan.vecesPorSemana}::smallint,
                  ${plan.clasesPorMes}::smallint, 60, ${plan.precio}::numeric(10,2), ${[...plan.dias]}::smallint[],
                  ${FRANJAS_DE_EJEMPLO}::time(0)[], ${NIVELES_DE_EJEMPLO}::text[]::nivel_natacion[], true,
                  ${ahora}::timestamptz, ${ahora}::timestamptz)
          ON CONFLICT DO NOTHING
          RETURNING id::text AS id`,
      );
      planesCreados += creados.length;
    }
    console.log(
      planesCreados > 0
        ? `Planes de ejemplo agregados a delfines: ${planesCreados}`
        : 'Los planes de ejemplo de delfines ya existían',
    );
    const entrenadores = await enAcademia(
      cliente,
      delfinesId,
      (tx) =>
        tx.$queryRaw<{ id: string; dni: string }[]>`
          SELECT id::text AS id, dni FROM usuarios
           WHERE academia_id = ${delfinesId}::uuid AND rol = 'ENTRENADOR'::rol_usuario`,
    );
    const entrenadorPorDni = new Map(entrenadores.map((entrenador) => [entrenador.dni, entrenador.id]));
    let clasesCreadas = 0;
    for (const clase of CLASES_DE_EJEMPLO) {
      const entrenadorId = entrenadorPorDni.get(clase.dniEntrenador);
      if (!entrenadorId) throw new Error('No se encontró un entrenador de ejemplo de delfines.');
      const horaFin = `${String(Number(clase.horaInicio.slice(0, 2)) + 1).padStart(2, '0')}:00`;
      const creadas = await enAcademia(
        cliente,
        delfinesId,
        (tx) =>
          tx.$queryRaw<{ id: string }[]>`
          INSERT INTO clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, activo, creado_en,
                              actualizado_en)
          SELECT gen_random_uuid(), ${delfinesId}::uuid, ${clase.nivel}::nivel_natacion, ${clase.diaSemana}::smallint,
                 ${clase.horaInicio}::time(0), ${horaFin}::time(0), ${entrenadorId}::uuid, true,
                 ${ahora}::timestamptz, ${ahora}::timestamptz
           WHERE NOT EXISTS (SELECT 1 FROM clases
                              WHERE academia_id = ${delfinesId}::uuid AND nivel = ${clase.nivel}::nivel_natacion
                                AND dia_semana = ${clase.diaSemana}::smallint AND hora_inicio = ${clase.horaInicio}::time(0))
          ON CONFLICT DO NOTHING
          RETURNING id::text AS id`,
      );
      clasesCreadas += creadas.length;
    }
    console.log(
      clasesCreadas > 0
        ? `Clases de ejemplo agregadas a delfines: ${clasesCreadas}`
        : 'Las clases de ejemplo de delfines ya existían',
    );
    // Los cupos por hora de ejemplo (spec 038b, criterio 43): se escriben solo las horas sin fila, así repetir la semilla no pisa lo que el administrador haya cambiado o cerrado; sin auditoría.
    const cuposCreados = await enAcademia(
      cliente,
      delfinesId,
      (tx) => tx.$queryRaw<{ hora: string }[]>`
        INSERT INTO cupos_por_hora (academia_id, hora_inicio, cupo, actualizado_por, creado_en, actualizado_en)
        SELECT u.academia_id, f.hora, ${CUPO_DE_EJEMPLO}::smallint, u.id, ${ahora}::timestamptz, ${ahora}::timestamptz
          FROM usuarios u CROSS JOIN unnest(${FRANJAS_DE_EJEMPLO}::time(0)[]) AS f(hora)
         WHERE u.academia_id = ${delfinesId}::uuid AND u.dni = ${ADMINISTRADORA_DE_EJEMPLO} AND u.rol = 'ADMIN'::rol_usuario
        ON CONFLICT (academia_id, hora_inicio) DO NOTHING
        RETURNING hora_inicio::text AS hora`,
    );
    console.log(
      cuposCreados.length > 0
        ? `Cupos por hora de ejemplo agregados a delfines: ${cuposCreados.length}`
        : 'Los cupos por hora de ejemplo de delfines ya existían',
    );
    // Los clientes de ejemplo van en la transacción de su academia (RLS forzada), uno por transacción: solo se agregan si faltan.
    const hoy = hoyEnLima(ahora);
    const [anioTexto = '0', mesTexto = '0'] = hoy.split('-');
    const anio = Number(anioTexto);
    const mes = Number(mesTexto);
    const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
    const inicioDelMes = `${anioTexto}-${mesTexto}-01`;
    const finDelMes = `${anioTexto}-${mesTexto}-${String(ultimoDia).padStart(2, '0')}`;
    // El último día del mes siguiente de Lima (`Date.UTC` ya pasa de diciembre a enero): la fecha límite de la clase recuperable de ejemplo (018b, criterio 40).
    const finDelMesSiguiente = new Date(Date.UTC(anio, mes + 1, 0)).toISOString().slice(0, 10);
    // Los clientes cuelgan del plan de ejemplo (se reconoce por su nombre): si el administrador lo renombró, no se agregan.
    const planes = await enAcademia(
      cliente,
      delfinesId,
      (tx) =>
        tx.$queryRaw<{ id: string; precio: string; clases_por_mes: number }[]>`
          SELECT id::text AS id, precio::text AS precio, clases_por_mes::int AS clases_por_mes
            FROM planes WHERE academia_id = ${delfinesId}::uuid AND nombre = ${PLAN_DE_LOS_CLIENTES}`,
    );
    const plan = planes[0];
    // El monto y las clases son los que habría cotizado el formulario (005, criterio 47 b, y 039, criterio 2): el precio del plan y todas sus clases, sin literales.
    const clasesTotales = plan?.clases_por_mes ?? 0;
    const montoCalculado = plan ? totalDelCobro({ precioPlan: new Decimal(plan.precio), meses: 1 }).toFixed(2) : '0.00';
    let clientesCreados = 0;
    for (const ejemplo of plan ? CLIENTES_DE_EJEMPLO : []) {
      const hashDelToken = createHash('sha256').update(ejemplo.textoDelToken).digest('hex');
      // La reserva vigente dura hasta el fin del mes en Lima (criterio 47 d); la vencida venció una hora antes de sembrar.
      const vence = ejemplo.estado === 'VIGENTE' ? finDelMesEnLima(ahora) : new Date(ahora.getTime() - 60 * 60 * 1000);
      const creado = await enAcademia(cliente, delfinesId, async (tx) => {
        const alumnos = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, creado_en,
                               actualizado_en)
          VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${ejemplo.dni}, ${ejemplo.nombres}, ${ejemplo.apellidos},
                  ${ejemplo.fechaNacimiento}::date, '987000111', 'BASICO'::nivel_natacion, 'CLIENTE'::estado_alumno,
                  ${ahora}::timestamptz, ${ahora}::timestamptz)
          ON CONFLICT (academia_id, dni) DO NOTHING
          RETURNING id::text AS id`;
        const alumno = alumnos[0];
        if (!alumno) return false;
        await tx.$executeRaw`
          INSERT INTO fichas_medicas (alumno_id, academia_id, tipo_sangre, contacto_emergencia_nombre,
                                      contacto_emergencia_telefono, creado_en, actualizado_en)
          VALUES (${alumno.id}::uuid, ${delfinesId}::uuid, 'O_POSITIVO'::tipo_sangre, 'Contacto de ejemplo',
                  '987000222', ${ahora}::timestamptz, ${ahora}::timestamptz)`;
        if (ejemplo.apoderado) {
          await tx.$executeRaw`
            INSERT INTO apoderados (alumno_id, academia_id, nombres, apellidos, dni, telefono, parentesco, creado_en, actualizado_en)
            VALUES (${alumno.id}::uuid, ${delfinesId}::uuid, ${ejemplo.apoderado.nombres}, ${ejemplo.apoderado.apellidos},
                    ${ejemplo.apoderado.dni}, ${ejemplo.apoderado.telefono}, ${ejemplo.apoderado.parentesco}::parentesco,
                    ${ahora}::timestamptz, ${ahora}::timestamptz)`;
        }
        const solicitudes = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO solicitudes_inscripcion (id, academia_id, alumno_id, codigo, token_hash, clave_idempotencia, estado,
                                               creado_en, actualizado_en)
          VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${alumno.id}::uuid, ${ejemplo.codigo}, decode(${hashDelToken}::text, 'hex'),
                  gen_random_uuid(), 'PENDIENTE_PAGO'::estado_solicitud, ${ahora}::timestamptz, ${ahora}::timestamptz)
          RETURNING id::text AS id`;
        const solicitud = solicitudes[0];
        if (!solicitud) throw new Error('No se pudo crear una solicitud de ejemplo.');
        // El cobro de un mes y su matrícula en la misma sentencia (039b: el dinero y la solicitud están en el cobro).
        const matriculas = await tx.$queryRaw<{ id: string }[]>`
          WITH cobro AS (
            INSERT INTO cobros (id, academia_id, alumno_id, plan_id, solicitud_id, anio, mes, meses, precio_plan, monto_calculado,
                                creado_en, actualizado_en)
            VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${alumno.id}::uuid, ${plan?.id}::uuid, ${solicitud.id}::uuid, ${anio}::smallint,
                    ${mes}::smallint, 1, ${plan?.precio}::numeric(10,2), ${montoCalculado}::numeric(10,2), ${ahora}::timestamptz,
                    ${ahora}::timestamptz)
            RETURNING id)
          INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales,
                                  clases_usadas, estado, reserva_vence_en, creado_en, actualizado_en)
          SELECT gen_random_uuid(), ${delfinesId}::uuid, ${alumno.id}::uuid, ${plan?.id}::uuid, cobro.id, ${anio}::smallint, ${mes}::smallint,
                 ${inicioDelMes}::date, ${finDelMes}::date, ${clasesTotales}::smallint, 0, 'RESERVADA'::estado_matricula,
                 ${vence}::timestamptz, ${ahora}::timestamptz, ${ahora}::timestamptz
            FROM cobro
          RETURNING id::text AS id`;
        const matricula = matriculas[0];
        if (!matricula) throw new Error('No se pudo crear la matrícula de un cliente de ejemplo.');
        for (const clase of CLASES_DE_LOS_CLIENTES) {
          await tx.$executeRaw`
            INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
            SELECT ${delfinesId}::uuid, ${matricula.id}::uuid, c.dia_semana, c.hora_inicio, c.nivel
              FROM clases c
             WHERE c.academia_id = ${delfinesId}::uuid AND c.nivel = 'BASICO'::nivel_natacion AND c.dia_semana = ${clase.dia}::smallint
               AND c.hora_inicio = ${clase.hora}::time(0)`;
        }
        const otorgante = ejemplo.apoderado ? 'APODERADO' : 'TITULAR';
        for (const tipo of ['DATOS_PERSONALES', 'DESLINDE'] as const) {
          await tx.$executeRaw`
            INSERT INTO consentimientos (id, academia_id, alumno_id, solicitud_id, tipo, version, aceptado_en, otorgado_por, aceptado)
            VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${alumno.id}::uuid, ${solicitud.id}::uuid, ${tipo}::tipo_consentimiento,
                    ${VERSION_CONSENTIMIENTOS}, ${ahora}::timestamptz, ${otorgante}::otorgante_consentimiento, true)`;
        }
        return true;
      });
      if (creado) clientesCreados += 1;
      // El ajuste de ejemplo (007, criterio 57): solo a una matrícula de ejemplo que nadie tocó (sin ajuste, todavía reservada y sin cambios
      // desde que se sembró): repetir la semilla no lo duplica ni pisa un ajuste o un cambio del administrador.
      if (ejemplo.ajuste !== null) {
        await enAcademia(
          cliente,
          delfinesId,
          (tx) => tx.$executeRaw`
            UPDATE cobros c SET monto_ajustado = ${ejemplo.ajuste.monto}::numeric(10,2), motivo_ajuste = ${ejemplo.ajuste.motivo},
                                ajustado_por = u.id, ajustado_en = ${ahora}::timestamptz
              FROM matriculas m, alumnos a, usuarios u
             WHERE c.academia_id = ${delfinesId}::uuid AND m.academia_id = c.academia_id AND m.cobro_id = c.id
               AND a.academia_id = c.academia_id AND a.id = c.alumno_id AND a.dni = ${ejemplo.dni}
               AND u.academia_id = c.academia_id AND u.dni = ${ADMINISTRADORA_DE_EJEMPLO} AND u.rol = 'ADMIN'::rol_usuario
               AND m.estado = 'RESERVADA'::estado_matricula AND c.monto_ajustado IS NULL AND m.actualizado_en = m.creado_en`,
        );
      }
    }
    console.log(
      !plan
        ? 'No se agregaron clientes de ejemplo a delfines: falta el plan de ejemplo'
        : clientesCreados > 0
          ? `Clientes de ejemplo con solicitud agregados a delfines: ${clientesCreados}`
          : 'Los clientes de ejemplo de delfines ya existían',
    );
    // La alumna vigente sin entrenador de ejemplo (spec 038b, criterio 43): ficha y matrícula del mes en curso con su horario, solo si la alumna no existía.
    const alumnaCreada = plan
      ? await enAcademia(cliente, delfinesId, async (tx) => {
          const ejemplo = ALUMNA_SIN_ENTRENADOR_DE_EJEMPLO;
          const alumnos = await tx.$queryRaw<{ id: string }[]>`
            INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, creado_en, actualizado_en)
            VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${ejemplo.dni}, ${ejemplo.nombres}, ${ejemplo.apellidos}, ${ejemplo.fechaNacimiento}::date, '987000111',
                    'BASICO'::nivel_natacion, 'ALUMNO_ACTIVO'::estado_alumno, ${ahora}::timestamptz, ${ahora}::timestamptz)
            ON CONFLICT (academia_id, dni) DO NOTHING
            RETURNING id::text AS id`;
          const alumna = alumnos[0];
          if (!alumna) return false;
          await tx.$executeRaw`
            INSERT INTO fichas_medicas (alumno_id, academia_id, tipo_sangre, contacto_emergencia_nombre, contacto_emergencia_telefono, creado_en, actualizado_en)
            VALUES (${alumna.id}::uuid, ${delfinesId}::uuid, 'O_POSITIVO'::tipo_sangre, 'Contacto de ejemplo', '987000222', ${ahora}::timestamptz, ${ahora}::timestamptz)`;
          const matriculas = await tx.$queryRaw<{ id: string }[]>`
            WITH cobro AS (
              INSERT INTO cobros (id, academia_id, alumno_id, plan_id, anio, mes, meses, precio_plan, monto_calculado, creado_en, actualizado_en)
              VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${alumna.id}::uuid, ${plan.id}::uuid, ${anio}::smallint, ${mes}::smallint, 1,
                      ${plan.precio}::numeric(10,2), ${montoCalculado}::numeric(10,2), ${ahora}::timestamptz, ${ahora}::timestamptz)
              RETURNING id)
            INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas,
                                    estado, reserva_vence_en, creado_en, actualizado_en)
            SELECT gen_random_uuid(), ${delfinesId}::uuid, ${alumna.id}::uuid, ${plan.id}::uuid, cobro.id, ${anio}::smallint, ${mes}::smallint,
                   ${inicioDelMes}::date, ${finDelMes}::date, ${clasesTotales}::smallint, 0, 'VIGENTE'::estado_matricula, NULL, ${ahora}::timestamptz,
                   ${ahora}::timestamptz
              FROM cobro
            RETURNING id::text AS id`;
          const matricula = matriculas[0];
          if (!matricula) throw new Error('No se pudo crear la matrícula de la alumna de ejemplo sin entrenador.');
          await tx.$executeRaw`
            INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
            SELECT ${delfinesId}::uuid, ${matricula.id}::uuid, dia, ${HORA_SIN_ENTRENADOR_DE_EJEMPLO}::time(0), 'BASICO'::nivel_natacion
              FROM unnest(${CLASES_DE_LOS_CLIENTES.map((clase) => clase.dia)}::smallint[]) AS dia`;
          return true;
        })
      : false;
    console.log(
      !plan
        ? 'No se agregó la alumna de ejemplo sin entrenador a delfines: falta el plan de ejemplo'
        : alumnaCreada
          ? 'Alumna de ejemplo sin entrenador asignado agregada a delfines'
          : 'La alumna de ejemplo sin entrenador asignado de delfines ya existía',
    );
    // Los alumnos con meses pagados por delante (spec 039c, criterio 53): ficha, cobro y una matrícula por mes, solo si el alumno no existía.
    let conMesesCreados = 0;
    for (const ejemplo of plan ? ALUMNOS_CON_MESES_DE_EJEMPLO : []) {
      const meses = Array.from({ length: ejemplo.meses }, (_, i) => {
        const indice = anio * 12 + (mes - 1) + ejemplo.desde + i;
        return { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
      });
      const creado = await enAcademia(cliente, delfinesId, async (tx) => {
        const alumnos = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, creado_en, actualizado_en)
          VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${ejemplo.dni}, ${ejemplo.nombres}, ${ejemplo.apellidos}, ${ejemplo.fechaNacimiento}::date, '987000111',
                  'BASICO'::nivel_natacion, 'ALUMNO_ACTIVO'::estado_alumno, ${ahora}::timestamptz, ${ahora}::timestamptz)
          ON CONFLICT (academia_id, dni) DO NOTHING
          RETURNING id::text AS id`;
        const alumno = alumnos[0];
        if (!alumno) return false;
        await tx.$executeRaw`
          INSERT INTO fichas_medicas (alumno_id, academia_id, tipo_sangre, contacto_emergencia_nombre, contacto_emergencia_telefono, creado_en, actualizado_en)
          VALUES (${alumno.id}::uuid, ${delfinesId}::uuid, 'O_POSITIVO'::tipo_sangre, 'Contacto de ejemplo', '987000222', ${ahora}::timestamptz, ${ahora}::timestamptz)`;
        const primero = meses[0]!;
        const total = totalDelCobro({ precioPlan: new Decimal(plan!.precio), meses: ejemplo.meses }).toFixed(2);
        const cobros = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO cobros (id, academia_id, alumno_id, plan_id, anio, mes, meses, precio_plan, monto_calculado, creado_en, actualizado_en)
          VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${alumno.id}::uuid, ${plan!.id}::uuid, ${primero.anio}::smallint, ${primero.mes}::smallint, ${ejemplo.meses}::smallint,
                  ${plan!.precio}::numeric(10,2), ${total}::numeric(10,2), ${ahora}::timestamptz, ${ahora}::timestamptz)
          RETURNING id::text AS id`;
        const cobro = cobros[0];
        if (!cobro) throw new Error('No se pudo crear el cobro de un alumno de ejemplo con meses pagados.');
        for (const delMes of meses) {
          const texto = `${String(delMes.anio).padStart(4, '0')}-${String(delMes.mes).padStart(2, '0')}`;
          // El mes en curso empieza hoy y los demás, el día 1.
          const inicio = delMes.anio === anio && delMes.mes === mes ? hoy : `${texto}-01`;
          const fin = new Date(Date.UTC(delMes.anio, delMes.mes, 0)).toISOString().slice(0, 10);
          const matriculas = await tx.$queryRaw<{ id: string }[]>`
            INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas, estado,
                                    reserva_vence_en, creado_en, actualizado_en)
            VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${alumno.id}::uuid, ${plan!.id}::uuid, ${cobro.id}::uuid, ${delMes.anio}::smallint, ${delMes.mes}::smallint,
                    ${inicio}::date, ${fin}::date, ${clasesTotales}::smallint, 0, 'VIGENTE'::estado_matricula, NULL, ${ahora}::timestamptz, ${ahora}::timestamptz)
            RETURNING id::text AS id`;
          const matricula = matriculas[0];
          if (!matricula) throw new Error('No se pudo crear una matrícula de un alumno de ejemplo con meses pagados.');
          for (const clase of CLASES_DE_LOS_CLIENTES) {
            await tx.$executeRaw`
              INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
              VALUES (${delfinesId}::uuid, ${matricula.id}::uuid, ${clase.dia}::smallint, ${clase.hora}::time(0), 'BASICO'::nivel_natacion)`;
          }
        }
        return true;
      });
      if (creado) conMesesCreados += 1;
    }
    console.log(
      !plan
        ? 'No se agregaron alumnos con meses pagados a delfines: falta el plan de ejemplo'
        : conMesesCreados > 0
          ? `Alumnos de ejemplo con meses pagados por delante agregados a delfines: ${conMesesCreados}`
          : 'Los alumnos de ejemplo con meses pagados por delante de delfines ya existían',
    );
    // La alumna de «Clases por completar» (045b, criterio 34): sus dos matrículas en una sola transacción, solo si no existía.
    const porCompletarCreada = plan
      ? await enAcademia(cliente, delfinesId, async (tx) => {
          const alumnos = await tx.$queryRaw<{ id: string }[]>`
            INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, creado_en, actualizado_en)
            VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${POR_COMPLETAR_DE_EJEMPLO.dni}, ${POR_COMPLETAR_DE_EJEMPLO.nombres}, ${POR_COMPLETAR_DE_EJEMPLO.apellidos},
                    ${POR_COMPLETAR_DE_EJEMPLO.fechaNacimiento}::date, '987000111', 'BASICO'::nivel_natacion, 'ALUMNO_ACTIVO'::estado_alumno,
                    ${ahora}::timestamptz, ${ahora}::timestamptz)
            ON CONFLICT (academia_id, dni) DO NOTHING
            RETURNING id::text AS id`;
          const alumna = alumnos[0];
          if (!alumna) return false;
          await tx.$executeRaw`
            INSERT INTO fichas_medicas (alumno_id, academia_id, tipo_sangre, contacto_emergencia_nombre, contacto_emergencia_telefono, creado_en, actualizado_en)
            VALUES (${alumna.id}::uuid, ${delfinesId}::uuid, 'O_POSITIVO'::tipo_sangre, 'Contacto de ejemplo', '987000222', ${ahora}::timestamptz, ${ahora}::timestamptz)`;
          const total = totalDelCobro({ precioPlan: new Decimal(plan.precio), meses: 1 }).toFixed(2);
          const anterior = mes === 1 ? { anio: anio - 1, mes: 12 } : { anio, mes: mes - 1 };
          const delMesPasado = {
            ...anterior,
            usadas: Math.max(0, clasesTotales - POR_COMPLETAR_DE_EJEMPLO.noUsadas),
            dias: CLASES_DE_LOS_CLIENTES.map((clase): number => clase.dia),
            cerrada: true,
          };
          const delMesEnCurso = {
            anio,
            mes,
            usadas: 0,
            dias: [...POR_COMPLETAR_DE_EJEMPLO.diasDelHorario] as number[],
            cerrada: false,
          };
          for (const delMes of [delMesPasado, delMesEnCurso]) {
            const texto = `${String(delMes.anio).padStart(4, '0')}-${String(delMes.mes).padStart(2, '0')}`;
            const fin = new Date(Date.UTC(delMes.anio, delMes.mes, 0)).toISOString().slice(0, 10);
            const matriculas = await tx.$queryRaw<{ id: string }[]>`
              WITH cobro AS (
                INSERT INTO cobros (id, academia_id, alumno_id, plan_id, anio, mes, meses, precio_plan, monto_calculado, creado_en, actualizado_en)
                VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${alumna.id}::uuid, ${plan.id}::uuid, ${delMes.anio}::smallint, ${delMes.mes}::smallint, 1,
                        ${plan.precio}::numeric(10,2), ${total}::numeric(10,2), ${ahora}::timestamptz, ${ahora}::timestamptz)
                RETURNING id)
              INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas,
                                      estado, reserva_vence_en, creado_en, actualizado_en)
              SELECT gen_random_uuid(), ${delfinesId}::uuid, ${alumna.id}::uuid, ${plan.id}::uuid, cobro.id, ${delMes.anio}::smallint, ${delMes.mes}::smallint,
                     ${`${texto}-01`}::date, ${fin}::date, ${clasesTotales}::smallint, ${delMes.usadas}::smallint, 'VIGENTE'::estado_matricula, NULL,
                     ${ahora}::timestamptz, ${ahora}::timestamptz
                FROM cobro
              RETURNING id::text AS id`;
            const matricula = matriculas[0];
            if (!matricula) throw new Error('No se pudo crear una matrícula de la alumna de «Clases por completar».');
            // El horario se escribe con la matrícula abierta; la del mes anterior se finaliza después.
            await tx.$executeRaw`
              INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
              SELECT ${delfinesId}::uuid, ${matricula.id}::uuid, dia, ${CLASES_DE_LOS_CLIENTES[0].hora}::time(0), 'BASICO'::nivel_natacion
                FROM unnest(${delMes.dias}::smallint[]) AS dia`;
            if (delMes.cerrada) {
              await tx.$executeRaw`
                UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = ${delfinesId}::uuid AND id = ${matricula.id}::uuid`;
            }
          }
          return true;
        })
      : false;
    console.log(
      !plan
        ? 'No se agregó la alumna de ejemplo de «Clases por completar» a delfines: falta el plan de ejemplo'
        : porCompletarCreada
          ? 'Alumna de ejemplo de «Clases por completar» agregada a delfines'
          : 'La alumna de ejemplo de «Clases por completar» de delfines ya existía',
    );
    // Los datos de pago de ejemplo (007b, criterio 57): solo si la academia no tiene ninguno.
    const datosDePago = await enAcademia(
      cliente,
      delfinesId,
      (tx) =>
        tx.$queryRaw<{ clave: string }[]>`
          INSERT INTO configuraciones (academia_id, clave, valor, actualizado_en)
          SELECT ${delfinesId}::uuid, d.clave, to_jsonb(d.valor::text), ${ahora}::timestamptz
            FROM unnest(${DATOS_DE_PAGO_DE_EJEMPLO.map((dato) => dato.clave)}::text[], ${DATOS_DE_PAGO_DE_EJEMPLO.map((dato) => dato.valor)}::text[])
                 AS d(clave, valor)
           WHERE NOT EXISTS (SELECT 1 FROM configuraciones
                              WHERE academia_id = ${delfinesId}::uuid AND clave = ANY(${DATOS_DE_PAGO_DE_EJEMPLO.map((dato) => dato.clave)}::text[]))
          ON CONFLICT (academia_id, clave) DO NOTHING
          RETURNING clave`,
    );
    console.log(
      datosDePago.length > 0
        ? 'Datos de pago de ejemplo agregados a la configuración de delfines'
        : 'Los datos de pago de ejemplo de delfines ya existían (o se cambiaron)',
    );
    // El QR de Yape de ejemplo (037b): el archivo se guarda antes de la fila y solo si la academia no tiene fila de QR.
    const conQr = await enAcademia(
      cliente,
      delfinesId,
      (tx) =>
        tx.$queryRaw<{ academia_id: string }[]>`
          SELECT academia_id::text AS academia_id FROM qrs_yape_academia WHERE academia_id = ${delfinesId}::uuid`,
    );
    if (conQr.length === 0) {
      const almacen = resolverAlmacenDirectorio(leerVariable(process.env, 'ALMACEN_DIRECTORIO'), {
        raiz: path.resolve(__dirname, '..', '..'),
        ruta: path,
      });
      if ('problema' in almacen) throw new Error(almacen.problema);
      const qr = await imagenDelQrDeEjemplo();
      const claveDelQr = `academias/${delfinesId}/qr-yape/qr-yape-${QR_DE_EJEMPLO.version}.png`;
      await new AlmacenArchivosDisco(almacen.directorio).guardar(delfinesId, claveDelQr, qr.png, 'image/png');
      await enAcademia(
        cliente,
        delfinesId,
        (tx) => tx.$executeRaw`
          INSERT INTO qrs_yape_academia (academia_id, clave, version, ancho, alto, bytes, sha256, actualizado_en)
          VALUES (${delfinesId}::uuid, ${claveDelQr}, ${QR_DE_EJEMPLO.version}::uuid, ${qr.ancho}, ${qr.alto}, ${qr.png.length},
                  ${createHash('sha256').update(qr.png).digest('hex')}, ${ahora}::timestamptz)
          ON CONFLICT (academia_id) DO NOTHING`,
      );
      console.log('QR de Yape de ejemplo agregado a delfines');
    } else {
      console.log('El QR de Yape de ejemplo de delfines ya existía (o se cambió)');
    }
    // El Yape pendiente de verificación de ejemplo (007b, criterio 57): a la matrícula del cliente de ejemplo que nadie tocó y que todavía no
    // tiene pagos. El archivo se guarda antes de la fila (una fila nunca apunta a un archivo que no existe) y la fila, solo si no existe.
    const destinoDelYape = plan
      ? await enAcademia(
          cliente,
          delfinesId,
          (tx) =>
            tx.$queryRaw<{ cobro_id: string; alumno_id: string }[]>`
              SELECT m.cobro_id::text AS cobro_id, m.alumno_id::text AS alumno_id
                FROM matriculas m
                JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
               WHERE m.academia_id = ${delfinesId}::uuid AND a.dni = ${YAPE_DE_EJEMPLO.dniDelCliente}
                 AND m.estado = 'RESERVADA'::estado_matricula AND m.actualizado_en = m.creado_en
                 AND NOT EXISTS (SELECT 1 FROM pagos p WHERE p.academia_id = m.academia_id AND p.cobro_id = m.cobro_id)`,
        )
      : [];
    const yape = destinoDelYape[0];
    if (yape) {
      const almacen = resolverAlmacenDirectorio(leerVariable(process.env, 'ALMACEN_DIRECTORIO'), {
        raiz: path.resolve(__dirname, '..', '..'),
        ruta: path,
      });
      if ('problema' in almacen) throw new Error(almacen.problema);
      const claveDelArchivo = `academias/${delfinesId}/pagos/${YAPE_DE_EJEMPLO.pagoId}/comprobante-${YAPE_DE_EJEMPLO.archivoId}.jpg`;
      await new AlmacenArchivosDisco(almacen.directorio).guardar(
        delfinesId,
        claveDelArchivo,
        await imagenDeEjemploDelComprobante(),
        'image/jpeg',
      );
      const creado = await enAcademia(cliente, delfinesId, async (tx) => {
        const pagos = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO pagos (id, academia_id, alumno_id, cobro_id, concepto, metodo, estado, monto, numero_operacion,
                             numero_operacion_normalizado, fecha_operacion, comprobante_clave, registrado_en, clave_idempotencia, creado_en,
                             actualizado_en)
          VALUES (${YAPE_DE_EJEMPLO.pagoId}::uuid, ${delfinesId}::uuid, ${yape.alumno_id}::uuid, ${yape.cobro_id}::uuid,
                  'INSCRIPCION'::concepto_movimiento_caja, 'YAPE'::metodo_pago, 'PENDIENTE_VERIFICACION'::estado_pago, ${montoCalculado}::numeric,
                  ${YAPE_DE_EJEMPLO.numeroDeOperacion}, ${YAPE_DE_EJEMPLO.numeroNormalizado}, ${hoy}::date, ${claveDelArchivo},
                  ${ahora}::timestamptz, ${YAPE_DE_EJEMPLO.claveDeIdempotencia}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)
          ON CONFLICT DO NOTHING
          RETURNING id::text AS id`;
        if (pagos.length === 0) return false;
        // Con un comprobante en revisión la matrícula sigue reservada y sin vencimiento (RN-28).
        await tx.$executeRaw`
          UPDATE matriculas SET reserva_vence_en = NULL, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${delfinesId}::uuid AND cobro_id = ${yape.cobro_id}::uuid`;
        return true;
      });
      console.log(
        creado
          ? 'Yape pendiente de verificación de ejemplo agregado a delfines'
          : 'El Yape pendiente de ejemplo de delfines ya existía',
      );
    } else {
      console.log('No se agregó el Yape pendiente de ejemplo a delfines: ya existía o el cliente de ejemplo cambió');
    }
    // La caja de ejemplo (criterio 45): se abre, se registra su egreso, se cierra y recién entonces queda cerrada (el trigger de la base no
    // deja insertar movimientos en una caja cerrada). Si la fecha, la clave o una caja abierta chocan, no se agrega nada.
    const secretarias = await enAcademia(
      cliente,
      delfinesId,
      (tx) =>
        tx.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM usuarios
           WHERE academia_id = ${delfinesId}::uuid AND dni = ${CAJA_DE_EJEMPLO.dniSecretaria} AND rol = 'SECRETARIA'::rol_usuario`,
    );
    const secretariaId = secretarias[0]?.id;
    const cajaSembrada = secretariaId
      ? await enAcademia(cliente, delfinesId, async (tx) => {
          const ejemplo = CAJA_DE_EJEMPLO;
          const cajas = await tx.$queryRaw<{ id: string }[]>`
            INSERT INTO cajas (id, academia_id, fecha, estado, monto_inicial, abierta_por, abierta_en, clave_idempotencia, creado_en,
                               actualizado_en)
            VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${ejemplo.fecha}::date, 'ABIERTA'::estado_caja, ${ejemplo.montoInicial}::numeric,
                    ${secretariaId}::uuid, ${ejemplo.abiertaEn}::timestamptz, ${ejemplo.claveDeLaCaja}::uuid, ${ahora}::timestamptz,
                    ${ahora}::timestamptz)
            ON CONFLICT DO NOTHING
            RETURNING id::text AS id`;
          const caja = cajas[0];
          if (!caja) return false;
          await tx.$executeRaw`
            INSERT INTO movimientos_caja (id, academia_id, caja_id, numero, tipo, concepto, metodo, monto, descripcion, comprobante,
                                          registrado_por, registrado_en, clave_idempotencia)
            VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${caja.id}::uuid, 1, 'EGRESO'::tipo_movimiento_caja,
                    'EGRESO_MENOR'::concepto_movimiento_caja, 'EFECTIVO'::metodo_pago, ${ejemplo.egreso.monto}::numeric,
                    ${ejemplo.egreso.descripcion}, ${ejemplo.egreso.comprobante}, ${secretariaId}::uuid,
                    ${ejemplo.egreso.registradoEn}::timestamptz, ${ejemplo.claveDelEgreso}::uuid)`;
          // Las cuentas del cierre son las del dominio (la misma función que la API), no literales.
          const resumen = calcularResumen({
            montoInicial: new Decimal(ejemplo.montoInicial),
            movimientos: [{ tipo: 'EGRESO', metodo: 'EFECTIVO', monto: new Decimal(ejemplo.egreso.monto) }],
          });
          const montoDeclarado = new Decimal(sumarDesglose(ejemplo.desglose));
          const { diferencia } = calcularDiferencia(montoDeclarado, resumen.esperado.efectivo);
          const d = ejemplo.desglose;
          await tx.$executeRaw`
            INSERT INTO cierres_caja (id, academia_id, caja_id, numero, movimientos_hasta, monto_inicial, ingresos_efectivo, ingresos_yape,
                                      ingresos_transferencia, egresos_efectivo, esperado_efectivo, monto_declarado, diferencia, observacion,
                                      tardio, cerrado_por, cerrado_en, clave_idempotencia, creado_en, moneda_010, moneda_020, moneda_050,
                                      moneda_1, moneda_2, moneda_5, billete_10, billete_20, billete_50, billete_100, billete_200,
                                      declarado_yape, declarado_transferencia, diferencia_yape, diferencia_transferencia, recibido_por)
            VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${caja.id}::uuid, 1, 1, ${aTextoMonto(ejemplo.montoInicial)}::numeric,
                    ${aTextoMonto(resumen.ingresos.efectivo)}::numeric, ${aTextoMonto(resumen.ingresos.yape)}::numeric,
                    ${aTextoMonto(resumen.ingresos.transferencia)}::numeric, ${aTextoMonto(resumen.egresos.efectivo)}::numeric,
                    ${aTextoMonto(resumen.esperado.efectivo)}::numeric, ${aTextoMonto(montoDeclarado)}::numeric,
                    ${aTextoMonto(diferencia)}::numeric, ${ejemplo.observacion}, false, ${secretariaId}::uuid,
                    ${ejemplo.cerradoEn}::timestamptz, ${ejemplo.claveDelCierre}::uuid, ${ejemplo.cerradoEn}::timestamptz,
                    ${d.moneda010}::smallint, ${d.moneda020}::smallint, ${d.moneda050}::smallint, ${d.moneda1}::smallint, ${d.moneda2}::smallint,
                    ${d.moneda5}::smallint, ${d.billete10}::smallint, ${d.billete20}::smallint, ${d.billete50}::smallint,
                    ${d.billete100}::smallint, ${d.billete200}::smallint, ${aTextoMonto(resumen.ingresos.yape)}::numeric,
                    ${aTextoMonto(resumen.ingresos.transferencia)}::numeric, 0, 0, ${ejemplo.recibidoPor})`;
          await tx.$executeRaw`
            UPDATE cajas SET estado = 'CERRADA'::estado_caja, actualizado_en = ${ejemplo.cerradoEn}::timestamptz
             WHERE academia_id = ${delfinesId}::uuid AND id = ${caja.id}::uuid`;
          return true;
        })
      : false;
    console.log(
      !secretariaId
        ? 'No se agregó la caja de ejemplo a delfines: falta la secretaria de ejemplo'
        : cajaSembrada
          ? 'Caja de ejemplo cerrada agregada a delfines'
          : 'La caja de ejemplo de delfines ya existía (o hay una caja abierta que impide agregarla)',
    );
    // La caja del administrador de ejemplo (spec 030, criterio 38): se abre hoy, se registra su ajuste (que corrige la caja cerrada de la secretaria), se cierra y
    // recién entonces queda cerrada. Se agrega solo si la caja de la secretaria existe (es la que el ajuste corrige) y nada choca (clave fija, una abierta por persona).
    const ejemploDelAdministrador = CAJA_DEL_ADMINISTRADOR_DE_EJEMPLO;
    const administradoresDeLaCaja = await enAcademia(
      cliente,
      delfinesId,
      (tx) =>
        tx.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM usuarios
           WHERE academia_id = ${delfinesId}::uuid AND dni = ${ejemploDelAdministrador.dniAdministradora} AND rol = 'ADMIN'::rol_usuario`,
    );
    const administradorDeLaCajaId = administradoresDeLaCaja[0]?.id;
    const cajaDeLaSecretariaId = secretariaId
      ? (
          await enAcademia(
            cliente,
            delfinesId,
            (tx) =>
              tx.$queryRaw<{ id: string }[]>`
                SELECT id::text AS id FROM cajas
                 WHERE academia_id = ${delfinesId}::uuid AND clave_idempotencia = ${CAJA_DE_EJEMPLO.claveDeLaCaja}::uuid
                   AND estado = 'CERRADA'::estado_caja`,
          )
        )[0]?.id
      : undefined;
    const cajaDelAdministradorSembrada =
      administradorDeLaCajaId && cajaDeLaSecretariaId
        ? await enAcademia(cliente, delfinesId, async (tx) => {
            const cajas = await tx.$queryRaw<{ id: string }[]>`
              INSERT INTO cajas (id, academia_id, fecha, estado, monto_inicial, abierta_por, abierta_en, clave_idempotencia, creado_en, actualizado_en)
              VALUES (gen_random_uuid(), ${delfinesId}::uuid, (${ahora}::timestamptz AT TIME ZONE 'America/Lima')::date, 'ABIERTA'::estado_caja,
                      ${ejemploDelAdministrador.montoInicial}::numeric, ${administradorDeLaCajaId}::uuid, ${ahora}::timestamptz,
                      ${ejemploDelAdministrador.claveDeLaCaja}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)
              ON CONFLICT DO NOTHING
              RETURNING id::text AS id`;
            const caja = cajas[0];
            if (!caja) return false;
            await tx.$executeRaw`
              INSERT INTO movimientos_caja (id, academia_id, caja_id, numero, tipo, concepto, metodo, monto, descripcion, registrado_por, registrado_en,
                                            clave_idempotencia, caja_corregida_id)
              VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${caja.id}::uuid, 1, 'INGRESO'::tipo_movimiento_caja, 'AJUSTE'::concepto_movimiento_caja,
                      'EFECTIVO'::metodo_pago, ${ejemploDelAdministrador.ajuste.monto}::numeric, ${ejemploDelAdministrador.ajuste.motivo},
                      ${administradorDeLaCajaId}::uuid, ${ahora}::timestamptz, ${ejemploDelAdministrador.claveDelAjuste}::uuid,
                      ${cajaDeLaSecretariaId}::uuid)`;
            // La renovación con rebaja de ejemplo (039, criterio 14), cobrada en esta caja: el ajuste en el cobro, su movimiento y su pago (el trigger de la base exige los dos).
            const renovaciones = await tx.$queryRaw<{ id: string; alumno_id: string }[]>`
              SELECT c.id::text AS id, c.alumno_id::text AS alumno_id
                FROM cobros c
                JOIN matriculas m ON m.academia_id = c.academia_id AND m.cobro_id = c.id
                JOIN alumnos a ON a.academia_id = c.academia_id AND a.id = c.alumno_id
               WHERE c.academia_id = ${delfinesId}::uuid AND a.dni = ${ALUMNA_SIN_ENTRENADOR_DE_EJEMPLO.dni} AND c.solicitud_id IS NULL
                 AND m.estado = 'VIGENTE'::estado_matricula AND c.monto_ajustado IS NULL
                 AND m.anio = ${anio}::smallint AND m.mes = ${mes}::smallint
                 AND NOT EXISTS (SELECT 1 FROM pagos p WHERE p.academia_id = c.academia_id AND p.cobro_id = c.id)
               ORDER BY c.creado_en, c.id LIMIT 1`;
            const renovacion = renovaciones[0];
            const montoConRebaja = renovacion ? new Decimal(RENOVACION_CON_REBAJA_DE_EJEMPLO.monto) : null;
            if (renovacion && montoConRebaja) {
              const pagoId = randomUUID();
              const monto = aTextoMonto(montoConRebaja);
              await tx.$executeRaw`
                UPDATE cobros SET monto_ajustado = ${monto}::numeric(10,2), motivo_ajuste = ${RENOVACION_CON_REBAJA_DE_EJEMPLO.motivo},
                                      ajustado_por = ${administradorDeLaCajaId}::uuid, ajustado_en = ${ahora}::timestamptz
                 WHERE academia_id = ${delfinesId}::uuid AND id = ${renovacion.id}::uuid`;
              await tx.$executeRaw`
                INSERT INTO movimientos_caja (id, academia_id, caja_id, numero, tipo, concepto, metodo, monto, alumno_id, pago_id, registrado_por, registrado_en)
                VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${caja.id}::uuid, 2, 'INGRESO'::tipo_movimiento_caja,
                        'MENSUALIDAD'::concepto_movimiento_caja, 'EFECTIVO'::metodo_pago, ${monto}::numeric, ${renovacion.alumno_id}::uuid,
                        ${pagoId}::uuid, ${administradorDeLaCajaId}::uuid, ${ahora}::timestamptz)`;
              await tx.$executeRaw`
                INSERT INTO pagos (id, academia_id, alumno_id, cobro_id, concepto, metodo, estado, monto, registrado_por, verificado_por,
                                   registrado_en, verificado_en, numero_ticket, clave_idempotencia, creado_en, actualizado_en)
                SELECT ${pagoId}::uuid, ${delfinesId}::uuid, ${renovacion.alumno_id}::uuid, ${renovacion.id}::uuid, 'MENSUALIDAD'::concepto_movimiento_caja,
                       'EFECTIVO'::metodo_pago, 'CONFIRMADO'::estado_pago, ${monto}::numeric, ${administradorDeLaCajaId}::uuid, ${administradorDeLaCajaId}::uuid,
                       ${ahora}::timestamptz, ${ahora}::timestamptz,
                       (SELECT coalesce(max(numero_ticket), 0) + 1 FROM pagos WHERE academia_id = ${delfinesId}::uuid),
                       ${RENOVACION_CON_REBAJA_DE_EJEMPLO.claveDelPago}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz`;
            }
            // Las cuentas del cierre son las del dominio (la misma función que la API), no literales.
            const resumen = calcularResumen({
              montoInicial: new Decimal(ejemploDelAdministrador.montoInicial),
              movimientos: [
                { tipo: 'INGRESO', metodo: 'EFECTIVO', monto: new Decimal(ejemploDelAdministrador.ajuste.monto) },
                ...(montoConRebaja
                  ? [{ tipo: 'INGRESO' as const, metodo: 'EFECTIVO' as const, monto: montoConRebaja }]
                  : []),
              ],
            });
            const d = montoConRebaja ? ejemploDelAdministrador.desgloseConRenovacion : ejemploDelAdministrador.desglose;
            const declarado = new Decimal(sumarDesglose(d));
            const { diferencia } = calcularDiferencia(declarado, resumen.esperado.efectivo);
            await tx.$executeRaw`
              INSERT INTO cierres_caja (id, academia_id, caja_id, numero, movimientos_hasta, monto_inicial, ingresos_efectivo, ingresos_yape,
                                        ingresos_transferencia, egresos_efectivo, esperado_efectivo, monto_declarado, diferencia, observacion,
                                        tardio, cerrado_por, cerrado_en, clave_idempotencia, creado_en, moneda_010, moneda_020, moneda_050,
                                        moneda_1, moneda_2, moneda_5, billete_10, billete_20, billete_50, billete_100, billete_200,
                                        declarado_yape, declarado_transferencia, diferencia_yape, diferencia_transferencia, recibido_por)
              VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${caja.id}::uuid, 1, ${montoConRebaja ? 2 : 1}::int, ${aTextoMonto(ejemploDelAdministrador.montoInicial)}::numeric,
                      ${aTextoMonto(resumen.ingresos.efectivo)}::numeric, ${aTextoMonto(resumen.ingresos.yape)}::numeric,
                      ${aTextoMonto(resumen.ingresos.transferencia)}::numeric, ${aTextoMonto(resumen.egresos.efectivo)}::numeric,
                      ${aTextoMonto(resumen.esperado.efectivo)}::numeric, ${aTextoMonto(declarado)}::numeric, ${aTextoMonto(diferencia)}::numeric,
                      NULL, false, ${administradorDeLaCajaId}::uuid, ${ahora}::timestamptz, ${ejemploDelAdministrador.claveDelCierre}::uuid,
                      ${ahora}::timestamptz, ${d.moneda010}::smallint, ${d.moneda020}::smallint, ${d.moneda050}::smallint, ${d.moneda1}::smallint,
                      ${d.moneda2}::smallint, ${d.moneda5}::smallint, ${d.billete10}::smallint, ${d.billete20}::smallint,
                      ${d.billete50}::smallint, ${d.billete100}::smallint, ${d.billete200}::smallint,
                      ${aTextoMonto(resumen.ingresos.yape)}::numeric, ${aTextoMonto(resumen.ingresos.transferencia)}::numeric, 0, 0,
                      ${ejemploDelAdministrador.recibidoPor})`;
            await tx.$executeRaw`
              UPDATE cajas SET estado = 'CERRADA'::estado_caja, actualizado_en = ${ahora}::timestamptz
               WHERE academia_id = ${delfinesId}::uuid AND id = ${caja.id}::uuid`;
            return true;
          })
        : false;
    console.log(
      !administradorDeLaCajaId || !cajaDeLaSecretariaId
        ? 'No se agregó la caja del administrador de ejemplo a delfines: falta la administradora o la caja de la secretaria'
        : cajaDelAdministradorSembrada
          ? 'Caja cerrada con un ajuste de ejemplo agregada a delfines'
          : 'La caja del administrador de ejemplo de delfines ya existía (o la administradora tiene una caja abierta que impide agregarla)',
    );
    // La administradora de ejemplo, que crea las clases particulares, los cierres y las recuperaciones de ejemplo.
    const administradores = await enAcademia(
      cliente,
      delfinesId,
      (tx) =>
        tx.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM usuarios
           WHERE academia_id = ${delfinesId}::uuid AND dni = ${ADMINISTRADORA_DE_EJEMPLO} AND rol = 'ADMIN'::rol_usuario`,
    );
    const administradorId = administradores[0]?.id;
    // Las clases particulares de ejemplo (spec 016, criterio 41): una persona y un entrenador de ejemplo, claves fijas, `ON CONFLICT DO NOTHING`; sin auditoría.
    const entrenadoresDeLasClases = await enAcademia(
      cliente,
      delfinesId,
      (tx) =>
        tx.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM usuarios
           WHERE academia_id = ${delfinesId}::uuid AND dni = ${ENTRENADOR_DE_LAS_CLASES_PARTICULARES} AND rol = 'ENTRENADOR'::rol_usuario`,
    );
    const entrenadorDeLasClasesId = entrenadoresDeLasClases[0]?.id;
    let clasesParticularesCreadas = 0;
    for (const ejemplo of administradorId && entrenadorDeLasClasesId ? CLASES_PARTICULARES_DE_EJEMPLO : []) {
      const creadas = await enAcademia(cliente, delfinesId, async (tx) => {
        const personas = await tx.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM alumnos WHERE academia_id = ${delfinesId}::uuid AND dni = ${ejemplo.dni}`;
        const persona = personas[0];
        if (!persona) return [];
        return tx.$queryRaw<{ id: string }[]>`
          INSERT INTO clases_particulares (id, academia_id, alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, creado_por, creado_en,
                                           autorizada_por, autorizada_en, clave_idempotencia, actualizado_en)
          VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${persona.id}::uuid, ${entrenadorDeLasClasesId}::uuid, ${ejemplo.fecha}::date,
                  ${ejemplo.horaInicio}::time(0), ${ejemplo.duracionMinutos}::smallint, ${ejemplo.precio}::numeric(10,2),
                  ${ejemplo.estado}::estado_clase_particular, ${administradorId}::uuid, ${ahora}::timestamptz,
                  ${ejemplo.estado === 'AUTORIZADA' ? administradorId : null}::uuid, ${ejemplo.estado === 'AUTORIZADA' ? ahora : null}::timestamptz,
                  ${ejemplo.claveIdempotencia}::uuid, ${ahora}::timestamptz)
          ON CONFLICT (academia_id, clave_idempotencia) DO NOTHING
          RETURNING id::text AS id`;
      });
      clasesParticularesCreadas += creadas.length;
    }
    console.log(
      !administradorId || !entrenadorDeLasClasesId
        ? 'No se agregaron clases particulares de ejemplo a delfines: falta la administradora o el entrenador de ejemplo'
        : clasesParticularesCreadas > 0
          ? `Clases particulares de ejemplo agregadas a delfines: ${clasesParticularesCreadas}`
          : 'Las clases particulares de ejemplo de delfines ya existían',
    );
    // Los cierres de ejemplo (spec 017a, criterio 21): clave fija; `WHERE NOT EXISTS` porque el trigger de superposición corre antes de `ON CONFLICT`; sin auditoría.
    let cierresCreados = 0;
    for (const ejemplo of administradorId ? CIERRES_DE_EJEMPLO : []) {
      const creados = await enAcademia(
        cliente,
        delfinesId,
        (tx) => tx.$queryRaw<{ id: string }[]>`
          INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, detalle, estado, registrado_por, registrado_en,
                               clave_idempotencia, actualizado_en)
          SELECT gen_random_uuid(), ${delfinesId}::uuid, ${ejemplo.fecha}::date, true, NULL, NULL, ${ejemplo.motivo}::motivo_cierre, ${ejemplo.detalle},
                 'VIGENTE'::estado_cierre, ${administradorId}::uuid, ${ahora}::timestamptz, ${ejemplo.claveIdempotencia}::uuid, ${ahora}::timestamptz
           WHERE NOT EXISTS (SELECT 1 FROM cierres WHERE academia_id = ${delfinesId}::uuid AND clave_idempotencia = ${ejemplo.claveIdempotencia}::uuid)
             AND NOT EXISTS (SELECT 1 FROM cierres WHERE academia_id = ${delfinesId}::uuid AND fecha = ${ejemplo.fecha}::date AND estado = 'VIGENTE'::estado_cierre)
          ON CONFLICT (academia_id, clave_idempotencia) DO NOTHING
          RETURNING id::text AS id`,
      );
      cierresCreados += creados.length;
    }
    console.log(
      !administradorId
        ? 'No se agregaron cierres de ejemplo a delfines: falta la administradora de ejemplo'
        : cierresCreados > 0
          ? `Cierres de ejemplo agregados a delfines: ${cierresCreados}`
          : 'Los cierres de ejemplo de delfines ya existían',
    );
    // Las recuperaciones de ejemplo (spec 017b, criterio 38): `WHERE NOT EXISTS` (el trigger de coherencia corre antes de cualquier `ON CONFLICT`); sin auditoría.
    let recuperacionesCreadas = 0;
    for (const ejemplo of administradorId ? RECUPERACIONES_DE_EJEMPLO : []) {
      const creadas = await enAcademia(
        cliente,
        delfinesId,
        (tx) => tx.$queryRaw<{ id: string }[]>`
          INSERT INTO recuperaciones_cierre (id, academia_id, cierre_id, clase_id, fecha, hora_inicio, hora_fin, asignada_por, asignada_en, actualizado_por, actualizado_en)
          SELECT gen_random_uuid(), ${delfinesId}::uuid, z.id, c.id, ${ejemplo.fecha}::date, ${ejemplo.horaInicio}::time(0), ${ejemplo.horaFin}::time(0),
                 ${administradorId}::uuid, ${ahora}::timestamptz, ${administradorId}::uuid, ${ahora}::timestamptz
            FROM cierres z
            JOIN clases c
              ON c.academia_id = z.academia_id AND c.activo AND c.nivel = ${ejemplo.clase.nivel}::nivel_natacion AND c.dia_semana = ${ejemplo.clase.diaSemana}::smallint
             AND c.hora_inicio = ${ejemplo.clase.horaInicio}::time(0)
            JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id AND u.dni = ${ejemplo.clase.dniEntrenador}
           WHERE z.academia_id = ${delfinesId}::uuid AND z.fecha = ${ejemplo.fechaDelCierre}::date AND z.estado = 'VIGENTE'::estado_cierre
             AND NOT EXISTS (SELECT 1 FROM recuperaciones_cierre r WHERE r.academia_id = z.academia_id AND r.cierre_id = z.id AND r.clase_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM recuperaciones_cierre r WHERE r.academia_id = z.academia_id AND r.clase_id = c.id AND r.fecha = ${ejemplo.fecha}::date AND r.vigente)
          RETURNING id::text AS id`,
      );
      recuperacionesCreadas += creadas.length;
    }
    console.log(
      !administradorId
        ? 'No se agregaron recuperaciones de ejemplo a delfines: falta la administradora de ejemplo'
        : recuperacionesCreadas > 0
          ? `Recuperaciones de ejemplo agregadas a delfines: ${recuperacionesCreadas}`
          : 'Las recuperaciones de ejemplo de delfines ya existían o su cierre ya no está vigente',
    );
    // La clase recuperable de ejemplo (spec 018a, criterio 16): alumna, matrícula del mes anterior `FINALIZADA` y habilitación `VIGENTE` en una sola transacción, solo si la alumna no existía; sin auditoría.
    const mesAnteriorDeLaMatricula = mes === 1 ? { anio: anio - 1, mes: 12 } : { anio, mes: mes - 1 };
    const textoMesAnterior = `${String(mesAnteriorDeLaMatricula.anio).padStart(4, '0')}-${String(mesAnteriorDeLaMatricula.mes).padStart(2, '0')}`;
    const finMesAnterior = `${textoMesAnterior}-${String(new Date(Date.UTC(mesAnteriorDeLaMatricula.anio, mesAnteriorDeLaMatricula.mes, 0)).getUTCDate()).padStart(2, '0')}`;
    const totalesDelOrigen = plan?.clases_por_mes ?? 0;
    const usadasDelOrigen = Math.max(0, totalesDelOrigen - RECUPERABLE_DE_EJEMPLO.noUsadas);
    const cantidadRecuperable = Math.min(RECUPERABLE_DE_EJEMPLO.cantidad, totalesDelOrigen - usadasDelOrigen);
    const recuperableCreada =
      administradorId && plan && cantidadRecuperable > 0
        ? await enAcademia(cliente, delfinesId, async (tx) => {
            // Ya existe aunque a la alumna le hayan cambiado el DNI (042): sin esto se crearía otra y chocaría la clave.
            const anteriores = await tx.$queryRaw<{ id: string }[]>`
              SELECT id::text AS id FROM clases_recuperables
               WHERE academia_id = ${delfinesId}::uuid AND clave_idempotencia = ${RECUPERABLE_DE_EJEMPLO.claveIdempotencia}::uuid`;
            if (anteriores.length > 0) return false;
            const alumnos = await tx.$queryRaw<{ id: string }[]>`
              INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, creado_en, actualizado_en)
              VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${RECUPERABLE_DE_EJEMPLO.dni}, ${RECUPERABLE_DE_EJEMPLO.nombres}, ${RECUPERABLE_DE_EJEMPLO.apellidos},
                      ${RECUPERABLE_DE_EJEMPLO.fechaNacimiento}::date, '987000111', 'BASICO'::nivel_natacion, 'ALUMNO_VENCIDO'::estado_alumno,
                      ${ahora}::timestamptz, ${ahora}::timestamptz)
              ON CONFLICT (academia_id, dni) DO NOTHING
              RETURNING id::text AS id`;
            const alumna = alumnos[0];
            if (!alumna) return false;
            await tx.$executeRaw`
              INSERT INTO fichas_medicas (alumno_id, academia_id, tipo_sangre, contacto_emergencia_nombre, contacto_emergencia_telefono, creado_en, actualizado_en)
              VALUES (${alumna.id}::uuid, ${delfinesId}::uuid, 'O_POSITIVO'::tipo_sangre, 'Contacto de ejemplo', '987000222', ${ahora}::timestamptz, ${ahora}::timestamptz)`;
            const matriculas = await tx.$queryRaw<{ id: string }[]>`
              WITH cobro AS (
                INSERT INTO cobros (id, academia_id, alumno_id, plan_id, anio, mes, meses, precio_plan, monto_calculado, creado_en, actualizado_en)
                VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${alumna.id}::uuid, ${plan.id}::uuid, ${mesAnteriorDeLaMatricula.anio}::smallint,
                        ${mesAnteriorDeLaMatricula.mes}::smallint, 1, ${plan.precio}::numeric(10,2), ${montoCalculado}::numeric(10,2),
                        ${ahora}::timestamptz, ${ahora}::timestamptz)
                RETURNING id)
              INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas,
                                      estado, reserva_vence_en, creado_en, actualizado_en)
              SELECT gen_random_uuid(), ${delfinesId}::uuid, ${alumna.id}::uuid, ${plan.id}::uuid, cobro.id, ${mesAnteriorDeLaMatricula.anio}::smallint,
                     ${mesAnteriorDeLaMatricula.mes}::smallint, ${`${textoMesAnterior}-01`}::date, ${finMesAnterior}::date, ${totalesDelOrigen}::smallint,
                     ${usadasDelOrigen}::smallint, 'VIGENTE'::estado_matricula, NULL, ${ahora}::timestamptz, ${ahora}::timestamptz
                FROM cobro
              RETURNING id::text AS id`;
            const matricula = matriculas[0];
            if (!matricula)
              throw new Error('No se pudo crear la matrícula de origen de la clase recuperable de ejemplo.');
            // Su horario es el del alumno sin entrenador de ejemplo (spec 038a, P4): días a una hora sin clase. Se escribe con la matrícula abierta y después se finaliza.
            await tx.$executeRaw`
              INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
              SELECT ${delfinesId}::uuid, ${matricula.id}::uuid, dia, ${HORA_SIN_ENTRENADOR_DE_EJEMPLO}::time(0), 'BASICO'::nivel_natacion
                FROM unnest(${CLASES_DE_LOS_CLIENTES.map((clase) => clase.dia)}::smallint[]) AS dia`;
            await tx.$executeRaw`
              UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = ${delfinesId}::uuid AND id = ${matricula.id}::uuid`;
            await tx.$executeRaw`
              INSERT INTO clases_recuperables (id, academia_id, alumno_id, matricula_origen_id, cantidad, usadas, fecha_limite, motivo, estado, autorizado_por, autorizado_en,
                                               clave_idempotencia, actualizado_en)
              VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${alumna.id}::uuid, ${matricula.id}::uuid, ${cantidadRecuperable}::smallint, 0, ${finDelMesSiguiente}::date,
                      ${RECUPERABLE_DE_EJEMPLO.motivo}, 'VIGENTE'::estado_clase_recuperable, ${administradorId}::uuid, ${ahora}::timestamptz,
                      ${RECUPERABLE_DE_EJEMPLO.claveIdempotencia}::uuid, ${ahora}::timestamptz)`;
            return true;
          })
        : false;
    console.log(
      !administradorId || !plan
        ? 'No se agregó la clase recuperable de ejemplo a delfines: falta la administradora o el plan de ejemplo'
        : recuperableCreada
          ? 'Clase recuperable de ejemplo agregada a delfines'
          : 'La clase recuperable de ejemplo de delfines ya existía',
    );
    // La recuperación agendada de ejemplo (spec 018b, criterio 40): de la habilitación de ejemplo, si sigue `VIGENTE` y la agendada no se había creado antes (ni cancelada); sin auditoría.
    const agendadaCreada = administradorId
      ? await enAcademia(
          cliente,
          delfinesId,
          (tx) => tx.$queryRaw<{ id: string }[]>`
            INSERT INTO recuperaciones_agendadas (id, academia_id, clase_recuperable_id, alumno_id, clase_id, fecha, estado, agendada_por, agendada_en, clave_idempotencia, actualizado_en)
            SELECT gen_random_uuid(), h.academia_id, h.id, h.alumno_id, c.id, d.fecha::date, 'AGENDADA'::estado_recuperacion_agendada, ${administradorId}::uuid, ${ahora}::timestamptz,
                   ${AGENDADA_DE_EJEMPLO.claveIdempotencia}::uuid, ${ahora}::timestamptz
              FROM clases_recuperables h
              JOIN alumnos a ON a.academia_id = h.academia_id AND a.id = h.alumno_id AND a.dni = ${RECUPERABLE_DE_EJEMPLO.dni}
              CROSS JOIN generate_series(${hoy}::date, h.fecha_limite, INTERVAL '1 day') AS d(fecha)
              JOIN clases c ON c.academia_id = h.academia_id AND c.activo AND c.nivel = a.nivel AND c.dia_semana = EXTRACT(ISODOW FROM d.fecha)::int
             WHERE h.academia_id = ${delfinesId}::uuid AND h.clave_idempotencia = ${RECUPERABLE_DE_EJEMPLO.claveIdempotencia}::uuid AND h.estado = 'VIGENTE'::estado_clase_recuperable
               AND NOT EXISTS (SELECT 1 FROM recuperaciones_agendadas r WHERE r.academia_id = h.academia_id AND r.clave_idempotencia = ${AGENDADA_DE_EJEMPLO.claveIdempotencia}::uuid)
               AND ((d.fecha::date + c.hora_inicio) AT TIME ZONE 'America/Lima') > ${ahora}::timestamptz
               AND NOT EXISTS (
                     SELECT 1 FROM cierres z
                      WHERE z.academia_id = c.academia_id AND z.fecha = d.fecha::date AND z.estado = 'VIGENTE'::estado_cierre
                        AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin)))
               AND (SELECT p.cupo FROM cupos_por_hora p WHERE p.academia_id = c.academia_id AND p.hora_inicio = c.hora_inicio)
                   > (SELECT count(*) FROM matricula_horarios mh
                                JOIN matriculas m ON m.academia_id = mh.academia_id AND m.id = mh.matricula_id
                               WHERE mh.academia_id = c.academia_id AND mh.dia_semana = c.dia_semana AND mh.hora_inicio = c.hora_inicio
                                 AND m.anio = EXTRACT(YEAR FROM d.fecha)::int AND m.mes = EXTRACT(MONTH FROM d.fecha)::int
                                 AND (m.estado = 'VIGENTE'::estado_matricula
                                      OR (m.estado = 'RESERVADA'::estado_matricula AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > ${ahora}::timestamptz))))
             ORDER BY (d.fecha::date = ${hoy}::date), d.fecha, c.hora_inicio, c.id
             LIMIT 1
            RETURNING id::text AS id`,
        )
      : [];
    console.log(
      !administradorId
        ? 'No se agregó la recuperación agendada de ejemplo a delfines: falta la administradora de ejemplo'
        : agendadaCreada.length > 0
          ? 'Recuperación agendada de ejemplo agregada a delfines'
          : 'La recuperación agendada de ejemplo de delfines ya existía o no hay una clase disponible hasta su fecha límite',
    );
    // Las clases extra de ejemplo (spec 045a, criterio 24): de la mensualidad en curso de una alumna de ejemplo, si no se habían creado antes; sin auditoría.
    const extrasCreadas = administradorId
      ? await enAcademia(
          cliente,
          delfinesId,
          (tx) => tx.$queryRaw<{ id: string }[]>`
            WITH m AS (
              SELECT m.id, m.alumno_id, m.fecha_fin, a.nivel
                FROM matriculas m
                JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id AND a.dni = ${EXTRAS_DE_EJEMPLO.dni}
               WHERE m.academia_id = ${delfinesId}::uuid AND m.estado = 'VIGENTE'::estado_matricula AND m.anio = ${anio}::smallint AND m.mes = ${mes}::smallint
                 AND m.fecha_inicio <= ${hoy}::date AND m.fecha_fin >= ${hoy}::date
                 AND NOT EXISTS (SELECT 1 FROM recuperaciones_agendadas r WHERE r.academia_id = m.academia_id AND r.clave_idempotencia = ANY(${[...EXTRAS_DE_EJEMPLO.claves]}::uuid[]))
            ), candidatas AS (
              SELECT DISTINCT ON (d.fecha) m.id AS matricula_id, m.alumno_id, c.id AS clase_id, d.fecha::date AS fecha
                FROM m
               CROSS JOIN generate_series(${hoy}::date, m.fecha_fin, INTERVAL '1 day') AS d(fecha)
                JOIN clases c ON c.academia_id = ${delfinesId}::uuid AND c.activo AND c.nivel = m.nivel AND c.dia_semana = EXTRACT(ISODOW FROM d.fecha)::int
               WHERE ((d.fecha::date + c.hora_inicio) AT TIME ZONE 'America/Lima') > ${ahora}::timestamptz
                 AND NOT EXISTS (
                       SELECT 1 FROM cierres z
                        WHERE z.academia_id = c.academia_id AND z.fecha = d.fecha::date AND z.estado = 'VIGENTE'::estado_cierre
                          AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin)))
                 AND NOT EXISTS (
                       SELECT 1 FROM matricula_horarios h
                        WHERE h.academia_id = c.academia_id AND h.matricula_id = m.id AND h.dia_semana = c.dia_semana AND h.hora_inicio = c.hora_inicio)
                 AND (SELECT p.cupo FROM cupos_por_hora p WHERE p.academia_id = c.academia_id AND p.hora_inicio = c.hora_inicio)
                     > (SELECT count(*) FROM matricula_horarios mh
                                  JOIN matriculas x ON x.academia_id = mh.academia_id AND x.id = mh.matricula_id
                                 WHERE mh.academia_id = c.academia_id AND mh.dia_semana = c.dia_semana AND mh.hora_inicio = c.hora_inicio
                                   AND x.anio = ${anio}::smallint AND x.mes = ${mes}::smallint
                                   AND (x.estado = 'VIGENTE'::estado_matricula
                                        OR (x.estado = 'RESERVADA'::estado_matricula AND (x.reserva_vence_en IS NULL OR x.reserva_vence_en > ${ahora}::timestamptz))))
               ORDER BY d.fecha, c.hora_inicio, c.id
            ), elegidas AS (
              SELECT *, row_number() OVER (ORDER BY fecha)::int AS n FROM candidatas
            )
            INSERT INTO recuperaciones_agendadas (id, academia_id, matricula_id, alumno_id, clase_id, fecha, estado, agendada_por, agendada_en, clave_idempotencia, actualizado_en)
            SELECT gen_random_uuid(), ${delfinesId}::uuid, e.matricula_id, e.alumno_id, e.clase_id, e.fecha, 'AGENDADA'::estado_recuperacion_agendada, ${administradorId}::uuid,
                   ${ahora}::timestamptz, (${[...EXTRAS_DE_EJEMPLO.claves]}::uuid[])[e.n], ${ahora}::timestamptz
              FROM elegidas e
             WHERE e.n <= ${EXTRAS_DE_EJEMPLO.claves.length}::int
            RETURNING id::text AS id`,
        )
      : [];
    console.log(
      !administradorId
        ? 'No se agregaron clases extra de ejemplo a delfines: falta la administradora de ejemplo'
        : extrasCreadas.length > 0
          ? `Clases extra de ejemplo agregadas a delfines: ${extrasCreadas.length}`
          : 'Las clases extra de ejemplo de delfines ya existían o no queda ninguna clase disponible este mes',
    );
    // Los pagos a entrenadores de ejemplo (spec 019, criterio 26; DT-18): solo externos, con clave fija. El `ANULADO` se inserta `CANCELADO` y se anula en la misma transacción (el trigger de la base
    // no deja insertar un pago ya anulado), y solo si se acaba de crear: repetir la semilla no lo duplica ni pisa lo que el administrador haya hecho. Sin auditoría.
    const ejemploDePagos = PAGOS_A_ENTRENADORES_DE_EJEMPLO;
    const personasDePagos = await enAcademia(
      cliente,
      delfinesId,
      (tx) =>
        tx.$queryRaw<{ dni: string; id: string }[]>`
          SELECT dni, id::text AS id FROM usuarios
           WHERE academia_id = ${delfinesId}::uuid AND dni IN (${ejemploDePagos.dniAdministradora}, ${ejemploDePagos.dniEntrenador})
             AND rol IN ('ADMIN'::rol_usuario, 'ENTRENADOR'::rol_usuario)`,
    );
    const administradoraDePagosId = personasDePagos.find((fila) => fila.dni === ejemploDePagos.dniAdministradora)?.id;
    const entrenadorDePagosId = personasDePagos.find((fila) => fila.dni === ejemploDePagos.dniEntrenador)?.id;
    let pagosAEntrenadoresCreados = 0;
    for (const ejemplo of administradoraDePagosId && entrenadorDePagosId ? ejemploDePagos.pagos : []) {
      const creado = await enAcademia(cliente, delfinesId, async (tx) => {
        const registradoEn = new Date(`${ejemplo.fechaPago}T12:00:00-05:00`);
        const creados = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO pagos_entrenadores (id, academia_id, entrenador_id, periodo, monto, fecha_pago, concepto, origen, movimiento_caja_id, estado,
                                          registrado_por, registrado_en, clave_idempotencia, actualizado_en)
          VALUES (gen_random_uuid(), ${delfinesId}::uuid, ${entrenadorDePagosId}::uuid, ${ejemplo.periodo}::date, ${ejemplo.monto}::numeric,
                  ${ejemplo.fechaPago}::date, ${ejemplo.concepto}, 'EXTERNO'::origen_pago_entrenador, NULL, 'CANCELADO'::estado_pago_entrenador,
                  ${administradoraDePagosId}::uuid, ${registradoEn}::timestamptz, ${ejemplo.claveIdempotencia}::uuid, ${registradoEn}::timestamptz)
          ON CONFLICT (academia_id, clave_idempotencia) DO NOTHING
          RETURNING id::text AS id`;
        const pago = creados[0];
        if (!pago) return false;
        if (ejemplo.motivoDeAnulacion !== null) {
          const anuladoEn = ahora.getTime() > registradoEn.getTime() ? ahora : registradoEn;
          await tx.$executeRaw`
            UPDATE pagos_entrenadores
               SET estado = 'ANULADO'::estado_pago_entrenador, anulado_por = ${administradoraDePagosId}::uuid, anulado_en = ${anuladoEn}::timestamptz,
                   motivo_anulacion = ${ejemplo.motivoDeAnulacion}, actualizado_en = ${anuladoEn}::timestamptz
             WHERE academia_id = ${delfinesId}::uuid AND id = ${pago.id}::uuid`;
        }
        return true;
      });
      if (creado) pagosAEntrenadoresCreados += 1;
    }
    console.log(
      !administradoraDePagosId || !entrenadorDePagosId
        ? 'No se agregaron pagos a entrenadores de ejemplo a delfines: falta la administradora o el entrenador de ejemplo'
        : pagosAEntrenadoresCreados > 0
          ? `Pagos a entrenadores de ejemplo agregados a delfines: ${pagosAEntrenadoresCreados}`
          : 'Los pagos a entrenadores de ejemplo de delfines ya existían',
    );
    // La asistencia de los entrenadores de ejemplo (spec 035a, criterio 22 e): su QR y un día con puntual, tarde, falta y reemplazo.
    for (const linea of await sembrarAsistenciaDeEntrenadores(cliente, delfinesId, hoy)) console.log(linea);
    // Las cuentas de ejemplo de pagos pendientes (spec 043a, criterio 21): con aviso, bloqueada y por reactivar. Al final, así su ticket sigue al de la renovación con rebaja.
    for (const linea of await sembrarCuentasDeEjemplo(cliente, delfinesId, ahora)) console.log(linea);
    // El permiso para asistir sin pagar (spec 043b, criterio 39): a la alumna de la clase recuperable de ejemplo, que no pagó este mes.
    console.log(await sembrarPermisoDeEjemplo(cliente, delfinesId, RECUPERABLE_DE_EJEMPLO.dni, ahora));
    return 0;
  } catch (error) {
    const secretos = [
      url,
      superadmin?.ok ? superadmin.datos.clave : undefined,
      ...USUARIOS_DE_EJEMPLO.map((u) => u.dni),
    ];
    console.error(`No se pudo ejecutar la semilla: ${mensajeSeguro(error, secretos)}`);
    return 1;
  } finally {
    await cliente.$disconnect().catch(() => undefined);
  }
}

sembrar().then(
  (codigo) => {
    process.exitCode = codigo;
  },
  () => {
    console.error('No se pudo ejecutar la semilla por un error inesperado.');
    process.exitCode = 1;
  },
);
