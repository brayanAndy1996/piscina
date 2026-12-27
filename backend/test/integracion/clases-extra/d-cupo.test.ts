// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { sembrarCobro } from '../../utilidades/cobros';
import { ponerCupo, retenerHoras } from '../../utilidades/cupos-por-hora';
import { agendarApi, cuerpoAgendar } from '../../utilidades/escenario-agenda';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { asignarRecuperacionApi, cuerpoRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import {
  abrirCajaPara,
  cotizarRenovacion,
  cuerpoCotizacionRenovacion,
  registrarRenovacion,
  seleccionDeDiciembre,
} from '../../utilidades/escenario-renovacion';
import {
  conRetencion,
  cuerpoInscripcion,
  llenarClase,
  type RespuestaApi,
  rutaPublica,
} from '../../utilidades/inscripciones';
import { crearPlanDePrueba, type PlanDePrueba } from '../../utilidades/planes-clases';
import { alumno as alumnoSinPagar, darPermiso } from '../asistencia-sin-pago/utilidades';
import { autorizar } from '../fuera-de-horario/ayudantes';
import {
  type AlumnoExtra,
  alumnoDeMarzo,
  cambiarExtras,
  codigoDe,
  enLima,
  type Escenario045,
  extrasVigentesDe,
  JUE25,
  LUN22,
  MAR23,
  MAR30,
  MARZO,
  MIE24,
  pedir,
  prepararEscenarioDe045,
  resumen,
  sesiones,
  sinLugar,
} from './utilidades';

// Criterio 8 (crítico, RN-11, D-43 punto 9): cada extra ocupa un lugar de esa hora ese día, desde que se asigna hasta que pasa, se quita o se cancela, también para las inscripciones, renovaciones, cambios de horario,
// recuperaciones, «otro horario» y permisos sin pago. Una hora cerrada es `SIN_CUPO`. Dos horas distintas del mismo alumno ocupan dos lugares.
// Criterio 9 (crítico): dos pedidos sobre el último lugar dan una sola entrada (la espera se comprueba en `pg_locks`, técnica del criterio 32 de la 038). «Otro horario» y el permiso sin pago entran con la clase empezada:
// si el último lugar lo tomó una extra, responden `SIN_CUPO` y `HORA_LLENA`. Dos pedidos de extras con las mismas horas en otro orden terminan los dos. Sin 500 ni `40P01`.

const AHORA = enLima(LUN22, '10:00');
const DIA_HORA = [{ fecha: JUE25, horaInicio: '18:00' }];

describe('el cupo de las clases extra (criterios 8 y 9)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;
  /** Un plan de una clase por semana (martes, jueves y sábado; 08:00 y 18:00): los alumnos de estas pruebas tienen su horario fuera de la hora que se disputa. */
  let plan: PlanDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045(ctx);
    plan = await crearPlanDePrueba(esc.e.A.id, {
      nombre: 'Una por semana de martes a sábado',
      veces_por_semana: 1,
      clases_por_mes: 4,
      precio: '40.00',
      dias_permitidos: [2, 4, 6],
      franjas_permitidas: ['08:00', '18:00'],
      niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookies = (instante: Date = AHORA) => sesiones(ctx, esc, instante);
  const nuevo = () => alumnoDeMarzo(esc, { claseIds: [esc.martes08.id], planId: plan.id });
  const llenar = (claseId: string, cantidad: number) =>
    llenarClase(A(), claseId, esc.e.plan.id, cantidad, { mes: MARZO, ahora: AHORA });
  const asignar = (a: AlumnoExtra, claseId: string, fecha: string, instante: Date = AHORA) =>
    cambiarExtras(ctx, cookies(instante).secretaria, a.alumnoId, { asignar: [pedir(claseId, fecha)] });

  describe('cada extra ocupa su lugar ese día (criterio 8)', () => {
    it('con 19 en la hora entra la extra (el lugar 20) y la siguiente responde SIN_CUPO', async () => {
      await llenar(esc.jueves18.id, 19);
      const uno = await nuevo();
      const otro = await nuevo();

      const primera = await asignar(uno, esc.jueves18.id, JUE25);
      const segunda = await asignar(otro, esc.jueves18.id, JUE25);

      expect(primera.status, primera.texto).toBe(201);
      expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
      expect(sinLugar(segunda)).toEqual(DIA_HORA);
      expect(await extrasVigentesDe(otro)).toEqual([]);
    });

    it('con la hora cerrada (sin cupo escrito), SIN_CUPO', async () => {
      const a = await nuevo();
      await ponerCupo(A(), '18:00', null);

      const respuesta = await asignar(a, esc.jueves18.id, JUE25);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
    });

    it('ocupa el lugar solo ese día: el martes 23 lleno no impide la del martes 30', async () => {
      await llenar(esc.e.martes.id, 19);
      const [uno, otro, tercero] = [await nuevo(), await nuevo(), await nuevo()];

      const el23 = await asignar(uno, esc.e.martes.id, MAR23);
      const el30 = await asignar(otro, esc.e.martes.id, MAR30);
      const otraVezEl23 = await asignar(tercero, esc.e.martes.id, MAR23);

      expect([el23.status, el30.status]).toEqual([201, 201]);
      expect(sinLugar(otraVezEl23)).toEqual([{ fecha: MAR23, horaInicio: '18:00' }]);
    });

    it('dos horas distintas del mismo alumno ocupan dos lugares', async () => {
      await llenar(esc.e.martes.id, 19);
      await llenar(esc.martes19.id, 19);
      const [uno, otro] = [await nuevo(), await nuevo()];
      const pedido = () => [pedir(esc.e.martes.id, MAR23), pedir(esc.martes19.id, MAR23)];
      const enviar = (a: AlumnoExtra) => cambiarExtras(ctx, cookies().secretaria, a.alumnoId, { asignar: pedido() });

      const primera = await enviar(uno);
      const segunda = await enviar(otro);

      expect(primera.status, primera.texto).toBe(201);
      expect(sinLugar(segunda)).toEqual([
        { fecha: MAR23, horaInicio: '18:00' },
        { fecha: MAR23, horaInicio: '19:00' },
      ]);
    });

    it('cuenta para un cambio de horario hasta que pasa: antes SIN_CUPO y, pasado el día 23, 200', async () => {
      await llenar(esc.e.martes.id, 19);
      const conExtra = await nuevo();
      const quiereMudarse = await nuevo();
      expect((await asignar(conExtra, esc.e.martes.id, MAR23)).status).toBe(201);
      const mudar = (instante: Date) =>
        cambiarHorario(ctx, cookies(instante).secretaria, quiereMudarse.matriculaId, [esc.e.martes.id]);

      const antes = await mudar(AHORA);
      const despues = await mudar(enLima(MIE24, '08:00'));

      expect(resumen(antes), antes.texto).toEqual([409, 'SIN_CUPO']);
      expect(despues.status, despues.texto).toBe(200);
    });

    it('«otro horario» responde SIN_CUPO si el último lugar lo tomó una extra', async () => {
      await llenar(esc.jueves18.id, 19);
      expect((await asignar(await nuevo(), esc.jueves18.id, JUE25)).status).toBe(201);
      const otro = await nuevo();

      const respuesta = await autorizar(ctx, cookies(enLima(JUE25, '18:10')).secretaria, otro, esc.jueves18.id);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
    });

    it('el permiso sin pago responde HORA_LLENA si el último lugar lo tomó una extra', async () => {
      // Pagó febrero con el horario de los jueves; en marzo no paga y tiene permiso.
      const sinPagar = await alumnoSinPagar(esc, { pagados: ['2027-02'], claseIds: [esc.jueves18.id] });
      await darPermiso(ctx, cookies().admin, sinPagar.alumnoId, 4);
      await llenar(esc.jueves18.id, 19);
      expect((await asignar(await nuevo(), esc.jueves18.id, JUE25)).status).toBe(201);

      const respuesta = await ctx.http.post(
        '/api/asistencias/manual',
        { alumnoId: sinPagar.alumnoId, claveIdempotencia: '8f0d2c1a-4a39-4c7b-9f1e-6d2b0c5a7e31' },
        { cookie: cookies(enLima(JUE25, '18:05')).secretaria },
      );

      expect(codigoDe(respuesta), respuesta.texto).toBe('HORA_LLENA');
    });
  });

  describe('el último lugar (criterio 9)', () => {
    interface Via {
      estadoSiGana: number;
      codigoSiPierde: string;
      preparar: () => Promise<() => Promise<RespuestaApi>>;
    }

    /** La ocupación del jueves 25/03 a las 18:00 (matrículas del mes, agendadas y extras de ese día, recuperaciones de cierre), como dueño. */
    async function ocupacion(): Promise<number> {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT (SELECT count(*) FROM matricula_horarios h JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
                  WHERE h.academia_id = $1::uuid AND h.dia_semana = 4 AND h.hora_inicio = '18:00' AND m.anio = 2027 AND m.mes = 3
                    AND (m.estado = 'VIGENTE' OR (m.estado = 'RESERVADA' AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > $2::timestamptz))))::int
              + (SELECT count(*) FROM recuperaciones_agendadas r JOIN clases c ON c.academia_id = r.academia_id AND c.id = r.clase_id
                  WHERE r.academia_id = $1::uuid AND r.estado = 'AGENDADA' AND r.fecha = DATE '2027-03-25' AND c.hora_inicio = '18:00')::int
              + (SELECT count(*) FROM recuperaciones_cierre rc JOIN matricula_horarios h ON h.academia_id = rc.academia_id
                   JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id AND m.anio = 2027 AND m.mes = 3 AND m.estado = 'VIGENTE'
                   JOIN clases c ON c.academia_id = rc.academia_id AND c.id = rc.clase_id AND c.dia_semana = h.dia_semana AND c.hora_inicio = h.hora_inicio AND c.nivel = h.nivel
                  WHERE rc.academia_id = $1::uuid AND rc.fecha = DATE '2027-03-25' AND rc.hora_inicio = '18:00')::int AS n`,
        [A(), AHORA],
        { academiaId: A() },
      );
      return (rows[0] as { n: number }).n;
    }

    const vias: Record<string, Via> = {
      extra: {
        estadoSiGana: 201,
        codigoSiPierde: 'SIN_CUPO',
        preparar: async () => {
          const a = await nuevo();
          return () => asignar(a, esc.jueves18.id, JUE25);
        },
      },
      inscripcion: {
        // En línea ya no se elige el mes en curso: la de marzo entra por recepción.
        estadoSiGana: 201,
        codigoSiPierde: 'SIN_CUPO',
        preparar: async () => {
          const cuerpo = await cuerpoInscripcion(esc.e, { plan, clases: [esc.jueves18], ahora: AHORA });
          return () =>
            ctx.http.enviar('POST', rutaPublica('academia-a', '/inscripcion'), {
              cuerpo,
              cookie: cookies().secretaria,
            });
        },
      },
      renovacionEfectivo: {
        estadoSiGana: 201,
        codigoSiPierde: 'SIN_CUPO',
        preparar: async () => {
          const cobro = await sembrarCobro({
            academiaId: A(),
            planId: plan.id,
            claseIds: [esc.martes08.id],
            desde: { anio: 2027, mes: 2 },
            meses: 1,
            conSolicitud: false,
            estado: 'FINALIZADA',
            estadoAlumno: 'ALUMNO_VENCIDO',
            precioPlan: '40.00',
            clasesTotales: 4,
          });
          const seleccion = { mes: '2027-03', planId: plan.id, claseIds: [esc.jueves18.id] };
          const cotizacion = await cotizarRenovacion(
            ctx,
            cookies().secretaria,
            cobro.alumnoId,
            cuerpoCotizacionRenovacion(seleccionDeDiciembre(esc, seleccion)),
          );
          expect(cotizacion.status, cotizacion.texto.slice(0, 300)).toBe(200);
          const total = (cotizacion.body as { cotizacion: { monto: string } }).cotizacion.monto;
          await abrirCajaPara(esc, AHORA);
          return async () =>
            (
              await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies().secretaria, cobro.alumnoId, {
                seleccion,
                total,
              })
            ).respuesta;
        },
      },
      horario: {
        estadoSiGana: 200,
        codigoSiPierde: 'SIN_CUPO',
        preparar: async () => {
          const a = await nuevo();
          return () => cambiarHorario(ctx, cookies().secretaria, a.matriculaId, [esc.jueves18.id]);
        },
      },
      agenda: {
        estadoSiGana: 201,
        codigoSiPierde: 'SIN_CUPO',
        preparar: async () => {
          const a = await sembrarAlumnoDeRecuperables(esc, { mes: { anio: 2027, mes: 2 } });
          const h = await sembrarHabilitacion(esc, {
            alumnoId: a.alumnoId,
            matriculaOrigenId: a.matriculaId,
            fechaLimite: '2027-03-31',
            autorizadoEn: enLima('2027-03-01', '10:00'),
          });
          return () => agendarApi(ctx, cookies().secretaria, h.id, cuerpoAgendar(esc.jueves18.id, JUE25));
        },
      },
      cierre: {
        estadoSiGana: 200,
        codigoSiPierde: 'SIN_CUPO',
        preparar: async () => {
          await alumnoDeMarzo(esc, { claseIds: [esc.miercoles10.id] });
          const cierre = await sembrarCierre(esc, { fecha: '2027-03-31', horaInicio: '10:00', horaFin: '11:00' });
          const cuerpo = cuerpoRecuperacion({ fecha: JUE25, horaInicio: '18:00' });
          return () => asignarRecuperacionApi(ctx, cookies().admin, cierre.id, esc.miercoles10.id, cuerpo);
        },
      },
      bajarCupo: {
        estadoSiGana: 200,
        codigoSiPierde: 'CUPO_MENOR_QUE_INSCRITOS',
        preparar: async () => {
          // Dos lugares y uno ocupado: queda el último, y bajar a 1 lo cierra.
          await ponerCupo(A(), '18:00', 2);
          await llenar(esc.jueves18.id, 1);
          return () =>
            ctx.http.enviar('PUT', '/api/configuracion/cupos-por-hora', {
              cuerpo: { cupos: [{ horaInicio: '18:00', cupo: 1 }] },
              cookie: cookies().admin,
            });
        },
      },
    };

    const PARES: readonly (readonly [string, string])[] = [
      ['extra', 'extra'],
      ['inscripcion', 'extra'],
      ['extra', 'renovacionEfectivo'],
      ['extra', 'horario'],
      ['agenda', 'extra'],
      ['extra', 'cierre'],
      ['bajarCupo', 'extra'],
      ['extra', 'bajarCupo'],
    ];

    it.each(PARES)('%s y %s sobre el último lugar: entra la primera y la otra no', async (p, s) => {
      const primera = vias[p] as Via;
      const segunda = vias[s] as Via;
      const conBajarCupo = p === 'bajarCupo' || s === 'bajarCupo';
      if (!conBajarCupo) await ponerCupo(A(), '18:00', 1);
      const enviar = [];
      // `bajarCupo` fija su propio cupo: se prepara primero para que la otra vía no lo pise.
      if (s === 'bajarCupo') {
        const ultima = await segunda.preparar();
        enviar.push(await primera.preparar(), ultima);
      } else {
        enviar.push(await primera.preparar(), await segunda.preparar());
      }
      ctx.reloj.fijar(AHORA);

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['18:00'], A()),
        enviar,
        enOrden: true,
        liberar: 'COMMIT',
      });

      const [gana, pierde] = resultados as [RespuestaApi, RespuestaApi];
      expect(todasEsperaron, `${gana.texto.slice(0, 200)} / ${pierde.texto.slice(0, 200)}`).toBe(true);
      expect(gana.status, gana.texto.slice(0, 300)).toBe(primera.estadoSiGana);
      expect(resumen(pierde), pierde.texto.slice(0, 300)).toEqual([409, segunda.codigoSiPierde]);
      expect(await ocupacion()).toBeLessThanOrEqual(conBajarCupo && p === 'extra' ? 2 : 1);
    });

    it('dos pedidos de extras con las mismas horas en otro orden terminan los dos, sin interbloqueo', async () => {
      const [uno, otro] = [await nuevo(), await nuevo()];
      const a18 = () => pedir(esc.jueves18.id, JUE25);
      const a19 = () => pedir(esc.martes19.id, MAR23);
      const cookie = cookies().secretaria;

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['18:00', '19:00'], A()),
        enviar: [
          () => cambiarExtras(ctx, cookie, uno.alumnoId, { asignar: [a18(), a19()] }),
          () => cambiarExtras(ctx, cookie, otro.alumnoId, { asignar: [a19(), a18()] }),
        ],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron).toBe(true);
      expect(resultados.map((r) => r.status)).toEqual([201, 201]);
    });
  });
});
