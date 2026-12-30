/**
 * Matriz de permisos (sección 2.1 de los requerimientos, más `APROBAR_PROPUESTAS` de la spec 041, `GESTIONAR_USUARIOS` y `RESTABLECER_CLAVE` de la spec 002, `CONFIGURAR_ACADEMIA` de la spec 003, `AJUSTAR_CAJA` de la spec 030 (que reemplaza a `REABRIR_CAJA` de la 006: la reapertura se eliminó, D-39) `AJUSTAR_MONTO_COBRO` de la spec 007, que desde la 039 es del administrador y de la secretaria (RN-25, D-43 punto 13), y `EXCEPCIONES_ADMINISTRADOR` de la 039, solo del administrador, que reemplaza a `CREAR_CODIGOS_DESCUENTO` y es lo que pide R13, y `VER_AUDITORIA` de la spec 036, solo del administrador, y `MI_CARNET_DE_ENTRENADOR` de la spec 047, solo del entrenador). La
 * comparten la API (guard de permisos) y la web (menú). Quien decide siempre es la API: la web solo muestra u oculta.
 *
 * El guard de la API solo decide si el rol pasa (`puede`); el alcance de cada celda (`SUS_CLASES`, `PROPIO`…) lo aplica el
 * servicio de cada historia.
 */

/** Roles de las cuentas con usuario. "Cliente" no es un rol: su único permiso (autoinscripción) es una ruta pública. */
export const ROLES_USUARIO = ['ADMIN', 'SECRETARIA', 'ENTRENADOR', 'ALUMNO'] as const;
export type RolUsuario = (typeof ROLES_USUARIO)[number];

/**
 * Alcances de una celda de la matriz. `TODO`; `SUS_CLASES`; `PROPIO` ("propia", sus pagos);
 * `SU_CAJA` ("parcial: su caja"); `ALUMNOS` (solo cuentas de alumno); `DATOS_LIMITADOS` (041a: el entrenador ve de cualquier alumno solo lo que necesita para
 * cuidarlo); `CON_APROBACION` (041a: lo que escribe queda pendiente hasta que la secretaria o el administrador lo confirme);
 * `APROBADAS_Y_SUYAS` (041b: el entrenador ve las fotos aprobadas de cualquier autor y las suyas).
 */
export const ALCANCES = [
  'TODO',
  'SUS_CLASES',
  'PROPIO',
  'SU_CAJA',
  'ALUMNOS',
  'DATOS_LIMITADOS',
  'CON_APROBACION',
  'APROBADAS_Y_SUYAS',
] as const;
export type Alcance = (typeof ALCANCES)[number];

export const PERMISOS = [
  'CONFIGURAR_PLANES_HORARIOS_AFORO',
  'AUTORIZAR_CLASES_PARTICULARES',
  'COBRAR_CLASE_PARTICULAR',
  'REGISTRAR_INSCRIPCION_Y_COBRO',
  'VERIFICAR_PAGOS',
  'ABRIR_CERRAR_CAJA',
  'REGISTRAR_ASISTENCIA',
  'MODIFICAR_HORARIO_ALUMNO',
  'VER_FICHA_ALUMNO',
  'EDITAR_RENDIMIENTO',
  'SUBIR_MULTIMEDIA',
  'VER_REPORTES_FINANCIEROS',
  'VER_REPORTES_ASISTENCIA',
  'VER_CARNET',
  'AUTORIZAR_ASISTENCIA_OTRO_HORARIO',
  'REGISTRAR_PAGOS_ENTRENADORES',
  'VER_PAGOS_RECIBIDOS',
  'REGISTRAR_DIAS_CIERRE',
  'HABILITAR_CLASES_RECUPERABLES',
  'AGENDAR_RECUPERACION',
  'EMITIR_CERTIFICADOS',
  'VER_MULTIMEDIA',
  'GESTIONAR_USUARIOS',
  'RESTABLECER_CLAVE',
  'CONFIGURAR_ACADEMIA',
  'AJUSTAR_CAJA',
  'AJUSTAR_MONTO_COBRO',
  'EXCEPCIONES_ADMINISTRADOR',
  'APROBAR_PROPUESTAS',
  'VER_AUDITORIA',
  'MI_CARNET_DE_ENTRENADOR',
] as const;
export type Permiso = (typeof PERMISOS)[number];

