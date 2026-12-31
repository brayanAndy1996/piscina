// spec: 005-inscripcion-publica (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 24; D-43 punto 9, aprobada por Bryan el 22/12/2026): el formulario trae `horas` en vez de `clases`, los cupos son por día y hora y un cuerpo con `claseIds` responde 400.
// Actualizada por la 038c (spec 038-cupo-por-hora, criterio 44; D-43 punto 5, aprobada por Bryan el 22/12/2026): cada plan suma `vigenciaInicio` y `meses`, y los programados también salen (sin meses si no se pueden elegir todavía).
// Actualizada por la 039c (spec 039-cobro, criterios 28, 30 y 37; D-43 puntos 6 y 7, aprobada por Bryan el 23/12/2026): el formulario suma `mesEnCurso` y `horas[].mesesSinCupo`; `planes[].meses` llega a M+12.
// Actualizada por la 049 (spec 049-limite-alumnos, criterio 17; D-47): el formulario suma `recibeInscripciones`. No se quitó ni se cambió nada más.
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { CLAVE_EN_BASE, fijarConfiguracion, fijarFilaConfiguracion } from '../../utilidades/configuracion';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type AppInscripciones,
  cargarContratos,
  codigoDe,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  cuerpoCotizacion,
  cuerpoInscripcion,
  type EscenarioInscripcion,
  exigirTablasDeInscripcion,
  instantaneaDeInscripciones,
  llenarClase,
  type Objeto,
  rutaPublica,
  sembrarSolicitud,
  tokenAleatorio,
  VEINTICUATRO_HORAS,
  AHORA_005,
} from '../../utilidades/inscripciones';
import { actualizarFila, crearPlanDePrueba } from '../../utilidades/planes-clases';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterios 5, 6 y 7 (críticos, D-22, D-23, D-27, HU-02, RN-11):
//   5. GET /api/a/{nombreCorto} responde 200 con { nombreCorto, nombre, telefono } (el valor efectivo de la configuración o null, sin
//      caché), sin id, estado ni motivo, con Cache-Control: no-store y los mismos 404 y 403 de los criterios 58 a 60 de 001.
//   6. GET /api/a/{nombreCorto}/inscripcion responde RespuestaFormularioInscripcion: academia { nombre, telefono }, mes (AAAA-MM), hoy
//      (AAAA-MM-DD), planes activos VIGENTES o PROGRAMADOS hoy (038c, criterio 44), con `vigenciaInicio` y `meses`, `horas` (038b, criterio 24: por cada día y hora abierta, los cupos de una
//      inscripción nueva, también con 0; sin clases, entrenador ni ocupación) y los consentimientos con su versión vigente.
//   7. Un planId, una hora o un token de B en las rutas públicas de A se comporta como uno que no existe (el mismo cuerpo), sin leer ni
//      escribir nada de B; un academiaId en el cuerpo es 400 y en la consulta o una cabecera no cambia de academia.

const ES_ISO = /^\d{4}-\d{2}-\d{2}$/;

