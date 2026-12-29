// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sembrarCobro, sembrarPagoPendiente } from '../../utilidades/cobros';
import { en } from '../../utilidades/escenario-asistencia';
import { enLima } from '../../utilidades/caja';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { crearAlumnoSolo } from '../../utilidades/inscripciones';
import { crearUsuarioDePrueba } from '../../utilidades/usuarios';
import { alumnoCon, type Escenario039c, prepararEscenario039c } from '../cobro-039c/escenario';
import {
  alumnaCon,
  bloqueosDe,
  comprobarCuenta,
  cookieDeCuenta,
  type CuentaDeAlumno,
  cuerpo200,
  darCuenta,
  type EstadoDeCuenta,
  fichaDeCuenta,
  fijar,
  liberar,
  miCuenta,
  miPanel,
} from './utilidades-a';

// Criterios 3 y 4 (críticos, D-43 punto 20, 039 criterio 46): el último día cubierto (L) es el último día del último mes pagado, también si es futuro; sin ningún mes pagado porque se le liberaron todos, el día de Lima de la última liberación; sin
// nada de eso, no hay L. Quien nunca pagó, un INACTIVO, una cuenta sin alumno y un alumno sin meses no se bloquean.

type Paso = [dia: string, hora: string, estado: EstadoDeCuenta, dias: number | null];

