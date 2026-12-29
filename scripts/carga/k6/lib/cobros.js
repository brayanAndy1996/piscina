// Cobros y verificación desde k6 (spec 026, criterio 32): la caja del día, la renovación en efectivo, la renovación con comprobante y su aprobación
// o rechazo desde la bandeja de recepción. Todo con la sesión de la secretaria de la academia y los códigos que da el contrato; lo que el
// escenario cobra queda en los contadores (`pagos_efectivo`, `cobrado_efectivo`, `pagos_aprobados`, `cobrado_yape`…), que el lanzador compara
// con la base al terminar (criterio 41).
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';
import { comprobarPersona } from './aislamiento.js';
import { alAzar, cuerpoDe, llamar, uuid } from './comun.js';
import { mesARenovar } from './mes.js';

export const pagosEfectivo = new Counter('pagos_efectivo');
export const cobradoEfectivo = new Counter('cobrado_efectivo');
export const pagosComprobante = new Counter('pagos_comprobante');
export const pagosAprobados = new Counter('pagos_aprobados');
export const cobradoYape = new Counter('cobrado_yape');
export const pagosRechazados = new Counter('pagos_rechazados');
export const renovacionesRepetidas = new Counter('renovaciones_repetidas');
export const renovacionesSinCupo = new Counter('renovaciones_sin_cupo');

/** Los contadores de este módulo (uno por academia en el resumen). */
export const CONTADORES_DE_COBROS = [
  'pagos_efectivo',
  'cobrado_efectivo',
  'pagos_comprobante',
  'pagos_aprobados',
  'cobrado_yape',
  'pagos_rechazados',
  'renovaciones_repetidas',
  'renovaciones_sin_cupo',
];

/** Las rutas de este módulo, para el resumen por ruta. */
export const RUTAS_DE_COBROS = [
  'caja-actual',
  'caja-abrir',
  'oferta-renovacion',
  'cotizacion-renovacion',
  'renovacion-efectivo',
  'renovacion-comprobante',
  'pagos-pendientes',
  'pago-aprobacion',
  'pago-rechazo',
];

/** Una fracción estable (0 a 1) del número de iteración: sirve para repartir 60/40, 5 % de rechazos, etc. sin depender del azar. */
export function fraccion(indice, constante) {
  return (indice * constante) % 1;
}

function entero(texto) {
  return Math.round(parseFloat(texto) * 100) / 100;
}

/** Un número de operación único por corrida: la hora en milisegundos y el usuario virtual (solo dígitos, hasta 17). */
export function numeroDeOperacion() {
  return `${Date.now()}${String(exec.vu.idInTest % 10000).padStart(4, '0')}`;
}

/**
 * Se asegura de que la academia tenga la caja de hoy abierta: la que ya esté abierta hoy o una nueva (`POST /api/cajas`). Devuelve el id.
 * @returns {string | null}
 */
export function abrirCajaDeHoy(cookie, academia) {
  const actual = llamar('GET', '/api/cajas/actual', { cookie, tipo: 'lectura', academia, endpoint: 'caja-actual' });
  const cuerpo = cuerpoDe(actual);
  if (cuerpo && cuerpo.caja && cuerpo.caja.estado === 'ABIERTA' && cuerpo.caja.deOtroDia === false)
    return cuerpo.caja.id;
  const abrir = llamar('POST', '/api/cajas', {
    cookie,
    json: { claveIdempotencia: uuid(), montoInicial: '100.00' },
    tipo: 'escritura',
    academia,
    endpoint: 'caja-abrir',
    esperados: [200, 201],
  });
  const respuesta = cuerpoDe(abrir);
  return respuesta && respuesta.caja ? respuesta.caja.id : null;
}

/**
 * Elige el plan y el horario de una oferta de renovación o de un formulario: un plan al azar que se pueda armar con cupo, con sus días a una misma hora
 * con lugar (el formulario público solo admite una hora).
 * @returns {{ plan: object, horario: { diaSemana: number, horaInicio: string }[] } | null}
 */
export function elegirPlanYHorario(oferta) {
  const planes = (oferta.planes || []).slice();
  // Se prueban los planes en orden al azar hasta encontrar uno con cupo.
  while (planes.length > 0) {
    const plan = planes.splice(Math.floor(Math.random() * planes.length), 1)[0];
    const diasPorHora = {};
    for (const hora of oferta.horas || []) {
      if (hora.cuposRestantes <= 0) continue;
      if (plan.diasPermitidos.indexOf(hora.diaSemana) < 0) continue;
      if (plan.franjasPermitidas.indexOf(hora.horaInicio) < 0) continue;
      (diasPorHora[hora.horaInicio] = diasPorHora[hora.horaInicio] || []).push(hora.diaSemana);
    }
    const horas = Object.keys(diasPorHora).filter((h) => diasPorHora[h].length >= plan.vecesPorSemana);
    if (horas.length === 0) continue;
    const horaInicio = alAzar(horas);
    const dias = diasPorHora[horaInicio].slice();
    const horario = [];
    while (horario.length < plan.vecesPorSemana) {
      const diaSemana = dias.splice(Math.floor(Math.random() * dias.length), 1)[0];
      horario.push({ diaSemana, horaInicio });
    }
    return { plan, horario };
  }
  return null;
}

