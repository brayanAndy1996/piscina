import { type Alcance, type Permiso, puede, type RolUsuario } from '@aquagestion/contratos';
import {
  BadgeCheck,
  BellRing,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CalendarX,
  ChartColumn,
  ClipboardList,
  type ComponenteIcono,
  Coins,
  HandCoins,
  History,
  IdCard,
  KeyRound,
  Layers,
  ListChecks,
  Medal,
  Receipt,
  ScanLine,
  ScrollText,
  Search,
  Settings,
  UserPlus,
  UserRound,
  UsersRound,
  Wallet,
} from '../../componentes/iconos';
import { alcanceDe } from '../../lib/permisos';

export interface Opcion {
  permiso: Permiso;
  /** Si se indica, la opción solo es para el rol cuya celda de la matriz tiene este alcance (por ejemplo, «Mi carnet» es del `PROPIO`). */
  alcance?: Alcance;
  /** El texto de siempre: es el nombre accesible del enlace en todos los anchos y lo usan las pruebas. */
  texto: string;
  /** El texto que se ve en la barra inferior y en el riel; siempre está contenido en `texto` (WCAG 2.5.3). */
  etiquetaCorta: string;
  icono: ComponenteIcono;
  /** Va en la barra inferior del celular de quien tiene menú largo (DR-14); el resto queda en la hoja del botón «Menú». */
  principalEnCelular?: boolean;
  /** Una dirección que se abre en otra pestaña (el formulario público), en vez de una página del panel. */
  externa?: boolean;
  /**
   * Una parte del inicio (`/panel#mi-asistencia`) y no una página: se dibuja como un enlace común, sin estado activo, porque `NavLink` compara solo la
   * ruta y marcaría el acceso en todo `/panel` (spec 021c, criterio 94; DT-35). Nunca lleva `aria-current`.
   */
  ancla?: boolean;
  ruta: (nombreCorto: string) => string;
}

/**
 * Las opciones del menú, en este orden. Se muestran solo las que el rol permite según `MATRIZ_PERMISOS`; la API vuelve a comprobarlo
 * (spec 002, criterio 48; spec 021, criterios 22 y 25).
 */
