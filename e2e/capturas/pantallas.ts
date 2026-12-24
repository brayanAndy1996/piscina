// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
// Actualizada por la 038c (spec 038-cupo-por-hora, criterios 45 y 48; D-43): el recorrido de la inscripción empieza en «¿A quién inscribes?» y el mes se elige después del plan.
import type { Locator, Page, Route } from '@playwright/test';
import { dniInventado, esperaSegunRetryAfter, pulsarIngresar } from '../ayudas-caja';
import { elegirAQuien, elegirMesCompletoSiSePregunta } from '../utilidades/inscripcion';

// Inventario de pantallas de las capturas (spec 021, criterio 46; tabla «Pantallas por rol y entrega» de `spec.md`). Cada entrega de la 021 la completa con las
// pantallas nuevas que cree; las rutas dependen de los datos sembrados (`DatosDeCapturas`), por eso son funciones.

/** Quién mira la pantalla: cada rol entra con su propia cuenta; `PUBLICO` no tiene sesión. */
export type RolDeCaptura = 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO' | 'NUEVO' | 'SUPERADMIN' | 'PUBLICO';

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

/** Los estados visibles de una solicitud que el seguimiento muestra (021d, criterio 159). */
export type EstadoDeSeguimiento =
  'PENDIENTE_PAGO' | 'EN_VERIFICACION' | 'PAGO_RECHAZADO' | 'CONFIRMADA' | 'CANCELADA' | 'VENCIDA';

/** Una solicitud sembrada: su enlace de seguimiento (el token), su código y el DNI de quien la hizo (para la consulta por código y DNI). */
export interface SolicitudDeCaptura {
  token: string;
  codigo: string;
  dni: string;
}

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
  /** La caja que abrió el administrador, con un egreso e ingresos por los tres métodos. Cada persona tiene su propia caja (030a): la secretaria solo ve las que abrió o cerró. */
  cajaId: string | null;
  /** La caja que abrió la secretaria con su propia sesión: la única de la que ve el detalle y la que usa para cobrar y aprobar. `null` si no se pudo sembrar. */
  cajaIdSecretaria: string | null;
  cierreId: string | null;
  /** El token del enlace de seguimiento de una solicitud real. */
  tokenSeguimiento: string | null;
  /** Una solicitud en cada estado visible, por la API (y «Vencida» por SQL), con su token, su código y su DNI (021d, criterio 159). Falta la clave si esa parte no se pudo sembrar. */
  seguimientos: Partial<Record<EstadoDeSeguimiento, SolicitudDeCaptura>>;
  /** El nombre de una academia creada y suspendida por el Superadmin: la fila «Suspendida» y el diálogo «Reactivar» (021d). `null` si no se pudo sembrar. */
  nombreAcademiaSuspendida: string | null;
  /** El mes (`AAAA-MM`) de la asistencia autorizada fuera de horario de la alumna: el anterior al de hoy en Lima (021c, criterio 118). `null` si no se pudo sembrar. */
  mesDeLaAutorizada: string | null;
  /** El DNI de un alumno activo sin mensualidad de este mes: al marcarlo, el resultado es el rojo «No puede ingresar» (021c). `null` si no se pudo sembrar. */
  dniDelAlumnoSinMensualidad: string | null;
  /** El DNI de un alumno con mensualidad cuya clase cae en otro día de la semana que hoy: al marcarlo, el resultado es el amarillo `FUERA_DE_HORARIO` con «Autorizar» (021c). `null` si no se pudo sembrar. */
  dniDelAlumnoEnOtroDia: string | null;
  /** Cuentas por rol: el DNI es el usuario y la clave. `NUEVO` es una cuenta recién creada que todavía no cambió su contraseña (021d: cambiar contraseña en el modo obligatorio); `dni` queda vacío si no se pudo crear. */
  cuentas: Record<'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO' | 'NUEVO', { dni: string }>;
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
  /** Capturar solo lo que se ve en la ventana (`fullPage: false`): los diálogos (021e, criterio 204), que en la página completa quedan lejos de lo que se mira. */
  soloVentana?: boolean;
  /** Capturar solo en estos anchos (por ejemplo, la grilla de clases con su selector de día, que solo existe a 360 px). Sin ella, los de `ANCHOS_DE_CAPTURA`. */
  soloAnchos?: readonly number[];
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

// --- Administración y configuración (021e, criterio 204) ---
// Los diálogos y estados nuevos, abiertos por su nombre accesible o por una expresión y sin enviar nada (salvo el 409 del cupo, que se simula en el navegador y no llega al servidor).

/** Un diálogo en la ventana (`fullPage: false`) abierto por el nombre accesible de su botón o enlace, sin confirmar. */
const dialogoEnLaVentana = (
  nombre: string,
  rol: RolDeCaptura,
  ruta: Pantalla['ruta'],
  preparar: NonNullable<Pantalla['preparar']>,
): Pantalla => ({ nombre, rol, ruta, preparar, soloVentana: true });

/**
 * En el celular la grilla de clases muestra un día a la vez (grupo «Día de la semana»): se recorren los días hasta que se vea el botón pedido. En anchos mayores el
 * grupo no está y todos los días se ven.
 */
const irAlDiaConElBoton = async (page: Page, nombre: RegExp) => {
  const boton = page.getByRole('button', { name: nombre }).first();
  if (await boton.isVisible()) return;
  const dias = page.getByRole('group', { name: 'Día de la semana' }).getByRole('button');
  const cuantos = await dias.count();
  for (let posicion = 0; posicion < cuantos; posicion += 1) {
    await dias.nth(posicion).click({ timeout: 5000 });
    if (await boton.isVisible()) return;
  }
  throw new Error(`ningún día de la grilla tiene el botón ${String(nombre)}`);
};

