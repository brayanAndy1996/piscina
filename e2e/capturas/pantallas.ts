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
  /** Un segundo alumno (adulto, sin aviso médico) con el mes anterior habilitable y sin clases recuperables: su ficha muestra «Habilitar» (021b, criterio 85). */
  segundoAlumnoId: string;
  /** Un tercer alumno, activo y sin mensualidad de este mes: su ficha deja abrir «Renovar» (los otros no tienen mes que renovar todavía). `null` si no se pudo sembrar. */
  alumnoARenovarId: string | null;
  /** Los ids que salen de las lecturas de la API; `null` si esa parte no se pudo sembrar (la pantalla se captura igual, sin datos). */
  pagoId: string | null;
  cajaId: string | null;
  cierreId: string | null;
  /** El token del enlace de seguimiento de una solicitud real. */
  tokenSeguimiento: string | null;
  /** El mes (`AAAA-MM`) de la asistencia autorizada fuera de horario de la alumna: el anterior al de hoy en Lima (021c, criterio 118). `null` si no se pudo sembrar. */
  mesDeLaAutorizada: string | null;
  /** El DNI de un alumno activo sin mensualidad de este mes: al marcarlo, el resultado es el rojo «No puede ingresar» (021c). `null` si no se pudo sembrar. */
  dniDelAlumnoSinMensualidad: string | null;
  /** El DNI de un alumno con mensualidad cuya clase cae en otro día de la semana que hoy: al marcarlo, el resultado es el amarillo `FUERA_DE_HORARIO` con «Autorizar» (021c). `null` si no se pudo sembrar. */
  dniDelAlumnoEnOtroDia: string | null;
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
  preparar?: (page: Page, datos: DatosDeCapturas) => Promise<void>;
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

/** Va a una pestaña de «Clases particulares» por su nombre. */
const irAPestana = async (page: Page, nombre: string) => {
  await page.getByRole('tab', { name: nombre, exact: true }).click({ timeout: 5000 });
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
};

/** Abre un diálogo de una pestaña de «Clases particulares»: va a la pestaña y abre el diálogo por el nombre accesible de su botón, sin confirmar. */
const abrirDialogoEnPestana = (pestana: string, nombre: RegExp) => async (page: Page) => {
  await irAPestana(page, pestana);
  await page.getByRole('button', { name: nombre }).first().waitFor({ state: 'visible', timeout: 8000 });
  await abrirDialogoPorNombre(nombre)(page);
};

/** Escribe un texto en el buscador de personas o de alumnos y busca; espera la lista de resultados por su nombre. */
const buscarYEsperar =
  (etiqueta: string, texto: (datos: DatosDeCapturas) => string, lista: string) =>
  async (page: Page, datos: DatosDeCapturas) => {
    await page.getByLabel(etiqueta, { exact: false }).first().fill(texto(datos));
    await page.getByRole('button', { name: 'Buscar', exact: true }).click({ timeout: 5000 });
    await page.getByRole('list', { name: lista }).waitFor({ state: 'visible', timeout: 8000 });
  };

/** Un control que puede ser un botón, una pestaña o una opción de un grupo (el control segmentado de la 021c los cambia): se busca por su nombre en los tres roles. */
const controlPorNombre = (page: Page, nombre: string) =>
  page
    .getByRole('button', { name: nombre, exact: true })
    .or(page.getByRole('tab', { name: nombre, exact: true }))
    .or(page.getByRole('radio', { name: nombre, exact: true }))
    .first();

/** «Mi horario» en la vista «Semana». */
const irALaSemana = async (page: Page) => {
  await controlPorNombre(page, 'Semana').click({ timeout: 5000 });
  await page.getByRole('heading', { name: /^Domingo/ }).waitFor({ state: 'visible', timeout: 8000 });
};

