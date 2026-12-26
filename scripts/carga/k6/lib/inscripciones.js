// Inscripciones públicas desde k6 (spec 026, criterio 33; 039, criterio 53): el formulario completo de una persona nueva (el formulario, el formulario de una oferta de 12 meses, la cotización, el
// envío, la foto opcional y el comprobante con `X-Token-Solicitud`), siempre desde la IP del usuario virtual (nunca con `X-Forwarded-For`, criterio 10).
import { check } from 'k6';
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';
import { alAzar, cuerpoDe, llamar, uuid } from './comun.js';
import { elegirPlanYHorario, numeroDeOperacion, pagosComprobante } from './cobros.js';

export const inscripcionesCreadas = new Counter('inscripciones_creadas');
export const inscripcionesSinCupo = new Counter('inscripciones_sin_cupo');
export const fotosSubidas = new Counter('fotos_subidas');

export const CONTADORES_DE_INSCRIPCIONES = ['inscripciones_creadas', 'inscripciones_sin_cupo', 'fotos_subidas'];

export const RUTAS_DE_INSCRIPCIONES = [
  'inscripcion-formulario',
  'inscripcion-cotizacion',
  'inscripcion-envio',
  'inscripcion-foto',
  'inscripcion-comprobante',
];

const NOMBRES = ['Rosa', 'Marco', 'Lucía', 'Diego', 'Camila', 'Joaquín', 'Valeria', 'Renzo', 'Nicole', 'Gabriel'];
const PATERNOS = ['Alvarado', 'Benavides', 'Camacho', 'Delgado', 'Escobar', 'Figueroa', 'Guerrero', 'Herrera'];
const NIVELES = ['BASICO', 'INTERMEDIO', 'AVANZADO'];

/**
 * Un DNI inventado que no existe en la siembra (la siembra usa de 10 000 000 en adelante): empieza con 0, sigue con tres cifras de la hora en que
 * empezó el escenario y termina con el número de la iteración (cuatro cifras): no se repite dentro de la corrida.
 */
export function dniNuevo() {
  const corrida = Math.floor(exec.scenario.startTime / 1000) % 1000;
  return `0${String(corrida).padStart(3, '0')}${String(exec.scenario.iterationInTest % 10_000).padStart(4, '0')}`;
}

/** El mes `AAAA-MM` que sigue a `mes`. */
function mesSiguiente(mes) {
  const anio = Number(mes.slice(0, 4));
  const numero = Number(mes.slice(5, 7));
  return numero === 12 ? `${anio + 1}-01` : `${anio}-${String(numero + 1).padStart(2, '0')}`;
}

/**
 * Una inscripción pública completa. Devuelve `true` si quedó registrada.
 * @param {{ academia: string, apellidosMaternos: string[], hoy: string, conFoto: boolean, conComprobante: boolean, nombreDeFoto?: string,
 *   imagenes: { obtener: (n: string) => { tipo: string, datos: ArrayBuffer } } }} contexto
 */