/** Abre el diálogo de una clase de la grilla (en el celular, tras llegar a su día). */
const abrirUnaClase = (nombre: RegExp) => async (page: Page) => {
  await irAlDiaConElBoton(page, nombre);
  await abrirDialogoPorNombre(nombre)(page);
};

/** La grilla a 360 px con otro día elegido: el primer día que no es el de hoy y que tiene una clase (si ninguno la tiene, el primero que no es el de hoy). */
const elegirOtroDiaDeLaGrilla = async (page: Page) => {
  const dias = page.getByRole('group', { name: 'Día de la semana' }).getByRole('button');
  const cuantos = await dias.count();
  if (cuantos === 0) throw new Error('el selector de día no está a la vista (solo existe en el celular)');
  // Los botones se recorren por su posición fija (seis, de lunes a sábado): el que está pulsado al abrir es el de hoy.
  const posiciones = Array.from({ length: cuantos }, (_, posicion) => posicion);
  const deHoy = await Promise.all(
    posiciones.map(async (p) => (await dias.nth(p).getAttribute('aria-pressed')) === 'true'),
  );
  const otros = posiciones.filter((p) => !deHoy[p]);
  const clase = page.getByRole('button', { name: /^Editar la clase/ }).first();
  for (const posicion of otros) {
    await dias.nth(posicion).click({ timeout: 5000 });
    if (await clase.isVisible()) return;
  }
  const primero = otros[0];
  if (primero === undefined) throw new Error('no hay otro día que elegir');
  await dias.nth(primero).click({ timeout: 5000 });
};

/** «El cupo es menor que los inscritos»: en Configuración se baja el cupo de las 18:00 y el `PUT` responde en el navegador con el 409 (DT-84); nada llega al servidor. */
const abrirElCupoMenor = async (page: Page) => {
  const patron = /\/api\/configuracion\/cupos-por-hora$/;
  let respondida = false;
  const responder = async (ruta: Route) => {
    if (respondida || ruta.request().method() !== 'PUT') return ruta.fallback();
    respondida = true;
    return ruta.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({
        codigo: 'CUPO_MENOR_QUE_INSCRITOS',
        mensaje: 'Esa hora tiene más inscritos que el cupo nuevo.',
        detalles: { horas: [{ horaInicio: '18:00', inscritos: 28 }] },
      }),
    });
  };
  await page.route(patron, responder);
  const seccion = page.getByRole('region', { name: 'Cupos por hora' });
  await seccion.getByRole('textbox', { name: /18:00 a 19:00/ }).fill('1');
  await seccion.getByRole('button', { name: 'Guardar cupos', exact: true }).click({ timeout: 5000 });
  await page
    .getByRole('dialog', { name: 'El cupo es menor que los inscritos', exact: true })
    .waitFor({ state: 'visible', timeout: 8000 });
};

/** «Restablecer contraseña» desde la búsqueda por DNI: se busca la cuenta recién creada (sin restablecer nada) y se abre el diálogo de confirmación. */
const abrirElRestablecerPorDni = async (page: Page, datos: DatosDeCapturas) => {
  const dni = datos.cuentas.NUEVO.dni;
  if (!dni) throw new Error('no se sembró la cuenta que se busca');
  await page.getByLabel('DNI de la persona').fill(dni);
  await page.getByRole('button', { name: 'Buscar', exact: true }).click({ timeout: 5000 });
  const persona = page.getByRole('region', { name: 'Persona encontrada' });
  await persona.waitFor({ state: 'visible', timeout: 8000 });
  await persona.getByRole('button', { name: 'Restablecer contraseña', exact: true }).click({ timeout: 5000 });
  await page.getByRole('dialog').first().waitFor({ state: 'visible', timeout: 5000 });
};

/** «Registrar cierre» pulsado: la sección «Registrar un cierre» abierta, sin guardar nada. */
const abrirElFormularioDeCierre = async (page: Page) => {
  await page.getByRole('button', { name: 'Registrar cierre', exact: true }).click({ timeout: 5000 });
  await page.getByRole('region', { name: 'Registrar un cierre' }).waitFor({ state: 'visible', timeout: 5000 });
};

/** «Registrar pago» abierto; con `llenar`, también con un pago externo de ejemplo escrito y revisado: queda el diálogo «Confirmar el pago» sin confirmar. */
const abrirElRegistroDePago = (llenar: boolean) => async (page: Page) => {
  await page.getByRole('button', { name: 'Registrar pago', exact: true }).click({ timeout: 5000 });
  const dialogo = page.getByRole('dialog', { name: 'Registrar pago', exact: true });
  await dialogo.waitFor({ state: 'visible', timeout: 5000 });
  if (!llenar) return;
  const entrenador = dialogo.getByLabel('Entrenador', { exact: true });
  await entrenador.locator('option').nth(1).waitFor({ state: 'attached', timeout: 8000 });
  await entrenador.selectOption({ index: 1 });
  await dialogo.getByLabel('Monto (S/)').fill('300.00');
  await dialogo.getByLabel('Concepto', { exact: true }).fill('Sueldo');
  await dialogo.getByRole('radio', { name: /^Externo/ }).check({ timeout: 5000 });
  await dialogo.getByRole('button', { name: 'Revisar el pago', exact: true }).click({ timeout: 5000 });
  await page
    .getByRole('dialog', { name: 'Confirmar el pago', exact: true })
    .waitFor({ state: 'visible', timeout: 5000 });
};

/** Lleva una sección a lo alto de la ventana (para las capturas que miran solo la ventana). */
const llevarArriba = async (locator: Locator) => {
  await locator.waitFor({ state: 'visible', timeout: 8000 });
  await locator.evaluate((elemento) => elemento.scrollIntoView({ block: 'start' }));
};

