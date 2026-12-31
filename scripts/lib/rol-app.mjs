// Evaluación del rol de la API (aquagestion_app) a partir de su fila en pg_roles (spec 001, criterio 81, P-13).
// Función pura y sin dependencias: solo módulos de Node, porque el hook de sesión de la nube la importa antes de `npm ci`.
// Ronda 3 del ataque: valores por defecto del rol (criterio 103), privilegios de más (criterio 102) y verificador SCRAM-SHA-256
// de las contraseñas (criterio 104).
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';

/** Nombre del rol de la API cuando la fila no lo trae. */
const ROL_POR_DEFECTO = 'aquagestion_app';

/** Atributos que el rol de la API nunca puede tener: campo de `pg_roles`, palabra de `ALTER ROLE` y cómo se explica. */
export const ATRIBUTOS_PROHIBIDOS = Object.freeze([
  { campo: 'rolsuper', atributo: 'SUPERUSER', explicacion: 'es superusuario' },
  { campo: 'rolbypassrls', atributo: 'BYPASSRLS', explicacion: 'tiene BYPASSRLS' },
  { campo: 'rolreplication', atributo: 'REPLICATION', explicacion: 'tiene REPLICATION' },
  { campo: 'rolcreaterole', atributo: 'CREATEROLE', explicacion: 'tiene CREATEROLE' },
  { campo: 'rolcreatedb', atributo: 'CREATEDB', explicacion: 'tiene CREATEDB' },
]);

/**
 * Problemas del rol, uno por condición, cada uno con su corrección. Lista vacía: rol seguro.
 * `fila`: `{ rolname, rolsuper, rolbypassrls, rolreplication, rolcreaterole, rolcreatedb, es_miembro, roles? }`, donde
 * `roles` (opcional) son los nombres de los roles de los que es miembro. No lleva ni imprime contraseñas.
 * Cualquier valor distinto de `false` en una condición cuenta como activo (falla cerrada).
 */
export function problemasDelRolApp(fila) {
  const rol = typeof fila?.rolname === 'string' && fila.rolname !== '' ? fila.rolname : ROL_POR_DEFECTO;
  const problemas = [];
  for (const { campo, atributo, explicacion } of ATRIBUTOS_PROHIBIDOS) {
    if (fila?.[campo] !== false) {
      problemas.push(`El rol ${rol} ${explicacion}. Corrígelo con un superusuario: ALTER ROLE ${rol} NO${atributo};`);
    }
  }
  if (fila?.es_miembro !== false) {
    const roles = Array.isArray(fila?.roles) && fila.roles.length > 0 ? fila.roles : ['<rol>'];
    const revocaciones = roles.map((otro) => `REVOKE ${otro} FROM ${rol};`).join(' ');
    problemas.push(`El rol ${rol} es miembro de otro rol. Corrígelo con un superusuario: ${revocaciones}`);
  }
  return problemas;
}

// ---------------------------------------------------------------------------------------------------------------------
// Valores por defecto propios del rol (criterio 103, P-19)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Problemas por los valores por defecto propios del rol (`ALTER ROLE aquagestion_app SET …`): `rolconfig` es la columna de
 * `pg_roles` (`string[]` o `null`) y `bases` son los nombres de las bases con filas de `pg_db_role_setting` para el rol. Lista
 * vacía si no hay ninguno; si no, un problema con `ALTER ROLE <rol> RESET ALL;` y uno por base con
 * `ALTER ROLE <rol> IN DATABASE <base> RESET ALL;`. Los valores por defecto de la base para todos los roles no cuentan (los
 * neutraliza cada transacción).
 */
export function problemasDeConfiguracionApp({ rolconfig, bases, rolname } = {}) {
  const rol = typeof rolname === 'string' && rolname !== '' ? rolname : ROL_POR_DEFECTO;
  const problemas = [];
  if (Array.isArray(rolconfig) && rolconfig.length > 0) {
    problemas.push(
      `El rol ${rol} tiene valores por defecto propios (ALTER ROLE ... SET). Corrígelo con un superusuario: ` +
        `ALTER ROLE ${rol} RESET ALL;`,
    );
  }
  for (const base of Array.isArray(bases) ? bases : []) {
    problemas.push(
      `El rol ${rol} tiene valores por defecto propios en la base ${base} (ALTER ROLE ... IN DATABASE ... SET). ` +
        `Corrígelo con un superusuario: ALTER ROLE ${rol} IN DATABASE ${base} RESET ALL;`,
    );
  }
  return problemas;
}

// ---------------------------------------------------------------------------------------------------------------------
// Esquemas del rol (criterio 123, P-29)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Problemas por los esquemas de una base (criterio 123): uno por cada esquema y condición. `esquemasPropios` son los esquemas de
 * los que el rol es dueño; `esquemasConCreate`, los esquemas en los que puede crear (`dePublic` es verdadero si el privilegio
 * llega por `PUBLIC`); `esquemaConSuNombre` es verdadero si existe un esquema llamado como el rol (el `search_path` por defecto,
 * `"$user", public`, lo buscaría antes que `public`). Lista vacía: nada. Cada problema nombra el esquema y la corrección. No
 * modifica nada ni lleva contraseñas.
 */
export function problemasDeEsquemasApp({ esquemasPropios, esquemasConCreate, esquemaConSuNombre, rolname } = {}) {
  const rol = typeof rolname === 'string' && rolname !== '' ? rolname : ROL_POR_DEFECTO;
  const problemas = [];
  for (const esquema of Array.isArray(esquemasPropios) ? esquemasPropios : []) {
    problemas.push(
      `El rol ${rol} es dueño (propietario) del esquema ${esquema}. Corrígelo con un superusuario: ` +
        `ALTER SCHEMA ${esquema} OWNER TO <el usuario de DATABASE_URL>;`,
    );
  }
  for (const { esquema, dePublic } of Array.isArray(esquemasConCreate) ? esquemasConCreate : []) {
    const destino = dePublic ? 'PUBLIC' : rol;
    problemas.push(
      `El rol ${rol} tiene CREATE sobre el esquema ${esquema}${dePublic ? ' (concedido a PUBLIC)' : ''}. ` +
        `Corrígelo con el dueño o un superusuario: REVOKE CREATE ON SCHEMA ${esquema} FROM ${destino};`,
    );
  }
  if (esquemaConSuNombre === true) {
    problemas.push(
      `Existe un esquema con el nombre del rol (${rol}): el search_path por defecto lo buscaría antes que public. ` +
        `Corrígelo con un superusuario: renombra o elimina el esquema (ALTER SCHEMA ${rol} RENAME TO <otro>; o DROP SCHEMA ${rol};).`,
    );
  }
  return problemas;
}

