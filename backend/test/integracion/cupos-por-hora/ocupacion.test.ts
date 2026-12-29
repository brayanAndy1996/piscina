// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import {
  type AppInscripciones,
  codigoDe,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  cuerpoInscripcion,
  detallesDe,
  type EscenarioInscripcion,
  instanteEnLima,
  llenarClase,
  rutaPublica,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';
import { sembrarTitulares } from '../../utilidades/escenario-renovacion';
import { crearClaseDePrueba, crearEntrenadorDePrueba, crearPlanDePrueba } from '../../utilidades/planes-clases';
import { cookieDeUsuario } from '../../utilidades/usuarios';
import { exigirTablaDeCuposCreada, horaDe, leerCuposApi } from './ayudantes';

// Criterios 21 y 22 (críticos, D-06, D-40 punto 3, D-43 punto 9, P-1): la ocupación es por día y hora, sin importar el nivel, el plan ni si hay clase, y las reservas para M+1 también.
// Se observa por los contratos públicos: `horas[].cuposRestantes` del formulario (criterio 24) e `inscritos` de `GET /api/configuracion/cupos-por-hora` (criterio 17).

const NOV = { anio: 2026, mes: 11 };
const DIC = { anio: 2026, mes: 12 };

interface Hora {
  diaSemana: number;
  horaInicio: string;
  cuposRestantes: number;
}

