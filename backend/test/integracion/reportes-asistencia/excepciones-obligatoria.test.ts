import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
// Actualizada por la 039b (spec 039-cobro, plan, sección 2 y DT-4): la auditoría `MATRICULA_MONTO_AJUSTADO` es de la entidad `cobro` (el ajuste es del cobro entero).
import { enLima, type Objeto } from '../../utilidades/caja';
import { NOVIEMBRE, sembrarAlumno } from '../../utilidades/escenario-cierre';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { OCTUBRE, sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import { type AppReportes, crearAppReportes } from '../../utilidades/reportes';
import { AHORA_034 } from '../../utilidades/reportes-034';
import {
  insertarAuditoria034,
  R13,
  rutaDe034b,
  sembrar034b,
  type Sembrado034b,
  totalesDeR13,
} from '../../utilidades/reportes-034b';
import { cobroDeMatricula } from '../../utilidades/cobros';

// Spec 034b, criterios 12 c, 27 y 28 (pruebas obligatorias no protegidas, contra PostgreSQL real): R13 con cada tipo de excepción (el filtro `tipo` y el detalle de cada una), el ajuste de monto repetido (una fila por
// cada vez que se hizo) y los bordes de la fecha de Lima del acto (`autorizado_en` a las 23:30 de Lima es del día de Lima y no del siguiente en UTC), también con el proceso en TZ=Asia/Tokyo y en TZ=UTC. Los criterios críticos
// (acceso, aislamiento, archivos) los cubren las pruebas protegidas de esta carpeta.

const RANGO = 'desde=2026-10-01&hasta=2026-11-11';

describe('R13 con cada tipo de excepción (criterio 27)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034b;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034b(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r13 = (consulta: string) => ctx.http.get(rutaDe034b(R13, undefined, consulta), cookies.admin);
  const filas = (cuerpo: Objeto | null): Objeto[] => (cuerpo?.['excepciones'] as Objeto[]) ?? [];

  it.each(['RECUPERABLE', 'RECUPERACION', 'FUERA_HORARIO', 'AJUSTE_MONTO'] as const)(
    'con tipo=%s solo salen las de ese tipo, en el mismo orden que sin filtro, y los totales son las de las filas que quedan',
    async (tipo) => {
      const todas = await r13(RANGO);
      const filtradas = await r13(`${RANGO}&tipo=${tipo}`);

      expect(filtradas.status, filtradas.texto.slice(0, 300)).toBe(200);
      const esperadas = filas(todas.body).filter((fila) => fila['tipo'] === tipo);
      expect(esperadas.length, `premisa: A tiene excepciones de tipo ${tipo}`).toBeGreaterThan(0);
      expect(filas(filtradas.body)).toEqual(esperadas);
      expect(filtradas.body?.['filtros']).toEqual({ tipo });
      expect(filtradas.body?.['totales']).toEqual({
        RECUPERABLE: 0,
        RECUPERACION: 0,
        FUERA_HORARIO: 0,
        AJUSTE_MONTO: 0,
        [tipo]: esperadas.length,
      });
    },
  );

  it('sin el filtro, los totales son la cantidad de cada tipo y las filas van por fecha y hora de Lima', async () => {
    const respuesta = await r13(RANGO);

    expect(respuesta.body?.['totales']).toEqual(totalesDeR13(s.A.excepciones));
    const instantes = filas(respuesta.body).map((fila) => `${String(fila['fecha'])} ${String(fila['hora'])}`);
    expect(instantes).toEqual([...instantes].sort());
  });

  it('RECUPERABLE: el mes de origen, la cantidad, las usadas, la fecha límite y el estado visible (vigente, anulada, vencida), con quien la autorizó y el motivo', async () => {
    const respuesta = await r13(`${RANGO}&tipo=RECUPERABLE`);

    const porMotivo = (motivo: string) => filas(respuesta.body).find((fila) => fila['motivo'] === motivo);
    expect(porMotivo('Viaje familiar avisado con tiempo A1')).toMatchObject({
      fecha: '2026-11-05',
      hora: '09:15',
      detalle: { mesOrigen: '2026-10', cantidad: 1, usadas: 0, fechaLimite: '2026-12-31', estado: 'ANULADA' },
      registradoPor: s.A.excepciones.find((x) => x.clave === 'h-al1')?.registradoPor,
    });
    expect(porMotivo('Lesion con certificado medico A2')).toMatchObject({
      detalle: { cantidad: 2, usadas: 0, estado: 'VIGENTE' },
    });
    expect(porMotivo('Paro de transporte A3')).toMatchObject({
      detalle: { mesOrigen: '2026-10', fechaLimite: '2026-11-05', estado: 'VENCIDA' },
    });
    expect(porMotivo('Enfermedad certificada por el médico')).toMatchObject({
      detalle: { cantidad: 2, usadas: 1, estado: 'VIGENTE' },
    });
  });

  it('RECUPERACION: la clase y la fecha de la recuperación y su estado (pendiente, asistida o cancelada, como en la 018b), sin motivo y con quien la agendó', async () => {
    const respuesta = await r13(`${RANGO}&tipo=RECUPERACION`);

    const delaClase = (claseId: string, fecha: string) =>
      filas(respuesta.body).find(
        (fila) =>
          ((fila['detalle'] as Objeto)['clase'] as Objeto)['id'] === claseId &&
          (fila['detalle'] as Objeto)['fecha'] === fecha,
      );
    const c1 = s.base.A.clases['c1']!;
    const c2 = s.base.A.clases['c2']!;
    expect(delaClase(c1.id, '2026-11-16')).toMatchObject({
      fecha: '2026-11-04',
      hora: '10:00',
      motivo: null,
      detalle: { estado: 'CANCELADA', clase: { nivel: c1.nivel, horaInicio: c1.horaInicio, horaFin: c1.horaFin } },
    });
    expect(delaClase(c2.id, '2026-11-18')).toMatchObject({ detalle: { estado: 'PENDIENTE' } });
    expect(filas(respuesta.body).some((fila) => (fila['detalle'] as Objeto)['estado'] === 'ASISTIDA')).toBe(true);
  });

  it('FUERA_HORARIO: la clase a la que vino y la hora de llegada, con el motivo y quien la autorizó (de la auditoría)', async () => {
    const respuesta = await r13(`${RANGO}&tipo=FUERA_HORARIO`);

    const esperadas = s.A.excepciones.filter((x) => x.tipo === 'FUERA_HORARIO');
    expect(filas(respuesta.body)).toHaveLength(esperadas.length);
    for (const [i, esperada] of esperadas.entries()) {
      const fila = filas(respuesta.body)[i] as Objeto;
      expect(fila['motivo']).toBe(esperada.motivo);
      expect(fila['registradoPor']).toEqual(esperada.registradoPor);
      expect(fila['hora']).toBe(esperada.hora);
      expect(fila['detalle']).toMatchObject({ horaLlegada: esperada.hora });
      expect(((fila['detalle'] as Objeto)['clase'] as Objeto)['id']).toEqual(expect.any(String));
    }
  });

  it('AJUSTE_MONTO repetido: la misma matrícula ajustada dos veces sale en dos filas, la segunda con el monto anterior igual al primer ajuste, y el monto calculado no cambia', async () => {
    const respuesta = await r13(`${RANGO}&tipo=AJUSTE_MONTO`);

    const deAl3 = filas(respuesta.body).filter(
      (fila) =>
        (fila['alumno'] as Objeto)['apellidos'] === s.A.excepciones.find((x) => x.clave === 'aj-1')?.alumno.apellidos,
    );
    expect(deAl3).toHaveLength(2);
    expect(deAl3[0]).toMatchObject({
      fecha: '2026-11-03',
      hora: '10:00',
      motivo: 'Descuento por hermanos autorizado A1',
      detalle: { mes: '2026-11', montoCalculado: '120.00', montoAnterior: null, montoAjustado: '100.00' },
    });
    expect(deAl3[1]).toMatchObject({
      fecha: '2026-11-05',
      hora: '09:00',
      motivo: 'Segundo ajuste por convenio A2',
      detalle: { montoCalculado: '120.00', montoAnterior: '100.00', montoAjustado: '90.00' },
    });
    expect(deAl3[0]?.['registradoPor']).toEqual(s.A.excepciones.find((x) => x.clave === 'aj-1')?.registradoPor);
    expect(deAl3[1]?.['registradoPor']).toEqual(s.A.excepciones.find((x) => x.clave === 'aj-2')?.registradoPor);
    expect(typeof (deAl3[0]?.['detalle'] as Objeto)['plan']).toBe('object');
    expect(respuesta.body?.['totales']).toMatchObject({ AJUSTE_MONTO: 2 });
  });

  it('un rango sin excepciones sale en cero y con el periodo aplicado', async () => {
    const respuesta = await r13('desde=2026-01-01&hasta=2026-01-31');

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toMatchObject({
      desde: '2026-01-01',
      hasta: '2026-01-31',
      excepciones: [],
      totales: { RECUPERABLE: 0, RECUPERACION: 0, FUERA_HORARIO: 0, AJUSTE_MONTO: 0 },
    });
  });
});