// ---------------------------------------------------------------------------------------------------------------------
// Privilegios permitidos (criterio 102, P-20)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Privilegios que el rol de la API puede tener sobre el esquema `public` (criterio 2). `columna: null` es la tabla entera. Es la
 * misma lista que `backend/src/infraestructura/prisma/privilegios-app.ts` (los scripts no pueden importar el backend): una
 * prueba compara las dos. Toda historia que agregue una tabla amplía las dos listas.
 */
export const PRIVILEGIOS_APP = Object.freeze(
  [
    { tabla: 'academias', columna: null, privilegio: 'SELECT' },
    { tabla: 'academias', columna: null, privilegio: 'INSERT' },
    { tabla: 'academias', columna: 'estado', privilegio: 'UPDATE' },
    { tabla: 'academias', columna: 'motivo_suspension', privilegio: 'UPDATE' },
    { tabla: 'academias', columna: 'suspendida_en', privilegio: 'UPDATE' },
    { tabla: 'academias', columna: 'actualizada_en', privilegio: 'UPDATE' },
    { tabla: 'superadmins', columna: null, privilegio: 'SELECT' },
    { tabla: 'superadmins', columna: 'intentos_fallidos', privilegio: 'UPDATE' },
    { tabla: 'superadmins', columna: 'bloqueado_hasta', privilegio: 'UPDATE' },
    { tabla: 'superadmins', columna: 'ultimo_acceso', privilegio: 'UPDATE' },
    { tabla: 'superadmins', columna: 'version_token', privilegio: 'UPDATE' },
    { tabla: 'superadmins', columna: 'actualizado_en', privilegio: 'UPDATE' },
    { tabla: 'auditoria', columna: null, privilegio: 'SELECT' },
    { tabla: 'auditoria', columna: null, privilegio: 'INSERT' },
    { tabla: 'auditoria_plataforma', columna: null, privilegio: 'SELECT' },
    { tabla: 'auditoria_plataforma', columna: null, privilegio: 'INSERT' },
    { tabla: 'configuraciones', columna: null, privilegio: 'SELECT' },
    { tabla: 'configuraciones', columna: null, privilegio: 'INSERT' },
    { tabla: 'configuraciones', columna: null, privilegio: 'UPDATE' },
    { tabla: 'usuarios', columna: null, privilegio: 'SELECT' },
    { tabla: 'usuarios', columna: null, privilegio: 'INSERT' },
    { tabla: 'usuarios', columna: 'clave_hash', privilegio: 'UPDATE' },
    { tabla: 'usuarios', columna: 'debe_cambiar_clave', privilegio: 'UPDATE' },
    { tabla: 'usuarios', columna: 'estado', privilegio: 'UPDATE' },
    { tabla: 'usuarios', columna: 'version_token', privilegio: 'UPDATE' },
    { tabla: 'usuarios', columna: 'intentos_fallidos', privilegio: 'UPDATE' },
    { tabla: 'usuarios', columna: 'bloqueado_hasta', privilegio: 'UPDATE' },
    { tabla: 'usuarios', columna: 'ultimo_acceso', privilegio: 'UPDATE' },
    { tabla: 'usuarios', columna: 'actualizado_en', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: null, privilegio: 'SELECT' },
    { tabla: 'planes', columna: null, privilegio: 'INSERT' },
    // Lote 037a (criterio 7.3, D-43): un plan sin matrículas se elimina.
    { tabla: 'planes', columna: null, privilegio: 'DELETE' },
    { tabla: 'planes', columna: 'nombre', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'veces_por_semana', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'clases_por_mes', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'duracion_minutos', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'precio', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'dias_permitidos', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'franjas_permitidas', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'niveles_aplicables', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'vigencia_inicio', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'vigencia_fin', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'activo', privilegio: 'UPDATE' },
    { tabla: 'planes', columna: 'actualizado_en', privilegio: 'UPDATE' },
    { tabla: 'clases', columna: null, privilegio: 'SELECT' },
    { tabla: 'clases', columna: null, privilegio: 'INSERT' },
    { tabla: 'clases', columna: 'entrenador_id', privilegio: 'UPDATE' },
    { tabla: 'clases', columna: 'activo', privilegio: 'UPDATE' },
    { tabla: 'clases', columna: 'actualizado_en', privilegio: 'UPDATE' },
    // Historia 031a (criterio 1, D-40): la vigencia de la clase (se dicta desde y hasta un mes).
    { tabla: 'clases', columna: 'vigencia_inicio', privilegio: 'UPDATE' },
    { tabla: 'clases', columna: 'vigencia_fin', privilegio: 'UPDATE' },
    // Historia 005 (criterio 2): las siete tablas de la inscripción. `apoderados` es la única de ellas con DELETE.
    { tabla: 'alumnos', columna: null, privilegio: 'SELECT' },
    { tabla: 'alumnos', columna: null, privilegio: 'INSERT' },
    { tabla: 'alumnos', columna: 'nombres', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'apellidos', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'fecha_nacimiento', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'telefono', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'correo', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'direccion', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'grado_colegio', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'nivel', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'foto_clave', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'actualizado_en', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'estado', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'usuario_id', privilegio: 'UPDATE' },
    // Historia 008a (criterio 1): el token del QR del carnet, su fecha y la clave de la última regeneración. Nada más de `alumnos` cambia.
    { tabla: 'alumnos', columna: 'qr_token', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'qr_generado_en', privilegio: 'UPDATE' },
    { tabla: 'alumnos', columna: 'qr_clave_idempotencia', privilegio: 'UPDATE' },
    { tabla: 'apoderados', columna: null, privilegio: 'SELECT' },
    { tabla: 'apoderados', columna: null, privilegio: 'INSERT' },
    { tabla: 'apoderados', columna: null, privilegio: 'DELETE' },
    { tabla: 'apoderados', columna: 'nombres', privilegio: 'UPDATE' },
    { tabla: 'apoderados', columna: 'apellidos', privilegio: 'UPDATE' },
    { tabla: 'apoderados', columna: 'dni', privilegio: 'UPDATE' },
    { tabla: 'apoderados', columna: 'telefono', privilegio: 'UPDATE' },
    { tabla: 'apoderados', columna: 'parentesco', privilegio: 'UPDATE' },
    { tabla: 'apoderados', columna: 'correo', privilegio: 'UPDATE' },
    { tabla: 'apoderados', columna: 'actualizado_en', privilegio: 'UPDATE' },
    { tabla: 'fichas_medicas', columna: null, privilegio: 'SELECT' },
    { tabla: 'fichas_medicas', columna: null, privilegio: 'INSERT' },
    { tabla: 'fichas_medicas', columna: 'tipo_sangre', privilegio: 'UPDATE' },
    { tabla: 'fichas_medicas', columna: 'enfermedades', privilegio: 'UPDATE' },
    { tabla: 'fichas_medicas', columna: 'alergias', privilegio: 'UPDATE' },
    { tabla: 'fichas_medicas', columna: 'medicamentos', privilegio: 'UPDATE' },
    { tabla: 'fichas_medicas', columna: 'seguro', privilegio: 'UPDATE' },
    { tabla: 'fichas_medicas', columna: 'contacto_emergencia_nombre', privilegio: 'UPDATE' },
    { tabla: 'fichas_medicas', columna: 'contacto_emergencia_telefono', privilegio: 'UPDATE' },
    { tabla: 'fichas_medicas', columna: 'actualizado_en', privilegio: 'UPDATE' },
    { tabla: 'consentimientos', columna: null, privilegio: 'SELECT' },
    { tabla: 'consentimientos', columna: null, privilegio: 'INSERT' },
    { tabla: 'solicitudes_inscripcion', columna: null, privilegio: 'SELECT' },
    { tabla: 'solicitudes_inscripcion', columna: null, privilegio: 'INSERT' },
    { tabla: 'solicitudes_inscripcion', columna: 'estado', privilegio: 'UPDATE' },
    { tabla: 'solicitudes_inscripcion', columna: 'actualizado_en', privilegio: 'UPDATE' },
    { tabla: 'matriculas', columna: null, privilegio: 'SELECT' },
    { tabla: 'matriculas', columna: null, privilegio: 'INSERT' },
    { tabla: 'matriculas', columna: 'estado', privilegio: 'UPDATE' },
    { tabla: 'matriculas', columna: 'reserva_vence_en', privilegio: 'UPDATE' },
    { tabla: 'matriculas', columna: 'actualizado_en', privilegio: 'UPDATE' },
    // Historia 009 (criterio 1): cada asistencia descuenta una clase de la matrícula.
    { tabla: 'matriculas', columna: 'clases_usadas', privilegio: 'UPDATE' },
    { tabla: 'matricula_horarios', columna: null, privilegio: 'SELECT' },
    { tabla: 'matricula_horarios', columna: null, privilegio: 'INSERT' },
    // Historia 010c (criterio 34): el cambio de horario borra los días y horas que salen (segunda excepción a «sin DELETE», junto a `apoderados`).
    { tabla: 'matricula_horarios', columna: null, privilegio: 'DELETE' },
    // Historia 038a (criterios 1 y 2): la app cambia solo el nivel de una fila del horario (y `nivel_desde`, criterio 13 b), y lee la vista con la clase unida (`security_invoker`).
    { tabla: 'matricula_horarios', columna: 'nivel', privilegio: 'UPDATE' },
    { tabla: 'matricula_horarios', columna: 'nivel_desde', privilegio: 'UPDATE' },
    { tabla: 'horarios_con_clase', columna: null, privilegio: 'SELECT' },
    // Historia 006 (criterio 2): las tres tablas de la caja. Nada se borra y los movimientos no cambian (sin UPDATE). En `cajas` solo
    // cambian el estado y `actualizado_en`; en `cierres_caja`, nada (ningún monto de un cierre cambia y, desde la 030, tampoco se registra una reapertura).
    { tabla: 'cajas', columna: null, privilegio: 'SELECT' },
    { tabla: 'cajas', columna: null, privilegio: 'INSERT' },
    { tabla: 'cajas', columna: 'estado', privilegio: 'UPDATE' },
    { tabla: 'cajas', columna: 'actualizado_en', privilegio: 'UPDATE' },
    { tabla: 'movimientos_caja', columna: null, privilegio: 'SELECT' },
    { tabla: 'movimientos_caja', columna: null, privilegio: 'INSERT' },
    { tabla: 'cierres_caja', columna: null, privilegio: 'SELECT' },
    { tabla: 'cierres_caja', columna: null, privilegio: 'INSERT' },
    // Historia 030 (criterio 1; D-39): sin UPDATE de la reapertura; las columnas se quedan con su historia, la app ya no las cambia.
    // Historia 007 (criterio 2): `pagos` (sin DELETE; solo cambian al resolverse el estado, quién y cuándo, el motivo y el ticket). La
    // confirmación pasa al alumno a `ALUMNO_ACTIVO` con su cuenta (`alumnos.estado` y `usuario_id`).
    { tabla: 'pagos', columna: null, privilegio: 'SELECT' },
    { tabla: 'pagos', columna: null, privilegio: 'INSERT' },
    { tabla: 'pagos', columna: 'estado', privilegio: 'UPDATE' },
    { tabla: 'pagos', columna: 'verificado_por', privilegio: 'UPDATE' },
    { tabla: 'pagos', columna: 'verificado_en', privilegio: 'UPDATE' },
    { tabla: 'pagos', columna: 'motivo_rechazo', privilegio: 'UPDATE' },
    { tabla: 'pagos', columna: 'numero_ticket', privilegio: 'UPDATE' },
    { tabla: 'pagos', columna: 'actualizado_en', privilegio: 'UPDATE' },
    // Historia 009 (criterio 1): `asistencias` (una asistencia no cambia ni se borra: sin UPDATE ni DELETE).
    { tabla: 'asistencias', columna: null, privilegio: 'SELECT' },
    { tabla: 'asistencias', columna: null, privilegio: 'INSERT' },
    // Historia 009b (criterio 22): `inasistencias` (una falta no se borra: solo se cubre, una vez, con la asistencia del día).
    { tabla: 'inasistencias', columna: null, privilegio: 'SELECT' },
    { tabla: 'inasistencias', columna: null, privilegio: 'INSERT' },
    { tabla: 'inasistencias', columna: 'asistencia_id', privilegio: 'UPDATE' },
    { tabla: 'inasistencias', columna: 'cubierta_en', privilegio: 'UPDATE' },
    // Historia 013 (criterios 1 y 2): `evaluaciones` (se crea y se corrige: `UPDATE` solo de sus nueve campos y de `actualizado_en`; quién, a quién y de qué mes no cambian; sin
    // `DELETE`) y `solicitudes_cambio_nivel` (se crea y se resuelve una sola vez: `UPDATE` solo de la resolución; sin `DELETE`).
    { tabla: 'evaluaciones', columna: null, privilegio: 'SELECT' },
    { tabla: 'evaluaciones', columna: null, privilegio: 'INSERT' },
    ...[
      'nivel_crol',
      'nivel_espalda',
      'nivel_pecho',
      'nivel_mariposa',
      'resistencia',
      'respiracion',
      'tiempo_25m_cs',
      'tiempo_50m_cs',
      'observaciones',
      'actualizado_en',
    ].map((columna) => ({ tabla: 'evaluaciones', columna, privilegio: 'UPDATE' })),
    { tabla: 'solicitudes_cambio_nivel', columna: null, privilegio: 'SELECT' },
    { tabla: 'solicitudes_cambio_nivel', columna: null, privilegio: 'INSERT' },
    ...['estado', 'resuelta_por', 'resuelta_en', 'motivo_rechazo', 'actualizado_en'].map((columna) => ({
      tabla: 'solicitudes_cambio_nivel',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 014 (criterios 1 y 2): `multimedia` (la foto se reserva, se confirma, se borra y se limpia: `UPDATE` solo del estado, de quién y cuándo la eliminó, de cuándo se borraron
    // sus archivos y de `actualizado_en`; sin `DELETE`). `consentimientos` no cambia: `SELECT` e `INSERT` cubren la columna nueva y sigue siendo evidencia que solo se agrega.
    { tabla: 'multimedia', columna: null, privilegio: 'SELECT' },
    { tabla: 'multimedia', columna: null, privilegio: 'INSERT' },
    ...['estado', 'eliminada_en', 'eliminada_por', 'archivos_borrados_en', 'actualizado_en'].map((columna) => ({
      tabla: 'multimedia',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 041b (criterios 36 y 37): aprobar y rechazar una foto escribe quién, cuándo y el motivo.
    ...['resuelta_por', 'resuelta_en', 'motivo_rechazo'].map((columna) => ({
      tabla: 'multimedia',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 039b (criterio 15): `cobros` (se crea y después solo cambia el ajuste del monto y `actualizado_en`; sin `DELETE`). El dinero salió de `matriculas`.
    { tabla: 'cobros', columna: null, privilegio: 'SELECT' },
    { tabla: 'cobros', columna: null, privilegio: 'INSERT' },
    ...['monto_ajustado', 'motivo_ajuste', 'ajustado_por', 'ajustado_en', 'actualizado_en'].map((columna) => ({
      tabla: 'cobros',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 016 (criterio 1): `clases_particulares` (se crea, se edita mientras está creada, se autoriza, se reprograma, se cobra y se cancela, sin cambiar su academia, quién la creó, cuándo ni
    // su clave de idempotencia: `SELECT`, `INSERT` y `UPDATE` solo de las columnas editables y de `actualizado_en`; sin `DELETE`: una clase se cancela, no se borra). Los privilegios de
    // `pagos` no cambian.
    { tabla: 'clases_particulares', columna: null, privilegio: 'SELECT' },
    { tabla: 'clases_particulares', columna: null, privilegio: 'INSERT' },
    ...[
      'alumno_id',
      'entrenador_id',
      'fecha',
      'hora_inicio',
      'duracion_minutos',
      'precio',
      'estado',
      'autorizada_por',
      'autorizada_en',
      'cancelada_por',
      'cancelada_en',
      'motivo_cancelacion',
      'actualizado_en',
    ].map((columna) => ({ tabla: 'clases_particulares', columna, privilegio: 'UPDATE' })),
    // Historia 017a (criterio 1): `cierres` (se registra y se anula, sin cambiar su fecha, su franja, su motivo, su academia, quién lo registró ni su clave: `SELECT`, `INSERT` y `UPDATE` solo
    // de `estado` y las columnas de la anulación; sin `DELETE`: un cierre se anula, no se borra).
    { tabla: 'cierres', columna: null, privilegio: 'SELECT' },
    { tabla: 'cierres', columna: null, privilegio: 'INSERT' },
    ...['estado', 'anulado_por', 'anulado_en', 'motivo_anulacion', 'actualizado_en'].map((columna) => ({
      tabla: 'cierres',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 017b (criterio 23): `recuperaciones_cierre` (se asigna y se cambia de fecha y hora, sin cambiar su cierre, su clase, su academia ni quién la asignó: `SELECT`, `INSERT` y `UPDATE` solo de
    // `fecha`, `hora_inicio`, `hora_fin`, `actualizado_por`, `actualizado_en` y `vigente` (ronda 1, criterio 42: solo la apaga el trigger de la anulación); sin `DELETE`).
    { tabla: 'recuperaciones_cierre', columna: null, privilegio: 'SELECT' },
    { tabla: 'recuperaciones_cierre', columna: null, privilegio: 'INSERT' },
    ...['fecha', 'hora_inicio', 'hora_fin', 'actualizado_por', 'actualizado_en', 'vigente'].map((columna) => ({
      tabla: 'recuperaciones_cierre',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 018a (criterio 1): `clases_recuperables` (una habilitación se crea, sube su `usadas` de uno en uno y se anula, sin cambiar su cantidad, su fecha límite, su motivo, su academia, su matrícula de
    // origen ni quién la autorizó: `SELECT`, `INSERT` y `UPDATE` solo de `usadas`, `estado` y las columnas de la anulación; sin `DELETE`).
    { tabla: 'clases_recuperables', columna: null, privilegio: 'SELECT' },
    { tabla: 'clases_recuperables', columna: null, privilegio: 'INSERT' },
    ...['usadas', 'estado', 'anulado_por', 'anulado_en', 'motivo_anulacion', 'actualizado_en'].map((columna) => ({
      tabla: 'clases_recuperables',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 018b (criterio 19): `recuperaciones_agendadas` (una agendada se crea, se cancela o recibe su asistencia, sin cambiar su habilitación, su alumno, su clase, su fecha ni quién la agendó: `SELECT`,
    // `INSERT` y `UPDATE` solo de `estado`, `asistencia_id` y las columnas de la cancelación; sin `DELETE`).
    { tabla: 'recuperaciones_agendadas', columna: null, privilegio: 'SELECT' },
    { tabla: 'recuperaciones_agendadas', columna: null, privilegio: 'INSERT' },
    ...['estado', 'asistencia_id', 'cancelada_por', 'cancelada_en', 'motivo_cancelacion', 'actualizado_en'].map(
      (columna) => ({
        tabla: 'recuperaciones_agendadas',
        columna,
        privilegio: 'UPDATE',
      }),
    ),
    // Historia 019 (criterio 2): `pagos_entrenadores` (un pago se crea y se anula, sin cambiar su monto, su entrenador, su periodo, su fecha, su concepto, su origen, su movimiento de caja ni su academia: `SELECT`,
    // `INSERT` y `UPDATE` solo de `estado` y las columnas de la anulación; sin `DELETE`).
    { tabla: 'pagos_entrenadores', columna: null, privilegio: 'SELECT' },
    { tabla: 'pagos_entrenadores', columna: null, privilegio: 'INSERT' },
    ...['estado', 'anulado_por', 'anulado_en', 'motivo_anulacion', 'actualizado_en'].map((columna) => ({
      tabla: 'pagos_entrenadores',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 022a (criterio 1): `logos_academia` (una fila por academia que se crea y se actualiza; la app no la borra: `SELECT`, `INSERT` y `UPDATE` de la tabla entera, sin `DELETE`).
    { tabla: 'logos_academia', columna: null, privilegio: 'SELECT' },
    { tabla: 'logos_academia', columna: null, privilegio: 'INSERT' },
    { tabla: 'logos_academia', columna: null, privilegio: 'UPDATE' },
    // Lote 037b (criterio 6.1): `qrs_yape_academia`, con los mismos privilegios que el logo (sin `DELETE`).
    { tabla: 'qrs_yape_academia', columna: null, privilegio: 'SELECT' },
    { tabla: 'qrs_yape_academia', columna: null, privilegio: 'INSERT' },
    { tabla: 'qrs_yape_academia', columna: null, privilegio: 'UPDATE' },
    // Historia 038b (criterio 16): `cupos_por_hora` (una fila por academia y hora con el cupo, que también es el bloqueo del cupo; se crea y se cambia su cupo, sin cambiar su academia, su hora ni su creación, y
    // la app no la borra: `SELECT`, `INSERT` y `UPDATE` solo de `cupo`, `actualizado_por` y `actualizado_en`; sin `DELETE`). `clases` perdió la columna `aforo`.
    { tabla: 'cupos_por_hora', columna: null, privilegio: 'SELECT' },
    { tabla: 'cupos_por_hora', columna: null, privilegio: 'INSERT' },
    ...['cupo', 'actualizado_por', 'actualizado_en'].map((columna) => ({
      tabla: 'cupos_por_hora',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 042 (edición de los datos del alumno; criterios 1 y 2): el DNI de un alumno y el DNI, los nombres y los apellidos de su cuenta (dos triggers
    // los limitan) y `cambios_datos_alumno` (la app agrega filas y lee las columnas sin valores; los valores anteriores y nuevos completos no los puede leer).
    { tabla: 'alumnos', columna: 'dni', privilegio: 'UPDATE' },
    ...['dni', 'nombres', 'apellidos'].map((columna) => ({ tabla: 'usuarios', columna, privilegio: 'UPDATE' })),
    { tabla: 'cambios_datos_alumno', columna: null, privilegio: 'INSERT' },
    ...['id', 'academia_id', 'auditoria_id', 'alumno_id', 'creado_en'].map((columna) => ({
      tabla: 'cambios_datos_alumno',
      columna,
      privilegio: 'SELECT',
    })),
    // Historia 036b (criterio 22): las dos columnas que calcula la base con esos valores sin los datos de salud.
    ...['valores_antes_visibles', 'valores_despues_visibles'].map((columna) => ({
      tabla: 'cambios_datos_alumno',
      columna,
      privilegio: 'SELECT',
    })),
    // Historia 041a (criterios 10 y 11): `propuestas_evaluacion` y `comentarios_alumno` (se crean y se resuelven: `UPDATE` solo del estado, la resolución, la anulación del comentario y
    // `actualizado_en`; el contenido no cambia; sin `DELETE`).
    { tabla: 'propuestas_evaluacion', columna: null, privilegio: 'SELECT' },
    { tabla: 'propuestas_evaluacion', columna: null, privilegio: 'INSERT' },
    ...['estado', 'resuelta_por', 'resuelta_en', 'motivo_rechazo', 'actualizado_en'].map((columna) => ({
      tabla: 'propuestas_evaluacion',
      columna,
      privilegio: 'UPDATE',
    })),
    { tabla: 'comentarios_alumno', columna: null, privilegio: 'SELECT' },
    { tabla: 'comentarios_alumno', columna: null, privilegio: 'INSERT' },
    ...[
      'estado',
      'resuelta_por',
      'resuelta_en',
      'motivo_rechazo',
      'anulada_por',
      'anulada_en',
      'motivo_anulacion',
      'actualizado_en',
    ].map((columna) => ({ tabla: 'comentarios_alumno', columna, privilegio: 'UPDATE' })),
    // Historia 043a (criterio 13): `bloqueos_cuenta` (un bloqueo se guarda cuando alguien bloqueado paga y se cierra una vez: `UPDATE` solo de las columnas del cierre; sin `DELETE`).
    { tabla: 'bloqueos_cuenta', columna: null, privilegio: 'SELECT' },
    { tabla: 'bloqueos_cuenta', columna: null, privilegio: 'INSERT' },
    { tabla: 'bloqueos_cuenta', columna: 'reactivada_en', privilegio: 'UPDATE' },
    { tabla: 'bloqueos_cuenta', columna: 'reactivada_por', privilegio: 'UPDATE' },
    // Historia 043b (criterio 22): `permisos_sin_pago` (cambian el tope, lo usado, quién lo concedió o retiró y cuándo; nunca el alumno ni el mes) y `asistencias_sin_pago` (solo el aviso y el descuento). Sin `DELETE`.
    { tabla: 'permisos_sin_pago', columna: null, privilegio: 'SELECT' },
    { tabla: 'permisos_sin_pago', columna: null, privilegio: 'INSERT' },
    ...['tope', 'usadas', 'concedido_por', 'concedido_en', 'retirado_por', 'retirado_en', 'actualizado_en'].map(
      (columna) => ({ tabla: 'permisos_sin_pago', columna, privilegio: 'UPDATE' }),
    ),
    { tabla: 'asistencias_sin_pago', columna: null, privilegio: 'SELECT' },
    { tabla: 'asistencias_sin_pago', columna: null, privilegio: 'INSERT' },
    ...['avisado_por', 'avisado_en', 'matricula_id', 'descontada_en'].map((columna) => ({
      tabla: 'asistencias_sin_pago',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 035a (criterio 1): `qr_entrenadores` (solo se regenera el token), `asistencias_entrenador` (solo se anula) y `faltas_entrenador` (solo se inserta). Sin `DELETE`.
    { tabla: 'qr_entrenadores', columna: null, privilegio: 'SELECT' },
    { tabla: 'qr_entrenadores', columna: null, privilegio: 'INSERT' },
    { tabla: 'qr_entrenadores', columna: 'token', privilegio: 'UPDATE' },
    { tabla: 'qr_entrenadores', columna: 'generado_en', privilegio: 'UPDATE' },
    { tabla: 'qr_entrenadores', columna: 'clave_idempotencia', privilegio: 'UPDATE' },
    { tabla: 'asistencias_entrenador', columna: null, privilegio: 'SELECT' },
    { tabla: 'asistencias_entrenador', columna: null, privilegio: 'INSERT' },
    { tabla: 'asistencias_entrenador', columna: 'anulada_en', privilegio: 'UPDATE' },
    { tabla: 'asistencias_entrenador', columna: 'anulada_por', privilegio: 'UPDATE' },
    { tabla: 'asistencias_entrenador', columna: 'motivo_anulacion', privilegio: 'UPDATE' },
    { tabla: 'faltas_entrenador', columna: null, privilegio: 'SELECT' },
    { tabla: 'faltas_entrenador', columna: null, privilegio: 'INSERT' },
    // Historia 047a (criterio 1): `fotos_entrenadores` (se reemplaza la foto; nunca el entrenador ni la academia). Sin `DELETE`.
    { tabla: 'fotos_entrenadores', columna: null, privilegio: 'SELECT' },
    { tabla: 'fotos_entrenadores', columna: null, privilegio: 'INSERT' },
    { tabla: 'fotos_entrenadores', columna: 'clave', privilegio: 'UPDATE' },
    { tabla: 'fotos_entrenadores', columna: 'version', privilegio: 'UPDATE' },
    { tabla: 'fotos_entrenadores', columna: 'actualizado_en', privilegio: 'UPDATE' },
    { tabla: 'fotos_entrenadores', columna: 'actualizado_por', privilegio: 'UPDATE' },
    // Historia 048a (criterio 9): `apariencias_academia` (una fila por academia que se crea y se actualiza; `SELECT`, `INSERT` y `UPDATE` de la tabla entera, sin `DELETE`).
    { tabla: 'apariencias_academia', columna: null, privilegio: 'SELECT' },
    { tabla: 'apariencias_academia', columna: null, privilegio: 'INSERT' },
    { tabla: 'apariencias_academia', columna: null, privilegio: 'UPDATE' },
    // Historia 048b (criterio 21): `fondos_academia` (una fila por academia y forma que se crea y se actualiza; `SELECT`, `INSERT` y `UPDATE` de la tabla entera, sin `DELETE`).
    { tabla: 'fondos_academia', columna: null, privilegio: 'SELECT' },
    { tabla: 'fondos_academia', columna: null, privilegio: 'INSERT' },
    { tabla: 'fondos_academia', columna: null, privilegio: 'UPDATE' },
    // Historia 049 (criterio 5 d): `limites_alumnos` (una fila por academia; `SELECT` e `INSERT` de la tabla y `UPDATE` solo de `limite` y `actualizado_en`, sin `DELETE`).
    { tabla: 'limites_alumnos', columna: null, privilegio: 'SELECT' },
    { tabla: 'limites_alumnos', columna: null, privilegio: 'INSERT' },
    { tabla: 'limites_alumnos', columna: 'limite', privilegio: 'UPDATE' },
    { tabla: 'limites_alumnos', columna: 'actualizado_en', privilegio: 'UPDATE' },
  ].map((privilegio) => Object.freeze(privilegio)),
);

/**
 * Lo que la app podía hacer con tablas o columnas que una migración quita. `db:crear` corre antes de migrar, así que una base que
 * viene de una versión anterior todavía los tiene: se aceptan solo ahí, porque desaparecen con la migración (la API, que revisa
 * con `PRIVILEGIOS_APP` después de migrar, no los acepta). No se agregan a `PRIVILEGIOS_APP`.
 */
const PRIVILEGIOS_POR_RETIRAR = Object.freeze(
  [
    // Historia 038a: `matricula_horarios` reemplaza a `matricula_clases` (20261223120000_horario_de_matricula).
    { tabla: 'matricula_clases', columna: null, privilegio: 'SELECT' },
    { tabla: 'matricula_clases', columna: null, privilegio: 'INSERT' },
    { tabla: 'matricula_clases', columna: null, privilegio: 'DELETE' },
    // Historia 038b: el cupo es por hora y `clases` pierde `aforo` (20261223123500_cupos_por_hora).
    { tabla: 'clases', columna: 'aforo', privilegio: 'UPDATE' },
    // Historia 039a: sin códigos de descuento (20261224060000_precio_fijo).
    { tabla: 'descuentos', columna: null, privilegio: 'SELECT' },
    { tabla: 'descuentos', columna: null, privilegio: 'INSERT' },
    ...[
      'descripcion',
      'tipo',
      'valor',
      'fecha_inicio',
      'fecha_fin',
      'usos_maximos',
      'usos_por_alumno',
      'plan_ids',
      'activo',
      'actualizado_en',
    ].map((columna) => ({ tabla: 'descuentos', columna, privilegio: 'UPDATE' })),
    ...['descuento_id', 'descuento_tipo', 'descuento_valor'].map((columna) => ({
      tabla: 'matriculas',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 039b: el ajuste pasa de `matriculas` a `cobros` (20261224120000_cobros).
    ...['monto_ajustado', 'motivo_ajuste', 'ajustado_por', 'ajustado_en'].map((columna) => ({
      tabla: 'matriculas',
      columna,
      privilegio: 'UPDATE',
    })),
    // Historia 039c: sin aperturas de la inscripción (20261225120000_sin_aperturas).
    { tabla: 'aperturas_inscripcion', columna: null, privilegio: 'SELECT' },
    { tabla: 'aperturas_inscripcion', columna: null, privilegio: 'INSERT' },
    ...['abre_el', 'actualizado_por', 'actualizado_en'].map((columna) => ({
      tabla: 'aperturas_inscripcion',
      columna,
      privilegio: 'UPDATE',
    })),
  ].map((privilegio) => Object.freeze(privilegio)),
);

/** ¿El privilegio es de una tabla o columna que quita una migración que todavía no se aplicó en esa base? */
export function esPrivilegioPorRetirar(efectivo) {
  return estaEn(PRIVILEGIOS_POR_RETIRAR, efectivo);
}

/** ¿Está permitido el privilegio efectivo? `(t, null, p)` si está `(t, null, p)`; `(t, c, p)` si está `(t, null, p)` o `(t, c, p)`. */
function estaPermitido(efectivo) {
  return estaEn(PRIVILEGIOS_APP, efectivo);
}

/** La misma regla sobre cualquier lista de privilegios. */
function estaEn(lista, { tabla, columna, privilegio }) {
  return lista.some(
    (permitido) =>
      permitido.tabla === tabla &&
      permitido.privilegio === privilegio &&
      (permitido.columna === null || (columna !== null && permitido.columna === columna)),
  );
}

/** Texto de un privilegio para los mensajes: `UPDATE (nombre_corto) en academias` o `TRUNCATE en auditoria`. */
function describirPrivilegio({ tabla, columna, privilegio }) {
  return columna === null ? `${privilegio} en ${tabla}` : `${privilegio} (${columna}) en ${tabla}`;
}

/**
 * Los privilegios efectivos del rol (`[{ tabla, columna, privilegio }]`) que no están en `PRIVILEGIOS_APP`, un texto por cada
 * uno con la tabla, el privilegio y, si es de columna, la columna. Lista vacía: nada de más. Un privilegio que falta no se
 * informa.
 */
export function privilegiosDeMas(efectivos) {
  return efectivos.filter((efectivo) => !estaPermitido(efectivo)).map(describirPrivilegio);
}

/** Los privilegios efectivos que no están permitidos (los mismos objetos que recibió `privilegiosDeMas`). */
export function privilegiosNoPermitidos(efectivos) {
  return efectivos.filter((efectivo) => !estaPermitido(efectivo));
}

/**
 * Corrección de un privilegio de más: `REVOKE TRUNCATE ON auditoria FROM aquagestion_app;` o, si lo concede `PUBLIC`,
 * `… FROM PUBLIC;`. Los privilegios de columna: `REVOKE UPDATE (nombre_corto) ON academias FROM …;`. Las secuencias usan
 * `ON SEQUENCE`.
 */
export function correccionDePrivilegio(
  { tabla, columna, privilegio },
  { rol = ROL_POR_DEFECTO, viaPublic = false, secuencia = false } = {},
) {
  const objeto = secuencia ? `SEQUENCE ${tabla}` : tabla;
  const destino = viaPublic ? 'PUBLIC' : rol;
  return columna === null
    ? `REVOKE ${privilegio} ON ${objeto} FROM ${destino};`
    : `REVOKE ${privilegio} (${columna}) ON ${objeto} FROM ${destino};`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Privilegios en todos los esquemas (criterio 130, P-31)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Las únicas funciones sobre las que la app puede tener `EXECUTE` (criterio 130), identificadas por esquema, nombre y argumentos
 * (`pg_get_function_identity_arguments`). Es la misma lista que `FUNCIONES_APP` de
 * `backend/src/infraestructura/prisma/privilegios-app.ts`: una prueba compara las dos. Toda historia que agregue una función a
 * `public` la agrega aquí y allá en su especificación, o revoca en su migración el `EXECUTE` de `PUBLIC`.
 */
export const FUNCIONES_APP = Object.freeze(
  [
    { esquema: 'public', nombre: 'app_academia_actual', argumentos: '' },
    { esquema: 'public', nombre: 'app_es_plataforma', argumentos: '' },
    { esquema: 'public', nombre: 'resolver_academia', argumentos: 'p_nombre_corto text' },
  ].map((funcion) => Object.freeze(funcion)),
);

/** "Esquemas permitidos además de `public`" (criterio 130): hoy ninguno. Solo una especificación la amplía, con su justificación. */
export const ESQUEMAS_PERMITIDOS = Object.freeze([]);

const PRIVILEGIOS_APP_CLAVES = new Set(PRIVILEGIOS_APP.map((p) => JSON.stringify([p.tabla, p.columna, p.privilegio])));

const texto = (valor) => (typeof valor === 'string' ? valor : null);

/** ¿Está permitido el privilegio efectivo? Falla cerrada: un tipo desconocido o un campo que falta no se permite. */
function estaPermitidoEnEsquema(efectivo) {
  const esquema = texto(efectivo?.esquema);
  const objeto = texto(efectivo?.objeto);
  const privilegio = texto(efectivo?.privilegio);
  if (esquema === null || privilegio === null) return false;
  switch (efectivo.tipo) {
    case 'tabla':
    case 'secuencia':
      return (
        objeto !== null &&
        esquema === 'public' &&
        PRIVILEGIOS_APP_CLAVES.has(JSON.stringify([objeto, null, privilegio]))
      );
    case 'columna': {
      const columna = texto(efectivo.columna);
      if (objeto === null || columna === null || esquema !== 'public') return false;
      return estaPermitido({ tabla: objeto, columna, privilegio });
    }
    case 'funcion': {
      const argumentos = texto(efectivo.argumentos);
      return (
        objeto !== null &&
        argumentos !== null &&
        privilegio === 'EXECUTE' &&
        FUNCIONES_APP.some((f) => f.esquema === esquema && f.nombre === objeto && f.argumentos === argumentos)
      );
    }
    case 'esquema':
      return (
        privilegio === 'USAGE' &&
        (esquema === 'public' || efectivo.conObjetosPropios === false || ESQUEMAS_PERMITIDOS.includes(esquema))
      );
    default:
      return false;
  }
}

/** Texto de un privilegio de más para los mensajes: siempre el esquema, el objeto, la columna y el privilegio, los que haya. */
function describirEnEsquema(efectivo) {
  const esquema = texto(efectivo?.esquema);
  const objeto = texto(efectivo?.objeto);
  const privilegio = texto(efectivo?.privilegio) ?? '(privilegio desconocido)';
  const nombre = [esquema ?? '(esquema desconocido)', objeto].filter((parte) => parte !== null).join('.');
  switch (efectivo?.tipo) {
    case 'esquema':
      return `${privilegio} en el esquema ${esquema ?? '(esquema desconocido)'}`;
    case 'tabla':
      return `${privilegio} en ${nombre}`;
    case 'columna':
      return `${privilegio} (${texto(efectivo.columna) ?? '?'}) en ${nombre}`;
    case 'secuencia':
      return `${privilegio} en la secuencia ${nombre}`;
    case 'funcion':
      return `${privilegio} en la función ${nombre}(${texto(efectivo.argumentos) ?? '?'})`;
    default:
      return `${privilegio} en un objeto de tipo desconocido (${texto(efectivo?.tipo) ?? 'sin tipo'}) ${nombre}`;
  }
}

/**
 * Los privilegios efectivos de la app en los esquemas revisados (`{ esquema, tipo, objeto, columna, argumentos, privilegio,
 * conObjetosPropios? }`) que no están permitidos (los mismos objetos que recibió). Tabla, columna y secuencia solo de `public` y
 * solo lo de `PRIVILEGIOS_APP`; `EXECUTE` solo sobre `FUNCIONES_APP`; `USAGE` sobre `public`, sobre un esquema sin objetos propios
 * (`conObjetosPropios` exactamente `false`) o de `ESQUEMAS_PERMITIDOS`. Falla cerrada.
 */
export function privilegiosNoPermitidosEnEsquemas(efectivos) {
  return efectivos.filter((efectivo) => !estaPermitidoEnEsquema(efectivo));
}

/** Como `privilegiosNoPermitidosEnEsquemas`, un texto por cada uno (criterio 130). Lista vacía: nada de más. */
export function privilegiosDeMasEnEsquemas(efectivos) {
  return privilegiosNoPermitidosEnEsquemas(efectivos).map(describirEnEsquema);
}

/**
 * Corrección de un privilegio de más de un esquema (criterio 130): `REVOKE SELECT ON reportes.auditoria_todas FROM aquagestion_app;`
 * o `… FROM PUBLIC;` si llega por `PUBLIC`; `REVOKE SELECT (id) ON reportes.t …`, `REVOKE USAGE ON SEQUENCE …`,
 * `REVOKE EXECUTE ON FUNCTION reportes.f() …` y `REVOKE USAGE ON SCHEMA reportes …`. Los nombres se citan con comillas dobles solo
 * si no son identificadores simples en minúsculas.
 */
export function correccionDePrivilegioEnEsquema(efectivo, { rol = ROL_POR_DEFECTO, viaPublic = false } = {}) {
  const citar = (nombre) => (/^[a-z_][a-z0-9_$]*$/.test(nombre) ? nombre : `"${nombre.replaceAll('"', '""')}"`);
  const destino = viaPublic ? 'PUBLIC' : rol;
  const calificado = `${citar(efectivo.esquema)}${efectivo.objeto === null ? '' : `.${citar(efectivo.objeto)}`}`;
  switch (efectivo.tipo) {
    case 'esquema':
      return `REVOKE ${efectivo.privilegio} ON SCHEMA ${calificado} FROM ${destino};`;
    case 'secuencia':
      return `REVOKE ${efectivo.privilegio} ON SEQUENCE ${calificado} FROM ${destino};`;
    case 'funcion':
      return `REVOKE ${efectivo.privilegio} ON FUNCTION ${calificado}(${efectivo.argumentos}) FROM ${destino};`;
    case 'columna':
      return `REVOKE ${efectivo.privilegio} (${citar(efectivo.columna)}) ON ${calificado} FROM ${destino};`;
    default:
      return `REVOKE ${efectivo.privilegio} ON ${calificado} FROM ${destino};`;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Verificador SCRAM-SHA-256 (criterio 104, P-22)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Verificador SCRAM-SHA-256 de PostgreSQL para una contraseña, calculado aquí (RFC 5802 y RFC 7677) para que la contraseña
 * nunca viaje en claro en un `CREATE ROLE … PASSWORD`: `SCRAM-SHA-256$<iteraciones>:<sal>$<StoredKey>:<ServerKey>`, con los
 * tres valores en base64. PostgreSQL reconoce un valor con ese formato como verificador y lo guarda tal cual, sin importar
 * `password_encryption`.
 *
 * PostgreSQL normaliza la contraseña con SASLprep; para ASCII imprimible (U+0020 a U+007E) no cambia nada, así que cualquier
 * otro carácter lanza un error (que no incluye la contraseña): el verificador podría no coincidir con el que PostgreSQL calcularía.
 */
export function verificadorScram(clave, { sal = randomBytes(16), iteraciones = 4096 } = {}) {
  if (typeof clave !== 'string' || !/^[ -~]*$/.test(clave)) {
    throw new Error(
      'La contraseña tiene caracteres fuera de ASCII imprimible (U+0020 a U+007E) y no se puede guardar como verificador ' +
        'SCRAM-SHA-256. Usa solo letras sin tilde, dígitos, espacios y signos ASCII.',
    );
  }
  const salted = pbkdf2Sync(clave, sal, iteraciones, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', salted).update('Server Key').digest();
  return `SCRAM-SHA-256$${iteraciones}:${sal.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}
