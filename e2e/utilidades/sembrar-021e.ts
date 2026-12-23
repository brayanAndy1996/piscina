// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): sin domingo y con las horas de 06:00 a 20:00. No cambia lo que comprueban las pruebas que la usan.
import { randomBytes, randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, type Page } from '@playwright/test';
import { dniInventado } from '../ayudas-caja';
import { llamar } from '../capturas/sembrar';
import type { Recepcion } from './sembrar-recepcion';

// Siembra y ayudas de la E2E de la 021e (`pruebas/diseno.spec.ts`, criterios 191 y 197 a 200; DT-84): administración, configuración, selector de archivo y ticket.
//
// Parte de la academia de recepción (`sembrar-recepcion.ts`, que es la de las capturas) y NO gasta ninguna inscripción pública: el límite de la API pública es de 10 envíos por hora y
// por conexión para toda la corrida y los necesita la 021b-1. Todo lo que suma sale de la sesión del administrador (la API de recepción no cuenta contra ese límite):
//   - una clase inactiva y una clase cuyo entrenador está inactivo (los dos avisos de la grilla);
//   - un plan, un código de descuento, un cierre vigente y un usuario con nombres muy largos y sin espacios (cortan línea dentro de su tarjeta).
// Lo demás ya lo trae el sembrado de las capturas (planes y clases con inscritos, la clase de aforo 30, un código de descuento, un cierre vigente con clases afectadas y otro
// anulado, un cambio de nivel pendiente, un pago a entrenador vigente y otro anulado, un usuario inactivo y un cobro en efectivo con su ticket): `exigirDatosDeLa021e` falla con el
// motivo si algo falta, en vez de medir pantallas vacías.
//
// Las clases creadas aquí no tienen inscritos y no cambian la ocupación de las demás. Nada de lo que prueba la 021e se confirma: los diálogos se abren y se cierran sin enviar, y el
// 409 del aforo se responde en el navegador (`page.route`): no llega al servidor.

export interface DatosDe021e {
  /** Una clase desactivada (insignia «Inactiva» en la grilla). */
  claseInactiva: { nivel: string; diaSemana: number; horaInicio: string };
  /** Una clase activa cuyo entrenador está inactivo (insignia «Entrenador inactivo»). */
  claseConEntrenadorInactivo: { nivel: string; diaSemana: number; horaInicio: string };
  /** Datos con una sola palabra larguísima, sin espacios: deben cortar línea dentro de su tarjeta. */
  largos: {
    plan: string;
    codigo: string;
    detalleDeCierre: string;
    usuario: { nombres: string; apellidos: string };
  };
}