describe.each(['UTC', 'Asia/Tokyo'] as const)(
  'los bordes de la fecha de Lima del acto con el proceso en TZ=%s (criterio 12 c)',
  (zona) => {
    const original = process.env['TZ'];
    let ctx: AppReportes;
    let e: EscenarioPagos;
    let cookies: ReturnType<typeof cookiesDePagos>;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      // La premisa: el proceso de verdad está en esa zona (si no, la prueba no probaría nada).
      expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zona);
      ctx = await crearAppReportes({ ahora: AHORA_034 });
      e = await crearEscenarioDePagos();
      cookies = cookiesDePagos(e, AHORA_034);
      const habilitar = async (apellidos: string, autorizadoEn: Date) => {
        const alumno = await sembrarAlumnoDeRecuperables({ e }, { mes: OCTUBRE, nombres: 'Borde', apellidos });
        await sembrarHabilitacion(
          { e },
          {
            alumnoId: alumno.alumnoId,
            matriculaOrigenId: alumno.matriculaId,
            motivo: `Borde ${apellidos}`,
            autorizadoEn,
          },
        );
      };
      // El 09/11 a las 23:59:59.999 de Lima, el 10/11 a las 00:00, el 10/11 a las 23:30 (04:30 UTC del 11/11) y el 11/11 a las 00:00.
      await habilitar('Nueve', new Date(enLima('2026-11-10', '00:00').getTime() - 1));
      await habilitar('Diez', enLima('2026-11-10', '00:00'));
      await habilitar('DiezNoche', enLima('2026-11-10', '23:30'));
      await habilitar('Once', enLima('2026-11-11', '00:00'));
      // Un ajuste de monto el 10/11 a las 23:59 de Lima (04:59 UTC del 11/11).
      const alumno = await sembrarAlumno(
        { e },
        {
          estado: 'ALUMNO_ACTIVO',
          nombres: 'Borde',
          apellidos: 'Ajuste',
          matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }],
        },
      );
      await insertarAuditoria034({
        academiaId: e.A.id,
        accion: 'MATRICULA_MONTO_AJUSTADO',
        entidad: 'cobro',
        entidadId: await cobroDeMatricula(e.A.id, alumno.matriculaIds[0] as string),
        actorId: e.adminA.id,
        fechaHora: enLima('2026-11-10', '23:59'),
        motivo: 'Ajuste de borde',
        datosAntes: { montoAjustado: null, total: '120.00' },
        datosDespues: { montoAjustado: '100.00', total: '100.00' },
      });
    });
    beforeEach(() => {
      ctx.reloj.fijar(AHORA_034);
    });
    afterAll(async () => {
      if (original === undefined) delete process.env['TZ'];
      else process.env['TZ'] = original;
      await ctx?.http.cerrar();
    });

    const del = async (dia: string): Promise<string[]> => {
      const respuesta = await ctx.http.get(rutaDe034b(R13, undefined, `desde=${dia}&hasta=${dia}`), cookies.admin);
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      return (respuesta.body?.['excepciones'] as Objeto[]).map(
        (fila) => `${String(fila['fecha'])} ${String(fila['hora'])} ${String(fila['motivo'])}`,
      );
    };

    it('el 09/11 a las 23:59:59.999 es del 09/11; el 10/11 a las 00:00 y a las 23:30 y el ajuste de las 23:59 son del 10/11 (aunque en UTC ya sea el 11/11); el 11/11 a las 00:00 es del 11/11', async () => {
      expect(await del('2026-11-09')).toEqual(['2026-11-09 23:59 Borde Nueve']);
      expect(await del('2026-11-10')).toEqual([
        '2026-11-10 00:00 Borde Diez',
        '2026-11-10 23:30 Borde DiezNoche',
        '2026-11-10 23:59 Ajuste de borde',
      ]);
      expect(await del('2026-11-11')).toEqual(['2026-11-11 00:00 Borde Once']);
    });
  },
);
