// spec: 043-pagos-pendientes (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { retenerHoras } from '../../utilidades/cupos-por-hora';
import { enLima } from '../../utilidades/caja';
import { type EscenarioDeAsistencia, marcar, rechazoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, cuerpoRegenerar, rutaRegenerarQr } from '../../utilidades/escenario-carnet';
import { registrarPosterior } from '../../utilidades/escenario-faltas';
import { retenerAlumno, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { abrirRetenedor, conLimite, esperarEspera, observar, type Retenedor } from '../../utilidades/planes-clases';
import {
  aprobar,
  estadoYCodigo,
  ir,
  irConCaja,
  pagoIdDe,
  prepararB,
  registrarYape,
  seleccion,
} from '../cuenta-pago/utilidades-b';
import {
  activar,
  alumno,
  type AlumnoSinPagar,
  asistir,
  comprobarInvariante,
  darPermiso,
  FEBRERO,
  exigirRutasDe043b,
  LUN_1,
  marcarEn,
  matriculaDe,
  MIE_3,
  permisos,
  resultadoSinPago,
  retirar,
  sinPago,
  usadas,
  VIE_5,
} from './utilidades';

// Criterio 29 (crítico): reintentos con la misma clave y carreras. Dos lecturas a la vez con una clase por usar: una entra y la otra `ASISTENCIA_YA_REGISTRADA`. Bajar el tope, retirar, pagar M o regenerar
// el QR a la vez que se marca: gana uno y `usadas` es siempre el número de asistencias de ese permiso. Una lectura que espera y cruza el fin de la clase decide con la hora de después. Sin 500 ni `40P01`.

describe('043b: reintentos y carreras (criterio 29)', () => {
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
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const permitir = (tope: number, a: AlumnoSinPagar = ana) =>
    darPermiso(ctx, ir(ctx, esc, LUN_1, '10:00').secretaria, a.alumnoId, tope);
  const retenerPermiso = (a: AlumnoSinPagar) => async (retenedor: Retenedor) => {
    await retenedor.consultar(
      'SELECT id FROM permisos_sin_pago WHERE academia_id = $1::uuid AND alumno_id = $2::uuid FOR UPDATE',
      [a.academiaId, a.alumnoId],
    );
  };

  describe('reintentos', () => {
    it.each(['QR', 'MANUAL'] as const)(
      'la misma clave por %s responde 200 con la misma asistencia y consume una sola vez, también con el permiso ya agotado',
      async (via) => {
        await permitir(1);
        const clave = randomUUID();
        const primera = resultadoSinPago(
          await marcarEn(ctx, esc, ana, LUN_1, '18:05', via, { claveIdempotencia: clave }),
        );

        const segunda = resultadoSinPago(
          await marcarEn(ctx, esc, ana, LUN_1, '18:20', via, { claveIdempotencia: clave }),
          200,
        );

        expect(segunda.repetida).toBe(true);
        expect(segunda.asistencia).toEqual(primera.asistencia);
        expect(segunda.sinPago).toEqual({ usadas: 1, tope: 1 });
        expect(segunda.clases).toEqual({ usadas: 1, totales: 1, restantes: 0 });
        expect(await usadas(ana)).toEqual([1]);
        expect(await sinPago(ana)).toHaveLength(1);
      },
    );

    it('la clave de la asistencia de otro alumno es 409 CLAVE_YA_USADA, sin consumir', async () => {
      await permitir(4);
      const beto = await alumno(esc);
      await permitir(4, beto);
      const clave = randomUUID();
      resultadoSinPago(await marcarEn(ctx, esc, ana, LUN_1, '18:05', 'QR', { claveIdempotencia: clave }));

      const respuesta = await marcarEn(ctx, esc, beto, LUN_1, '18:06', 'QR', { claveIdempotencia: clave });

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await usadas(beto)).toEqual([0]);
      expect(await sinPago(beto)).toEqual([]);
    });

    it('la misma clave en un registro posterior (otro tipo) es 409 CLAVE_YA_USADA', async () => {
      await permitir(4);
      const clave = randomUUID();
      resultadoSinPago(await marcarEn(ctx, esc, ana, LUN_1, '18:05', 'QR', { claveIdempotencia: clave }));
      const cookies = ir(ctx, esc, LUN_1, '20:00');

      const respuesta = await registrarPosterior(ctx, cookies.admin, ana.alumnoId, LUN_1, '18:05', {
        claveIdempotencia: clave,
      });

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await usadas(ana)).toEqual([1]);
    });
  });

  describe('a la vez, con la fila del permiso retenida', () => {
    const cruzar = async (retener: (r: Retenedor) => Promise<void>, enviar: (() => Promise<RespuestaApi>)[]) => {
      const salida = await conRetencion({ academiaId: A(), retener, enviar, enOrden: true, liberar: 'COMMIT' });
      sinErroresDelServidor(salida.resultados);
      return salida;
    };

    it('dos lecturas con una clase por usar: una entra y la otra ASISTENCIA_YA_REGISTRADA', async () => {
      await permitir(1);
      const cookie = ir(ctx, esc, LUN_1, '18:05').secretaria;

      const { resultados, todasEsperaron } = await cruzar(retenerPermiso(ana), [
        () => marcar(ctx, 'QR', cookie, ana),
        () => marcar(ctx, 'MANUAL', cookie, ana),
      ]);

      expect(todasEsperaron).toBe(true);
      expect(resultados.map((r) => r.status).sort()).toEqual([201, 409]);
      const perdedora = resultados.find((r) => r.status === 409) as RespuestaApi;
      expect(estadoYCodigo(perdedora), perdedora.texto).toEqual([409, 'ASISTENCIA_YA_REGISTRADA']);
      expect(await usadas(ana)).toEqual([1]);
      expect(await sinPago(ana)).toHaveLength(1);
    });

    it('dos lecturas con la misma clave a la vez: una 201 y la otra 200 con la misma asistencia', async () => {
      await permitir(1);
      const cookie = ir(ctx, esc, LUN_1, '18:05').secretaria;
      const clave = randomUUID();

      const { resultados } = await cruzar(retenerPermiso(ana), [
        () => marcar(ctx, 'QR', cookie, ana, { claveIdempotencia: clave }),
        () => marcar(ctx, 'QR', cookie, ana, { claveIdempotencia: clave }),
      ]);

      expect(resultados.map((r) => r.status).sort()).toEqual([200, 201]);
      expect(new Set(resultados.map((r) => (r.body?.['asistencia'] as { id: string }).id)).size).toBe(1);
      expect(await usadas(ana)).toEqual([1]);
    });

    it.each(['primero la lectura', 'primero el cambio'] as const)(
      'bajar el tope de 2 a 1 con 1 usada y leer a la vez (%s): gana uno y usadas cuadra',
      async (orden) => {
        await permitir(2);
        await asistir(ctx, esc, ana, LUN_1);
        const cookie = ir(ctx, esc, MIE_3, '18:05').secretaria;
        const leer = () => marcar(ctx, 'QR', cookie, ana);
        const bajar = () => activar(ctx, cookie, ana.alumnoId, 1);
        const enviar = orden === 'primero la lectura' ? [leer, bajar] : [bajar, leer];

        const { resultados } = await cruzar(retenerPermiso(ana), enviar);

        const [lectura, cambio] = (orden === 'primero la lectura' ? resultados : [resultados[1], resultados[0]]) as [
          RespuestaApi,
          RespuestaApi,
        ];
        const [permiso] = await permisos(ana);
        if (lectura.status === 201) {
          expect(estadoYCodigo(cambio), cambio.texto).toEqual([409, 'TOPE_MENOR_A_LO_USADO']);
          expect(permiso).toMatchObject({ tope: 2, usadas: 2 });
        } else {
          expect(estadoYCodigo(lectura), lectura.texto).toEqual([409, 'MENSUALIDAD_NO_VIGENTE']);
          expect(cambio.status, cambio.texto).toBe(200);
          expect(permiso).toMatchObject({ tope: 1, usadas: 1 });
        }
        await comprobarInvariante(A());
      },
    );

    it.each(['primero la lectura', 'primero el retiro'] as const)(
      'retirar el permiso y leer a la vez (%s): usadas es el número de asistencias',
      async (orden) => {
        await permitir(4);
        const cookie = ir(ctx, esc, LUN_1, '18:05').secretaria;
        const leer = () => marcar(ctx, 'QR', cookie, ana);
        const quitar = () => retirar(ctx, cookie, ana.alumnoId);
        const enviar = orden === 'primero la lectura' ? [leer, quitar] : [quitar, leer];

        const { resultados } = await cruzar(retenerPermiso(ana), enviar);

        const [lectura, retiro] = (orden === 'primero la lectura' ? resultados : [resultados[1], resultados[0]]) as [
          RespuestaApi,
          RespuestaApi,
        ];
        expect(retiro.status, retiro.texto).toBe(200);
        if (lectura.status !== 201) {
          expect(estadoYCodigo(lectura), lectura.texto).toEqual([409, 'MENSUALIDAD_NO_VIGENTE']);
        }
        expect(await usadas(ana)).toEqual([lectura.status === 201 ? 1 : 0]);
        expect(await sinPago(ana)).toHaveLength(lectura.status === 201 ? 1 : 0);
        expect((await permisos(ana))[0]?.retirado_en).not.toBeNull();
        await comprobarInvariante(A());
      },
    );
  });

  describe('a la vez, con la fila del alumno retenida', () => {
    it.each(['primero la lectura', 'primero la aprobación'] as const)(
      'aprobar el Yape de febrero y leer a la vez (%s): una sola asistencia, descontada o normal, y una clase usada',
      async (orden) => {
        await permitir(4);
        // El Yape se registra antes de la clase: así, si la aprobación gana, esta clase ya está incluida en la mensualidad.
        const deManana = await irConCaja(ctx, esc, LUN_1, '10:00');
        const registro = await registrarYape(ctx, deManana.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
        const pagoId = pagoIdDe(registro);
        const cookies = ir(ctx, esc, LUN_1, '18:05');
        const leer = () => marcar(ctx, 'QR', cookies.secretaria, ana);
        const pagar = () => aprobar(ctx, cookies.secretaria, pagoId);
        const enviar = orden === 'primero la lectura' ? [leer, pagar] : [pagar, leer];

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerAlumno(A(), ana.alumnoId),
          enviar,
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron).toBe(true);
        sinErroresDelServidor(resultados);
        const [lectura, aprobacion] = (
          orden === 'primero la lectura' ? resultados : [resultados[1], resultados[0]]
        ) as [RespuestaApi, RespuestaApi];
        expect(aprobacion.status, aprobacion.texto).toBe(200);
        expect(lectura.status, lectura.texto).toBe(201);
        expect((await matriculaDe(ana, FEBRERO)).usadas).toBe(1);
        const filas = await sinPago(ana);
        expect(filas.every((f) => f.descontada_en !== null)).toBe(true);
        expect(await usadas(ana)).toEqual([filas.length]);
        await comprobarInvariante(A());
      },
    );

    it.each(['primero la lectura', 'primero la regeneración'] as const)(
      'regenerar el QR y leer con el anterior a la vez (%s): gana uno y usadas cuadra',
      async (orden) => {
        await permitir(4);
        const cookies = ir(ctx, esc, LUN_1, '18:05');
        const leer = () => marcar(ctx, 'QR', cookies.secretaria, ana);
        const regenerar = () =>
          ctx.http.post(rutaRegenerarQr(ana.alumnoId), cuerpoRegenerar(), { cookie: cookies.admin });
        const enviar = orden === 'primero la lectura' ? [leer, regenerar] : [regenerar, leer];

        const { resultados } = await conRetencion({
          academiaId: A(),
          retener: retenerAlumno(A(), ana.alumnoId),
          enviar,
          enOrden: true,
          liberar: 'COMMIT',
        });

        sinErroresDelServidor(resultados);
        const [lectura, regeneracion] = (
          orden === 'primero la lectura' ? resultados : [resultados[1], resultados[0]]
        ) as [RespuestaApi, RespuestaApi];
        expect(regeneracion.status, regeneracion.texto).toBeLessThan(300);
        if (lectura.status !== 201) expect(estadoYCodigo(lectura), lectura.texto).toEqual([404, 'QR_NO_RECONOCIDO']);
        expect(await usadas(ana)).toEqual([lectura.status === 201 ? 1 : 0]);
        await comprobarInvariante(A());
      },
    );
  });

  describe('la lectura que espera cruza el fin de la clase', () => {
    it('enviada a las 18:59:59.999 y liberada a las 19:00:00, FUERA_DE_HORARIO sin consumir', async () => {
      await permitir(4);
      const cookie = ir(ctx, esc, LUN_1, '18:59:59.999').secretaria;
      const retenedor = await abrirRetenedor(A());
      let peticion: ReturnType<typeof observar<RespuestaApi>>;
      let espero: boolean;
      try {
        await retenerHoras(['18:00'], A())(retenedor);
        peticion = observar(marcar(ctx, 'QR', cookie, ana));
        espero = await esperarEspera(
          async () => (await retenedor.sesionesEsperando()) >= 1,
          [peticion],
          'la lectura ni respondió ni quedó esperando la hora.',
        );
        ctx.reloj.fijar(enLima(LUN_1, '19:00'));
      } finally {
        await retenedor.liberar('COMMIT');
      }

      const respuesta = await conLimite(peticion.resultado, 'la lectura no respondió');

      expect(espero, 'la lectura debía esperar la fila de la hora').toBe(true);
      rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
      expect(await usadas(ana)).toEqual([0]);
      expect(await sinPago(ana)).toEqual([]);
    });
  });

  it('muchas lecturas y cambios a la vez, sin retener: sin errores, una sola asistencia y todo cuadra', async () => {
    await permitir(3);
    const cookie = ir(ctx, esc, LUN_1, '18:05').secretaria;
    const lecturas = Array.from({ length: 6 }, (_, i) => marcar(ctx, i % 2 ? 'QR' : 'MANUAL', cookie, ana));
    const cambios = [activar(ctx, cookie, ana.alumnoId, 5), activar(ctx, cookie, ana.alumnoId, 2)];

    const respuestas = await Promise.all([...lecturas, ...cambios]);

    sinErroresDelServidor(respuestas);
    expect(respuestas.slice(0, 6).filter((r) => r.status === 201)).toHaveLength(1);
    expect(await sinPago(ana)).toHaveLength(1);
    await comprobarInvariante(A());
    expect(await usadas(ana)).toEqual([1]);
  });

  it('las lecturas de tres días seguidos con un permiso de dos clases nunca pasan del tope', async () => {
    await permitir(2);
    await asistir(ctx, esc, ana, LUN_1);
    await asistir(ctx, esc, ana, MIE_3);

    rechazoDe(await marcarEn(ctx, esc, ana, VIE_5), 'MENSUALIDAD_NO_VIGENTE', 'ROJA');

    expect(await usadas(ana)).toEqual([2]);
    await comprobarInvariante(A());
  });
});
