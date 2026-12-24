// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 039a (spec 039-cobro, criterio 12; D-43 puntos 11 y 13, aprobada por Bryan el 23/12/2026): R9 pasa de «Uso de descuentos» a «Ajustes de monto».
import type { NestExpressApplication } from '@nestjs/platform-express';
import type ExcelJS from 'exceljs';
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import { crearAlumnoDeCaja, crearCajaDePrueba, enLima, type Objeto } from './caja';
import type { EscenarioPagos } from './escenario-pagos';
import { normalizadoDeReferencia, sembrarEnVerificacion, sembrarRechazada } from './escenario-pagos-007b';
import {
  anularPagoSembrado,
  crearEntrenadorDePrueba,
  sembrarPagoDesdeCaja,
  sembrarPagoExterno,
} from './pagos-entrenadores';
import {
  claves,
  CLAVES_DE_CABECERA,
  cobrosOrdenados,
  contieneNumeros,
  fechasDeLaFila,
  filasDeDatos,
  hojaDe,
  ingreso,
  type MovimientoModelo,
  numeroDe,
  ordenados,
  RANGO_DE_NOVIEMBRE,
  sembrarCajasDe,
  sumarTextos,
  type TotalesDeAjustes,
  totalesDeAjustes,
  textoDeLaFila,
  montosDeLaFila,
  type AjusteDeCobro,
} from './reportes';
import { type Alcance, comprobarHojas, comprobarQueLosMontosSonNumeros, sinTildes } from './reportes-comprobaciones';
import { rutasRegistradas, type UsuarioDePrueba } from './usuarios';
import { periodoDe } from './periodo';

/**
 * Utilidades de las pruebas protegidas de la 033b (spec 033-reportes-dinero, criterios 1, 2, 5, 6, 8, 9, 34 y 35 de R8 «Pagos por Yape y transferencia», R9 «Ajustes de monto» (039, criterio 12; reemplaza a «Uso de descuentos») y R14 «Pagos a entrenadores»): las
 * direcciones, el sembrado de A y B, un modelo de referencia (en céntimos enteros, escrito aparte a partir de lo sembrado y de las definiciones de la spec) y las comprobaciones del JSON y del Excel contra ese modelo.
 *
 * Solo usan SQL, HTTP y los contratos públicos de la sección «Contrato» de `spec.md`. «Ahora» es el miércoles 11/11/2026 a las 10:00 de Lima: hoy es `2026-11-11` y el mes de hoy, `2026-11`.
 *
 * Suposiciones (no están fijadas en `spec.md` ni en `plan.md`): (1) las personas (el alumno, el entrenador, quien rechazó, quien registró) viajan como `{ nombres, apellidos }`; (2) los instantes (`enviadoEn`, `verificadoEn`) son
 * ISO 8601 y se comparan como instantes; (3) el contrato de R9 lo fija `spec.md` (039, criterio 12) salvo el nombre de la lista (`cobros`), la forma de cada fila de `porPersona` (`ajustadoPor` y las cinco cifras) y los nombres de las hojas del Excel; (4) `desdeCaja` y `externo` de los totales de R14 son montos (se prueban aparte).
 */

// ---------------------------------------------------------------------------------------------------------------------
// Direcciones
// ---------------------------------------------------------------------------------------------------------------------

export const REPORTES_033B = ['pagos-yape-transferencia', 'ajustes-de-monto', 'pagos-entrenadores'] as const;
export type ReporteDe033b = (typeof REPORTES_033B)[number];

export const NOMBRE_DE_REPORTE_033B: Readonly<Record<ReporteDe033b, string>> = {
  'pagos-yape-transferencia': 'PAGOS_YAPE_TRANSFERENCIA',
  'ajustes-de-monto': 'AJUSTES_DE_MONTO',
  'pagos-entrenadores': 'PAGOS_ENTRENADORES',
};

export const TITULO_DE_REPORTE_033B: Readonly<Record<ReporteDe033b, string>> = {
  'pagos-yape-transferencia': 'Pagos por Yape y transferencia',
  'ajustes-de-monto': 'Ajustes de monto',
  'pagos-entrenadores': 'Pagos a entrenadores',
};

/** Las hojas del Excel de cada reporte (criterio 34), en orden. */
export const HOJAS_033B: Readonly<Record<ReporteDe033b, readonly string[]>> = {
  'pagos-yape-transferencia': ['Pagos', 'Totales'],
  'ajustes-de-monto': ['Por persona', 'Ajustes'],
  'pagos-entrenadores': ['Pagos', 'Por entrenador'],
};

/** El rango de días de noviembre (R8 y R9) y el de meses de septiembre a noviembre (R14). */
export const RANGO_DE_DIAS_033B = RANGO_DE_NOVIEMBRE;
export const RANGO_DE_MESES_033B = 'desde=2026-09&hasta=2026-11';
export const consultaDe033b = (reporte: ReporteDe033b): string =>
  reporte === 'pagos-entrenadores' ? RANGO_DE_MESES_033B : RANGO_DE_DIAS_033B;

