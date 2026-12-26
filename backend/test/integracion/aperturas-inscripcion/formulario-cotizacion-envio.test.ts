// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 039a (spec 039-cobro, criterios 1, 2 y 4; D-43 punto 10, aprobada por Bryan el 23/12/2026): la cotización no trae `esProporcional`.
// Actualizada por la 039a (spec 039-cobro, criterio 6; D-43 punto 10): la siembra deja de escribir las columnas que borra la migración (y un ajuste sembrado lleva quién y cuándo). No cambia lo que comprueban las pruebas.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 24; D-43 punto 9, aprobada por Bryan el 22/12/2026): el formulario público trae `horas`, que no dependen de la vigencia de las clases.
// Actualizada por la 038c (spec 038-cupo-por-hora, criterio 44; D-43 punto 5, aprobada por Bryan el 22/12/2026): los planes no dependen del mes pedido (también salen los que aún no empiezan), cada uno con sus `meses`; las `horas`, la cotización y el envío no cambian.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  conAbreEl,
  crearVerano,
  type EscenarioDeVerano,
  instantaneaDeAperturas,
  programarApertura,
  sembrarApertura,
  T10_DIC,
} from '../../utilidades/aperturas-inscripcion';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cargarContratosDe010d,
  horasDelFormulario,
  cotizarPublico,
  cuerpoDeCotizacion,
  cuerpoParaMes,
  cuposDe,
  enviarPublico,
  type EscenarioMesSiguiente,
  pedirFormulario,
  planesDelFormulario,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { cuerpoCobro, instantaneaDeLaAcademia, rutaCobro } from '../../utilidades/escenario-pagos';
import { abrirCajaPara, estadoDelAlumno } from '../../utilidades/escenario-renovacion';
import {
  ACCION_SOLICITUD_CREADA,
  codigoDe,
  detallesDe,
  leerAlumnos,
  leerMatriculaClases,
  leerMatriculas,
  leerSolicitudes,
  type Objeto,
  solicitudDe,
} from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { crearPlanDePrueba } from '../../utilidades/planes-clases';
import { contarAuditoria } from '../../utilidades/usuarios';
import { periodoDe } from '../../utilidades/periodo';

// Criterio 17 (crítico, HU-01, HU-02, HU-34, RN-25, RN-28, D-03): los criterios 2 a 5 de 010d valen con «el mes siguiente está abierto» en lugar de «la ventana está abierta»: la oferta de M+1 (planes disponibles el día 1, clases vigentes en M+1 con el cupo libre para una inscripción nueva, con las reservas de prioridad), la cotización del mes siguiente (desde el día 1, con el tope del plan y el redondeo hacia
// arriba una vez, con `Decimal`), la reserva de 24 horas y `MES_CAMBIO` con `detalles.mes` igual a M cuando M+1 no está abierto. La apertura se lee en la transacción del envío. Con `RELOJ` fijo el 10/12/2026 a las 10:00 de Lima, la apertura de enero desde el 10/12, el plan «Verano» (S/ 150.00, 12 clases, lunes, miércoles y viernes, vigente desde el 01/01/2027) y tres clases v de esos días (vigencia de 2027-01 a
// 2027-03, aforo 30): `?mes=2027-01` trae «Verano» y las tres v con 30 cupos; `?mes=2026-12` no trae ni el plan ni las v; la cotización para enero da `clasesTotales` 12 (13 ocurrencias, tope 12), S/ 150, no proporcional, `fechaInicio` `2027-01-01`; el envío responde 201 con `reservaVenceEn` `2026-12-11T15:00:00.000Z` y la matrícula de 2027-01 `RESERVADA`; con la apertura quitada, el siguiente envío para `2027-01`
// responde 409 `MES_CAMBIO`, y la reserva ya hecha sigue valiendo y se puede pagar (criterio 9 de 010d).
// Lecturas elegidas: (1) las tres clases v son BASICO a las 16:00 (lunes, miércoles y viernes), cada una con su entrenador, y «Verano» permite esos tres días y esa franja; (2) en enero de 2027 (el viernes 01/01) hay 5 viernes, 4 lunes y 4 miércoles: 13 ocurrencias; (3) con la apertura de enero desde el 20/12, el 10/12 enero no está abierto y la cotización y el envío responden `MES_CAMBIO` con `detalles.mes` igual a `2026-12` (M); (4) la apertura se sembró como dueño salvo
// en la prueba de quitarla, que usa el `PUT` del administrador; (5) «quitar la apertura» con la ventana todavía cerrada (el 10/12, la ventana de enero empieza el 27/12) deja enero cerrado; (6) el redondeo hacia arriba se prueba con un plan «Verano» de S/ 150.50: 150.50 → S/ 151.00 una sola vez.

