// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 22 y 27; D-43 punto 9, aprobada por Bryan el 22/12/2026): la oferta trae `horas` y `conPrioridad` es una lista de día y hora.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases } from '../../utilidades/cupos-por-hora';
import { sembrarApertura, T05_DIC } from '../../utilidades/aperturas-inscripcion';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import {
  abrirCajaPara,
  cargarContratosDe010a,
  crearAlumnoVencido,
  cuantasDelMes,
  detallesDe,
  DICIEMBRE,
  MES_DICIEMBRE,
  MES_ENERO,
  matriculaDelMes,
  pedirOferta,
  registrarRenovacion,
  renovacionDe,
  resumen,
  sembrarTitulares,
} from '../../utilidades/escenario-renovacion';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { contarAuditoria } from '../../utilidades/usuarios';
import { periodoDe } from '../../utilidades/periodo';

// Criterio 20 (crítico, HU-12, D-06, RN-17, D-04): los meses permitidos de la renovación (010a) son M y, si el mes siguiente está abierto (también por la apertura), M+1. `ventana.desde` de la oferta de la renovación pasa a ser el inicio de la inscripción de M+1 (DT-12); sin apertura, no cambia. La `fechaOperacion` de un comprobante de M+1 no puede ser anterior a ese día (criterio 7 de 010a). Las reglas de titular, del cupo libre y del
// criterio 44 de 010a no cambian. Con `RELOJ` fijo el 05/12/2026 y la apertura de enero desde el 01/12, para un alumno con diciembre pagado: la oferta trae `mesesPermitidos: ['2027-01']`; renovar enero en efectivo responde 201 con la caja abierta de hoy; un Yape con `fechaOperacion` `2026-11-30` responde 409 `FECHA_OPERACION_NO_VALIDA`. Sin apertura, el 05/12 enero responde 409 `MES_NO_PERMITIDO`, como hoy.
// Lecturas elegidas: (1) el alumno con diciembre pagado es un titular `ALUMNO_ACTIVO` con su matrícula de diciembre `VIGENTE` en las clases de los lunes, miércoles y viernes de las 18:00, y la renovación usa el plan de A (3 por semana, S/ 120.00: enero tiene 13 ocurrencias, tope 12); (2) `ventana.hasta` sigue siendo el último día de M (`2026-12-31`); (3) el límite inferior de `fechaOperacion` es el inicio de la inscripción de M+1 (el menor entre `abre_el` y el primer día de la ventana de M); un día
// futuro sigue siendo inválido; (4) un alumno `ALUMNO_VENCIDO` sin diciembre puede renovar los dos meses (M y M+1) cuando enero está abierto; (5) la oferta se pide con la sesión de la secretaria.

