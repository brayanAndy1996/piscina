// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { crearAlumnoDeAsistencia, enLima, LUNES, marcar, resultadoDe } from '../../utilidades/escenario-asistencia';
import {
  camposConError,
  CLAVES_DE_LA_CLASE,
  claseDe,
  codigoDe,
  detallesDe,
  instantaneaCompleta,
  leerClasePorId,
  leerIngresosDeClases,
  leerPagosDeClases,
  sembrarClase,
  sembrarPagoDeClase,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_ASISTENCIA_PARTICULAR,
  asistenciaDe,
  CLAVES_DE_LA_ASISTENCIA_PARTICULAR,
  CLAVES_DEL_REGISTRO,
  cuerpoAsistenciaParticular,
  DIA_DE_LA_SESION,
  type Escenario016b,
  HORA_DE_LA_SESION,
  leerAsistenciaDeClase,
  leerAsistenciasDeClases,
  prepararEscenarioDe016b,
  registrarAsistenciaApi,
  sembrarClaseRealizada,
} from '../../utilidades/escenario-sesion-particular';

// Criterio 30 (crítico, 4.4, DR-9): `POST /api/clases-particulares/{id}/asistencia` con `{ claveIdempotencia, horaLlegada?, motivo? }` (estricto), `@Permiso('REGISTRAR_ASISTENCIA')`, inserta la asistencia (`tipo` `PARTICULAR`, `metodo` `MANUAL`, `clase_particular_id`, sin matrícula ni clase,
// `registrado_por` el actor, el estado de llegada con la tolerancia de la academia, D-11) y pasa la clase a `REALIZADA`, en una transacción (actor → alumno → clase → inserción). Responde 201 con `{ claseParticular, asistencia: { fecha, horaLlegada, estadoLlegada, registroPosterior } }`. Errores, en orden:
// 401 → 404 → la clave (la misma, 200 con lo mismo; de otra asistencia, 409 `CLAVE_YA_USADA`) → `REALIZADA`: 409 `ASISTENCIA_YA_REGISTRADA` → `AUTORIZADA`: 409 `CLASE_PARTICULAR_NO_PAGADA` → `CREADA` o `CANCELADA`: 409 `CLASE_PARTICULAR_NO_REGISTRABLE` con `detalles.estado` → la ventana (criterio 31, en
// `ventana.test.ts`). No exige mensualidad al día (RN-15 es del plan) ni pasa por el QR (en `no-descuenta.test.ts`). Los permisos, el aislamiento y el actor vigente, en `permisos.test.ts`.
// Lecturas estrictas elegidas: (1) la clase de las pruebas es la del martes 1/12/2026 de 19:00 a 20:00 y «ahora» es 19:05 (dentro de la ventana, puntual), así que el registro es el normal; (2) el cuerpo inválido (400) va antes que el recurso (404), como en el criterio 4; (3) la clave se mira antes que el estado: la misma clave
// de la asistencia de esta clase responde 200 aunque la clase ya esté `REALIZADA`, y la clave de otra asistencia (de otra clase particular o de una clase grupal) responde `CLAVE_YA_USADA` aunque la clase esté `REALIZADA` o `AUTORIZADA`; (4) el estado decide antes que la ventana: una `AUTORIZADA`, `CREADA` o `CANCELADA` de una fecha futura o pasada responde por
// su estado, y una `REALIZADA` de una fecha futura responde `ASISTENCIA_YA_REGISTRADA`; (5) un rechazo no escribe, no audita y no deja nada (instantánea de todas las tablas de A y de B y los archivos); (6) el pago, el ingreso de caja y la matrícula de quien tiene la clase no cambian con el registro; (7) el 200 de un reintento devuelve el mismo cuerpo
// que el 201 y no audita otra vez.

