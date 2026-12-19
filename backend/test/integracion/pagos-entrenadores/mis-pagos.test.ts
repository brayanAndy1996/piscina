// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el pago desde caja sale de la caja abierta del administrador que paga, así que la caja de las pruebas la abre el administrador. Lo demás no cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AppCaja,
  type CajaDePrueba,
  codigoDe,
  crearAppCaja,
  crearCajaDePrueba,
  enLima,
  HOY,
} from '../../utilidades/caja';
import {
  anularPagoSembrado,
  type PagoEntrenadorSembrado,
  REGISTRADO_EN,
  sembrarPagoDesdeCaja,
  sembrarPagoExterno,
} from '../../utilidades/pagos-entrenadores';
import {
  cuerpoExterno,
  type Escenario019,
  misPagosDe,
  prepararEscenario019,
  rutaAnulacion,
  RUTA_MIS_PAGOS,
  RUTA_PAGOS_ENTRENADORES,
  pagoDe,
} from '../../utilidades/pagos-entrenadores-api-2';
import { actualizarUsuario, crearUsuarioDePrueba, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 20 (crítico, HU-39, RN-31, sección 2.1, RNF-05): `GET /api/mis-pagos` responde 200 con `{ pagos }`: todos los pagos del entrenador de la sesión, cada
// uno con exactamente `id`, `periodo`, `monto`, `fechaPago`, `concepto` y `estado` (`CANCELADO` o `ANULADO`; DR-11), ordenados como el listado del
// administrador (criterio 19): `periodo` descendente, `fechaPago` descendente, `registradoEn` descendente e `id`. Sin pagos, `pagos: []`. No lleva el origen, la
// caja, la descripción del egreso, quién registró ni el motivo de la anulación: prueba con textos únicos sembrados en esos datos, que no aparecen en el cuerpo.
// Casos límite de DR-9: un entrenador desactivado no lo ve mientras su cuenta esté inactiva y, si se reactiva, lo ve.
// Lecturas estrictas elegidas: el cuerpo se compara completo con lo esperado escrito a mano (así sobra o falta cualquier clave); el periodo y la fecha viajan
// como `AAAA-MM` y `AAAA-MM-DD` (DR-4); el desempate por `id` no se prueba (la spec no fija su sentido).

const TEXTO_DEL_EGRESO = 'DescripcionDelEgresoUnicaZq019';
const TEXTO_DEL_MOTIVO = 'MotivoDeAnulacionUnicoZq019';
const CONCEPTO_DE_E2 = 'ConceptoDeLuisParedesZq019';

describe('«Mis pagos» del entrenador (criterio 20)', () => {
  let ctx: AppCaja;
  let x: Escenario019;
  let registrante: UsuarioDePrueba;
  let caja: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    x = await prepararEscenario019(ctx);
    registrante = await crearUsuarioDePrueba({
      academiaId: x.e.A.id,
      rol: 'ADMIN',
      nombres: 'RegistradorUnicoZq019',
      apellidos: 'ApellidoDelRegistradorZq019',
    });
    // El pago desde caja lo registra `registrante` (el ADMIN con nombre único): la caja es la suya (cada persona opera con la suya, 030).
    caja = await crearCajaDePrueba(x.e.A.id, registrante.id, { monto_inicial: '500.00' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const A = () => x.e.A.id;
  const misPagos = (cookie: string) => ctx.http.get(RUTA_MIS_PAGOS, cookie);

  /** Los tres pagos de E1 (un externo, uno desde caja y uno anulado, con textos únicos en lo que no debe verse) y uno de E2. */
  async function sembrarLosPagos(): Promise<{
    externo: PagoEntrenadorSembrado;
    desdeCaja: PagoEntrenadorSembrado;
    anulado: PagoEntrenadorSembrado;
    deE2: PagoEntrenadorSembrado;
  }> {
    const externo = await sembrarPagoExterno(A(), x.e1.id, registrante.id, {
      concepto: 'Sueldo de noviembre',
      periodo: '2026-11-01',
      fecha_pago: '2026-11-10',
      monto: '1200.50',
    });
    const desdeCaja = await sembrarPagoDesdeCaja(A(), x.e1.id, registrante.id, caja, {
      monto: '300.00',
      sobreEgreso: { descripcion: TEXTO_DEL_EGRESO },
      sobrePago: { concepto: 'Adelanto de octubre', periodo: '2026-10-01' },
    });
    const anulado = await sembrarPagoExterno(A(), x.e1.id, registrante.id, {
      concepto: 'Quincena de septiembre',
      periodo: '2026-09-01',
      fecha_pago: '2026-09-30',
      monto: '600.00',
    });
    await anularPagoSembrado(A(), anulado.id, registrante.id, TEXTO_DEL_MOTIVO);
    const deE2 = await sembrarPagoExterno(A(), x.e2.id, registrante.id, { concepto: CONCEPTO_DE_E2 });
    return { externo, desdeCaja, anulado, deE2 };
  }

  describe('qué ve el entrenador', () => {
    it('criterio 20: el entrenador recibe todos sus pagos, cada uno con exactamente id, periodo, monto, fechaPago, concepto y estado, y nada más (tampoco los de otro entrenador)', async () => {
      const { externo, desdeCaja, anulado } = await sembrarLosPagos();

      const respuesta = await misPagos(x.cookies.e1);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.cacheControl).toContain('no-store');
      expect(respuesta.body).toEqual({
        pagos: [
          {
            id: externo.id,
            periodo: '2026-11',
            monto: '1200.50',
            fechaPago: '2026-11-10',
            concepto: 'Sueldo de noviembre',
            estado: 'CANCELADO',
          },
          {
            id: desdeCaja.id,
            periodo: '2026-10',
            monto: '300.00',
            fechaPago: HOY,
            concepto: 'Adelanto de octubre',
            estado: 'CANCELADO',
          },
          {
            id: anulado.id,
            periodo: '2026-09',
            monto: '600.00',
            fechaPago: '2026-09-30',
            concepto: 'Quincena de septiembre',
            estado: 'ANULADO',
          },
        ],
      });
    });

    it('criterio 20: no lleva el origen, la caja, la descripción del egreso, quién registró ni el motivo de la anulación: ningún texto único sembrado aparece en el cuerpo', async () => {
      const { desdeCaja, deE2 } = await sembrarLosPagos();

      const respuesta = await misPagos(x.cookies.e1);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const prohibidos: [string, string][] = [
        ['la descripción del egreso', TEXTO_DEL_EGRESO],
        ['el motivo de la anulación', TEXTO_DEL_MOTIVO],
        ['el nombre de quien registró', registrante.nombres],
        ['el apellido de quien registró', registrante.apellidos],
        ['el DNI de quien registró', registrante.dni],
        ['el id de quien registró', registrante.id],
        ['el id de la caja', caja.id],
        ['el id del movimiento de la caja', desdeCaja.movimientoCajaId ?? ''],
        ['el origen DESDE_CAJA', 'DESDE_CAJA'],
        ['el origen EXTERNO', 'EXTERNO'],
        ['el concepto del pago de otro entrenador', CONCEPTO_DE_E2],
        ['el id del pago de otro entrenador', deE2.id],
        ['el id de otro entrenador', x.e2.id],
        ['el DNI del propio entrenador', x.e1.dni],
        ['el id de la academia', A()],
      ];
      for (const [que, texto] of prohibidos) {
        expect(texto, `la prueba debe sembrar ${que}`).not.toBe('');
        expect(respuesta.texto, `no puede aparecer ${que}`).not.toContain(texto);
      }
      for (const pago of misPagosDe(respuesta)) {
        expect(Object.keys(pago).sort()).toEqual(['concepto', 'estado', 'fechaPago', 'id', 'monto', 'periodo']);
      }
    });

    it('criterio 20: un entrenador sin pagos recibe { pagos: [] }, aunque otro entrenador de la academia tenga pagos', async () => {
      await sembrarLosPagos();

      const respuesta = await misPagos(x.cookies.entrenador);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body).toEqual({ pagos: [] });
    });

    it('criterio 20: el otro entrenador (E2) ve solo su pago, con el mismo formato', async () => {
      const { deE2 } = await sembrarLosPagos();

      const respuesta = await misPagos(x.cookies.e2);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body).toEqual({
        pagos: [
          {
            id: deE2.id,
            periodo: '2026-11',
            monto: '1200.00',
            fechaPago: '2026-11-10',
            concepto: CONCEPTO_DE_E2,
            estado: 'CANCELADO',
          },
        ],
      });
    });
  });

  describe('el orden', () => {
    it('criterio 20: los pagos vienen por periodo descendente, fechaPago descendente y registradoEn descendente (como el listado del administrador)', async () => {
      const sembrar = (concepto: string, sobre: Record<string, unknown>) =>
        sembrarPagoExterno(A(), x.e1.id, registrante.id, { concepto, ...sobre });
      // Se siembran desordenados a propósito.
      const p4 = await sembrar('p4 mismo periodo, fecha anterior', { periodo: '2026-11-01', fecha_pago: '2026-11-02' });
      const p6 = await sembrar('p6 el más antiguo', { periodo: '2025-12-01', fecha_pago: '2025-12-31' });
      const p2 = await sembrar('p2 mismo periodo y fecha, registrado antes', {
        periodo: '2026-11-01',
        fecha_pago: '2026-11-10',
        registrado_en: REGISTRADO_EN,
        actualizado_en: REGISTRADO_EN,
      });
      const p1 = await sembrar('p1 el periodo más nuevo', { periodo: '2026-12-01', fecha_pago: '2026-11-05' });
      const p5 = await sembrar('p5 octubre', { periodo: '2026-10-01', fecha_pago: '2026-10-31' });
      const p3 = await sembrar('p3 mismo periodo y fecha, registrado después', {
        periodo: '2026-11-01',
        fecha_pago: '2026-11-10',
        registrado_en: enLima(HOY, '11:00'),
        actualizado_en: enLima(HOY, '11:00'),
      });

      const respuesta = await misPagos(x.cookies.e1);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(misPagosDe(respuesta).map((pago) => pago.id)).toEqual([p1.id, p3.id, p2.id, p4.id, p5.id, p6.id]);
    });
  });

  describe('lo que el administrador hace por la API se ve en «Mis pagos»', () => {
    it('criterio 20: un pago registrado por la API aparece como CANCELADO y, anulado, como ANULADO, sin el motivo', async () => {
      const registrado = await ctx.http.post(
        RUTA_PAGOS_ENTRENADORES,
        x.cookies.admin,
        cuerpoExterno(x.e1.id, { monto: '1200.5', concepto: 'Sueldo de noviembre' }),
      );
      expect(registrado.status, registrado.texto).toBe(201);
      const id = pagoDe(registrado).id;

      const antes = await misPagos(x.cookies.e1);
      expect(antes.body).toEqual({
        pagos: [
          {
            id,
            periodo: '2026-11',
            monto: '1200.50',
            fechaPago: '2026-11-10',
            concepto: 'Sueldo de noviembre',
            estado: 'CANCELADO',
          },
        ],
      });

      const anulado = await ctx.http.post(rutaAnulacion(id), x.cookies.admin, { motivo: TEXTO_DEL_MOTIVO });
      expect(anulado.status, anulado.texto).toBe(200);

      const despues = await misPagos(x.cookies.e1);
      expect(despues.status, despues.texto).toBe(200);
      expect(despues.body).toEqual({
        pagos: [
          {
            id,
            periodo: '2026-11',
            monto: '1200.50',
            fechaPago: '2026-11-10',
            concepto: 'Sueldo de noviembre',
            estado: 'ANULADO',
          },
        ],
      });
      expect(despues.texto).not.toContain(TEXTO_DEL_MOTIVO);
    });
  });

  describe('el entrenador desactivado (DR-9)', () => {
    it('criterio 20 (DR-9): no ve sus pagos mientras su cuenta esté inactiva (401 NO_AUTENTICADO) y, si se reactiva, los ve', async () => {
      const { externo } = await sembrarLosPagos();
      expect((await misPagos(x.cookies.e1)).status).toBe(200);

      await actualizarUsuario(A(), x.e1.id, { estado: 'INACTIVO' });
      const inactivo = await misPagos(x.cookies.e1);

      expect([inactivo.status, codigoDe(inactivo)], inactivo.texto).toEqual([401, 'NO_AUTENTICADO']);
      expect(inactivo.texto).not.toContain('Sueldo de noviembre');

      await actualizarUsuario(A(), x.e1.id, { estado: 'ACTIVO' });
      const reactivado = await misPagos(x.cookies.e1);

      expect(reactivado.status, reactivado.texto).toBe(200);
      expect(misPagosDe(reactivado).map((pago) => pago.id)).toContain(externo.id);
    });
  });
});
