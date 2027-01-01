// spec: 036-auditoria-avanzada (pruebas protegidas)
// Actualizada por la 047a (spec 047-carnets, criterio 14 y «Pruebas protegidas existentes que cambian»; D-44 punto 2, aprobada por Bryan el 30/12/2026): suma la muestra de `ENTRENADOR_FOTO_ACTUALIZADA` (de 74 a 75 muestras y de 76 a 77 operaciones). No se quitó ni se cambió nada más.
// Actualizada por la 047b (spec 047-carnets, criterio 35, DT-7, DT-11 y «Pruebas protegidas existentes que cambian»; D-44 punto 9, aprobada por Bryan el 30/12/2026): suma la muestra de `CARNETS_DESCARGADOS` (de 75 a 76 muestras y de 77 a 78 operaciones), con los datos `alumnos`, `entrenadores`, `parte` y `partes`. No se quitó ni se cambió nada más.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppReportes } from '../../utilidades/reportes';
import { OPERACIONES, operacion } from './catalogo-de-la-spec';
import {
  CLAVES_DE_DETALLE,
  cerrarApp036,
  cookieDe,
  crearApp036,
  crearEscenario036,
  type Esperado,
  type Escenario036,
  esperarDatos,
  exigirRutas036,
  filaDe,
  IP_036,
  pedirDetalle,
  detalleDe,
  sembrar,
  sinCodigosNiIds,
  MARZO,
} from './utilidades';

// Criterios 11 y 13 (críticos; D-42 punto 6, RNF-05): una muestra de cada operación del catálogo, con la forma de datos que guarda hoy cada servicio,
// vista por el administrador en el detalle y en la lista.
//
// Lo que fija esta prueba y la spec no dice letra por letra (los nombres de los datos salen de la columna «Qué se ve»): el nombre de cada dato, que el
// orden de los datos no importa, que un dato del que el registro solo guarda el «antes» puede ir como valor o como «antes» con después «Sin dato», y
// que un dato compuesto (listas, cierre de caja, horarios, cupos) puede repartirse en varios datos con tal de que sus textos estén. En las operaciones
// sin `flexible`, ningún otro dato. `fechaHora` es un instante ISO. «Antes» ausente (no vacío) cuando la operación no lo guarda.

// Actualizada por la 048a (spec 048-apariencia-academia, criterios 7 y 20): suma la muestra de `COLORES_DE_ACADEMIA_CAMBIADOS` (los dos colores antes y después,
// «Por defecto» si es nulo) y los dos totales suben en uno. No se quitó ni se cambió nada más.
// Actualizada por la 048b (spec 048-apariencia-academia, criterios 21 y 28; D-48): suma las muestras de
// `FONDO_DE_ACADEMIA_ACTUALIZADO` y `FONDO_DE_ACADEMIA_QUITADO` y los totales pasan de 76 a 78 muestras y de 78 a 80 operaciones. No se quitó ni se cambió nada más.

// Unión de la 047b con la 048a (31/12/2026): cada una sumó una operación, así que quedan 77 muestras y 79 operaciones. No se quitó ni se cambió nada más.
// Unión de la 047b con la 048b (31/12/2026): la 048b sumó otra, así que quedan 79 muestras y 81 operaciones. No se quitó ni se cambió nada más.
// Actualizada por la 049 (spec 049-limite-alumnos, criterio 25; D-47): suma la muestra de `LIMITE_DE_ALUMNOS_CAMBIADO` (el límite antes y después, «Sin límite» si es nulo) y quedan 80 muestras y 82 operaciones. No se quitó ni se cambió nada más.

const PERSONAL = /^Rosa Alvarez$/;
const FECHA_HECHO = '2027-03-08T15:00:00.000Z';

type Mundo = Escenario036;
interface Muestra {
  accion: string;
  registro: (m: Mundo) => {
    entidad: string;
    entidadId: string | null;
    antes?: unknown;
    despues?: unknown;
    motivo?: string;
    actorTipo?: 'USUARIO' | 'PUBLICO' | 'SISTEMA';
    actorId?: string | null;
  };
  datos: Esperado[];
  flexible?: boolean;
  /** Textos que deben estar entre los «antes» o entre los «después», juntos. */
  contiene?: { antes?: (string | RegExp)[]; despues?: (string | RegExp)[] };
  /** Nombres que deben verse en algún sitio del detalle (en «sobre» o en un dato). */
  nombrados?: string[];
  sobre?: string | RegExp;
  /** «Solo de quién»: puede no haber datos; si los hay, solo dicen ese nombre. */
  soloNombre?: string;
  /** La fila lleva al alumno Camila Huaman. */
  alumno?: boolean;
}

const cambio = (dato: string | RegExp, antes: string | RegExp, despues: string | RegExp): Esperado => ({
  dato,
  antes,
  despues,
});
const valor = (dato: string | RegExp, despues: string | RegExp): Esperado => ({ dato, despues });
const soloAntes = (dato: string | RegExp, despues: string | RegExp): Esperado => ({ dato, despues, soloAntes: true });

const horario = (dia: number, hora: string, nivel = 'BASICO') => ({ diaSemana: dia, horaInicio: hora, nivel });
const PLAN = {
  nombre: 'Plan dos veces',
  vecesPorSemana: 2,
  clasesPorMes: 8,
  duracionMinutos: 60,
  precio: '120.00',
  diasPermitidos: [1, 3],
  franjasPermitidas: ['18:00'],
  nivelesAplicables: ['BASICO'],
  vigenciaInicio: null,
  vigenciaFin: null,
  activo: true,
};
const PERIODO = { desde: '2027-03', hasta: '2027-03', cantidad: 1 };

const resolucion = (
  accion: string,
  entidad: string,
  id: (m: Mundo) => string,
  estadoAntes: string,
  estadoDespues: string,
  palabras: [string | RegExp, string | RegExp],
  motivo?: string,
): Muestra => ({
  accion,
  registro: (m) => ({
    entidad,
    entidadId: id(m),
    motivo,
    antes: { estado: estadoAntes },
    despues: { estado: estadoDespues, alumnoId: m.x.alumnoId, entrenadorId: m.entrenadorA.id },
  }),
  datos: [cambio('Estado', ...palabras), valor('Entrenador', 'Mario Castro')],
  alumno: true,
});

