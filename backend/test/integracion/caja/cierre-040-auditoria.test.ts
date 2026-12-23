// spec: 040-cierre-caja (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACCION_CAJA_CERRADA,
  type AppCaja,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoCierre,
  type EscenarioCaja,
  esperadoEfectivoDeAuditoria,
  exigirRutasDeCaja,
  IP_LOCAL,
  rutaCaja,
} from '../../utilidades/caja';
import { desglose } from '../../utilidades/cierre-040-c';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 14 (crítico, RN-22, RNF-05): `CAJA_CERRADA` conserva sus datos y suma el desglose, los declarados de Yape y transferencia, sus
// diferencias, la total y quién recibió, con los montos como texto; una sola fila por cierre, con quien cerró como actor. (El registro técnico
// va en `cierre-040-registro-tecnico.test.ts`.)

describe('la auditoría del cierre (criterio 14)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cajaId: string;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    cajaId = caja.id;
    const alumno = await crearAlumnoDeCaja(e.A.id);
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { monto: '42.00', metodo: 'EFECTIVO' });
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { monto: '88.00', metodo: 'YAPE' });
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, {
      monto: '120.00',
      metodo: 'TRANSFERENCIA',
    });
    await crearEgresoDePrueba(e.A.id, caja.id, e.secretariaA.id, { monto: '15.50' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('criterio 14: una sola fila con los datos de antes y los de los tres métodos, los montos como texto y quien cerró (el administrador) como actor', async () => {
    // Contado 122.00 (faltan 4.50), Yape 90.00 (sobran 2.00) y transferencia 110.00 (faltan 10.00): total -12.50, MIXTO.
    const contado = { billete100: 1, billete20: 1, moneda2: 1 };

    const respuesta = await ctx.http.post(
      rutaCaja(cajaId, '/cierre'),
      cookies.admin,
      cuerpoCierre({
        claveIdempotencia: randomUUID(),
        desglose: desglose(contado),
        declaradoYape: '90',
        declaradoTransferencia: '110.00',
        recibidoPor: '  Marta Huaman  ',
        ultimoMovimientoVisto: 4,
        observacion: 'Se anotó mal un cobro',
      }),
    );

    expect(respuesta.status, respuesta.texto).toBe(200);
    const filas = await leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_CERRADA);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      entidad: 'caja',
      entidad_id: cajaId,
      actor_tipo: 'USUARIO',
      actor_id: e.adminA.id,
    });
    expect(filas[0]?.ip).toMatch(IP_LOCAL);
    const datos = filas[0]?.datos_despues as Record<string, unknown>;
    expect(datos).toMatchObject({
      numeroCierre: 1,
      montoDeclarado: '122.00',
      diferencia: '-4.50',
      resultado: 'MIXTO',
      observacion: 'Se anotó mal un cobro',
      tardio: false,
      declaradoYape: '90.00',
      declaradoTransferencia: '110.00',
      diferenciaYape: '2.00',
      diferenciaTransferencia: '-10.00',
      diferenciaTotal: '-12.50',
      recibidoPor: 'Marta Huaman',
    });
    expect(datos['desglose']).toEqual(desglose(contado));
    expect(esperadoEfectivoDeAuditoria(datos['esperado'])).toBe('126.50');
  });
});
