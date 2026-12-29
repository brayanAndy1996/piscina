// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import {
  abrirCajaDeHoy,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  type EscenarioPagos,
  rutaCobro,
} from '../../utilidades/escenario-pagos';
import {
  AHORA_005,
  type AppInscripciones,
  codigoDe,
  crearAppInscripciones,
  cuerpoInscripcion,
  detallesDe,
  IP_RE,
  leerMatriculas,
  llenarClase,
  rutaPublica,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';
import { conHorasRetenidas, crearClaseDePrueba, crearPlanDePrueba } from '../../utilidades/planes-clases';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import {
  auditoriasDeCupos,
  cuposDe,
  exigirTablaDeCuposCreada,
  filasDeCupo,
  guardarCupos,
  horaDe,
  HORAS,
  leerCuposApi,
  RUTA_CUPOS,
} from './ayudantes';

// Criterios 17, 18, 19 y 34 (críticos; 2.1, D-23, D-29, D-43 punto 9, DR-5 de 004, RN-22): leer y escribir los cupos, permisos y aislamiento, bajar el cupo o cerrar una hora y su auditoría.
// Forma fijada aquí (la spec no la escribe): la respuesta es `{ cupos: [{ horaInicio, horaFin, cupo, inscritos }] }`; la auditoría guarda `{ cupos: [{ horaInicio, cupo }] }` antes y después, y con confirmación añade en `datosDespues` `inscritos` y `confirmacion`.

const DICIEMBRE = { anio: 2026, mes: 12 };

describe('cupos por hora: API (criterios 17 a 19 y 34)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioPagos;
  let admin: string;
  let adminB: string;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    await exigirTablaDeCuposCreada();
    e = await crearEscenarioDePagos();
    ctx.reloj.fijar(AHORA_005);
    const cookies = cookiesDePagos(e);
    admin = cookies.admin;
    adminB = cookies.adminB;
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** `cantidad` matrículas que ocupan el lunes a las 07:00 (una clase propia de ese bloque). */
  async function llenarLunes7(cantidad: number, mes = { anio: 2026, mes: 11 }) {
    const clase = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 1, hora_inicio: '07:00' });
    await llenarClase(e.A.id, clase.id, e.plan.id, cantidad, { mes });
    return clase;
  }

  it('criterio 17: GET trae las 15 horas en orden, con horaFin, cupo (o null) e inscritos, y nada más', async () => {
    const respuesta = await leerCuposApi(ctx, admin);

    const horas = cuposDe(respuesta);
    expect(horas.map((h) => h.horaInicio)).toEqual(HORAS);
    for (const h of horas) expect(Object.keys(h).sort()).toEqual(['cupo', 'horaFin', 'horaInicio', 'inscritos']);
    expect(horaDe(respuesta, '06:00')).toEqual({ horaInicio: '06:00', horaFin: '07:00', cupo: null, inscritos: 0 });
    expect(horaDe(respuesta, '18:00')).toEqual({ horaInicio: '18:00', horaFin: '19:00', cupo: 20, inscritos: 0 });
    expect(horaDe(respuesta, '20:00')).toMatchObject({ horaFin: '21:00', cupo: null });
  });

  it('criterio 17: `inscritos` es la mayor ocupación de la hora entre los seis días y los meses desde M', async () => {
    await llenarLunes7(3);
    const martes = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 2, hora_inicio: '07:00' });
    await llenarClase(e.A.id, martes.id, e.plan.id, 5, { mes: DICIEMBRE });
    await llenarClase(e.A.id, martes.id, e.plan.id, 9, { mes: { anio: 2026, mes: 10 } });

    expect(horaDe(await leerCuposApi(ctx, admin), '07:00').inscritos).toBe(5);
  });

  it('criterio 17: PUT escribe solo las horas enviadas, responde como el GET y audita solo las que cambiaron (criterio 34)', async () => {
    const respuesta = await guardarCupos(ctx, admin, { '07:00': 30, '18:00': 20, '17:00': null });

    expect(horaDe(respuesta, '07:00').cupo).toBe(30);
    expect(horaDe(respuesta, '17:00').cupo).toBeNull();
    expect(cuposDe(respuesta)).toEqual(cuposDe(await leerCuposApi(ctx, admin)));
    expect(await filasDeCupo(e.A.id)).toMatchObject({ '07:00': 30, '08:00': 20, '17:00': null, '18:00': 20 });
    const auditorias = await auditoriasDeCupos(e.A.id);
    expect(auditorias).toHaveLength(1);
    expect(auditorias[0]).toMatchObject({ entidad: 'cupos_por_hora', entidad_id: e.A.id, actor_id: e.adminA.id });
    expect(auditorias[0]?.ip).toMatch(IP_RE);
    expect(auditorias[0]?.datos_antes).toEqual({
      cupos: [
        { horaInicio: '07:00', cupo: null },
        { horaInicio: '17:00', cupo: 20 },
      ],
    });
    expect(auditorias[0]?.datos_despues).toEqual({
      cupos: [
        { horaInicio: '07:00', cupo: 30 },
        { horaInicio: '17:00', cupo: null },
      ],
    });
  });

  it('criterio 17: sin cambios (o cerrar una hora que nunca se abrió), 200 sin escribir ni auditar', async () => {
    const antes = await filasDeCupo(e.A.id);

    const respuesta = await guardarCupos(ctx, admin, { '18:00': 20, '06:00': null });

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(horaDe(respuesta, '06:00').cupo).toBeNull();
    expect((await filasDeCupo(e.A.id))['18:00']).toBe(antes['18:00']);
    expect(await auditoriasDeCupos(e.A.id)).toEqual([]);
  });

  it.each<[string, unknown]>([
    ['cupo 0', { cupos: [{ horaInicio: '07:00', cupo: 0 }] }],
    ['cupo 501', { cupos: [{ horaInicio: '07:00', cupo: 501 }] }],
    ['cupo 50.5', { cupos: [{ horaInicio: '07:00', cupo: 50.5 }] }],
    ['cupo "50"', { cupos: [{ horaInicio: '07:00', cupo: '50' }] }],
    ['07:30', { cupos: [{ horaInicio: '07:30', cupo: 5 }] }],
    ['21:00', { cupos: [{ horaInicio: '21:00', cupo: 5 }] }],
    [
      'una hora repetida',
      {
        cupos: [
          { horaInicio: '07:00', cupo: 5 },
          { horaInicio: '07:00', cupo: 6 },
        ],
      },
    ],
    ['una lista vacía', { cupos: [] }],
    [
      'una buena y una mala',
      {
        cupos: [
          { horaInicio: '07:00', cupo: 5 },
          { horaInicio: '08:00', cupo: 0 },
        ],
      },
    ],
    ['una clave de más', { cupos: [{ horaInicio: '07:00', cupo: 5 }], x: 1 }],
  ])('criterio 17: %s responde 400 y no escribe', async (_nombre, cuerpo) => {
    const antes = await filasDeCupo(e.A.id);

    const respuesta = await ctx.http.put(RUTA_CUPOS, admin, cuerpo);

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(await filasDeCupo(e.A.id)).toEqual(antes);
    expect(await auditoriasDeCupos(e.A.id)).toEqual([]);
  });

  it('criterio 17: dos PUT a la vez dan 200 los dos, sin 500, con las auditorías encadenadas', async () => {
    await ponerCupo(e.A.id, '07:00', 10);

    const { resultados } = await conHorasRetenidas({
      academiaId: e.A.id,
      horas: ['07:00'],
      liberar: 'COMMIT',
      enviar: [() => guardarCupos(ctx, admin, { '07:00': 20 }), () => guardarCupos(ctx, admin, { '07:00': 30 })],
    });

    expect(resultados.map((r) => r.status)).toEqual([200, 200]);
    const auditorias = await auditoriasDeCupos(e.A.id);
    expect(auditorias).toHaveLength(2);
    expect(auditorias[1]?.datos_antes).toEqual(auditorias[0]?.datos_despues);
    const final = (auditorias[1]?.datos_despues as { cupos: { cupo: number }[] }).cupos[0]?.cupo;
    expect((await filasDeCupo(e.A.id))['07:00']).toBe(final);
  });

  describe('criterio 18: permisos y aislamiento', () => {
    const cuerpo = { cupos: [{ horaInicio: '07:00', cupo: 9 }] };
    const rechazadas = async (cookie: string | undefined, estado: number, codigo?: string) => {
      const antes = await filasDeCupo(e.A.id);
      for (const respuesta of [
        await ctx.http.get(RUTA_CUPOS, { cookie }),
        await ctx.http.put(RUTA_CUPOS, cookie ?? '', cuerpo),
      ]) {
        expect(respuesta.status, respuesta.texto).toBe(estado);
        if (codigo) expect(codigoDe(respuesta)).toBe(codigo);
      }
      expect(await filasDeCupo(e.A.id)).toEqual(antes);
    };

    it.each(['secretariaA', 'entrenadorA', 'alumnoA'] as const)('%s recibe 403 en las dos rutas', async (quien) => {
      await rechazadas(cookieDeUsuario(e[quien], AHORA_005), 403, 'SIN_PERMISO');
    });

    it('sin sesión, o solo con la del Superadmin, 401', async () => {
      await rechazadas(undefined, 401);
      await rechazadas(cookieDeSesion(e.superadmin, AHORA_005), 401);
    });

    it('con la clave pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO', async () => {
      await actualizarUsuario(e.A.id, e.adminA.id, { debe_cambiar_clave: true });

      await rechazadas(admin, 403, 'CAMBIO_DE_CLAVE_OBLIGATORIO');
    });

    it('con la academia suspendida, 403 ACADEMIA_SUSPENDIDA', async () => {
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');

      await rechazadas(admin, 403, 'ACADEMIA_SUSPENDIDA');
    });

    it('cada academia lee y escribe solo lo suyo; `?academiaId=` no cambia nada', async () => {
      await llenarLunes7(3);
      await ponerCupo(e.A.id, '07:00', 40);
      await ponerCupo(e.B.id, '07:00', 2);

      expect(horaDe(await leerCuposApi(ctx, adminB), '07:00')).toMatchObject({ cupo: 2, inscritos: 0 });
      expect(horaDe(await leerCuposApi(ctx, admin, `?academiaId=${e.B.id}`), '07:00')).toMatchObject({
        cupo: 40,
        inscritos: 3,
      });
      // Los 3 de A no cuentan para B: baja su cupo a 1 sin confirmar.
      expect((await guardarCupos(ctx, adminB, { '07:00': 1 })).status).toBe(200);
      expect((await guardarCupos(ctx, admin, { '07:00': 41 }, {}, `?academiaId=${e.B.id}`)).status).toBe(200);
      expect((await filasDeCupo(e.A.id))['07:00']).toBe(41);
      expect((await filasDeCupo(e.B.id))['07:00']).toBe(1);
    });

    it('B a la misma hora no espera a A', async () => {
      await ponerCupo(e.A.id, '07:00', 40);
      await ponerCupo(e.B.id, '07:00', 2);

      const { resultados, todasEsperaron } = await conHorasRetenidas({
        academiaId: e.A.id,
        horas: ['07:00'],
        liberar: 'ROLLBACK',
        enviar: [() => guardarCupos(ctx, adminB, { '07:00': 3 })],
      });

      expect(todasEsperaron).toBe(false);
      expect(resultados[0]?.status, resultados[0]?.texto).toBe(200);
    });
  });

  describe('criterio 19: bajar el cupo o cerrar una hora', () => {
    beforeEach(async () => {
      await ponerCupo(e.A.id, '07:00', 30);
      await llenarLunes7(30);
    });

    it.each([25, null])(
      'cupo %s sin confirmar: 409 CUPO_MENOR_QUE_INSCRITOS con las horas que fallan y nada escrito',
      async (cupo) => {
        await ponerCupo(e.A.id, '18:00', 20);
        await llenarClase(e.A.id, e.lunes.id, e.plan.id, 4);

        for (const extra of [{}, { confirmarCupoMenor: false }]) {
          const respuesta = await guardarCupos(ctx, admin, { '07:00': cupo, '08:00': 99, '18:00': 3 }, extra);

          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CUPO_MENOR_QUE_INSCRITOS']);
          expect(detallesDe(respuesta)).toEqual({
            horas: [
              { horaInicio: '07:00', inscritos: 30 },
              { horaInicio: '18:00', inscritos: 4 },
            ],
          });
        }
        expect(await filasDeCupo(e.A.id)).toMatchObject({ '07:00': 30, '08:00': 20, '18:00': 20 });
        expect(await auditoriasDeCupos(e.A.id)).toEqual([]);
      },
    );

    it('bajar hasta los inscritos no pide confirmación', async () => {
      await ponerCupo(e.A.id, '07:00', 45);

      expect((await guardarCupos(ctx, admin, { '07:00': 30 })).status).toBe(200);
    });

    it.each([25, null])(
      'cupo %s confirmado: 200, auditoría con `inscritos` y `confirmacion`, y nadie pierde su lugar',
      async (cupo) => {
        const antes = await leerMatriculas(e.A.id);

        const respuesta = await guardarCupos(ctx, admin, { '07:00': cupo }, { confirmarCupoMenor: true });

        expect(horaDe(respuesta, '07:00')).toMatchObject({ cupo, inscritos: 30 });
        expect((await auditoriasDeCupos(e.A.id))[0]?.datos_despues).toEqual({
          cupos: [{ horaInicio: '07:00', cupo, inscritos: 30, confirmacion: 'CUPO_MENOR_QUE_INSCRITOS' }],
        });
        expect(await leerMatriculas(e.A.id)).toEqual(antes);
      },
    );

    it('después nadie nuevo entra a esa hora hasta que la ocupación baje del cupo; quien ya tenía su reserva la paga', async () => {
      const clase = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 3, hora_inicio: '07:00' });
      const reservado = await sembrarSolicitud(e.A.id, {
        planId: e.plan.id,
        claseIds: [clase.id],
        clasesTotales: 5,
        precioPlan: '100.00',
        monto: '42.00',
      });
      await abrirCajaDeHoy(e);
      expect((await guardarCupos(ctx, admin, { '07:00': null }, { confirmarCupoMenor: true })).status).toBe(200);

      const cobro = await ctx.http.post(rutaCobro(reservado.solicitudId), cuerpoCobro('42.00'), {
        cookie: cookiesDePagos(e).secretaria,
      });
      const lunes7 = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
        nivel: 'INTERMEDIO',
        dia_semana: 5,
        hora_inicio: '07:00',
      });
      const planDeLas7 = await crearPlanDePrueba(e.A.id, {
        nombre: 'Plan de las 7',
        veces_por_semana: 3,
        clases_por_mes: 12,
        precio: '120.00',
        dias_permitidos: [1, 3, 5],
        franjas_permitidas: ['07:00'],
        niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
      });
      const envio = await ctx.http.post(
        rutaPublica('academia-a', '/inscripcion'),
        await cuerpoInscripcion(e, {
          plan: planDeLas7,
          clases: [{ ...lunes7, dia_semana: 1 }, { ...lunes7, dia_semana: 3 }, lunes7],
        }),
      );

      expect(cobro.status, cobro.texto).toBe(201);
      expect([envio.status, codigoDe(envio)], envio.texto).toEqual([409, 'SIN_CUPO']);
    });
  });
});
