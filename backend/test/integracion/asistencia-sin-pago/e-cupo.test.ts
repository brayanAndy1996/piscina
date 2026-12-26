// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { retenerHoras, ponerCupo } from '../../utilidades/cupos-por-hora';
import { agendarApi, cuerpoAgendar, sembrarAgendada } from '../../utilidades/escenario-agenda';
import { cambiarMatricula, type EscenarioDeAsistencia, marcar, rechazoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import { enviarPublico } from '../../utilidades/escenario-mes-siguiente';
import { enLima } from '../../utilidades/caja';
import { conRetencion, cuerpoInscripcion, llenarClase, type RespuestaApi } from '../../utilidades/inscripciones';
import { sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { autorizar } from '../fuera-de-horario/ayudantes';
import { estadoYCodigo, ir, irConCaja, pagarEnEfectivo, prepararB, seleccion } from '../cuenta-pago/utilidades-b';
import {
  alumno,
  type AlumnoSinPagar,
  asistir,
  comprobarInvariante,
  darPermiso,
  ENERO,
  exigirRutasDe043b,
  FEBRERO,
  LUN_1,
  LUN_8,
  marcarEn,
  ocupacionR11,
  ponerEnVerificacion,
  sinPago,
  usadas,
} from './utilidades';

// Criterio 27 (crítico, RN-11, P-4, D-43 punto 9): su lugar ya no está apartado: antes de marcar se cuenta la hora. Con cupo 20 y 20 ese día, 409 `HORA_LLENA` (roja); con 19, pasa y ocupa un lugar ese día.
// Nunca se pasa del cupo, tampoco con dos personas sobre el último lugar.

describe('043b: el cupo de la asistencia sin pago (criterio 27)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoSinPagar;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutasDe043b(ctx.app);
    esc = await prepararB(ctx);
    ana = await alumno(esc);
    await permitir(ana);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const permitir = (a: AlumnoSinPagar, tope = 4) =>
    darPermiso(ctx, ir(ctx, esc, LUN_1, '10:00').secretaria, a.alumnoId, tope);
  const llenar = (cantidad: number, claseId = esc.e.lunes.id) =>
    llenarClase(A(), claseId, esc.e.plan.id, cantidad, { mes: { anio: 2027, mes: 2 }, ahora: enLima(LUN_1, '10:00') });
  const ocupados = async (hora = '18:05') => (await ocupacionR11(ctx, ir(ctx, esc, LUN_1, hora).admin)).ocupados;

  it('con 20 ocupados ese día, 409 HORA_LLENA (roja), sin escribir nada', async () => {
    await llenar(20);

    const detalles = rechazoDe(await marcarEn(ctx, esc, ana, LUN_1), 'HORA_LLENA', 'ROJA');

    expect(detalles.alumno.id).toBe(ana.alumnoId);
    expect(await usadas(ana)).toEqual([0]);
    expect(await sinPago(ana)).toEqual([]);
    expect(await ocupados()).toBe(20);
  });

  it('con 19, pasa y ocupa un lugar de esa hora ese día', async () => {
    await llenar(19);

    await asistir(ctx, esc, ana, LUN_1);

    expect(await ocupacionR11(ctx, ir(ctx, esc, LUN_1, '18:05').admin)).toEqual({ ocupados: 20, extras: 1 });
  });

  it('el lugar es solo de ese día: la semana siguiente la hora vuelve a contarse', async () => {
    await llenar(19);
    await asistir(ctx, esc, ana, LUN_1);

    expect(await ocupacionR11(ctx, ir(ctx, esc, LUN_8, '10:00').admin)).toEqual({ ocupados: 19, extras: 0 });
    await asistir(ctx, esc, ana, LUN_8);
  });

  it('las recuperaciones agendadas de ese día cuentan: con 19 y una agendada, HORA_LLENA', async () => {
    await llenar(19);
    const otro = await alumno(esc, { pagados: [ENERO] });
    const entrenador = await crearEntrenadorDePrueba(A());
    const clase = await crearClaseDePrueba(
      A(),
      entrenador.id,
      { nivel: 'AVANZADO', dia_semana: 1, hora_inicio: '18:00' },
      { cupo: 20 },
    );
    await cambiarMatricula(A(), otro.matriculaIds[0] as string, { estado: 'FINALIZADA' });
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: otro.alumnoId,
      matriculaOrigenId: otro.matriculaIds[0] as string,
      fechaLimite: '2027-02-28',
      autorizadoEn: enLima(LUN_1, '08:00'),
    });
    await sembrarAgendada(esc, {
      habilitacionId: habilitacion.id,
      alumnoId: otro.alumnoId,
      claseId: clase.id,
      fecha: LUN_1,
      agendadaEn: enLima(LUN_1, '09:00'),
    });

    rechazoDe(await marcarEn(ctx, esc, ana, LUN_1), 'HORA_LLENA', 'ROJA');
  });

  it('la asistencia sin pago cuenta para las demás vías: con 19 más ella, ese día ya no hay lugar para otro horario', async () => {
    await llenar(19);
    await asistir(ctx, esc, ana, LUN_1);
    const carla = await alumno(esc, { pagados: [ENERO, FEBRERO], claseIds: [esc.martes08.id] });
    const cookies = ir(ctx, esc, LUN_1, '18:10');

    const respuesta = await autorizar(ctx, cookies.secretaria, carla, esc.e.lunes.id);

    expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
  });

  it('si su matrícula de M en verificación ya ocupa esa hora, no pide otro lugar', async () => {
    const beto = await alumno(esc);
    await ponerEnVerificacion(esc, beto, { claseIds: [esc.e.lunes.id] });
    await permitir(beto);
    await llenar(19);
    expect(await ocupados()).toBe(20);

    await asistir(ctx, esc, beto, LUN_1);

    expect(await ocupados()).toBe(20);
  });

  it('en la misma hora cerrada (cupo vacío), HORA_LLENA', async () => {
    await ponerCupo(A(), '18:00', null);

    rechazoDe(await marcarEn(ctx, esc, ana, LUN_1), 'HORA_LLENA', 'ROJA');

    expect(await usadas(ana)).toEqual([0]);
  });

  it('un alumno cuenta una sola vez por fecha y hora aunque pague después', async () => {
    await llenar(18);
    await asistir(ctx, esc, ana, LUN_1);
    expect(await ocupados()).toBe(19);
    const cookies = await irConCaja(ctx, esc, LUN_1, '19:30');

    const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));

    expect(pago.status, pago.texto).toBe(201);
    expect(await ocupacionR11(ctx, ir(ctx, esc, LUN_1, '19:40').admin)).toEqual({ ocupados: 19, extras: 0 });
  });

  it('cinco alumnos con permiso y tres lugares, todos a la vez: entran exactamente tres', async () => {
    await llenar(17);
    const otros: AlumnoSinPagar[] = [];
    for (let i = 0; i < 4; i += 1) {
      const otro = await alumno(esc);
      await permitir(otro);
      otros.push(otro);
    }
    const cookies = ir(ctx, esc, LUN_1, '18:05');

    const respuestas = await Promise.all([ana, ...otros].map((a) => marcar(ctx, 'QR', cookies.secretaria, a)));

    sinErroresDelServidor(respuestas);
    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 201, 201, 409, 409]);
    for (const r of respuestas.filter((r) => r.status === 409)) expect(estadoYCodigo(r)).toEqual([409, 'HORA_LLENA']);
    expect(await ocupados()).toBe(20);
    await comprobarInvariante(A());
  });

  describe('dos personas sobre el último lugar, con la fila de la hora retenida', () => {
    interface Otra {
      nombre: string;
      estadoSiGana: number;
      preparar: () => Promise<() => Promise<RespuestaApi>>;
      codigoSiPierde: string;
    }

    const OTRAS: readonly Otra[] = [
      {
        nombre: 'otro permiso',
        estadoSiGana: 201,
        codigoSiPierde: 'HORA_LLENA',
        preparar: async () => {
          const beto = await alumno(esc);
          await permitir(beto);
          return () => marcar(ctx, 'MANUAL', ir(ctx, esc, LUN_1, '18:05').secretaria, beto);
        },
      },
      {
        nombre: 'una inscripción pública',
        estadoSiGana: 201,
        codigoSiPierde: 'SIN_CUPO',
        preparar: async () => {
          const cuerpo = await cuerpoInscripcion(esc.e, {
            ahora: enLima(LUN_1, '18:05'),
            sobre: { inscripcion: { mes: FEBRERO, meses: 1, montoMostrado: '120.00' } },
          });
          return () => enviarPublico(ctx, cuerpo);
        },
      },
      {
        nombre: 'una renovación en efectivo',
        estadoSiGana: 201,
        codigoSiPierde: 'SIN_CUPO',
        preparar: async () => {
          const beto = await alumno(esc);
          await irConCaja(ctx, esc, LUN_1, '18:05');
          return () =>
            pagarEnEfectivo(
              ctx,
              ir(ctx, esc, LUN_1, '18:05').secretaria,
              beto.alumnoId,
              seleccion(esc, { mes: FEBRERO }),
            );
        },
      },
      {
        nombre: 'una autorización en otro horario',
        estadoSiGana: 201,
        codigoSiPierde: 'SIN_CUPO',
        preparar: async () => {
          const carla = await alumno(esc, { pagados: [ENERO, FEBRERO], claseIds: [esc.martes08.id] });
          return () => autorizar(ctx, ir(ctx, esc, LUN_1, '18:05').secretaria, carla, esc.e.lunes.id);
        },
      },
    ];

    it.each(
      OTRAS.flatMap((otra) => [
        { otra, primero: 'el permiso' as const },
        { otra, primero: 'la otra' as const },
      ]),
    )('el permiso y $otra.nombre, llega primero $primero: entra una sola', async ({ otra, primero }) => {
      await llenar(19);
      const enviarOtra = await otra.preparar();
      const cookies = ir(ctx, esc, LUN_1, '18:05');
      const enviarPermiso = () => marcar(ctx, 'QR', cookies.secretaria, ana);
      const enviar = primero === 'el permiso' ? [enviarPermiso, enviarOtra] : [enviarOtra, enviarPermiso];

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['18:00'], A()),
        enviar,
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, 'las dos debían esperar la fila de la hora').toBe(true);
      sinErroresDelServidor(resultados);
      const [ganadora, perdedora] = resultados as [RespuestaApi, RespuestaApi];
      expect(ganadora.status, `${otra.nombre}: ${ganadora.texto}`).toBe(
        primero === 'el permiso' ? 201 : otra.estadoSiGana,
      );
      expect(estadoYCodigo(perdedora), `${otra.nombre}: ${perdedora.texto}`).toEqual([
        409,
        primero === 'el permiso' ? otra.codigoSiPierde : 'HORA_LLENA',
      ]);
      expect(await ocupados('18:10')).toBe(20);
      await comprobarInvariante(A());
    });

    it('agendar una recuperación ese día antes de la clase ocupa el lugar y el permiso recibe HORA_LLENA', async () => {
      await llenar(19);
      const beto = await alumno(esc);
      await cambiarMatricula(A(), beto.matriculaIds[0] as string, { estado: 'FINALIZADA' });
      const habilitacion = await sembrarHabilitacion(esc, {
        alumnoId: beto.alumnoId,
        matriculaOrigenId: beto.matriculaIds[0] as string,
        fechaLimite: '2027-02-28',
        autorizadoEn: enLima(LUN_1, '08:00'),
      });
      const cookies = ir(ctx, esc, LUN_1, '17:00');
      const agendada = await agendarApi(ctx, cookies.secretaria, habilitacion.id, cuerpoAgendar(esc.e.lunes.id, LUN_1));
      expect(agendada.status, agendada.texto).toBe(201);

      rechazoDe(await marcarEn(ctx, esc, ana, LUN_1), 'HORA_LLENA', 'ROJA');
    });
  });
});