describe('GET /api/a/{nombreCorto}: el teléfono público (criterio 5)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    e = await crearEscenarioInscripcion();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const leer = (nombreCorto = 'academia-a') => ctx.http.get(rutaPublica(nombreCorto));

  it('criterio 5: sin teléfono configurado responde 200 con { nombreCorto, nombre, telefono: null } y Cache-Control: no-store', async () => {
    const respuesta = await leer();

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(respuesta.body).toEqual({ nombreCorto: 'academia-a', nombre: 'Academia A', telefono: null });
    expect(respuesta.cacheControl).toBe('no-store');
  });

  it('criterio 5: con teléfono, responde el valor efectivo de la configuración y nada más (sin id, estado ni motivo)', async () => {
    await fijarConfiguracion(e.A.id, { telefono: '+51 987 654 321' });

    const respuesta = await leer();

    expect(respuesta.body).toEqual({ nombreCorto: 'academia-a', nombre: 'Academia A', telefono: '+51 987 654 321' });
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['nombre', 'nombreCorto', 'telefono']);
    expect(respuesta.texto).not.toMatch(/estado|motivo|"id"|ACTIVA|SUSPENDIDA/i);
  });

  it('criterio 5: un cambio de teléfono confirmado se ve en la petición siguiente (sin caché), y quitarlo da null', async () => {
    await fijarConfiguracion(e.A.id, { telefono: '(01) 555-0199' });
    expect((await leer()).body?.['telefono']).toBe('(01) 555-0199');

    await fijarConfiguracion(e.A.id, { telefono: '+51 912 345 678' });
    expect((await leer()).body?.['telefono']).toBe('+51 912 345 678');

    await fijarConfiguracion(e.A.id, { telefono: null });
    expect((await leer()).body?.['telefono']).toBeNull();
  });

  it('criterio 5: un valor guardado que no cumple el formato se lee como "sin teléfono" (null), como en la configuración', async () => {
    await fijarFilaConfiguracion(e.A.id, CLAVE_EN_BASE.telefono, 'no es un teléfono');

    expect((await leer()).body?.['telefono']).toBeNull();
  });

  it('criterio 5: el teléfono de otra academia no se filtra', async () => {
    await fijarConfiguracion(e.B.id, { telefono: '+51 900 111 222' });

    const respuesta = await leer();

    expect(respuesta.body?.['telefono']).toBeNull();
    expect(respuesta.texto).not.toContain('900 111 222');
    expect((await leer('academia-b')).body?.['telefono']).toBe('+51 900 111 222');
  });

  it.each([
    ['un nombre que no existe', 'noexiste'],
    ['una palabra reservada', 'admin'],
    ['dos puntos', '..'],
    ['con un porcentaje mal formado', '%25'],
  ])('criterio 5 (58 a 60 de 001): %s responde 404 ACADEMIA_NO_ENCONTRADA con no-store', async (_caso, nombreCorto) => {
    // Con supertest la ruta viaja literal: `fetch` normaliza `/api/a/..` a `/api/` y nunca llegaría `..` a la API (como en el criterio 59 de 001).
    const respuesta = await request(ctx.app.getHttpServer()).get(rutaPublica(nombreCorto));

    expect(respuesta.status).toBe(404);
    expect((respuesta.body as { codigo?: string }).codigo).toBe('ACADEMIA_NO_ENCONTRADA');
    expect(respuesta.headers['cache-control']).toBe('no-store');
  });

  it('criterio 5 (58 a 60 de 001): una academia suspendida responde 403 ACADEMIA_SUSPENDIDA y no dice su teléfono', async () => {
    await fijarConfiguracion(e.B.id, { telefono: '+51 900 111 222' });
    await fijarEstadoDeAcademia(e.B.id, 'SUSPENDIDA');

    const respuesta = await leer('academia-b');

    expect(respuesta.status).toBe(403);
    expect(codigoDe(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
    expect(respuesta.texto).not.toContain('900 111 222');
  });

  it('criterio 5 (58 a 60 de 001): el nombre corto se recorta y se pasa a minúsculas; no pide sesión aunque la cookie sea inválida', async () => {
    const respuesta = await ctx.http.get(rutaPublica('%20ACADEMIA-A'), { cookie: 'aq_sesion=invalida' });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body?.['nombreCorto']).toBe('academia-a');
  });
});

