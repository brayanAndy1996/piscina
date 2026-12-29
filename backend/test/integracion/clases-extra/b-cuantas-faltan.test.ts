// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { insertarAsistencia, filaAsistenciaValida } from '../../utilidades/escenario-asistencia';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { sembrarAgendada } from '../../utilidades/escenario-agenda';
import { sembrarHabilitacion, sembrarMatriculaDeOrigen } from '../../utilidades/escenario-recuperables';
import { sembrarCobro, sembrarPagoPendiente } from '../../utilidades/cobros';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  type AlumnoExtra,
  alumnoDeMarzo,
  CLAVES_DEL_MES,
  enLima,
  type Escenario045,
  extrasApi,
  lmv,
  LUN22,
  MIE24,
  mesDe,
  prepararEscenarioDe045,
  resumen,
  SAB13,
  SAB20,
  SAB27,
  sembrarExtra,
  sesiones,
  verExtras,
} from './utilidades';

// Criterio 4 (crítico, RN-14, P11): una sola definición da Q (`clases_totales − clases_usadas`), las sesiones pendientes (de hoy a fin de M, sin terminar, no cerradas, sin asistencia a esa hora: su horario, su recuperación de
// cierre o una extra; la misma fecha y hora, una sola) y F = max(0, Q − pendientes). La tabla de la spec, con un plan de 12 clases y lunes, miércoles y viernes a las 18:00. Las clases pasadas y las particulares no cuentan.
// Con el pago en verificación, vencido o sin matrícula de M no hay F (`mes` nulo). Igual con el proceso en `TZ=UTC` y `Asia/Tokyo` (RNF-12).
// `GET /api/alumnos/{id}/clases-extra` → `{ hoy, mes, clasesExtra }`; `mes` = `{ clasesTotales, clasesUsadas, restantes, enSuHorario, extras, porAsignar, hasta }`.

const ZONAS = ['UTC', 'Asia/Tokyo'] as const;
const ZONA_ORIGINAL = process.env['TZ'];