/** «Mi horario» con la lista de alumnos de una clase de hoy a la vista: la primera clase que dice cuántos alumnos tiene. */
const desplegarUnaClase = async (page: Page) => {
  await page
    .getByRole('button', { name: /\d{2}:\d{2} a \d{2}:\d{2}.*[1-9]\d* alumnos?/ })
    .first()
    .click({ timeout: 5000 });
  await page
    .getByRole('button', { expanded: true, name: /\d{2}:\d{2} a \d{2}:\d{2}/ })
    .first()
    .waitFor({ state: 'visible', timeout: 5000 });
  await page.getByRole('list', { name: 'Alumnos de la clase' }).first().waitFor({ state: 'visible', timeout: 5000 });
};

/** «Mi asistencia» del alumno en el mes de la asistencia autorizada fuera de horario: se elige el mes y se espera su etiqueta. */
const verLaAutorizada = async (page: Page, datos: DatosDeCapturas) => {
  if (!datos.mesDeLaAutorizada) throw new Error('no se sembró la asistencia autorizada');
  await page.getByLabel('Mes', { exact: true }).first().selectOption(datos.mesDeLaAutorizada, { timeout: 5000 });
  await page
    .getByText('Autorizada fuera de horario', { exact: true })
    .first()
    .waitFor({ state: 'visible', timeout: 8000 });
};

/** La asistencia de recepción en «Buscar alumno», con el texto escrito y buscado; espera la lista de resultados. */
const buscarEnLaAsistencia =
  (texto: (datos: DatosDeCapturas) => string) => async (page: Page, datos: DatosDeCapturas) => {
    await controlPorNombre(page, 'Buscar alumno').click({ timeout: 5000 });
    await buscarYEsperar('Buscar por DNI o nombre', texto, 'Alumnos encontrados')(page, datos);
  };

/**
 * Busca al alumno por su DNI y lo registra con «Registrar asistencia de …» hasta ver la tarjeta de resultado. Solo para alumnos sembrados para que el resultado sea un rechazo
 * (rojo o amarillo), que no registra ninguna asistencia: si el DNI no se sembró, la pantalla se omite en vez de marcar a otro alumno.
 */
const marcarYVerElResultado =
  (dni: (datos: DatosDeCapturas) => string | null, resultado: RegExp) => async (page: Page, datos: DatosDeCapturas) => {
    const texto = dni(datos);
    if (!texto) throw new Error('no se sembró el alumno de este resultado');
    await buscarEnLaAsistencia(() => texto)(page, datos);
    await page
      .getByRole('button', { name: /^Registrar asistencia de / })
      .first()
      .click({ timeout: 5000 });
    await page.getByRole('article', { name: resultado }).waitFor({ state: 'visible', timeout: 8000 });
  };

const RESULTADO_ROJO = /^Resultado: No puede ingresar/;
const RESULTADO_AMARILLO = /^Resultado: Atención/;

