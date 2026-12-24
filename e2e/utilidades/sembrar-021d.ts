// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 31 y 41; D-43 punto 9): las clases se siembran sin aforo, el horario se elige por día y hora y el cupo es por hora. No cambia lo que comprueba.
// Actualizada por la 038c (spec 038-cupo-por-hora, criterios 45 y 48; D-43): «¿A quién inscribes?» es el primer paso, el apoderado va antes de los datos y el mes se elige después del plan. No cambia lo que comprueba.
import { randomBytes } from 'node:crypto';
import { type APIRequestContext, type BrowserContext, expect, type Page } from '@playwright/test';
import { llamar } from '../capturas/sembrar';
import type { EstadoDeSeguimiento } from '../capturas/pantallas';
import { elegirAQuien } from './inscripcion';
import type { Recepcion } from './sembrar-recepcion';

// Siembra y ayudas de la E2E de la 021d (`pruebas/diseno.spec.ts`, criterios 152 a 156 y 158; DT-69). Parte de la academia de recepción (`sembrar-recepcion.ts`, que es la de las
// capturas): ya trae una solicitud en cada estado del seguimiento (pendiente, en revisión, rechazada, confirmada, cancelada y vencida), con su token, su código y su DNI; los datos
// de Yape y de transferencia; el código de descuento VERANO10 y una cuenta recién creada que conserva el cambio de contraseña obligatorio. Lo único que le suma es la academia
// suspendida de la plataforma (el sembrado de recepción no recibe la sesión del Superadmin).
//
// Los límites de la API pública (por IP y sumando todas las academias: 10 envíos de inscripción por hora, 10 consultas de seguimiento por minuto, 30 cotizaciones y 60 lecturas por
// minuto) no dan para recorrer cada pantalla en tres anchos: la recepción no cuenta (spec 007, criterio 33; `proteccion-de-prefijos.ts`). Por eso las páginas públicas de estas pruebas
// mandan las peticiones de `/api/a/**` con la cookie de recepción de la academia (`conCookieDeRecepcion`), sin que la página tenga sesión: la web sigue siendo la del visitante
// (su `GET /api/sesion` no lleva la cookie y responde 401, así que no ve el enlace de recepción) y no gasta ni un envío de los 10 por hora de la corrida.

export type EstadoDeSesion = Awaited<ReturnType<BrowserContext['storageState']>>;

export const ESTADOS_DE_SEGUIMIENTO: readonly EstadoDeSeguimiento[] = [
  'PENDIENTE_PAGO',
  'EN_VERIFICACION',
  'PAGO_RECHAZADO',
  'CONFIRMADA',
  'CANCELADA',
  'VENCIDA',
];

/** Cómo se llama cada estado del seguimiento en palabras (el texto propio de su insignia). */
export const TITULO_DEL_ESTADO: Readonly<Record<EstadoDeSeguimiento, string>> = {
  PENDIENTE_PAGO: 'Pendiente de pago',
  EN_VERIFICACION: 'Comprobante en revisión',
  PAGO_RECHAZADO: 'Pago rechazado',
  CONFIRMADA: 'Pago confirmado',
  CANCELADA: 'Cancelada',
  VENCIDA: 'Vencida',
};

/**
 * Lo que la E2E de la 021d exige del sembrado de las capturas: sin una solicitud en cada estado, sin los datos de pago, sin el código de descuento o sin la cuenta nueva las
 * comprobaciones no serían sobre las pantallas que dicen. Si falta algo falla con el motivo, en vez de medir pantallas vacías o sin estado.
 */
export function exigirDatosDeLa021d(recepcion: Recepcion): void {
  const delSembrado = [
    'datos de pago de la academia',
    'solicitud cancelada',
    'solicitud vencida',
    'cuenta con cambio de contraseña obligatorio',
    'código de descuento',
    'comprobante de Yape por verificar',
    'rechazar un comprobante',
    'cobro en efectivo',
    'inscripción',
  ];
  const faltan = [
    ...ESTADOS_DE_SEGUIMIENTO.filter((estado) => !recepcion.datos.seguimientos[estado]).map(
      (estado) => `la solicitud en estado ${estado}`,
    ),
    recepcion.datos.cuentas.NUEVO.dni ? null : 'la cuenta con el cambio de contraseña obligatorio',
    ...recepcion.avisos.filter((aviso) => delSembrado.some((parte) => aviso.startsWith(parte))),
  ].filter((falta) => falta !== null);
  if (faltan.length > 0) throw new Error(`No se pudo sembrar lo de la 021d: ${faltan.join(' | ')}`);
}

