// spec: 010-mensualidades (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 24; D-43 punto 9, aprobada por Bryan el 22/12/2026): el formulario público trae `horas` en vez de `clases`; una hora llena o apartada sale con 0.
// Actualizada por la 038c (spec 038-cupo-por-hora, criterio 44; D-43 punto 5, aprobada por Bryan el 22/12/2026): los planes no dependen del mes pedido (todos los vigentes y programados hoy, con sus `meses`); con un `mes` que no es de inscripción solo `horas` queda vacío.
// Actualizada por la 039c (spec 039-cobro, criterios 28, 30 y 41; D-43 puntos 6 y 7, aprobada por Bryan el 23/12/2026): no hay ventana ni aperturas; los meses elegibles van de M a M+12 y `MES_CAMBIO` queda para lo que está fuera.
// Actualizada por la 049 (spec 049-limite-alumnos, criterio 17; D-47): el formulario suma `recibeInscripciones`. No se quitó ni se cambió nada más.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cargarContratosDe010d,
  cuposDe,
  type EscenarioMesSiguiente,
  INSTANTE,
  MES_DIC,
  MES_NOV,
  pedirFormulario,
  planesDelFormulario,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import { DICIEMBRE, NOVIEMBRE, sembrarMatriculaDelMes, sembrarTitulares } from '../../utilidades/escenario-renovacion';
