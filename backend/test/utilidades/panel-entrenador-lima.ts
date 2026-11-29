import { ejecutarComo } from './base-datos';
import { type AppCarnet } from './escenario-carnet';
import { RUTA_MI_HORARIO, rutaMiAlumno, rutaMiAsistencia } from './escenario-entrenador';
import { pedirCrudo, type RespuestaCruda } from './escenario-panel';
import { cookieDeUsuario, type UsuarioDePrueba } from './usuarios';

/**
 * Ayudas de las pruebas no protegidas de la 012 (T15: criterios 10, 12, 16, 17, 18 y 20): piden las rutas del entrenador con su sesión firmada para el instante que prueban
 * (la cookie del personal dura 12 horas y estas pruebas se mueven por el fin de mes y de año). Todas fijan el reloj de la aplicación en `instante`.
 */

type ClienteDe = Pick<AppCarnet, 'app' | 'reloj'>;

export const cookieDelEntrenadorEn = (entrenador: UsuarioDePrueba, instante: Date): string =>
  cookieDeUsuario(entrenador, instante);

/** `GET /api/mi-horario` con el reloj de la aplicación en `instante`. */
export function horarioEn(ctx: ClienteDe, entrenador: UsuarioDePrueba, instante: Date): Promise<RespuestaCruda> {
  ctx.reloj.fijar(instante);
  return pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: cookieDelEntrenadorEn(entrenador, instante) });
}

/** `GET /api/mis-alumnos/{id}` con el reloj de la aplicación en `instante`. */
export function fichaEn(
  ctx: ClienteDe,
  entrenador: UsuarioDePrueba,
  alumnoId: string,
  instante: Date,
): Promise<RespuestaCruda> {
  ctx.reloj.fijar(instante);
  return pedirCrudo(ctx.app, 'GET', rutaMiAlumno(alumnoId), { cookie: cookieDelEntrenadorEn(entrenador, instante) });
}

/** `GET /api/mis-alumnos/{id}/asistencias[?mes=]` con el reloj de la aplicación en `instante`. */
export function asistenciaDelEntrenadorEn(
  ctx: ClienteDe,
  entrenador: UsuarioDePrueba,
  alumnoId: string,
  instante: Date,
  mes?: string,
): Promise<RespuestaCruda> {
  ctx.reloj.fijar(instante);
  return pedirCrudo(ctx.app, 'GET', rutaMiAsistencia(alumnoId, mes), {
    cookie: cookieDelEntrenadorEn(entrenador, instante),
  });
}

/** Cambia la fecha de nacimiento de un alumno (como dueño de las tablas). */
export async function fijarNacimientoDe(academiaId: string, alumnoId: string, fecha: string): Promise<void> {
  await ejecutarComo(
    'propietario',
    'UPDATE alumnos SET fecha_nacimiento = $3::date WHERE academia_id = $1::uuid AND id = $2::uuid',
    [academiaId, alumnoId, fecha],
    { academiaId },
  );
}
