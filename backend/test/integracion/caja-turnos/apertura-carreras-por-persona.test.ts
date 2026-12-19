// spec: 030-caja-por-turnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_ABIERTA,
  type AppCaja,
  cajaDe,
  codigoDe,
  cookiesDeCaja,
  crearAppCaja,
  crearEscenarioDeCaja,
  cuerpoApertura,
  detallesDe,
  type EscenarioCaja,
  exigirRutasDeCaja,
  HOY,
  leerCajas,
  type RespuestaCaja,
  retenerUsuarios,
} from '../../utilidades/caja';
import { conRetencion } from '../../utilidades/inscripciones';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 12 (crítico, regla de carreras de CLAUDE.md, D-39 punto 2): aperturas a la vez.
//   - Dos aperturas simultáneas de S1 con claves distintas: exactamente una responde 201 y la otra 409 CAJA_YA_ABIERTA; queda una caja y un CAJA_ABIERTA.
//   - Aperturas simultáneas de S1, S2 y el administrador: las tres responden 201.
//   - En 20 rondas, nunca 500 ni 40P01.
// Carreras deterministas: la prueba retiene con su propia transacción las filas de los usuarios que piden (la primera sentencia de cada petición es
// `bloquearActorVigente`), envía las peticiones sin esperarlas y las suelta a la vez; las 20 rondas, sin retención, mandan las peticiones juntas.

describe('apertura por persona: carreras (criterio 12)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const abrir = (cuerpo: unknown, cookie: string) => ctx.http.post('/api/cajas', cookie, cuerpo);
  const auditorias = () => leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_ABIERTA);
  const estados = (respuestas: RespuestaCaja[]) => respuestas.map((r) => r.status).sort((a, b) => a - b);

  it('criterio 12: dos aperturas simultáneas de S1 con claves distintas: una responde 201 y la otra 409 CAJA_YA_ABIERTA con su caja; queda una caja y un CAJA_ABIERTA', async () => {
    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: e.A.id,
      retener: retenerUsuarios(e.A.id, [e.secretariaA.id]),
      enviar: [
        () => abrir(cuerpoApertura({ montoInicial: '10.00' }), cookies.secretaria),
        () => abrir(cuerpoApertura({ montoInicial: '20.00' }), cookies.secretaria),
      ],
      liberar: 'ROLLBACK',
    });

    expect(todasEsperaron, 'las dos aperturas no quedaron esperando la fila del actor').toBe(true);
    expect(estados(resultados), resultados.map((r) => r.texto).join(' | ')).toEqual([201, 409]);
    const perdedora = resultados.find((r) => r.status === 409) as RespuestaCaja;
    expect(codigoDe(perdedora)).toBe('CAJA_YA_ABIERTA');
    const filas = await leerCajas(e.A.id);
    expect(filas).toHaveLength(1);
    expect(detallesDe(perdedora)).toEqual({ cajaId: filas[0]?.id, fecha: HOY });
    expect(cajaDe(resultados.find((r) => r.status === 201) as RespuestaCaja).id).toBe(filas[0]?.id);
    expect(await auditorias()).toHaveLength(1);
  });

  it('criterio 12: aperturas simultáneas de S1, S2 y el administrador: las tres responden 201 y quedan tres cajas con un CAJA_ABIERTA cada una', async () => {
    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: e.A.id,
      retener: retenerUsuarios(e.A.id, [e.secretariaA.id, e.secretariaA2.id, e.adminA.id]),
      enviar: [cookies.secretaria, cookies.secretaria2, cookies.admin].map(
        (cookie) => () => abrir(cuerpoApertura(), cookie),
      ),
      liberar: 'ROLLBACK',
    });

    expect(todasEsperaron).toBe(true);
    expect(estados(resultados), resultados.map((r) => r.texto).join(' | ')).toEqual([201, 201, 201]);
    const filas = await leerCajas(e.A.id);
    expect(filas.map((caja) => caja.abierta_por).sort()).toEqual(
      [e.secretariaA.id, e.secretariaA2.id, e.adminA.id].sort(),
    );
    expect(await auditorias()).toHaveLength(3);
  });

  it('criterio 12: dos personas con cuatro peticiones a la vez (cada una dos veces): una caja por persona, el resto 409 CAJA_YA_ABIERTA, ninguna 500', async () => {
    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: e.A.id,
      retener: retenerUsuarios(e.A.id, [e.secretariaA.id, e.adminA.id]),
      enviar: [cookies.secretaria, cookies.admin, cookies.secretaria, cookies.admin].map(
        (cookie) => () => abrir(cuerpoApertura(), cookie),
      ),
      liberar: 'ROLLBACK',
    });

    expect(todasEsperaron).toBe(true);
    expect(estados(resultados), resultados.map((r) => r.texto).join(' | ')).toEqual([201, 201, 409, 409]);
    for (const perdedora of resultados.filter((r) => r.status === 409))
      expect(codigoDe(perdedora)).toBe('CAJA_YA_ABIERTA');
    expect(await leerCajas(e.A.id)).toHaveLength(2);
    expect(await auditorias()).toHaveLength(2);
  });

  it('criterio 12: en 20 rondas de aperturas a la vez (S1 dos veces, S2 y el administrador) nunca hay 500 ni 40P01, y cada persona tiene una sola caja abierta', async () => {
    for (let ronda = 1; ronda <= 20; ronda += 1) {
      const escenario = ronda === 1 ? e : await crearEscenarioDeCaja();
      const galletas = cookiesDeCaja(escenario);

      const respuestas = await Promise.all([
        abrir(cuerpoApertura(), galletas.secretaria),
        abrir(cuerpoApertura(), galletas.secretaria),
        abrir(cuerpoApertura(), galletas.secretaria2),
        abrir(cuerpoApertura(), galletas.admin),
      ]);

      const texto = `ronda ${ronda}: ${respuestas.map((r) => `${r.status} ${r.texto}`).join(' | ')}`;
      for (const respuesta of respuestas) {
        expect(respuesta.status, texto).toBeLessThan(500);
        expect(respuesta.texto, texto).not.toContain('40P01');
      }
      expect(estados(respuestas.slice(0, 2)), texto).toEqual([201, 409]);
      expect(respuestas[2]?.status, texto).toBe(201);
      expect(respuestas[3]?.status, texto).toBe(201);
      const filas = await leerCajas(escenario.A.id);
      expect(
        filas.filter((caja) => caja.estado === 'ABIERTA'),
        texto,
      ).toHaveLength(3);
      expect(new Set(filas.map((caja) => caja.abierta_por)).size, texto).toBe(3);
    }
  }, 120_000);
});