describe('registrar que la sesión se dio (criterio 30)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  /** 19:05 del martes 1/12/2026: dentro de la clase de 19:00 a 20:00 y puntual. */
  const DENTRO = enLima(DIA_DE_LA_SESION, '19:05:00.000');
  const pagada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase(esc, { estado: 'PAGADA', fecha: DIA_DE_LA_SESION, horaInicio: HORA_DE_LA_SESION, ...sobre });
  const cookies = () => sesionesEn(ctx, esc, DENTRO);
  const instantanea = () => instantaneaCompleta(ctx, esc);

  describe('lo que se registra', () => {
    it('durante la clase, con un clic: 201 con { claseParticular, asistencia }, la clase REALIZADA y la asistencia PARTICULAR MANUAL sin matrícula ni clase, de quien la registró', async () => {
      const clase = await pagada();
      const sesiones = cookies();
      const clave = randomUUID();
      const pagosAntes = await leerPagosDeClases(A());
      const ingresosAntes = await leerIngresosDeClases(A());

      const respuesta = await registrarAsistenciaApi(
        ctx,
        sesiones.secretaria,
        clase.id,
        cuerpoAsistenciaParticular({ claveIdempotencia: clave }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES_DEL_REGISTRO);
      expect(Object.keys(claseDe(respuesta)).sort()).toEqual(CLAVES_DE_LA_CLASE);
      expect(claseDe(respuesta)).toMatchObject({
        id: clase.id,
        estado: 'REALIZADA',
        fecha: DIA_DE_LA_SESION,
        horaInicio: HORA_DE_LA_SESION,
        horaFin: '20:00',
        precio: '50.00',
        ultimoPago: { estado: 'CONFIRMADO', monto: '50.00' },
        cancelacion: null,
      });
      expect(Object.keys(asistenciaDe(respuesta)).sort()).toEqual(CLAVES_DE_LA_ASISTENCIA_PARTICULAR);
      expect(asistenciaDe(respuesta)).toEqual({
        fecha: DIA_DE_LA_SESION,
        horaLlegada: '19:05',
        estadoLlegada: 'PUNTUAL',
        registroPosterior: false,
      });
      const [fila, ...otras] = await leerAsistenciaDeClase(A(), clase.id);
      expect(otras).toEqual([]);
      expect(fila).toMatchObject({
        alumno_id: clase.alumnoId,
        clase_particular_id: clase.id,
        matricula_id: null,
        clase_id: null,
        tipo: 'PARTICULAR',
        metodo: 'MANUAL',
        fecha: DIA_DE_LA_SESION,
        estado_llegada: 'PUNTUAL',
        registrado_por: esc.e.secretariaA.id,
        registro_posterior: false,
        motivo: null,
        clave_idempotencia: clave,
      });
      expect(fila?.llegada_en.getTime(), 'la llegada es «ahora»').toBe(DENTRO.getTime());
      expect(fila?.registrado_en.getTime()).toBe(DENTRO.getTime());
      expect(await leerClasePorId(A(), clase.id)).toMatchObject({
        estado: 'REALIZADA',
        alumno_id: clase.alumnoId,
        entrenador_id: clase.entrenadorId,
        fecha: DIA_DE_LA_SESION,
        hora_inicio: HORA_DE_LA_SESION,
        precio: '50.00',
      });
      expect(await leerPagosDeClases(A()), 'el pago de la clase no cambia').toEqual(pagosAntes);
      expect(await leerIngresosDeClases(A()), 'la caja no cambia').toEqual(ingresosAntes);
    });

    it.each([
      ['admin', 'adminA'],
      ['secretaria', 'secretariaA'],
      ['secretaria2', 'secretariaA2'],
    ] as const)('el rol %s registra: 201 y registrado_por es quien la registró', async (cookie, usuario) => {
      const clase = await pagada();

      const respuesta = await registrarAsistenciaApi(ctx, cookies()[cookie], clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerAsistenciaDeClase(A(), clase.id))[0]?.registrado_por).toBe(esc.e[usuario].id);
    });

    it('dos clases de la misma persona el mismo día: cada una se registra con su asistencia (201 las dos)', async () => {
      const una = await pagada({ horaInicio: '19:00' });
      const otra = await pagada({ alumnoId: una.alumnoId, horaInicio: '19:00', entrenadorId: esc.entrenadorA2.id });
      const sesiones = cookies();

      const primera = await registrarAsistenciaApi(ctx, sesiones.secretaria, una.id);
      const segunda = await registrarAsistenciaApi(ctx, sesiones.secretaria, otra.id);

      expect([primera.status, segunda.status]).toEqual([201, 201]);
      expect((await leerAsistenciasDeClases(A())).filter((a) => a.alumno_id === una.alumnoId)).toHaveLength(2);
    });
  });

  describe('la clave de idempotencia', () => {
    it('la misma clave para la misma clase: 200 con el mismo cuerpo que el 201, sin otra asistencia ni otra auditoría', async () => {
      const clase = await pagada();
      const sesiones = cookies();
      const cuerpo = cuerpoAsistenciaParticular();
      const primera = await registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id, cuerpo);
      const antes = await instantanea();

      const repetida = await registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id, cuerpo);

      expect(primera.status, primera.texto).toBe(201);
      expect(repetida.status, repetida.texto).toBe(200);
      expect(repetida.body).toEqual(primera.body);
      expect(await instantanea()).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_ASISTENCIA_PARTICULAR)).toHaveLength(1);
    });

    it('la misma clave más tarde (la clase ya REALIZADA y el reloj después de su fin) sigue respondiendo 200 y no 409 ASISTENCIA_YA_REGISTRADA', async () => {
      const clase = await pagada();
      const cuerpo = cuerpoAsistenciaParticular();
      const primera = await registrarAsistenciaApi(ctx, cookies().secretaria, clase.id, cuerpo);

      const tarde = sesionesEn(ctx, esc, enLima('2026-12-03', '09:00'));
      const repetida = await registrarAsistenciaApi(ctx, tarde.secretaria, clase.id, cuerpo);

      expect(repetida.status, repetida.texto).toBe(200);
      expect(repetida.body).toEqual(primera.body);
    });

    it('la clave de la asistencia de otra clase particular responde 409 CLAVE_YA_USADA y la clase no cambia', async () => {
      const una = await pagada();
      const otra = await pagada({ horaInicio: '19:00', entrenadorId: esc.entrenadorA2.id });
      const sesiones = cookies();
      const cuerpo = cuerpoAsistenciaParticular();
      await registrarAsistenciaApi(ctx, sesiones.secretaria, una.id, cuerpo);
      const antes = await instantanea();

      const respuesta = await registrarAsistenciaApi(ctx, sesiones.secretaria, otra.id, cuerpo);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect((await leerClasePorId(A(), otra.id)).estado).toBe('PAGADA');
      expect(await instantanea()).toBe(antes);
    });

    it('la clave de una asistencia de una clase grupal (la de otro marcado de la academia) responde 409 CLAVE_YA_USADA', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      const clave = randomUUID();
      const lunes = sesionesEn(ctx, esc, enLima(LUNES, '18:05'));
      resultadoDe(await marcar(ctx, 'MANUAL', lunes.secretaria, alumno, { claveIdempotencia: clave }), 201);
      const clase = await pagada();
      const sesiones = cookies();
      const antes = await instantanea();

      const respuesta = await registrarAsistenciaApi(
        ctx,
        sesiones.secretaria,
        clase.id,
        cuerpoAsistenciaParticular({ claveIdempotencia: clave }),
      );

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await instantanea()).toBe(antes);
    });

    it('la clave se mira antes que el estado: la de otra asistencia sobre una clase REALIZADA o AUTORIZADA responde CLAVE_YA_USADA, no el error del estado', async () => {
      const usada = randomUUID();
      const origen = await pagada();
      const sesiones = cookies();
      await registrarAsistenciaApi(
        ctx,
        sesiones.secretaria,
        origen.id,
        cuerpoAsistenciaParticular({ claveIdempotencia: usada }),
      );
      const realizada = await sembrarClaseRealizada(esc, { entrenadorId: esc.entrenadorA2.id });
      const autorizada = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '11:00' });

      for (const clase of [realizada, autorizada]) {
        const respuesta = await registrarAsistenciaApi(
          ctx,
          sesiones.secretaria,
          clase.id,
          cuerpoAsistenciaParticular({ claveIdempotencia: usada }),
        );

        expect([respuesta.status, codigoDe(respuesta)], `${clase.estado}: ${respuesta.texto}`).toEqual([
          409,
          'CLAVE_YA_USADA',
        ]);
      }
    });
  });

  describe('el orden de los errores: el estado de la clase decide antes que la ventana', () => {
    it('una clase REALIZADA responde 409 ASISTENCIA_YA_REGISTRADA con otra clave, también si su fecha es futura (la ventana no se mira), y no escribe', async () => {
      const futura = await sembrarClaseRealizada(esc, { fecha: '2027-01-20' });
      const deHoy = await sembrarClaseRealizada(esc, {
        fecha: DIA_DE_LA_SESION,
        horaInicio: HORA_DE_LA_SESION,
        entrenadorId: esc.entrenadorA2.id,
      });
      const sesiones = cookies();
      const antes = await instantanea();

      for (const clase of [futura, deHoy]) {
        const respuesta = await registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'ASISTENCIA_YA_REGISTRADA']);
      }

      expect(await instantanea()).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_ASISTENCIA_PARTICULAR)).toEqual([]);
    });

    it.each([
      ['con la fecha futura', '2027-01-20'],
      ['con una fecha pasada', '2026-11-20'],
    ])(
      'una clase AUTORIZADA %s responde 409 CLASE_PARTICULAR_NO_PAGADA (aunque tenga un Yape en verificación), sin escribir',
      async (_nombre, fecha) => {
        const sola = await sembrarClase(esc, { estado: 'AUTORIZADA', fecha });
        const enVerificacion = await sembrarClase(esc, { estado: 'AUTORIZADA', fecha, horaInicio: '15:00' });
        await sembrarPagoDeClase(esc, enVerificacion);
        const sesiones = cookies();
        const antes = await instantanea();

        for (const clase of [sola, enVerificacion]) {
          const respuesta = await registrarAsistenciaApi(ctx, sesiones.secretaria, clase.id);

          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLASE_PARTICULAR_NO_PAGADA']);
        }

        expect(await instantanea()).toBe(antes);
      },
    );

    it.each(['CREADA', 'CANCELADA'] as const)(
      'una clase %s responde 409 CLASE_PARTICULAR_NO_REGISTRABLE con detalles.estado, con la fecha futura o pasada, sin escribir',
      async (estado) => {
        const futura = await sembrarClase(esc, { estado, fecha: '2027-01-20' });
        const pasada = await sembrarClase(esc, { estado, fecha: '2026-11-20', horaInicio: '15:00' });
        const sesiones = cookies();
        const antes = await instantanea();

        for (const clase of [futura, pasada]) {
          const respuesta = await registrarAsistenciaApi(ctx, sesiones.admin, clase.id);

          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([
            409,
            'CLASE_PARTICULAR_NO_REGISTRABLE',
          ]);
          expect(detallesDe(respuesta)['estado']).toBe(estado);
        }

        expect(await instantanea()).toBe(antes);
      },
    );
  });

  describe('404, cuerpo inválido y lo que no se manda', () => {
    it('una clase de otra academia, una que no existe y un id que no es UUID responden el mismo 404 NO_ENCONTRADO con el mismo cuerpo, sin escribir', async () => {
      const deB = await sembrarClase(esc, { academia: 'B', estado: 'PAGADA', fecha: DIA_DE_LA_SESION });
      const sesiones = cookies();
      const antes = await instantanea();

      const respuestas = [
        await registrarAsistenciaApi(ctx, sesiones.secretaria, deB.id),
        await registrarAsistenciaApi(ctx, sesiones.secretaria, randomUUID()),
        await registrarAsistenciaApi(ctx, sesiones.secretaria, 'no-es-un-uuid'),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
        expect(respuesta.texto).toBe(respuestas[0]?.texto);
      }
      expect(await instantanea()).toBe(antes);
    });

    it.each([
      ['sin la clave', { claveIdempotencia: undefined }],
      ['con una clave que no es UUID', { claveIdempotencia: 'no-es-un-uuid' }],
      ['con la hora de llegada mal escrita', { horaLlegada: '25:00' }],
      ['con la hora de llegada con segundos', { horaLlegada: '19:05:30' }],
      ['con un motivo que no es texto', { motivo: 12 }],
      ['con un campo de más (alumnoId)', { alumnoId: randomUUID() }],
      ['con un campo de más (precio)', { precio: '1' }],
      ['con un campo de más (estado)', { estado: 'REALIZADA' }],
      ['con un campo de más (academiaId)', { academiaId: randomUUID() }],
    ])('un cuerpo %s responde 400 SOLICITUD_INVALIDA y no escribe', async (_nombre, sobre) => {
      const clase = await pagada();
      const sesiones = cookies();
      const antes = await instantanea();

      const respuesta = await registrarAsistenciaApi(
        ctx,
        sesiones.secretaria,
        clase.id,
        cuerpoAsistenciaParticular(sobre),
      );

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta).length).toBeGreaterThan(0);
      expect(await instantanea()).toBe(antes);
    });

    it('un cuerpo inválido sobre una clase que no existe responde 400, no 404 (el cuerpo va antes que el recurso)', async () => {
      const respuesta = await registrarAsistenciaApi(ctx, cookies().secretaria, randomUUID(), {
        claveIdempotencia: 'x',
      });

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    });

    it('un cuerpo que no es un objeto (una lista o texto) responde 400 SOLICITUD_INVALIDA', async () => {
      const clase = await pagada();

      for (const cuerpo of [[], 'texto', 12, null]) {
        const respuesta = await registrarAsistenciaApi(ctx, cookies().secretaria, clase.id, cuerpo);

        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
    });
  });
});
