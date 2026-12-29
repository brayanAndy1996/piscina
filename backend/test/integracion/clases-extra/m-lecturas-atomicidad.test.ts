import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { agendarApi, cuerpoAgendar, sembrarAgendada } from '../../utilidades/escenario-agenda';
import { asistenciasDe, marcar, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cuerpoCierre, registrarCierreApi, sembrarCierre } from '../../utilidades/escenario-cierres';
import { ejecutarFaltas } from '../../utilidades/escenario-faltas';
import { sembrarHabilitacion, sembrarMatriculaDeOrigen } from '../../utilidades/escenario-recuperables';
import { llenarClase } from '../../utilidades/inscripciones';
import {
  ACCION_QUITADAS,
  alumnoDeMarzo,
  type AlumnoExtra,
  auditoriasDe,
  cambiarExtras,
  cookieDelAlumno,
  enLima,
  type Escenario045,
  extrasDe,
  JUE25,
  LUN22,
  MAR23,
  MARZO,
  MIE24,
  pedir,
  prepararEscenarioDe045,
  resumen,
  SAB27,
  sembrarExtra,
  sesiones,
  usadasDe,
  verOferta,
} from './utilidades';

// Spec 045a, criterio 23 (la oferta y las lecturas; prueba obligatoria) y la atomicidad del criterio 16. No son pruebas protegidas.

const AHORA = enLima(LUN22, '10:00');

interface DiaDeOferta {
  fecha: string;
  clases: { id: string; horaInicio: string; cuposRestantes: number }[];
}