const MUESTRAS: Muestra[] = [
  // --- Caja ---
  {
    accion: 'CAJA_ABIERTA',
    registro: (m) => ({
      entidad: 'caja',
      entidadId: m.cajaId,
      despues: { fecha: '2027-03-08', montoInicial: '50.00' },
    }),
    datos: [valor('Fecha', '08/03/2027'), valor('Monto inicial', 'S/ 50.00')],
  },
  {
    accion: 'CAJA_INGRESO_REGISTRADO',
    registro: (m) => ({
      entidad: 'movimiento_caja',
      entidadId: m.x.movimientoId,
      despues: {
        cajaId: m.cajaId,
        numero: 3,
        concepto: 'MENSUALIDAD',
        metodo: 'EFECTIVO',
        monto: '120.00',
        alumnoId: m.x.alumnoId,
        pagoId: randomUUID(),
      },
    }),
    datos: [
      valor('Caja', /08\/03\/2027/),
      valor('Número', '3'),
      valor('Concepto', 'Mensualidad'),
      valor('Método', 'Efectivo'),
      valor('Monto', 'S/ 120.00'),
      valor('Alumno', 'Camila Huaman'),
    ],
    alumno: true,
  },
  {
    accion: 'CAJA_EGRESO_REGISTRADO',
    registro: (m) => ({
      entidad: 'movimiento_caja',
      entidadId: randomUUID(),
      despues: { cajaId: m.cajaId, numero: 4, descripcion: 'Compra de cloro', monto: '30.00', comprobante: 'B001-123' },
    }),
    datos: [
      valor('Caja', /08\/03\/2027/),
      valor('Número', '4'),
      valor('Descripción', 'Compra de cloro'),
      valor('Monto', 'S/ 30.00'),
      valor('Comprobante', 'B001-123'),
    ],
  },
  {
    accion: 'CAJA_AJUSTE_REGISTRADO',
    registro: (m) => ({
      entidad: 'movimiento_caja',
      entidadId: randomUUID(),
      motivo: 'Faltó registrar un sobre',
      despues: { cajaId: m.cajaId, numero: 5, tipo: 'INGRESO', monto: '20.00', cajaCorregidaId: m.cajaCorregidaId },
    }),
    datos: [
      valor('Caja', /08\/03\/2027/),
      valor('Número', '5'),
      valor(/suma|resta|tipo|movimiento/i, /^Suma/),
      valor('Monto', 'S/ 20.00'),
      valor(/caja (que corrige|corregida)/i, /05\/03\/2027/),
    ],
  },
  {
    accion: 'CAJA_CERRADA',
    registro: (m) => ({
      entidad: 'caja',
      entidadId: m.cajaId,
      despues: {
        numeroCierre: 1,
        esperado: { efectivo: '150.00', yape: '40.00', transferencia: '0.00' },
        desglose: {
          moneda010: 0,
          moneda020: 0,
          moneda050: 0,
          moneda1: 0,
          moneda2: 0,
          moneda5: 1,
          billete10: 0,
          billete20: 2,
          billete50: 2,
          billete100: 0,
          billete200: 0,
        },
        montoDeclarado: '145.50',
        diferencia: '-4.50',
        declaradoYape: '40.00',
        declaradoTransferencia: '0.00',
        diferenciaYape: '0.00',
        diferenciaTransferencia: '0.00',
        diferenciaTotal: '-4.50',
        resultado: 'FALTANTE',
        recibidoPor: 'Rosa Alvarez',
        observacion: 'Faltó un billete',
        tardio: false,
      },
    }),
    datos: [
      valor(/cierre/i, '1'),
      valor(/resultado/i, 'Faltante'),
      valor(/recib/i, 'Rosa Alvarez'),
      valor(/observaci/i, 'Faltó un billete'),
      valor(/tard/i, 'No'),
    ],
    flexible: true,
    contiene: { despues: ['S/ 150.00', 'S/ 40.00', 'S/ 145.50', /4\.50/] },
  },

  // --- Pagos ---
  {
    accion: 'PAGO_REGISTRADO',
    registro: (m) => ({
      entidad: 'pago',
      entidadId: m.x.pagoId,
      despues: {
        cobroId: m.x.cobroId,
        periodo: PERIODO,
        clasesDescontadas: 2,
        metodo: 'EFECTIVO',
        monto: '120.00',
        concepto: 'MENSUALIDAD',
        numeroTicket: 15,
      },
    }),
    datos: [
      valor('Concepto', 'Mensualidad'),
      valor('Método', 'Efectivo'),
      valor('Monto', 'S/ 120.00'),
      valor(/ticket/i, /15$/),
      valor(/^Meses/, 'Marzo de 2027'),
      valor(/descontadas/i, '2'),
    ],
    alumno: true,
  },
  {
    accion: 'PAGO_COMPROBANTE_REGISTRADO',
    registro: (m) => ({
      entidad: 'pago',
      entidadId: m.x.pagoId,
      despues: {
        matriculaId: m.x.matriculaId,
        metodo: 'YAPE',
        monto: '120.00',
        numeroOperacionNormalizado: '12345678901',
        fechaOperacion: '2027-03-07',
      },
    }),
    datos: [
      valor('Método', 'Yape'),
      valor('Monto', 'S/ 120.00'),
      valor(/n(ú|u)mero.*operaci|operaci.*n(ú|u)mero/i, '12345678901'),
      valor(/fecha.*operaci/i, '07/03/2027'),
    ],
    alumno: true,
  },
  {
    // El registro no guarda concepto, método ni monto: salen del pago, que ya no cambia.
    accion: 'PAGO_APROBADO',
    registro: (m) => ({
      entidad: 'pago',
      entidadId: m.x.pagoId,
      antes: { estado: 'PENDIENTE_VERIFICACION' },
      despues: {
        estado: 'CONFIRMADO',
        numeroTicket: 16,
        cobroId: m.x.cobroId,
        periodo: PERIODO,
        clasesDescontadas: 1,
      },
    }),
    datos: [
      cambio('Estado', /^(Pendiente de verificación|En verificación)$/, 'Confirmado'),
      valor('Concepto', 'Inscripción'),
      valor('Método', 'Yape'),
      valor('Monto', 'S/ 130.00'),
      valor(/ticket/i, /16$/),
      valor(/^Meses/, 'Marzo de 2027'),
      valor(/descontadas/i, '1'),
    ],
    sobre: 'Pago de marzo de 2027',
    alumno: true,
  },
  {
    accion: 'PAGO_RECHAZADO',
    registro: (m) => ({
      entidad: 'pago',
      entidadId: m.x.pagoId,
      motivo: 'La imagen no se lee',
      antes: { estado: 'PENDIENTE_VERIFICACION' },
      despues: { estado: 'RECHAZADO' },
    }),
    datos: [
      cambio('Estado', /^(Pendiente de verificación|En verificación)$/, 'Rechazado'),
      valor('Concepto', 'Inscripción'),
      valor('Método', 'Yape'),
      valor('Monto', 'S/ 130.00'),
    ],
    alumno: true,
  },
  {
    accion: 'RENOVACION_REGISTRADA',
    registro: (m) => ({
      entidad: 'matricula',
      entidadId: m.x.matriculaId,
      despues: {
        mes: '2027-04',
        planId: m.planId,
        horario: [
          { diaSemana: 1, horaInicio: '18:00' },
          { diaSemana: 3, horaInicio: '18:00' },
        ],
        clasesTotales: 8,
        montoCalculado: '120.00',
        total: '100.00',
        metodo: 'YAPE',
        conPrioridad: true,
      },
    }),
    datos: [
      valor(/^Mes(es)?$/, 'Abril de 2027'),
      valor('Plan', 'Plan dos veces'),
      valor('Horario', /(?=.*Lunes 18:00)(?=.*Miércoles 18:00)/),
      valor('Clases', '8'),
      valor(/calculado/i, 'S/ 120.00'),
      valor('Total', 'S/ 100.00'),
      valor('Método', 'Yape'),
      valor(/prioridad|conserv/i, 'Sí'),
    ],
    alumno: true,
  },
  {
    accion: 'MESES_PAGADOS_LIBERADOS',
    registro: (m) => ({
      entidad: 'alumno',
      entidadId: m.x.alumnoId,
      motivo: 'Viaja al extranjero',
      despues: { desde: '2027-05', meses: ['2027-05', '2027-06'], matriculaIds: [randomUUID(), randomUUID()] },
    }),
    datos: [valor(/desde/i, 'Mayo de 2027'), valor(/^Meses/, /junio de 2027/i)],
    flexible: true,
    contiene: { despues: [/mayo/i] },
    alumno: true,
  },
  {
    accion: 'PAGO_ENTRENADOR_REGISTRADO',
    registro: (m) => ({
      entidad: 'pago_entrenador',
      entidadId: m.pagoEntrenadorId,
      despues: {
        entrenadorId: m.entrenadorA.id,
        periodo: '2027-02',
        monto: '1200.00',
        fechaPago: '2027-03-05',
        concepto: 'Sueldo de febrero',
        origen: 'DESDE_CAJA',
        movimientoCajaId: randomUUID(),
      },
    }),
    datos: [
      valor('Entrenador', 'Mario Castro'),
      valor(/periodo/i, 'Febrero de 2027'),
      valor('Monto', /^S\/ 1,?200\.00$/),
      valor('Fecha', '05/03/2027'),
      valor('Concepto', 'Sueldo de febrero'),
      valor(/caja|origen/i, /^(Sí|Desde la caja)$/),
    ],
  },
  {
    accion: 'PAGO_ENTRENADOR_ANULADO',
    registro: (m) => ({
      entidad: 'pago_entrenador',
      entidadId: m.pagoEntrenadorId,
      motivo: 'Se registró dos veces',
      antes: { estado: 'CANCELADO' },
      despues: { estado: 'ANULADO' },
    }),
    datos: [cambio('Estado', /^(Cancelado|Pagado)$/, 'Anulado')],
    nombrados: ['Mario Castro'],
  },

  // --- Ajustes de monto (el ejemplo del criterio 11) ---
  {
    accion: 'MATRICULA_MONTO_AJUSTADO',
    registro: (m) => ({
      entidad: 'cobro',
      entidadId: m.x.cobroId,
      motivo: 'Descuento por hermanos',
      antes: { montoAjustado: null, total: '120.00' },
      despues: { montoAjustado: '100.00', total: '100.00' },
    }),
    datos: [cambio('Monto ajustado', 'Sin ajuste', 'S/ 100.00'), cambio('Total', 'S/ 120.00', 'S/ 100.00')],
    alumno: true,
  },

  // --- Horarios y clases del alumno ---
  {
    accion: 'MATRICULA_HORARIO_CAMBIADO',
    registro: (m) => ({
      entidad: 'matricula',
      entidadId: m.x.matriculaId,
      motivo: 'Cambia de turno',
      antes: { horario: [horario(1, '18:00')] },
      despues: { horario: [horario(2, '19:00'), horario(4, '19:00')] },
    }),
    datos: [],
    flexible: true,
    contiene: { antes: ['Lunes 18:00'], despues: ['Martes 19:00', 'Jueves 19:00'] },
    alumno: true,
  },
  {
    accion: 'CLASES_EXTRA_ASIGNADAS',
    registro: (m) => ({
      entidad: 'matricula',
      entidadId: m.x.matriculaId,
      despues: {
        alumnoId: m.x.alumnoId,
        clases: [
          { recuperacionAgendadaId: randomUUID(), claseId: m.claseId, fecha: '2027-03-10', horaInicio: '18:00' },
        ],
      },
    }),
    datos: [],
    flexible: true,
    contiene: { despues: ['10/03/2027', '18:00'] },
    alumno: true,
  },
  {
    accion: 'CLASES_EXTRA_QUITADAS',
    registro: (m) => ({
      entidad: 'matricula',
      entidadId: m.x.matriculaId,
      motivo: 'Cambio de horario',
      antes: { estado: 'AGENDADA' },
      despues: {
        estado: 'CANCELADA',
        alumnoId: m.x.alumnoId,
        clases: [
          { recuperacionAgendadaId: randomUUID(), claseId: m.claseId, fecha: '2027-03-10', horaInicio: '18:00' },
        ],
        causa: 'Cambio de horario',
        cierreId: m.cierreId,
      },
    }),
    datos: [cambio('Estado', /^(Agendada|Programada|Pendiente)$/, 'Cancelada')],
    flexible: true,
    contiene: { despues: ['10/03/2027', '18:00'] },
    alumno: true,
  },
  {
    accion: 'CLASES_RECUPERABLES_HABILITADAS',
    registro: (m) => ({
      entidad: 'clase_recuperable',
      entidadId: m.x.recuperableId,
      motivo: 'Faltó por viaje',
      despues: { alumnoId: m.x.alumnoId, mesOrigen: '2027-02', noUsadas: 3, cantidad: 2, fechaLimite: '2027-03-31' },
    }),
    datos: [
      valor(/origen/i, 'Febrero de 2027'),
      valor(/no usadas|sin usar/i, '3'),
      valor('Cantidad', '2'),
      valor(/l[ií]mite/i, '31/03/2027'),
    ],
    alumno: true,
  },
  {
    accion: 'CLASES_RECUPERABLES_ANULADAS',
    registro: (m) => ({
      entidad: 'clase_recuperable',
      entidadId: m.x.recuperableId,
      motivo: 'Se habilitó por error',
      antes: { estado: 'VIGENTE', cantidad: 2, usadas: 0 },
      despues: {
        estado: 'ANULADA',
        alumnoId: m.x.alumnoId,
        mesOrigen: '2027-02',
        cantidad: 2,
        fechaLimite: '2027-03-31',
      },
    }),
    datos: [
      cambio('Estado', 'Vigente', 'Anulada'),
      cambio('Cantidad', '2', '2'),
      soloAntes(/usadas/i, '0'),
      valor(/origen/i, 'Febrero de 2027'),
      valor(/l[ií]mite/i, '31/03/2027'),
    ],
    alumno: true,
  },
  {
    accion: 'RECUPERACION_AGENDADA',
    registro: (m) => ({
      entidad: 'clase_recuperable',
      entidadId: m.x.recuperableId,
      despues: { recuperacionAgendadaId: randomUUID(), claseId: m.claseId, fecha: '2027-03-10' },
    }),
    datos: [valor('Clase', /18:00/), valor('Fecha', '10/03/2027')],
    alumno: true,
  },
  {
    accion: 'RECUPERACION_AGENDADA_CANCELADA',
    registro: (m) => ({
      entidad: 'clase_recuperable',
      entidadId: m.x.recuperableId,
      motivo: 'Cierre del 12/03/2027: mantenimiento',
      antes: { estado: 'AGENDADA' },
      despues: {
        estado: 'CANCELADA',
        recuperacionAgendadaId: randomUUID(),
        claseId: m.claseId,
        fecha: '2027-03-10',
        cierreId: m.cierreId,
      },
    }),
    datos: [
      cambio('Estado', /^(Agendada|Programada|Pendiente)$/, 'Cancelada'),
      valor('Clase', /18:00/),
      valor('Fecha', '10/03/2027'),
      valor(/cierre/i, /12\/03\/2027/),
    ],
    alumno: true,
  },

  // --- Asistencia ---
  {
    accion: 'ASISTENCIA_POSTERIOR_REGISTRADA',
    registro: (m) => ({
      entidad: 'asistencia',
      entidadId: m.x.asistenciaId,
      motivo: 'Se olvidó marcar',
      despues: {
        alumnoId: m.x.alumnoId,
        claseId: m.claseId,
        fecha: '2027-03-01',
        horaLlegada: '18:05',
        estadoLlegada: 'PUNTUAL',
        faltaCubierta: true,
        recuperacion: true,
      },
    }),
    datos: [
      valor('Clase', /18:00/),
      valor('Fecha', '01/03/2027'),
      valor(/llegada|hora/i, '18:05'),
      valor(/puntual|estado/i, 'Puntual'),
      valor(/falta/i, 'Sí'),
      valor(/recupera|extra/i, /^(Sí|Recuperación)$/),
    ],
    alumno: true,
  },
  {
    accion: 'ASISTENCIA_FUERA_DE_HORARIO_AUTORIZADA',
    registro: (m) => ({
      entidad: 'asistencia',
      entidadId: m.x.asistenciaId,
      motivo: 'Llegó por trabajo',
      despues: {
        alumnoId: m.x.alumnoId,
        claseId: m.claseId,
        fecha: '2027-03-02',
        horaLlegada: '19:12',
        estadoLlegada: 'TARDE',
        metodo: 'QR',
        nivelDistinto: true,
        motivo: 'Llegó por trabajo',
        // La API guarda los ids de las faltas (020): se muestra cuántas son, nunca los ids.
        faltasCubiertas: ['7b0a0000-0000-4000-8000-0000000000f1'],
      },
    }),
    datos: [
      valor('Clase', /18:00/),
      valor('Fecha', '02/03/2027'),
      valor(/llegada|hora/i, '19:12'),
      valor(/puntual|estado/i, 'Tarde'),
      valor(/identific|método|metodo/i, /QR/),
      valor(/nivel/i, 'Sí'),
      valor(/falta/i, '1'),
    ],
    alumno: true,
  },
  {
    accion: 'PERMISO_SIN_PAGO_ACTIVADO',
    registro: (m) => ({
      entidad: 'alumno',
      entidadId: m.x.alumnoId,
      antes: { tope: null },
      despues: { mes: '2027-03', tope: 4 },
    }),
    datos: [cambio(/tope/i, 'Sin dato', '4'), valor('Mes', 'Marzo de 2027')],
    alumno: true,
  },
  {
    accion: 'PERMISO_SIN_PAGO_RETIRADO',
    registro: (m) => ({
      entidad: 'alumno',
      entidadId: m.x.alumnoId,
      antes: { mes: '2027-03', tope: 4, usadas: 1 },
    }),
    datos: [soloAntes('Mes', 'Marzo de 2027'), soloAntes(/tope/i, '4'), soloAntes(/usadas/i, '1')],
    alumno: true,
  },
  {
    accion: 'ASISTENCIAS_SIN_PAGO_AVISADAS',
    registro: (m) => ({
      entidad: 'alumno',
      entidadId: m.x.alumnoId,
      despues: { asistenciaIds: [randomUUID(), randomUUID()] },
    }),
    datos: [valor(/cu[aá]nt|clases|cantidad|avisad/i, '2')],
    alumno: true,
  },
  {
    accion: 'ASISTENCIA_ENTRENADOR_REGISTRADA',
    registro: (m) => ({
      entidad: 'asistencia_entrenador',
      entidadId: m.asistenciaEntrenadorId,
      motivo: 'Llegó sin su QR',
      despues: {
        entrenadorId: m.entrenadorA.id,
        claseId: m.claseId,
        fecha: '2027-03-08',
        horaInicio: '18:00',
        tipo: 'TITULAR',
        horaLlegada: '17:55',
        estadoLlegada: 'PUNTUAL',
      },
    }),
    datos: [
      valor('Clase', /18:00/),
      valor('Fecha', '08/03/2027'),
      valor(/titular|reemplazo|tipo/i, 'Titular'),
      valor(/llegada/i, '17:55'),
      valor(/puntual|estado/i, 'Puntual'),
    ],
    flexible: true,
    contiene: { despues: ['18:00'] },
    nombrados: ['Mario Castro'],
  },
  {
    accion: 'ASISTENCIA_ENTRENADOR_ANULADA',
    registro: (m) => ({
      entidad: 'asistencia_entrenador',
      entidadId: m.asistenciaEntrenadorId,
      motivo: 'Se leyó a otro',
      antes: { entrenadorId: m.entrenadorA.id, claseId: m.claseId, fecha: '2027-03-08', tipo: 'REEMPLAZO' },
    }),
    datos: [
      soloAntes('Clase', /18:00/),
      soloAntes('Fecha', '08/03/2027'),
      soloAntes(/titular|reemplazo|tipo/i, 'Reemplazo'),
    ],
    flexible: true,
    nombrados: ['Mario Castro'],
  },

  // --- Inscripciones ---
  {
    accion: 'SOLICITUD_INSCRIPCION_CREADA',
    registro: (m) => ({
      entidad: 'solicitud_inscripcion',
      entidadId: m.x.solicitudId,
      actorTipo: 'PUBLICO',
      actorId: null,
      despues: {
        codigo: m.x.codigo,
        planId: m.planId,
        horario: [{ diaSemana: 1, horaInicio: '18:00' }],
        mes: '2027-03',
        periodo: { desde: '2027-03', hasta: '2027-04', cantidad: 2 },
        clasesTotales: 16,
        montoCalculado: '240.00',
        menorDeEdad: true,
        reservaVenceEn: '2027-03-09T23:00:00.000Z',
      },
    }),
    datos: [
      valor('Plan', 'Plan dos veces'),
      valor('Horario', /Lunes 18:00/),
      valor(/^Meses/, /marzo.*abril de 2027/i),
      valor('Clases', '16'),
      valor(/calculado/i, 'S/ 240.00'),
      valor(/reserva|hasta/i, /09\/03\/2027/),
    ],
    alumno: true,
  },
  {
    accion: 'SOLICITUD_INSCRIPCION_CANCELADA',
    registro: (m) => ({
      entidad: 'solicitud_inscripcion',
      entidadId: m.x.solicitudId,
      motivo: 'La familia desistió',
      antes: { estado: 'PENDIENTE_PAGO' },
      despues: { estado: 'CANCELADA' },
    }),
    datos: [cambio('Estado', 'Pendiente de pago', 'Cancelada')],
    alumno: true,
  },

  // --- Datos del alumno ---
  {
    accion: 'ALUMNO_DATOS_EDITADOS',
    registro: (m) => ({
      entidad: 'alumno',
      entidadId: m.x.alumnoId,
      despues: {
        campos: ['alumno.direccion', 'fichaMedica.alergias', 'apoderado.telefono'],
        sesionesCerradas: false,
        pasaASerMenor: true,
        consentimientos: ['DATOS_PERSONALES', 'DESLINDE'],
      },
    }),
    datos: [valor(/sesi[oó]n/i, 'No'), valor(/menor/i, 'Sí'), valor(/consentimiento/i, /deslinde/i)],
    flexible: true,
    contiene: { despues: [/Direcci[oó]n/, /Alergias/, /apoderado/i] },
    alumno: true,
  },
  {
    accion: 'ALUMNO_FOTO_ACTUALIZADA',
    registro: (m) => ({
      entidad: 'alumno',
      entidadId: m.x.alumnoId,
      antes: { tieneFoto: false },
      despues: { tieneFoto: true, origen: 'PANEL_ALUMNO' },
    }),
    datos: [
      { dato: /foto/i, alternativas: [{ antes: 'No', despues: 'Sí' }, { despues: 'No' }] },
      valor(/desde|origen/i, /alumno|ficha|panel/i),
    ],
    alumno: true,
  },
  {
    accion: 'CONSENTIMIENTO_IMAGEN_REGISTRADO',
    registro: (m) => ({
      entidad: 'consentimientos',
      entidadId: m.x.consentimientoId,
      antes: { aceptado: true },
      despues: { aceptado: false, otorgadoPor: 'APODERADO', multimediaEliminada: 3 },
    }),
    datos: [cambio(/acept|permiso/i, 'Sí', 'No'), valor(/dio|otorg/i, /Apoderado/), valor(/fotos/i, '3')],
    alumno: true,
  },
  {
    accion: 'NIVEL_CAMBIADO',
    registro: (m) => ({
      entidad: 'alumno',
      entidadId: m.x.alumnoId,
      motivo: 'Avanzó rápido',
      antes: { nivel: 'BASICO' },
      despues: { nivel: 'INTERMEDIO', solicitudId: m.x.cambioNivelId },
    }),
    datos: [cambio('Nivel', 'Básico', 'Intermedio'), valor(/recomendaci/i, 'Sí')],
    alumno: true,
  },
  {
    accion: 'CUENTA_REACTIVADA',
    registro: (m) => ({
      entidad: 'alumno',
      entidadId: m.x.alumnoId,
      antes: { bloqueadaDesde: '2027-02-16' },
      despues: { pagadoHasta: '2027-03-31', permisoSinPago: true },
    }),
    datos: [soloAntes(/bloquead/i, '16/02/2027'), valor(/pagad/i, '31/03/2027'), valor(/permiso/i, 'Sí')],
    alumno: true,
  },
  {
    accion: 'CARNET_QR_REGENERADO',
    registro: (m) => ({
      entidad: 'alumno',
      entidadId: m.x.alumnoId,
      motivo: 'Perdió su carnet',
      antes: { qrGeneradoEn: '2027-01-10T15:00:00.000Z' },
      despues: { qrGeneradoEn: '2027-03-08T15:00:00.000Z' },
    }),
    datos: [cambio(/QR|fecha/, /10\/01\/2027/, /08\/03\/2027/)],
    alumno: true,
  },

  // --- Aprobaciones ---
  {
    accion: 'CAMBIO_NIVEL_RECHAZADO',
    registro: (m) => ({
      entidad: 'solicitud_cambio_nivel',
      entidadId: m.x.cambioNivelId,
      motivo: 'Todavía le cuesta respirar',
      antes: { estado: 'PENDIENTE' },
      despues: { estado: 'RECHAZADA' },
    }),
    datos: [cambio('Estado', 'Pendiente', 'Rechazada')],
    alumno: true,
  },
  resolucion('EVALUACION_CONFIRMADA', 'propuesta_evaluacion', (m) => m.x.evaluacionId, 'PENDIENTE', 'CONFIRMADA', [
    'Pendiente',
    'Confirmada',
  ]),
  resolucion(
    'EVALUACION_RECHAZADA',
    'propuesta_evaluacion',
    (m) => m.x.evaluacionId,
    'PENDIENTE',
    'RECHAZADA',
    ['Pendiente', 'Rechazada'],
    'Motivo que puede hablar de salud',
  ),
  resolucion('COMENTARIO_CONFIRMADO', 'comentario_alumno', (m) => m.x.comentarioId, 'PENDIENTE', 'CONFIRMADA', [
    'Pendiente',
    'Confirmada',
  ]),
  resolucion(
    'COMENTARIO_RECHAZADO',
    'comentario_alumno',
    (m) => m.x.comentarioId,
    'PENDIENTE',
    'RECHAZADA',
    ['Pendiente', 'Rechazada'],
    'Menciona su enfermedad',
  ),
  resolucion(
    'COMENTARIO_ANULADO',
    'comentario_alumno',
    (m) => m.x.comentarioId,
    'CONFIRMADA',
    'ANULADA',
    ['Confirmada', 'Anulada'],
    'Era de otra alumna',
  ),
  resolucion('MULTIMEDIA_APROBADA', 'multimedia', (m) => m.x.multimediaId, 'PENDIENTE', 'VISIBLE', [
    'Pendiente',
    /^(Visible|Aprobada)$/,
  ]),
  resolucion(
    'MULTIMEDIA_RECHAZADA',
    'multimedia',
    (m) => m.x.multimediaId,
    'PENDIENTE',
    'RECHAZADA',
    ['Pendiente', 'Rechazada'],
    'Se ve a otro niño',
  ),
  {
    accion: 'MULTIMEDIA_ELIMINADA',
    registro: (m) => ({
      entidad: 'multimedia',
      entidadId: m.x.multimediaId,
      antes: { estado: 'VISIBLE', alumnoId: m.x.alumnoId, mes: '2027-02' },
      despues: { estado: 'ELIMINADA' },
    }),
    datos: [cambio('Estado', /^(Visible|Aprobada)$/, 'Eliminada'), soloAntes('Mes', 'Febrero de 2027')],
    alumno: true,
  },

  // --- Clases particulares ---
  {
    accion: 'CLASE_PARTICULAR_CREADA',
    registro: (m) => ({
      entidad: 'clase_particular',
      entidadId: m.x.clasePartId,
      despues: {
        alumnoId: m.x.alumnoId,
        entrenadorId: m.entrenadorA.id,
        fecha: '2027-03-12',
        horaInicio: '10:00',
        duracionMinutos: 60,
        precio: '50.00',
        estado: 'CREADA',
      },
    }),
    datos: [
      valor('Alumno', 'Camila Huaman'),
      valor('Entrenador', 'Mario Castro'),
      valor('Fecha', '12/03/2027'),
      valor('Hora', '10:00'),
      valor('Duración', /^60( min(utos)?)?$/),
      valor('Precio', 'S/ 50.00'),
      valor('Estado', 'Creada'),
    ],
    alumno: true,
  },
  {
    accion: 'CLASE_PARTICULAR_ACTUALIZADA',
    registro: (m) => ({
      entidad: 'clase_particular',
      entidadId: m.x.clasePartId,
      antes: { horaInicio: '10:00', precio: '50.00' },
      despues: { horaInicio: '11:00', precio: '60.00' },
    }),
    datos: [cambio('Hora', '10:00', '11:00'), cambio('Precio', 'S/ 50.00', 'S/ 60.00')],
    alumno: true,
  },
  {
    accion: 'CLASE_PARTICULAR_AUTORIZADA',
    registro: (m) => ({
      entidad: 'clase_particular',
      entidadId: m.x.clasePartId,
      antes: { estado: 'CREADA' },
      despues: { estado: 'AUTORIZADA' },
    }),
    datos: [cambio('Estado', 'Creada', 'Autorizada')],
    alumno: true,
  },
  {
    accion: 'CLASE_PARTICULAR_REPROGRAMADA',
    registro: (m) => ({
      entidad: 'clase_particular',
      entidadId: m.x.clasePartId,
      motivo: 'El alumno viaja ese día',
      antes: { entrenadorId: m.entrenadorA.id, fecha: '2027-03-12', horaInicio: '10:00', duracionMinutos: 60 },
      despues: { entrenadorId: m.paola.id, fecha: '2027-03-13', horaInicio: '11:00', duracionMinutos: 45 },
    }),
    datos: [
      cambio('Entrenador', 'Mario Castro', 'Paola Rios'),
      cambio('Fecha', '12/03/2027', '13/03/2027'),
      cambio('Hora', '10:00', '11:00'),
      cambio('Duración', /^60( min(utos)?)?$/, /^45( min(utos)?)?$/),
    ],
    alumno: true,
  },
  {
    accion: 'CLASE_PARTICULAR_CANCELADA',
    registro: (m) => ({
      entidad: 'clase_particular',
      entidadId: m.x.clasePartId,
      motivo: 'Ya no puede venir',
      antes: { estado: 'AUTORIZADA' },
      despues: { estado: 'CANCELADA' },
    }),
    datos: [cambio('Estado', 'Autorizada', 'Cancelada')],
    alumno: true,
  },
  {
    accion: 'ASISTENCIA_PARTICULAR_REGISTRADA',
    registro: (m) => ({
      entidad: 'clase_particular',
      entidadId: m.x.clasePartId,
      motivo: 'Se registró al día siguiente',
      despues: {
        asistenciaId: randomUUID(),
        fecha: '2027-03-05',
        horaLlegada: '10:03',
        estadoLlegada: 'PUNTUAL',
        registroPosterior: true,
      },
    }),
    datos: [
      valor('Fecha', '05/03/2027'),
      valor(/llegada|hora/i, '10:03'),
      valor(/puntual|estado/i, 'Puntual'),
      valor(/despu[eé]s|posterior/i, 'Sí'),
    ],
    alumno: true,
  },

  // --- Planes, clases y cierres ---
  {
    accion: 'PLAN_CREADO',
    registro: (m) => ({ entidad: 'plan', entidadId: m.planId, despues: { id: m.planId, ...PLAN } }),
    datos: [
      valor('Nombre', 'Plan dos veces'),
      valor(/veces/i, '2'),
      valor('Clases', '8'),
      valor('Duración', /^60( min(utos)?)?$/),
      valor('Precio', 'S/ 120.00'),
      valor('Días', /(?=.*Lunes)(?=.*Miércoles)/),
      valor(/horas|franjas/i, /18:00/),
      valor(/nivel/i, 'Básico'),
      valor(/activ/i, 'Sí'),
    ],
    flexible: true,
    contiene: { despues: ['Sin dato'] },
  },
  {
    accion: 'PLAN_ACTUALIZADO',
    registro: (m) => ({
      entidad: 'plan',
      entidadId: m.planId,
      antes: { precio: '120.00' },
      despues: { precio: '130.00' },
    }),
    datos: [cambio('Precio', 'S/ 120.00', 'S/ 130.00')],
    sobre: /Plan dos veces/,
  },
  {
    accion: 'PLAN_ELIMINADO',
    registro: () => {
      const id = randomUUID();
      return { entidad: 'plan', entidadId: id, antes: { id, ...PLAN, nombre: 'Plan de verano' } };
    },
    datos: [soloAntes('Nombre', 'Plan de verano'), soloAntes('Precio', 'S/ 120.00')],
    flexible: true,
    sobre: /Plan de verano \(eliminado\)/,
  },
  {
    accion: 'CLASE_CREADA',
    registro: (m) => ({
      entidad: 'clase',
      entidadId: m.claseId,
      despues: {
        id: m.claseId,
        nivel: 'BASICO',
        diaSemana: 1,
        horaInicio: '18:00',
        horaFin: '19:00',
        entrenadorId: m.entrenadorA.id,
        activo: true,
        vigenciaInicio: null,
        vigenciaFin: null,
      },
    }),
    datos: [
      valor('Nivel', 'Básico'),
      valor(/d[ií]a/i, 'Lunes'),
      valor('Entrenador', 'Mario Castro'),
      valor(/activ/i, 'Sí'),
    ],
    flexible: true,
    contiene: { despues: ['18:00', '19:00'] },
  },
  {
    accion: 'CLASE_ACTUALIZADA',
    registro: (m) => ({
      entidad: 'clase',
      entidadId: m.claseId,
      antes: { entrenadorId: m.entrenadorA.id },
      despues: { entrenadorId: m.paola.id },
    }),
    datos: [cambio('Entrenador', 'Mario Castro', 'Paola Rios')],
    sobre: /18:00/,
  },
  {
    // Aquí «motivo» es un dato (la causa del cierre), no el motivo del registro.
    accion: 'CIERRE_REGISTRADO',
    registro: (m) => ({
      entidad: 'cierre',
      entidadId: m.cierreId,
      despues: {
        fecha: '2027-03-12',
        todoElDia: false,
        horaInicio: '18:00',
        horaFin: '20:00',
        motivo: 'MANTENIMIENTO',
        detalle: 'Cambio de filtro',
        estado: 'VIGENTE',
      },
    }),
    datos: [
      valor('Fecha', '12/03/2027'),
      valor(/causa|motivo/i, 'Mantenimiento'),
      valor('Detalle', 'Cambio de filtro'),
    ],
    flexible: true,
    contiene: { despues: ['18:00', '20:00'] },
  },
  {
    accion: 'CIERRE_ANULADO',
    registro: (m) => ({
      entidad: 'cierre',
      entidadId: m.cierreId,
      motivo: 'Se reprogramó la limpieza',
      antes: { estado: 'VIGENTE' },
      despues: { estado: 'ANULADO' },
    }),
    datos: [cambio('Estado', 'Vigente', 'Anulado')],
    sobre: /12\/03\/2027/,
  },
  {
    accion: 'RECUPERACION_ASIGNADA',
    registro: (m) => ({
      entidad: 'cierre',
      entidadId: m.cierreId,
      despues: { claseId: m.claseId, fecha: '2027-03-15', horaInicio: '19:00' },
    }),
    datos: [valor('Clase', /18:00/), valor('Fecha', '15/03/2027'), valor('Hora', '19:00')],
  },
  {
    accion: 'RECUPERACION_CAMBIADA',
    registro: (m) => ({
      entidad: 'cierre',
      entidadId: m.cierreId,
      motivo: 'El carril no estaba libre',
      antes: { claseId: m.claseId, fecha: '2027-03-15', horaInicio: '19:00' },
      despues: { claseId: m.claseId, fecha: '2027-03-16', horaInicio: '20:00' },
    }),
    datos: [
      cambio('Clase', /18:00/, /18:00/),
      cambio('Fecha', '15/03/2027', '16/03/2027'),
      cambio('Hora', '19:00', '20:00'),
    ],
  },

  // --- Configuración ---
  {
    // Los nombres son los de la pantalla «Configuración» (`CLAVES_CONFIGURACION[campo].etiqueta`).
    accion: 'CONFIGURACION_ACTUALIZADA',
    registro: () => ({
      entidad: 'configuracion',
      entidadId: null,
      antes: { toleranciaTardanzaMinutos: 10, telefono: null },
      despues: { toleranciaTardanzaMinutos: 15, telefono: '999 888 777' },
    }),
    datos: [
      cambio('Tolerancia de tardanza', /^10( minutos)?$/, /^15( minutos)?$/),
      cambio('Teléfono de la academia', 'Sin dato', '999 888 777'),
    ],
  },
  {
    accion: 'CUPOS_POR_HORA_ACTUALIZADOS',
    registro: (m) => ({
      entidad: 'cupos_por_hora',
      entidadId: m.A.id,
      antes: { cupos: [{ horaInicio: '18:00', cupo: 10 }] },
      despues: {
        cupos: [{ horaInicio: '18:00', cupo: 6, inscritos: 8, confirmacion: 'CUPO_MENOR_QUE_INSCRITOS' }],
      },
    }),
    datos: [],
    flexible: true,
    contiene: { antes: [/10/], despues: [/6/, /8/] },
  },
  ...(
    [
      ['LOGO_ACADEMIA_ACTUALIZADO', /logo/i, false, true],
      ['LOGO_ACADEMIA_QUITADO', /logo/i, true, false],
      ['QR_YAPE_ACTUALIZADO', /QR/i, false, true],
      ['QR_YAPE_QUITADO', /QR/i, true, false],
    ] as const
  ).map(([accion, dato, antes, despues]): Muestra => {
    const clave = accion.startsWith('LOGO') ? 'tieneLogo' : 'tieneQr';
    const medidas = (hay: boolean) =>
      hay ? { ancho: 1597, alto: 1583, ...(clave === 'tieneQr' ? { sha256: 'a'.repeat(64) } : {}) } : {};
    return {
      accion,
      registro: (m) => ({
        entidad: clave === 'tieneLogo' ? 'logo_academia' : 'qr_yape_academia',
        entidadId: m.A.id,
        antes: { [clave]: antes, ...medidas(antes) },
        despues: { [clave]: despues, ...medidas(despues) },
      }),
      datos: [cambio(dato, antes ? 'Sí' : 'No', despues ? 'Sí' : 'No')],
    };
  }),

  {
    // 048a, criterios 7 y 20: lo que guarda el cambio de colores que hace el Superadmin.
    accion: 'COLORES_DE_ACADEMIA_CAMBIADOS',
    registro: (m) => ({
      entidad: 'apariencia_academia',
      entidadId: m.A.id,
      antes: { colorBotones: null, colorEncabezados: '#0b7a7e' },
      despues: { colorBotones: '#6e6e6e', colorEncabezados: null },
    }),
    datos: [
      cambio('Color de los botones', 'Por defecto', '#6e6e6e'),
      cambio('Color de los encabezados', '#0b7a7e', 'Por defecto'),
    ],
  },
  // 048b, criterio 28: lo que guardan la subida y el «quitar» de una imagen de fondo. Se ve la forma («Escritorio» o «Celular») y si había imagen.
  ...(
    [
      ['FONDO_DE_ACADEMIA_ACTUALIZADO', 'escritorio', 'Escritorio', false, true],
      ['FONDO_DE_ACADEMIA_QUITADO', 'celular', 'Celular', true, false],
    ] as const
  ).map(([accion, forma, nombreDeForma, antes, despues]): Muestra => {
    const datos = (hay: boolean) => ({ forma, tieneFondo: hay, ancho: hay ? 1920 : null, alto: hay ? 1080 : null });
    return {
      accion,
      registro: (m) => ({ entidad: 'fondo_academia', entidadId: m.A.id, antes: datos(antes), despues: datos(despues) }),
      datos: [cambio(/fondo|imagen/i, antes ? 'Sí' : 'No', despues ? 'Sí' : 'No')],
      flexible: true,
      nombrados: [nombreDeForma],
    };
  }),

  // 049, criterio 25: lo que guarda el cambio del límite que hace el Superadmin.
  {
    accion: 'LIMITE_DE_ALUMNOS_CAMBIADO',
    registro: (m) => ({
      entidad: 'limite_alumnos',
      entidadId: m.A.id,
      antes: { limite: 150 },
      despues: { limite: null },
    }),
    datos: [cambio(/l[ií]mite/i, '150', 'Sin límite')],
  },

  // --- Usuarios y contraseñas ---
  {
    accion: 'USUARIO_CREADO',
    registro: (m) => ({
      entidad: 'usuario',
      entidadId: m.secretariaA.id,
      despues: {
        id: m.secretariaA.id,
        dni: m.secretariaA.dni,
        nombres: m.secretariaA.nombres,
        apellidos: m.secretariaA.apellidos,
        rol: 'SECRETARIA',
        estado: 'ACTIVO',
      },
    }),
    datos: [valor('Rol', 'Secretaria'), valor('Estado', 'Activo')],
    nombrados: ['Lucia Benites'],
  },
  ...(
    [
      ['USUARIO_DESACTIVADO', 'ACTIVO', 'INACTIVO', 'Activo', 'Inactivo'],
      ['USUARIO_REACTIVADO', 'INACTIVO', 'ACTIVO', 'Inactivo', 'Activo'],
    ] as const
  ).map(([accion, antes, despues, palabraAntes, palabraDespues]): Muestra => ({
    accion,
    registro: (m) => ({
      entidad: 'usuario',
      entidadId: m.secretariaA.id,
      antes: { estado: antes },
      despues: { estado: despues },
    }),
    datos: [cambio('Estado', palabraAntes, palabraDespues)],
    nombrados: ['Lucia Benites'],
  })),
  {
    accion: 'USUARIO_CLAVE_RESTABLECIDA',
    registro: (m) => ({ entidad: 'usuario', entidadId: m.secretariaA.id }),
    datos: [],
    flexible: true,
    soloNombre: 'Lucia Benites',
    nombrados: ['Lucia Benites'],
  },
  {
    accion: 'USUARIO_CLAVE_CAMBIADA',
    registro: (m) => ({ entidad: 'usuario', entidadId: m.adminA.id }),
    datos: [],
  },
  {
    accion: 'QR_ENTRENADOR_REGENERADO',
    registro: (m) => ({
      entidad: 'usuario',
      entidadId: m.entrenadorA.id,
      motivo: 'Se le perdió la tarjeta',
      despues: { generadoEn: '2027-03-08T15:00:00.000Z' },
    }),
    datos: [valor(/QR|fecha/, /08\/03\/2027/)],
    nombrados: ['Mario Castro'],
  },
  {
    accion: 'ENTRENADOR_FOTO_ACTUALIZADA',
    registro: (m) => ({
      entidad: 'usuario',
      entidadId: m.entrenadorA.id,
      antes: { tieneFoto: false },
      despues: { tieneFoto: true, origen: 'PROPIA' },
    }),
    datos: [cambio(/foto/i, 'No', 'Sí'), valor(/desde/i, 'Su propio carnet')],
    nombrados: ['Mario Castro'],
  },

  // --- Consultas y descargas ---
  {
    accion: 'FICHA_CONSULTADA',
    registro: (m) => ({ entidad: 'alumno', entidadId: m.x.alumnoId, actorId: m.entrenadorA.id }),
    datos: [],
    flexible: true,
    soloNombre: 'Camila Huaman',
    alumno: true,
  },
  {
    accion: 'REPORTE_INSCRIPCIONES_EN_LINEA_DESCARGADO',
    registro: () => ({
      entidad: 'reporte',
      entidadId: null,
      despues: { desde: '2027-03-01', hasta: '2027-03-07', cantidad: 5 },
    }),
    datos: [valor(/cantidad|inscripciones/i, '5')],
    flexible: true,
    contiene: { despues: ['01/03/2027', '07/03/2027'] },
  },
  {
    accion: 'CARNETS_DESCARGADOS',
    registro: () => ({
      entidad: 'carnet',
      entidadId: null,
      despues: { alumnos: 150, entrenadores: 30, parte: 2, partes: 3 },
    }),
    datos: [
      valor(/^alumnos$/i, '150'),
      valor(/^entrenadores$/i, '30'),
      valor(/^parte$/i, '2'),
      valor(/^(partes|de cuántas( partes)?)$/i, '3'),
    ],
  },
];

