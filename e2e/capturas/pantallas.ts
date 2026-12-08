import type { Page } from '@playwright/test';

// Inventario de pantallas de las capturas (spec 021, criterio 46; tabla «Pantallas por rol y entrega» de `spec.md`). Cada entrega de la 021 la completa con las
// pantallas nuevas que cree; las rutas dependen de los datos sembrados (`DatosDeCapturas`), por eso son funciones.

/** Quién mira la pantalla: cada rol entra con su propia cuenta; `PUBLICO` no tiene sesión. */
export type RolDeCaptura = 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO' | 'SUPERADMIN' | 'PUBLICO';

/** Los tres anchos de verificación del diseño (celular, tablet y PC) con el alto de su ventana. */
export const ANCHOS_DE_CAPTURA = [
  { ancho: 360, alto: 780 },
  { ancho: 768, alto: 1024 },
  { ancho: 1280, alto: 800 },
] as const;

/** Los anchos de la vista de impresión del ticket: 80 mm (302 px) y A4 (794 px). */
export const ANCHOS_DE_IMPRESION = [
  { ancho: 302, alto: 800 },
  { ancho: 794, alto: 1123 },
] as const;

/** Lo que el sembrado de las capturas devuelve para armar las rutas. Todo es inventado. */
export interface DatosDeCapturas {
  nombreCorto: string;
  nombreAcademia: string;
  /** El alumno con ficha, evaluación y mensualidad (la alumna de las pruebas del panel del entrenador). */
  alumnoId: string;
  /** Los ids que salen de las lecturas de la API; `null` si esa parte no se pudo sembrar (la pantalla se captura igual, sin datos). */
  pagoId: string | null;
  cajaId: string | null;
  cierreId: string | null;
  /** El token del enlace de seguimiento de una solicitud real. */
  tokenSeguimiento: string | null;
  /** Cuentas por rol: el DNI es el usuario y la clave. */
  cuentas: Record<'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO', { dni: string }>;
}

export interface Pantalla {
  /** El nombre del archivo: `<nombre>-<ancho>.png`. Solo `a-z`, `0-9` y `-`. */
  nombre: string;
  rol: RolDeCaptura;
  ruta: (datos: DatosDeCapturas) => string;
  /** Si es la vista de impresión (`emulateMedia({ media: 'print' })`) en los anchos de papel en vez de los de pantalla. */
  impresion?: boolean;
  /** Llegar a un estado de la pantalla (un diálogo abierto, un menú desplegado) antes de la captura. */
  preparar?: (page: Page) => Promise<void>;
}

const abrirDialogo = (nombreDelBoton: string) => async (page: Page) => {
  await page.getByRole('button', { name: nombreDelBoton, exact: true }).first().click({ timeout: 5000 });
  await page.getByRole('dialog').first().waitFor({ state: 'visible', timeout: 5000 });
};

/**
 * Abre un diálogo por el nombre accesible de su botón o enlace (una expresión, porque el nombre lleva el código de la solicitud o el nombre del cliente y
 * cambia con la 021b: «Ver comprobante» pasa a «Ver el comprobante»). Sin confirmar nada: la captura es del diálogo abierto y no cambia datos (criterio 85).
 */
const abrirDialogoPorNombre = (nombre: RegExp) => async (page: Page) => {
  await page.getByRole('button', { name: nombre }).first().click({ timeout: 5000 });
  await page.getByRole('dialog').first().waitFor({ state: 'visible', timeout: 5000 });
};

const abrirMenu = async (page: Page) => {
  const boton = page.getByRole('button', { name: 'Menú', exact: true });
  if (await boton.isVisible()) await boton.click();
};