// --- Páginas públicas, ingreso y plataforma (021d, criterio 159) ---
// Todo se abre por el nombre accesible o por expresiones, sin esperas fijas, y los diálogos se dejan abiertos sin enviar. Lo único que espera tiempo es el límite de la API pública
// (10 consultas por minuto y por conexión): se detecta su mensaje, se espera lo que dura la ventana y se vuelve a pedir.

type PasoDeInscripcion = 'quien' | 'datos' | 'ficha' | 'apoderado' | 'plan' | 'foto' | 'resumen';

/** El título (`h2`) de cada paso, como lo escribe la web. */
const TITULO_DEL_PASO: Readonly<Record<PasoDeInscripcion, string>> = {
  quien: '¿A quién inscribes?',
  datos: 'Datos personales del alumno',
  ficha: 'Ficha médica',
  apoderado: 'Apoderado',
  plan: 'Plan y horario',
  foto: 'Foto (opcional)',
  resumen: 'Resumen y confirmación',
};

/** El DNI inventado de la persona que se inscribe en las capturas: uno solo por corrida (el envío real es uno solo, ver `enviarLaInscripcion`). */
const DNI_DE_LA_INSCRIPCION = dniInventado();
const DNI_DEL_APODERADO = dniInventado();

const dormir = (milisegundos: number) => new Promise<void>((resolver) => setTimeout(resolver, milisegundos));

/** El año de hoy en Lima, para una fecha de nacimiento de menor de edad que no dependa del día en que corre. */
const anioDeHoyEnLima = () =>
  Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(new Date()));

const encabezadoDelPaso = (page: Page, paso: PasoDeInscripcion) =>
  page.getByRole('heading', { level: 2, name: TITULO_DEL_PASO[paso], exact: true });

/** La página pública avisa con este texto cuando la API respondió 429 (lecturas, cotizaciones, consultas o envíos por minuto y por conexión; el marco de la academia dice «solicitudes»). */
const MENSAJE_DE_LIMITE_DEL_FORMULARIO = /Hiciste demasiad[oa]s (consultas|envíos|solicitudes)/;

/** El recorrido chocó con el límite de peticiones de la API pública: hay que esperar la ventana y volver a empezar. */
class LimiteDePeticiones extends Error {}

/** Espera el título de un paso; si en su lugar sale el aviso del límite, deja constancia para que `conEsperaPorLimite` espere y repita. */
async function esperarElPaso(page: Page, paso: PasoDeInscripcion): Promise<void> {
  const encabezado = encabezadoDelPaso(page, paso);
  await encabezado
    .or(page.getByText(MENSAJE_DE_LIMITE_DEL_FORMULARIO))
    .first()
    .waitFor({ state: 'visible', timeout: 15_000 });
  if (!(await encabezado.isVisible())) throw new LimiteDePeticiones(`límite de peticiones antes del paso «${paso}»`);
}

/** Repite el recorrido, tras esperar lo que dura la ventana del límite y recargar la página, mientras la API siga respondiendo 429. */
const conEsperaPorLimite =
  (recorrido: (page: Page, datos: DatosDeCapturas) => Promise<void>) => async (page: Page, datos: DatosDeCapturas) => {
    for (let intento = 0; intento < 4; intento += 1) {
      try {
        await recorrido(page, datos);
        return;
      } catch (error) {
        if (!(error instanceof LimiteDePeticiones)) throw error;
        await dormir(esperaSegunRetryAfter(undefined));
        await page.reload();
      }
    }
    throw new Error('la API siguió respondiendo con el límite de peticiones');
  };

/** Llena lo que pide cada paso (datos inventados) y deja el paso listo para «Siguiente». */
async function llenarElPaso(page: Page, paso: PasoDeInscripcion, menor: boolean): Promise<void> {
  switch (paso) {
    case 'quien':
      await elegirAQuien(page, menor ? 'MENOR' : 'MAYOR');
      return;
    case 'datos':
      await page.getByLabel('Nombres', { exact: true }).fill(menor ? 'Valeria' : 'Lucía');
      await page.getByLabel('Apellidos', { exact: true }).fill('Herrera Campos');
      await page.getByLabel('DNI', { exact: true }).fill(DNI_DE_LA_INSCRIPCION);
      await page.getByLabel('Fecha de nacimiento').fill(menor ? `${anioDeHoyEnLima() - 10}-05-15` : '1995-05-15');
      await page.getByLabel('Celular', { exact: true }).fill('987654321');
      return;
    case 'ficha':
      await page.getByLabel('Tipo de sangre').selectOption({ index: 1 });
      await page.getByLabel('Nombre del contacto').fill('Marta Herrera');
      await page.getByLabel('Celular del contacto').fill('912345678');
      return;
    case 'apoderado':
      await page.getByLabel('Nombres del apoderado').fill('Marta');
      await page.getByLabel('Apellidos del apoderado').fill('Herrera Campos');
      await page.getByLabel('DNI del apoderado').fill(DNI_DEL_APODERADO);
      await page.getByLabel('Celular del apoderado').fill('912345678');
      await page.getByLabel('Parentesco').selectOption({ index: 1 });
      return;
    case 'plan': {
      await page.getByLabel('Nivel', { exact: true }).selectOption('BASICO');
      // Todos los planes se ven (038c): el primero que se puede elegir. Si pregunta el mes, el siguiente completo, que no depende del día del mes.
      await page.getByRole('radio', { disabled: false }).first().check({ timeout: 5000 });
      await elegirMesCompletoSiSePregunta(page);
      // Primero los días del plan y después una sola hora para todos (038b, criterio 42).
      const leyenda = await page
        .getByText(/^Días? \(elige \d+\)$/)
        .first()
        .innerText();
      const necesarios = Number(/elige (\d+)/.exec(leyenda)?.[1] ?? 1);
      const dias = page
        .getByRole('group', { name: /^(Lunes|Martes|Miércoles|Jueves|Viernes|Sábado)$/ })
        .getByRole('checkbox');
      const marcados = page.getByRole('checkbox', { checked: true }).and(dias);
      for (let posicion = 0; posicion < (await dias.count()); posicion += 1) {
        if ((await marcados.count()) >= necesarios) break;
        const casilla = dias.nth(posicion);
        if ((await casilla.isEnabled()) && !(await casilla.isChecked())) await casilla.check({ timeout: 5000 });
      }
      if ((await marcados.count()) < necesarios) throw new Error('el plan no tiene suficientes días');
      await page
        .getByRole('radio', { name: /^\d\d:00 a \d\d:00/ })
        .and(page.locator(':enabled'))
        .first()
        .check({ timeout: 5000 });
      return;
    }
    case 'foto':
    case 'resumen':
      return;
  }
}