/**
 * Una renovación completa en recepción de un alumno sin mensualidad del mes (HU-12): la oferta, la cotización y el cobro en efectivo o con
 * comprobante (con su aprobación o rechazo desde la bandeja).
 * @param {{ cookie: string, academia: string, apellidosMaternos: string[], alumno: { id: string }, hoy: string, mes?: string,
 *   medio: 'efectivo' | 'comprobante', rechazar?: boolean, repetir?: boolean, sinResolver?: boolean, imagen?: { tipo: string, datos: ArrayBuffer } }} contexto
 * @returns {boolean} `true` si el comprobante quedó subido (el pago pendiente, aprobado o rechazado); `false` o `undefined` si no
 */
export function renovar(contexto) {
  const { cookie, academia, alumno, hoy } = contexto;
  const etiquetas = { academia };
  const mesPedido = contexto.mes || mesARenovar(hoy);
  // La oferta más cara: la de 12 meses (039, criterio 53); lo que se cobra es un mes.
  const ofertaRespuesta = llamar('GET', `/api/alumnos/${alumno.id}/renovacion?mes=${mesPedido}&meses=12`, {
    cookie,
    tipo: 'lectura',
    academia,
    endpoint: 'oferta-renovacion',
  });
  const oferta = cuerpoDe(ofertaRespuesta);
  check(ofertaRespuesta, { 'oferta de renovación 200': (r) => r.status === 200 }, etiquetas);
  if (!oferta || !oferta.planes) return;
  if (oferta.alumno) comprobarPersona(oferta.alumno, contexto.apellidosMaternos, etiquetas);
  if (oferta.mesesPermitidos && oferta.mesesPermitidos.indexOf(mesPedido) < 0) {
    // El mes ya no se puede renovar (cambió el día o el alumno ya lo tiene): no es un error del escenario.
    renovacionesSinCupo.add(1, etiquetas);
    return;
  }
  const eleccion = elegirPlanYHorario(oferta);
  if (!eleccion) {
    renovacionesSinCupo.add(1, etiquetas);
    return;
  }
  const { plan, horario } = eleccion;
  const cotizacion = llamar('POST', `/api/alumnos/${alumno.id}/renovacion/cotizacion`, {
    cookie,
    json: { mes: mesPedido, meses: 1, planId: plan.id, horario },
    tipo: 'lectura',
    academia,
    endpoint: 'cotizacion-renovacion',
  });
  const cuerpoCotizacion = cuerpoDe(cotizacion);
  check(cotizacion, { 'cotización de renovación 200': (r) => r.status === 200 }, etiquetas);
  if (!cuerpoCotizacion || !cuerpoCotizacion.cotizacion) return;
  const monto = cuerpoCotizacion.cotizacion.monto;

  if (contexto.medio === 'efectivo') {
    const clave = uuid();
    const datos = {
      claveIdempotencia: clave,
      mes: mesPedido,
      meses: 1,
      planId: plan.id,
      horario,
      montoMostrado: monto,
    };
    // La caja puede cerrarse o el cupo agotarse mientras otros cobran: esos rechazos de negocio (409) no son errores del arnés.
    const respuesta = llamar('POST', `/api/alumnos/${alumno.id}/renovacion/efectivo`, {
      cookie,
      json: datos,
      tipo: 'escritura',
      academia,
      endpoint: 'renovacion-efectivo',
      esperados: [201],
    });
    check(respuesta, { 'renovación en efectivo 201': (r) => r.status === 201 }, etiquetas);
    if (respuesta.status !== 201) return;
    pagosEfectivo.add(1, etiquetas);
    cobradoEfectivo.add(entero(monto), etiquetas);
    if (contexto.repetir) {
      // Doble clic: la misma clave devuelve el mismo cobro, sin duplicar nada (criterio 41).
      const otra = llamar('POST', `/api/alumnos/${alumno.id}/renovacion/efectivo`, {
        cookie,
        json: datos,
        tipo: 'escritura',
        academia,
        endpoint: 'renovacion-efectivo',
        esperados: [200],
        etiquetas: { caso: 'doble-clic' },
      });
      const cuerpoOtra = cuerpoDe(otra);
      check(
        otra,
        { 'doble clic 200 con repetida': (r) => r.status === 200 && cuerpoOtra && cuerpoOtra.repetida === true },
        etiquetas,
      );
      renovacionesRepetidas.add(1, etiquetas);
    }
    return;
  }

  // Con comprobante: Yape o transferencia, pendiente hasta que la secretaria lo apruebe o rechace.
  const metodo = Math.random() < 0.7 ? 'YAPE' : 'TRANSFERENCIA';
  const datos = {
    claveIdempotencia: uuid(),
    mes: mesPedido,
    meses: 1,
    planId: plan.id,
    horario,
    metodo,
    numeroOperacion: numeroDeOperacion(),
    monto,
    fechaOperacion: hoy,
  };
  const imagen = contexto.imagen;
  const subida = llamar('PUT', `/api/alumnos/${alumno.id}/renovacion/comprobante`, {
    cookie,
    binario: imagen.datos,
    cabeceras: { 'Content-Type': imagen.tipo, 'X-Renovacion-Datos': JSON.stringify(datos) },
    tipo: 'subida',
    academia,
    endpoint: 'renovacion-comprobante',
    esperados: [201],
  });
  const cuerpoSubida = cuerpoDe(subida);
  check(subida, { 'comprobante de renovación 201': (r) => r.status === 201 }, etiquetas);
  if (subida.status !== 201 || !cuerpoSubida || !cuerpoSubida.pago) return false;
  pagosComprobante.add(1, etiquetas);
  // Las subidas (`subidas.js`) solo miden el comprobante: el pago queda pendiente, sin pasar por la bandeja.
  if (contexto.sinResolver) return true;
  const pagoId = cuerpoSubida.pago.id;

  // La secretaria abre la bandeja y resuelve el pago.
  sleep(0.5 + Math.random());
  const bandeja = llamar('GET', '/api/pagos/pendientes', {
    cookie,
    tipo: 'lectura',
    academia,
    endpoint: 'pagos-pendientes',
  });
  const cuerpoBandeja = cuerpoDe(bandeja);
  check(bandeja, { 'bandeja de pagos 200': (r) => r.status === 200 }, etiquetas);
  if (cuerpoBandeja && cuerpoBandeja.pagos) {
    for (const pendiente of cuerpoBandeja.pagos) {
      if (pendiente.cliente) comprobarPersona(pendiente.cliente, contexto.apellidosMaternos, etiquetas);
    }
  }
  if (contexto.rechazar) {
    const rechazo = llamar('POST', `/api/pagos/${pagoId}/rechazo`, {
      cookie,
      json: { motivo: 'Comprobante ilegible (prueba de carga)' },
      tipo: 'escritura',
      academia,
      endpoint: 'pago-rechazo',
    });
    check(rechazo, { 'rechazo 200': (r) => r.status === 200 }, etiquetas);
    if (rechazo.status === 200) pagosRechazados.add(1, etiquetas);
    return true;
  }
  const aprobacion = llamar('POST', `/api/pagos/${pagoId}/aprobacion`, {
    cookie,
    json: {},
    tipo: 'escritura',
    academia,
    endpoint: 'pago-aprobacion',
  });
  check(aprobacion, { 'aprobación 200': (r) => r.status === 200 }, etiquetas);
  if (aprobacion.status === 200) {
    pagosAprobados.add(1, etiquetas);
    cobradoYape.add(entero(monto), etiquetas);
  }
  return true;
}