/** Crea y suspende una academia con el Superadmin (la fila «Suspendida» y el diálogo «Reactivar» de la plataforma). */
export async function sembrarAcademiaSuspendida(
  plataforma: APIRequestContext,
): Promise<{ nombre: string; nombreCorto: string }> {
  const sufijo = randomBytes(3).toString('hex');
  const nombre = `Academia Suspendida ${sufijo}`;
  const nombreCorto = `suspendida-${sufijo}`;
  const creada = await llamar<{ academia: { id: string } }>(
    plataforma.post('/api/plataforma/academias', { data: { nombre, nombreCorto } }),
    'crear la academia suspendida',
  );
  await llamar(
    plataforma.post(`/api/plataforma/academias/${creada.academia.id}/suspender`, {
      data: { motivo: 'Falta de pago de la mensualidad del sistema' },
    }),
    'suspender la academia',
  );
  return { nombre, nombreCorto };
}

/** La cookie de sesión de la academia (`aq_sesion=…`) de un estado de sesión guardado, lista para mandarla como cabecera. */
export function cabeceraDeCookie(estado: EstadoDeSesion): string {
  const cookie = estado.cookies.find((candidata) => candidata.name === 'aq_sesion');
  if (!cookie) throw new Error('la sesión de recepción no trae la cookie aq_sesion');
  return `${cookie.name}=${cookie.value}`;
}

/**
 * Hace que las peticiones de la página a `/api/a/**` lleven la cookie de recepción (ver la nota de arriba): la página sigue siendo pública y la API no las cuenta contra los límites por
 * IP. Se instala antes de abrir la página.
 */
export async function conCookieDeRecepcion(page: Page, cookie: string): Promise<void> {
  await page.route('**/api/a/**', async (ruta) => {
    const peticion = ruta.request();
    // El ingreso (`POST /api/a/{academia}/sesion`) va tal cual: tiene su propio contador y no se prueba con una cookie ajena.
    if (peticion.method() === 'POST' && /\/sesion\/?$/.test(new URL(peticion.url()).pathname)) {
      await ruta.fallback();
      return;
    }
    const respuesta = await ruta.fetch({ headers: { ...peticion.headers(), cookie } });
    await ruta.fulfill({ response: respuesta });
  });
}

/**
 * Con la ventana de renovación cerrada la API ofrece un solo mes y el paso del plan no pregunta cuál; esta ayuda agrega el mes siguiente a la lista de meses y a los `meses` de los
 * planes que se pueden elegir (solo en esas respuestas) para que la pregunta se pueda ver cualquier día del mes. Se elige siempre el mes en curso, que es el que la API sí ofrece.
 * Con la ventana abierta no cambia nada.
 */