export const OPCIONES: readonly Opcion[] = [
  {
    permiso: 'REGISTRAR_INSCRIPCION_Y_COBRO',
    texto: 'Solicitudes de inscripción',
    etiquetaCorta: 'Solicitudes',
    icono: ClipboardList,
    principalEnCelular: true,
    ruta: () => '/panel/solicitudes',
  },
  {
    permiso: 'VERIFICAR_PAGOS',
    texto: 'Pagos por verificar',
    etiquetaCorta: 'Pagos',
    icono: BadgeCheck,
    principalEnCelular: true,
    ruta: () => '/panel/pagos',
  },
  {
    permiso: 'VER_CARNET',
    alcance: 'TODO',
    texto: 'Alumnos y carnets',
    etiquetaCorta: 'Alumnos',
    icono: IdCard,
    ruta: () => '/panel/alumnos',
  },
  {
    permiso: 'REGISTRAR_INSCRIPCION_Y_COBRO',
    texto: 'Mensualidades',
    etiquetaCorta: 'Mensualidades',
    icono: CalendarClock,
    ruta: () => '/panel/mensualidades',
  },
  {
    permiso: 'COBRAR_CLASE_PARTICULAR',
    texto: 'Clases particulares',
    etiquetaCorta: 'Particulares',
    icono: UserRound,
    ruta: () => '/panel/clases-particulares',
  },
  {
    permiso: 'REGISTRAR_DIAS_CIERRE',
    texto: 'Días de cierre',
    etiquetaCorta: 'Cierre',
    icono: CalendarX,
    ruta: () => '/panel/cierres',
  },
  {
    permiso: 'APROBAR_PROPUESTAS',
    texto: 'Aprobaciones',
    etiquetaCorta: 'Aprobaciones',
    icono: ListChecks,
    ruta: () => '/panel/aprobaciones',
  },
  {
    permiso: 'REGISTRAR_ASISTENCIA',
    texto: 'Asistencia',
    etiquetaCorta: 'Asistencia',
    icono: ScanLine,
    ruta: () => '/panel/asistencia',
  },
  {
    // A quién falta avisar que asistió sin pagar (043b, criterio 38).
    permiso: 'REGISTRAR_INSCRIPCION_Y_COBRO',
    texto: 'Asistencias sin pago',
    etiquetaCorta: 'Sin pago',
    icono: BellRing,
    ruta: () => '/panel/asistencias-sin-pago',
  },
  {
    // A quién le faltan clases por programar o por pasar al mes (045b, criterio 33). Administración y secretaria.
    permiso: 'AGENDAR_RECUPERACION',
    texto: 'Clases por completar',
    etiquetaCorta: 'Por completar',
    icono: CalendarPlus,
    ruta: () => '/panel/clases-por-completar',
  },
  {
    permiso: 'VER_CARNET',
    alcance: 'PROPIO',
    texto: 'Mi carnet',
    etiquetaCorta: 'Carnet',
    icono: IdCard,
    principalEnCelular: true,
    ruta: () => '/panel/mi-carnet',
  },
  {
    permiso: 'VER_REPORTES_ASISTENCIA',
    alcance: 'PROPIO',
    texto: 'Mi asistencia',
    etiquetaCorta: 'Asistencia',
    icono: CalendarCheck,
    principalEnCelular: true,
    ancla: true,
    ruta: () => '/panel#mi-asistencia',
  },
  {
    permiso: 'VER_CARNET',
    alcance: 'PROPIO',
    texto: 'Mi nivel',
    etiquetaCorta: 'Nivel',
    icono: Medal,
    principalEnCelular: true,
    ancla: true,
    ruta: () => '/panel#mi-nivel',
  },
  {
    permiso: 'VER_FICHA_ALUMNO',
    alcance: 'DATOS_LIMITADOS',
    texto: 'Mi horario',
    etiquetaCorta: 'Horario',
    icono: CalendarDays,
    principalEnCelular: true,
    ruta: () => '/panel/mi-horario',
  },
  {
    // Cualquier alumno de la academia, con datos limitados (041a, criterio 32; D-43).
    permiso: 'VER_FICHA_ALUMNO',
    alcance: 'DATOS_LIMITADOS',
    texto: 'Alumnos',
    etiquetaCorta: 'Alumnos',
    icono: Search,
    principalEnCelular: true,
    ruta: () => '/panel/mis-alumnos',
  },
  {
    // El entrenador ve la asistencia de sus clases (034, criterio 38; D-42 punto 2). Administración y secretaria la ven en «Reportes».
    permiso: 'VER_REPORTES_ASISTENCIA',
    alcance: 'SUS_CLASES',
    texto: 'Asistencia de mis clases',
    etiquetaCorta: 'Asistencia',
    icono: ChartColumn,
    ruta: () => '/panel/asistencia-de-mis-clases',
  },
  {
    permiso: 'REGISTRAR_INSCRIPCION_Y_COBRO',
    texto: 'Nueva inscripción',
    etiquetaCorta: 'Inscripción',
    icono: UserPlus,
    externa: true,
    ruta: (nombreCorto) => `/a/${encodeURIComponent(nombreCorto)}/inscripcion`,
  },
  {
    permiso: 'ABRIR_CERRAR_CAJA',
    texto: 'Caja',
    etiquetaCorta: 'Caja',
    icono: Wallet,
    principalEnCelular: true,
    ruta: () => '/panel/caja',
  },
  {
    permiso: 'REGISTRAR_PAGOS_ENTRENADORES',
    texto: 'Pagos a entrenadores',
    etiquetaCorta: 'Entrenadores',
    icono: HandCoins,
    ruta: () => '/panel/pagos-entrenadores',
  },
  {
    permiso: 'VER_PAGOS_RECIBIDOS',
    alcance: 'PROPIO',
    texto: 'Mis pagos',
    etiquetaCorta: 'Pagos',
    icono: Coins,
    principalEnCelular: true,
    ruta: () => '/panel/mis-pagos',
  },
  {
    permiso: 'VER_REPORTES_FINANCIEROS',
    texto: 'Historial de caja',
    etiquetaCorta: 'Historial',
    icono: History,
    ruta: () => '/panel/cajas',
  },
  {
    permiso: 'VER_REPORTES_FINANCIEROS',
    texto: 'Cajas del día',
    etiquetaCorta: 'Cajas del día',
    icono: Receipt,
    ruta: () => '/panel/cajas/dia',
  },
  {
    // La ven el administrador (`TODO`) y la secretaria (`SU_CAJA`): sin `alcance`, igual que «Historial de caja» (spec 033, criterio 41).
    permiso: 'VER_REPORTES_FINANCIEROS',
    texto: 'Reportes',
    etiquetaCorta: 'Reportes',
    icono: ChartColumn,
    ruta: () => '/panel/reportes',
  },
  {
    permiso: 'GESTIONAR_USUARIOS',
    texto: 'Usuarios',
    etiquetaCorta: 'Usuarios',
    icono: UsersRound,
    ruta: () => '/panel/usuarios',
  },
  {
    // Solo el administrador: quién hizo cada operación y qué cambió (036, criterio 19).
    permiso: 'VER_AUDITORIA',
    texto: 'Auditoría',
    etiquetaCorta: 'Auditoría',
    icono: ScrollText,
    ruta: () => '/panel/auditoria',
  },
  {
    permiso: 'RESTABLECER_CLAVE',
    texto: 'Restablecer contraseña',
    etiquetaCorta: 'Restablecer',
    icono: KeyRound,
    ruta: () => '/panel/restablecer',
  },
  {
    permiso: 'CONFIGURAR_ACADEMIA',
    texto: 'Configuración',
    etiquetaCorta: 'Configuración',
    icono: Settings,
    ruta: () => '/panel/configuracion',
  },
  {
    permiso: 'CONFIGURAR_PLANES_HORARIOS_AFORO',
    texto: 'Planes',
    etiquetaCorta: 'Planes',
    icono: Layers,
    ruta: () => '/panel/planes',
  },
  {
    permiso: 'CONFIGURAR_PLANES_HORARIOS_AFORO',
    texto: 'Clases y horarios',
    etiquetaCorta: 'Horarios',
    icono: CalendarRange,
    ruta: () => '/panel/clases',
  },
];

/** Hasta esta cantidad de opciones el menú es corto: sin botón «Menú» (Entrenador y Alumno). Con más, es largo (Admin y Secretaria). */
export const LIMITE_MENU_CORTO = 4;

/** Las opciones que el rol puede ver (permiso y alcance de `MATRIZ_PERMISOS`), en el orden de `OPCIONES`. */
export function opcionesDelRol(rol: RolUsuario): Opcion[] {
  return OPCIONES.filter(
    (opcion) =>
      puede(rol, opcion.permiso) && (opcion.alcance === undefined || alcanceDe(rol, opcion.permiso) === opcion.alcance),
  );
}
