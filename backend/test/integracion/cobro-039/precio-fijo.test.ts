// spec: 039-cobro (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 039c (spec 039-cobro, criterio 30; D-43 punto 7, aprobada por Bryan el 23/12/2026): los envíos del mes en curso van con la sesión de recepción. No cambia lo que comprueban.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima, leerMovimientos } from '../../utilidades/caja';
import { abrirCajaDelDia, en, type EscenarioDeAsistencia, marcarManual } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarFaltas, leerInasistencias, prepararEscenarioDe009b } from '../../utilidades/escenario-faltas';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import {
  cotizarRenovacion,
  crearAlumnoDeNoviembre,
  crearAlumnoVencido,
  cuerpoCotizacionRenovacion,
  cuerpoEfectivoRenovacion,
  datosComprobanteRenovacion,
  exigirRutasDe010a,
  INSTANTES,
  instantaneaDeRenovacion,
  matriculaDelMes,
  renovacionDe,
  renovarConComprobante,
  renovarEnEfectivo,
  resumen,
} from '../../utilidades/escenario-renovacion';
import {
  cuerpoCotizacion,
  cuerpoInscripcion,
  leerAlumnos,
  leerMatriculas,
  type Objeto,
  rutaPublica,
  solicitudDe,
} from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { crearClaseDePrueba, crearPlanDePrueba, type PlanDePrueba } from '../../utilidades/planes-clases';
import { periodoDe } from '../../utilidades/periodo';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterios 2, 4 y 5 (críticos; P11, P-6, HU-34, RN-14, RN-27, D-43 punto 10). El precio del plan es el total de un mes, se empiece el día que se empiece, y quien se inscribe o renueva recibe todas las clases del plan. `clasesRestantes`
// (las fechas de su horario que quedan) es solo informativo, salvo que no quede ninguna: entonces 409 `SIN_CLASES_EN_EL_MES`. Cotizar, enviar, renovar en efectivo y renovar con comprobante usan el mismo total.
// Lecturas elegidas: (1) «Asistir descuenta de 12» se prueba cobrando en efectivo y marcando la asistencia del miércoles 30/12; (2) «no se le registran faltas de días anteriores» se prueba corriendo la tarea de faltas el 31/12.