describe('GET /api/a/{nombreCorto}/inscripcion: los datos del formulario (criterio 6)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    ctx.reloj.fijar(AHORA_005);
    e = await crearEscenarioInscripcion();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const leer = (nombreCorto = 'academia-a') => ctx.http.get(rutaPublica(nombreCorto, '/inscripcion'));
  const listaDe = (respuesta: { body: Objeto | null }, clave: 'planes' | 'horas'): Objeto[] =>
    (respuesta.body?.[clave] ?? []) as Objeto[];
  /** Los cupos restantes del día y la hora en la respuesta (`undefined` si no está). */
  const cuposEn = (respuesta: { body: Objeto | null }, diaSemana: number, horaInicio: string): unknown =>
    listaDe(respuesta, 'horas').find((h) => h['diaSemana'] === diaSemana && h['horaInicio'] === horaInicio)?.[
      'cuposRestantes'
    ];

  it('criterio 6: responde 200 con academia, mes, hoy, planes, horas y consentimientos, y Cache-Control: no-store', async () => {
    await fijarConfiguracion(e.A.id, { telefono: '+51 987 654 321' });

    const respuesta = await leer();

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(respuesta.cacheControl).toBe('no-store');
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual([
      'academia',
      'consentimientos',
      'horas',
      'hoy',
      'mes',
      'mesEnCurso',
      'planes',
      'recibeInscripciones',
    ]);
    expect(respuesta.body?.['academia']).toEqual({ nombre: 'Academia A', telefono: '+51 987 654 321' });
    expect(respuesta.body?.['mes']).toBe('2026-11');
    expect(respuesta.body?.['hoy']).toBe('2026-11-11');
  });

  it('criterio 6: academia.telefono es null si la academia no lo configuró', async () => {
    expect((await leer()).body?.['academia']).toEqual({ nombre: 'Academia A', telefono: null });
  });

  it('criterio 6: "hoy" y "mes" son los de America/Lima, no los de UTC ni los del servidor (22:00 y 23:59:59 de Lima, y el cambio de mes)', async () => {
    ctx.reloj.fijar(new Date('2026-11-12T03:00:00.000Z')); // 22:00 del 11 en Lima; en UTC ya es 12
    let respuesta = await leer();
    expect([respuesta.body?.['hoy'], respuesta.body?.['mes']]).toEqual(['2026-11-11', '2026-11']);

    ctx.reloj.fijar(new Date('2026-12-01T04:59:59.000Z')); // 23:59:59 del 30 de noviembre en Lima
    respuesta = await leer();
    expect([respuesta.body?.['hoy'], respuesta.body?.['mes']]).toEqual(['2026-11-30', '2026-11']);

    ctx.reloj.fijar(new Date('2026-12-01T05:00:00.000Z')); // 00:00:00 del 1 de diciembre en Lima
    respuesta = await leer();
    expect([respuesta.body?.['hoy'], respuesta.body?.['mes']]).toEqual(['2026-12-01', '2026-12']);
  });

  it('criterio 6: cada plan trae solo id, nombre, vecesPorSemana, clasesPorMes, duracionMinutos, precio (dos decimales), diasPermitidos, franjasPermitidas, nivelesAplicables, vigenciaInicio y meses (de M a M+12)', async () => {
    const respuesta = await leer();

    const planes = listaDe(respuesta, 'planes');
    expect(planes).toHaveLength(1);
    expect(planes[0]).toEqual({
      id: e.plan.id,
      nombre: 'Plan 3 por semana',
      vecesPorSemana: 3,
      clasesPorMes: 12,
      duracionMinutos: 60,
      precio: '120.00',
      diasPermitidos: [1, 3, 5],
      franjasPermitidas: ['17:00', '18:00', '19:00'],
      nivelesAplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
      // 039, criterio 28: un plan sin fechas se puede elegir de M (noviembre) a M+12.
      vigenciaInicio: null,
      meses: [
        '2026-11',
        '2026-12',
        '2027-01',
        '2027-02',
        '2027-03',
        '2027-04',
        '2027-05',
        '2027-06',
        '2027-07',
        '2027-08',
        '2027-09',
        '2027-10',
        '2027-11',
      ],
    });
  });

  it('criterio 6 (038c, 44): nunca ofrece planes inactivos ni vencidos; sí el que vence hoy (solo el mes en curso), el que empieza hoy (hasta M+12) y el programado para mañana (desde M+1) (la fecha es la de Lima)', async () => {
    ctx.reloj.fijar(new Date('2026-11-12T03:00:00.000Z')); // 22:00 del 11 de noviembre en Lima
    const base = {
      veces_por_semana: 1,
      clases_por_mes: 4,
      precio: '40.00',
      dias_permitidos: [1],
      franjas_permitidas: ['18:00'],
    };
    const inactivo = await crearPlanDePrueba(e.A.id, { ...base, nombre: 'Inactivo', activo: false });
    const programado = await crearPlanDePrueba(e.A.id, {
      ...base,
      nombre: 'Programado',
      vigencia_inicio: '2026-11-12',
    });
    const vencido = await crearPlanDePrueba(e.A.id, { ...base, nombre: 'Vencido', vigencia_fin: '2026-11-10' });
    const venceHoy = await crearPlanDePrueba(e.A.id, { ...base, nombre: 'Vence hoy', vigencia_fin: '2026-11-11' });
    const empiezaHoy = await crearPlanDePrueba(e.A.id, {
      ...base,
      nombre: 'Empieza hoy',
      vigencia_inicio: '2026-11-11',
    });

    const planes = listaDe(await leer(), 'planes');
    const ids = planes.map((plan) => plan['id']);
    const mesesDe = (id: string) => planes.find((plan) => plan['id'] === id)?.['meses'];

    expect(ids).toEqual(expect.arrayContaining([e.plan.id, venceHoy.id, empiezaHoy.id, programado.id]));
    for (const excluido of [inactivo, vencido, e.planB]) expect(ids).not.toContain(excluido.id);
    expect(ids).toHaveLength(4);
    const desdeDiciembre = [
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
      '2027-04',
      '2027-05',
      '2027-06',
      '2027-07',
      '2027-08',
      '2027-09',
      '2027-10',
      '2027-11',
    ];
    expect(mesesDe(programado.id)).toEqual(desdeDiciembre);
    expect(mesesDe(venceHoy.id)).toEqual(['2026-11']);
    expect(mesesDe(empiezaHoy.id)).toEqual(['2026-11', ...desdeDiciembre]);
  });

  it('criterio 24: `horas` trae cada día (lunes a sábado) de cada hora abierta con su cupo, y nada de clases ni entrenadores', async () => {
    const respuesta = await leer();

    const horas = listaDe(respuesta, 'horas');
    const claves = horas.map((h) => `${String(h['diaSemana'])}@${String(h['horaInicio'])}`).sort();
    const esperadas = [1, 2, 3, 4, 5, 6].flatMap((dia) => ['08:00', '17:00', '18:00'].map((hora) => `${dia}@${hora}`));
    expect(claves).toEqual(esperadas.sort());
    for (const hora of horas) {
      expect(Object.keys(hora).sort()).toEqual(['cuposRestantes', 'diaSemana', 'horaInicio', 'mesesSinCupo']);
      expect(hora['mesesSinCupo']).toEqual([]);
      expect(hora['cuposRestantes']).toBe(20);
    }
    expect(respuesta.texto).not.toContain(e.entrenadorA.id);
    expect(respuesta.texto).not.toContain(e.entrenadorA.dni);
    expect(respuesta.texto).not.toContain(e.lunes.id);
    expect(JSON.stringify(respuesta.body?.['horas'])).not.toMatch(/aforo|ocupacion|entrenador|clase/i);
  });

  it('criterio 24: las horas no dependen de las clases (sin ninguna activa son las mismas) ni de las de B', async () => {
    const conClases = listaDe(await leer(), 'horas');
    for (const clase of [e.lunes, e.miercoles, e.viernes, e.lunes17, e.martes, e.lunes08, e.intermedioLunes]) {
      await actualizarFila('propietario', 'clases', e.A.id, clase.id, { activo: false });
    }
    await ponerCupo(e.B.id, '07:00', 9);

    const sinClases = await leer();

    expect(listaDe(sinClases, 'horas')).toEqual(conClases);
    expect(cuposEn(sinClases, 1, '07:00'), 'la hora abierta en B no aparece en A').toBeUndefined();
    expect(sinClases.texto).not.toContain(e.B.id);
  });

  it('criterio 24: una hora cerrada (sin cupo escrito o en blanco) no aparece; una abierta sin clases sí', async () => {
    await ponerCupo(e.A.id, '08:00', null);
    await ponerCupo(e.A.id, '07:00', 3);

    const respuesta = await leer();

    expect(cuposEn(respuesta, 1, '08:00')).toBeUndefined();
    expect(cuposEn(respuesta, 1, '07:00')).toBe(3);
    expect(cuposEn(respuesta, 1, '12:00')).toBeUndefined();
  });

  it('criterio 24: los cupos restantes son el cupo de la hora menos la ocupación de ese día en el mes; un día lleno sale con 0', async () => {
    await llenarClase(e.A.id, e.lunes.id, e.plan.id, 5);
    await llenarClase(e.A.id, e.miercoles.id, e.plan.id, 19);
    await llenarClase(e.A.id, e.viernes.id, e.plan.id, 20);

    const respuesta = await leer();

    expect(cuposEn(respuesta, 1, '18:00')).toBe(15);
    expect(cuposEn(respuesta, 3, '18:00')).toBe(1);
    expect(cuposEn(respuesta, 5, '18:00'), 'el viernes a las 18:00 está lleno').toBe(0);
    expect(cuposEn(respuesta, 2, '18:00'), 'un día sin inscritos tiene todo el cupo de la hora').toBe(20);
    expect(cuposEn(respuesta, 1, '17:00')).toBe(20);
  });

  it('criterio 6: ocupan cupo las matrículas VIGENTES, las RESERVADAS sin vencimiento y las RESERVADAS con vencimiento futuro; las vencidas, canceladas y de otro mes no', async () => {
    const futuro = new Date(AHORA_005.getTime() + VEINTICUATRO_HORAS);
    const pasado = new Date(AHORA_005.getTime() - 1000);
    await llenarClase(e.A.id, e.lunes.id, e.plan.id, 2, { estado: 'VIGENTE' });
    await llenarClase(e.A.id, e.lunes.id, e.plan.id, 3, { estado: 'RESERVADA', reservaVenceEn: null });
    await llenarClase(e.A.id, e.lunes.id, e.plan.id, 4, { estado: 'RESERVADA', reservaVenceEn: futuro });
    await llenarClase(e.A.id, e.lunes.id, e.plan.id, 6, { estado: 'RESERVADA', reservaVenceEn: pasado });
    await llenarClase(e.A.id, e.lunes.id, e.plan.id, 5, { mes: { anio: 2026, mes: 10 } });
    await llenarClase(e.A.id, e.lunes.id, e.plan.id, 1, { mes: { anio: 2026, mes: 12 } });
    await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id], estado: 'CANCELADA' });
    await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id], estado: 'VENCIDA' });

    expect(cuposEn(await leer(), 1, '18:00')).toBe(20 - (2 + 3 + 4));
  });

  it('criterio 19: con el cupo de la hora por debajo de la ocupación, ese día sale con 0 (nunca negativo)', async () => {
    await llenarClase(e.A.id, e.lunes.id, e.plan.id, 21);

    expect(cuposEn(await leer(), 1, '18:00')).toBe(0);
  });

  it('criterio 6: un cliente con solicitud sembrada ocupa cupo mientras la reserva vive y lo libera al vencer, sin ninguna tarea programada', async () => {
    await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id], estado: 'PENDIENTE_PAGO' });
    const cupos = async () => cuposEn(await leer(), 1, '18:00');

    expect(await cupos()).toBe(19);

    ctx.reloj.avanzar(VEINTICUATRO_HORAS - 1000);
    expect(await cupos(), 'un segundo antes del vencimiento sigue reservado').toBe(19);

    ctx.reloj.avanzar(1000);
    expect(await cupos(), 'en el instante del vencimiento ya no ocupa').toBe(20);
  });

  it('criterio 6: los consentimientos traen la versión vigente y el texto, con el nombre de la academia y los datos de salud', async () => {
    const contratos = await cargarContratos();

    const respuesta = await leer();

    const consentimientos = respuesta.body?.['consentimientos'] as Objeto;
    expect(consentimientos['version']).toBe(contratos.VERSION_CONSENTIMIENTOS);
    const texto = JSON.stringify(consentimientos);
    expect(texto).toContain('Academia A');
    expect(texto).toMatch(/salud/i);
  });

  it('criterio 6: no escribe nada (ni filas ni auditoría) y no deja datos de B', async () => {
    await sembrarSolicitud(e.B.id, { planId: e.planB.id, claseIds: [e.lunesB.id] });
    const antes = await instantaneaDeInscripciones(e.A.id);
    const auditoriaAntes = (await leerAuditoriaDeAcademia(e.A.id)).length;

    const respuesta = await leer();

    expect(respuesta.status).toBe(200);
    expect(await instantaneaDeInscripciones(e.A.id)).toBe(antes);
    expect((await leerAuditoriaDeAcademia(e.A.id)).length).toBe(auditoriaAntes);
    expect(respuesta.texto).not.toContain(e.B.id);
    expect(respuesta.texto).not.toContain(e.planB.id);
  });

  it('criterio 6: academia inexistente 404, suspendida 403, con el mismo orden y cuerpos que la ruta de la academia', async () => {
    await fijarEstadoDeAcademia(e.B.id, 'SUSPENDIDA');

    const inexistente = await leer('noexiste');
    const suspendida = await leer('academia-b');

    expect([inexistente.status, codigoDe(inexistente)]).toEqual([404, 'ACADEMIA_NO_ENCONTRADA']);
    expect([suspendida.status, codigoDe(suspendida)]).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
    expect(inexistente.cacheControl).toBe('no-store');
  });

  it('criterio 6: la fecha de hoy tiene el formato AAAA-MM-DD', async () => {
    expect(String((await leer()).body?.['hoy'])).toMatch(ES_ISO);
  });
});