describe('043a: meses futuros, huecos, liberados y quien no debe (criterios 3 y 4)', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function recorrer(cuenta: CuentaDeAlumno, pasos: readonly Paso[]): Promise<void> {
    for (const [dia, hora, estado, dias] of pasos) {
      fijar(ctx, dia, hora);
      await comprobarCuenta(ctx, cuenta, estado, dias);
    }
  }

  const admin = (dia: string, hora = '10:00') => en(ctx, esc, enLima(dia, hora)).admin;

  describe('criterio 3: meses futuros y huecos', () => {
    it('con enero y marzo pagados, febrero no avisa y el perfil dice cuándo empieza marzo; L es el 31/03 y se bloquea el 16/04', async () => {
      const ana = await alumnaCon(esc, ['2027-01', '2027-03']);

      for (const [dia, hora] of [
        ['2027-02-01', '00:00:00.000'],
        ['2027-02-16', '00:00:00.000'],
        ['2027-02-28', '23:59:59.999'],
      ] as const) {
        fijar(ctx, dia, hora);
        const cuenta = await comprobarCuenta(ctx, ana, 'SIN_AVISO');
        expect(cuenta['pagadoHasta'], `${dia}: pagadoHasta de la 039`).toBe('2027-01-31');
        const panel = cuerpo200(await miPanel(ctx, ana));
        expect(panel['mensualidad'], `${dia}: próximo mes en el panel`).toMatchObject({ proximoInicio: '2027-03-01' });
      }

      await recorrer(ana, [
        ['2027-03-01', '10:00', 'SIN_AVISO', null],
        ['2027-03-31', '23:59:59.999', 'SIN_AVISO', null],
        ['2027-04-01', '00:00:00.000', 'RENUEVA', null],
        ['2027-04-13', '10:00', 'POR_BLOQUEAR', 3],
        ['2027-04-15', '23:59:59.999', 'POR_BLOQUEAR', 1],
        ['2027-04-16', '00:00:00.000', 'BLOQUEADA', null],
      ]);
    });

    it('con solo marzo pagado, en enero y febrero no hay aviso', async () => {
      const ana = await alumnaCon(esc, ['2027-03']);

      await recorrer(ana, [
        ['2027-01-01', '00:00:00.000', 'SIN_AVISO', null],
        ['2027-01-20', '10:00', 'SIN_AVISO', null],
        ['2027-02-28', '23:59:59.999', 'SIN_AVISO', null],
        ['2027-04-16', '00:00:00.000', 'BLOQUEADA', null],
      ]);
    });

    it('con enero a marzo pagados no hay nada hasta el 01/04', async () => {
      const ana = await alumnaCon(esc, ['2027-01', '2027-02', '2027-03']);

      await recorrer(ana, [
        ['2027-02-16', '10:00', 'SIN_AVISO', null],
        ['2027-03-31', '23:59:59.999', 'SIN_AVISO', null],
        ['2027-04-01', '00:00:00.000', 'RENUEVA', null],
      ]);
    });
  });

  describe('criterio 4: quien no debe por otra razón, y los liberados', () => {
    it('a) quien nunca pagó es CLIENTE: la ficha no tiene estado de cuenta (404)', async () => {
      const cliente = await crearAlumnoSolo(esc.e.A.id);
      const pagada = await alumnaCon(esc, ['2027-01']);
      const cookies = en(ctx, esc, enLima('2027-03-20', '10:00'));

      const delCliente = await fichaDeCuenta(ctx, cookies.secretaria, cliente);
      const deLaPagada = await fichaDeCuenta(ctx, cookies.secretaria, pagada.alumnoId);

      expect([delCliente.status, delCliente.body?.['codigo']]).toEqual([404, 'NO_ENCONTRADO']);
      // Control: la ruta existe y responde para quien sí pagó.
      expect(cuerpo200(deLaPagada)).toMatchObject({ estado: 'BLOQUEADA' });
    });

    it('b) marzo pagado y liberado el 05/02: sin meses pagados, L es el 05/02 y se bloquea el 21/02', async () => {
      const ana = await alumnaCon(esc, ['2027-03']);
      fijar(ctx, '2027-02-05');
      await comprobarCuenta(ctx, ana, 'SIN_AVISO');

      await liberar(ctx, admin('2027-02-05'), ana.alumnoId, '2027-03');

      await recorrer(ana, [
        ['2027-02-05', '23:59:59.999', 'SIN_AVISO', null],
        ['2027-02-06', '00:00:00.000', 'RENUEVA', null],
        ['2027-02-17', '10:00', 'RENUEVA', null],
        ['2027-02-18', '10:00', 'POR_BLOQUEAR', 3],
        ['2027-02-20', '23:59:59.999', 'POR_BLOQUEAR', 1],
        ['2027-02-21', '00:00:00.000', 'BLOQUEADA', null],
      ]);
      // Liberar solo acerca el bloqueo: no lo guarda.
      expect(await bloqueosDe(esc.e.A.id)).toEqual([]);
    });

    it('b) se cuenta el día de Lima de la liberación: liberar el 05/02 a las 23:30 (ya 06/02 en UTC) también bloquea el 21/02', async () => {
      const ana = await alumnaCon(esc, ['2027-03']);

      await liberar(ctx, admin('2027-02-05', '23:30'), ana.alumnoId, '2027-03');

      await recorrer(ana, [
        ['2027-02-06', '00:00:00.000', 'RENUEVA', null],
        ['2027-02-20', '23:59:59.999', 'POR_BLOQUEAR', 1],
        ['2027-02-21', '00:00:00.000', 'BLOQUEADA', null],
      ]);
    });

    it('b) con dos liberaciones, cuenta desde la última', async () => {
      const ana = await alumnaCon(esc, ['2027-03', '2027-04']);
      await liberar(ctx, admin('2027-02-02'), ana.alumnoId, '2027-04');
      await liberar(ctx, admin('2027-02-05'), ana.alumnoId, '2027-03');

      await recorrer(ana, [
        ['2027-02-18', '10:00', 'POR_BLOQUEAR', 3],
        ['2027-02-20', '23:59:59.999', 'POR_BLOQUEAR', 1],
        ['2027-02-21', '00:00:00.000', 'BLOQUEADA', null],
      ]);
    });

    it('c) con enero pagado y marzo liberado el 20/02, L vuelve a ser el 31/01 y la cuenta queda bloqueada en ese momento', async () => {
      const ana = await alumnaCon(esc, ['2027-01', '2027-03']);
      fijar(ctx, '2027-02-20');
      await comprobarCuenta(ctx, ana, 'SIN_AVISO');

      await liberar(ctx, admin('2027-02-20'), ana.alumnoId, '2027-03');

      fijar(ctx, '2027-02-20');
      await comprobarCuenta(ctx, ana, 'BLOQUEADA');
      expect(await bloqueosDe(esc.e.A.id)).toEqual([]);
    });

    it('d) un INACTIVO no tiene aviso ni bloqueo y ve su panel como hoy', async () => {
      const ana = await alumnaCon(esc, ['2027-01']);
      await cambiarAlumno(esc.e.A.id, ana.alumnoId, { estado: 'INACTIVO' });

      await recorrer(ana, [
        ['2027-02-05', '10:00', 'SIN_AVISO', null],
        ['2027-02-14', '10:00', 'SIN_AVISO', null],
        ['2027-02-16', '00:00:00.000', 'SIN_AVISO', null],
        ['2027-06-20', '10:00', 'SIN_AVISO', null],
      ]);
    });

    it('e) una cuenta ALUMNO sin alumno no se bloquea: el panel responde lo de hoy (404)', async () => {
      const usuario = await crearUsuarioDePrueba({ academiaId: esc.e.A.id, rol: 'ALUMNO' });
      const cuenta = { usuarioId: usuario.id, academiaId: esc.e.A.id };
      fijar(ctx, '2027-03-20');

      const panel = await miPanel(ctx, cuenta);
      const carnet = await ctx.http.get('/api/mi-carnet', { cookie: cookieDeCuenta(ctx, cuenta) });
      const estado = await miCuenta(ctx, cuenta);

      expect([panel.status, panel.body?.['codigo']]).toEqual([404, 'NO_ENCONTRADO']);
      expect([carnet.status, carnet.body?.['codigo']]).toEqual([404, 'NO_ENCONTRADO']);
      // La spec no dice si `mi-cuenta` sin alumno es el 404 de siempre o un 200 sin aviso: nunca un bloqueo. La ruta existe (no es el 404 de una ruta inexistente: el control de abajo).
      expect([200, 404], estado.texto).toContain(estado.status);
      if (estado.status === 200) expect(estado.body).toMatchObject({ estado: 'SIN_AVISO' });
      const conAlumno = await alumnaCon(esc, ['2027-03']);
      expect((await miCuenta(ctx, conAlumno)).status, 'control: mi-cuenta existe').toBe(200);
    });

    it('e) un alumno sin ningún mes pagado ni liberado no se bloquea y sus rutas responden lo de hoy', async () => {
      const titular = await alumnoCon(esc, { pagados: ['2027-01'] });
      // Se le deja sin ningún mes pagado: el que tenía queda cancelado sin liberación (como un comprobante rechazado).
      const { dni, alumnoId } = titular;
      const otro = await sembrarCobro({
        academiaId: esc.e.A.id,
        planId: esc.plan100.id,
        claseIds: [esc.lunes07.id],
        desde: { anio: 2027, mes: 1 },
        meses: 1,
        conSolicitud: false,
        estado: 'CANCELADA',
      });
      const sinPagos = await darCuenta(esc.e.A.id, otro.alumnoId, otro.dni);
      const conPagos = await darCuenta(esc.e.A.id, alumnoId, dni);

      for (const dia of ['2027-02-13', '2027-02-16', '2027-06-20']) {
        fijar(ctx, dia);
        const cuerpo = await comprobarCuenta(ctx, sinPagos, 'SIN_AVISO');
        expect(cuerpo['pagadoHasta'], `${dia}: pagadoHasta`).toBeNull();
      }
      // Control: la misma fecha sí avisa a quien tiene un mes pagado.
      fijar(ctx, '2027-02-13');
      await comprobarCuenta(ctx, conPagos, 'POR_BLOQUEAR', 3);
    });

    it('e) con un único mes en verificación (sin L) no hay aviso: no hay deuda que revisar', async () => {
      const pendiente = await sembrarCobro({
        academiaId: esc.e.A.id,
        planId: esc.plan100.id,
        claseIds: [esc.lunes07.id],
        desde: { anio: 2027, mes: 2 },
        meses: 1,
        conSolicitud: false,
        estado: 'RESERVADA',
        estadoAlumno: 'ALUMNO_ACTIVO',
      });
      await sembrarPagoPendiente(pendiente, { fechaOperacion: '2027-02-10' });
      const ana = await darCuenta(esc.e.A.id, pendiente.alumnoId, pendiente.dni);

      fijar(ctx, '2027-02-20');

      await comprobarCuenta(ctx, ana, 'SIN_AVISO');
    });
  });
});
