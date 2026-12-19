// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 15 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): en las dos pruebas del cobro y la renovación a la vez, la segunda secretaria (la que renueva) abre su caja del mismo día. Lo demás no cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  asistenciasDe,
  clasesUsadasDe,
  crearAlumnoDeAsistencia,
  en,
  marcar,
  rechazoDe,
  resultadoDe,
  type Via,
} from '../../utilidades/escenario-asistencia';
import {
  anularCierreApi,
  cierreDe,
  codigoDe,
  crearAlumnoDeDiciembre,
  cuerpoCierre,
  cuerpoCierreTodoElDia,
  detalleCierreApi,
  detalleDe,
  detallesDe,
  type Escenario017,
  filaBloqueada,
  leerCierres,
  LUNES_30,
  LUNES_7_DIC,
  observarMientrasEspera,
  prepararEscenarioDe017,
  registrarCierreApi,
  respuestaAntesDe,
  retenerConsultivoConCierre,
  retenerConsultivoDeCierres,
  sembrarCierre,
  MARTES_8_DIC,
} from '../../utilidades/escenario-cierres';
import {
  autorizarClaseApi,
  cobrarEnEfectivoApi,
  crearClaseApi,
  cruce,
  cuerpoAlta,
  cuerpoCobroDeClase,
  cuerpoReprogramacion,
  editarClaseApi,
  FECHA_CLASE,
  leerClases,
  reprogramarClaseApi,
  sembrarClase,
  sembrarPersona,
  sinErroresDelServidor,
} from '../../utilidades/escenario-clases-particulares';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  INSTANTES,
  registrarRenovacion,
  retenerAlumno,
} from '../../utilidades/escenario-renovacion';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { abrirRetenedor } from '../../utilidades/planes-clases';

// Criterio 16 (crítico, DT-4, DT-16): el orden general queda `usuarios` → consultivo de cierres → `alumnos` → `solicitudes_inscripcion` → `matriculas` → `clases_particulares` → `pagos` → `clases` → `descuentos` → la caja. El registro y la anulación toman el consultivo exclusivo y ninguna fila después; el marcado, el registro posterior, la tarea de faltas (después de su `pg_try_advisory_xact_lock`) y las escrituras de
// particulares del criterio 17 toman el compartido después de `bloquearActorVigente` y antes de cualquier otra fila; «ahora» se sigue leyendo al final. Pruebas deterministas (espera comprobada con `pg_blocking_pids`), sin `40P01` ni 500: un cierre y un marcado de esa clase con `RELOJ` en el borde; un cierre y la tarea de faltas; un cierre y un registro posterior; dos cierres que se cruzan, a la vez; un cierre y el alta de una particular en esa franja;
// un cierre a la vez que un cobro y una renovación del mismo alumno (sin esperas entre ellos).
// Lecturas estrictas elegidas: (1) el bloqueo consultivo es el del plan (`pg_advisory_xact_lock[_shared](hashtextextended('cierres:' || academia, 0))`): la prueba lo retiene en una transacción propia y las operaciones quedan esperando; (2) lo que lee una operación que esperaba el bloqueo es lo que la transacción retenedora confirmó (la retenedora inserta un cierre sin confirmar y lo confirma al soltar); (3) con el reloj fijo, el borde
// del criterio es «ahora» igual al inicio del cierre (el cierre responde `PASADO` y el marcado registra) y la prueba acepta cualquiera de los dos resultados válidos de la spec, nunca una asistencia en una ocurrencia cerrada; (4) el orden de llegada a la cola de bloqueos decide quién gana (cada petición se envía cuando la anterior ya quedó esperando): la que pide el exclusivo primero gana; (5) la tarea de faltas se llama con su «ahora»
// explícito (el reloj de la API es otro), como en la 009; (6) «sin esperas entre ellos» se prueba con el consultivo exclusivo retenido (cobro y renovación no esperan) y con la fila del alumno retenida (el cierre no espera).

const ZONA_ORIGINAL = process.env['TZ'];
const INICIO = '2026-12-08T00:00:00.000Z';
const A_LAS_20_30 = '2026-12-08T01:30:00.000Z';
const FIN_DE_LAS_20 = '2026-12-01T01:00:00.000Z';

