// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): la clase ya no tiene aforo; el PATCH que combina la vigencia con otro cambio lleva el entrenador.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ACCION_CLASE_ACTUALIZADA } from '../../utilidades/clases-lote';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioMesSiguiente, prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { sembrarAgendada } from '../../utilidades/escenario-agenda';
import { sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import { DICIEMBRE, NOVIEMBRE, sembrarTitulares } from '../../utilidades/escenario-renovacion';
import { camposConError, codigoDe, detallesDe, sembrarSolicitud } from '../../utilidades/inscripciones';
import { type ClaseDePrueba, crearEntrenadorDePrueba, type PlanDePrueba } from '../../utilidades/planes-clases';
import {
  crearClaseConVigencia,
  crearPlanDeVigencia,
  instantaneaDeVigencia,
  leerVigencia,
  MES_ENE_2027,
  ponerVigencia,
  T18_DIC,
} from '../../utilidades/vigencia-clases';
import { sembrarAutorizada } from '../fuera-de-horario/ayudantes';

// Criterio 4 (crítico, RN-11, DR-5 de 004, D-40): `PATCH /api/clases/{id}` acepta también `vigenciaInicio` y `vigenciaFin` (`AAAA-MM` o `null`; solo los que vienen cambian). Orden: `bloquearActorVigente` → `bloquearClasesParaCupo([id])` → «ahora» → la
// vigencia resultante. Si el fin queda antes del inicio, 400 `SOLICITUD_INVALIDA` en el campo que vino. Si algún mes con ocupación de la clase (matrículas `VIGENTE` o `RESERVADA` sin vencer, y las agendadas y autorizadas desde hoy, de los meses desde M)
// queda fuera de la vigencia nueva, 409 `VIGENCIA_CON_INSCRITOS` con `detalles.meses` (los meses fuera, `AAAA-MM`, en orden), sin escribir ni auditar. Si no, 200 con `{ clase }` y un solo `CLASE_ACTUALIZADA` con `datosAntes` y `datosDespues` de los campos que
// cambiaron; sin cambios, 200 sin escribir ni auditar. Con `RELOJ` fijo el 18/12/2026 y c con 3 matrículas de diciembre `VIGENTE` y una reserva de 24 horas de enero sin vencer: `vigenciaInicio: '2027-01'`: 409 con `meses: ['2026-12']`; `vigenciaFin: '2026-12'`:
// 409 con `meses: ['2027-01']` y, vencida la reserva, 200; `vigenciaFin: '2027-03'`: 200. Una clase con solo matrículas `FINALIZADA` de noviembre acepta `vigenciaInicio: '2027-01'`. Una recuperación agendada (018b) o una autorizada (020) cuenta como ocupación.
// Lecturas elegidas: (1) la vigencia de la API es `AAAA-MM` (la base guarda el día 1 y el último día del mes; las pruebas leen la base con `leerVigencia`); (2) en la auditoría solo se comprueba qué claves trae `datosAntes` y `datosDespues` y que el valor
// corresponde al mes (`AAAA-MM` o la fecha del mes: la spec dice «los campos que cambiaron» sin fijar el formato del valor); (3) con las dos vigencias en el mismo `PATCH` y el fin antes del inicio, el campo con error es `vigenciaFin` (el que cierra la regla,
// criterio 11); con solo uno, el que vino; (4) la autorizada de «hoy» se siembra con el 18/12/2026 (la autorización de la 020 solo es del día) y la agendada, en el jueves 07/01/2027; (5) c es una clase de los jueves a las 10:00, BASICO, aforo 30.

const RELOJ_VENCIDA = enLima('2026-12-19', '11:00');

describe('PATCH /api/clases/{id} con la vigencia (criterio 4)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;
  let plan: PlanDePrueba;
  let c: ClaseDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    cookies = en(ctx, esc, T18_DIC);
    plan = await crearPlanDeVigencia(esc.e.A.id);
    c = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '10:00' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const patch = (claseId: string, cuerpo: Record<string, unknown>, cookie = cookies.admin) =>
    ctx.http.enviar('PATCH', `/api/clases/${claseId}`, { cookie, cuerpo });
  const instantanea = () => instantaneaDeVigencia([A(), esc.e.B.id]);
  const meses = (respuesta: { body: Record<string, unknown> | null }) => detallesDe(respuesta)['meses'];

  /** c con 3 matrículas de diciembre `VIGENTE` y una reserva de 24 horas de enero sin vencer (hecha hoy, 18/12). */
  async function ejemploDeLaSpec(clase: ClaseDePrueba = c): Promise<void> {
    await sembrarTitulares(A(), plan.id, 3, { claseIds: [clase.id], mes: DICIEMBRE });
    await sembrarSolicitud(A(), {
      planId: plan.id,
      claseIds: [clase.id],
      mes: MES_ENE_2027,
      ahora: T18_DIC,
      clasesTotales: 4,
      clasesPorMesPlan: 4,
      precioPlan: '40.00',
      monto: '40.00',
    });
  }

  describe('el ejemplo de la spec (RELOJ fijo el 18/12/2026)', () => {
    it('criterio 4: `vigenciaInicio: 2027-01` deja a los de diciembre fuera: 409 VIGENCIA_CON_INSCRITOS con meses [2026-12], sin escribir ni auditar', async () => {
      await ejemploDeLaSpec();
      const antes = await instantanea();

      const respuesta = await patch(c.id, { vigenciaInicio: '2027-01' });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'VIGENCIA_CON_INSCRITOS']);
      expect(meses(respuesta)).toEqual(['2026-12']);
      expect(await instantanea()).toBe(antes);
      expect(await leerVigencia(A(), c.id)).toEqual({ vigencia_inicio: null, vigencia_fin: null });
    });

    it('criterio 4: `vigenciaFin: 2026-12` deja fuera la reserva de enero: 409 con meses [2027-01]; vencida la reserva, el mismo PATCH responde 200', async () => {
      await ejemploDeLaSpec();
      const antes = await instantanea();

      const respuesta = await patch(c.id, { vigenciaFin: '2026-12' });
      const sinCambios = await instantanea();
      const despues = en(ctx, esc, RELOJ_VENCIDA);
      const vencida = await patch(c.id, { vigenciaFin: '2026-12' }, despues.admin);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'VIGENCIA_CON_INSCRITOS']);
      expect(meses(respuesta)).toEqual(['2027-01']);
      expect(sinCambios).toBe(antes);
      expect(vencida.status, vencida.texto).toBe(200);
      expect((await leerVigencia(A(), c.id)).vigencia_fin).toBe('2026-12-31');
    });

    it('criterio 4: `vigenciaFin: 2027-03` cubre diciembre y enero: 200 con { clase } (vigenciaInicio null, vigenciaFin 2027-03) y un solo CLASE_ACTUALIZADA con los campos que cambiaron', async () => {
      await ejemploDeLaSpec();

      const respuesta = await patch(c.id, { vigenciaFin: '2027-03' });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['clase']);
      expect(respuesta.body?.['clase']).toMatchObject({ id: c.id, vigenciaInicio: null, vigenciaFin: '2027-03' });
      expect(await leerVigencia(A(), c.id)).toEqual({ vigencia_inicio: null, vigencia_fin: '2027-03-31' });
      const auditoria = await leerAuditoriaDeAcademia(A(), ACCION_CLASE_ACTUALIZADA);
      expect(auditoria).toHaveLength(1);
      expect(auditoria[0]).toMatchObject({ actor_id: esc.e.adminA.id, entidad: 'clase', entidad_id: c.id });
      expect(Object.keys(auditoria[0]?.datos_antes ?? {})).toEqual(['vigenciaFin']);
      expect(Object.keys(auditoria[0]?.datos_despues ?? {})).toEqual(['vigenciaFin']);
      expect((auditoria[0]?.datos_antes as { vigenciaFin: unknown }).vigenciaFin).toBeNull();
      expect(String((auditoria[0]?.datos_despues as { vigenciaFin: unknown }).vigenciaFin)).toMatch(/^2027-03/);
    });

    it('criterio 4: de 2026-12 a 2027-01 (las dos a la vez) cubre los dos meses con ocupación: 200; y de 2027-01 en adelante deja fuera solo diciembre', async () => {
      await ejemploDeLaSpec();

      const dos = await patch(c.id, { vigenciaInicio: '2026-12', vigenciaFin: '2027-01' });
      const soloEnero = await patch(c.id, { vigenciaInicio: '2027-01', vigenciaFin: '2027-03' });

      expect(dos.status, dos.texto).toBe(200);
      expect([soloEnero.status, codigoDe(soloEnero)]).toEqual([409, 'VIGENCIA_CON_INSCRITOS']);
      expect(meses(soloEnero)).toEqual(['2026-12']);
      expect(await leerVigencia(A(), c.id)).toEqual({ vigencia_inicio: '2026-12-01', vigencia_fin: '2027-01-31' });
    });

    it('criterio 4: si quedan fuera varios meses, `detalles.meses` los trae todos, en orden', async () => {
      await ejemploDeLaSpec();

      const respuesta = await patch(c.id, { vigenciaInicio: '2027-02' });

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([409, 'VIGENCIA_CON_INSCRITOS']);
      expect(meses(respuesta)).toEqual(['2026-12', '2027-01']);
    });
  });

  describe('los meses pasados no cuentan; las agendadas y las autorizadas sí', () => {
    it('criterio 4: una clase con solo matrículas FINALIZADA de noviembre acepta `vigenciaInicio: 2027-01`: 200', async () => {
      await sembrarTitulares(A(), plan.id, 2, { claseIds: [c.id], mes: NOVIEMBRE });
      await ejecutarComo(
        'propietario',
        `UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND anio = 2026 AND mes = 11`,
        [A()],
        { academiaId: A() },
      );

      const respuesta = await patch(c.id, { vigenciaInicio: '2027-01' });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await leerVigencia(A(), c.id)).vigencia_inicio).toBe('2027-01-01');
    });

    it('criterio 4: una recuperación agendada (018b) de un día de enero cuenta como ocupación de enero: `vigenciaFin: 2026-12` responde 409 con meses [2027-01]; cancelada, 200', async () => {
      const alumno = await sembrarAlumnoDeRecuperables(esc);
      const habilitacion = await sembrarHabilitacion(esc, {
        alumnoId: alumno.alumnoId,
        matriculaOrigenId: alumno.matriculaId,
        fechaLimite: '2027-01-31',
      });
      const agendada = await sembrarAgendada(esc, {
        habilitacionId: habilitacion.id,
        alumnoId: alumno.alumnoId,
        claseId: c.id,
        fecha: '2027-01-07',
      });
      const antes = await instantanea();

      const respuesta = await patch(c.id, { vigenciaFin: '2026-12' });
      await ejecutarComo(
        'propietario',
        `UPDATE recuperaciones_agendadas SET estado = 'CANCELADA'::estado_recuperacion_agendada, cancelada_por = $3::uuid, cancelada_en = $4::timestamptz,
                motivo_cancelacion = 'Se canceló para la prueba', actualizado_en = $4::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [A(), agendada.id, esc.e.secretariaA.id, T18_DIC.toISOString()],
        { academiaId: A() },
      );
      const cancelada = await patch(c.id, { vigenciaFin: '2026-12' });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'VIGENCIA_CON_INSCRITOS']);
      expect(meses(respuesta)).toEqual(['2027-01']);
      expect(antes).toBeTruthy();
      expect(cancelada.status, cancelada.texto).toBe(200);
    });

    it('criterio 4: una asistencia autorizada (020) de hoy cuenta como ocupación de diciembre: `vigenciaInicio: 2027-01` responde 409 con meses [2026-12]', async () => {
      const alumno = await sembrarAlumnoDeRecuperables(esc);
      await sembrarAutorizada(esc, {
        alumnoId: alumno.alumnoId,
        matriculaId: alumno.matriculaId,
        claseId: c.id,
        fecha: '2026-12-18',
        llegadaEn: T18_DIC,
      });

      const respuesta = await patch(c.id, { vigenciaInicio: '2027-01' });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'VIGENCIA_CON_INSCRITOS']);
      expect(meses(respuesta)).toEqual(['2026-12']);
    });
  });

  describe('la vigencia resultante', () => {
    it('criterio 4: un fin anterior al inicio guardado responde 400 SOLICITUD_INVALIDA en `vigenciaFin`, y un inicio posterior al fin guardado, en `vigenciaInicio`, sin escribir', async () => {
      const conInicio = await crearClaseConVigencia(A(), { dia: 4, hora: '11:00', inicio: '2027-01-01' });
      const conFin = await crearClaseConVigencia(A(), { dia: 4, hora: '12:00', fin: '2027-01-31' });
      const antes = await instantanea();

      const finAntes = await patch(conInicio.id, { vigenciaFin: '2026-12' });
      const inicioDespues = await patch(conFin.id, { vigenciaInicio: '2027-02' });
      const ambas = await patch(c.id, { vigenciaInicio: '2027-03', vigenciaFin: '2027-01' });

      for (const respuesta of [finAntes, inicioDespues, ambas]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect(camposConError(finAntes)).toEqual(['vigenciaFin']);
      expect(camposConError(inicioDespues)).toEqual(['vigenciaInicio']);
      expect(camposConError(ambas)).toContain('vigenciaFin');
      expect(await instantanea()).toBe(antes);
    });

    it('criterio 4: un inicio y un fin del mismo mes son válidos (200), y `null` quita la vigencia con los dos campos en `datosAntes` y `datosDespues`', async () => {
      const mismo = await patch(c.id, { vigenciaInicio: '2027-02', vigenciaFin: '2027-02' });
      const quitada = await patch(c.id, { vigenciaInicio: null, vigenciaFin: null });

      expect(mismo.status, mismo.texto).toBe(200);
      expect(quitada.status, quitada.texto).toBe(200);
      expect(quitada.body?.['clase']).toMatchObject({ vigenciaInicio: null, vigenciaFin: null });
      expect(await leerVigencia(A(), c.id)).toEqual({ vigencia_inicio: null, vigencia_fin: null });
      const auditoria = await leerAuditoriaDeAcademia(A(), ACCION_CLASE_ACTUALIZADA);
      expect(auditoria).toHaveLength(2);
      const ultima = auditoria.find((fila) => (fila.datos_despues as { vigenciaFin?: unknown }).vigenciaFin === null);
      expect(Object.keys(ultima?.datos_antes ?? {}).sort()).toEqual(['vigenciaFin', 'vigenciaInicio']);
      expect(Object.keys(ultima?.datos_despues ?? {}).sort()).toEqual(['vigenciaFin', 'vigenciaInicio']);
    });

    it('criterio 4: sin cambios (el mismo valor, o `null` sobre una clase sin vigencia) responde 200 sin escribir ni auditar', async () => {
      await ponerVigencia(A(), c.id, { inicio: '2027-01-01', fin: '2027-03-31' });
      const antes = await instantanea();

      const igual = await patch(c.id, { vigenciaInicio: '2027-01', vigenciaFin: '2027-03' });
      const otra = await crearClaseConVigencia(A(), { dia: 4, hora: '13:00' });
      const antesDeOtra = await instantanea();
      const nula = await patch(otra.id, { vigenciaInicio: null, vigenciaFin: null });

      expect(igual.status, igual.texto).toBe(200);
      expect(nula.status, nula.texto).toBe(200);
      expect(igual.body?.['clase']).toMatchObject({ vigenciaInicio: '2027-01', vigenciaFin: '2027-03' });
      expect(await instantanea()).toBe(antesDeOtra);
      expect(antes).not.toBe(antesDeOtra);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CLASE_ACTUALIZADA)).toEqual([]);
    });

    it('criterio 4: la vigencia se combina con el entrenador en el mismo PATCH: un solo CLASE_ACTUALIZADA con los dos campos', async () => {
      const otro = await crearEntrenadorDePrueba(A());
      const respuesta = await patch(c.id, { entrenadorId: otro.id, vigenciaInicio: '2027-01' });

      expect(respuesta.status, respuesta.texto).toBe(200);
      const auditoria = await leerAuditoriaDeAcademia(A(), ACCION_CLASE_ACTUALIZADA);
      expect(auditoria).toHaveLength(1);
      expect(Object.keys(auditoria[0]?.datos_despues ?? {}).sort()).toEqual(['entrenadorId', 'vigenciaInicio']);
    });

    it('criterio 4: el 409 de la vigencia no deja a medias otros cambios del mismo PATCH (el entrenador no cambia)', async () => {
      await ejemploDeLaSpec();
      const otro = await crearEntrenadorDePrueba(A());
      const antes = await instantanea();

      const respuesta = await patch(c.id, { entrenadorId: otro.id, vigenciaInicio: '2027-01' });

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([409, 'VIGENCIA_CON_INSCRITOS']);
      expect(await instantanea()).toBe(antes);
    });

    it('criterio 4: el formato de la vigencia es AAAA-MM: una fecha completa, un mes imposible o un número responden 400 SOLICITUD_INVALIDA en el campo, sin escribir', async () => {
      const antes = await instantanea();

      for (const [cuerpo, campo] of [
        [{ vigenciaInicio: '2027-01-01' }, 'vigenciaInicio'],
        [{ vigenciaFin: '2027-13' }, 'vigenciaFin'],
        [{ vigenciaInicio: '2027-00' }, 'vigenciaInicio'],
        [{ vigenciaFin: 202703 }, 'vigenciaFin'],
        [{ vigenciaInicio: '' }, 'vigenciaInicio'],
      ] as const) {
        const respuesta = await patch(c.id, cuerpo);
        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(camposConError(respuesta), JSON.stringify(cuerpo)).toEqual([campo]);
      }
      expect(await instantanea()).toBe(antes);
    });
  });
});
