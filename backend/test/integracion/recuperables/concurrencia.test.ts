// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarCierre, estadoDeLaMatricula } from '../../utilidades/escenario-cierre';
import { cruce as cruceSimple, sesionesEn } from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_RECUPERABLES_ANULADAS,
  ACCION_RECUPERABLES_HABILITADAS,
  AHORA_018,
  anularHabilitacionApi,
  type AlumnoDeRecuperables,
  codigoDe,
  cuerpoAnulacionDeRecuperables,
  cuerpoHabilitacion,
  detallesDe,
  habilitacionDe,
  habilitacionesDe,
  habilitarApi,
  leerHabilitaciones,
  NOVIEMBRE,
  prepararEscenarioDe018a,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import { retenerAlumno, retenerMatriculasDe, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import type { Retenedor } from '../../utilidades/planes-clases';
import { enLima } from '../../utilidades/caja';

// Criterio 7 (crítico): pruebas deterministas (espera comprobada en `pg_locks`), sin `40P01` ni 500: dos habilitaciones del mismo alumno con claves distintas (201 y `YA_HABILITADAS`; una fila); dos con la misma clave (201 y 200; una fila); una habilitación y la tarea del cierre de mes el día 1 (o `MES_NO_CERRADO` o 201 con la matrícula ya `FINALIZADA`, nunca una habilitación sobre una matrícula `VIGENTE`). Criterio 8: dos anulaciones a la vez dejan una sola anulación y una sola fila de auditoría.
// Cómo se prueba: la prueba retiene una fila que las operaciones necesitan (la del alumno, o sus matrículas), envía las dos operaciones en orden de llegada, comprueba (con `pg_locks`) que las dos esperan y recién entonces suelta. Una implementación que bloquee en otro orden (por ejemplo, la habilitación o la matrícula antes que el alumno) forma un ciclo con el cierre de mes en alguno de los dos órdenes y termina en `40P01`.
// Lecturas estrictas elegidas: (1) no se supone qué petición gana: se comprueba el conjunto de estados (por ejemplo, uno 201 y el otro 409 `YA_HABILITADAS`) y el resultado final; (2) el cierre no lanza: registra el error de cada academia y sigue, así que «sin `40P01`» se comprueba también en el registro técnico (ninguna línea con `40P01`, `deadlock` ni `interbloqueo` y ninguna de nivel de error); (3) la habilitación y el cierre corren con `RELOJ` fijo el 1/12/2026 a las 05:00 UTC (00:00 de Lima), con noviembre `VIGENTE` y 12 clases con 8 usadas;
// (4) con la matrícula retenida, la habilitación llega hasta la fila del alumno y espera después; el cierre espera a la habilitación o al retenedor según el orden de llegada; (5) el resultado «bueno» es solo uno de los dos: `409 SIN_CLASES_NO_USADAS` con `MES_NO_CERRADO` y ninguna fila, o `201` con una fila cuya matrícula de origen ya es `FINALIZADA`; en los dos casos la matrícula de noviembre termina `FINALIZADA`.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
const EL_1_DIC = enLima('2026-12-01', '00:00');

type Respuesta = Pick<RespuestaApi, 'status' | 'texto' | 'body'>;

describe('habilitar y anular a la vez (criterios 7 y 8)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let cookies: ReturnType<typeof sesionesEn>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018a(ctx);
    cookies = sesionesEn(ctx, esc, AHORA_018);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const sinInterbloqueo = () => {
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    const errores = lineasJson(lineas).filter(
      (registro) => typeof registro['level'] === 'number' && registro['level'] >= 50,
    );
    expect(errores, 'ninguna línea de nivel de error').toEqual([]);
  };
  const ordenados = (respuestas: readonly Respuesta[]): number[] =>
    respuestas.map((r) => r.status).sort((a, b) => a - b);

  describe('dos habilitaciones del mismo alumno', () => {
    it('con claves distintas: una responde 201 y la otra 409 YA_HABILITADAS (en cualquier orden de llegada), una fila y una fila de auditoría', async () => {
      const a = await sembrarAlumnoDeRecuperables(esc);

      const respuestas = await cruceSimple(A(), retenerAlumno(A(), a.alumnoId), [
        () => habilitarApi(ctx, cookies.admin, a.alumnoId, cuerpoHabilitacion({ cantidad: 2 })),
        () => habilitarApi(ctx, cookies.admin2, a.alumnoId, cuerpoHabilitacion({ cantidad: 3 })),
      ]);

      expect(ordenados(respuestas)).toEqual([201, 409]);
      const rechazada = respuestas.find((r) => r.status === 409) as RespuestaApi;
      expect(codigoDe(rechazada)).toBe('YA_HABILITADAS');
      const ganadora = habilitacionDe(respuestas.find((r) => r.status === 201) as RespuestaApi, 201);
      expect(detallesDe(rechazada)['claseRecuperable']).toEqual(ganadora);
      const filas = await habilitacionesDe(A(), a.alumnoId);
      expect(filas.map((f) => f.id)).toEqual([ganadora.id]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERABLES_HABILITADAS)).toHaveLength(1);
      sinInterbloqueo();
    });

    it('con la misma clave y el mismo pedido: una responde 201 y la otra 200 con la misma habilitación, una fila y una fila de auditoría', async () => {
      const a = await sembrarAlumnoDeRecuperables(esc);
      const cuerpo = cuerpoHabilitacion({ cantidad: 2 });

      const respuestas = await cruceSimple(A(), retenerAlumno(A(), a.alumnoId), [
        () => habilitarApi(ctx, cookies.admin, a.alumnoId, { ...cuerpo }),
        () => habilitarApi(ctx, cookies.admin, a.alumnoId, { ...cuerpo }),
      ]);

      expect(ordenados(respuestas)).toEqual([200, 201]);
      const [primera, segunda] = respuestas.map((r) => habilitacionDe(r, r.status));
      expect(primera).toEqual(segunda);
      expect((await habilitacionesDe(A(), a.alumnoId)).map((f) => f.id)).toEqual([primera?.id]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERABLES_HABILITADAS)).toHaveLength(1);
      sinInterbloqueo();
    });

    it('con la misma clave y otro pedido: una responde 201 y la otra 409 CLAVE_YA_USADA (la clave se decide antes que YA_HABILITADAS; nunca 200), una fila', async () => {
      const a = await sembrarAlumnoDeRecuperables(esc);
      const base = cuerpoHabilitacion();

      const respuestas = await cruceSimple(A(), retenerAlumno(A(), a.alumnoId), [
        () => habilitarApi(ctx, cookies.admin, a.alumnoId, { ...base, cantidad: 2 }),
        () => habilitarApi(ctx, cookies.admin, a.alumnoId, { ...base, cantidad: 3 }),
      ]);

      expect(ordenados(respuestas)).toEqual([201, 409]);
      expect(codigoDe(respuestas.find((r) => r.status === 409) as RespuestaApi)).toBe('CLAVE_YA_USADA');
      expect(await habilitacionesDe(A(), a.alumnoId)).toHaveLength(1);
      sinInterbloqueo();
    });
  });

  describe('dos anulaciones de la misma habilitación', () => {
    it('las dos responden 200 (la segunda ve la anulación de la primera), una sola fila ANULADA y una sola fila de auditoría', async () => {
      const a = await sembrarAlumnoDeRecuperables(esc);
      const h = await sembrarHabilitacion(esc, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });

      const respuestas = await cruceSimple(A(), retenerAlumno(A(), a.alumnoId), [
        () => anularHabilitacionApi(ctx, cookies.admin, h.id, cuerpoAnulacionDeRecuperables({ motivo: 'Primero' })),
        () => anularHabilitacionApi(ctx, cookies.admin2, h.id, cuerpoAnulacionDeRecuperables({ motivo: 'Segundo' })),
      ]);

      expect(ordenados(respuestas)).toEqual([200, 200]);
      const [fila] = await habilitacionesDe(A(), a.alumnoId);
      expect(fila?.estado).toBe('ANULADA');
      const auditadas = await leerAuditoriaDeAcademia(A(), ACCION_RECUPERABLES_ANULADAS);
      expect(auditadas).toHaveLength(1);
      expect(auditadas[0]?.motivo).toBe(fila?.motivo_anulacion);
      sinInterbloqueo();
    });

    it('una anulación y una habilitación nueva del mismo alumno: la anulación responde 200 y la nueva 201 (si entró después) o YA_HABILITADAS (si entró antes); nunca dos VIGENTE', async () => {
      const a = await sembrarAlumnoDeRecuperables(esc);
      const h = await sembrarHabilitacion(esc, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });

      const respuestas = await cruceSimple(A(), retenerAlumno(A(), a.alumnoId), [
        () => anularHabilitacionApi(ctx, cookies.admin, h.id),
        () => habilitarApi(ctx, cookies.admin2, a.alumnoId, cuerpoHabilitacion({ cantidad: 3 })),
      ]);

      const [anulacion, nueva] = respuestas as [RespuestaApi, RespuestaApi];
      expect(anulacion.status).toBe(200);
      expect([nueva.status, nueva.status === 409 ? codigoDe(nueva) : 'CREADA']).toEqual(
        nueva.status === 409 ? [409, 'YA_HABILITADAS'] : [201, 'CREADA'],
      );
      const filas = await habilitacionesDe(A(), a.alumnoId);
      expect(filas.filter((f) => f.estado === 'VIGENTE')).toHaveLength(nueva.status === 201 ? 1 : 0);
      expect(filas.filter((f) => f.estado === 'ANULADA')).toHaveLength(1);
      sinInterbloqueo();
    });
  });

  describe('una habilitación y la tarea del cierre de mes el día 1', () => {
    const cierre = async (): Promise<Respuesta> => {
      await ejecutarCierre(ctx, EL_1_DIC);
      return { status: 200, texto: '', body: null };
    };

    async function cruceConElCierre(
      a: AlumnoDeRecuperables,
      retencion: 'alumno' | 'matriculas',
      orden: 'cierre-primero' | 'habilitar-primero',
    ): Promise<{ habilitar: RespuestaApi }> {
      const cookie = sesionesEn(ctx, esc, EL_1_DIC).admin;
      const habilitar = (): Promise<RespuestaApi> =>
        habilitarApi(ctx, cookie, a.alumnoId, cuerpoHabilitacion({ cantidad: 2, fechaLimite: '2026-12-31' }));
      const retener: (retenedor: Retenedor) => Promise<void> =
        retencion === 'alumno' ? retenerAlumno(A(), a.alumnoId) : retenerMatriculasDe(A(), a.alumnoId);
      const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
        academiaId: A(),
        retener,
        enviar: orden === 'cierre-primero' ? [cierre, habilitar] : [habilitar, cierre],
        enOrden: true,
        liberar: 'COMMIT',
      });
      expect(todasEsperaron, 'las dos operaciones debían quedar esperando lo que retuvo la prueba').toBe(true);
      sinErroresDelServidor(resultados);
      sinInterbloqueo();
      const delHabilitar = (orden === 'cierre-primero' ? resultados[1] : resultados[0]) as RespuestaApi;
      return { habilitar: delHabilitar };
    }

    describe.each(['alumno', 'matriculas'] as const)('con %s retenido por la prueba', (retencion) => {
      it.each(['cierre-primero', 'habilitar-primero'] as const)(
        'si llega %s: o MES_NO_CERRADO sin fila, o 201 sobre la matrícula ya FINALIZADA; nunca sobre una VIGENTE, y noviembre termina FINALIZADA',
        async (orden) => {
          const a = await sembrarAlumnoDeRecuperables(esc, {
            mes: NOVIEMBRE,
            estadoMatricula: 'VIGENTE',
            estado: 'ALUMNO_ACTIVO',
          });

          const { habilitar } = await cruceConElCierre(a, retencion, orden);

          expect(await estadoDeLaMatricula(A(), a.alumnoId, NOVIEMBRE), 'el cierre finalizó noviembre').toBe(
            'FINALIZADA',
          );
          const filas = await habilitacionesDe(A(), a.alumnoId);
          if (habilitar.status === 201) {
            expect(filas).toHaveLength(1);
            expect(filas[0]?.matricula_origen_id).toBe(a.matriculaId);
            expect(habilitacionDe(habilitar, 201).mesOrigen).toBe('2026-11');
          } else {
            expect([habilitar.status, codigoDe(habilitar), detallesDe(habilitar)['motivo']]).toEqual([
              409,
              'SIN_CLASES_NO_USADAS',
              'MES_NO_CERRADO',
            ]);
            expect(filas).toEqual([]);
          }
          expect(await leerHabilitaciones(A())).toHaveLength(filas.length);
          expect(await leerAuditoriaDeAcademia(A(), ACCION_RECUPERABLES_HABILITADAS)).toHaveLength(filas.length);
        },
      );
    });
  });
});