import {
  camposConError,
  codigoDe,
  conRetencion,
  retenerClases,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';
import { crearPlanDePrueba } from '../../utilidades/planes-clases';
import { contarAuditoria } from '../../utilidades/usuarios';

// Criterio 2 (crítico, HU-02, D-06, RN-11, DR-10): `GET /api/a/{nombreCorto}/inscripcion` sin `mes`, o con `?mes=` igual a M, responde exactamente lo del criterio 6 de 005 (mismas claves; `mes` es M). Con `?mes=` igual a M+1 y la ventana abierta responde el
// mismo `respuestaFormularioInscripcionSchema` con `mes` M+1, el `hoy` de Lima, los `planes` disponibles para M+1 (vigentes el día 1, DT-5 de 010) y las `horas` abiertas con `cuposRestantes` igual al cupo libre para una inscripción nueva en M+1 (038b, criterio 24)
// (`aforo − ocupación − reservas de prioridad`); también con 0. Con un `mes` bien escrito que no es de inscripción (M+1 fuera de la ventana, M+2, un mes pasado), 200 con `planes: []` y `horas: []`. Un `mes` que no es `AAAA-MM` o que viene repetido: 400
// `SOLICITUD_INVALIDA` con el campo `mes`; los demás parámetros se ignoran. Ejemplo (27/11/2026, N = 5): c (sábado 10:00, aforo 20) con 16 titulares, 2 de ellos ya renovaron diciembre en c y un cliente con una reserva de 24 horas de diciembre en c: `?mes=2026-12`
// muestra c con 3 (`20 − 3 − 14`) y sin `mes`, con 4 (`20 − 16`). Una hora con los lugares libres de diciembre todos apartados sale con 0 con `?mes=2026-12`. No escribe, no bloquea y no audita.

const CLAVES_DE_LA_RESPUESTA = [
  'academia',
  'consentimientos',
  'horas',
  'hoy',
  'mes',
  'mesEnCurso',
  'planes',
  'recibeInscripciones',
];

describe('GET …/inscripcion con ?mes= (criterio 2)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    en(ctx, esc, INSTANTE.viernes27);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  /** El ejemplo de la spec: c con 16 titulares, 2 ya renovaron diciembre en c y una reserva de 24 horas de un cliente. Devuelve los titulares. */
  async function ejemploDeLaSpec(): Promise<string[]> {
    const titulares = await sembrarTitulares(A(), esc.planUnDia.id, 16, { claseIds: [esc.c.id] });
    await sembrarMatriculaDelMes(A(), esc.planUnDia.id, titulares.slice(0, 2), [esc.c.id], DICIEMBRE);
    await sembrarSolicitud(A(), {
      planId: esc.planUnDia.id,
      claseIds: [esc.c.id],
      mes: DICIEMBRE,
      ahora: INSTANTE.viernes27,
      clasesTotales: 4,
      clasesPorMesPlan: 4,
      precioPlan: '40.00',
      monto: '40.00',
    });
    return titulares;
  }

  describe('sin `mes` o con M: lo de siempre', () => {
    it('criterio 2: sin `mes` y con `?mes=2026-11` responden lo mismo, con las claves de la 005 y `mes` igual a M', async () => {
      const sin = await pedirFormulario(ctx);
      const conM = await pedirFormulario(ctx, `?mes=${MES_NOV}`);

      expect(sin.status, sin.texto).toBe(200);
      expect(conM.status, conM.texto).toBe(200);
      expect(Object.keys(conM.body ?? {}).sort()).toEqual(CLAVES_DE_LA_RESPUESTA);
      expect(conM.body?.['mes']).toBe(MES_NOV);
      expect(conM.body?.['hoy']).toBe('2026-11-27');
      expect(conM.body).toEqual(sin.body);
      expect(conM.cacheControl).toBe('no-store');
    });

    it('criterio 2: sin `mes`, c muestra `20 − 16` = 4 cupos aunque la ventana esté abierta (las reservas de prioridad no restan al mes en curso)', async () => {
      await ejemploDeLaSpec();

      expect(cuposDe(await pedirFormulario(ctx), esc.c.id)).toBe(4);
      expect(cuposDe(await pedirFormulario(ctx, `?mes=${MES_NOV}`), esc.c.id)).toBe(4);
    });
  });

  describe('con M+1 y la ventana abierta', () => {
    it('criterio 2: responde el mismo `respuestaFormularioInscripcionSchema` con `mes` igual a M+1, el `hoy` de Lima, y sus planes y clases', async () => {
      const { respuestaFormularioInscripcionSchema } = await cargarContratosDe010d();

      const respuesta = await pedirFormulario(ctx, `?mes=${MES_DIC}`);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES_DE_LA_RESPUESTA);
      expect(respuestaFormularioInscripcionSchema.safeParse(respuesta.body).success, respuesta.texto).toBe(true);
      expect(respuesta.body?.['mes']).toBe(MES_DIC);
      expect(respuesta.body?.['hoy']).toBe('2026-11-27');
      expect(respuesta.cacheControl).toBe('no-store');
      expect(planesDelFormulario(respuesta).map((plan) => plan['id'])).toContain(esc.e.plan.id);
      expect(cuposDe(respuesta, esc.c.id)).toBe(20);
      expect(cuposDe(respuesta, esc.e.lunes.id)).toBe(20);
    });

    it('criterio 2 (ejemplo): c con 16 titulares, 2 renovados en diciembre y una reserva de 24 horas: `?mes=2026-12` muestra 3 (20 − 3 − 14)', async () => {
      await ejemploDeLaSpec();

      const respuesta = await pedirFormulario(ctx, `?mes=${MES_DIC}`);

      expect(cuposDe(respuesta, esc.c.id)).toBe(3);
    });

    it('criterio 2: una hora con todos sus lugares libres de diciembre apartados sale con 0; cuando un titular renueva en otra hora, el lugar se libera', async () => {
      // c: 20 titulares de 20. En noviembre está llena y en diciembre sus 20 lugares están apartados: 0 en los dos.
      const titulares = await sembrarTitulares(A(), esc.planUnDia.id, 20, { claseIds: [esc.c.id] });
      // El sábado de las 17:00: 19 titulares y un cliente con una reserva de diciembre. Noviembre: 20 − 19 = 1; diciembre: 20 − 1 − 19 = 0.
      await sembrarTitulares(A(), esc.planUnDia.id, 19, { claseIds: [esc.sabado17.id] });
      await sembrarSolicitud(A(), {
        planId: esc.planUnDia.id,
        claseIds: [esc.sabado17.id],
        mes: DICIEMBRE,
        ahora: INSTANTE.viernes27,
        clasesTotales: 4,
        clasesPorMesPlan: 4,
        precioPlan: '40.00',
        monto: '40.00',
      });

      const dic = await pedirFormulario(ctx, `?mes=${MES_DIC}`);
      const nov = await pedirFormulario(ctx);

      expect(cuposDe(dic, esc.c.id), 'c: sus 20 lugares de diciembre están apartados').toBe(0);
      expect(cuposDe(nov, esc.c.id), 'c está llena en noviembre').toBe(0);
      expect(cuposDe(nov, esc.sabado17.id), 'el sábado de las 17:00 tiene 1 cupo en noviembre').toBe(1);
      expect(
        cuposDe(dic, esc.sabado17.id),
        'el sábado de las 17:00: el único lugar libre de diciembre está apartado',
      ).toBe(0);

      // Un titular de c renueva diciembre en otra clase: ya no es titular y su lugar queda libre.
      await sembrarMatriculaDelMes(A(), esc.planUnDia.id, [titulares[0] as string], [esc.martes10.id], DICIEMBRE);
      const despues = await pedirFormulario(ctx, `?mes=${MES_DIC}`);
      expect(cuposDe(despues, esc.c.id)).toBe(1);
    });

    it('criterio 2 (038c, 44) y 039 criterio 28: con `?mes=` de M o de M+1 salen los dos planes; el que vence el 30/11 solo se puede elegir para noviembre y el que empieza el 1/12, desde diciembre hasta M+12', async () => {
      const venceElTreinta = await crearPlanDePrueba(A(), {
        nombre: 'Vence el 30/11',
        veces_por_semana: 3,
        clases_por_mes: 12,
        precio: '120.00',
        dias_permitidos: [1, 3, 5],
        franjas_permitidas: ['18:00'],
        niveles_aplicables: ['BASICO'],
        vigencia_fin: '2026-11-30',
      });
      const empiezaElPrimero = await crearPlanDePrueba(A(), {
        nombre: 'Empieza el 1/12',
        veces_por_semana: 3,
        clases_por_mes: 12,
        precio: '130.00',
        dias_permitidos: [1, 3, 5],
        franjas_permitidas: ['18:00'],
        niveles_aplicables: ['BASICO'],
        vigencia_inicio: '2026-12-01',
      });

      for (const mes of [MES_DIC, MES_NOV]) {
        const planes = planesDelFormulario(await pedirFormulario(ctx, `?mes=${mes}`));
        const mesesDe = (id: string) => planes.find((plan) => plan['id'] === id)?.['meses'];

        expect(mesesDe(venceElTreinta.id), `vence el 30/11, con ?mes=${mes}`).toEqual([MES_NOV]);
        expect(mesesDe(empiezaElPrimero.id), `empieza el 1/12, con ?mes=${mes}`).toEqual([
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
        ]);
      }
    });
  });

  describe('un `mes` que no es de inscripción', () => {
    it.each([
      ['M+13 (diciembre de 2027)', '2027-12', INSTANTE.viernes27],
      ['un mes pasado (octubre)', '2026-10', INSTANTE.viernes27],
      ['un año lejano', '2031-11', INSTANTE.viernes27],
    ])(
      'criterio 2 (038c, 44): %s responde 200 con los mismos planes que sin `mes` y `horas: []`',
      async (_nombre, mes, instante) => {
        en(ctx, esc, instante);
        const sinMes = planesDelFormulario(await pedirFormulario(ctx));

        const respuesta = await pedirFormulario(ctx, `?mes=${mes}`);

        expect(sinMes.map((plan) => plan['id'])).toContain(esc.e.plan.id);
        expect(planesDelFormulario(respuesta)).toEqual(sinMes);
        expect(respuesta.body?.['horas']).toEqual([]);
        expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES_DE_LA_RESPUESTA);
      },
    );
  });

  describe('un `mes` mal escrito o repetido', () => {
    it.each([
      ['sin guion', '?mes=202612'],
      ['con un solo dígito de mes', '?mes=2026-1'],
      ['el mes 13', '?mes=2026-13'],
      ['el mes 00', '?mes=2026-00'],
      ['con día', '?mes=2026-12-01'],
      ['vacío', '?mes='],
      ['con texto', '?mes=diciembre'],
      ['repetido', '?mes=2026-11&mes=2026-12'],
      ['repetido con el mismo valor', '?mes=2026-12&mes=2026-12'],
    ])('criterio 2: %s responde 400 SOLICITUD_INVALIDA con el campo `mes` y no escribe', async (_nombre, consulta) => {
      const antes = await instantaneaDeLaAcademia(A());

      const respuesta = await pedirFormulario(ctx, consulta);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta)).toContain('mes');
      expect(await instantaneaDeLaAcademia(A())).toBe(antes);
    });

    it('criterio 2: los demás parámetros se ignoran (también con un `mes` válido): `?academiaId=…&x=1&mes=2026-12` responde lo de diciembre de A', async () => {
      const respuesta = await pedirFormulario(ctx, `?academiaId=${esc.e.B.id}&x=1&mes=${MES_DIC}`);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body?.['mes']).toBe(MES_DIC);
      expect(respuesta.body?.['academia']).toMatchObject({ nombre: 'Academia A' });
    });
  });

  describe('no escribe, no bloquea y no audita', () => {
    it('criterio 2: la lectura de M+1 no cambia ninguna tabla, no audita y no envía correo', async () => {
      await ejemploDeLaSpec();
      const antes = await instantaneaDeLaAcademia(A());
      const auditoria = await contarAuditoria(A());

      const respuesta = await pedirFormulario(ctx, `?mes=${MES_DIC}`);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await instantaneaDeLaAcademia(A())).toBe(antes);
      expect(await contarAuditoria(A())).toBe(auditoria);
      expect(ctx.correo.mensajes).toEqual([]);
    });

    it('criterio 2: la lectura de M+1 no espera el bloqueo de las clases que retiene otra transacción', async () => {
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerClases([esc.c.id, esc.e.lunes.id], A()),
        enviar: [() => pedirFormulario(ctx, `?mes=${MES_DIC}`)],
        liberar: 'ROLLBACK',
      });

      expect(todasEsperaron, 'la lectura del formulario no debe esperar a las clases').toBe(false);
      expect(resultados[0]?.status, resultados[0]?.texto).toBe(200);
    });
  });

  it('criterio 2: noviembre sigue igual en la misma base: la ocupación de noviembre cuenta solo matrículas de noviembre', async () => {
    await sembrarTitulares(A(), esc.planUnDia.id, 5, { claseIds: [esc.c.id], mes: NOVIEMBRE });
    await sembrarTitulares(A(), esc.planUnDia.id, 3, { claseIds: [esc.c.id], mes: DICIEMBRE });

    const nov = await pedirFormulario(ctx);
    const dic = await pedirFormulario(ctx, `?mes=${MES_DIC}`);

    expect(cuposDe(nov, esc.c.id), '20 − 5 de noviembre').toBe(15);
    // Diciembre: 3 ocupan y 5 titulares de noviembre (alumnos no renovados) reservan: 20 − 3 − 5.
    expect(cuposDe(dic, esc.c.id)).toBe(12);
  });
});