/**
 * Recorre la inscripción desde su primer paso, «¿A quién inscribes?», hasta `destino` y se queda ahí. Con `llenarElDestino` también deja llenado el paso final (para ver
 * lo elegido: la persona o el plan).
 */
async function recorrerLaInscripcion(
  page: Page,
  destino: PasoDeInscripcion,
  opciones: { menor?: boolean; llenarElDestino?: boolean } = {},
): Promise<void> {
  const menor = opciones.menor ?? false;
  // El formulario guarda un borrador en la pestaña (D-41) y la página se reutiliza entre capturas: cada recorrido empieza de cero en «¿A quién inscribes?».
  const direccion = page.url();
  await page.goto('/');
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(direccion);
  await page
    .getByRole('heading', { level: 2 })
    .or(page.getByText(MENSAJE_DE_LIMITE_DEL_FORMULARIO))
    .first()
    .waitFor({ state: 'visible', timeout: 15_000 });
  if (await page.getByText(MENSAJE_DE_LIMITE_DEL_FORMULARIO).first().isVisible()) {
    throw new LimiteDePeticiones('límite de peticiones al cargar el formulario');
  }
  const pasos: PasoDeInscripcion[] = [
    'quien',
    ...(menor ? (['apoderado'] as const) : []),
    'datos',
    'ficha',
    'plan',
    'foto',
    'resumen',
  ];
  const final = pasos.indexOf(destino);
  if (final < 0) throw new Error(`el paso «${destino}» no existe en este recorrido`);
  for (let posicion = 0; posicion < final; posicion += 1) {
    const paso = pasos[posicion] as PasoDeInscripcion;
    const siguiente = pasos[posicion + 1] as PasoDeInscripcion;
    await llenarElPaso(page, paso, menor);
    await page.getByRole('button', { name: 'Siguiente', exact: true }).click({ timeout: 10_000 });
    await esperarElPaso(page, siguiente);
  }
  if (opciones.llenarElDestino) await llenarElPaso(page, destino, menor);
}

const inscripcionHasta = (destino: PasoDeInscripcion, opciones: { menor?: boolean; llenarElDestino?: boolean } = {}) =>
  conEsperaPorLimite((page) => recorrerLaInscripcion(page, destino, opciones));

/** El resumen con el código de descuento sembrado aplicado: «Código VERANO10 aplicado.» y las líneas «Precio · Descuento · Total». */
const resumenConCodigo = conEsperaPorLimite(async (page) => {
  await recorrerLaInscripcion(page, 'resumen');
  const seccion = page.getByRole('region', { name: '¿Tienes un código de descuento?' });
  await page.getByRole('textbox', { name: 'Código de descuento' }).fill('VERANO10');
  await seccion.getByRole('button', { name: 'Aplicar', exact: true }).click({ timeout: 5000 });
  const aplicado = seccion.getByText('Código VERANO10 aplicado.');
  await aplicado
    .or(page.getByText(MENSAJE_DE_LIMITE_DEL_FORMULARIO))
    .first()
    .waitFor({ state: 'visible', timeout: 15_000 });
  if (!(await aplicado.isVisible())) throw new LimiteDePeticiones('límite de peticiones al aplicar el código');
  await page.getByLabel('Descuento aplicado').first().waitFor({ state: 'visible', timeout: 5000 });
});

/** El primer paso con los campos vacíos y «Siguiente» pulsado: los mensajes de error junto a cada campo. */
const datosConErrores = conEsperaPorLimite(async (page) => {
  await recorrerLaInscripcion(page, 'datos');
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click({ timeout: 5000 });
  await page.getByRole('alert').first().waitFor({ state: 'visible', timeout: 5000 });
});

/** La respuesta del envío real de la inscripción, para repetirla en los otros dos anchos: el envío tiene un límite de 10 por hora y por conexión. */
let respuestaDelEnvio: { status: number; contentType: string; cuerpo: Buffer } | null = null;

/**
 * La confirmación de la inscripción: llena el recorrido completo, acepta los dos consentimientos obligatorios y envía. El primer ancho hace el envío real (crea una solicitud
 * pendiente); en los otros dos la misma respuesta se entrega a la página sin llamar otra vez a la API, para no gastar el límite de envíos ni reservar más cupos.
 */