export const PANTALLAS: readonly Pantalla[] = [
  // --- Con sesión: marco, inicio y cambio de contraseña (todos los roles) ---
  { nombre: 'panel-admin', rol: 'ADMIN', ruta: () => '/panel' },
  // El inicio de recepción con datos (021b, criterio 85): la caja abierta con ingresos por los tres métodos, comprobantes por verificar y solicitudes activas en sus tres estados.
  { nombre: 'inicio-recepcion', rol: 'ADMIN', ruta: () => '/panel' },
  { nombre: 'panel-secretaria', rol: 'SECRETARIA', ruta: () => '/panel' },
  { nombre: 'panel-entrenador', rol: 'ENTRENADOR', ruta: () => '/panel' },
  { nombre: 'panel-alumno', rol: 'ALUMNO', ruta: () => '/panel' },
  { nombre: 'cambiar-clave', rol: 'ADMIN', ruta: () => '/cambiar-clave' },
  // El menú desplegado (021a): hoja sobre la barra en el celular, riel con textos en tablet; en PC no hay botón «Menú».
  { nombre: 'panel-admin-menu-abierto', rol: 'ADMIN', ruta: () => '/panel', preparar: abrirMenu },
  { nombre: 'panel-secretaria-menu-abierto', rol: 'SECRETARIA', ruta: () => '/panel', preparar: abrirMenu },

  // --- Administrador y secretaria (021b) ---
  { nombre: 'solicitudes', rol: 'ADMIN', ruta: () => '/panel/solicitudes' },
  { nombre: 'pagos', rol: 'ADMIN', ruta: () => '/panel/pagos' },
  // Diálogos de recepción (021b, criterio 85): abiertos por su nombre accesible, sin confirmar.
  {
    nombre: 'solicitudes-cobrar-efectivo',
    rol: 'ADMIN',
    ruta: () => '/panel/solicitudes',
    preparar: abrirDialogoPorNombre(/^Cobrar en efectivo/),
  },
  {
    nombre: 'solicitudes-ajustar-monto',
    rol: 'ADMIN',
    ruta: () => '/panel/solicitudes',
    preparar: abrirDialogoPorNombre(/^Ajustar (el )?monto/),
  },
  { nombre: 'pagos-aprobar', rol: 'ADMIN', ruta: () => '/panel/pagos', preparar: abrirDialogoPorNombre(/^Aprobar/) },
  { nombre: 'pagos-rechazar', rol: 'ADMIN', ruta: () => '/panel/pagos', preparar: abrirDialogoPorNombre(/^Rechazar/) },
  {
    nombre: 'pagos-ver-comprobante',
    rol: 'ADMIN',
    ruta: () => '/panel/pagos',
    preparar: abrirDialogoPorNombre(/^Ver (el )?comprobante/),
  },
  {
    nombre: 'ticket',
    rol: 'ADMIN',
    ruta: (d) => `/panel/pagos/${d.pagoId ?? '00000000-0000-4000-8000-000000000000'}/ticket`,
  },
  {
    nombre: 'ticket-impresion',
    rol: 'ADMIN',
    impresion: true,
    ruta: (d) => `/panel/pagos/${d.pagoId ?? '00000000-0000-4000-8000-000000000000'}/ticket`,
  },
  { nombre: 'caja', rol: 'ADMIN', ruta: () => '/panel/caja' },
  { nombre: 'caja-cierre', rol: 'ADMIN', ruta: () => '/panel/caja', preparar: abrirDialogo('Cerrar caja') },
  { nombre: 'caja-egreso', rol: 'ADMIN', ruta: () => '/panel/caja', preparar: abrirDialogo('Registrar egreso') },
  { nombre: 'cajas', rol: 'ADMIN', ruta: () => '/panel/cajas' },
  {
    nombre: 'caja-detalle',
    rol: 'ADMIN',
    ruta: (d) => `/panel/cajas/${d.cajaId ?? '00000000-0000-4000-8000-000000000000'}`,
  },
  { nombre: 'alumnos', rol: 'ADMIN', ruta: () => '/panel/alumnos' },
  { nombre: 'alumno-ficha', rol: 'ADMIN', ruta: (d) => `/panel/alumnos/${d.alumnoId}` },
  { nombre: 'mensualidades', rol: 'ADMIN', ruta: () => '/panel/mensualidades' },
  { nombre: 'clases-particulares', rol: 'ADMIN', ruta: () => '/panel/clases-particulares' },
  { nombre: 'solicitudes-secretaria', rol: 'SECRETARIA', ruta: () => '/panel/solicitudes' },
  { nombre: 'pagos-secretaria', rol: 'SECRETARIA', ruta: () => '/panel/pagos' },
  { nombre: 'caja-secretaria', rol: 'SECRETARIA', ruta: () => '/panel/caja' },

  // --- Asistencia y paneles de alumno y entrenador (021c) ---
  { nombre: 'asistencia', rol: 'ADMIN', ruta: () => '/panel/asistencia' },
  { nombre: 'mi-carnet', rol: 'ALUMNO', ruta: () => '/panel/mi-carnet' },
  { nombre: 'mi-horario', rol: 'ENTRENADOR', ruta: () => '/panel/mi-horario' },
  { nombre: 'mis-alumnos-ficha', rol: 'ENTRENADOR', ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}` },
  { nombre: 'mis-alumnos-evaluacion', rol: 'ENTRENADOR', ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}/evaluacion` },
  { nombre: 'mis-pagos', rol: 'ENTRENADOR', ruta: () => '/panel/mis-pagos' },

  // --- Públicas, ingreso y plataforma (021d) ---
  { nombre: 'inicio', rol: 'PUBLICO', ruta: () => '/' },
  { nombre: 'ingreso', rol: 'PUBLICO', ruta: (d) => `/a/${d.nombreCorto}/ingresar` },
  { nombre: 'inscripcion', rol: 'PUBLICO', ruta: (d) => `/a/${d.nombreCorto}/inscripcion` },
  { nombre: 'consulta-solicitud', rol: 'PUBLICO', ruta: (d) => `/a/${d.nombreCorto}/solicitud` },
  {
    nombre: 'seguimiento',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/solicitud/${d.tokenSeguimiento ?? 'token-que-no-existe'}`,
  },
  { nombre: 'no-encontrada', rol: 'PUBLICO', ruta: () => '/esta-pagina-no-existe' },
  { nombre: 'plataforma-ingreso', rol: 'PUBLICO', ruta: () => '/plataforma/ingresar' },
  { nombre: 'plataforma-academias', rol: 'SUPERADMIN', ruta: () => '/plataforma/academias' },
  {
    nombre: 'plataforma-nueva-academia',
    rol: 'SUPERADMIN',
    ruta: () => '/plataforma/academias',
    preparar: abrirDialogo('Nueva academia'),
  },

  // --- Administración (021e) ---
  { nombre: 'usuarios', rol: 'ADMIN', ruta: () => '/panel/usuarios' },
  { nombre: 'restablecer', rol: 'ADMIN', ruta: () => '/panel/restablecer' },
  { nombre: 'restablecer-secretaria', rol: 'SECRETARIA', ruta: () => '/panel/restablecer' },
  { nombre: 'configuracion', rol: 'ADMIN', ruta: () => '/panel/configuracion' },
  { nombre: 'planes', rol: 'ADMIN', ruta: () => '/panel/planes' },
  { nombre: 'clases', rol: 'ADMIN', ruta: () => '/panel/clases' },
  { nombre: 'descuentos', rol: 'ADMIN', ruta: () => '/panel/descuentos' },
  { nombre: 'cierres', rol: 'ADMIN', ruta: () => '/panel/cierres' },
  {
    nombre: 'cierre-detalle',
    rol: 'ADMIN',
    ruta: (d) => `/panel/cierres/${d.cierreId ?? '00000000-0000-4000-8000-000000000000'}`,
  },
  { nombre: 'cambios-de-nivel', rol: 'ADMIN', ruta: () => '/panel/cambios-de-nivel' },
  { nombre: 'pagos-entrenadores', rol: 'ADMIN', ruta: () => '/panel/pagos-entrenadores' },
];
