// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import type { AlumnoDeAsistencia, EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, type RespuestaCarnet } from '../../utilidades/escenario-carnet';
import { sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { leerPagos } from '../../utilidades/pagos';
import { abrirRetenedor, conLimite, esperarEspera, observar } from '../../utilidades/planes-clases';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { enLima } from '../../utilidades/caja';
import {
  aprobar,
  bloqueos,
  cookieDeAlumno,
  deudor,
  dia,
  DIA_15,
  DIA_16,
  DIA_PAGO,
  estadoYCodigo,
  exigirAbierta,
  exigirBloqueada,
  exigirReactivada,
  ir,
  irConCaja,
  pagarEnEfectivo,
  pagoIdDe,
  prepararB,
  reactivar,
  registrarYape,
  seleccion,
} from './utilidades-b';

// Criterio 14 (crítico): dos reactivaciones a la vez, una cierra y audita y la otra da `false`; reactivar mientras se confirma el pago da 409 o 200
// con el pago ya confirmado; dos pagos del mismo alumno dejan un solo bloqueo; un pago que espera su turno y termina el 16/12 a las 00:00 decide
// con la hora de después de los bloqueos. Sin 500 ni `40P01`.

describe('operaciones a la vez (criterio 14)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararB(ctx);
    ana = await deudor(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const filas = () => bloqueos(ana.academiaId, ana.alumnoId);
  const auditorias = () => leerAuditoriaDeAcademia(ana.academiaId, 'CUENTA_REACTIVADA');

  /**
   * Retiene la fila del alumno, lanza las peticiones de una en una (esperando a que cada una quede en la cola antes de la siguiente, en ese orden),
   * llama a `antesDeSoltar` y suelta. Si una petición responde sin esperar, se sigue igual: lo que se comprueba es el resultado.
   */
  async function conElAlumnoRetenido(
    enviar: (() => Promise<RespuestaApi>)[],
    antesDeSoltar: () => void = () => undefined,
  ): Promise<{ respuestas: RespuestaApi[]; esperaron: boolean }> {
    const retenedor = await abrirRetenedor(ana.academiaId);
    try {
      await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
        ana.academiaId,
        ana.alumnoId,
      ]);
      const peticiones: ReturnType<typeof observar<RespuestaApi>>[] = [];
      let esperaron = true;
      for (const lanzar of enviar) {
        // Las que ya respondieron no están en la cola.
        const enCola = peticiones.filter((p) => !p.terminada()).length + 1;
        const peticion = observar(lanzar());
        peticiones.push(peticion);
        const quedoEnCola = await esperarEspera(
          async () => (await retenedor.sesionesEsperando()) >= enCola,
          [peticion],
          'la petición ni respondió ni quedó esperando',
        );
        esperaron &&= quedoEnCola;
      }
      antesDeSoltar();
      await retenedor.liberar('COMMIT');
      const respuestas = await conLimite(
        Promise.all(peticiones.map((p) => p.resultado)),
        'las peticiones no respondieron tras soltar',
      );
      return { respuestas, esperaron };
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
  }

  async function pagarBloqueada() {
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);
    const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));
    expect(pago.status, pago.texto).toBe(201);
    return cookies;
  }

  function exigirUnaDeCada(respuestas: readonly RespuestaApi[]): void {
    for (const r of respuestas) expect(r.status, r.texto.slice(0, 300)).toBe(200);
    expect(respuestas.map((r) => r.body?.['reactivada']).sort()).toEqual([false, true]);
  }

  it.each([1, 2, 3])(
    'dos reactivaciones lanzadas a la vez (vuelta %i): una cierra y audita, la otra da false',
    async () => {
      const cookies = await pagarBloqueada();

      const respuestas = await Promise.all([
        reactivar(ctx, cookies.secretaria, ana.alumnoId),
        reactivar(ctx, cookies.admin, ana.alumnoId),
      ]);

      exigirUnaDeCada(respuestas);
      expect(await auditorias()).toHaveLength(1);
      const guardadas = await filas();
      expect(guardadas).toHaveLength(1);
      expect(guardadas[0]?.reactivada_en).not.toBeNull();
    },
  );

  it('dos reactivaciones que esperan turno: una cierra y audita, la otra da false', async () => {
    const cookies = await pagarBloqueada();

    const { respuestas } = await conElAlumnoRetenido([
      () => reactivar(ctx, cookies.secretaria, ana.alumnoId),
      () => reactivar(ctx, cookies.admin, ana.alumnoId),
    ]);

    sinErroresDelServidor(respuestas);
    exigirUnaDeCada(respuestas);
    expect(await auditorias()).toHaveLength(1);
  });

  describe.each(['pago primero', 'reactivación primero'] as const)(
    'reactivar mientras se confirma el pago, %s',
    (orden) => {
      /** Devuelve `[pago, reactivación]` sin importar el orden en que se lanzaron. */
      async function enSuOrden(
        pagar: () => Promise<RespuestaApi>,
        abrir: () => Promise<RespuestaApi>,
      ): Promise<[RespuestaApi, RespuestaApi]> {
        const { respuestas } = await conElAlumnoRetenido(orden === 'pago primero' ? [pagar, abrir] : [abrir, pagar]);
        sinErroresDelServidor(respuestas);
        const [primera, segunda] = respuestas as [RespuestaApi, RespuestaApi];
        return orden === 'pago primero' ? [primera, segunda] : [segunda, primera];
      }

      /** O 409 (y después se puede), o 200 con el pago ya confirmado. Al final: un bloqueo cerrado, una auditoría y la cuenta abierta. */
      async function exigirCoherente(
        reactivacion: RespuestaApi,
        motivo: 'SIN_PAGO' | 'PAGO_EN_REVISION',
        cookieDeAdmin: string,
      ): Promise<void> {
        if (reactivacion.status === 409) {
          expect(estadoYCodigo(reactivacion)).toEqual([409, 'REACTIVACION_SIN_PAGO']);
          expect((reactivacion.body?.['detalles'] as { motivo?: string }).motivo).toBe(motivo);
          exigirReactivada(await reactivar(ctx, cookieDeAdmin, ana.alumnoId), true);
        } else {
          exigirReactivada(reactivacion as RespuestaCarnet, true);
        }
        const confirmados = (await leerPagos(ana.academiaId)).filter(
          (p) => p.alumno_id === ana.alumnoId && p.estado === 'CONFIRMADO',
        );
        expect(confirmados).toHaveLength(1);
        expect((await filas()).map((f) => f.reactivada_en !== null)).toEqual([true]);
        expect(await auditorias()).toHaveLength(1);
        await exigirAbierta(ctx, cookieDeAlumno(ctx, ana));
      }

      it('en efectivo', async () => {
        const cookies = await irConCaja(ctx, esc, DIA_PAGO);

        const [pago, reactivacion] = await enSuOrden(
          () => pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc)),
          () => reactivar(ctx, cookies.admin, ana.alumnoId),
        );

        expect(pago.status, pago.texto).toBe(201);
        await exigirCoherente(reactivacion, 'SIN_PAGO', cookies.admin);
      });

      it('al aprobar un Yape', async () => {
        // Aprobar exige la caja de hoy de quien verifica (030).
        const cookies = await irConCaja(ctx, esc, DIA_PAGO);
        const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));
        expect(registro.status, registro.texto).toBe(201);
        const pagoId = pagoIdDe(registro);

        const [aprobacion, reactivacion] = await enSuOrden(
          () => aprobar(ctx, cookies.secretaria, pagoId),
          () => reactivar(ctx, cookies.admin, ana.alumnoId),
        );

        expect(aprobacion.status, aprobacion.texto).toBe(200);
        await exigirCoherente(reactivacion, 'PAGO_EN_REVISION', cookies.admin);
      });
    },
  );

  describe('dos pagos del mismo alumno', () => {
    async function exigirUnSoloBloqueo(respuestas: readonly RespuestaApi[]): Promise<void> {
      sinErroresDelServidor(respuestas);
      for (const r of respuestas) expect([201, 409], r.texto.slice(0, 300)).toContain(r.status);
      expect(respuestas.map((r) => r.status)).toContain(201);
      const guardadas = await filas();
      expect(guardadas).toHaveLength(1);
      expect(dia(guardadas[0]?.bloqueada_desde ?? null)).toBe(DIA_16);
      await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
    }

    it('un efectivo de diciembre y un comprobante de enero', async () => {
      const cookies = await irConCaja(ctx, esc, DIA_PAGO);

      const { respuestas } = await conElAlumnoRetenido([
        () => pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc)),
        () => registrarYape(ctx, cookies.admin, ana.alumnoId, seleccion(esc, { mes: '2027-01' })),
      ]);

      await exigirUnSoloBloqueo(respuestas);
    });

    it('dos comprobantes, de diciembre y de enero', async () => {
      const cookies = ir(ctx, esc, DIA_PAGO);

      const { respuestas } = await conElAlumnoRetenido([
        () => registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc)),
        () => registrarYape(ctx, cookies.admin, ana.alumnoId, seleccion(esc, { mes: '2027-01' })),
      ]);

      await exigirUnSoloBloqueo(respuestas);
    });
  });

  it('un pago que espera su turno y termina el 16/12 a las 00:00 decide con la hora de después', async () => {
    const cookies = ir(ctx, esc, DIA_15, '23:59:59.000');

    const { respuestas, esperaron } = await conElAlumnoRetenido(
      [() => registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc))],
      () => ctx.reloj.fijar(enLima(DIA_16, '00:00:00.000')),
    );

    expect(esperaron, 'el registro del pago debe esperar la fila del alumno').toBe(true);
    expect(respuestas[0]?.status, respuestas[0]?.texto).toBe(201);
    const guardadas = await filas();
    expect(guardadas).toHaveLength(1);
    expect(dia(guardadas[0]?.bloqueada_desde ?? null)).toBe(DIA_16);
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
  });
});