describe('las clases extra en la oferta, las lecturas y la atomicidad (criterios 16 y 23)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookies = (instante: Date = AHORA) => sesiones(ctx, esc, instante);

  async function oferta(a: AlumnoExtra, instante: Date = AHORA) {
    const respuesta = await verOferta(ctx, cookies(instante).secretaria, a.alumnoId);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as unknown as { hoy: string; hasta: string; dias: DiaDeOferta[] };
  }
  const clasesDel = (dias: readonly DiaDeOferta[], fecha: string) =>
    dias.find((dia) => dia.fecha === fecha)?.clases ?? [];
  const idsDel = (dias: readonly DiaDeOferta[], fecha: string) => clasesDel(dias, fecha).map((clase) => clase.id);

  describe('la oferta', () => {
    it('va de hoy a fin de mes, solo de su nivel, sin su horario ni lo que ya empezó', async () => {
      const a = await alumnoDeMarzo(esc);

      const cuerpo = await oferta(a);

      expect([cuerpo.hoy, cuerpo.hasta]).toEqual([LUN22, '2027-03-31']);
      expect(cuerpo.dias.map((dia) => dia.fecha)).toEqual([...cuerpo.dias.map((dia) => dia.fecha)].sort());
      expect(cuerpo.dias.every((dia) => dia.fecha >= LUN22 && dia.fecha <= '2027-03-31')).toBe(true);
      expect(idsDel(cuerpo.dias, LUN22)).toContain(esc.lunes19.id);
      expect(idsDel(cuerpo.dias, LUN22)).not.toContain(esc.e.lunes.id);
      expect(idsDel(cuerpo.dias, LUN22)).not.toContain(esc.interLunes19.id);
      expect(idsDel(cuerpo.dias, LUN22)).not.toContain(esc.e.lunes08.id);
      expect(idsDel(cuerpo.dias, JUE25)).toContain(esc.jueves18.id);
      expect(idsDel(cuerpo.dias, JUE25)).not.toContain(esc.interJueves18.id);
    });

    it('da el cupo de cada fecha (también 0), sin las horas cerradas ni las que ya tiene', async () => {
      const a = await alumnoDeMarzo(esc);
      const otro = await alumnoDeMarzo(esc);
      await llenarClase(A(), esc.e.martes.id, esc.e.plan.id, 20, { mes: MARZO, ahora: AHORA });
      await sembrarExtra(esc, otro, esc.jueves18.id, JUE25);
      await sembrarCierre(esc, { fecha: MIE24, horaInicio: '19:00', horaFin: '20:00' });
      await sembrarExtra(esc, a, esc.sabado18.id, SAB27);

      const { dias } = await oferta(a);

      expect(clasesDel(dias, MAR23).find((clase) => clase.id === esc.e.martes.id)?.cuposRestantes).toBe(0);
      expect(clasesDel(dias, JUE25).find((clase) => clase.id === esc.jueves18.id)?.cuposRestantes).toBe(19);
      expect(idsDel(dias, MIE24)).not.toContain(esc.miercoles19.id);
      expect(idsDel(dias, SAB27)).not.toContain(esc.sabado18.id);
    });

    it('sin mensualidad de este mes, o inactivo, no ofrece nada', async () => {
      const sinMatricula = await alumnoDeMarzo(esc);
      await ejecutarComo(
        'propietario',
        `UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [A(), sinMatricula.matriculaId],
        { academiaId: A() },
      );
      const inactivo = await alumnoDeMarzo(esc);
      await cambiarAlumno(A(), inactivo.alumnoId, { estado: 'INACTIVO' });

      expect((await oferta(sinMatricula)).dias).toEqual([]);
      expect((await oferta(inactivo)).dias).toEqual([]);
    });
  });

  describe('las lecturas marcan claseExtra', () => {
    /** Un alumno con pago: fue a su extra del lunes 22 a las 19:00 y faltó a la del martes 23. */
    async function conAsistenciaYFalta() {
      const a = await alumnoDeMarzo(esc, { pagado: true });
      await sembrarExtra(esc, a, esc.lunes19.id, LUN22);
      await sembrarExtra(esc, a, esc.e.martes.id, MAR23);
      resultadoDe(await marcar(ctx, 'QR', cookies(enLima(LUN22, '19:05')).secretaria, a));
      await ejecutarFaltas(ctx, enLima(MAR23, '19:05'));
      return a;
    }
    interface Registro {
      tipo: string;
      fecha: string;
      claseExtra?: boolean;
    }
    const marcas = (registros: Registro[]) => registros.map((r) => [r.tipo, r.fecha, r.claseExtra]);
    // La falta de su clase del lunes a las 18:00 no lleva la marca; la asistencia y la falta de las extras, sí.
    const esperado = [
      ['FALTA', LUN22, undefined],
      ['ASISTENCIA', LUN22, true],
      ['FALTA', MAR23, true],
    ];
    const hastaElMartes = (registros: Registro[]) =>
      registros.filter((r) => r.claseExtra === true || r.fecha === LUN22);

    it('la asistencia del mes de recepción, la del panel del alumno y R5', async () => {
      const a = await conAsistenciaYFalta();
      const tarde = enLima(MAR23, '19:10');

      const ficha = await ctx.http.get(`/api/alumnos/${a.alumnoId}/asistencias?mes=2027-03`, {
        cookie: cookies(tarde).secretaria,
      });
      const panel = await ctx.http.get('/api/mi-panel/asistencias?mes=2027-03', { cookie: cookieDelAlumno(a, tarde) });
      const r5 = await ctx.http.get(
        `/api/reportes/asistencia-alumno?alumnoId=${a.alumnoId}&desde=2027-03&hasta=2027-03`,
        {
          cookie: cookies(tarde).admin,
        },
      );

      expect([ficha.status, panel.status, r5.status], r5.texto.slice(0, 300)).toEqual([200, 200, 200]);
      expect(marcas(hastaElMartes(ficha.body?.['registros'] as Registro[]))).toEqual(esperado);
      expect(marcas(hastaElMartes(panel.body?.['registros'] as Registro[]))).toEqual(esperado);
      const meses = r5.body?.['meses'] as { registros: Registro[] }[];
      expect(marcas(hastaElMartes(meses[0]?.registros ?? []))).toEqual(esperado);
    });

    it('el panel del alumno las lista con claseExtra y el del entrenador solo con nombre, fecha, clase y hora', async () => {
      const a = await alumnoDeMarzo(esc);
      await sembrarExtra(esc, a, esc.c.id, SAB27);

      const panel = await ctx.http.get('/api/mi-panel/recuperaciones-agendadas', { cookie: cookieDelAlumno(a, AHORA) });
      const entrenador = await ctx.http.get('/api/mi-horario/recuperaciones', { cookie: cookies().entrenador });

      expect(panel.body?.['recuperaciones']).toMatchObject([{ fecha: SAB27, claseExtra: true }]);
      const lista = entrenador.body?.['recuperaciones'] as Record<string, unknown>[];
      expect(lista.map((r) => Object.keys(r).sort())).toEqual([['alumno', 'clase', 'fecha']]);
      expect(entrenador.texto).not.toContain(a.dni);
    });

    it('R4 la cuenta en «recuperando», R11 en los extras de su hora, y R13 no la lista', async () => {
      const a = await alumnoDeMarzo(esc);
      await sembrarExtra(esc, a, esc.lunes19.id, LUN22);
      await sembrarExtra(esc, a, esc.c.id, SAB27);
      const tarde = enLima(LUN22, '19:05');
      resultadoDe(await marcar(ctx, 'QR', cookies(tarde).secretaria, a));
      const admin = cookies(tarde).admin;

      const r4 = await ctx.http.get(`/api/reportes/asistencia-general?desde=${LUN22}&hasta=${LUN22}`, {
        cookie: admin,
      });
      const r11 = await ctx.http.get('/api/reportes/ocupacion-aforo?diaSemana=6&horaInicio=10:00', { cookie: admin });
      const r13 = await ctx.http.get(`/api/reportes/excepciones?desde=2027-03-01&hasta=${LUN22}`, { cookie: admin });

      expect([r4.status, r11.status, r13.status], r13.texto.slice(0, 300)).toEqual([200, 200, 200]);
      expect(r4.body?.['sesiones']).toMatchObject([{ horaInicio: '19:00', asistentes: 1, recuperando: 1 }]);
      expect(r11.body?.['horas']).toMatchObject([{ extras: 1, ocupados: 1 }]);
      expect(r13.body?.['excepciones']).toEqual([]);
    });
  });

  describe('lo que no es de la 018', () => {
    it('la cancelación de la 018b no quita una extra (404) y su clave no vale para agendar (409)', async () => {
      const a = await alumnoDeMarzo(esc);
      const asignada = await cambiarExtras(ctx, cookies().secretaria, a.alumnoId, {
        asignar: [pedir(esc.c.id, SAB27, '0d2b6f0c-7f8d-4d0a-9b8d-3a6a2c1f5b10')],
      });
      expect(asignada.status, asignada.texto).toBe(201);
      const [extra] = await extrasDe(a);
      const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes: { anio: 2027, mes: 2 } });
      const h = await sembrarHabilitacion(esc, {
        alumnoId: a.alumnoId,
        matriculaOrigenId: origenId,
        fechaLimite: '2027-03-31',
        autorizadoEn: enLima('2027-03-01', '10:00'),
      });

      const cancelar = await ctx.http.post(
        `/api/recuperaciones-agendadas/${extra?.id}/cancelacion`,
        { motivo: 'No corresponde' },
        { cookie: cookies().secretaria },
      );
      const conLaClave = await agendarApi(
        ctx,
        cookies().secretaria,
        h.id,
        cuerpoAgendar(esc.jueves18.id, JUE25, { claveIdempotencia: '0d2b6f0c-7f8d-4d0a-9b8d-3a6a2c1f5b10' }),
      );

      expect(resumen(cancelar), cancelar.texto).toEqual([404, 'NO_ENCONTRADO']);
      expect(resumen(conLaClave), conLaClave.texto).toEqual([409, 'CLAVE_YA_USADA']);
    });

    it('un cierre audita las extras como CLASES_EXTRA_QUITADAS y las de la 018 como antes', async () => {
      const a = await alumnoDeMarzo(esc);
      await sembrarExtra(esc, a, esc.jueves18.id, JUE25);
      const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes: { anio: 2027, mes: 2 } });
      const h = await sembrarHabilitacion(esc, {
        alumnoId: a.alumnoId,
        matriculaOrigenId: origenId,
        fechaLimite: '2027-03-31',
        autorizadoEn: enLima('2027-03-01', '10:00'),
      });
      await sembrarAgendada(esc, {
        habilitacionId: h.id,
        alumnoId: a.alumnoId,
        claseId: esc.interJueves18.id,
        fecha: JUE25,
      });

      const respuesta = await registrarCierreApi(
        ctx,
        cookies().admin,
        cuerpoCierre({ fecha: JUE25, horaInicio: '18:00', horaFin: '19:00' }),
      );
      expect(respuesta.status, respuesta.texto).toBe(201);

      expect(await auditoriasDe(A(), ACCION_QUITADAS)).toHaveLength(1);
      expect(await auditoriasDe(A(), 'RECUPERACION_AGENDADA_CANCELADA')).toHaveLength(1);
    });
  });

  describe('completar el plan es atómico (criterio 16)', () => {
    const FUNCION = 'zz_falla_045_quitadas';
    afterEach(async () => {
      await ejecutarComo('propietario', `DROP TRIGGER IF EXISTS ${FUNCION} ON public.auditoria`);
      await ejecutarComo('propietario', `DROP FUNCTION IF EXISTS public.${FUNCION}()`);
    });

    it('si no se puede auditar lo que se quita, no queda ni la asistencia, ni el descuento, ni la extra quitada', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 11 });
      await sembrarExtra(esc, a, esc.c.id, SAB27);
      await ejecutarComo(
        'propietario',
        `CREATE FUNCTION public.${FUNCION}() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
         AS $$ BEGIN RAISE EXCEPTION 'falla forzada'; END $$`,
      );
      await ejecutarComo(
        'propietario',
        `CREATE TRIGGER ${FUNCION} BEFORE INSERT ON public.auditoria FOR EACH ROW
           WHEN (NEW.accion = '${ACCION_QUITADAS}') EXECUTE FUNCTION public.${FUNCION}()`,
      );

      const respuesta = await marcar(ctx, 'QR', cookies(enLima(LUN22, '18:05')).secretaria, a);

      expect(respuesta.status, respuesta.texto).toBe(500);
      expect(await asistenciasDe(A(), a.alumnoId)).toEqual([]);
      expect(await usadasDe(a)).toBe(11);
      expect((await extrasDe(a)).map((f) => f.estado)).toEqual(['AGENDADA']);
    });
  });
});