const confirmacionDeLaInscripcion = conEsperaPorLimite(async (page) => {
  await recorrerLaInscripcion(page, 'resumen');
  await page.getByRole('checkbox', { name: 'Acepto el tratamiento de datos personales' }).check({ timeout: 5000 });
  await page.getByRole('checkbox', { name: 'Acepto el deslinde de responsabilidad' }).check({ timeout: 5000 });
  const esElEnvio = (url: string, metodo: string) =>
    metodo === 'POST' && /^\/api\/a\/[^/]+\/inscripcion\/?$/.test(new URL(url).pathname);
  const enviar = page.getByRole('button', { name: 'Enviar inscripción', exact: true });
  if (respuestaDelEnvio === null) {
    const [respuesta] = await Promise.all([
      page.waitForResponse((r) => esElEnvio(r.url(), r.request().method()), { timeout: 15_000 }),
      enviar.click({ timeout: 5000 }),
    ]);
    if (!respuesta.ok()) throw new Error(`el envío de la inscripción respondió ${respuesta.status()}`);
    respuestaDelEnvio = {
      status: respuesta.status(),
      contentType: respuesta.headers()['content-type'] ?? 'application/json',
      cuerpo: await respuesta.body(),
    };
  } else {
    const guardada = respuestaDelEnvio;
    const entregar = (ruta: Route) =>
      esElEnvio(ruta.request().url(), ruta.request().method())
        ? ruta.fulfill({ status: guardada.status, contentType: guardada.contentType, body: guardada.cuerpo })
        : ruta.fallback();
    await page.route('**/api/a/*/inscripcion', entregar);
    try {
      await enviar.click({ timeout: 5000 });
      await page
        .getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' })
        .waitFor({ state: 'visible', timeout: 10_000 });
    } finally {
      await page.unroute('**/api/a/*/inscripcion', entregar);
    }
  }
  await page
    .getByRole('heading', { level: 1, name: 'Tu solicitud quedó registrada' })
    .waitFor({ state: 'visible', timeout: 10_000 });
});

const MENSAJE_DE_LIMITE = /Hiciste demasiad[oa]s (consultas|solicitudes)/;

/**
 * Espera la vista de la solicitud («Tu solicitud»). Si la API respondió con el límite de consultas (10 por minuto y por conexión), espera lo que dura la ventana y vuelve a pedir:
 * `volverAPedir` repite la consulta (recarga la página del seguimiento o pulsa «Consultar» otra vez).
 */
async function esperarLaVistaDeLaSolicitud(page: Page, volverAPedir: () => Promise<void>): Promise<void> {
  const vista = page.getByRole('article', { name: 'Tu solicitud' });
  const limite = page.getByText(MENSAJE_DE_LIMITE);
  for (let intento = 0; intento < 4; intento += 1) {
    await vista.or(limite).first().waitFor({ state: 'visible', timeout: 15_000 });
    if (await vista.isVisible()) return;
    await dormir(esperaSegunRetryAfter(undefined));
    await volverAPedir();
  }
  throw new Error('la API siguió respondiendo con el límite de consultas');
}

/** El seguimiento de la solicitud en un estado, por su enlace: espera la vista y, mientras haya límite, vuelve a cargar. */
const seguimientoEnEstado = (estado: EstadoDeSeguimiento) => async (page: Page, datos: DatosDeCapturas) => {
  if (!datos.seguimientos[estado]) throw new Error(`no se sembró la solicitud en estado ${estado}`);
  await esperarLaVistaDeLaSolicitud(page, async () => {
    await page.reload();
  });
};

const solicitudDeCaptura = (datos: DatosDeCapturas, estado: EstadoDeSeguimiento): SolicitudDeCaptura => {
  const solicitud = datos.seguimientos[estado];
  if (!solicitud) throw new Error(`no se sembró la solicitud en estado ${estado}`);
  return solicitud;
};

/** El seguimiento con un enlace que no existe: el mensaje y la salida a «Consultar con mi código y mi DNI». */
const seguimientoNoEncontrado = async (page: Page) => {
  const mensaje = page.getByRole('alert').filter({ hasText: 'No encontramos una solicitud con ese enlace' });
  const limite = page.getByText(MENSAJE_DE_LIMITE);
  for (let intento = 0; intento < 4; intento += 1) {
    await mensaje.or(limite).first().waitFor({ state: 'visible', timeout: 15_000 });
    if (await mensaje.isVisible()) return;
    await dormir(esperaSegunRetryAfter(undefined));
    await page.reload();
  }
  throw new Error('la API siguió respondiendo con el límite de consultas');
};

/** La consulta por código y DNI, ya pulsada: con los datos de la solicitud (o con un DNI que no es el suyo, que da el mensaje de «no encontramos»). */
const consultarPorCodigo =
  (estado: EstadoDeSeguimiento, conDniAjeno = false) =>
  async (page: Page, datos: DatosDeCapturas) => {
    const solicitud = solicitudDeCaptura(datos, estado);
    await page.getByLabel('Código de la solicitud').fill(solicitud.codigo);
    await page.getByLabel('DNI', { exact: true }).fill(conDniAjeno ? dniInventado() : solicitud.dni);
    const consultar = page.getByRole('button', { name: 'Consultar', exact: true });
    await consultar.click({ timeout: 5000 });
    if (conDniAjeno) {
      const mensaje = page
        .getByRole('alert')
        .filter({ hasText: 'No encontramos una solicitud con ese código y ese DNI' });
      const limite = page.getByRole('alert').filter({ hasText: MENSAJE_DE_LIMITE });
      for (let intento = 0; intento < 4; intento += 1) {
        await mensaje.or(limite).first().waitFor({ state: 'visible', timeout: 15_000 });
        if (await mensaje.isVisible()) return;
        await dormir(esperaSegunRetryAfter(undefined));
        await consultar.click({ timeout: 5000 });
      }
      throw new Error('la API siguió respondiendo con el límite de consultas');
    }
    await esperarLaVistaDeLaSolicitud(page, () => consultar.click({ timeout: 5000 }));
  };