export function inscribir(contexto) {
  const { academia, hoy } = contexto;
  const etiquetas = { academia };
  const raiz = `/api/a/${academia}/inscripcion`;
  const inicioRespuesta = llamar('GET', raiz, { tipo: 'lectura', academia, endpoint: 'inscripcion-formulario' });
  const inicio = cuerpoDe(inicioRespuesta);
  check(inicioRespuesta, { 'formulario de inscripción 200': (r) => r.status === 200 }, etiquetas);
  if (!inicio || !inicio.mesEnCurso) return false;
  // Desde el día 15 el mes en curso no se elige en línea; aun antes, una de cada tres personas se inscribe para el mes siguiente.
  const mes =
    !inicio.mesEnCurso.enLinea || Math.random() < 0.33 ? mesSiguiente(inicio.mesEnCurso.mes) : inicio.mesEnCurso.mes;

  // La oferta más cara: la de 12 meses (039, criterio 53).
  const formularioRespuesta = llamar('GET', `${raiz}?mes=${mes}&meses=12`, {
    tipo: 'lectura',
    academia,
    endpoint: 'inscripcion-formulario',
  });
  const formulario = cuerpoDe(formularioRespuesta);
  check(formularioRespuesta, { 'formulario de inscripción 200': (r) => r.status === 200 }, etiquetas);
  if (!formulario || !formulario.planes) return false;

  // Una persona de un nivel al azar, con un plan que se pueda armar con cupo.
  const nivel = alAzar(NIVELES);
  const eleccion = elegirPlanYHorario({
    // El formulario trae todos los planes (038c): solo los que se pueden elegir en ese mes.
    planes: formulario.planes.filter((p) => p.meses.indexOf(mes) >= 0 && p.nivelesAplicables.indexOf(nivel) >= 0),
    horas: formulario.horas,
  });
  if (!eleccion) {
    inscripcionesSinCupo.add(1, etiquetas);
    return false;
  }
  const { plan, horario } = eleccion;
  const cotizacionRespuesta = llamar('POST', `${raiz}/cotizacion`, {
    json: { planId: plan.id, nivel, horario, mes, meses: 1 },
    tipo: 'lectura',
    academia,
    endpoint: 'inscripcion-cotizacion',
  });
  const cotizacion = cuerpoDe(cotizacionRespuesta);
  check(cotizacionRespuesta, { 'cotización 200': (r) => r.status === 200 }, etiquetas);
  if (!cotizacion || !cotizacion.cotizacion) return false;
  const monto = cotizacion.cotizacion.monto;

  const persona = {
    nombres: alAzar(NOMBRES),
    apellidos: `${alAzar(PATERNOS)} ${alAzar(contexto.apellidosMaternos)}`,
    dni: dniNuevo(),
  };
  const telefono = `9${String(Math.floor(Math.random() * 90_000_000) + 10_000_000)}`;
  const envio = llamar('POST', raiz, {
    json: {
      claveIdempotencia: uuid(),
      alumno: {
        nombres: persona.nombres,
        apellidos: persona.apellidos,
        dni: persona.dni,
        fechaNacimiento: '1995-06-15',
        telefono,
        nivel,
      },
      fichaMedica: {
        tipoSangre: 'O_POSITIVO',
        contactoEmergencia: { nombre: 'Contacto de carga', telefono },
      },
      inscripcion: { planId: plan.id, horario, mes, meses: 1, montoMostrado: monto },
      consentimientos: {
        version: formulario.consentimientos.version,
        datosPersonales: true,
        deslinde: true,
        imagen: true,
      },
    },
    tipo: 'escritura',
    academia,
    endpoint: 'inscripcion-envio',
    // Una hora puede llenarse entre el formulario y el envío, y cada conexión admite pocas reservas sin pagar: esos 409 son esperados.
    esperados: [201, 409],
  });
  const creada = cuerpoDe(envio);
  if (envio.status === 409) {
    inscripcionesSinCupo.add(1, etiquetas);
    return false;
  }
  check(envio, { 'inscripción 201': (r) => r.status === 201 }, etiquetas);
  if (envio.status !== 201 || !creada || !creada.solicitud) return false;
  inscripcionesCreadas.add(1, etiquetas);
  const token = creada.solicitud.token;

  if (contexto.conFoto) {
    const foto = contexto.imagenes.obtener(contexto.nombreDeFoto || 'foto-celular');
    const subida = llamar('PUT', `/api/a/${academia}/solicitudes/foto`, {
      binario: foto.datos,
      cabeceras: { 'Content-Type': foto.tipo, 'X-Token-Solicitud': token },
      tipo: 'subida',
      academia,
      endpoint: 'inscripcion-foto',
      esperados: [204],
    });
    check(subida, { 'foto de la solicitud 204': (r) => r.status === 204 }, etiquetas);
    if (subida.status === 204) fotosSubidas.add(1, etiquetas);
  }
  if (contexto.conComprobante) {
    const captura = contexto.imagenes.obtener('captura-yape');
    const comprobante = llamar('PUT', `/api/a/${academia}/solicitudes/comprobante`, {
      binario: captura.datos,
      cabeceras: {
        'Content-Type': captura.tipo,
        'X-Token-Solicitud': token,
        'X-Pago-Datos': JSON.stringify({
          claveIdempotencia: uuid(),
          metodo: Math.random() < 0.7 ? 'YAPE' : 'TRANSFERENCIA',
          numeroOperacion: numeroDeOperacion(),
          monto,
          fechaOperacion: hoy,
        }),
      },
      tipo: 'subida',
      academia,
      endpoint: 'inscripcion-comprobante',
      esperados: [201],
    });
    check(comprobante, { 'comprobante de la solicitud 201': (r) => r.status === 201 }, etiquetas);
    if (comprobante.status === 201) pagosComprobante.add(1, etiquetas);
  }
  return true;
}