const diaEnLima = (desplazamientoEnDias: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(
    new Date(Date.now() + desplazamientoEnDias * 86_400_000),
  );

/** Crea una clase en el primer día de la semana (de 1 a 7) en que la API la acepta para ese nivel y esa hora. */
async function crearClaseEnAlgunDia(
  admin: APIRequestContext,
  clase: { nivel: string; horaInicio: string; entrenadorId: string; aforo: number },
): Promise<{ id: string; diaSemana: number }> {
  const intentos: string[] = [];
  for (let diaSemana = 1; diaSemana <= 6; diaSemana += 1) {
    const respuesta = await admin.post('/api/clases', { data: { ...clase, diaSemana } });
    if (respuesta.ok()) {
      const { clase: creada } = (await respuesta.json()) as { clase: { id: string } };
      return { id: creada.id, diaSemana };
    }
    intentos.push(`día ${diaSemana}: ${respuesta.status()}`);
  }
  throw new Error(`ningún día aceptó la clase de las ${clase.horaInicio}: ${intentos.join(', ')}`);
}

/** Siembra lo propio de la 021e con la sesión del administrador de la academia de recepción. */
export async function sembrarLa021e(admin: APIRequestContext, recepcion: Recepcion): Promise<DatosDe021e> {
  const usuarios = await llamar<{ usuarios: { id: string; dni: string }[] }>(admin.get('/api/usuarios'), 'usuarios');
  const idDe = (dni: string): string => {
    const id = usuarios.usuarios.find((u) => u.dni === dni)?.id;
    if (!id) throw new Error(`no se encontró al usuario ${dni}`);
    return id;
  };

  // Una clase inactiva (con la otra entrenadora del sembrado, que sigue activa).
  const claseInactiva = { nivel: 'AVANZADO', horaInicio: '16:00' };
  const inactiva = await crearClaseEnAlgunDia(admin, {
    ...claseInactiva,
    entrenadorId: idDe(recepcion.base.otroEntrenador.dni),
    aforo: 25,
  });
  await llamar(admin.patch(`/api/clases/${inactiva.id}`, { data: { activo: false } }), 'desactivar la clase');

  // Una clase cuyo entrenador, creado para esto, se desactiva después de darle la clase.
  const entrenador = await llamar<{ usuario: { id: string } }>(
    admin.post('/api/usuarios', {
      data: { dni: dniInventado(), nombres: 'Ricardo Alonso', apellidos: 'Bellido Quintanilla', rol: 'ENTRENADOR' },
    }),
    'crear el entrenador que se desactiva',
  );
  const claseDelInactivo = { nivel: 'INTERMEDIO', horaInicio: '17:00' };
  const delInactivo = await crearClaseEnAlgunDia(admin, {
    ...claseDelInactivo,
    entrenadorId: entrenador.usuario.id,
    aforo: 20,
  });
  await llamar(
    admin.post(`/api/usuarios/${entrenador.usuario.id}/desactivar`, { data: {} }),
    'desactivar al entrenador',
  );

  // Datos largos y sin espacios: el texto no tiene dónde cortar salvo dentro de su palabra.
  const sufijo = randomBytes(4).toString('hex');
  const largos = {
    plan: `PlanDeNatacionParaAdultosPrincipiantesDeFinDeSemanaConHorarioFlexible${sufijo}`,
    codigo: randomBytes(10).toString('hex').toUpperCase(),
    detalleDeCierre: `Mantenimientodelsistemadefiltradoycalentamientodelaguadelapiscinaprincipal${sufijo}`.repeat(2),
    usuario: {
      nombres: 'Maximilianoalejandrinoguillermofernandocristobalmontesdeoca',
      apellidos: 'Valdiviezolarranagaechegoyenbarreneche',
    },
  };
  await llamar(
    admin.post('/api/planes', {
      data: {
        nombre: largos.plan.slice(0, 80),
        vecesPorSemana: 1,
        clasesPorMes: 4,
        precio: '150.00',
        diasPermitidos: [1, 3, 5],
        franjasPermitidas: ['18:00'],
        nivelesAplicables: ['BASICO'],
      },
    }),
    'crear el plan con el nombre largo',
  );
  largos.plan = largos.plan.slice(0, 80);
  await llamar(
    admin.post('/api/descuentos', {
      data: {
        codigo: largos.codigo,
        descripcion: 'Descuento de ejemplo con un código de la longitud máxima',
        tipo: 'PORCENTAJE',
        valor: '10',
        fechaInicio: diaEnLima(0),
        fechaFin: diaEnLima(300),
        usosMaximos: 100,
        usosPorAlumno: null,
        planIds: null,
      },
    }),
    'crear el código largo',
  );
  largos.detalleDeCierre = largos.detalleDeCierre.slice(0, 190);
  await llamar(
    admin.post('/api/cierres', {
      data: {
        claveIdempotencia: randomUUID(),
        fecha: diaEnLima(28),
        todoElDia: true,
        motivo: 'OTRO',
        detalle: largos.detalleDeCierre,
      },
    }),
    'registrar el cierre con el detalle largo',
  );
  await llamar(
    admin.post('/api/usuarios', {
      data: { dni: dniInventado(), ...largos.usuario, rol: 'SECRETARIA' },
    }),
    'crear el usuario con los nombres largos',
  );

  return {
    claseInactiva: { ...claseInactiva, diaSemana: inactiva.diaSemana },
    claseConEntrenadorInactivo: { ...claseDelInactivo, diaSemana: delInactivo.diaSemana },
    largos,
  };
}

/**
 * Lo que la E2E de la 021e exige de la academia: sin una clase inactiva, sin los cierres, sin el cambio de nivel pendiente o sin los pagos las comprobaciones no serían sobre las pantallas
 * que dicen. Si falta algo falla con el motivo, en vez de medir pantallas vacías. Es solo de lectura.
 */
export async function exigirDatosDeLa021e(
  admin: APIRequestContext,
  recepcion: Recepcion,
  propios: DatosDe021e,
): Promise<void> {
  const delSembrado = [
    'clase con aforo de 30',
    'cambio de nivel pendiente',
    'cierre anulado',
    'día de cierre',
    'usuario inactivo',
    'pagos al entrenador',
    'código de descuento',
  ];
  const faltan: string[] = recepcion.avisos.filter((aviso) => delSembrado.some((parte) => aviso.startsWith(parte)));
  const leer = async <T>(ruta: string): Promise<T | null> => {
    const respuesta = await admin.get(ruta);
    if (!respuesta.ok()) {
      faltan.push(`${ruta} respondió ${respuesta.status()}`);
      return null;
    }
    return (await respuesta.json()) as T;
  };

  const clases = await leer<{ clases: { aforo: number; activo: boolean; entrenador: { activo: boolean } }[] }>(
    '/api/clases',
  );
  if (clases) {
    if (!clases.clases.some((c) => c.aforo === 30 && c.activo)) faltan.push('una clase activa de aforo 30');
    if (!clases.clases.some((c) => !c.activo)) faltan.push('una clase inactiva');
    if (!clases.clases.some((c) => c.activo && !c.entrenador.activo))
      faltan.push('una clase con el entrenador inactivo');
  }
  const ocupacion = await leer<{ ocupacion: { inscritos: number }[] }>('/api/clases/ocupacion');
  if (ocupacion && !ocupacion.ocupacion.some((o) => o.inscritos > 0)) faltan.push('una clase con inscritos');

  const planes = await leer<{ planes: unknown[] }>('/api/planes');
  if (planes && planes.planes.length < 2) faltan.push('al menos dos planes');
  const descuentos = await leer<{ descuentos: unknown[] }>('/api/descuentos');
  if (descuentos && descuentos.descuentos.length < 2) faltan.push('al menos dos códigos de descuento');

  const cierres = await leer<{ cierres: { estado: string; clasesAfectadas: number }[] }>('/api/cierres');
  if (cierres) {
    if (!cierres.cierres.some((c) => c.estado === 'VIGENTE' && c.clasesAfectadas > 0))
      faltan.push('un cierre vigente con clases afectadas');
    if (!cierres.cierres.some((c) => c.estado === 'ANULADO')) faltan.push('un cierre anulado');
  }
  const nivel = await leer<{ pendientes: unknown[] }>('/api/cambios-de-nivel');
  if (nivel && nivel.pendientes.length < 1) faltan.push('un cambio de nivel pendiente');
  const pagos = await leer<{ pagos: { estado: string }[] }>('/api/pagos-entrenadores');
  if (pagos) {
    if (!pagos.pagos.some((p) => p.estado === 'ANULADO')) faltan.push('un pago a entrenador anulado');
    if (!pagos.pagos.some((p) => p.estado !== 'ANULADO')) faltan.push('un pago a entrenador vigente');
  }
  const personas = await leer<{ usuarios: { estado: string; nombres: string }[] }>('/api/usuarios');
  if (personas) {
    if (!personas.usuarios.some((u) => u.estado === 'INACTIVO')) faltan.push('un usuario inactivo');
    if (!personas.usuarios.some((u) => u.nombres === propios.largos.usuario.nombres))
      faltan.push('el usuario con los nombres largos');
  }
  if (!recepcion.datos.pagoId) faltan.push('el cobro en efectivo con su ticket');
  if (!recepcion.datos.cierreId) faltan.push('el cierre con su detalle');
  if (!recepcion.datos.cuentas.NUEVO.dni) faltan.push('la cuenta que se busca en «Restablecer contraseña»');
  if (!recepcion.datos.seguimientos.PENDIENTE_PAGO) faltan.push('la solicitud pendiente de pago (seguimiento)');
  if (faltan.length > 0) throw new Error(`No se pudo sembrar lo de la 021e: ${faltan.join(' | ')}`);
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Ayudas de las pantallas: cómo se abre cada diálogo de la entrega (el nombre accesible de su botón), sin confirmar nada.
// ---------------------------------------------------------------------------------------------------------------------------------------------------

export const DIALOGO_DE_LA_021E = '[role="dialog"]';

/** Espera a que el diálogo visible haya terminado de cargar lo suyo (las opciones de entrenadores, la caja, los planes). */
export async function esperarElDialogo(page: Page): Promise<void> {
  await page.getByRole('dialog').first().waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForFunction(
    (selector) => {
      const abierto = document.querySelector(selector);
      return abierto !== null && !/Cargando|Revisando|Calculando|Consultando/.test(abierto.textContent ?? '');
    },
    DIALOGO_DE_LA_021E,
    { timeout: 15_000 },
  );
  await page.evaluate(() => document.fonts.ready);
}

/** Pulsa un botón por su nombre accesible (una cadena exacta o una expresión) y espera su diálogo. */
export function abrirConElBoton(nombre: string | RegExp) {
  return async (page: Page): Promise<void> => {
    await page
      .getByRole('button', { name: nombre, exact: typeof nombre === 'string' })
      .first()
      .click({ timeout: 10_000 });
    await esperarElDialogo(page);
  };
}

/**
 * En el celular la grilla de clases muestra un día a la vez (grupo «Día de la semana»): se recorren los días hasta que se vea el botón pedido. Con la tabla completa (768 px o más) el grupo
 * no se ve y todos los días están a la vista.
 */
export async function irAlDiaConElBoton(page: Page, nombre: RegExp): Promise<void> {
  const boton = page.getByRole('button', { name: nombre }).first();
  if (await boton.isVisible()) return;
  const dias = page.getByRole('group', { name: 'Día de la semana' }).getByRole('button');
  const cuantos = await dias.count();
  for (let posicion = 0; posicion < cuantos; posicion += 1) {
    await dias.nth(posicion).click({ timeout: 5000 });
    if (await boton.isVisible()) return;
  }
  throw new Error(`ningún día de la grilla tiene el botón ${String(nombre)}`);
}

/** «Editar clase»: el diálogo de la primera clase de la grilla (en el celular, tras llegar a su día). */
export async function abrirEditarClase(page: Page): Promise<void> {
  await irAlDiaConElBoton(page, /^Editar la clase/);
  await abrirConElBoton(/^Editar la clase/)(page);
}

/**
 * «El aforo es menor que los inscritos»: se baja el aforo de la clase de 30 y el `PATCH` responde en el navegador con el 409 (DT-84); nada llega al servidor. Devuelve cuántos `PATCH` de
 * clases salieron del navegador, para comprobar que el servidor no recibió ninguno.
 */
export async function abrirElAforoMenor(page: Page): Promise<{ patchsInterceptados: () => number }> {
  let interceptados = 0;
  await page.route(/\/api\/clases\/[0-9a-f-]{36}$/, async (ruta) => {
    if (ruta.request().method() !== 'PATCH') {
      await ruta.fallback();
      return;
    }
    interceptados += 1;
    await ruta.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({
        codigo: 'AFORO_MENOR_QUE_INSCRITOS',
        mensaje: 'La clase tiene más inscritos que el aforo nuevo.',
        detalles: { inscritos: 28 },
      }),
    });
  });
  const clase = /Editar la clase.*aforo 30/;
  await irAlDiaConElBoton(page, clase);
  await abrirConElBoton(clase)(page);
  const dialogo = page.getByRole('dialog', { name: 'Editar clase', exact: true });
  await dialogo.getByLabel('Aforo (alumnos)').fill('20');
  await dialogo.getByRole('button', { name: 'Guardar cambios', exact: true }).click({ timeout: 5000 });
  await expect(page.getByRole('dialog', { name: 'El aforo es menor que los inscritos', exact: true })).toBeVisible({
    timeout: 8000,
  });
  return { patchsInterceptados: () => interceptados };
}