const ZONA_ORIGINAL = process.env['TZ'];
const COTIZACION_ENERO = {
  periodo: periodoDe('2027-01'),
  fechaInicio: '2027-01-01',
  fechaFin: '2027-01-31',
  clasesRestantes: 13,
  clasesTotales: 12,
  clasesPorMes: 12,
  precioPlan: '150.00',
  monto: '150.00',
};

describe('formulario, cotización y envío con enero abierto por la apertura (criterio 17) con el proceso en TZ=Asia/Tokyo', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let verano: EscenarioDeVerano;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    verano = await crearVerano(esc.e.A.id);
    ctx.correo.mensajes.length = 0;
    cookies = en(ctx, esc, T10_DIC);
    await sembrarApertura(esc.e.A.id, '2027-01', '2026-12-10', esc.e.adminA.id);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  /** Los `meses` de un plan en el formulario (038c, criterio 44); `undefined` si no sale. */
  const mesesDelPlan = (respuesta: Parameters<typeof planesDelFormulario>[0], planId: string) =>
    planesDelFormulario(respuesta).find((plan) => plan['id'] === planId)?.['meses'];
  const idsV = () => verano.v.map((clase) => clase.id);
  const paraEnero = (sobre: Objeto = {}) =>
    cuerpoParaMes(esc.e, '2027-01', { plan: verano.verano, clases: verano.v, sobre });
  const estado = async () => ({
    filas: await instantaneaDeLaAcademia(A()),
    aperturas: await instantaneaDeAperturas([A()]),
    auditoria: await contarAuditoria(A()),
    correos: ctx.correo.mensajes.length,
  });
  const cotizacionDe = (respuesta: { status: number; body: Objeto | null; texto: string }) => {
    expect(respuesta.status, respuesta.texto).toBe(200);
    return respuesta.body?.['cotizacion'] as Objeto;
  };
  const cotizarEnero = (planId = verano.verano.id) =>
    cotizarPublico(ctx, cuerpoDeCotizacion({ planId, claseIds: idsV(), mes: '2027-01' }));

  describe('el formulario con ?mes=', () => {
    it('criterio 17 (038c, 44): `?mes=2027-01` y `?mes=2026-12` traen «Verano», que solo se puede elegir para enero, y las tres clases v con 30 cupos', async () => {
      const enero = await pedirFormulario(ctx, '?mes=2027-01');
      const diciembre = await pedirFormulario(ctx, '?mes=2026-12');

      expect(mesesDelPlan(enero, verano.verano.id)).toEqual(['2027-01']);
      for (const clase of verano.v) expect(cuposDe(enero, clase.id), clase.id).toBe(30);
      expect(mesesDelPlan(diciembre, verano.verano.id)).toEqual(['2027-01']);
      // 038b (criterio 24): las horas no dependen de la vigencia de las clases; la de las v está abierta los dos meses.
      for (const clase of verano.v) expect(cuposDe(diciembre, clase.id), clase.id).toBe(30);
    });

    it('criterio 17: la respuesta de enero cumple respuestaFormularioInscripcionSchema con `mes` 2027-01 y el `hoy` de Lima, y se ofrece sin cambiar sus claves', async () => {
      const { respuestaFormularioInscripcionSchema } = await cargarContratosDe010d();

      const respuesta = await pedirFormulario(ctx, '?mes=2027-01');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual([
        'academia',
        'consentimientos',
        'horas',
        'hoy',
        'mes',
        'planes',
      ]);
      expect(respuestaFormularioInscripcionSchema.safeParse(respuesta.body).success, respuesta.texto).toBe(true);
      expect([respuesta.body?.['mes'], respuesta.body?.['hoy']]).toEqual(['2027-01', '2026-12-10']);
    });

    it('criterio 17: las horas y los planes sin vigencia se ofrecen para los dos meses (c con 20 cupos en diciembre y en enero)', async () => {
      const enero = await pedirFormulario(ctx, '?mes=2027-01');
      const diciembre = await pedirFormulario(ctx, '?mes=2026-12');

      expect(cuposDe(enero, esc.c.id)).toBe(20);
      expect(cuposDe(diciembre, esc.c.id)).toBe(20);
      expect(planesDelFormulario(enero).map((plan) => plan['id'])).toContain(esc.e.plan.id);
      expect(planesDelFormulario(diciembre).map((plan) => plan['id'])).toContain(esc.e.plan.id);
    });

    it('criterio 17 (038c, 44): sin `mes` el formulario es el de M (diciembre) y «Verano» sale solo con enero en sus `meses`', async () => {
      const respuesta = await pedirFormulario(ctx);

      expect(respuesta.body?.['mes']).toBe('2026-12');
      expect(mesesDelPlan(respuesta, verano.verano.id)).toEqual(['2027-01']);
    });

    it('criterio 17 (038c, 44): con la apertura de enero para el 20/12 (todavía no abierto) `?mes=2027-01` responde 200 sin horas y ningún plan ofrece enero', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-20', esc.e.adminA.id);

      const respuesta = await pedirFormulario(ctx, '?mes=2027-01');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(mesesDelPlan(respuesta, esc.e.plan.id)).toEqual(['2026-12']);
      expect(mesesDelPlan(respuesta, verano.verano.id)).toEqual([]);
      expect(horasDelFormulario(respuesta)).toEqual([]);
    });
  });

  describe('la cotización', () => {
    it('criterio 17: para enero da 13 ocurrencias con tope 12 (clasesTotales 12), S/ 150.00, fechaInicio 2027-01-01 y fechaFin 2027-01-31', async () => {
      const respuesta = await cotizarEnero();

      expect(cotizacionDe(respuesta)).toEqual(COTIZACION_ENERO);
    });

    it('criterio 17: el redondeo hacia arriba se hace una sola vez y al final (plan de S/ 150.50 con el mes completo: S/ 151.00)', async () => {
      const plan = await crearPlanDePrueba(A(), {
        nombre: 'Verano con céntimos',
        veces_por_semana: 3,
        clases_por_mes: 12,
        precio: '150.50',
        dias_permitidos: [1, 3, 5],
        franjas_permitidas: ['16:00'],
        niveles_aplicables: ['BASICO'],
        vigencia_inicio: '2027-01-01',
      });

      const respuesta = await cotizarEnero(plan.id);

      expect(cotizacionDe(respuesta)).toMatchObject({
        periodo: periodoDe('2027-01'),
        precioPlan: '150.50',
        monto: '151.00',
        clasesTotales: 12,
      });
    });

    it('criterio 17: el plan «Verano» (vigente desde enero) no está disponible para diciembre: 409 PLAN_NO_DISPONIBLE', async () => {
      const respuesta = await cotizarPublico(
        ctx,
        cuerpoDeCotizacion({ planId: verano.verano.id, claseIds: idsV(), mes: '2026-12' }),
      );

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'PLAN_NO_DISPONIBLE']);
    });

    it('criterio 17: no escribe, no audita ni bloquea: la cotización de enero deja las tablas, las aperturas y la auditoría como estaban', async () => {
      const antes = await estado();

      const respuesta = await cotizarEnero();

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await estado()).toEqual(antes);
    });

    it.each([
      ['el 09/12 a las 23:59:59.999 (un instante antes de la apertura)', new Date('2026-12-10T04:59:59.999Z'), 409],
      ['el 10/12 a las 00:00:00.000 (el instante de la apertura)', new Date('2026-12-10T05:00:00.000Z'), 200],
    ])('criterio 17: %s la cotización de enero responde %i', async (_nombre, instante, estadoEsperado) => {
      en(ctx, esc, instante);

      const respuesta = await cotizarEnero();

      expect(respuesta.status, respuesta.texto).toBe(estadoEsperado);
      if (estadoEsperado === 409) expect(codigoDe(respuesta)).toBe('MES_CAMBIO');
    });
  });

  describe('el envío', () => {
    it('criterio 17: responde 201 con la cotización de enero desde el día 1 y `reservaVenceEn` 2026-12-11T15:00:00.000Z', async () => {
      const respuesta = await enviarPublico(ctx, await paraEnero());

      expect(respuesta.status, respuesta.texto).toBe(201);
      const solicitud = solicitudDe(respuesta);
      expect(solicitud.estado).toBe('PENDIENTE_PAGO');
      expect(solicitud.cotizacion).toEqual(COTIZACION_ENERO);
      expect(new Date(solicitud.reservaVenceEn).toISOString()).toBe('2026-12-11T15:00:00.000Z');
    });

    it('criterio 17: la matrícula es de 2027-01 y está RESERVADA con sus tres clases, el monto de la cotización y la reserva de 24 horas', async () => {
      const respuesta = await enviarPublico(ctx, await paraEnero());

      expect(respuesta.status, respuesta.texto).toBe(201);
      const matriculas = await leerMatriculas(A());
      expect(matriculas).toHaveLength(1);
      expect(matriculas[0]).toMatchObject({
        plan_id: verano.verano.id,
        anio: 2027,
        mes: 1,
        fecha_inicio: '2027-01-01',
        fecha_fin: '2027-01-31',
        clases_totales: 12,
        clases_usadas: 0,
        precio_plan: '150.00',
        monto_calculado: '150.00',
        estado: 'RESERVADA',
      });
      expect(matriculas[0]?.reserva_vence_en?.toISOString()).toBe('2026-12-11T15:00:00.000Z');
      const clases = (await leerMatriculaClases(A())).filter((fila) => fila.matricula_id === matriculas[0]?.id);
      expect(clases.map((fila) => fila.clase_id).sort()).toEqual(idsV().sort());
    });

    it('criterio 17: la auditoría de la solicitud lleva el mes 2027-01; la persona sigue como CLIENTE y no se crea pago', async () => {
      const cuerpo = await paraEnero();

      const respuesta = await enviarPublico(ctx, cuerpo);

      expect(respuesta.status, respuesta.texto).toBe(201);
      const auditorias = await leerAuditoriaDeAcademia(A(), ACCION_SOLICITUD_CREADA);
      expect(auditorias).toHaveLength(1);
      expect(JSON.stringify(auditorias[0]?.datos_despues)).toContain('2027-01');
      expect(await leerPagos(A())).toEqual([]);
      const alumno = (await leerAlumnos(A())).find((fila) => fila.dni === (cuerpo['alumno'] as { dni: string }).dni);
      expect(alumno?.estado).toBe('CLIENTE');
    });

    it('criterio 17: con `montoMostrado` distinto del total responde 409 MONTO_CAMBIO con la cotización de enero y no escribe', async () => {
      const antes = await estado();

      const respuesta = await enviarPublico(ctx, await paraEnero({ inscripcion: { montoMostrado: '1.00' } }));

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'MONTO_CAMBIO']);
      expect(detallesDe(respuesta)['cotizacion']).toEqual(COTIZACION_ENERO);
      expect(await estado()).toEqual(antes);
    });

    it.each([
      ['el 09/12 a las 23:59:59.999 (un instante antes de la apertura)', new Date('2026-12-10T04:59:59.999Z'), 409],
      ['el 10/12 a las 00:00:00.000 (el instante de la apertura)', new Date('2026-12-10T05:00:00.000Z'), 201],
    ])('criterio 17: %s el envío para enero responde %i', async (_nombre, instante, estadoEsperado) => {
      en(ctx, esc, instante);
      const antes = await estado();

      const respuesta = await enviarPublico(ctx, await paraEnero());

      expect(respuesta.status, respuesta.texto).toBe(estadoEsperado);
      if (estadoEsperado === 409) {
        expect(codigoDe(respuesta)).toBe('MES_CAMBIO');
        expect(detallesDe(respuesta)['mes']).toBe('2026-12');
        expect(await estado()).toEqual(antes);
      }
    });

    it('criterio 17: con la apertura de enero para el 20/12 (todavía cerrado) el envío responde 409 MES_CAMBIO con `detalles.mes` 2026-12 y no escribe, audita ni envía correo', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-20', esc.e.adminA.id);
      const antes = await estado();

      const respuesta = await enviarPublico(ctx, await paraEnero({ alumno: { correo: 'camila@ejemplo.test' } }));

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'MES_CAMBIO']);
      expect(detallesDe(respuesta)['mes']).toBe('2026-12');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 17: febrero (M+2) sigue siendo MES_CAMBIO aunque tenga su apertura guardada', async () => {
      await sembrarApertura(A(), '2027-02', '2027-01-10', esc.e.adminA.id);
      const antes = await estado();

      const respuesta = await enviarPublico(
        ctx,
        await cuerpoParaMes(esc.e, '2027-02', {
          plan: esc.e.plan,
          clases: [esc.e.lunes, esc.e.miercoles, esc.e.viernes],
        }),
      );

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'MES_CAMBIO']);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 17: con la apertura quitada, el siguiente envío para 2027-01 responde 409 MES_CAMBIO, y la reserva ya hecha sigue valiendo y se puede pagar (criterio 9 de 010d)', async () => {
      await abrirCajaPara(esc, T10_DIC);
      const cuerpo = await paraEnero();
      const primero = await enviarPublico(ctx, cuerpo);
      expect(primero.status, primero.texto).toBe(201);

      const quitada = await programarApertura(ctx, cookies.admin, '2027-01', conAbreEl(null));
      const otro = await enviarPublico(ctx, await paraEnero());
      const solicitud = (await leerSolicitudes(A())).find((fila) => fila.estado === 'PENDIENTE_PAGO');
      const cobro = await ctx.http.post(rutaCobro(solicitud?.id as string), cuerpoCobro('150.00'), {
        cookie: cookies.secretaria,
      });

      expect(quitada.status, quitada.texto).toBe(200);
      expect([otro.status, codigoDe(otro)], otro.texto).toEqual([409, 'MES_CAMBIO']);
      expect(detallesDe(otro)['mes']).toBe('2026-12');
      expect(solicitud, 'la reserva ya hecha sigue pendiente').toBeTruthy();
      expect(cobro.status, cobro.texto).toBe(201);
      const matricula = (await leerMatriculas(A())).find((fila) => fila.anio === 2027 && fila.mes === 1);
      expect(matricula?.estado).toBe('VIGENTE');
      const alumno = (await leerAlumnos(A())).find((fila) => fila.dni === (cuerpo['alumno'] as { dni: string }).dni);
      expect(await estadoDelAlumno(A(), alumno?.id as string)).toBe('ALUMNO_ACTIVO');
    });

    it('criterio 17: la reserva de 24 horas de enero vence como las demás: pasadas 24 horas sin pagar, la matrícula ya no ocupa lugar (el 11/12 a las 10:00 todavía; a las 10:00:00.001 ya no)', async () => {
      const respuesta = await enviarPublico(ctx, await paraEnero());
      expect(respuesta.status, respuesta.texto).toBe(201);
      const vence = new Date(solicitudDe(respuesta).reservaVenceEn);

      const alVencer = await pedirFormulario(ctx, '?mes=2027-01');
      en(ctx, esc, new Date(vence.getTime() + 1));
      const despues = await pedirFormulario(ctx, '?mes=2027-01');

      expect(vence.toISOString()).toBe('2026-12-11T15:00:00.000Z');
      expect(cuposDe(alVencer, verano.v[0]?.id as string)).toBe(29);
      expect(cuposDe(despues, verano.v[0]?.id as string)).toBe(30);
    });
  });
});