/** El ingreso de una academia con credenciales que no existen: el mensaje de error en la tarjeta (sin tocar ninguna cuenta real, para no acercarla al bloqueo). */
const ingresoConError = async (page: Page) => {
  await page.getByLabel('DNI', { exact: true }).fill(dniInventado());
  await page.getByLabel('Contraseña', { exact: true }).fill('Clave-incorrecta-123');
  await pulsarIngresar(page);
  await page.getByRole('alert').first().waitFor({ state: 'visible', timeout: 10_000 });
};

/** El ingreso de la plataforma con un correo y una contraseña que no existen. */
const ingresoDeLaPlataformaConError = async (page: Page) => {
  await page.getByLabel('Correo').fill('nadie@ejemplo.pe');
  await page.getByLabel('Contraseña', { exact: true }).fill('Clave-incorrecta-123');
  await pulsarIngresar(page);
  await page.getByRole('alert').first().waitFor({ state: 'visible', timeout: 10_000 });
};

/** Abre un diálogo de la plataforma por el nombre accesible de su botón (`aria-label`), sin enviar nada. */
const abrirDialogoDeLaPlataforma =
  (nombreDelBoton: (datos: DatosDeCapturas) => string | null, tituloDelDialogo: (datos: DatosDeCapturas) => string) =>
  async (page: Page, datos: DatosDeCapturas) => {
    const nombre = nombreDelBoton(datos);
    if (!nombre) throw new Error('no se sembró la academia de este diálogo');
    await page.getByRole('button', { name: nombre, exact: true }).click({ timeout: 8000 });
    await page
      .getByRole('dialog', { name: tituloDelDialogo(datos), exact: true })
      .waitFor({ state: 'visible', timeout: 8000 });
  };