/**
 * Las dos operaciones de la 036b no tienen muestra sembrada: su detalle se comprueba con registros que escribe la propia API (`AUDITORIA_DESCARGADA` en
 * `excel.test.ts` y `DATOS_ANTERIORES_CONSULTADOS` en `datos-anteriores.test.ts`), sin fijar aquí cómo se guardan.
 */
const COMPROBADAS_CON_LA_API = ['AUDITORIA_DESCARGADA', 'DATOS_ANTERIORES_CONSULTADOS'];

it('la tabla de muestras cubre cada operación del catálogo una vez (no pasa en vacío)', () => {
  expect([...MUESTRAS.map((m) => m.accion), ...COMPROBADAS_CON_LA_API].sort()).toEqual(
    OPERACIONES.map((o) => o.accion).sort(),
  );
  expect(MUESTRAS).toHaveLength(80);
  expect(OPERACIONES).toHaveLength(82);
});

describe('criterios 11 y 13: cada operación del catálogo, en palabras', () => {
  let ctx: AppReportes | undefined;
  let m: Mundo;

  beforeAll(async () => {
    ctx = await crearApp036();
    m = await crearEscenario036();
  });
  afterAll(async () => {
    await cerrarApp036(ctx);
  });

  it.each(MUESTRAS.map((muestra) => [muestra.accion, muestra] as const))('%s', async (accion, muestra) => {
    const app = ctx!;
    exigirRutas036(app.app);
    const contrato = operacion(accion);
    const registro = muestra.registro(m);
    const id = await sembrar({ academiaId: m.A.id, accion, actorId: m.adminA.id, ...registro });
    const admin = cookieDe(m.adminA);

    const respuesta = await pedirDetalle(app, admin, id);
    const d = detalleDe(respuesta);
    expect(Object.keys(d).sort()).toEqual([...CLAVES_DE_DETALLE].sort());
    expect(respuesta.cacheControl).toContain('no-store');
    expect(d.id).toBe(id);
    expect(new Date(d.fechaHora).toISOString()).toBe(FECHA_HECHO);
    expect(d.operacion).toBe(contrato.nombre);
    expect(d.tipo).toBe(contrato.tipo);
    expect(d.hayOtrosDatos, `${accion}: datos que el catálogo no conoce`).toBe(false);

    // Quién y desde dónde (criterios 5 y 6; DT-8).
    if (registro.actorTipo === 'PUBLICO') {
      expect(d.quien).toEqual({ nombre: 'Persona desde la web', rol: null, inactivo: false });
      expect(d.ip).toBeNull();
    } else if (registro.actorId === m.entrenadorA.id) {
      expect(d.quien).toEqual({ nombre: 'Mario Castro', rol: 'Entrenador', inactivo: false });
      expect(d.ip).toBe(IP_036);
    } else {
      expect(d.quien.nombre).toMatch(PERSONAL);
      expect(d.quien).toMatchObject({ rol: 'Administrador', inactivo: false });
      expect(d.ip).toBe(IP_036);
    }
    if (muestra.alumno) {
      expect(d.alumno).toEqual({ id: m.x.alumnoId, nombres: 'Camila', apellidos: 'Huaman', inactivo: false });
    } else {
      expect(d.alumno).toBeNull();
    }

    // Antes y después en palabras.
    esperarDatos(d.datos, muestra.datos, muestra.flexible ?? false);
    for (const [columna, esperados] of Object.entries(muestra.contiene ?? {}) as [
      'antes' | 'despues',
      (string | RegExp)[],
    ][]) {
      const texto = d.datos.map((dato) => dato[columna] ?? '').join(' | ');
      for (const esperado of esperados) {
        if (typeof esperado === 'string') expect(texto).toContain(esperado);
        else expect(texto).toMatch(esperado);
      }
    }
    if (muestra.soloNombre !== undefined) {
      for (const x of d.datos) expect([x.antes, x.despues]).toEqual([undefined, muestra.soloNombre]);
    }
    for (const nombre of muestra.nombrados ?? []) {
      expect(`${d.sobre ?? ''} ${d.datos.map((x) => `${x.antes ?? ''} ${x.despues}`).join(' ')}`).toContain(nombre);
    }
    if (muestra.sobre !== undefined) {
      if (typeof muestra.sobre === 'string') expect(d.sobre).toBe(muestra.sobre);
      else expect(d.sobre).toMatch(muestra.sobre);
    }
    sinCodigosNiIds(d);
    expect(respuesta.texto, 'un DNI a la vista').not.toContain(m.x.dni);
    expect(respuesta.texto).not.toContain(m.secretariaA.dni);

    // Motivo (criterio 13, P-2).
    const motivo = registro.motivo;
    if (motivo === undefined) {
      expect(d.motivo).toBeNull();
    } else if (contrato.motivo === 'NO') {
      expect(d.motivo).toEqual({ visible: false });
      expect(respuesta.texto).not.toContain(motivo);
    } else {
      expect(contrato.motivo, `${accion} guarda un motivo y el catálogo dice que no tiene`).not.toBe('-');
      expect(d.motivo).toEqual({ visible: true, texto: motivo });
    }

    // La fila de la lista dice lo mismo que el detalle, sin valores ni motivo (criterio 6).
    const fila = await filaDe(app, admin, id, MARZO);
    const soloDelDetalle = ['ip', 'datos', 'motivo', 'hayOtrosDatos', 'tieneDatosAnteriores'];
    expect(fila).toEqual(Object.fromEntries(Object.entries(d).filter(([clave]) => !soloDelDetalle.includes(clave))));
  });
});