/** Falla con un mensaje claro si las tres rutas JSON y sus seis archivos no están registrados (la funcionalidad no existe todavía). */
export function exigirRutasDe033b(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  const faltan: string[] = [];
  for (const reporte of REPORTES_033B) {
    if (!registradas.includes(`GET /api/reportes/${reporte}`) && !registradas.includes('GET /api/reportes/:reporte'))
      faltan.push(`GET /api/reportes/${reporte}`);
    for (const formato of ['xlsx', 'pdf'] as const) {
      const exacta = registradas.includes(`GET /api/reportes/${reporte}/${formato}`);
      const parametrica = registradas.some((ruta) => new RegExp(`^GET /api/reportes/:\\w+/${formato}$`).test(ruta));
      if (!exacta && !parametrica) faltan.push(`GET /api/reportes/${reporte}/${formato}`);
    }
  }
  if (faltan.length > 0) {
    throw new Error(`Falta la funcionalidad de la 033b: ninguna ruta registrada coincide con ${faltan.join(', ')}.`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Las formas de las respuestas (sección «Contrato»)
// ---------------------------------------------------------------------------------------------------------------------

export const CLAVES_R8 = [...CLAVES_DE_CABECERA, 'pagos', 'totales'].sort();
export const CLAVES_R9 = [...CLAVES_DE_CABECERA, 'cobros', 'porPersona', 'totales'].sort();
export const CLAVES_R14 = [...CLAVES_DE_CABECERA, 'pagos', 'porEntrenador', 'totales'].sort();
export const CLAVES_DE_PAGO_R8 = [
  'concepto',
  'enviadoEn',
  'estado',
  'fechaOperacion',
  'metodo',
  'monto',
  'motivoRechazo',
  'numeroOperacion',
  'periodo',
  'persona',
  'verificadoEn',
  'verificadoPor',
];
export const CLAVES_DE_TOTALES_R8 = ['pendientes', 'rechazados'];
export const CLAVES_DE_CANTIDAD_Y_MONTO = ['cantidad', 'monto'];
export const CLAVES_DE_AJUSTE_R9 = [
  'ajustadoPor',
  'alumno',
  'concepto',
  'diferencia',
  'fecha',
  'metodo',
  'montoCalculado',
  'montoCobrado',
  'motivo',
  'periodo',
  'plan',
];
export const CLAVES_DE_TOTALES_R9 = ['cantidad', 'montoCalculado', 'montoCobrado', 'rebajas', 'recargos'];
export const CLAVES_DE_PERSONA_R9 = ['ajustadoPor', ...CLAVES_DE_TOTALES_R9].sort();
export const CLAVES_DE_PAGO_R14 = [
  'cajaFecha',
  'concepto',
  'entrenador',
  'fechaPago',
  'monto',
  'origen',
  'periodo',
  'registradoPor',
];
export const CLAVES_DE_POR_ENTRENADOR_R14 = ['cantidad', 'entrenador', 'monto'];
export const CLAVES_DE_TOTALES_R14 = ['cantidad', 'desdeCaja', 'externo', 'monto'];

// ---------------------------------------------------------------------------------------------------------------------
// El sembrado
// ---------------------------------------------------------------------------------------------------------------------

export interface PersonaModelo {
  id: string;
  nombres: string;
  apellidos: string;
}

export interface PagoModelo {
  clave: string;
  pagoId: string;
  estado: 'PENDIENTE_VERIFICACION' | 'RECHAZADO';
  metodo: 'YAPE' | 'TRANSFERENCIA';
  monto: string;
  alumno: PersonaModelo & { dni: string };
  /** Lo que escribió la persona. */
  numeroOperacion: string;
  /** Su forma normalizada (no debe salir en ningún reporte). */
  normalizado: string;
  fechaOperacion: string;
  enviadoEn: Date;
  verificadoEn: Date | null;
  rechazadoPor: PersonaModelo | null;
  motivo: string | null;
  mes: string;
  comprobanteClave: string;
  token: string;
  codigoDeSeguimiento: string;
}

export interface PagoEntrenadorModelo {
  id: string;
  entrenador: PersonaModelo;
  /** `AAAA-MM`. */
  periodo: string;
  fechaPago: string;
  concepto: string;
  origen: 'DESDE_CAJA' | 'EXTERNO';
  monto: string;
  cajaFecha: string | null;
  registradoPor: PersonaModelo;
  estado: 'CANCELADO' | 'ANULADO';
}

export interface Academia033b {
  academiaId: string;
  alumnoDeCajas: { id: string; nombres: string; apellidos: string; dni: string };
  movimientos: MovimientoModelo[];
  pagos: PagoModelo[];
  entrenadores: Record<string, PersonaModelo & { dni: string }>;
  pagosEntrenadores: PagoEntrenadorModelo[];
  /** Todo lo que identifica a esta academia: no debe aparecer en ninguna respuesta de la otra (ids, DNI, claves de comprobantes, tokens). */
  huellas: string[];
}

export interface Sembrado033b {
  A: Academia033b;
  B: Academia033b;
  /** Valores que ninguna respuesta ni archivo de R8, R9 y R14 puede llevar: DNI, contacto, comprobantes, IP, tokens y números de operación normalizados. */
  sensibles: string[];
}

/** El escenario visto desde B: lo que `sembrarEnVerificacion` y `sembrarRechazada` leen de A (academia, plan, clase y secretaria) es lo de B. */
export const comoAcademiaB = (e: EscenarioPagos): EscenarioPagos => ({
  ...e,
  A: e.B,
  plan: e.planB,
  lunes: e.lunesB,
  secretariaA: e.secretariaB,
});

interface EspecificacionDePago {
  clave: string;
  estado: PagoModelo['estado'];
  metodo: PagoModelo['metodo'];
  monto: string;
  nombres: string;
  apellidos: string;
  escrito: string;
  dia: string;
  hora: string;
  rechazadoPor?: UsuarioDePrueba;
  motivo?: string;
}

const persona = (u: { id: string; nombres: string; apellidos: string }): PersonaModelo => ({
  id: u.id,
  nombres: u.nombres,
  apellidos: u.apellidos,
});

async function sembrarPago(e: EscenarioPagos, s: EspecificacionDePago): Promise<PagoModelo> {
  const enviadoEn = enLima(s.dia, s.hora);
  const comunes = {
    nombres: s.nombres,
    apellidos: s.apellidos,
    monto: s.monto,
    mes: { anio: 2026, mes: 11 },
    metodo: s.metodo,
    numeroOperacion: s.escrito,
    fechaOperacion: s.dia,
    registradoEn: enviadoEn,
  };
  const rechazada = s.estado === 'RECHAZADO';
  const sembrada = rechazada
    ? await sembrarRechazada(e, {
        ...comunes,
        motivo: s.motivo ?? 'Sin motivo',
        sobrePago: { verificado_por: (s.rechazadoPor as UsuarioDePrueba).id },
      })
    : await sembrarEnVerificacion(e, comunes);
  return {
    clave: s.clave,
    pagoId: sembrada.pagoId,
    estado: s.estado,
    metodo: s.metodo,
    monto: s.monto,
    alumno: { id: sembrada.alumnoId, nombres: s.nombres, apellidos: s.apellidos, dni: sembrada.dni },
    numeroOperacion: s.escrito,
    normalizado: normalizadoDeReferencia(s.escrito),
    fechaOperacion: s.dia,
    enviadoEn,
    verificadoEn: rechazada ? new Date(enviadoEn.getTime() + 15 * 60 * 1000) : null,
    rechazadoPor: rechazada ? persona(s.rechazadoPor as UsuarioDePrueba) : null,
    motivo: rechazada ? (s.motivo ?? 'Sin motivo') : null,
    mes: '2026-11',
    comprobanteClave: sembrada.comprobanteClave,
    token: sembrada.token,
    codigoDeSeguimiento: sembrada.codigo,
  };
}

/** Siembra un pago de Yape o transferencia más en B (sin tocar nada de A): lo usa la prueba de «agregar datos en B entre dos lecturas». */
export async function sembrarPagoPendienteDeB(e: EscenarioPagos, escrito: string, monto: string): Promise<PagoModelo> {
  return sembrarPago(comoAcademiaB(e), {
    clave: `B-extra-${escrito}`,
    estado: 'PENDIENTE_VERIFICACION',
    metodo: 'YAPE',
    monto,
    nombres: 'Ignacio',
    apellidos: 'Pendiente Beta',
    escrito,
    dia: '2026-11-10',
    hora: '17:00',
  });
}

const fechaDeMes = (mes: string): string => `${mes}-01`;

/**
 * Siembra, en A y en B, lo que leen R8, R9 y R14. «Hoy» es el 11/11/2026.
 *
 * A: R8 con dos pendientes (`PA1` Yape de 42.00 el 05/11 y `PA2` transferencia de 55.00 el 08/11) y uno fuera del rango (octubre), y tres rechazados: uno por S (`RA1`), uno por S2 (`RA2`) y uno por AD (`RA3`); R9 con
 * tres rebajas y un recargo (por AD y por S) en noviembre y dos rebajas más en octubre; R14 con cuatro pagos cancelados de dos entrenadores (uno desde caja) y uno anulado.
 * B: lo mismo con cifras distintas de las de A, con sus propios ajustes (de su administrador y su secretaria).
 */
export async function sembrar033b(e: EscenarioPagos): Promise<Sembrado033b> {
  const alumnoA = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
  const alumnoB = await crearAlumnoDeCaja(e.B.id, 'Cajero', 'Del bazar');
  const deAD: AjusteDeCobro = { por: e.adminA, motivo: 'Rebaja por hermanos en A' };
  const deS: AjusteDeCobro = { por: e.secretariaA, motivo: 'Rebaja acordada en recepcion de A' };
  const recargoA: AjusteDeCobro = { por: e.adminA, motivo: 'Recargo por horario especial en A' };
  const deADB: AjusteDeCobro = { por: e.adminB, motivo: 'Rebaja acordada solo en B' };
  const deSB: AjusteDeCobro = { por: e.secretariaB, motivo: 'Rebaja de verano solo en B' };

  // R9 y de paso los Yape, transferencias y efectivos confirmados que R8 no debe traer.
  const cajasA = await sembrarCajasDe(e.A.id, alumnoA, [
    {
      clave: 'AD3',
      persona: e.adminA.id,
      fecha: '2026-11-03',
      abiertaA: '08:00',
      ingresos: [
        ingreso('102.00', 'EFECTIVO', 'MENSUALIDAD', deAD),
        ingreso('60.00', 'YAPE', 'MENSUALIDAD'),
        ingreso('130.00', 'TRANSFERENCIA', 'MENSUALIDAD', recargoA),
      ],
      cierre: { por: e.adminA.id },
    },
    {
      clave: 'S4',
      persona: e.secretariaA.id,
      fecha: '2026-11-04',
      abiertaA: '08:00',
      ingresos: [ingreso('102.00', 'YAPE', 'MENSUALIDAD', deS), ingreso('100.00', 'EFECTIVO', 'INSCRIPCION', deS)],
      cierre: { por: e.secretariaA.id },
    },
    {
      clave: 'AD0',
      persona: e.adminA.id,
      fecha: '2026-10-20',
      abiertaA: '08:00',
      ingresos: [
        ingreso('102.00', 'EFECTIVO', 'MENSUALIDAD', deAD),
        ingreso('100.00', 'TRANSFERENCIA', 'INSCRIPCION', deS),
      ],
      cierre: { por: e.adminA.id },
    },
  ]);
  const cajasB = await sembrarCajasDe(e.B.id, alumnoB, [
    {
      clave: 'BN1',
      persona: e.adminB.id,
      fecha: '2026-11-04',
      abiertaA: '08:00',
      ingresos: [
        ingreso('96.00', 'EFECTIVO', 'MENSUALIDAD', deADB),
        ingreso('90.00', 'YAPE', 'MENSUALIDAD', deSB),
        ingreso('50.00', 'TRANSFERENCIA', 'INSCRIPCION'),
      ],
      cierre: { por: e.adminB.id },
    },
  ]);

  // R8
  const deB = comoAcademiaB(e);
  const pagosA: PagoModelo[] = [];
  const especificacionesA: EspecificacionDePago[] = [
    {
      clave: 'PA0',
      estado: 'PENDIENTE_VERIFICACION',
      metodo: 'YAPE',
      monto: '30.00',
      nombres: 'Cesar',
      apellidos: 'Fuera Rango',
      escrito: 'ya-00-7100',
      dia: '2026-10-20',
      hora: '11:00',
    },
    {
      clave: 'PA1',
      estado: 'PENDIENTE_VERIFICACION',
      metodo: 'YAPE',
      monto: '42.00',
      nombres: 'Alicia',
      apellidos: 'Pendiente Uno',
      escrito: 'ya-00-7101',
      dia: '2026-11-05',
      hora: '10:15',
    },
    {
      clave: 'RA1',
      estado: 'RECHAZADO',
      metodo: 'YAPE',
      monto: '61.00',
      nombres: 'Diana',
      apellidos: 'Rechazada Suya',
      escrito: 'ya-00-7201',
      dia: '2026-11-06',
      hora: '09:00',
      rechazadoPor: e.secretariaA,
      motivo: 'Imagen borrosa de S',
    },
    {
      clave: 'RA2',
      estado: 'RECHAZADO',
      metodo: 'YAPE',
      monto: '62.00',
      nombres: 'Esteban',
      apellidos: 'Rechazada Ajena',
      escrito: 'ya-00-7202',
      dia: '2026-11-07',
      hora: '11:00',
      rechazadoPor: e.secretariaA2,
      motivo: 'Operacion no figura S2',
    },
    {
      clave: 'PA2',
      estado: 'PENDIENTE_VERIFICACION',
      metodo: 'TRANSFERENCIA',
      monto: '55.00',
      nombres: 'Bruno',
      apellidos: 'Pendiente Dos',
      escrito: 'tr-00-7102',
      dia: '2026-11-08',
      hora: '16:40',
    },
    {
      clave: 'RA3',
      estado: 'RECHAZADO',
      metodo: 'TRANSFERENCIA',
      monto: '63.00',
      nombres: 'Fabricio',
      apellidos: 'Rechazada Admin',
      escrito: 'tr-00-7203',
      dia: '2026-11-09',
      hora: '11:00',
      rechazadoPor: e.adminA,
      motivo: 'Monto no coincide AD',
    },
  ];
  for (const especificacion of especificacionesA) pagosA.push(await sembrarPago(e, especificacion));
  const pagosB: PagoModelo[] = [];
  const especificacionesB: EspecificacionDePago[] = [
    {
      clave: 'PB1',
      estado: 'PENDIENTE_VERIFICACION',
      metodo: 'YAPE',
      monto: '77.00',
      nombres: 'Gaston',
      apellidos: 'Pendiente Beta',
      escrito: 'ya-00-8101',
      dia: '2026-11-06',
      hora: '12:30',
    },
    {
      clave: 'PB2',
      estado: 'PENDIENTE_VERIFICACION',
      metodo: 'TRANSFERENCIA',
      monto: '88.00',
      nombres: 'Helena',
      apellidos: 'Pendiente Gamma',
      escrito: 'tr-00-8102',
      dia: '2026-11-09',
      hora: '08:05',
    },
    {
      clave: 'RB1',
      estado: 'RECHAZADO',
      metodo: 'YAPE',
      monto: '99.00',
      nombres: 'Julia',
      apellidos: 'Rechazada Beta',
      escrito: 'ya-00-8201',
      dia: '2026-11-08',
      hora: '15:00',
      rechazadoPor: e.secretariaB,
      motivo: 'Rechazo de B',
    },
  ];
  for (const especificacion of especificacionesB) pagosB.push(await sembrarPago(deB, especificacion));

  // R14
  const ent1 = await crearEntrenadorDePrueba(e.A.id);
  const ent2 = await crearEntrenadorDePrueba(e.A.id, { nombres: 'Gonzalo', apellidos: 'Salazar Rojas' });
  const entB = await crearEntrenadorDePrueba(e.B.id, { nombres: 'Hernan', apellidos: 'Tapia Ugaz' });
  const cajaAbierta = await crearCajaDePrueba(e.A.id, e.adminA.id, {
    fecha: '2026-11-10',
    abierta_en: enLima('2026-11-10', '08:00'),
    monto_inicial: '500.00',
  });
  const pagosEntrenadoresA: PagoEntrenadorModelo[] = [];
  const registrar = async (
    academiaId: string,
    entrenador: UsuarioDePrueba,
    por: UsuarioDePrueba,
    destino: PagoEntrenadorModelo[],
    sobre: { periodo: string; monto: string; concepto: string; fechaPago: string; estado?: 'ANULADO' },
  ) => {
    const sembrado = await sembrarPagoExterno(academiaId, entrenador.id, por.id, {
      periodo: fechaDeMes(sobre.periodo),
      monto: sobre.monto,
      concepto: sobre.concepto,
      fecha_pago: sobre.fechaPago,
    });
    if (sobre.estado === 'ANULADO') await anularPagoSembrado(academiaId, sembrado.id, por.id);
    destino.push({
      id: sembrado.id,
      entrenador: persona(entrenador),
      periodo: sobre.periodo,
      fechaPago: sobre.fechaPago,
      concepto: sobre.concepto,
      origen: 'EXTERNO',
      monto: sobre.monto,
      cajaFecha: null,
      registradoPor: persona(por),
      estado: sobre.estado ?? 'CANCELADO',
    });
  };
  await registrar(e.A.id, ent1, e.adminA, pagosEntrenadoresA, {
    periodo: '2026-11',
    monto: '1200.00',
    concepto: 'Sueldo de noviembre',
    fechaPago: '2026-11-10',
  });
  await registrar(e.A.id, ent1, e.adminA, pagosEntrenadoresA, {
    periodo: '2026-10',
    monto: '800.00',
    concepto: 'Sueldo de octubre',
    fechaPago: '2026-10-31',
  });
  await registrar(e.A.id, ent2, e.adminA2, pagosEntrenadoresA, {
    periodo: '2026-09',
    monto: '1000.00',
    concepto: 'Sueldo de septiembre',
    fechaPago: '2026-09-30',
  });
  await registrar(e.A.id, ent2, e.adminA, pagosEntrenadoresA, {
    periodo: '2026-11',
    monto: '500.00',
    concepto: 'Quincena anulada',
    fechaPago: '2026-11-05',
    estado: 'ANULADO',
  });
  const desdeCaja = await sembrarPagoDesdeCaja(e.A.id, ent1.id, e.adminA.id, cajaAbierta, {
    monto: '300.00',
    sobrePago: { periodo: '2026-11-01', concepto: 'Adelanto de noviembre' },
  });
  pagosEntrenadoresA.push({
    id: desdeCaja.id,
    entrenador: persona(ent1),
    periodo: '2026-11',
    fechaPago: '2026-11-10',
    concepto: 'Adelanto de noviembre',
    origen: 'DESDE_CAJA',
    monto: '300.00',
    cajaFecha: '2026-11-10',
    registradoPor: persona(e.adminA),
    estado: 'CANCELADO',
  });
  const pagosEntrenadoresB: PagoEntrenadorModelo[] = [];
  await registrar(e.B.id, entB, e.adminB, pagosEntrenadoresB, {
    periodo: '2026-11',
    monto: '4321.00',
    concepto: 'Sueldo de B noviembre',
    fechaPago: '2026-11-10',
  });
  await registrar(e.B.id, entB, e.adminB, pagosEntrenadoresB, {
    periodo: '2026-10',
    monto: '1111.00',
    concepto: 'Sueldo de B octubre',
    fechaPago: '2026-10-30',
  });

  // Lo sensible: lo que hay en la base del alumno (DNI, contacto, nacimiento), los comprobantes, la IP, los tokens y los números normalizados.
  const sqlDeAlumnos = `SELECT dni, telefono, correo, direccion, to_char(fecha_nacimiento, 'YYYY-MM-DD') AS nacimiento FROM alumnos WHERE academia_id = $1::uuid`;
  type FilaDeAlumno = {
    dni: string;
    telefono: string | null;
    correo: string | null;
    direccion: string | null;
    nacimiento: string | null;
  };
  const alumnos = {
    rows: [
      ...((await ejecutarComo('propietario', sqlDeAlumnos, [e.A.id], { academiaId: e.A.id })).rows as FilaDeAlumno[]),
      ...((await ejecutarComo('propietario', sqlDeAlumnos, [e.B.id], { academiaId: e.B.id })).rows as FilaDeAlumno[]),
    ],
  };
  const deAlumnos = alumnos.rows.flatMap((fila) => [
    fila.dni,
    fila.telefono,
    fila.correo,
    fila.direccion,
    fila.nacimiento,
    fila.nacimiento === null ? null : fila.nacimiento.split('-').reverse().join('/'),
  ]);
  const usuarios = [
    e.adminA,
    e.adminA2,
    e.secretariaA,
    e.secretariaA2,
    e.entrenadorA,
    e.alumnoA,
    e.adminB,
    e.secretariaB,
    e.alumnoB,
    ent1,
    ent2,
    entB,
  ];
  const sensibles = [
    ...(deAlumnos.filter((valor) => valor !== null && valor !== '') as string[]),
    ...usuarios.map((usuario) => usuario.dni),
    ...[...pagosA, ...pagosB].flatMap((p) => [
      p.comprobanteClave,
      p.normalizado,
      p.token,
      p.codigoDeSeguimiento,
      p.alumno.dni,
    ]),
    '203.0.113.7',
    '198.51.100.9',
  ];

  const huellasDe = (
    academiaId: string,
    pagos: PagoModelo[],
    entrenadores: UsuarioDePrueba[],
    usuariosDe: UsuarioDePrueba[],
    motivos: string[],
    pagosDeEntrenadores: PagoEntrenadorModelo[],
  ): string[] => [
    academiaId,
    ...pagos.flatMap((p) => [p.pagoId, p.alumno.id, p.alumno.dni, p.comprobanteClave, p.token, p.codigoDeSeguimiento]),
    ...entrenadores.flatMap((u) => [u.id, u.dni]),
    ...usuariosDe.flatMap((u) => [u.id, u.dni]),
    ...motivos,
    ...pagosDeEntrenadores.map((p) => p.id),
  ];

  return {
    sensibles,
    A: {
      academiaId: e.A.id,
      alumnoDeCajas: alumnoA,
      movimientos: cajasA.movimientos,
      pagos: pagosA,
      entrenadores: {
        ent1: { ...persona(ent1), dni: ent1.dni },
        ent2: { ...persona(ent2), dni: ent2.dni },
      },
      pagosEntrenadores: pagosEntrenadoresA,
      huellas: huellasDe(
        e.A.id,
        pagosA,
        [ent1, ent2],
        [e.adminA, e.adminA2, e.secretariaA, e.secretariaA2, e.entrenadorA, e.alumnoA],
        [deAD.motivo, deS.motivo, recargoA.motivo],
        pagosEntrenadoresA,
      ),
    },
    B: {
      academiaId: e.B.id,
      alumnoDeCajas: alumnoB,
      movimientos: cajasB.movimientos,
      pagos: pagosB,
      entrenadores: { entB: { ...persona(entB), dni: entB.dni } },
      pagosEntrenadores: pagosEntrenadoresB,
      huellas: huellasDe(
        e.B.id,
        pagosB,
        [entB],
        [e.adminB, e.secretariaB, e.alumnoB],
        [deADB.motivo, deSB.motivo],
        pagosEntrenadoresB,
      ),
    },
  };
}

/** Los nombres de las personas, los alumnos y los entrenadores de A que no pueden aparecer en una respuesta de B, y al revés. */
export const NOMBRES_DE_A_033B = [
  'Rosa',
  'Alvarez',
  'Lucia',
  'Benites',
  'Marta',
  'Huaman',
  'Pedro',
  'Ibarra',
  'Cajera',
  'Del cobro',
  'Alicia',
  'Pendiente Uno',
  'Bruno',
  'Pendiente Dos',
  'Diana',
  'Rechazada Suya',
  'Esteban',
  'Rechazada Ajena',
  'Fabricio',
  'Rechazada Admin',
  'Gonzalo',
  'Salazar Rojas',
  'Castro Vega',
  'Academia A',
  'Imagen borrosa de S',
  'Operacion no figura S2',
  'Monto no coincide AD',
  'Rebaja por hermanos en A',
  'Recargo por horario especial en A',
  'Sueldo de noviembre',
];
export const NOMBRES_DE_B_033B = [
  'Elena',
  'Espinoza',
  'Fabiola',
  'Flores',
  'Cajero',
  'Del bazar',
  'Gaston',
  'Pendiente Beta',
  'Helena',
  'Pendiente Gamma',
  'Julia',
  'Rechazada Beta',
  'Hernan',
  'Tapia Ugaz',
  'Academia B',
  'Rechazo de B',
  'Rebaja acordada solo en B',
  'Rebaja de verano solo en B',
  'Sueldo de B',
];

// ---------------------------------------------------------------------------------------------------------------------
// El modelo de referencia (céntimos enteros, escrito a partir de las definiciones de la spec)
// ---------------------------------------------------------------------------------------------------------------------

const diaDeLima = (instante: Date): string => new Date(instante.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);
const enRango = (valor: string, f: { desde: string; hasta: string }): boolean => valor >= f.desde && valor <= f.hasta;

export interface FiltroR8 {
  desde: string;
  hasta: string;
  estado?: PagoModelo['estado'];
  /** Quien lee con `SU_CAJA`; sin él, `TODO`. */
  lectorId?: string;
}

/** R8 (criterios 27 y 8): los pagos del rango, con el alcance de quien lee, por envío. */
export function pagosEsperadosR8(a: Academia033b, f: FiltroR8): PagoModelo[] {
  return a.pagos
    .filter((p) => enRango(diaDeLima(p.enviadoEn), f))
    .filter((p) => f.estado === undefined || p.estado === f.estado)
    .filter(
      (p) => f.lectorId === undefined || p.estado === 'PENDIENTE_VERIFICACION' || p.rechazadoPor?.id === f.lectorId,
    )
    .sort((x, y) => x.enviadoEn.getTime() - y.enviadoEn.getTime());
}

export const sumaDe = (montos: readonly string[]): string => (montos.length === 0 ? '0.00' : sumarTextos(...montos));

export interface AjusteModelo {
  fecha: string;
  alumno: { nombres: string; apellidos: string };
  concepto: string;
  metodo: string;
  montoCalculado: string;
  montoCobrado: string;
  diferencia: string;
  motivo: string;
  ajustadoPor: { id: string; nombres: string; apellidos: string };
}

/** `cobrado − calculado` con signo, como texto de dos decimales (`"-18.00"`, `"10.00"`). */
const diferenciaDe = (cobrado: string, calculado: string): string => {
  const centimos = BigInt(Math.round(Number(cobrado) * 100)) - BigInt(Math.round(Number(calculado) * 100));
  const absoluto = centimos < 0n ? -centimos : centimos;
  return `${centimos < 0n ? '-' : ''}${absoluto / 100n}.${String(absoluto % 100n).padStart(2, '0')}`;
};

export interface FiltroR9 {
  desde: string;
  hasta: string;
  ajustadoPorId?: string;
}

/** R9 (039, criterio 12): los cobros ajustados del rango (ingresos de cajas con fecha en el rango), por fecha, hora y número. */
export function ajustesEsperadosR9(a: Academia033b, f: FiltroR9): AjusteModelo[] {
  return cobrosOrdenados(a.movimientos)
    .filter(
      (m) =>
        m.ajuste !== null &&
        enRango(m.fecha, f) &&
        (f.ajustadoPorId === undefined || m.ajuste.por.id === f.ajustadoPorId),
    )
    .map((m) => {
      const ajuste = m.ajuste as NonNullable<MovimientoModelo['ajuste']>;
      return {
        fecha: m.fecha,
        alumno: {
          nombres: (m.alumno as { nombres: string }).nombres,
          apellidos: (m.alumno as { apellidos: string }).apellidos,
        },
        concepto: m.concepto,
        metodo: m.metodo,
        montoCalculado: ajuste.montoCalculado,
        montoCobrado: m.monto,
        diferencia: diferenciaDe(m.monto, ajuste.montoCalculado),
        motivo: ajuste.motivo,
        ajustadoPor: ajuste.por,
      };
    });
}

/** Los totales de R9 para esos filtros (los mismos que R1 trae en `ajustes`). */
export function totalesEsperadosR9(a: Academia033b, f: FiltroR9): TotalesDeAjustes {
  return totalesDeAjustes(
    a.movimientos.filter(
      (m) =>
        m.ajuste !== null &&
        enRango(m.fecha, f) &&
        (f.ajustadoPorId === undefined || m.ajuste.por.id === f.ajustadoPorId),
    ),
  );
}

/** Una fila por persona que ajustó, por apellidos y nombres. */
export function porPersonaEsperadoR9(a: Academia033b, f: FiltroR9) {
  const personas = new Map(ajustesEsperadosR9(a, f).map((u) => [u.ajustadoPor.id, u.ajustadoPor]));
  return [...personas.values()]
    .sort((x, y) => clavePorPersona(x).localeCompare(clavePorPersona(y)))
    .map((p) => ({
      ajustadoPor: { nombres: p.nombres, apellidos: p.apellidos },
      ...totalesEsperadosR9(a, { ...f, ajustadoPorId: p.id }),
    }));
}

/** R14 (criterio 31): los pagos `CANCELADO` con periodo en el rango de meses (y del entrenador, si se pide). */
export function pagosEsperadosR14(
  a: Academia033b,
  f: { desde: string; hasta: string; entrenadorId?: string },
): PagoEntrenadorModelo[] {
  return a.pagosEntrenadores.filter(
    (p) =>
      p.estado === 'CANCELADO' &&
      enRango(p.periodo, f) &&
      (f.entrenadorId === undefined || p.entrenador.id === f.entrenadorId),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// El JSON contra el modelo
// ---------------------------------------------------------------------------------------------------------------------

const instanteDe = (valor: unknown): number => new Date(String(valor)).getTime();
const clavePorPersona = (p: { apellidos: string; nombres: string }): string => `${p.apellidos} ${p.nombres}`;

function comprobarCabecera(
  cuerpo: Objeto,
  esperado: { reporte: ReporteDe033b; desde: string; hasta: string; alcance: Alcance },
  contexto: string,
): void {
  expect(cuerpo['reporte'], contexto).toBe(NOMBRE_DE_REPORTE_033B[esperado.reporte]);
  expect(cuerpo['desde'], contexto).toBe(esperado.desde);
  expect(cuerpo['hasta'], contexto).toBe(esperado.hasta);
  expect(cuerpo['alcance'], contexto).toBe(esperado.alcance);
  expect(Number.isNaN(instanteDe(cuerpo['generadoEn'])), `${contexto}: generadoEn`).toBe(false);
}

/** R8 contra el modelo: forma exacta, filas en orden y totales. Con `estado` no se mira `totales` (la spec no dice si cuentan lo filtrado). */
export function comprobarR8(cuerpo: Objeto, a: Academia033b, f: FiltroR8, alcance: Alcance, contexto = 'R8'): void {
  expect(claves(cuerpo), contexto).toEqual(CLAVES_R8);
  comprobarCabecera(cuerpo, { reporte: 'pagos-yape-transferencia', desde: f.desde, hasta: f.hasta, alcance }, contexto);
  if (f.estado === undefined) expect(cuerpo['filtros'], `${contexto}: sin filtros`).toBeNull();
  const esperados = pagosEsperadosR8(a, f);
  const pagos = cuerpo['pagos'] as Objeto[];
  expect(
    pagos.map((p) => p['numeroOperacion']),
    `${contexto}: los pagos, en orden de envío`,
  ).toEqual(esperados.map((p) => p.numeroOperacion));
  for (const [i, esperado] of esperados.entries()) {
    const pago = pagos[i] as Objeto;
    const donde = `${contexto}: ${esperado.clave}`;
    expect(claves(pago), donde).toEqual(CLAVES_DE_PAGO_R8);
    expect(instanteDe(pago['enviadoEn']), `${donde}: enviadoEn`).toBe(esperado.enviadoEn.getTime());
    expect(pago['metodo'], donde).toBe(esperado.metodo);
    expect(pago['estado'], donde).toBe(esperado.estado);
    expect(pago['monto'], donde).toBe(esperado.monto);
    expect(pago['persona'], donde).toEqual({ nombres: esperado.alumno.nombres, apellidos: esperado.alumno.apellidos });
    expect(pago['concepto'], donde).toBe('INSCRIPCION');
    expect(pago['periodo'], donde).toEqual(periodoDe(esperado.mes));
    expect(pago['fechaOperacion'], donde).toBe(esperado.fechaOperacion);
    if (esperado.estado === 'RECHAZADO') {
      expect(pago['verificadoPor'], donde).toEqual({
        nombres: esperado.rechazadoPor?.nombres,
        apellidos: esperado.rechazadoPor?.apellidos,
      });
      expect(instanteDe(pago['verificadoEn']), `${donde}: verificadoEn`).toBe(esperado.verificadoEn?.getTime());
      expect(pago['motivoRechazo'], donde).toBe(esperado.motivo);
    } else {
      expect([pago['verificadoPor'], pago['verificadoEn'], pago['motivoRechazo']], donde).toEqual([null, null, null]);
    }
  }
  if (f.estado === undefined) {
    const pendientes = esperados.filter((p) => p.estado === 'PENDIENTE_VERIFICACION');
    const rechazados = esperados.filter((p) => p.estado === 'RECHAZADO');
    const totales = cuerpo['totales'] as Objeto;
    expect(claves(totales), `${contexto}: totales`).toEqual(CLAVES_DE_TOTALES_R8);
    expect(totales['pendientes'], `${contexto}: pendientes`).toEqual({
      cantidad: pendientes.length,
      monto: sumaDe(pendientes.map((p) => p.monto)),
    });
    expect(totales['rechazados'], `${contexto}: rechazados`).toEqual({
      cantidad: rechazados.length,
      monto: sumaDe(rechazados.map((p) => p.monto)),
    });
  }
}

/** R9 contra el modelo: forma exacta, los cobros ajustados, una fila por persona y los totales. */
export function comprobarR9(cuerpo: Objeto, a: Academia033b, f: FiltroR9, alcance: Alcance, contexto = 'R9'): void {
  expect(claves(cuerpo), contexto).toEqual(CLAVES_R9);
  comprobarCabecera(cuerpo, { reporte: 'ajustes-de-monto', desde: f.desde, hasta: f.hasta, alcance }, contexto);
  if (f.ajustadoPorId === undefined) expect(cuerpo['filtros'], `${contexto}: sin filtros`).toBeNull();
  const esperados = ajustesEsperadosR9(a, f);
  const filas = cuerpo['cobros'] as Objeto[];
  expect(
    filas.map((c) => [c['fecha'], c['motivo'], c['metodo'], c['montoCobrado']]),
    `${contexto}: los cobros ajustados, por fecha, hora y número`,
  ).toEqual(esperados.map((c) => [c.fecha, c.motivo, c.metodo, c.montoCobrado]));
  for (const [i, ajuste] of esperados.entries()) {
    const fila = filas[i] as Objeto;
    const donde = `${contexto}: cobro ${i + 1} (${ajuste.motivo})`;
    expect(claves(fila), donde).toEqual(CLAVES_DE_AJUSTE_R9);
    expect(fila['alumno'], donde).toEqual(ajuste.alumno);
    expect(typeof fila['plan'], `${donde}: plan`).toBe('string');
    expect(fila['periodo'], donde).toEqual(periodoDe('2026-11'));
    expect(fila['concepto'], donde).toBe(ajuste.concepto);
    expect(fila['montoCalculado'], donde).toBe(ajuste.montoCalculado);
    expect(fila['diferencia'], donde).toBe(ajuste.diferencia);
    expect(fila['ajustadoPor'], donde).toEqual({
      nombres: ajuste.ajustadoPor.nombres,
      apellidos: ajuste.ajustadoPor.apellidos,
    });
  }
  const porPersona = [...(cuerpo['porPersona'] as Objeto[])].sort((x, y) =>
    clavePorPersona(x['ajustadoPor'] as never).localeCompare(clavePorPersona(y['ajustadoPor'] as never)),
  );
  for (const fila of porPersona) expect(claves(fila), `${contexto}: porPersona`).toEqual(CLAVES_DE_PERSONA_R9);
  expect(porPersona, `${contexto}: una fila por quien ajustó`).toEqual(porPersonaEsperadoR9(a, f));
  expect(cuerpo['totales'], `${contexto}: totales`).toEqual(totalesEsperadosR9(a, f));
}

/** R14 contra el modelo: los pagos (sin fijar el orden de la 019), una fila por entrenador y los totales de cantidad y monto. */
export function comprobarR14(
  cuerpo: Objeto,
  a: Academia033b,
  f: { desde: string; hasta: string; entrenadorId?: string },
  contexto = 'R14',
): void {
  expect(claves(cuerpo), contexto).toEqual(CLAVES_R14);
  comprobarCabecera(
    cuerpo,
    { reporte: 'pagos-entrenadores', desde: f.desde, hasta: f.hasta, alcance: 'TODO' },
    contexto,
  );
  if (f.entrenadorId === undefined) expect(cuerpo['filtros'], `${contexto}: sin filtros`).toBeNull();
  const esperados = pagosEsperadosR14(a, f);
  const porClave = (p: { concepto: string; periodo: string }): string => `${p.periodo} ${p.concepto}`;
  const pagos = [...(cuerpo['pagos'] as Objeto[])].sort((x, y) =>
    porClave(x as never).localeCompare(porClave(y as never)),
  );
  const modelo = [...esperados].sort((x, y) => porClave(x).localeCompare(porClave(y)));
  expect(
    pagos.map((p) => porClave(p as never)),
    `${contexto}: los pagos cancelados del rango, sin los anulados`,
  ).toEqual(modelo.map(porClave));
  for (const [i, esperado] of modelo.entries()) {
    const pago = pagos[i] as Objeto;
    const donde = `${contexto}: ${esperado.concepto}`;
    expect(claves(pago), donde).toEqual(CLAVES_DE_PAGO_R14);
    expect(pago['periodo'], donde).toBe(esperado.periodo);
    expect(pago['fechaPago'], donde).toBe(esperado.fechaPago);
    expect(pago['entrenador'], donde).toEqual({
      nombres: esperado.entrenador.nombres,
      apellidos: esperado.entrenador.apellidos,
    });
    expect(pago['origen'], donde).toBe(esperado.origen);
    expect(pago['monto'], donde).toBe(esperado.monto);
    expect(pago['cajaFecha'], donde).toBe(esperado.cajaFecha);
    expect(pago['registradoPor'], donde).toEqual({
      nombres: esperado.registradoPor.nombres,
      apellidos: esperado.registradoPor.apellidos,
    });
  }
  const entrenadores = [...new Map(esperados.map((p) => [p.entrenador.id, p.entrenador])).values()].sort((x, y) =>
    clavePorPersona(x).localeCompare(clavePorPersona(y)),
  );
  const filas = cuerpo['porEntrenador'] as Objeto[];
  expect(filas, `${contexto}: una fila por entrenador, por apellidos`).toHaveLength(entrenadores.length);
  for (const [i, entrenador] of entrenadores.entries()) {
    const fila = filas[i] as Objeto;
    const suyos = esperados.filter((p) => p.entrenador.id === entrenador.id);
    expect(claves(fila), contexto).toEqual(CLAVES_DE_POR_ENTRENADOR_R14);
    expect(fila['entrenador'], contexto).toEqual({ nombres: entrenador.nombres, apellidos: entrenador.apellidos });
    expect(fila['cantidad'], contexto).toBe(suyos.length);
    expect(fila['monto'], contexto).toBe(sumaDe(suyos.map((p) => p.monto)));
  }
  const totales = cuerpo['totales'] as Objeto;
  expect(claves(totales), `${contexto}: totales`).toEqual(CLAVES_DE_TOTALES_R14);
  expect(totales['cantidad'], contexto).toBe(esperados.length);
  expect(totales['monto'], contexto).toBe(sumaDe(esperados.map((p) => p.monto)));
}

/** El reporte de R8 sin una sola fila: todo en cero (criterios 5 y 6). */
export function comprobarR8EnCero(cuerpo: Objeto | null, contexto: string): void {
  expect(cuerpo, contexto).not.toBeNull();
  const r8 = cuerpo as Objeto;
  expect(r8['pagos'], contexto).toEqual([]);
  expect(r8['totales'], contexto).toEqual({
    pendientes: { cantidad: 0, monto: '0.00' },
    rechazados: { cantidad: 0, monto: '0.00' },
  });
}

export function comprobarR9EnCero(cuerpo: Objeto | null, contexto: string): void {
  expect(cuerpo, contexto).not.toBeNull();
  const r9 = cuerpo as Objeto;
  expect(r9['cobros'], contexto).toEqual([]);
  expect(r9['porPersona'], contexto).toEqual([]);
  expect(r9['totales'], contexto).toEqual({
    cantidad: 0,
    montoCalculado: '0.00',
    rebajas: '0.00',
    recargos: '0.00',
    montoCobrado: '0.00',
  });
}

export function comprobarR14EnCero(cuerpo: Objeto | null, contexto: string): void {
  expect(cuerpo, contexto).not.toBeNull();
  const r14 = cuerpo as Objeto;
  expect(r14['pagos'], contexto).toEqual([]);
  expect(r14['porEntrenador'], contexto).toEqual([]);
  const totales = r14['totales'] as Objeto;
  expect(totales['cantidad'], contexto).toBe(0);
  expect(totales['monto'], contexto).toBe('0.00');
  expect(numeroDe(totales['desdeCaja']), `${contexto}: desdeCaja`).toBe(0);
  expect(numeroDe(totales['externo']), `${contexto}: externo`).toBe(0);
}

// ---------------------------------------------------------------------------------------------------------------------
// El Excel contra el JSON (criterio 34)
// ---------------------------------------------------------------------------------------------------------------------

const PALABRAS: Readonly<Record<string, string>> = {
  YAPE: 'yape',
  TRANSFERENCIA: 'transferencia',
  EFECTIVO: 'efectivo',
  INSCRIPCION: 'inscripcion',
  PENDIENTE_VERIFICACION: 'pendiente',
  RECHAZADO: 'rechazad',
};

const CODIGOS_CRUDOS =
  /^(PENDIENTE_VERIFICACION|RECHAZADO|YAPE|TRANSFERENCIA|INSCRIPCION|MENSUALIDAD|CLASE_PARTICULAR|DESDE_CAJA|EXTERNO|CANCELADO|ANULADO|PORCENTAJE|MONTO_FIJO|EFECTIVO)$/;

function sinCodigosCrudos(fila: { celdas: { valor: ExcelJS.CellValue }[] }, contexto: string): void {
  for (const celda of fila.celdas) {
    if (typeof celda.valor === 'string')
      expect(celda.valor, `${contexto}: los estados, métodos y tipos van en palabras`).not.toMatch(CODIGOS_CRUDOS);
  }
}

function filaConTodo(textoDeLaFilaLeida: string, textos: readonly (string | undefined)[], contexto: string): void {
  const texto = sinTildes(textoDeLaFilaLeida);
  for (const parte of textos) {
    if (parte !== undefined) expect(texto, `${contexto}: «${parte}»`).toContain(sinTildes(parte));
  }
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
/** «Noviembre de 2026» (criterio 33 b); septiembre también se acepta como «setiembre». */
export function mesEnPalabras(mes: string): RegExp {
  const nombre = MESES[Number(mes.slice(5, 7)) - 1] as string;
  const alternativas = nombre === 'septiembre' ? '(septiembre|setiembre)' : nombre;
  return new RegExp(`${alternativas} de ${mes.slice(0, 4)}`);
}

export function comprobarExcelDeR8(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, HOJAS_033B['pagos-yape-transferencia']);
  comprobarQueLosMontosSonNumeros(libro);
  const pagos = json['pagos'] as Objeto[];
  const filas = filasDeDatos(hojaDe(libro, 'Pagos'));
  expect(filas, 'Pagos: una fila por pago, sin filas de más ni de menos').toHaveLength(pagos.length);
  for (const [i, pago] of pagos.entries()) {
    const fila = filas[i] as (typeof filas)[number];
    const contexto = `Pagos, fila ${i + 1}`;
    expect(montosDeLaFila(fila), `${contexto}: el monto`).toEqual([numeroDe(pago['monto'])]);
    const lima = new Date(instanteDe(pago['enviadoEn']) - 5 * 3_600_000).toISOString().slice(0, 10);
    expect(fechasDeLaFila(fila), `${contexto}: la fecha de envío en Lima`).toContain(lima);
    const quien = pago['persona'] as Objeto;
    const rechazo = pago['verificadoPor'] as Objeto | null;
    filaConTodo(
      textoDeLaFila(fila),
      [
        PALABRAS[String(pago['metodo'])],
        PALABRAS[String(pago['estado'])],
        PALABRAS[String(pago['concepto'])],
        String(quien['nombres']),
        String(quien['apellidos']),
        String(pago['numeroOperacion']),
        rechazo ? String(rechazo['nombres']) : undefined,
        rechazo ? String(rechazo['apellidos']) : undefined,
        typeof pago['motivoRechazo'] === 'string' ? pago['motivoRechazo'] : undefined,
      ],
      contexto,
    );
    sinCodigosCrudos(fila, contexto);
  }
  const totales = json['totales'] as { pendientes: Objeto; rechazados: Objeto };
  const delResumen = filasDeDatos(hojaDe(libro, 'Totales'));
  const montos = delResumen.flatMap((fila) => montosDeLaFila(fila));
  expect(ordenados(montos), 'Totales: los montos de pendientes y de rechazados').toEqual(
    ordenados([numeroDe(totales.pendientes['monto']), numeroDe(totales.rechazados['monto'])]),
  );
  const texto = sinTildes(delResumen.map(textoDeLaFila).join('\n'));
  expect(texto, 'Totales: pendientes').toContain('pendiente');
  expect(texto, 'Totales: rechazados').toContain('rechazad');
}

export function comprobarExcelDeR9(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, HOJAS_033B['ajustes-de-monto']);
  comprobarQueLosMontosSonNumeros(libro);
  const porPersona = json['porPersona'] as Objeto[];
  const filasDePersonas = filasDeDatos(hojaDe(libro, 'Por persona'), 3);
  expect(filasDePersonas, 'Por persona: una fila por quien ajustó, sin filas de más ni de menos').toHaveLength(
    porPersona.length,
  );
  for (const [i, persona] of porPersona.entries()) {
    const fila = filasDePersonas[i] as (typeof filasDePersonas)[number];
    const quien = persona['ajustadoPor'] as Objeto;
    const contexto = `Por persona, fila ${i + 1}`;
    const esperados = ordenados(
      ['montoCalculado', 'rebajas', 'recargos', 'montoCobrado'].map((campo) => numeroDe(persona[campo])),
    );
    expect(contieneNumeros(montosDeLaFila(fila), esperados).falta, `${contexto}: las cuatro sumas`).toEqual([]);
    filaConTodo(textoDeLaFila(fila), [String(quien['nombres']), String(quien['apellidos'])], contexto);
    sinCodigosCrudos(fila, contexto);
  }
  const cobros = json['cobros'] as Objeto[];
  const filasDeAjustes = filasDeDatos(hojaDe(libro, 'Ajustes'), 3);
  expect(filasDeAjustes, 'Ajustes: una fila por cobro, sin filas de más ni de menos').toHaveLength(cobros.length);
  for (const [i, cobro] of cobros.entries()) {
    const fila = filasDeAjustes[i] as (typeof filasDeAjustes)[number];
    const contexto = `Ajustes, fila ${i + 1}`;
    const esperados = [numeroDe(cobro['montoCalculado']), numeroDe(cobro['montoCobrado'])];
    expect(contieneNumeros(montosDeLaFila(fila), esperados).falta, `${contexto}: calculado y cobrado`).toEqual([]);
    expect(fechasDeLaFila(fila), `${contexto}: la fecha de la caja`).toContain(String(cobro['fecha']));
    const alumno = cobro['alumno'] as Objeto;
    const quien = cobro['ajustadoPor'] as Objeto;
    filaConTodo(
      textoDeLaFila(fila),
      [
        String(cobro['motivo']),
        String(alumno['nombres']),
        String(alumno['apellidos']),
        String(quien['apellidos']),
        PALABRAS[String(cobro['metodo'])],
      ],
      contexto,
    );
    sinCodigosCrudos(fila, contexto);
  }
}

export function comprobarExcelDeR14(libro: ExcelJS.Workbook, json: Objeto): void {
  comprobarHojas(libro, HOJAS_033B['pagos-entrenadores']);
  comprobarQueLosMontosSonNumeros(libro);
  const pagos = json['pagos'] as Objeto[];
  const filas = filasDeDatos(libro.getWorksheet('Pagos') as ExcelJS.Worksheet);
  expect(filas, 'Pagos: una fila por pago, sin filas de más ni de menos').toHaveLength(pagos.length);
  for (const [i, pago] of pagos.entries()) {
    const fila = filas[i] as (typeof filas)[number];
    const contexto = `Pagos, fila ${i + 1}`;
    expect(montosDeLaFila(fila), `${contexto}: el monto`).toEqual([numeroDe(pago['monto'])]);
    expect(fechasDeLaFila(fila), `${contexto}: la fecha de pago`).toContain(String(pago['fechaPago']));
    const entrenador = pago['entrenador'] as Objeto;
    const registrado = pago['registradoPor'] as Objeto;
    filaConTodo(
      textoDeLaFila(fila),
      [
        String(entrenador['nombres']),
        String(entrenador['apellidos']),
        String(pago['concepto']),
        String(registrado['nombres']),
      ],
      contexto,
    );
    expect(sinTildes(textoDeLaFila(fila)), `${contexto}: el periodo como mes en palabras`).toMatch(
      mesEnPalabras(String(pago['periodo'])),
    );
    sinCodigosCrudos(fila, contexto);
  }
  const porEntrenador = json['porEntrenador'] as Objeto[];
  const filasPorEntrenador = filasDeDatos(libro.getWorksheet('Por entrenador') as ExcelJS.Worksheet);
  expect(filasPorEntrenador, 'Por entrenador: una fila por entrenador').toHaveLength(porEntrenador.length);
  for (const [i, fila] of porEntrenador.entries()) {
    const leida = filasPorEntrenador[i] as (typeof filasPorEntrenador)[number];
    const entrenador = fila['entrenador'] as Objeto;
    expect(montosDeLaFila(leida), `Por entrenador, fila ${i + 1}: el monto`).toEqual([numeroDe(fila['monto'])]);
    filaConTodo(
      textoDeLaFila(leida),
      [String(entrenador['nombres']), String(entrenador['apellidos'])],
      `Por entrenador, fila ${i + 1}`,
    );
  }
}

export function comprobarExcelDe033b(reporte: ReporteDe033b, libro: ExcelJS.Workbook, json: Objeto): void {
  if (reporte === 'pagos-yape-transferencia') comprobarExcelDeR8(libro, json);
  if (reporte === 'ajustes-de-monto') comprobarExcelDeR9(libro, json);
  if (reporte === 'pagos-entrenadores') comprobarExcelDeR14(libro, json);
}