/** «Restablecer contraseña de …» desde la búsqueda por DNI: se busca la cuenta recién creada y se abre el diálogo de confirmación, sin restablecer nada. */
export async function abrirElRestablecerPorDni(page: Page, dni: string): Promise<void> {
  await page.getByLabel('DNI de la persona').fill(dni);
  await page.getByRole('button', { name: 'Buscar', exact: true }).click({ timeout: 5000 });
  const persona = page.getByRole('region', { name: 'Persona encontrada' });
  await persona.waitFor({ state: 'visible', timeout: 8000 });
  await persona.getByRole('button', { name: 'Restablecer contraseña', exact: true }).click({ timeout: 5000 });
  await esperarElDialogo(page);
}

/** «Registrar cierre» pulsado: la sección «Registrar un cierre» abierta (no es un diálogo), sin guardar nada. */
export async function abrirElFormularioDeCierre(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Registrar cierre', exact: true }).click({ timeout: 5000 });
  await page.getByRole('region', { name: 'Registrar un cierre' }).waitFor({ state: 'visible', timeout: 5000 });
}

/** «Registrar pago» abierto; con `llenar`, con un pago externo de ejemplo escrito y revisado: queda «Confirmar el pago» sin confirmar. */
export async function abrirElRegistroDePago(page: Page, llenar: boolean): Promise<void> {
  await page.getByRole('button', { name: 'Registrar pago', exact: true }).click({ timeout: 5000 });
  const dialogo = page.getByRole('dialog', { name: 'Registrar pago', exact: true });
  await dialogo.waitFor({ state: 'visible', timeout: 5000 });
  await esperarElDialogo(page);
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
  await esperarElDialogo(page);
}
