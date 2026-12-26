// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import type { Objeto } from '../../utilidades/inscripciones';
import { aprobar } from '../cobro-039b/escenario';
import { type Escenario039c, irA, prepararEscenario039c, renovar } from '../cobro-039c/escenario';
import {
  type Alumna,
  alumnaCon,
  bloqueosDe,
  comprobarCuenta,
  cookieDeCuenta,
  cuerpo200,
  fichaDeCuenta,
  fijar,
  miCuenta,
} from './utilidades-a';
import {
  exigirAbierta,
  exigirBloqueada,
  exigirReactivada,
  exigirSinPago,
  pagoIdDe,
  reactivar,
  RUTA_APARTE,
} from './utilidades-b';

// Criterios 12, 18 y 19 (críticos, D-43 punto 20, DT-11; falla F1 de la ronda 1): los pagos en revisión no sirven para reactivar. Ana tiene enero de
// 2027 pagado, se bloquea el 16/02, paga febrero en efectivo el 20/02 (queda el bloqueo guardado) y nadie la reactiva. En marzo vuelve a deber: desde
// el 16/03, un Yape de marzo sin aprobar no basta para reactivar, ni para `pagoRecibido`, `puedeReactivar` o «Por reactivar». Con el Yape aprobado, o
// mientras no le toque estar bloqueada sin contar los pagos en revisión, sí se reactiva.