describe('renovación anticipada de enero desde la apertura (criterio 20)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    ctx.correo.mensajes.length = 0;
    cookies = en(ctx, esc, T05_DIC);
    await abrirCajaPara(esc, T05_DIC);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const abrirEnero = (abreEl = '2026-12-01') => sembrarApertura(A(), '2027-01', abreEl, esc.e.adminA.id);
  /** Un alumno de A con la mensualidad de diciembre ya pagada (matrícula VIGENTE en las clases de los lunes, miércoles y viernes). */
  async function alumnoConDiciembre(): Promise<string> {
    const [alumnoId] = await sembrarTitulares(A(), esc.e.plan.id, 1, {
      claseIds: [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id],
      mes: DICIEMBRE,
    });
    return alumnoId as string;
  }
  const enero = { mes: MES_ENERO };
  const estado = async () => ({
    filas: await instantaneaDeLaAcademia(A()),
    auditoria: await contarAuditoria(A()),
    correos: ctx.correo.mensajes.length,
  });
  const ofertaDe = (respuesta: RespuestaApi) => {
    expect(respuesta.status, respuesta.texto).toBe(200);
    return respuesta.body as unknown as {
      mesesPermitidos: string[];
      mes: string;
      ventana: { desde: string; hasta: string };
      horas: { diaSemana: number; horaInicio: string; conPrioridad: boolean; cuposRestantes: number }[];
    };
  };

  describe('la oferta', () => {
    it('criterio 20: con la apertura de enero desde el 01/12 y diciembre pagado, el 05/12 la oferta trae `mesesPermitidos` [2027-01], `mes` 2027-01 y la ventana desde el 01/12 hasta el 31/12', async () => {
      await abrirEnero();
      const alumnoId = await alumnoConDiciembre();

      const respuesta = await pedirOferta(ctx, cookies.secretaria, alumnoId, MES_ENERO);

      const oferta = ofertaDe(respuesta);
      expect(oferta.mesesPermitidos).toEqual([MES_ENERO]);
      expect(oferta.mes).toBe(MES_ENERO);
      expect(oferta.ventana).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });
    });

    it('criterio 20: la oferta cumple `ofertaRenovacionSchema` (estricto) y marca los tres días y horas del titular con prioridad y con cupo (su lugar está apartado)', async () => {
      const { ofertaRenovacionSchema } = await cargarContratosDe010a();
      await abrirEnero();
      const alumnoId = await alumnoConDiciembre();

      const respuesta = await pedirOferta(ctx, cookies.secretaria, alumnoId, MES_ENERO);

      expect(ofertaRenovacionSchema.safeParse(respuesta.body).success, respuesta.texto).toBe(true);
      const conPrioridad = ofertaDe(respuesta).horas.filter((hora) => hora.conPrioridad);
      expect(conPrioridad.map((h) => ({ diaSemana: h.diaSemana, horaInicio: h.horaInicio }))).toEqual(
        horarioDeClases([esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id]),
      );
      for (const hora of conPrioridad) expect(hora.cuposRestantes, `día ${hora.diaSemana}`).toBeGreaterThan(0);
    });

    it('criterio 20: sin apertura, el 05/12 la oferta no permite enero (`mesesPermitidos` vacío) y `ventana.desde` es el 27/12, como hoy', async () => {
      const alumnoId = await alumnoConDiciembre();

      const respuesta = await pedirOferta(ctx, cookies.secretaria, alumnoId, MES_ENERO);

      const oferta = ofertaDe(respuesta);
      expect(oferta.mesesPermitidos).toEqual([]);
      expect(oferta.ventana).toEqual({ desde: '2026-12-27', hasta: '2026-12-31' });
      expect(oferta.horas).toEqual([]);
    });

    it('criterio 20: con una apertura posterior al inicio de la ventana (29/12) `ventana.desde` sigue siendo el 27/12 (el menor) y enero no se permite el 05/12', async () => {
      await abrirEnero('2026-12-29');
      const alumnoId = await alumnoConDiciembre();

      const oferta = ofertaDe(await pedirOferta(ctx, cookies.secretaria, alumnoId, MES_ENERO));

      expect(oferta.ventana.desde).toBe('2026-12-27');
      expect(oferta.mesesPermitidos).toEqual([]);
    });

    it('criterio 20: un alumno vencido (sin diciembre) con enero abierto por la apertura puede renovar los dos meses: `mesesPermitidos` [2026-12, 2027-01]; sin apertura, solo diciembre', async () => {
      const vencido = await crearAlumnoVencido(ctx, esc);
      const sinApertura = ofertaDe(await pedirOferta(ctx, cookies.secretaria, vencido.alumnoId, MES_DICIEMBRE));
      await abrirEnero();

      const conApertura = ofertaDe(await pedirOferta(ctx, cookies.secretaria, vencido.alumnoId, MES_ENERO));

      expect(sinApertura.mesesPermitidos).toEqual([MES_DICIEMBRE]);
      expect(conApertura.mesesPermitidos).toEqual([MES_DICIEMBRE, MES_ENERO]);
    });

    it('criterio 20: la apertura del día 05/12 a las 00:00:00.000 abre la oferta desde ese instante: el 04/12 a las 23:59:59.999 enero no se permite y el 05/12 a las 00:00:00.000 sí', async () => {
      await abrirEnero('2026-12-05');
      const alumnoId = await alumnoConDiciembre();
      const antes = en(ctx, esc, enLima('2026-12-04', '23:59:59.999'));
      const ofertaAntes = ofertaDe(await pedirOferta(ctx, antes.secretaria, alumnoId, MES_ENERO));
      const despues = en(ctx, esc, enLima('2026-12-05', '00:00:00.000'));

      const ofertaDespues = ofertaDe(await pedirOferta(ctx, despues.secretaria, alumnoId, MES_ENERO));

      expect(ofertaAntes.mesesPermitidos).toEqual([]);
      expect(ofertaDespues.mesesPermitidos).toEqual([MES_ENERO]);
    });
  });

  describe('renovar enero en efectivo', () => {
    it('criterio 20: con la apertura y la caja abierta de hoy responde 201 con la matrícula de enero VIGENTE, conPrioridad en sus tres días y S/ 120.00', async () => {
      await abrirEnero();
      const alumnoId = await alumnoConDiciembre();

      const { respuesta } = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumnoId, {
        seleccion: enero,
      });

      const cuerpo = renovacionDe(respuesta, 201);
      expect(cuerpo.renovacion).toMatchObject({ periodo: periodoDe(MES_ENERO), estado: 'VIGENTE', total: '120.00' });
      expect(cuerpo.renovacion.fechaInicio).toBe('2027-01-01');
      expect([...cuerpo.renovacion.conPrioridad].sort((a, b) => a.diaSemana - b.diaSemana)).toEqual(
        horarioDeClases([esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id]),
      );
      expect(cuerpo.pago).toMatchObject({ metodo: 'EFECTIVO', estado: 'CONFIRMADO', monto: '120.00' });
      expect((await matriculaDelMes(A(), alumnoId, { anio: 2027, mes: 1 })).estado).toBe('VIGENTE');
      expect(await cuantasDelMes(A(), alumnoId, DICIEMBRE)).toBe(1);
    });

    it('criterio 20: sin apertura, el 05/12 enero responde 409 MES_NO_PERMITIDO (como hoy) y no escribe, audita ni envía correo', async () => {
      const alumnoId = await alumnoConDiciembre();
      const antes = await estado();

      const { respuesta } = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumnoId, {
        seleccion: enero,
      });

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'MES_NO_PERMITIDO']);
      expect(detallesDe(respuesta)['mesesPermitidos']).toEqual([]);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 20: con la apertura de enero para el 06/12 (todavía no) el 05/12 enero responde 409 MES_NO_PERMITIDO', async () => {
      await abrirEnero('2026-12-06');
      const alumnoId = await alumnoConDiciembre();

      const { respuesta } = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumnoId, {
        seleccion: enero,
      });

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'MES_NO_PERMITIDO']);
    });

    it('criterio 20: renovar enero otra vez (ya tiene la mensualidad de enero) responde 409 MENSUALIDAD_YA_REGISTRADA y la oferta ya no lo permite', async () => {
      await abrirEnero();
      const alumnoId = await alumnoConDiciembre();
      const primera = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumnoId, {
        seleccion: enero,
      });
      expect(primera.respuesta.status, primera.respuesta.texto).toBe(201);

      const segunda = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumnoId, {
        seleccion: enero,
      });
      const oferta = ofertaDe(await pedirOferta(ctx, cookies.secretaria, alumnoId, MES_ENERO));

      expect(resumen(segunda.respuesta), segunda.respuesta.texto).toEqual([409, 'MENSUALIDAD_YA_REGISTRADA']);
      expect(oferta.mesesPermitidos).toEqual([]);
      expect(await cuantasDelMes(A(), alumnoId, { anio: 2027, mes: 1 })).toBe(1);
    });
  });

  describe('la fecha de la operación de un comprobante de enero', () => {
    it('criterio 20: un Yape con `fechaOperacion` 2026-11-30 (antes del inicio de la inscripción de enero, el 01/12) responde 409 FECHA_OPERACION_NO_VALIDA y no escribe, audita ni deja pago', async () => {
      await abrirEnero();
      const alumnoId = await alumnoConDiciembre();
      const antes = await estado();
      const pagos = (await leerPagos(A())).length;

      const { respuesta } = await registrarRenovacion(ctx, esc, 'YAPE', cookies.secretaria, alumnoId, {
        seleccion: enero,
        fechaOperacion: '2026-11-30',
      });

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'FECHA_OPERACION_NO_VALIDA']);
      expect(await estado()).toEqual(antes);
      expect((await leerPagos(A())).length).toBe(pagos);
    });

    it.each([
      ['el día del inicio de la inscripción de enero (2026-12-01)', '2026-12-01', 201],
      ['un día de diciembre (2026-12-03)', '2026-12-03', 201],
      ['hoy (2026-12-05)', '2026-12-05', 201],
      ['mañana (2026-12-06), una fecha futura', '2026-12-06', 409],
      ['el último día de noviembre (2026-11-30)', '2026-11-30', 409],
    ])('criterio 20: un Yape con `fechaOperacion` %s responde %i', async (_nombre, fechaOperacion, esperado) => {
      await abrirEnero();
      const alumnoId = await alumnoConDiciembre();

      const { respuesta } = await registrarRenovacion(ctx, esc, 'YAPE', cookies.secretaria, alumnoId, {
        seleccion: enero,
        fechaOperacion,
      });

      expect(respuesta.status, respuesta.texto).toBe(esperado);
      if (esperado === 201)
        expect(renovacionDe(respuesta, 201).renovacion).toMatchObject({
          periodo: periodoDe(MES_ENERO),
          estado: 'EN_VERIFICACION',
        });
      else expect(resumen(respuesta)[1]).toBe('FECHA_OPERACION_NO_VALIDA');
    });

    it.each([
      ['2026-12-09 (el día anterior a la apertura)', '2026-12-09', 409],
      ['2026-12-10 (el día de la apertura)', '2026-12-10', 201],
    ])(
      'criterio 20: con la apertura de enero desde el 10/12, el 12/12 una `fechaOperacion` %s responde %i (el límite es el inicio de la inscripción, no el 27/12 ni el 01/12)',
      async (_nombre, fechaOperacion, esperado) => {
        await abrirEnero('2026-12-10');
        const alumnoId = await alumnoConDiciembre();
        const cookiesDel12 = en(ctx, esc, enLima('2026-12-12', '10:00'));

        const { respuesta } = await registrarRenovacion(ctx, esc, 'YAPE', cookiesDel12.secretaria, alumnoId, {
          seleccion: enero,
          fechaOperacion,
        });

        expect(respuesta.status, respuesta.texto).toBe(esperado);
        if (esperado === 409) expect(resumen(respuesta)[1]).toBe('FECHA_OPERACION_NO_VALIDA');
      },
    );
  });
});