export type FilaDePermiso = Readonly<Partial<Record<RolUsuario, Alcance>>>;

/**
 * Qué rol tiene cada permiso y con qué alcance. Una celda ausente es "no". `RESTABLECER_CLAVE` del `ADMIN` vale `TODO`: "no a sí
 * mismo" es una regla del servicio (409 `OPERACION_SOBRE_SI_MISMO`), no un alcance.
 */
export const MATRIZ_PERMISOS: Readonly<Record<Permiso, FilaDePermiso>> = {
  CONFIGURAR_PLANES_HORARIOS_AFORO: { ADMIN: 'TODO' },
  AUTORIZAR_CLASES_PARTICULARES: { ADMIN: 'TODO' },
  COBRAR_CLASE_PARTICULAR: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  REGISTRAR_INSCRIPCION_Y_COBRO: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  VERIFICAR_PAGOS: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  ABRIR_CERRAR_CAJA: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  REGISTRAR_ASISTENCIA: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  MODIFICAR_HORARIO_ALUMNO: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  VER_FICHA_ALUMNO: { ADMIN: 'TODO', SECRETARIA: 'TODO', ENTRENADOR: 'DATOS_LIMITADOS' },
  EDITAR_RENDIMIENTO: { ENTRENADOR: 'CON_APROBACION' },
  SUBIR_MULTIMEDIA: { ADMIN: 'TODO', ENTRENADOR: 'CON_APROBACION' },
  VER_REPORTES_FINANCIEROS: { ADMIN: 'TODO', SECRETARIA: 'SU_CAJA' },
  VER_REPORTES_ASISTENCIA: { ADMIN: 'TODO', SECRETARIA: 'TODO', ENTRENADOR: 'SUS_CLASES', ALUMNO: 'PROPIO' },
  VER_CARNET: { ADMIN: 'TODO', SECRETARIA: 'TODO', ALUMNO: 'PROPIO' },
  AUTORIZAR_ASISTENCIA_OTRO_HORARIO: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  REGISTRAR_PAGOS_ENTRENADORES: { ADMIN: 'TODO' },
  VER_PAGOS_RECIBIDOS: { ENTRENADOR: 'PROPIO' },
  REGISTRAR_DIAS_CIERRE: { ADMIN: 'TODO' },
  HABILITAR_CLASES_RECUPERABLES: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  AGENDAR_RECUPERACION: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  EMITIR_CERTIFICADOS: { ADMIN: 'TODO' },
  VER_MULTIMEDIA: { ADMIN: 'TODO', SECRETARIA: 'TODO', ENTRENADOR: 'APROBADAS_Y_SUYAS', ALUMNO: 'PROPIO' },
  GESTIONAR_USUARIOS: { ADMIN: 'TODO' },
  RESTABLECER_CLAVE: { ADMIN: 'TODO', SECRETARIA: 'ALUMNOS' },
  CONFIGURAR_ACADEMIA: { ADMIN: 'TODO' },
  AJUSTAR_CAJA: { ADMIN: 'TODO' },
  AJUSTAR_MONTO_COBRO: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  EXCEPCIONES_ADMINISTRADOR: { ADMIN: 'TODO' },
  APROBAR_PROPUESTAS: { ADMIN: 'TODO', SECRETARIA: 'TODO' },
  VER_AUDITORIA: { ADMIN: 'TODO' },
  // Spec 047 (D-44.2, D-45.11): el carnet y la foto propios del entrenador. No es `VER_CARNET`: ese abriría las rutas de los carnets de alumnos.
  MI_CARNET_DE_ENTRENADOR: { ENTRENADOR: 'PROPIO' },
};

/**
 * `true` si la celda del rol para ese permiso no está vacía. Falla cerrada: un rol o un permiso que no existen (por ejemplo, un
 * texto que llegó de fuera) no pasan, y no se leen propiedades heredadas.
 */
export function puede(rol: string, permiso: string): boolean {
  if (!Object.hasOwn(MATRIZ_PERMISOS, permiso)) return false;
  const fila = MATRIZ_PERMISOS[permiso as Permiso];
  return Object.hasOwn(fila, rol) && fila[rol as RolUsuario] !== undefined;
}