/**
 * Al final, la caja de cada academia debe cuadrar consigo misma: lo esperado en efectivo es el monto inicial más los ingresos en efectivo menos los
 * egresos (criterio 32). La comparación con lo que el escenario cobró la hace la verificación posterior, con la base.
 */
export function comprobarCajas(sesiones) {
  const resultados = {};
  for (const academia of Object.keys(sesiones)) {
    const respuesta = llamar('GET', '/api/cajas/actual', {
      cookie: sesiones[academia],
      tipo: 'lectura',
      academia,
      endpoint: 'caja-actual',
    });
    const cuerpo = cuerpoDe(respuesta);
    if (!cuerpo || !cuerpo.caja) continue;
    const { caja } = cuerpo;
    const esperado =
      entero(caja.montoInicial) + entero(caja.resumen.ingresos.efectivo) - entero(caja.resumen.egresos.efectivo);
    const cuadra = Math.abs(esperado - entero(caja.resumen.esperado.efectivo)) < 0.005;
    check(respuesta, { 'la caja cuadra consigo misma': () => cuadra }, { academia });
    resultados[academia] = {
      esperadoEfectivo: caja.resumen.esperado.efectivo,
      ingresosYape: caja.resumen.ingresos.yape,
      ingresosTransferencia: caja.resumen.ingresos.transferencia,
      movimientos: caja.movimientos.length,
    };
  }
  console.log(`Cajas al final (cuadran: los esperados por academia): ${JSON.stringify(resultados)}`);
}