describe('ocupación y prioridad por día y hora (criterios 21 y 22)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    await exigirTablaDeCuposCreada();
    e = await crearEscenarioInscripcion();
    ctx.reloj.fijar(instanteEnLima('2026-11-11', '10:00'));
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function libres(diaSemana: number, horaInicio: string, mes?: string): Promise<number | undefined> {
    const respuesta = await ctx.http.get(rutaPublica('academia-a', `/inscripcion${mes ? `?mes=${mes}` : ''}`));
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const horas = (respuesta.body as { horas: Hora[] }).horas;
    return horas.find((h) => h.diaSemana === diaSemana && h.horaInicio === horaInicio)?.cuposRestantes;
  }
  /** Cada clase con su entrenador: nadie tiene dos en el mismo bloque. */
  const claseDe = async (dia: number, hora: string, nivel = 'BASICO') =>
    crearClaseDePrueba(e.A.id, (await crearEntrenadorDePrueba(e.A.id)).id, {
      nivel,
      dia_semana: dia,
      hora_inicio: hora,
    });

  it('criterio 21: tres alumnos del lunes 07:00 de niveles y planes distintos (uno sin clase unida) llenan el lunes, no el martes', async () => {
    await ponerCupo(e.A.id, '07:00', 3);
    const otroPlan = await crearPlanDePrueba(e.A.id, { nombre: 'Otro plan' });
    const basico = await claseDe(1, '07:00');
    const intermedio = await claseDe(1, '07:00', 'INTERMEDIO');
    const avanzado = await claseDe(1, '07:00', 'AVANZADO');
    await llenarClase(e.A.id, basico.id, e.plan.id, 1);
    await llenarClase(e.A.id, intermedio.id, otroPlan.id, 1);
    await llenarClase(e.A.id, avanzado.id, e.plan.id, 1);
    await ejecutarComo(
      'propietario',
      'UPDATE clases SET activo = false WHERE academia_id = $1::uuid AND id = $2::uuid',
      [e.A.id, avanzado.id],
      {
        academiaId: e.A.id,
      },
    );

    expect(await libres(1, '07:00')).toBe(0);
    expect(await libres(2, '07:00')).toBe(3);
    expect(
      horaDe(await leerCuposApi(ctx, cookieDeUsuario(e.adminA, instanteEnLima('2026-11-11', '10:00'))), '07:00')
        .inscritos,
    ).toBe(3);
  });

  it('criterio 21: una reserva vencida no cuenta; una en verificación y una de 24 horas vigente, sí', async () => {
    await ponerCupo(e.A.id, '07:00', 5);
    const lunes = await claseDe(1, '07:00');
    const base = { planId: e.plan.id, claseIds: [lunes.id], ahora: instanteEnLima('2026-11-11', '10:00') };
    await sembrarSolicitud(e.A.id, { ...base, estado: 'PENDIENTE_PAGO_VENCIDA' });
    expect(await libres(1, '07:00')).toBe(5);

    await sembrarSolicitud(e.A.id, { ...base, reservaVenceEn: null });
    await sembrarSolicitud(e.A.id, base);

    expect(await libres(1, '07:00')).toBe(3);
  });

  it('criterio 21 y P-1: un extra del lunes 14/12 (recuperación de un cierre) resta un lugar en diciembre, deja de contar el 15/12 y no pesa en enero', async () => {
    await ponerCupo(e.A.id, '07:00', 3);
    const miercoles = await claseDe(3, '09:00');
    // Creada antes del cierre: `llenarClase` usa la hora real y quien se inscribe después de un cierre no es afectado.
    await sembrarSolicitud(e.A.id, {
      planId: e.plan.id,
      claseIds: [miercoles.id],
      mes: DIC,
      reservaVenceEn: null,
      creadaEn: instanteEnLima('2026-11-05', '10:00'),
    });
    const cierre = await sembrarCierre({ e } as never, {
      fecha: '2026-12-09',
      todoElDia: true,
      motivo: 'FERIADO',
      registradoEn: instanteEnLima('2026-12-01', '10:00'),
    });
    await sembrarRecuperacion({ e } as never, {
      cierreId: cierre.id,
      claseId: miercoles.id,
      fecha: '2026-12-14',
      horaInicio: '07:00',
      asignadaEn: instanteEnLima('2026-12-02', '10:00'),
    });
    const inscritos = async (ahora: Date) =>
      horaDe(await leerCuposApi(ctx, cookieDeUsuario(e.adminA, ahora)), '07:00').inscritos;

    const antes = instanteEnLima('2026-12-10', '10:00');
    ctx.reloj.fijar(antes);
    expect(await libres(1, '07:00', '2026-12')).toBe(2);
    expect(await libres(2, '07:00', '2026-12')).toBe(3);
    expect(await inscritos(antes)).toBe(1);

    const despues = instanteEnLima('2026-12-15', '00:00');
    ctx.reloj.fijar(despues);
    expect(await libres(1, '07:00', '2026-12')).toBe(3);
    expect(await inscritos(despues)).toBe(0);

    ctx.reloj.fijar(instanteEnLima('2026-12-28', '10:00'));
    expect(await libres(1, '07:00', '2027-01')).toBe(3);
  });

  it('criterio 21: una clase particular a las 07:00 no cuenta', async () => {
    await ponerCupo(e.A.id, '07:00', 3);
    const martes = await claseDe(2, '09:00');
    await llenarClase(e.A.id, martes.id, e.plan.id, 1);
    const sembrada = await ejecutarComo(
      'propietario',
      `INSERT INTO clases_particulares (academia_id, alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, creado_por, creado_en, actualizado_en, clave_idempotencia)
       SELECT $1::uuid, a.id, $2::uuid, DATE '2026-11-16', TIME '07:00', 60, 50.00, 'CREADA', $3::uuid, $4::timestamptz, $4::timestamptz, gen_random_uuid()
         FROM alumnos a WHERE a.academia_id = $1::uuid LIMIT 1`,
      [e.A.id, e.entrenadorA.id, e.adminA.id, instanteEnLima('2026-11-10', '10:00')],
      { academiaId: e.A.id },
    );
    expect(sembrada.rowCount).toBe(1);

    expect(await libres(1, '07:00')).toBe(3);
  });

  describe('criterio 22: las reservas para M+1 son por día y hora', () => {
    let planDeLas7: Awaited<ReturnType<typeof crearPlanDePrueba>>;
    let lunes: Awaited<ReturnType<typeof crearClaseDePrueba>>;

    beforeEach(async () => {
      await ponerCupo(e.A.id, '07:00', 20);
      planDeLas7 = await crearPlanDePrueba(e.A.id, {
        nombre: 'Lunes a las 7',
        veces_por_semana: 1,
        clases_por_mes: 4,
        precio: '40.00',
        dias_permitidos: [1],
        franjas_permitidas: ['07:00'],
        niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
      });
      lunes = await claseDe(1, '07:00');
      await sembrarTitulares(e.A.id, e.plan.id, 18, { claseIds: [lunes.id], mes: DIC });
    });

    const enviarParaEnero = async () =>
      ctx.http.post(
        rutaPublica('academia-a', '/inscripcion'),
        await cuerpoInscripcion(e, {
          plan: planDeLas7,
          clases: [lunes],
          sobre: {
            alumno: { nivel: 'INTERMEDIO' },
            inscripcion: { mes: '2027-01', montoMostrado: '40.00' },
          },
        }),
      );

    it('el 28/12, con 18 titulares del lunes: quedan 2 para enero, entran dos inscripciones de otro nivel y la tercera recibe SIN_CUPO', async () => {
      ctx.reloj.fijar(instanteEnLima('2026-12-28', '10:00'));
      expect(await libres(1, '07:00', '2027-01')).toBe(2);
      expect(await libres(2, '07:00', '2027-01')).toBe(20);

      const [primero, segundo, tercero] = [await enviarParaEnero(), await enviarParaEnero(), await enviarParaEnero()];

      expect(primero.status, primero.texto).toBe(201);
      expect(segundo.status, segundo.texto).toBe(201);
      expect([tercero.status, codigoDe(tercero)], tercero.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(tercero)).toEqual({ horas: [{ diaSemana: 1, horaInicio: '07:00' }] });
    });

    it('hasta el 31/12 a las 23:59:59.999 de Lima siguen apartados; a las 00:00 del 01/01 se liberan los que nadie renovó', async () => {
      ctx.reloj.fijar(new Date(instanteEnLima('2027-01-01', '00:00').getTime() - 1));
      expect(await libres(1, '07:00', '2027-01')).toBe(2);

      ctx.reloj.fijar(instanteEnLima('2027-01-01', '00:00'));

      expect(await libres(1, '07:00', '2027-01')).toBe(20);
    });

    it('las matrículas de noviembre no apartan nada en enero', async () => {
      await sembrarTitulares(e.A.id, e.plan.id, 5, { claseIds: [lunes.id], mes: NOV });
      ctx.reloj.fijar(instanteEnLima('2026-12-28', '10:00'));

      expect(await libres(1, '07:00', '2027-01')).toBe(2);
    });
  });
});