/** El diálogo «Autorizar asistencia fuera de horario», abierto desde la tarjeta amarilla y sin enviar: espera a que termine de cargar las clases en curso (o diga que no hay). */
const abrirElDialogoDeAutorizar = async (page: Page, datos: DatosDeCapturas) => {
  await marcarYVerElResultado((d) => d.dniDelAlumnoEnOtroDia, RESULTADO_AMARILLO)(page, datos);
  await page.getByRole('button', { name: 'Autorizar', exact: true }).click({ timeout: 5000 });
  const dialogo = page.getByRole('dialog', { name: /Autorizar asistencia fuera de horario/ });
  await dialogo.waitFor({ state: 'visible', timeout: 5000 });
  await dialogo.getByText(/^Cargando/).waitFor({ state: 'hidden', timeout: 8000 });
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
  // Los inicios del alumno y del entrenador con datos (021c, criterio 118): la alumna con mensualidad, asistencias (puntual, tarde y falta), evaluación y fotos; el entrenador con clases hoy.
  { nombre: 'inicio-alumno', rol: 'ALUMNO', ruta: () => '/panel' },
  { nombre: 'inicio-entrenador', rol: 'ENTRENADOR', ruta: () => '/panel' },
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
  // El buscador con resultados (021b, criterio 85): se escribe el DNI sembrado de la alumna y se busca.
  {
    nombre: 'alumnos-resultados',
    rol: 'ADMIN',
    ruta: () => '/panel/alumnos',
    preparar: buscarYEsperar('Buscar por DNI o nombre', (d) => d.cuentas.ALUMNO.dni, 'Alumnos encontrados'),
  },
  // La ficha de la alumna con fotos, uso de imagen, clases recuperables, asistencia y mensualidad sembradas (021b-2, criterios 73 y 85).
  { nombre: 'alumno-ficha', rol: 'ADMIN', ruta: (d) => `/panel/alumnos/${d.alumnoId}` },
  // Los diálogos de la ficha, abiertos por el nombre accesible de su botón y sin confirmar nada (no cambian datos).
  ...(
    [
      ['alumno-ficha-cambiar-horario', /^Cambiar horario de/],
      ['alumno-ficha-regenerar-qr', /^Regenerar QR$/],
      ['alumno-ficha-foto', /^(Cambiar|Agregar) foto$/],
      ['alumno-ficha-asistencia-posterior', /^Registrar asistencia posterior$/],
      ['alumno-ficha-uso-de-imagen', /^Registrar (autorización|revocación)$/],
      ['alumno-ficha-borrar-foto', /^Borrar la foto/],
      ['alumno-ficha-agendar-recuperacion', /^Agendar una recuperación/],
      ['alumno-ficha-anular-recuperables', /^Anular las clases recuperables/],
    ] as const
  ).map(([nombre, boton]): Pantalla => ({
    nombre,
    rol: 'ADMIN',
    ruta: (d) => `/panel/alumnos/${d.alumnoId}`,
    preparar: abrirDialogoPorNombre(boton),
  })),
  {
    nombre: 'alumno-ficha-renovar',
    rol: 'ADMIN',
    ruta: (d) => `/panel/alumnos/${d.alumnoARenovarId ?? d.alumnoId}`,
    preparar: abrirDialogoPorNombre(/^Renovar$/),
  },
  // Un alumno sin recuperables, con el mes anterior habilitable: el diálogo «Habilitar».
  {
    nombre: 'alumno-ficha-habilitar-recuperables',
    rol: 'ADMIN',
    ruta: (d) => `/panel/alumnos/${d.segundoAlumnoId}`,
    preparar: abrirDialogoPorNombre(/^Habilitar$/),
  },
  { nombre: 'mensualidades', rol: 'ADMIN', ruta: () => '/panel/mensualidades' },
  // Clases particulares (021b-2, criterios 75 y 85): cada pestaña y sus diálogos, sin confirmar nada.
  { nombre: 'clases-particulares', rol: 'ADMIN', ruta: () => '/panel/clases-particulares' },
  {
    nombre: 'clases-particulares-nueva',
    rol: 'ADMIN',
    ruta: () => '/panel/clases-particulares',
    preparar: async (page, datos) => {
      await irAPestana(page, 'Nueva clase');
      await buscarYEsperar('Buscar a la persona', (d) => d.cuentas.ALUMNO.dni, 'Personas encontradas')(page, datos);
    },
  },
  {
    nombre: 'clases-particulares-por-cobrar',
    rol: 'ADMIN',
    ruta: () => '/panel/clases-particulares',
    preparar: (page) => irAPestana(page, 'Por cobrar'),
  },
  {
    nombre: 'clases-particulares-por-registrar',
    rol: 'ADMIN',
    ruta: () => '/panel/clases-particulares',
    preparar: (page) => irAPestana(page, 'Por registrar'),
  },
  {
    nombre: 'clases-particulares-cobrar',
    rol: 'ADMIN',
    ruta: () => '/panel/clases-particulares',
    preparar: abrirDialogoEnPestana('Por cobrar', /^Cobrar la clase/),
  },
  {
    nombre: 'clases-particulares-registrar-asistencia',
    rol: 'ADMIN',
    ruta: () => '/panel/clases-particulares',
    preparar: abrirDialogoEnPestana('Por registrar', /^Registrar la asistencia de la clase/),
  },
  {
    nombre: 'clases-particulares-editar',
    rol: 'ADMIN',
    ruta: () => '/panel/clases-particulares',
    preparar: abrirDialogoPorNombre(/^Editar la clase/),
  },
  {
    nombre: 'clases-particulares-reprogramar',
    rol: 'ADMIN',
    ruta: () => '/panel/clases-particulares',
    preparar: abrirDialogoPorNombre(/^Reprogramar la clase/),
  },
  {
    nombre: 'clases-particulares-cancelar',
    rol: 'ADMIN',
    ruta: () => '/panel/clases-particulares',
    preparar: abrirDialogoPorNombre(/^Cancelar la clase/),
  },
  { nombre: 'solicitudes-secretaria', rol: 'SECRETARIA', ruta: () => '/panel/solicitudes' },
  { nombre: 'pagos-secretaria', rol: 'SECRETARIA', ruta: () => '/panel/pagos' },
  { nombre: 'caja-secretaria', rol: 'SECRETARIA', ruta: () => '/panel/caja' },

  // --- Asistencia y paneles de alumno y entrenador (021c) ---
  { nombre: 'asistencia', rol: 'ADMIN', ruta: () => '/panel/asistencia' },
  // Estados de la asistencia de recepción (021c, criterio 118). Los rechazos no registran asistencia: los alumnos sembrados están fuera de su mensualidad o de su día de clase.
  {
    nombre: 'asistencia-resultados',
    rol: 'ADMIN',
    ruta: () => '/panel/asistencia',
    preparar: buscarEnLaAsistencia(() => 'Diego'),
  },
  {
    nombre: 'asistencia-resultado-rojo',
    rol: 'ADMIN',
    ruta: () => '/panel/asistencia',
    preparar: marcarYVerElResultado((d) => d.dniDelAlumnoSinMensualidad, RESULTADO_ROJO),
  },
  {
    nombre: 'asistencia-resultado-amarillo',
    rol: 'ADMIN',
    ruta: () => '/panel/asistencia',
    preparar: marcarYVerElResultado((d) => d.dniDelAlumnoEnOtroDia, RESULTADO_AMARILLO),
  },
  {
    nombre: 'asistencia-autorizar-dialogo',
    rol: 'ADMIN',
    ruta: () => '/panel/asistencia',
    preparar: abrirElDialogoDeAutorizar,
  },
  { nombre: 'mi-carnet', rol: 'ALUMNO', ruta: () => '/panel/mi-carnet' },
  // «Mi asistencia» del alumno en el mes de la asistencia autorizada fuera de horario (021c).
  { nombre: 'mi-asistencia-autorizada', rol: 'ALUMNO', ruta: () => '/panel', preparar: verLaAutorizada },
  { nombre: 'mi-horario', rol: 'ENTRENADOR', ruta: () => '/panel/mi-horario' },
  { nombre: 'mi-horario-semana', rol: 'ENTRENADOR', ruta: () => '/panel/mi-horario', preparar: irALaSemana },
  {
    nombre: 'mi-horario-clase-desplegada',
    rol: 'ENTRENADOR',
    ruta: () => '/panel/mi-horario',
    preparar: desplegarUnaClase,
  },
  { nombre: 'mis-alumnos-ficha', rol: 'ENTRENADOR', ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}` },
  {
    nombre: 'mis-alumnos-ficha-recomendar-nivel',
    rol: 'ENTRENADOR',
    ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}`,
    preparar: abrirDialogoPorNombre(/^Recomendar cambio de nivel$/),
  },
  // La evaluación del mes ya sembrada: el formulario se abre para corregirla (021c, criterio 118).
  { nombre: 'mis-alumnos-evaluacion', rol: 'ENTRENADOR', ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}/evaluacion` },
  // «Mis pagos» con un pago cancelado y otro anulado sembrados (021c, criterio 118).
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