describe.each(ZONAS)('cuántas clases faltan por programar (criterio 4), con TZ=%s', (zona) => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    esc = await prepararEscenarioDe045(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const ver = async (a: AlumnoExtra, instante: Date) =>
    verExtras(ctx, sesiones(ctx, esc, instante).secretaria, a.alumnoId);

  /** El cierre del miércoles 24/03 de 18:00 a 19:00 y, si se pide, su recuperación el sábado 27/03 a las 10:00. */
  async function cierreDel24(conRecuperacion = false) {
    const cierre = await sembrarCierre(esc, { fecha: MIE24, horaInicio: '18:00', horaFin: '19:00' });
    if (conRecuperacion) {
      await sembrarRecuperacion(esc, {
        cierreId: cierre.id,
        claseId: esc.e.miercoles.id,
        fecha: SAB27,
        horaInicio: '10:00',
      });
    }
  }

  const TABLA = [
    {
      caso: 'paga el lunes 22/03 a las 10:00',
      creada: enLima(LUN22, '10:00'),
      usadas: 0,
      ahora: enLima(LUN22, '10:00'),
      esperado: { restantes: 12, enSuHorario: 5, porAsignar: 7 },
    },
    {
      caso: 'viene desde el 01/03 y el sábado 20/03 fue a 7 de las 9 que pasaron',
      usadas: 7,
      ahora: enLima(SAB20, '10:00'),
      esperado: { restantes: 5, enSuHorario: 5, porAsignar: 0 },
    },
    {
      caso: 'igual, pero fue a 6',
      usadas: 6,
      ahora: enLima(SAB20, '10:00'),
      esperado: { restantes: 6, enSuHorario: 5, porAsignar: 1 },
    },
    {
      caso: 'igual, y el miércoles 24 está cerrado',
      usadas: 6,
      cierre: true,
      ahora: enLima(SAB20, '10:00'),
      esperado: { restantes: 6, enSuHorario: 4, porAsignar: 2 },
    },
    {
      caso: 'paga el lunes 22/03 a las 18:20, con la clase empezada',
      creada: enLima(LUN22, '18:20'),
      usadas: 0,
      ahora: enLima(LUN22, '18:20'),
      esperado: { restantes: 12, enSuHorario: 4, porAsignar: 8 },
    },
  ];

  it.each(TABLA)('$caso: Q, pendientes y F según la tabla', async (fila) => {
    const a = await alumnoDeMarzo(esc, {
      usadas: fila.usadas,
      ...(fila.creada === undefined ? {} : { creadaEn: fila.creada, fechaInicio: LUN22 }),
    });
    if (fila.cierre) await cierreDel24();

    const cuerpo = extrasApi(await ver(a, fila.ahora));

    expect(cuerpo.mes).toMatchObject({
      clasesTotales: 12,
      clasesUsadas: fila.usadas,
      extras: 0,
      hasta: '2027-03-31',
      ...fila.esperado,
    });
    expect(Object.keys(cuerpo.mes ?? {}).sort()).toEqual(CLAVES_DEL_MES);
    expect(cuerpo.clasesExtra).toEqual([]);
  });

  it('el cierre del 24 recuperado el sábado 27 a las 10:00: pendientes 5 y F 1', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    await cierreDel24(true);

    const mes = mesDe(await ver(a, enLima(SAB20, '10:00')));

    expect([mes.restantes, mes.enSuHorario + mes.extras, mes.porAsignar]).toEqual([6, 5, 1]);
  });

  it('una extra a la misma fecha y hora que la recuperación de cierre cuenta una sola sesión', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    await cierreDel24(true);
    await sembrarExtra(esc, a, esc.c.id, SAB27);

    const mes = mesDe(await ver(a, enLima(SAB20, '10:00')));

    expect([mes.enSuHorario + mes.extras, mes.porAsignar]).toEqual([5, 1]);
  });

  it('una falta no descuenta y sube F sola: la clase de hoy, sin asistencia, deja de estar pendiente al terminar', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });

    const antes = mesDe(await ver(a, enLima(LUN22, '18:59:59.999')));
    const despues = mesDe(await ver(a, enLima(LUN22, '19:00')));

    expect([antes.restantes, antes.enSuHorario, antes.porAsignar]).toEqual([6, 5, 1]);
    expect([despues.restantes, despues.enSuHorario, despues.porAsignar]).toEqual([6, 4, 2]);
  });

  it('la clase de hoy con su asistencia ya no es una sesión pendiente, aunque su ventana no haya terminado', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 7 });
    const llegada = enLima(LUN22, '18:05');
    await insertarAsistencia(
      'propietario',
      a.academiaId,
      filaAsistenciaValida(
        { alumnoId: a.alumnoId, matriculaId: a.matriculaId, claseId: esc.e.lunes.id, usuarioId: esc.e.secretariaA.id },
        { fecha: LUN22, llegada_en: llegada, registrado_en: llegada },
      ),
    );

    const mes = mesDe(await ver(a, enLima(LUN22, '18:30')));

    expect([mes.restantes, mes.enSuHorario, mes.porAsignar]).toEqual([5, 4, 1]);
  });

  it('una clase pasada (agendada de la 018) no es una sesión pendiente ni cambia F', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes: { anio: 2027, mes: 2 } });
    const h = await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: origenId,
      fechaLimite: '2027-03-31',
      autorizadoEn: enLima('2027-03-01', '10:00'),
    });
    await sembrarAgendada(esc, { habilitacionId: h.id, alumnoId: a.alumnoId, claseId: esc.c.id, fecha: SAB27 });

    const mes = mesDe(await ver(a, enLima(SAB20, '10:00')));

    expect([mes.enSuHorario, mes.extras, mes.porAsignar]).toEqual([5, 0, 1]);
  });

  it('las extras por venir cuentan y las ya terminadas o quitadas, no; la lista trae las del mes con su id, fecha y hora', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });
    const pasada = await sembrarExtra(esc, a, esc.c.id, SAB13);
    const porVenir = await sembrarExtra(esc, a, esc.c.id, SAB27);
    await sembrarExtra(esc, a, esc.sabado18.id, SAB27, { cancelada: true });

    const cuerpo = extrasApi(await ver(a, enLima(SAB20, '10:00')));

    expect([cuerpo.mes?.enSuHorario, cuerpo.mes?.extras, cuerpo.mes?.porAsignar]).toEqual([5, 1, 0]);
    expect(cuerpo.clasesExtra.find((x) => x.id === porVenir)).toMatchObject({
      fecha: SAB27,
      horaInicio: '10:00',
      estadoVisible: 'PENDIENTE',
    });
    expect(cuerpo.clasesExtra.map((x) => x.id)).toContain(pasada);
  });

  it('con más sesiones que clases por usar, F es 0 (no negativo) y no se quita ninguna', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 11 });
    await sembrarExtra(esc, a, esc.c.id, SAB27);

    const cuerpo = extrasApi(await ver(a, enLima(LUN22, '10:00')));

    expect([cuerpo.mes?.restantes, cuerpo.mes?.porAsignar]).toEqual([1, 0]);
    expect(cuerpo.clasesExtra).toHaveLength(1);
  });

  it('el 31/03 a las 23:30 de Lima (ya abril en UTC) el mes sigue siendo marzo', async () => {
    const a = await alumnoDeMarzo(esc, { usadas: 6 });

    const cuerpo = extrasApi(await ver(a, enLima('2027-03-31', '23:30')));

    expect([cuerpo.hoy, cuerpo.mes?.hasta, cuerpo.mes?.porAsignar]).toEqual(['2027-03-31', '2027-03-31', 6]);
  });

  describe('sin una matrícula VIGENTE de M no hay F', () => {
    it('sin matrícula de marzo (la suya es la de febrero, FINALIZADA): mes nulo', async () => {
      const a = await alumnoDeMarzo(esc);
      await ejecutarComo(
        'propietario',
        `UPDATE matriculas SET estado = 'CANCELADA'::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [a.academiaId, a.matriculaId],
        { academiaId: a.academiaId },
      );

      const cuerpo = extrasApi(await ver(a, enLima(LUN22, '10:00')));

      expect([cuerpo.mes, cuerpo.clasesExtra]).toEqual([null, []]);
    });

    it('vencido (la matrícula de marzo ya FINALIZADA): mes nulo', async () => {
      const a = await alumnoDeMarzo(esc);
      await ejecutarComo(
        'propietario',
        `UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [a.academiaId, a.matriculaId],
        { academiaId: a.academiaId },
      );

      expect(extrasApi(await ver(a, enLima(LUN22, '10:00'))).mes).toBeNull();
    });

    it('con el pago de marzo en verificación (RESERVADA con un Yape pendiente): mes nulo', async () => {
      const a = await alumnoDeMarzo(esc);
      await ejecutarComo(
        'propietario',
        `UPDATE matriculas SET estado = 'CANCELADA'::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [a.academiaId, a.matriculaId],
        { academiaId: a.academiaId },
      );
      const cobro = await sembrarCobro({
        academiaId: a.academiaId,
        planId: esc.e.plan.id,
        claseIds: lmv(esc),
        desde: { anio: 2027, mes: 3 },
        meses: 1,
        conSolicitud: false,
        estado: 'RESERVADA',
        alumnoId: a.alumnoId,
        dni: a.dni,
        clasesTotales: 12,
      });
      await sembrarPagoPendiente(cobro, { fechaOperacion: '2027-03-22' });

      expect(extrasApi(await ver(a, enLima(LUN22, '10:00'))).mes).toBeNull();
    });
  });

  it('un alumno que no existe responde 404', async () => {
    const respuesta = await verExtras(
      ctx,
      sesiones(ctx, esc, enLima(LUN22, '10:00')).secretaria,
      '0b6b0f9a-5a39-4a57-9d55-1f5c1a6e8a10',
    );

    expect(resumen(respuesta)).toEqual([404, 'NO_ENCONTRADO']);
  });
});