/** «Administradores de …» con su lista cargada (el botón «Restablecer contraseña» de su primer administrador a la vista). */
const abrirLosAdministradores = async (page: Page, datos: DatosDeCapturas) => {
  await abrirDialogoDeLaPlataforma(
    (d) => `Administradores de ${d.nombreAcademia}`,
    (d) => `Administradores de ${d.nombreAcademia}`,
  )(page, datos);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Restablecer contraseña de / })
    .first()
    .waitFor({ state: 'visible', timeout: 8000 });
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
  // Desde la 025a es la lista de alumnos con sus filtros; con el menú «Acciones» de una fila abierto se captura aparte.
  { nombre: 'alumnos', rol: 'ADMIN', ruta: () => '/panel/alumnos' },
  {
    nombre: 'alumnos-acciones',
    rol: 'ADMIN',
    ruta: () => '/panel/alumnos',
    preparar: async (page: Page) => {
      await page
        .getByRole('button', { name: /^Acciones de / })
        .first()
        .click({ timeout: 5000 });
      await page.getByRole('menu').waitFor({ state: 'visible', timeout: 5000 });
    },
  },
  // El buscador con resultados (021b, criterio 85): se escribe el DNI sembrado de la alumna y se busca.
  {
    nombre: 'alumnos-resultados',
    rol: 'ADMIN',
    ruta: () => '/panel/alumnos',
    preparar: buscarYEsperar('Buscar por DNI o nombre', (d) => d.cuentas.ALUMNO.dni, 'Alumnos encontrados'),
  },
  // La ficha de la alumna con fotos, uso de imagen, clases recuperables, asistencia y mensualidad sembradas (021b-2, criterios 73 y 85).
  { nombre: 'alumno-ficha', rol: 'ADMIN', ruta: (d) => `/panel/alumnos/${d.alumnoId}` },
  { nombre: 'alumno-editar', rol: 'ADMIN', ruta: (d) => `/panel/alumnos/${d.alumnoId}/editar` },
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
  { nombre: 'mis-alumnos', rol: 'ENTRENADOR', ruta: () => '/panel/mis-alumnos' },
  { nombre: 'mis-alumnos-ficha', rol: 'ENTRENADOR', ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}` },
  {
    nombre: 'mis-alumnos-ficha-recomendar-nivel',
    rol: 'ENTRENADOR',
    ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}`,
    preparar: abrirDialogoPorNombre(/^Recomendar cambio de nivel$/),
  },
  // La ficha con su sección «Fotos» (el selector «Subir fotos») a la vista, solo la ventana (021e, criterio 204); no se sube nada.
  {
    nombre: 'mis-alumnos-ficha-subir-fotos',
    rol: 'ENTRENADOR',
    soloVentana: true,
    ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}`,
    preparar: async (page) => {
      await page.locator('input[type="file"]').first().waitFor({ state: 'attached', timeout: 8000 });
      await llevarArriba(page.getByRole('heading', { level: 2, name: 'Fotos', exact: true }));
    },
  },
  // La evaluación del mes ya sembrada: el formulario se abre para corregirla (021c, criterio 118).
  { nombre: 'mis-alumnos-evaluacion', rol: 'ENTRENADOR', ruta: (d) => `/panel/mis-alumnos/${d.alumnoId}/evaluacion` },
  // «Mis pagos» con un pago cancelado y otro anulado sembrados (021c, criterio 118).
  { nombre: 'mis-pagos', rol: 'ENTRENADOR', ruta: () => '/panel/mis-pagos' },

  // --- Públicas, ingreso y plataforma (021d, criterio 159) ---
  { nombre: 'inicio', rol: 'PUBLICO', ruta: () => '/' },
  { nombre: 'ingreso', rol: 'PUBLICO', ruta: (d) => `/a/${d.nombreCorto}/ingresar` },
  // El ingreso con un error: credenciales que no existen, sin tocar ninguna cuenta.
  {
    nombre: 'ingreso-con-error',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/ingresar`,
    preparar: ingresoConError,
  },
  { nombre: 'inscripcion', rol: 'PUBLICO', ruta: (d) => `/a/${d.nombreCorto}/inscripcion` },
  // Cada paso de la inscripción.
  {
    nombre: 'inscripcion-quien',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/inscripcion`,
    preparar: inscripcionHasta('quien', { llenarElDestino: true }),
  },
  {
    nombre: 'inscripcion-datos',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/inscripcion`,
    preparar: inscripcionHasta('datos'),
  },
  {
    nombre: 'inscripcion-datos-con-errores',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/inscripcion`,
    preparar: datosConErrores,
  },
  {
    nombre: 'inscripcion-ficha',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/inscripcion`,
    preparar: inscripcionHasta('ficha'),
  },
  // Para un menor de edad (con fecha de nacimiento de 10 años atrás): el paso «Apoderado».
  {
    nombre: 'inscripcion-apoderado',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/inscripcion`,
    preparar: inscripcionHasta('apoderado', { menor: true }),
  },
  {
    nombre: 'inscripcion-plan',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/inscripcion`,
    preparar: inscripcionHasta('plan', { llenarElDestino: true }),
  },
  {
    nombre: 'inscripcion-foto',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/inscripcion`,
    preparar: inscripcionHasta('foto'),
  },
  {
    nombre: 'inscripcion-resumen',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/inscripcion`,
    preparar: inscripcionHasta('resumen'),
  },
  {
    nombre: 'inscripcion-resumen-con-codigo',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/inscripcion`,
    preparar: resumenConCodigo,
  },
  {
    nombre: 'inscripcion-confirmacion',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/inscripcion`,
    preparar: confirmacionDeLaInscripcion,
  },
  { nombre: 'consulta-solicitud', rol: 'PUBLICO', ruta: (d) => `/a/${d.nombreCorto}/solicitud` },
  // La consulta por código y DNI: la vista reducida (una solicitud cancelada) y el mensaje de «no encontramos» con un DNI que no es el de la solicitud.
  {
    nombre: 'consulta-solicitud-vista-reducida',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/solicitud`,
    preparar: consultarPorCodigo('CANCELADA'),
  },
  {
    nombre: 'consulta-solicitud-no-encontrada',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/solicitud`,
    preparar: consultarPorCodigo('CANCELADA', true),
  },
  // El seguimiento en cada estado de la solicitud. «Pendiente» es `seguimiento` (el de siempre, ahora con los datos de Yape y de transferencia de la academia).
  {
    nombre: 'seguimiento',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/solicitud/${d.tokenSeguimiento ?? 'token-que-no-existe'}`,
    preparar: async (page) => {
      await esperarLaVistaDeLaSolicitud(page, async () => {
        await page.reload();
      });
    },
  },
  ...(
    [
      ['seguimiento-en-verificacion', 'EN_VERIFICACION'],
      ['seguimiento-pago-rechazado', 'PAGO_RECHAZADO'],
      ['seguimiento-confirmada', 'CONFIRMADA'],
      ['seguimiento-cancelada', 'CANCELADA'],
      ['seguimiento-vencida', 'VENCIDA'],
    ] as const
  ).map(([nombre, estado]): Pantalla => ({
    nombre,
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/solicitud/${d.seguimientos[estado]?.token ?? 'token-que-no-existe'}`,
    preparar: seguimientoEnEstado(estado),
  })),
  {
    nombre: 'seguimiento-no-encontrado',
    rol: 'PUBLICO',
    ruta: (d) => `/a/${d.nombreCorto}/solicitud/token-que-no-existe`,
    preparar: seguimientoNoEncontrado,
  },
  // La solicitud pendiente de pago con la sección del comprobante a la vista y su selector de imagen (021e, criterio 204); nada se envía.
  {
    nombre: 'seguimiento-comprobante',
    rol: 'PUBLICO',
    soloVentana: true,
    ruta: (d) => `/a/${d.nombreCorto}/solicitud/${d.seguimientos.PENDIENTE_PAGO?.token ?? 'token-que-no-existe'}`,
    preparar: async (page, datos) => {
      solicitudDeCaptura(datos, 'PENDIENTE_PAGO');
      await esperarLaVistaDeLaSolicitud(page, async () => {
        await page.reload();
      });
      await llevarArriba(page.getByRole('region', { name: 'Pagar con Yape o transferencia' }));
    },
  },
  { nombre: 'no-encontrada', rol: 'PUBLICO', ruta: () => '/esta-pagina-no-existe' },
  { nombre: 'plataforma-ingreso', rol: 'PUBLICO', ruta: () => '/plataforma/ingresar' },
  {
    nombre: 'plataforma-ingreso-con-error',
    rol: 'PUBLICO',
    ruta: () => '/plataforma/ingresar',
    preparar: ingresoDeLaPlataformaConError,
  },
  // Cambiar contraseña en el modo obligatorio: una cuenta recién creada, que todavía no cambió su contraseña inicial.
  { nombre: 'cambiar-clave-obligatorio', rol: 'NUEVO', ruta: () => '/cambiar-clave' },
  { nombre: 'plataforma-academias', rol: 'SUPERADMIN', ruta: () => '/plataforma/academias' },
  {
    nombre: 'plataforma-nueva-academia',
    rol: 'SUPERADMIN',
    ruta: () => '/plataforma/academias',
    preparar: abrirDialogo('Nueva academia'),
  },
  // Los diálogos por academia, abiertos por el nombre accesible de su botón y sin enviar nada.
  {
    nombre: 'plataforma-suspender',
    rol: 'SUPERADMIN',
    ruta: () => '/plataforma/academias',
    preparar: abrirDialogoDeLaPlataforma(
      (d) => `Suspender ${d.nombreAcademia}`,
      (d) => `Suspender ${d.nombreAcademia}`,
    ),
  },
  {
    nombre: 'plataforma-reactivar',
    rol: 'SUPERADMIN',
    ruta: () => '/plataforma/academias',
    preparar: abrirDialogoDeLaPlataforma(
      (d) => (d.nombreAcademiaSuspendida ? `Reactivar ${d.nombreAcademiaSuspendida}` : null),
      (d) => `Reactivar ${d.nombreAcademiaSuspendida ?? ''}`,
    ),
  },
  {
    nombre: 'plataforma-administradores',
    rol: 'SUPERADMIN',
    ruta: () => '/plataforma/academias',
    preparar: abrirLosAdministradores,
  },
  {
    nombre: 'plataforma-nuevo-administrador',
    rol: 'SUPERADMIN',
    ruta: () => '/plataforma/academias',
    preparar: async (page, datos) => {
      await abrirLosAdministradores(page, datos);
      await page.getByRole('button', { name: 'Nuevo administrador', exact: true }).click({ timeout: 5000 });
      await page
        .getByRole('dialog', { name: `Nuevo administrador de ${datos.nombreAcademia}`, exact: true })
        .waitFor({ state: 'visible', timeout: 8000 });
    },
  },
  {
    nombre: 'plataforma-restablecer-clave',
    rol: 'SUPERADMIN',
    ruta: () => '/plataforma/academias',
    preparar: async (page, datos) => {
      await abrirLosAdministradores(page, datos);
      await page
        .getByRole('button', { name: /^Restablecer contraseña de / })
        .first()
        .click({ timeout: 5000 });
      await page
        .getByRole('dialog', { name: /^Restablecer contraseña de /, exact: false })
        .waitFor({ state: 'visible', timeout: 8000 });
    },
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
  { nombre: 'aprobaciones', rol: 'ADMIN', ruta: () => '/panel/aprobaciones' },
  { nombre: 'pagos-entrenadores', rol: 'ADMIN', ruta: () => '/panel/pagos-entrenadores' },

  // Los diálogos y estados de estas pantallas (021e, criterio 204; criterio 198): abiertos por su nombre, sin enviar, solo la ventana.
  dialogoEnLaVentana('usuarios-nuevo-usuario', 'ADMIN', () => '/panel/usuarios', abrirDialogo('Nuevo usuario')),
  dialogoEnLaVentana(
    'usuarios-restablecer',
    'ADMIN',
    () => '/panel/usuarios',
    abrirDialogoPorNombre(/^Restablecer contraseña de /),
  ),
  dialogoEnLaVentana('usuarios-desactivar', 'ADMIN', () => '/panel/usuarios', abrirDialogoPorNombre(/^Desactivar a /)),
  dialogoEnLaVentana('restablecer-dialogo', 'ADMIN', () => '/panel/restablecer', abrirElRestablecerPorDni),
  dialogoEnLaVentana('planes-nuevo', 'ADMIN', () => '/panel/planes', abrirDialogo('Nuevo plan')),
  dialogoEnLaVentana('planes-editar', 'ADMIN', () => '/panel/planes', abrirDialogoPorNombre(/^Editar el plan /)),
  dialogoEnLaVentana('clases-nueva', 'ADMIN', () => '/panel/clases', abrirDialogo('Nueva clase')),
  dialogoEnLaVentana('clases-editar', 'ADMIN', () => '/panel/clases', abrirUnaClase(/^Editar la clase/)),
  dialogoEnLaVentana('configuracion-cupo-menor', 'ADMIN', () => '/panel/configuracion', abrirElCupoMenor),
  // La grilla a 360 px con otro día elegido (el selector de día solo existe en el celular).
  {
    nombre: 'clases-otro-dia',
    rol: 'ADMIN',
    ruta: () => '/panel/clases',
    preparar: elegirOtroDiaDeLaGrilla,
    soloAnchos: [360],
  },
  dialogoEnLaVentana('descuentos-nuevo', 'ADMIN', () => '/panel/descuentos', abrirDialogo('Nuevo código')),
  dialogoEnLaVentana(
    'descuentos-editar',
    'ADMIN',
    () => '/panel/descuentos',
    abrirDialogoPorNombre(/^Editar el código /),
  ),
  // La sección «Registrar un cierre» abierta (no es un diálogo: página completa).
  { nombre: 'cierres-registrar', rol: 'ADMIN', ruta: () => '/panel/cierres', preparar: abrirElFormularioDeCierre },
  dialogoEnLaVentana(
    'cierre-anular',
    'ADMIN',
    (d) => `/panel/cierres/${d.cierreId ?? '00000000-0000-4000-8000-000000000000'}`,
    abrirDialogo('Anular cierre'),
  ),
  dialogoEnLaVentana(
    'cierre-recuperacion',
    'ADMIN',
    (d) => `/panel/cierres/${d.cierreId ?? '00000000-0000-4000-8000-000000000000'}`,
    abrirDialogoPorNombre(/^(Asignar|Cambiar) recuperación de /),
  ),
  dialogoEnLaVentana(
    'aprobaciones-rechazar',
    'ADMIN',
    () => '/panel/aprobaciones',
    abrirDialogoPorNombre(/^Rechazar el cambio de nivel de /),
  ),
  dialogoEnLaVentana(
    'pagos-entrenadores-registrar',
    'ADMIN',
    () => '/panel/pagos-entrenadores',
    abrirElRegistroDePago(false),
  ),
  dialogoEnLaVentana(
    'pagos-entrenadores-confirmar',
    'ADMIN',
    () => '/panel/pagos-entrenadores',
    abrirElRegistroDePago(true),
  ),
  dialogoEnLaVentana(
    'pagos-entrenadores-anular',
    'ADMIN',
    () => '/panel/pagos-entrenadores',
    abrirDialogoPorNombre(/^Anular el pago de /),
  ),
];