export async function conDosMeses(page: Page, cookie: string): Promise<void> {
  const siguienteDe = (mesEnCurso: string) => {
    const [anio = 0, mes = 1] = mesEnCurso.split('-').map(Number);
    return mes === 12 ? `${anio + 1}-01` : `${anio}-${String(mes + 1).padStart(2, '0')}`;
  };
  await page.route('**/api/a/*/inscripcion/meses', async (ruta) => {
    const respuesta = await ruta.fetch({ headers: { ...ruta.request().headers(), cookie } });
    const cuerpo = (await respuesta.json()) as {
      hoy: string;
      meses: { mes: string; fechaInicio: string; inscripcionHasta: string }[];
      aperturaMesSiguiente: string | null;
    };
    const [enCurso] = cuerpo.meses;
    if (cuerpo.meses.length < 2 && enCurso) {
      const [anio = 0, mes = 1] = enCurso.mes.split('-').map(Number);
      const siguiente = siguienteDe(enCurso.mes);
      const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
      cuerpo.meses.push({
        mes: siguiente,
        fechaInicio: `${siguiente}-01`,
        inscripcionHasta: `${enCurso.mes}-${String(ultimo).padStart(2, '0')}`,
      });
      cuerpo.aperturaMesSiguiente = null;
    }
    await ruta.fulfill({ response: respuesta, json: cuerpo });
  });
  await page.route(/\/api\/a\/[^/]+\/inscripcion(\?.*)?$/, async (ruta) => {
    // El envío (`POST` a la misma dirección) sigue por donde iba.
    if (ruta.request().method() !== 'GET') {
      await ruta.fallback();
      return;
    }
    const respuesta = await ruta.fetch({ headers: { ...ruta.request().headers(), cookie } });
    const cuerpo = (await respuesta.json()) as { planes?: { meses: string[] }[] };
    for (const plan of cuerpo.planes ?? []) {
      const [primero] = plan.meses;
      if (plan.meses.length === 1 && primero) plan.meses.push(siguienteDe(primero));
    }
    await ruta.fulfill({ response: respuesta, json: cuerpo });
  });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// El recorrido de la inscripción
// ---------------------------------------------------------------------------------------------------------------------------------------------------

export type PasoDeInscripcion = 'quien' | 'datos' | 'ficha' | 'apoderado' | 'plan' | 'foto' | 'resumen';

/** El título (`h2`) de cada paso, como lo escribe la web. */
export const TITULO_DEL_PASO: Readonly<Record<PasoDeInscripcion, string>> = {
  quien: '¿A quién inscribes?',
  datos: 'Datos personales del alumno',
  ficha: 'Ficha médica',
  apoderado: 'Apoderado',
  plan: 'Plan y horario',
  foto: 'Foto (opcional)',
  resumen: 'Resumen y confirmación',
};

export interface PersonaDeLaInscripcion {
  menor: boolean;
  dni: string;
  dniDelApoderado: string;
}

/** El año de hoy en Lima, para una fecha de nacimiento de menor de edad que no dependa del día en que corre. */
function anioDeHoyEnLima(): number {
  return Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(new Date()));
}

export const encabezadoDelPaso = (page: Page, paso: PasoDeInscripcion) =>
  page.getByRole('heading', { level: 2, name: TITULO_DEL_PASO[paso], exact: true });

/** Espera el título de un paso (y que el formulario ya no diga «Cargando»). */
export async function esperarElPaso(page: Page, paso: PasoDeInscripcion): Promise<void> {
  await expect(encabezadoDelPaso(page, paso)).toBeVisible({ timeout: 15_000 });
}

/** Llena lo que pide cada paso (datos inventados) y deja el paso listo para «Siguiente». */
export async function llenarElPaso(
  page: Page,
  paso: PasoDeInscripcion,
  persona: PersonaDeLaInscripcion,
): Promise<void> {
  switch (paso) {
    case 'quien':
      await elegirAQuien(page, persona.menor ? 'MENOR' : 'MAYOR');
      return;
    case 'datos':
      await page.getByLabel('Nombres', { exact: true }).fill(persona.menor ? 'Valeria' : 'Lucía');
      await page.getByLabel('Apellidos', { exact: true }).fill('Herrera Campos');
      await page.getByLabel('DNI', { exact: true }).fill(persona.dni);
      await page
        .getByLabel('Fecha de nacimiento')
        .fill(persona.menor ? `${anioDeHoyEnLima() - 10}-05-15` : '1995-05-15');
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
      await page.getByLabel('DNI del apoderado').fill(persona.dniDelApoderado);
      await page.getByLabel('Celular del apoderado').fill('912345678');
      await page.getByLabel('Parentesco').selectOption({ index: 1 });
      return;
    case 'plan': {
      await page.getByLabel('Nivel', { exact: true }).selectOption('BASICO');
      // Todos los planes se ven (038c): el primero que se puede elegir.
      await page.getByRole('radio', { disabled: false }).first().check({ timeout: 5000 });
      // Si el plan tiene dos meses, el mes en curso: el que la API siempre ofrece con sus planes y sus cupos.
      const enCurso = page.getByRole('radio', { name: /^[A-ZÁÉÍÓÚ][a-záéíóú]+, desde hoy/ });
      if ((await enCurso.count()) > 0) await enCurso.check({ timeout: 5000 });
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

/** Pulsa «Siguiente» y espera el título del paso que sigue. */
export async function pasarAlPaso(page: Page, siguiente: PasoDeInscripcion): Promise<void> {
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click({ timeout: 10_000 });
  await esperarElPaso(page, siguiente);
}

/** Los pasos de un recorrido: «Apoderado» solo para un menor, antes de sus datos. */
export function pasosDelRecorrido(menor: boolean): PasoDeInscripcion[] {
  return ['quien', ...(menor ? (['apoderado'] as const) : []), 'datos', 'ficha', 'plan', 'foto', 'resumen'];
}