describe('los cierres a la vez con el marcado, las faltas, las particulares y los cobros (criterio 16)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const alumnoDe19 = () => crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id] });
  const sesiones = (instante: string) => en(ctx, esc, new Date(instante));
  const exclusivo = () => retenerConsultivoDeCierres(A(), 'EXCLUSIVO');

  describe('el marcado, el registro posterior y la tarea de faltas leen los cierres después de tomar el compartido', () => {
    it.each<Via>(['QR', 'MANUAL'])(
      'el marcado por %s que espera al cierre que se está registrando lo ve: CLASE_CERRADA, sin asistencia; mientras espera tiene la fila del actor y no las del alumno, la matrícula ni la clase',
      async (via) => {
        const alumno = await alumnoDe19();
        const cookie = sesiones(INICIO).secretaria;

        const respuesta = await observarMientrasEspera({
          academiaId: A(),
          retener: retenerConsultivoConCierre(esc, 'EXCLUSIVO'),
          enviar: () => marcar(ctx, via, cookie, alumno),
          durante: async () => {
            expect(await filaBloqueada(A(), 'usuarios', esc.e.secretariaA.id), 'la fila del actor').toBe(true);
            expect(await filaBloqueada(A(), 'alumnos', alumno.alumnoId), 'la fila del alumno').toBe(false);
            expect(await filaBloqueada(A(), 'matriculas', alumno.matriculaId), 'la fila de la matrícula').toBe(false);
            expect(await filaBloqueada(A(), 'clases', esc.lunes19.id), 'la fila de la clase').toBe(false);
          },
        });

        rechazoDe(respuesta, 'CLASE_CERRADA', 'AMARILLA');
        expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(0);
      },
    );

    it('sin ningún cierre pendiente, el marcado que esperó al exclusivo termina 201 al soltarlo (control)', async () => {
      const alumno = await alumnoDe19();
      const cookie = sesiones(INICIO).secretaria;

      const respuesta = await observarMientrasEspera({
        academiaId: A(),
        retener: exclusivo(),
        enviar: () => marcar(ctx, 'QR', cookie, alumno),
      });

      expect(resultadoDe(respuesta, 201).asistencia.fecha).toBe(LUNES_7_DIC);
    });

    it('el registro posterior que espera al cierre que se está registrando lo ve: CLASE_CERRADA, sin escribir', async () => {
      const alumno = await alumnoDe19();
      const cookie = sesiones(A_LAS_20_30).secretaria;

      const respuesta = await observarMientrasEspera({
        academiaId: A(),
        retener: retenerConsultivoConCierre(esc, 'EXCLUSIVO'),
        enviar: () => registrarPosterior(ctx, cookie, alumno.alumnoId, LUNES_7_DIC, '19:10'),
        durante: async () => {
          expect(await filaBloqueada(A(), 'alumnos', alumno.alumnoId), 'la fila del alumno').toBe(false);
          expect(await filaBloqueada(A(), 'matriculas', alumno.matriculaId), 'la fila de la matrícula').toBe(false);
        },
      });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'CLASE_CERRADA']);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
    });

    it('la tarea de faltas que espera al cierre que se está registrando lo ve: no registra la falta de la clase cerrada', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.lunes19.id] });

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerConsultivoConCierre(esc, 'EXCLUSIVO', { fecha: LUNES_30 }),
        enviar: [() => ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20))],
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, 'la tarea debía quedar esperando el consultivo').toBe(true);
      expect(resultados).toHaveLength(1);
      expect(await inasistenciasDe(A(), alumno.alumnoId)).toEqual([]);
    });

    it('sin el cierre, la tarea de faltas que esperó al exclusivo sí registra la falta al soltarlo (control)', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.lunes19.id] });

      const { todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: exclusivo(),
        enviar: [() => ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20))],
        liberar: 'COMMIT',
      });

      expect(todasEsperaron).toBe(true);
      expect(await inasistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('dos marcados de dos alumnos no se esperan entre sí: con el compartido retenido, los dos responden 201 sin esperar', async () => {
      const uno = await alumnoDe19();
      const otro = await alumnoDe19();
      const cookie = sesiones(INICIO).secretaria;
      const retenedor = await abrirRetenedor(A());
      try {
        await retenerConsultivoDeCierres(A(), 'COMPARTIDO')(retenedor);

        const respuestas = await respuestaAntesDe(
          Promise.all([marcar(ctx, 'QR', cookie, uno), marcar(ctx, 'MANUAL', cookie, otro)]),
          20_000,
          'los marcados esperaron un bloqueo compartido: no deben esperarse entre sí',
        );

        expect(
          respuestas.map((r) => r.status),
          respuestas.map((r) => r.texto.slice(0, 200)).join(' | '),
        ).toEqual([201, 201]);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });

  describe('registrar y anular un cierre', () => {
    it('registrar espera a un compartido retenido (un marcado en curso) y, al soltarlo, responde 201', async () => {
      const respuesta = await observarMientrasEspera({
        academiaId: A(),
        retener: retenerConsultivoDeCierres(A(), 'COMPARTIDO'),
        enviar: () => registrarCierreApi(ctx, esc.cookies.admin, cuerpoCierre()),
        durante: async () => {
          expect(await filaBloqueada(A(), 'usuarios', esc.e.adminA.id), 'la fila del actor').toBe(true);
        },
      });

      expect(cierreDe(respuesta, 201).estado).toBe('VIGENTE');
      expect(await leerCierres(A())).toHaveLength(1);
    });

    it('anular espera a un compartido retenido y, al soltarlo, responde 200', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_30 });

      const respuesta = await observarMientrasEspera({
        academiaId: A(),
        retener: retenerConsultivoDeCierres(A(), 'COMPARTIDO'),
        enviar: () => anularCierreApi(ctx, esc.cookies.admin, cierre.id),
      });

      expect(cierreDe(respuesta, 200).estado).toBe('ANULADO');
    });

    it('registrar y anular no toman ninguna fila después del consultivo: con las filas del alumno, su matrícula, la clase y una particular retenidas, responden sin esperar', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      const particular = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      const porAnular = await sembrarCierre(esc, { fecha: LUNES_30, horaInicio: '08:00', horaFin: '09:00' });
      const retenedor = await abrirRetenedor(A());
      try {
        await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          alumno.alumnoId,
        ]);
        await retenedor.consultar(
          'SELECT id FROM matriculas WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY id FOR UPDATE',
          [A(), alumno.alumnoId],
        );
        await retenedor.consultar('SELECT id FROM clases WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          esc.e.lunes.id,
        ]);
        await retenedor.consultar(
          'SELECT id FROM clases_particulares WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE',
          [A(), particular.id],
        );

        const registrado = await respuestaAntesDe(
          registrarCierreApi(
            ctx,
            esc.cookies.admin,
            cuerpoCierre({ fecha: LUNES_30, horaInicio: '18:00', horaFin: '19:00' }),
          ),
          20_000,
          'registrar esperó una fila retenida: no debe tomar ninguna después del consultivo',
        );
        const anulado = await respuestaAntesDe(
          anularCierreApi(ctx, esc.cookies.admin, porAnular.id),
          20_000,
          'anular esperó una fila retenida: no debe tomar ninguna después del consultivo',
        );

        expect(cierreDe(registrado, 201).estado).toBe('VIGENTE');
        expect(cierreDe(anulado, 200).estado).toBe('ANULADO');
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });

  describe('dos cierres que se cruzan, a la vez', () => {
    it.each([
      ['el de 10:00 a 12:00 llega primero', true],
      ['el de 11:00 a 13:00 llega primero', false],
    ])(
      '%s: uno 201 y el otro 409 CIERRE_SUPERPUESTO con el que ganó; queda uno solo',
      async (_nombre, primeroElTemprano) => {
        const temprano = cuerpoCierre({ fecha: LUNES_30, horaInicio: '10:00', horaFin: '12:00' });
        const tarde = cuerpoCierre({ fecha: LUNES_30, horaInicio: '11:00', horaFin: '13:00' });
        const pedidos = primeroElTemprano ? [temprano, tarde] : [tarde, temprano];

        const resultados = await cruce(
          A(),
          exclusivo(),
          pedidos.map((cuerpo) => () => registrarCierreApi(ctx, esc.cookies.admin, cuerpo)),
        );

        expect(
          resultados.map((r) => r.status),
          resultados.map((r) => r.texto.slice(0, 200)).join(' | '),
        ).toEqual([201, 409]);
        expect(codigoDe(resultados[1] as RespuestaApi)).toBe('CIERRE_SUPERPUESTO');
        const ganador = cierreDe(resultados[0] as RespuestaApi, 201);
        expect(detallesDe(resultados[1] as RespuestaApi)['cierre']).toMatchObject({ id: ganador.id, fecha: LUNES_30 });
        expect(await leerCierres(A())).toHaveLength(1);
      },
    );

    it('dos cierres que no se cruzan, a la vez: los dos 201', async () => {
      const resultados = await cruce(A(), exclusivo(), [
        () =>
          registrarCierreApi(
            ctx,
            esc.cookies.admin,
            cuerpoCierre({ fecha: LUNES_30, horaInicio: '08:00', horaFin: '10:00' }),
          ),
        () =>
          registrarCierreApi(
            ctx,
            esc.cookies.admin2,
            cuerpoCierre({ fecha: LUNES_30, horaInicio: '10:00', horaFin: '12:00' }),
          ),
      ]);

      expect(resultados.map((r) => r.status)).toEqual([201, 201]);
      expect(await leerCierres(A())).toHaveLength(2);
    });

    it('el mismo pedido dos veces a la vez (doble clic): 201 y 200 con el mismo cierre, y una sola fila', async () => {
      const cuerpo = cuerpoCierre({ fecha: LUNES_30 });

      const resultados = await cruce(A(), exclusivo(), [
        () => registrarCierreApi(ctx, esc.cookies.admin, cuerpo),
        () => registrarCierreApi(ctx, esc.cookies.admin, { ...cuerpo }),
      ]);

      expect(
        resultados.map((r) => r.status),
        resultados.map((r) => r.texto.slice(0, 200)).join(' | '),
      ).toEqual([201, 200]);
      expect(cierreDe(resultados[1] as RespuestaApi, 200).id).toBe(cierreDe(resultados[0] as RespuestaApi, 201).id);
      expect(await leerCierres(A())).toHaveLength(1);
    });
  });

  describe('un cierre y el marcado de esa clase con el reloj en el borde', () => {
    it.each([
      ['el cierre llega primero', true],
      ['el marcado llega primero', false],
    ])(
      '%s: o el cierre 201 y el marcado CLASE_CERRADA, o el marcado 201 y el cierre PASADO; nunca una asistencia en una ocurrencia cerrada',
      async (_nombre, cierrePrimero) => {
        const alumno = await alumnoDe19();
        const sesion = sesiones(INICIO);
        const cerrar = () =>
          registrarCierreApi(
            ctx,
            sesion.admin,
            cuerpoCierre({ fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' }),
          );
        const marcarYa = () => marcar(ctx, 'QR', sesion.secretaria, alumno);

        const resultados = await cruce(A(), exclusivo(), cierrePrimero ? [cerrar, marcarYa] : [marcarYa, cerrar]);

        const cierre = resultados[cierrePrimero ? 0 : 1] as RespuestaApi;
        const marcado = resultados[cierrePrimero ? 1 : 0] as RespuestaApi;
        const asistencias = await asistenciasDe(A(), alumno.alumnoId);
        const cierres = await leerCierres(A());
        if (cierre.status === 201) {
          expect(codigoDe(marcado), marcado.texto.slice(0, 300)).toBe('CLASE_CERRADA');
          expect(asistencias, 'nunca una asistencia en una ocurrencia cerrada').toEqual([]);
          expect(cierres).toHaveLength(1);
        } else {
          expect([cierre.status, codigoDe(cierre), detallesDe(cierre)['motivo']], cierre.texto.slice(0, 300)).toEqual([
            409,
            'CIERRE_NO_PERMITIDO',
            'PASADO',
          ]);
          expect(resultadoDe(marcado, 201).asistencia.fecha).toBe(LUNES_7_DIC);
          expect(asistencias).toHaveLength(1);
          expect(cierres).toEqual([]);
        }
      },
    );
  });

  describe('un cierre y la tarea de faltas sobre la misma ocurrencia', () => {
    it('el cierre llega primero a la cola: el cierre 201 y la tarea no registra la falta de la clase cerrada', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.lunes19.id] });
      const admin = sesiones('2026-11-27T17:00:00.000Z').admin;

      const { resultados, todasEsperaron } = await conRetencion<RespuestaApi | undefined>({
        academiaId: A(),
        retener: exclusivo(),
        enviar: [
          () =>
            registrarCierreApi(ctx, admin, cuerpoCierre({ fecha: LUNES_30, horaInicio: '19:00', horaFin: '20:00' })),
          async () => {
            await ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20));
            return undefined;
          },
        ],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, 'las dos debían quedar esperando el consultivo').toBe(true);
      sinErroresDelServidor([resultados[0] as RespuestaApi]);
      expect(cierreDe(resultados[0] as RespuestaApi, 201).estado).toBe('VIGENTE');
      expect(await inasistenciasDe(A(), alumno.alumnoId)).toEqual([]);
    });
  });

  describe('un cierre y un registro posterior', () => {
    it.each([
      ['el cierre llega primero', true],
      ['el registro posterior llega primero', false],
    ])(
      '%s: el cierre de otro día y el registro de la clase ya terminada son independientes (201 y 201, sin interbloqueo)',
      async (_nombre, cierrePrimero) => {
        const alumno = await alumnoDe19();
        const sesion = sesiones(A_LAS_20_30);
        const cerrar = () => registrarCierreApi(ctx, sesion.admin, cuerpoCierreTodoElDia(MARTES_8_DIC));
        const posterior = () => registrarPosterior(ctx, sesion.secretaria, alumno.alumnoId, LUNES_7_DIC, '19:10');

        const resultados = await cruce(A(), exclusivo(), cierrePrimero ? [cerrar, posterior] : [posterior, cerrar]);

        expect(
          resultados.map((r) => r.status),
          resultados.map((r) => r.texto.slice(0, 200)).join(' | '),
        ).toEqual([201, 201]);
        expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
        expect(await leerCierres(A())).toHaveLength(1);
      },
    );
  });

  describe('un cierre y el alta de una particular en esa franja', () => {
    const cierreDeLaFranja = () => cuerpoCierre({ fecha: FECHA_CLASE, horaInicio: '10:00', horaFin: '11:00' });

    it('el cierre llega primero: el cierre 201 y la particular 409 HORARIO_CERRADO con ese cierre; no nace la clase', async () => {
      const persona = await sembrarPersona(A());

      const resultados = await cruce(A(), exclusivo(), [
        () => registrarCierreApi(ctx, esc.cookies.admin2, cierreDeLaFranja()),
        () => crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, esc.e.entrenadorA.id)),
      ]);

      const cierre = cierreDe(resultados[0] as RespuestaApi, 201);
      const alta = resultados[1] as RespuestaApi;
      expect([alta.status, codigoDe(alta)], alta.texto.slice(0, 300)).toEqual([409, 'HORARIO_CERRADO']);
      expect(detallesDe(alta)['cierre']).toMatchObject({ id: cierre.id });
      expect(await leerClases(A())).toEqual([]);
    });

    it('la particular llega primero: la particular 201 y el cierre 201 con ella entre las afectadas', async () => {
      const persona = await sembrarPersona(A());

      const resultados = await cruce(A(), exclusivo(), [
        () => crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, esc.e.entrenadorA.id)),
        () => registrarCierreApi(ctx, esc.cookies.admin2, cierreDeLaFranja()),
      ]);

      const alta = resultados[0] as RespuestaApi;
      const cierre = cierreDe(resultados[1] as RespuestaApi, 201);
      expect(alta.status, alta.texto.slice(0, 300)).toBe(201);
      const creada = (alta.body?.['claseParticular'] as { id: string }).id;
      const detalle = detalleDe(await detalleCierreApi(ctx, esc.cookies.admin, cierre.id));
      expect(detalle.clasesParticulares.map((clase) => clase['id'])).toEqual([creada]);
    });

    it.each(['editar', 'autorizar', 'reprogramar'] as const)(
      '%s que espera al cierre que se está registrando lo ve: 409 HORARIO_CERRADO, sin escribir',
      async (operacion) => {
        const clase = await sembrarClase(esc, {
          estado: operacion === 'reprogramar' ? 'AUTORIZADA' : 'CREADA',
          horaInicio: operacion === 'autorizar' ? '10:00' : '14:00',
        });
        const peticion = () =>
          operacion === 'editar'
            ? editarClaseApi(ctx, esc.cookies.admin, clase.id, { horaInicio: '10:00' })
            : operacion === 'autorizar'
              ? autorizarClaseApi(ctx, esc.cookies.admin, clase.id)
              : reprogramarClaseApi(
                  ctx,
                  esc.cookies.admin,
                  clase.id,
                  cuerpoReprogramacion(esc.e.entrenadorA.id, { horaInicio: '10:30' }),
                );

        const respuesta = await observarMientrasEspera({
          academiaId: A(),
          retener: retenerConsultivoConCierre(esc, 'EXCLUSIVO', {
            fecha: FECHA_CLASE,
            horaInicio: '10:00',
            horaFin: '11:00',
          }),
          enviar: peticion,
          durante: async () => {
            expect(await filaBloqueada(A(), 'clases_particulares', clase.id), 'la fila de la clase').toBe(false);
          },
        });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          409,
          'HORARIO_CERRADO',
        ]);
      },
    );

    it('el alta que espera al exclusivo no tiene todavía la fila de la persona (alumnos viene después del consultivo)', async () => {
      const persona = await sembrarPersona(A());

      const respuesta = await observarMientrasEspera({
        academiaId: A(),
        retener: exclusivo(),
        enviar: () =>
          crearClaseApi(ctx, esc.cookies.admin, cuerpoAlta(persona.id, esc.e.entrenadorA.id, { horaInicio: '14:00' })),
        durante: async () => {
          expect(await filaBloqueada(A(), 'alumnos', persona.id), 'la fila de la persona').toBe(false);
        },
      });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    });
  });

  describe('un cierre a la vez que un cobro y una renovación del mismo alumno (sin esperas entre ellos)', () => {
    async function prepararAlumnoYCaja() {
      const sesion = sesiones(INSTANTES.jueves26.toISOString());
      await abrirCajaPara(esc, INSTANTES.jueves26);
      // Cada persona cobra con su caja (030): la secretaria que renueva abre la suya, del mismo día.
      await crearCajaDePrueba(esc.e.A.id, esc.e.secretariaA2.id, { fecha: '2026-11-26', monto_inicial: '100.00' });
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const particular = await sembrarClase(esc, {
        alumnoId: alumno.alumnoId,
        estado: 'AUTORIZADA',
        fecha: '2026-12-15',
        horaInicio: '14:00',
      });
      return { sesion, alumno, particular };
    }

    it('con el consultivo de cierres retenido, el cobro de la particular y la renovación del alumno responden 201 sin esperar', async () => {
      const { sesion, alumno, particular } = await prepararAlumnoYCaja();
      const retenedor = await abrirRetenedor(A());
      try {
        await exclusivo()(retenedor);

        const [cobro, renovacion] = await respuestaAntesDe(
          Promise.all([
            cobrarEnEfectivoApi(ctx, sesion.secretaria, particular.id, cuerpoCobroDeClase('50')),
            registrarRenovacion(ctx, esc, 'EFECTIVO', sesion.secretaria2, alumno.alumnoId).then((r) => r.respuesta),
          ]),
          20_000,
          'el cobro o la renovación esperaron el consultivo de cierres: no lo toman',
        );

        expect(
          [cobro.status, renovacion.status],
          `${cobro.texto.slice(0, 200)} | ${renovacion.texto.slice(0, 200)}`,
        ).toEqual([201, 201]);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });

    it('con la fila del alumno retenida, la renovación espera y el cierre responde 201 sin esperarla; al soltar, la renovación y el cobro terminan 201', async () => {
      const { sesion, alumno, particular } = await prepararAlumnoYCaja();
      const retenedor = await abrirRetenedor(A());
      try {
        await retenerAlumno(A(), alumno.alumnoId)(retenedor);
        const renovando = registrarRenovacion(ctx, esc, 'EFECTIVO', sesion.secretaria2, alumno.alumnoId).then(
          (r) => r.respuesta,
        );
        renovando.catch(() => undefined);
        let renovacionTermino = false;
        void renovando.finally(() => {
          renovacionTermino = true;
        });
        const cobrando = cobrarEnEfectivoApi(ctx, sesion.secretaria, particular.id, cuerpoCobroDeClase('50'));
        cobrando.catch(() => undefined);
        await esperarAlgunaEspera(retenedor);

        const cierre = await respuestaAntesDe(
          registrarCierreApi(ctx, sesion.admin, cuerpoCierreTodoElDia('2026-12-21')),
          20_000,
          'el cierre esperó una fila del alumno: no debe tomarla',
        );
        expect(renovacionTermino, 'la renovación seguía esperando la fila del alumno').toBe(false);
        await retenedor.liberar('COMMIT');

        const [renovacion, cobro] = await Promise.all([renovando, cobrando]);
        expect(cierreDe(cierre, 201).fecha).toBe('2026-12-21');
        expect(
          [renovacion.status, cobro.status],
          `${renovacion.texto.slice(0, 200)} | ${cobro.texto.slice(0, 200)}`,
        ).toEqual([201, 201]);
        sinErroresDelServidor([cierre, renovacion, cobro]);
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });
});

/** Espera, con consultas al vigía (sin esperas fijas), a que al menos una sesión espere lo que retiene la prueba. */
async function esperarAlgunaEspera(retenedor: Awaited<ReturnType<typeof abrirRetenedor>>): Promise<void> {
  const limite = Date.now() + 20_000;
  while ((await retenedor.sesionesEsperando()) < 1) {
    if (Date.now() > limite) throw new Error('Ninguna petición quedó esperando lo que retuvo la prueba.');
    await new Promise((resolver) => setTimeout(resolver, 5));
  }
}