describe('039: precio fijo y todas las clases del plan', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let plan100: PlanDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe009b(ctx, { rutas: false });
    exigirRutasDe010a(ctx.app);
    plan100 = await crearPlanDePrueba(esc.e.A.id, {
      nombre: 'Plan de S/ 100 tres veces por semana',
      veces_por_semana: 3,
      clases_por_mes: 12,
      precio: '100.00',
      dias_permitidos: [1, 3, 5],
      franjas_permitidas: ['18:00'],
      niveles_aplicables: ['BASICO'],
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const cotizar = (planId: string) =>
    ctx.http.post(rutaPublica('academia-a', '/inscripcion/cotizacion'), cuerpoCotizacion(esc.e, { planId }));
  /** La sesión de recepción: desde el día 15 el mes en curso solo se inscribe en ella (039, criterio 30), al precio completo. */
  const deRecepcion = () => ({ cookie: cookieDeUsuario(esc.e.adminA, ctx.reloj.ahora()) });
  const enviar = async (plan: PlanDePrueba, sobre: Objeto = {}) =>
    ctx.http.post(
      rutaPublica('academia-a', '/inscripcion'),
      await cuerpoInscripcion(esc.e, { plan, ahora: ctx.reloj.ahora(), sobre }),
      deRecepcion(),
    );

  describe('criterio 2: el día del mes no cambia el precio ni las clases', () => {
    it.each([
      ['2026-12-01', 13],
      ['2026-12-15', 7],
      ['2026-12-29', 1],
    ])(
      'el %s (quedan %i fechas de su horario): cuesta S/ 100.00 y la matrícula nace con 12 clases desde ese día',
      async (dia, restantes) => {
        en(ctx, esc, enLima(dia, '10:00'));

        const cotizacion = await cotizar(plan100.id);
        const envio = await enviar(plan100);

        expect(cotizacion.status, cotizacion.texto).toBe(200);
        expect(cotizacion.body?.['cotizacion']).toEqual({
          periodo: periodoDe('2026-12'),
          fechaInicio: dia,
          fechaFin: '2026-12-31',
          clasesRestantes: restantes,
          clasesTotales: 12,
          clasesPorMes: 12,
          precioPlan: '100.00',
          monto: '100.00',
        });
        expect(envio.status, envio.texto).toBe(201);
        expect(solicitudDe(envio).cotizacion).toEqual(cotizacion.body?.['cotizacion']);
        expect((await leerMatriculas(esc.e.A.id))[0]).toMatchObject({
          fecha_inicio: dia,
          fecha_fin: '2026-12-31',
          clases_totales: 12,
          clases_usadas: 0,
          precio_plan: '100.00',
          monto_calculado: '100.00',
        });
      },
    );

    it('asistir descuenta de las 12 y no se le registran faltas de los días anteriores a su inscripción y su pago', async () => {
      en(ctx, esc, enLima('2026-12-29', '10:00'));
      await abrirCajaDelDia(esc, '2026-12-29');
      const envio = await enviar(plan100);
      expect(envio.status, envio.texto).toBe(201);
      const [alumno] = (await leerAlumnos(esc.e.A.id)).filter((a) => a.nombres === 'Camila');
      const [matricula] = (await leerMatriculas(esc.e.A.id)).filter((m) => m.alumno_id === alumno?.id);
      const cobro = await ctx.http.post(rutaCobro(matricula?.solicitud_id as string), cuerpoCobro('100.00'), {
        cookie: en(ctx, esc, enLima('2026-12-29', '10:05')).secretaria,
      });
      expect(cobro.status, cobro.texto).toBe(201);

      const cookies = en(ctx, esc, enLima('2026-12-30', '18:00'));
      const marcado = await marcarManual(ctx, cookies.secretaria, alumno?.id as string);
      await ejecutarFaltas(ctx, enLima('2026-12-31', '23:00'));

      expect(marcado.status, marcado.texto).toBe(201);
      expect((await leerMatriculas(esc.e.A.id)).find((m) => m.id === matricula?.id)).toMatchObject({
        clases_totales: 12,
        clases_usadas: 1,
      });
      expect((await leerInasistencias(esc.e.A.id)).filter((f) => f.alumno_id === alumno?.id)).toEqual([]);
    });
  });

  describe('criterio 4: el mismo total en las cuatro escrituras y lecturas', () => {
    let plan120y50: PlanDePrueba;

    beforeEach(async () => {
      plan120y50 = await crearPlanDePrueba(esc.e.A.id, {
        nombre: 'Plan con céntimos',
        veces_por_semana: 3,
        clases_por_mes: 12,
        precio: '120.50',
        dias_permitidos: [1, 3, 5],
        franjas_permitidas: ['18:00'],
        niveles_aplicables: ['BASICO'],
      });
    });

    it('inscripción: cotiza S/ 121.00, rechaza 120.50 con MONTO_CAMBIO sin escribir y guarda 121.00 (precio 120.50)', async () => {
      en(ctx, esc, enLima('2026-11-27', '10:00'));
      const cotizacion = await cotizar(plan120y50.id);
      const antes = JSON.stringify(await leerMatriculas(esc.e.A.id));

      const mal = await enviar(plan120y50, { inscripcion: { montoMostrado: '120.50' } });
      const sinEscribir = JSON.stringify(await leerMatriculas(esc.e.A.id));
      const bien = await enviar(plan120y50);

      expect((cotizacion.body?.['cotizacion'] as Objeto)['monto']).toBe('121.00');
      expect(resumen(mal), mal.texto).toEqual([409, 'MONTO_CAMBIO']);
      expect(((mal.body?.['detalles'] as Objeto)['cotizacion'] as Objeto)['monto']).toBe('121.00');
      expect(sinEscribir).toBe(antes);
      expect(bien.status, bien.texto).toBe(201);
      expect((await leerMatriculas(esc.e.A.id))[0]).toMatchObject({
        precio_plan: '120.50',
        monto_calculado: '121.00',
        clases_totales: 12,
      });
    });

    it.each(['EFECTIVO', 'YAPE'] as const)(
      'renovación tardía del mes en curso por %s: cotiza S/ 121.00, rechaza 120.50 con el total vigente sin escribir y guarda y cobra 121.00',
      async (via) => {
        const alumno = await crearAlumnoVencido(ctx, esc);
        const cookies = en(ctx, esc, INSTANTES.viernes27);
        await abrirCajaDelDia(esc, '2026-11-27');
        const seleccion = {
          mes: '2026-11',
          planId: plan120y50.id,
          claseIds: [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id],
        };
        const registrar = (monto: string) =>
          via === 'EFECTIVO'
            ? renovarEnEfectivo(ctx, cookies.secretaria, alumno.alumnoId, cuerpoEfectivoRenovacion(seleccion, monto))
            : renovarConComprobante(ctx, alumno.alumnoId, {
                cookie: cookies.secretaria,
                datos: datosComprobanteRenovacion(seleccion, monto, '2026-11-27'),
              });
        const cotizacion = await cotizarRenovacion(
          ctx,
          cookies.secretaria,
          alumno.alumnoId,
          cuerpoCotizacionRenovacion(seleccion),
        );
        const antes = await instantaneaDeRenovacion(ctx, esc);

        const mal = await registrar('120.50');
        const sinEscribir = await instantaneaDeRenovacion(ctx, esc);
        const bien = await registrar('121.00');

        expect((cotizacion.body?.['cotizacion'] as Objeto)['monto']).toBe('121.00');
        expect(resumen(mal), mal.texto).toEqual([409, via === 'EFECTIVO' ? 'MONTO_CAMBIO' : 'MONTO_DISTINTO']);
        expect((mal.body?.['detalles'] as Objeto)['total']).toBe('121.00');
        expect(sinEscribir).toBe(antes);
        const resultado = renovacionDe(bien, 201);
        expect(resultado.renovacion.total).toBe('121.00');
        expect(resultado.pago.monto).toBe('121.00');
        const matricula = await matriculaDelMes(esc.e.A.id, alumno.alumnoId, { anio: 2026, mes: 11 });
        expect(matricula).toMatchObject({ precio_plan: '120.50', monto_calculado: '121.00', clases_totales: 12 });
        expect((await leerPagos(esc.e.A.id)).find((p) => p.matricula_id === matricula.id)?.monto).toBe('121.00');
        if (via === 'EFECTIVO') {
          expect((await leerMovimientos(esc.e.A.id)).find((m) => m.pago_id === resultado.pago.id)?.monto).toBe(
            '121.00',
          );
        }
      },
    );
  });

  describe('criterio 5: sin ninguna fecha por delante no se inscribe ni se renueva; con una sola, se paga el mes entero', () => {
    let planDeJueves: PlanDePrueba;
    let jueves: { id: string; dia_semana: number; hora_inicio: string };

    beforeEach(async () => {
      planDeJueves = await crearPlanDePrueba(esc.e.A.id, {
        nombre: 'Plan de los jueves',
        veces_por_semana: 1,
        clases_por_mes: 4,
        precio: '80.00',
        dias_permitidos: [4],
        franjas_permitidas: ['18:00'],
        niveles_aplicables: ['BASICO'],
      });
      jueves = await crearClaseDePrueba(
        esc.e.A.id,
        esc.e.entrenadorA.id,
        { nivel: 'BASICO', dia_semana: 4, hora_inicio: '18:00' },
        { cupo: 20 },
      );
    });

    const enviarDeJueves = async () =>
      ctx.http.post(
        rutaPublica('academia-a', '/inscripcion'),
        await cuerpoInscripcion(esc.e, { plan: planDeJueves, clases: [jueves], ahora: ctx.reloj.ahora() }),
        deRecepcion(),
      );

    it.each(['18:00:00.000', '18:30'])(
      'el 31/12/2026 a las %s (el jueves 18:00 ya empezó): 409 SIN_CLASES_EN_EL_MES en las cuatro vías, sin escribir',
      async (hora) => {
        const alumno = await crearAlumnoDeNoviembre(ctx, esc);
        const cookies = en(ctx, esc, enLima('2026-12-31', hora));
        await abrirCajaDelDia(esc, '2026-12-31');
        const seleccion = { mes: '2026-12', planId: planDeJueves.id, claseIds: [jueves.id] };
        const antes = await instantaneaDeRenovacion(ctx, esc);

        const respuestas = [
          await ctx.http.post(
            rutaPublica('academia-a', '/inscripcion/cotizacion'),
            cuerpoCotizacion(esc.e, { planId: planDeJueves.id, claseIds: [jueves.id] }),
          ),
          await enviarDeJueves(),
          await cotizarRenovacion(ctx, cookies.secretaria, alumno.alumnoId, cuerpoCotizacionRenovacion(seleccion)),
          await renovarEnEfectivo(
            ctx,
            cookies.secretaria,
            alumno.alumnoId,
            cuerpoEfectivoRenovacion(seleccion, '80.00'),
          ),
        ];

        for (const respuesta of respuestas) {
          expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CLASES_EN_EL_MES']);
        }
        expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
      },
    );

    it('a las 17:59:59.999 queda una sola: se inscribe y paga el mes entero, con las 4 clases', async () => {
      en(ctx, esc, enLima('2026-12-31', '17:59:59.999'));

      const envio = await enviarDeJueves();

      expect(envio.status, envio.texto).toBe(201);
      expect(solicitudDe(envio).cotizacion).toMatchObject({
        clasesRestantes: 1,
        clasesTotales: 4,
        monto: '80.00',
      });
      expect((await leerMatriculas(esc.e.A.id))[0]).toMatchObject({
        clases_totales: 4,
        monto_calculado: '80.00',
      });
    });
  });
});