describe('043a: un pago en revisión no sirve para reactivar (criterios 12, 18 y 19)', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let ana: Alumna;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    ana = await bloqueadaQuePagoFebrero();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const auditorias = () => leerAuditoriaDeAcademia(esc.e.A.id, 'CUENTA_REACTIVADA');
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  const lecturaDeAna = async (): Promise<Objeto> => cuerpo200(await miCuenta(ctx, ana));
  const fichaDeAna = async (cookie: string): Promise<Objeto> =>
    cuerpo200(await fichaDeCuenta(ctx, cookie, ana.alumnoId));

  /** Los elementos de «Por reactivar» (la lista es un objeto con una sola colección y su `hayMas`). */
  async function porReactivar(cookie: string): Promise<string> {
    const cuerpo = cuerpo200(await ctx.http.get(RUTA_APARTE, { cookie }));
    const colecciones = Object.values(cuerpo['porReactivar'] as Objeto).filter(Array.isArray);
    expect(colecciones, '`porReactivar` trae una colección').toHaveLength(1);
    return JSON.stringify(colecciones[0]);
  }

  /** Las tres lecturas que dicen que ya se puede reactivar. La cuenta sigue bloqueada. */
  async function exigirListaParaReactivar(cookie: string): Promise<void> {
    await exigirBloqueada(ctx, cookieDeCuenta(ctx, ana));
    expect((await lecturaDeAna())['pagoRecibido'], 'pagoRecibido de mi-cuenta').toBe(true);
    expect((await fichaDeAna(cookie))['puedeReactivar'], 'puedeReactivar de la ficha').toBe(true);
    expect(await porReactivar(cookie), '«Por reactivar»').toContain(ana.alumnoId);
  }

  /** El 20/02, ya bloqueada, paga febrero en efectivo. Nadie la reactiva. */
  async function bloqueadaQuePagoFebrero(): Promise<Alumna> {
    const alumna = await alumnaCon(esc, ['2027-01']);
    const cookies = await irA(ctx, esc, '2027-02-20');
    await exigirBloqueada(ctx, cookieDeCuenta(ctx, alumna));
    const febrero = await renovar(ctx, esc, cookies.secretaria, alumna.alumnoId, { mes: '2027-02' });
    expect(febrero.status, febrero.texto.slice(0, 400)).toBe(201);
    expect((await bloqueosDe(esc.e.A.id)).map((f) => [f.alumno_id, f.reactivada_en])).toEqual([
      [alumna.alumnoId, null],
    ]);
    return alumna;
  }

  /** Recepción registra un Yape de `mes` ese día, sin aprobarlo. Devuelve el id del pago. */
  async function registrarYapeSinAprobar(dia: string, mes = '2027-03'): Promise<string> {
    const cookies = await irA(ctx, esc, dia);
    const registro = await renovar(ctx, esc, cookies.secretaria, ana.alumnoId, { mes, via: 'YAPE' });
    expect(registro.status, registro.texto.slice(0, 400)).toBe(201);
    return pagoIdDe(registro);
  }

  describe.each([
    ['registrado el 20/03, ya pasado el día 15', '2027-03-20'],
    ['registrado el 10/03, antes del día 16', '2027-03-10'],
  ])('Yape de marzo sin aprobar, %s, mirado el 20/03', (_caso, diaDelRegistro) => {
    let pagoId: string;
    beforeEach(async () => {
      pagoId = await registrarYapeSinAprobar(diaDelRegistro);
    });

    it('reactivar es 409 PAGO_EN_REVISION, sin escribir ni auditar, y el panel sigue en 403', async () => {
      const cookies = await irA(ctx, esc, '2027-03-20');
      const antes = await instantanea();

      exigirSinPago(await reactivar(ctx, cookies.secretaria, ana.alumnoId), 'PAGO_EN_REVISION');
      exigirSinPago(await reactivar(ctx, cookies.admin, ana.alumnoId), 'PAGO_EN_REVISION');

      expect(await instantanea()).toEqual(antes);
      expect(await auditorias()).toHaveLength(0);
      await exigirBloqueada(ctx, cookieDeCuenta(ctx, ana));
    });

    it('mi-cuenta dice pagoRecibido false y la ficha puedeReactivar false', async () => {
      const cookies = await irA(ctx, esc, '2027-03-20');

      const cuenta = await lecturaDeAna();
      const ficha = await fichaDeAna(cookies.secretaria);

      expect([cuenta['estado'], cuenta['pagoRecibido']]).toEqual(['BLOQUEADA', false]);
      expect([ficha['estado'], ficha['puedeReactivar']]).toEqual(['BLOQUEADA', false]);
      await exigirBloqueada(ctx, cookieDeCuenta(ctx, ana));
    });

    it('no sale en «Por reactivar»', async () => {
      const cookies = await irA(ctx, esc, '2027-03-20');

      expect(await porReactivar(cookies.secretaria)).not.toContain(ana.alumnoId);
    });

    it('al aprobar ese Yape: pagoRecibido true, sale en la lista y reactivar es 200', async () => {
      const cookies = await irA(ctx, esc, '2027-03-20');
      const aprobacion = await aprobar(ctx, cookies.secretaria, pagoId);
      expect(aprobacion.status, aprobacion.texto.slice(0, 300)).toBe(200);

      await exigirListaParaReactivar(cookies.secretaria);
      exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);

      await exigirAbierta(ctx, cookieDeCuenta(ctx, ana));
      expect(await auditorias()).toHaveLength(1);
      expect(await porReactivar(cookies.secretaria)).not.toContain(ana.alumnoId);
    });
  });

  it('el borde: con el Yape de marzo en revisión se puede hasta el 15/03 a las 23:59:59.999 y ya no el 16/03 a las 00:00', async () => {
    await registrarYapeSinAprobar('2027-03-10');

    fijar(ctx, '2027-03-15', '23:59:59.999');
    expect((await lecturaDeAna())['pagoRecibido'], '15/03 a las 23:59:59.999').toBe(true);

    const cookies = await irA(ctx, esc, '2027-03-16', '00:00:00.000');
    expect((await lecturaDeAna())['pagoRecibido'], '16/03 a las 00:00').toBe(false);
    exigirSinPago(await reactivar(ctx, cookies.secretaria, ana.alumnoId), 'PAGO_EN_REVISION');
    expect(await auditorias()).toHaveLength(0);
  });

  describe('lo que no cambia: el pago en revisión no impide reactivar a quien no le toca estar bloqueada', () => {
    it('con el mes en curso pagado y un Yape del mes siguiente en revisión, reactiva', async () => {
      await registrarYapeSinAprobar('2027-02-20');
      const cookies = await irA(ctx, esc, '2027-02-20');

      await exigirListaParaReactivar(cookies.secretaria);
      exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);

      await comprobarCuenta(ctx, ana, 'SIN_AVISO');
      expect(await auditorias()).toHaveLength(1);
    });

    it('el 10/03, con menos de 16 días de la nueva deuda y un Yape de marzo en revisión, reactiva', async () => {
      await registrarYapeSinAprobar('2027-03-10');
      const cookies = await irA(ctx, esc, '2027-03-10');

      await exigirListaParaReactivar(cookies.secretaria);
      exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);

      await comprobarCuenta(ctx, ana, 'EN_REVISION');
      expect(await auditorias()).toHaveLength(1);
    });
  });
});
