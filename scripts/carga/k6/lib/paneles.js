// Paneles desde k6 (spec 026, criterio 35): las visitas del alumno (`GET /api/mi-panel`, sus asistencias, cierres y clases recuperables, y a veces su
// carnet) y del entrenador (`GET /api/mi-horario`, `GET /api/mis-alumnos/{id}` y sus asistencias), como las pide la web. Cada usuario virtual
// guarda su propia sesión. En cada respuesta se comprueba que la persona sea de la academia de la sesión y, en el panel, que sea el alumno que entró.
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { comprobarPersona, cruceAcademia } from './aislamiento.js';
import { alAzar, BASE, cuerpoDe, llamar } from './comun.js';
import { sesionDelUsuarioVirtual } from './sesion.js';

export const visitasPanel = new Counter('visitas_panel');

export const CONTADORES_DE_PANELES = ['visitas_panel'];
export const RUTAS_DE_PANELES = [
  'mi-panel',
  'mi-panel-asistencias',
  'mi-panel-cierres',
  'mi-panel-recuperables',
  'mi-carnet',
  'mi-horario',
  'mis-alumnos-ficha',
  'mis-alumnos-asistencias',
];

/** Una visita del alumno o apoderado a su panel: entra si todavía no tiene sesión y pide las cuatro lecturas. */
export function visitarPanelDelAlumno({ academia, apellidosMaternos, alumno, clave, conCarnet }) {
  const etiquetas = { academia };
  const cookie = sesionDelUsuarioVirtual(BASE, academia, alumno.dni, clave, {
    escenario: __ENV.ESCENARIO || 'paneles',
  });
  if (!cookie) return;
  const panelRespuesta = llamar('GET', '/api/mi-panel', { cookie, tipo: 'lectura', academia, endpoint: 'mi-panel' });
  const panel = cuerpoDe(panelRespuesta);
  check(panelRespuesta, { 'mi panel 200': (r) => r.status === 200 }, etiquetas);
  if (!panel || !panel.alumno) return;
  // Solo ese alumno: su DNI y su nombre son los de la cuenta que entró, y su apellido materno es de la academia.
  if (
    panel.alumno.dni !== alumno.dni ||
    panel.alumno.apellidos !== alumno.apellidos ||
    panel.alumno.nombres !== alumno.nombres
  ) {
    cruceAcademia.add(1, etiquetas);
  }
  comprobarPersona(panel.alumno, apellidosMaternos, etiquetas);
  const mes = panel.mesEnCurso;
  for (const [ruta, endpoint] of [
    [`/api/mi-panel/asistencias?mes=${mes}`, 'mi-panel-asistencias'],
    ['/api/mi-panel/cierres', 'mi-panel-cierres'],
    ['/api/mi-panel/clases-recuperables', 'mi-panel-recuperables'],
  ]) {
    const respuesta = llamar('GET', ruta, { cookie, tipo: 'lectura', academia, endpoint });
    check(respuesta, { [`${endpoint} 200`]: (r) => r.status === 200 }, etiquetas);
  }
  if (conCarnet) {
    const carnet = llamar('GET', '/api/mi-carnet', { cookie, tipo: 'lectura', academia, endpoint: 'mi-carnet' });
    check(carnet, { 'mi carnet 200': (r) => r.status === 200 }, etiquetas);
  }
  visitasPanel.add(1, etiquetas);
}

/** Una visita del entrenador antes de su clase: su horario, una clase y 2 fichas de sus alumnos con su asistencia. */
export function visitarComoEntrenador({ academia, apellidosMaternos, entrenadorDni, clave }) {
  const etiquetas = { academia };
  const cookie = sesionDelUsuarioVirtual(BASE, academia, entrenadorDni, clave, {
    escenario: __ENV.ESCENARIO || 'paneles',
  });
  if (!cookie) return;
  const horarioRespuesta = llamar('GET', '/api/mi-horario', {
    cookie,
    tipo: 'lectura',
    academia,
    endpoint: 'mi-horario',
  });
  const horario = cuerpoDe(horarioRespuesta);
  check(horarioRespuesta, { 'mi horario 200': (r) => r.status === 200 }, etiquetas);
  if (!horario || !horario.clases) return;
  const conAlumnos = horario.clases.filter((c) => c.alumnos.length > 0);
  for (const clase of horario.clases)
    for (const alumno of clase.alumnos) comprobarPersona(alumno, apellidosMaternos, etiquetas);
  if (conAlumnos.length === 0) return;
  const clase = alAzar(conAlumnos);
  for (let i = 0; i < 2; i += 1) {
    const alumno = alAzar(clase.alumnos);
    const ficha = llamar('GET', `/api/mis-alumnos/${alumno.id}`, {
      cookie,
      tipo: 'lectura',
      academia,
      endpoint: 'mis-alumnos-ficha',
    });
    const cuerpo = cuerpoDe(ficha);
    check(ficha, { 'ficha de mi alumno 200': (r) => r.status === 200 }, etiquetas);
    if (cuerpo && cuerpo.alumno) comprobarPersona(cuerpo.alumno, apellidosMaternos, etiquetas);
    const asistencias = llamar('GET', `/api/mis-alumnos/${alumno.id}/asistencias?mes=${horario.mes}`, {
      cookie,
      tipo: 'lectura',
      academia,
      endpoint: 'mis-alumnos-asistencias',
    });
    check(asistencias, { 'asistencias de mi alumno 200': (r) => r.status === 200 }, etiquetas);
  }
  visitasPanel.add(1, etiquetas);
}