describe('ids, tokens y academiaId de otra academia en las rutas públicas (criterio 7)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    ctx.reloj.fijar(AHORA_005);
    e = await crearEscenarioInscripcion();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const cotizar = (cuerpo: unknown, sufijo = '') =>
    ctx.http.post(rutaPublica('academia-a', `/inscripcion/cotizacion${sufijo}`), cuerpo);
  const enviar = (cuerpo: unknown, sufijo = '') =>
    ctx.http.post(rutaPublica('academia-a', `/inscripcion${sufijo}`), cuerpo);
  const consultar = (cuerpo: unknown) => ctx.http.post(rutaPublica('academia-a', '/solicitudes/consulta'), cuerpo);
  const INEXISTENTE = '3f2b8c1e-5d4a-4b6c-8e7f-9a0b1c2d3e4f';

  async function estado() {
    return {
      a: await instantaneaDeInscripciones(e.A.id),
      b: await instantaneaDeInscripciones(e.B.id),
      auditoriaA: (await leerAuditoriaDeAcademia(e.A.id)).length,
      auditoriaB: (await leerAuditoriaDeAcademia(e.B.id)).length,
    };
  }

  it('criterio 7: la cotización con el planId de B responde exactamente lo mismo que con un planId que no existe (409 PLAN_NO_DISPONIBLE)', async () => {
    const deB = await cotizar(cuerpoCotizacion(e, { planId: e.planB.id }));
    const inexistente = await cotizar(cuerpoCotizacion(e, { planId: INEXISTENTE }));

    expect(deB.status).toBe(409);
    expect(codigoDe(deB)).toBe('PLAN_NO_DISPONIBLE');
    expect(deB.texto).toBe(inexistente.texto);
  });

  it('criterio 23: la cotización y el envío con claseIds (de A o de B) responden 400 y no escriben nada en A ni en B', async () => {
    const antes = await estado();
    const deB = [e.lunesB.id, e.miercolesB.id, e.viernesB.id];
    const sinHorario = { ...cuerpoCotizacion(e), horario: undefined, claseIds: deB };

    const cotizacion = await cotizar(sinHorario);
    const envio = await enviar(
      await cuerpoInscripcion(e, { sobre: { inscripcion: { horario: undefined, claseIds: deB } } }),
    );

    for (const respuesta of [cotizacion, envio]) {
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(respuesta.texto).not.toContain(e.lunesB.id);
    }
    expect(await estado()).toEqual(antes);
  });

  it('criterio 7: el envío con el planId de B responde lo mismo que con uno que no existe, y una hora abierta solo en B está cerrada en A; no se escribe nada', async () => {
    await ponerCupo(e.B.id, '19:00', 20);
    const antes = await estado();
    const conPlanDeB = await enviar(await cuerpoInscripcion(e, { sobre: { inscripcion: { planId: e.planB.id } } }));
    const conPlanInexistente = await enviar(
      await cuerpoInscripcion(e, { sobre: { inscripcion: { planId: INEXISTENTE } } }),
    );
    const horaDeB = [1, 3, 5].map((diaSemana) => ({ diaSemana, horaInicio: '19:00' }));
    const conHoraDeB = await enviar(
      await cuerpoInscripcion(e, {
        clases: horaDeB.map((h) => ({ id: '', dia_semana: h.diaSemana, hora_inicio: h.horaInicio })),
      }),
    );

    expect([conPlanDeB.status, codigoDe(conPlanDeB)]).toEqual([409, 'PLAN_NO_DISPONIBLE']);
    expect(conPlanDeB.texto).toBe(conPlanInexistente.texto);
    expect([conHoraDeB.status, codigoDe(conHoraDeB)], conHoraDeB.texto).toEqual([409, 'SIN_CUPO']);
    expect(await estado(), 'nada se escribió, ni se auditó').toEqual(antes);
  });

  it('criterio 7: la consulta con el token de una solicitud de B responde exactamente lo mismo que con un token que no existe (404 SOLICITUD_NO_ENCONTRADA)', async () => {
    const deB = await sembrarSolicitud(e.B.id, { planId: e.planB.id, claseIds: [e.lunesB.id] });
    const deA = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id] });

    const conTokenDeB = await consultar({ token: deB.token });
    const inexistente = await consultar({ token: tokenAleatorio() });
    const propio = await consultar({ token: deA.token });

    expect(conTokenDeB.status).toBe(404);
    expect(codigoDe(conTokenDeB)).toBe('SOLICITUD_NO_ENCONTRADA');
    expect(conTokenDeB.texto).toBe(inexistente.texto);
    expect(propio.status, 'control: el token de A sí sirve en A').toBe(200);
    expect(conTokenDeB.texto).not.toContain(deB.codigo);
  });

  it('criterio 7: la consulta con el código y el DNI de una solicitud de B responde el mismo 404 que uno inexistente', async () => {
    const deB = await sembrarSolicitud(e.B.id, { planId: e.planB.id, claseIds: [e.lunesB.id] });

    const conDatosDeB = await consultar({ codigo: deB.codigo, dni: deB.dni });
    const inexistente = await consultar({ codigo: 'AQ-ZZZZZZ', dni: '12345678' });

    expect(conDatosDeB.status).toBe(404);
    expect(conDatosDeB.texto).toBe(inexistente.texto);
  });

  it('criterio 7: un academiaId en el cuerpo responde 400 SOLICITUD_INVALIDA en la cotización, el envío y la consulta, sin escribir nada', async () => {
    const deA = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id] });
    const despuesDeSembrar = await estado();

    const cotizacion = await cotizar({ ...cuerpoCotizacion(e), academiaId: e.B.id });
    const envio = await enviar({ ...(await cuerpoInscripcion(e)), academiaId: e.B.id });
    const consulta = await consultar({ token: deA.token, academiaId: e.B.id });

    for (const respuesta of [cotizacion, envio, consulta]) {
      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
    }
    expect(await estado()).toEqual(despuesDeSembrar);
  });

  it('criterio 7: un academiaId en la consulta o en una cabecera no cambia de academia (los parámetros de consulta se ignoran)', async () => {
    const aURL = rutaPublica('academia-a', '/inscripcion');

    const conParametro = await ctx.http.get(`${aURL}?academiaId=${e.B.id}&nombreCorto=academia-b`);
    const conCabeceras = await ctx.http.get(aURL, {
      headers: { 'x-academia-id': e.B.id, 'x-academia': 'academia-b', 'x-forwarded-host': 'academia-b' },
    });

    for (const respuesta of [conParametro, conCabeceras]) {
      expect(respuesta.status).toBe(200);
      expect((respuesta.body?.['academia'] as Objeto).nombre).toBe('Academia A');
      expect(respuesta.texto).not.toContain(e.lunesB.id);
      expect(respuesta.texto).not.toContain(e.planB.id);
    }
  });

  it('criterio 7: un academiaId en la consulta (query) de la cotización o del envío se ignora: se usa la academia de la dirección', async () => {
    const cotizacion = await cotizar(cuerpoCotizacion(e), `?academiaId=${e.B.id}`);
    const conPlanDeB = await cotizar(cuerpoCotizacion(e, { planId: e.planB.id }), `?academiaId=${e.B.id}`);

    expect(cotizacion.status, cotizacion.texto).toBe(200);
    expect([conPlanDeB.status, codigoDe(conPlanDeB)]).toEqual([409, 'PLAN_NO_DISPONIBLE']);
  });
});
