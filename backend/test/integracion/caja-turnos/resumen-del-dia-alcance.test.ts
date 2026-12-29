// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 040 (spec 040-cierre-caja, criterio 18): los totales exactos del día suman los declarados y diferencias de Yape y transferencia, la diferencia total y las cajas que no cuadran. No se quitó ni se cambió nada más.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AYER,
  type CajaDePrueba,
  codigoDe,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearEscenarioDeCaja,
  type EscenarioCaja,
  HOY,
  instantaneaDeCaja,
  retenerCaja,
  retenerUsuarios,
} from '../../utilidades/caja';
import { type AppHistorial, crearAppHistorial } from '../../utilidades/caja-historial';
import {
  exigirRutaDeResumenDelDia,
  idsDeResumen,
  personaDe,
  resumenDe,
  RUTA_RESUMEN_DEL_DIA,
  rutaResumen,
  TOTALES_VACIOS,
  type TotalesDelDiaApi,
  sembrarCajaDelDia,
} from '../../utilidades/caja-resumen-del-dia';
import { insertarAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { abrirRetenedor, conLimite } from '../../utilidades/planes-clases';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  actualizarUsuario,
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
} from '../../utilidades/usuarios';

// Criterio 35 (crítico, sección 2.1, D-23, D-29, D-39 punto 4) y la parte de permisos del 34: `GET /api/cajas/resumen-del-dia?fecha=AAAA-MM-DD` (permiso VER_REPORTES_FINANCIEROS, declarada antes de
//   `GET /api/cajas/{id}`).
//   - El ADMIN de A ve todas las cajas de A del día; la secretaria S1 ve solo las suyas (las que abrió y las que cerró alguna vez: la misma función de alcance del criterio 30) y sus totales son solo de
//     las suyas; nunca aparece una caja de B, aunque tenga la misma fecha ni cambiando `academiaId` en la dirección.
//   - ENTRENADOR y ALUMNO reciben 403 SIN_PERMISO (el permiso se comprueba antes que la consulta); sin sesión, 401; la sesión de plataforma del Superadmin, 401 (D-29).
//   - `HEAD` responde 404 como en las demás rutas de la caja (criterio 50 de 006).
//   - Lectura sin bloqueos, sin escritura y sin auditoría.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';

describe('el resumen del día: alcance, aislamiento y permisos (criterios 34 y 35)', () => {
  let ctx: AppHistorial;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  const cajas: Record<string, CajaDePrueba> = {};

  beforeAll(async () => {
    ctx = await crearAppHistorial();
  });
  beforeEach(async () => {
    exigirRutaDeResumenDelDia(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    const alumno = await crearAlumnoDeCaja(e.A.id);
    const alumnoDeB = await crearAlumnoDeCaja(e.B.id);
    const s1 = e.secretariaA.id;
    const s2 = e.secretariaA2.id;
    // De ayer: una caja cerrada de S1 y una caja abierta del administrador (pendiente de cierre). Se siembran primero: S1 no puede tener otra abierta mientras tanto.
    cajas['ayerS1'] = await sembrarCajaDelDia(e.A.id, s1, {
      fecha: AYER,
      abiertaA: '08:00',
      montoInicial: '60.00',
      cierre: { por: s1 },
    });
    cajas['ayerAdmin'] = await sembrarCajaDelDia(e.A.id, e.adminA.id, {
      fecha: AYER,
      abiertaA: '09:00',
      montoInicial: '10.00',
    });
    // Las cajas de hoy de A (S1 = secretariaA, S2 = secretariaA2, AD2 = adminA2), sembradas sin el orden de apertura:
    //   c1 (07:00) la abrió y la cerró S1: inicial 100.00, cobro en efectivo de 42.00, egreso de 10.00, declara 130.00 (faltante de 2.00).
    //   c3 (08:00) la abrió S2 y la cerró el administrador: inicial 70.00, transferencia de 120.00, cuadra.
    //   c2 (07:30) la abrió S2 y la cerró S1 (un cierre anterior al cambio): inicial 50.00, Yape de 88.00, cuadra.
    //   c7 (08:30) la abrió S1 y sigue abierta: inicial 200.00, cobro en efectivo de 8.50.
    //   c4 (09:00) la abrió S2 y sigue abierta: inicial 20.00, egreso de 5.00.   c5 (09:15) la abrió AD2 y sigue abierta: inicial 30.00.
    cajas['c1'] = await sembrarCajaDelDia(e.A.id, s1, {
      abiertaA: '07:00',
      montoInicial: '100.00',
      alumnoId: alumno.id,
      ingresos: [{ monto: '42.00' }],
      egresos: ['10.00'],
      cierre: { por: s1, montoDeclarado: '130.00' },
    });
    cajas['c3'] = await sembrarCajaDelDia(e.A.id, s2, {
      abiertaA: '08:00',
      montoInicial: '70.00',
      alumnoId: alumno.id,
      ingresos: [{ monto: '120.00', metodo: 'TRANSFERENCIA' }],
      cierre: { por: e.adminA.id },
    });
    cajas['c2'] = await sembrarCajaDelDia(e.A.id, s2, {
      abiertaA: '07:30',
      montoInicial: '50.00',
      alumnoId: alumno.id,
      ingresos: [{ monto: '88.00', metodo: 'YAPE' }],
      cierre: { por: s1 },
    });
    cajas['c7'] = await sembrarCajaDelDia(e.A.id, s1, {
      abiertaA: '08:30',
      montoInicial: '200.00',
      alumnoId: alumno.id,
      ingresos: [{ monto: '8.50' }],
    });
    cajas['c5'] = await sembrarCajaDelDia(e.A.id, e.adminA2.id, { abiertaA: '09:15', montoInicial: '30.00' });
    cajas['c4'] = await sembrarCajaDelDia(e.A.id, s2, { abiertaA: '09:00', montoInicial: '20.00', egresos: ['5.00'] });
    // La academia B, con la misma fecha y montos que no se parecen a los de A.
    cajas['deB1'] = await sembrarCajaDelDia(e.B.id, e.secretariaB.id, {
      abiertaA: '08:00',
      montoInicial: '999.00',
      alumnoId: alumnoDeB.id,
      ingresos: [{ monto: '55.00' }],
      cierre: { por: e.adminB.id, montoDeclarado: '900.00' },
    });
    cajas['deB2'] = await sembrarCajaDelDia(e.B.id, e.adminB.id, { abiertaA: '09:00', montoInicial: '777.00' });
    // Un día en que solo B tiene una caja.
    cajas['deB3'] = await sembrarCajaDelDia(e.B.id, e.secretariaB.id, {
      fecha: '2026-11-03',
      abiertaA: '08:00',
      montoInicial: '321.00',
      cierre: { por: e.secretariaB.id },
    });
    await insertarAuditoria(e.A.id, 'ACCION_PREVIA_A');
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const id = (nombre: string): string => (cajas[nombre] as CajaDePrueba).id;
  const ids = (...nombres: string[]): string[] => nombres.map(id);
  async function estado() {
    return {
      cajasA: await instantaneaDeCaja(e.A.id),
      cajasB: await instantaneaDeCaja(e.B.id),
      auditoriaA: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
      auditoriaB: JSON.stringify(await leerAuditoriaDeAcademia(e.B.id)),
    };
  }

  const TOTALES_ADMIN: TotalesDelDiaApi = {
    montoInicial: '470.00',
    ingresos: { efectivo: '50.50', yape: '88.00', transferencia: '120.00' },
    egresos: { efectivo: '15.00' },
    esperado: { efectivo: '505.50', yape: '88.00', transferencia: '120.00' },
    declarado: '250.00',
    diferencia: '-2.00',
    declaradoYape: '88.00',
    declaradoTransferencia: '120.00',
    diferenciaYape: '0.00',
    diferenciaTransferencia: '0.00',
    diferenciaTotal: '-2.00',
    cajasConDiferencia: 1,
    cajasAbiertas: 3,
    cajasCerradas: 3,
  };
  const TOTALES_S1: TotalesDelDiaApi = {
    montoInicial: '350.00',
    ingresos: { efectivo: '50.50', yape: '88.00', transferencia: '0.00' },
    egresos: { efectivo: '10.00' },
    esperado: { efectivo: '390.50', yape: '88.00', transferencia: '0.00' },
    declarado: '180.00',
    diferencia: '-2.00',
    declaradoYape: '88.00',
    declaradoTransferencia: '0.00',
    diferenciaYape: '0.00',
    diferenciaTransferencia: '0.00',
    diferenciaTotal: '-2.00',
    cajasConDiferencia: 1,
    cajasAbiertas: 1,
    cajasCerradas: 2,
  };
  const TOTALES_S2: TotalesDelDiaApi = {
    montoInicial: '140.00',
    ingresos: { efectivo: '0.00', yape: '88.00', transferencia: '120.00' },
    egresos: { efectivo: '5.00' },
    esperado: { efectivo: '135.00', yape: '88.00', transferencia: '120.00' },
    declarado: '120.00',
    diferencia: '0.00',
    declaradoYape: '88.00',
    declaradoTransferencia: '120.00',
    diferenciaYape: '0.00',
    diferenciaTransferencia: '0.00',
    diferenciaTotal: '0.00',
    cajasConDiferencia: 0,
    cajasAbiertas: 1,
    cajasCerradas: 2,
  };

  describe('el alcance por rol (criterio 35)', () => {
    it('criterio 35: el ADMIN de A ve todas las cajas de A del día, ordenadas por la hora de apertura, y los totales de todas', async () => {
      const respuesta = await ctx.http.get(rutaResumen(HOY), cookies.admin);

      const resumen = resumenDe(respuesta);
      expect(resumen.fecha).toBe(HOY);
      expect(resumen.cajas.map((caja) => caja.id)).toEqual(ids('c1', 'c2', 'c3', 'c7', 'c4', 'c5'));
      expect(resumen.totales).toEqual(TOTALES_ADMIN);
      expect(respuesta.cacheControl).toBe('no-store');
    });

    it('criterio 35: otro ADMIN de A ve exactamente lo mismo que el primero (el alcance es del rol, no de quien abrió)', async () => {
      const delPrimero = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));
      const delSegundo = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin2));

      expect(delSegundo).toEqual(delPrimero);
    });

    it('criterio 35: S1 ve solo las suyas (c1, c7: las que abrió; c2: la que cerró alguna vez) y sus totales son solo de esas tres', async () => {
      const respuesta = await ctx.http.get(rutaResumen(HOY), cookies.secretaria);

      const resumen = resumenDe(respuesta);
      expect(resumen.cajas.map((caja) => caja.id)).toEqual(ids('c1', 'c2', 'c7'));
      expect(resumen.totales).toEqual(TOTALES_S1);
    });

    it('criterio 35: S2 ve las que abrió (c2, c3, c4), también la que cerró el administrador y la que cerró S1, y nada de lo de S1 ni del administrador', async () => {
      const respuesta = await ctx.http.get(rutaResumen(HOY), cookies.secretaria2);

      const resumen = resumenDe(respuesta);
      expect(resumen.cajas.map((caja) => caja.id)).toEqual(ids('c2', 'c3', 'c4'));
      expect(resumen.totales).toEqual(TOTALES_S2);
    });

    it('criterio 35: de cada caja que ve S1 salen los montos de toda la caja, no solo de lo que ella registró (c2 es de S2 y trae su Yape y su monto inicial)', async () => {
      const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.secretaria));

      const c2 = resumen.cajas.find((caja) => caja.id === id('c2'));
      expect(c2).toMatchObject({
        abiertaPor: personaDe(e.secretariaA2),
        montoInicial: '50.00',
        ingresos: { efectivo: '0.00', yape: '88.00', transferencia: '0.00' },
        esperado: { efectivo: '50.00', yape: '88.00', transferencia: '0.00' },
        cierre: { cerradoPor: personaDe(e.secretariaA) },
      });
    });

    it('criterio 35: la secretaria no ve la caja de otra persona ni la abierta del administrador, ni siquiera la de hoy, y su resumen de ayer solo trae la suya', async () => {
      const deHoy = idsDeResumen(await ctx.http.get(rutaResumen(HOY), cookies.secretaria));
      const deAyer = resumenDe(await ctx.http.get(rutaResumen(AYER), cookies.secretaria));

      for (const ajena of ids('c3', 'c4', 'c5', 'ayerAdmin')) expect(deHoy).not.toContain(ajena);
      expect(deAyer.cajas.map((caja) => caja.id)).toEqual(ids('ayerS1'));
      expect(deAyer.totales).toMatchObject({ montoInicial: '60.00', cajasAbiertas: 0, cajasCerradas: 1 });
    });

    it('criterio 35: el ADMIN ve de ayer su caja abierta pendiente (de otro día) y la cerrada de S1; S2, que no tiene cajas ese día, ve un día vacío', async () => {
      const delAdmin = resumenDe(await ctx.http.get(rutaResumen(AYER), cookies.admin));
      const deS2 = resumenDe(await ctx.http.get(rutaResumen(AYER), cookies.secretaria2));

      expect(delAdmin.cajas.map((caja) => caja.id)).toEqual(ids('ayerS1', 'ayerAdmin'));
      expect(delAdmin.cajas.map((caja) => caja.estado)).toEqual(['CERRADA', 'ABIERTA']);
      expect(delAdmin.cajas[1]?.deOtroDia).toBe(true);
      expect(deS2).toEqual({ fecha: AYER, cajas: [], totales: TOTALES_VACIOS });
    });

    it('criterio 35: una caja abierta de hoy es de hoy (deOtroDia false) y su cierre es null; la cerrada trae su cierre', async () => {
      const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));

      for (const caja of resumen.cajas) {
        expect(caja.deOtroDia, caja.id).toBe(false);
        expect(caja.cierre === null, caja.id).toBe(caja.estado === 'ABIERTA');
      }
    });
  });

  describe('el aislamiento entre academias (criterio 35, D-23)', () => {
    it('criterio 35: el ADMIN de B solo ve las dos cajas de B de hoy, con sus montos, y nunca una de A', async () => {
      const respuesta = await ctx.http.get(rutaResumen(HOY), cookies.adminB);

      const resumen = resumenDe(respuesta);
      expect(resumen.cajas.map((caja) => caja.id)).toEqual(ids('deB1', 'deB2'));
      expect(resumen.totales).toMatchObject({
        montoInicial: '1776.00',
        declarado: '900.00',
        diferencia: '-154.00',
        cajasAbiertas: 1,
        cajasCerradas: 1,
      });
      for (const nombre of ['c1', 'c2', 'c3', 'c4', 'c5', 'c7']) expect(respuesta.texto).not.toContain(id(nombre));
    });

    it('criterio 35: la secretaria de B ve solo la suya (la abrió la secretaria de B y la cerró el administrador de B)', async () => {
      const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.secretariaB));

      expect(resumen.cajas.map((caja) => caja.id)).toEqual(ids('deB1'));
      expect(resumen.totales).toMatchObject({ montoInicial: '999.00', cajasAbiertas: 0, cajasCerradas: 1 });
    });

    it('criterio 35: con el identificador de la academia B en la dirección (academiaId), o en otros parámetros, el ADMIN de A recibe exactamente lo suyo', async () => {
      const normal = await ctx.http.get(rutaResumen(HOY), cookies.admin);

      for (const extra of [
        `&academiaId=${e.B.id}`,
        `&academia_id=${e.B.id}`,
        `&abiertaPor=${e.adminB.id}`,
        `&usuarioId=${e.secretariaB.id}`,
        '&otro=x',
      ]) {
        const respuesta = await ctx.http.get(`${rutaResumen(HOY)}${extra}`, cookies.admin);

        expect(respuesta.status, `${extra}: ${respuesta.texto}`).toBe(200);
        expect(respuesta.body, extra).toEqual(normal.body);
        expect(respuesta.texto).not.toContain(id('deB1'));
        expect(respuesta.texto).not.toContain(id('deB2'));
      }
      const sinFecha = await ctx.http.get(`${RUTA_RESUMEN_DEL_DIA}?academiaId=${e.B.id}`, cookies.admin);
      expect(resumenDe(sinFecha).fecha).toBe(HOY);
      expect(idsDeResumen(sinFecha)).toEqual(ids('c1', 'c2', 'c3', 'c7', 'c4', 'c5'));
    });

    it('criterio 35: las personas del resumen de A son de A y nunca salen datos de B ni DNI', async () => {
      const respuesta = await ctx.http.get(rutaResumen(HOY), cookies.admin);

      for (const usuario of [e.adminB, e.secretariaB]) {
        expect(respuesta.texto).not.toContain(usuario.id);
        expect(respuesta.texto).not.toContain(usuario.dni);
      }
      for (const usuario of [e.adminA, e.adminA2, e.secretariaA, e.secretariaA2])
        expect(respuesta.texto).not.toContain(usuario.dni);
    });

    it('criterio 35: un día en que solo hay una caja de B responde vacío al ADMIN de A (con totales en cero) y a B su caja', async () => {
      const deA = resumenDe(await ctx.http.get(rutaResumen('2026-11-03'), cookies.admin));
      const deB = resumenDe(await ctx.http.get(rutaResumen('2026-11-03'), cookies.adminB));

      expect(deA).toEqual({ fecha: '2026-11-03', cajas: [], totales: TOTALES_VACIOS });
      expect(deB.cajas.map((caja) => caja.id)).toEqual(ids('deB3'));
    });
  });

  describe('los permisos y la sesión (criterios 34 y 35)', () => {
    it.each(['entrenador', 'alumno'] as Rol[])(
      'criterio 35: el rol %s recibe 403 SIN_PERMISO, con una fecha válida, sin fecha, con una fecha inválida o futura (el permiso va antes que la consulta), sin datos y sin escribir ni auditar',
      async (rol) => {
        const antes = await estado();

        for (const direccion of [
          rutaResumen(HOY),
          rutaResumen(),
          rutaResumen('basura'),
          rutaResumen('2099-12-31'),
          `${rutaResumen(HOY)}&academiaId=${e.B.id}`,
        ]) {
          const respuesta = await ctx.http.get(direccion, cookies[rol]);

          expect(respuesta.status, `${direccion}: ${respuesta.texto}`).toBe(403);
          expect(codigoDe(respuesta)).toBe('SIN_PERMISO');
          expect(respuesta.cacheControl).toBe('no-store');
          expect(respuesta.texto).not.toMatch(/"cajas":|"totales":|montoInicial/);
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 34: ADMIN y SECRETARIA tienen permiso: ni 401 ni 403, con la ruta sin fecha también', async () => {
      for (const cookie of [cookies.admin, cookies.secretaria]) {
        const respuesta = await ctx.http.get(rutaResumen(), cookie);

        expect(respuesta.status, respuesta.texto).toBe(200);
      }
    });

    it('criterio 35: sin sesión o con un token falso responde 401 NO_AUTENTICADO, también con una fecha inválida, y no escribe nada', async () => {
      const antes = await estado();

      for (const cookie of [undefined, 'aq_sesion=no-es-un-token']) {
        for (const direccion of [rutaResumen(HOY), rutaResumen(), rutaResumen('basura')]) {
          const respuesta = await ctx.http.get(direccion, cookie);

          expect(respuesta.status, `${direccion}: ${respuesta.texto}`).toBe(401);
          expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
        }
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 35: la sesión de plataforma del Superadmin (aq_plataforma) responde 401 NO_AUTENTICADO: el Superadmin no ve los datos internos de las academias (D-29)', async () => {
      const respuesta = await ctx.http.get(rutaResumen(HOY), cookieDeSesion(e.superadmin, AHORA_PRUEBAS));

      expect(respuesta.status, respuesta.texto).toBe(401);
      expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
      expect(respuesta.texto).not.toMatch(/"cajas":|"totales":/);
    });

    it('criterio 34: con el cambio de contraseña pendiente responde 403 CAMBIO_DE_CLAVE_OBLIGATORIO, y con la academia suspendida, 403 ACADEMIA_SUSPENDIDA', async () => {
      const pendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', debeCambiarClave: true });

      const delPendiente = await ctx.http.get(rutaResumen(HOY), cookieDeUsuario(pendiente, AHORA_PRUEBAS));
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      const delAdmin = await ctx.http.get(rutaResumen(HOY), cookies.admin);
      const delaSecretaria = await ctx.http.get(rutaResumen(HOY), cookies.secretaria);

      expect([delPendiente.status, codigoDe(delPendiente)]).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
      expect([delAdmin.status, codigoDe(delAdmin)]).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
      expect([delaSecretaria.status, codigoDe(delaSecretaria)]).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
      expect(delAdmin.texto).not.toMatch(/"cajas":|"totales":/);
    });
  });

  describe('HEAD y la ruta antes de {id} (criterio 34, criterio 50 de 006)', () => {
    it.each(['admin', 'secretaria', 'entrenador', 'alumno'] as Rol[])(
      'criterio 35: HEAD sobre el resumen con la sesión de %s responde 404 con el JSON de error de siempre y sin cuerpo, con fecha, sin fecha, con barra final y con mayúsculas, sin escribir ni auditar',
      async (rol) => {
        const antes = await estado();

        for (const direccion of [
          rutaResumen(HOY),
          rutaResumen(),
          rutaResumen('basura'),
          '/api/cajas/resumen-del-dia/',
          '/api/Cajas/Resumen-Del-Dia',
          `/api/CAJAS/RESUMEN-DEL-DIA?fecha=${HOY}`,
        ]) {
          const respuesta = await ctx.http.enviar('HEAD', direccion, cookies[rol]);

          expect(respuesta.status, `HEAD ${direccion}`).toBe(404);
          expect(respuesta.headers.get('content-type'), `HEAD ${direccion}`).toContain('application/json');
          expect(respuesta.cacheControl, `HEAD ${direccion}`).toBe('no-store');
          expect(respuesta.cuerpo.length, `HEAD ${direccion}`).toBe(0);
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 35: HEAD responde lo mismo que PATCH sobre la misma dirección: 401 sin sesión y 404 con sesión', async () => {
      for (const [cookie, esperado] of [
        [undefined, 401],
        [cookies.admin, 404],
      ] as const) {
        const delHead = await ctx.http.enviar('HEAD', rutaResumen(HOY), cookie);
        const delPatch = await ctx.http.enviar('PATCH', rutaResumen(HOY), cookie, {});

        expect(delPatch.status).toBe(esperado);
        expect(delHead.status).toBe(delPatch.status);
        expect(delHead.headers.get('content-type')).toBe(delPatch.headers.get('content-type'));
      }
    });

    it('criterio 34: el GET del resumen no se confunde con un id: responde 200 y no el 404 NO_ENCONTRADO de GET /api/cajas/{id}', async () => {
      const respuesta = await ctx.http.get(rutaResumen(HOY), cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(codigoDe(respuesta)).toBeUndefined();
      expect(respuesta.body).toHaveProperty('totales');
      const detalle = await ctx.http.get(`/api/cajas/${id('c1')}`, cookies.admin);
      expect(detalle.status, detalle.texto).toBe(200);
      expect((detalle.body?.['caja'] as { id: string }).id).toBe(id('c1'));
    });

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
      'criterio 34: %s sobre el resumen no existe (404 NO_ENCONTRADO) para el administrador, sin escribir ni auditar',
      async (metodo) => {
        const antes = await estado();

        const respuesta = await ctx.http.enviar(metodo, rutaResumen(HOY), cookies.admin, {});

        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
        expect(await estado()).toEqual(antes);
      },
    );
  });

  describe('lectura sin bloqueos, sin escritura y sin auditoría (criterio 34)', () => {
    it('criterio 34: repetido por cada rol con permiso, el resumen deja las cajas, los movimientos, los cierres y la auditoría exactamente como estaban', async () => {
      const antes = await estado();

      for (const cookie of [cookies.admin, cookies.secretaria, cookies.secretaria2, cookies.admin2]) {
        for (const direccion of [rutaResumen(), rutaResumen(HOY), rutaResumen(AYER)]) {
          expect((await ctx.http.get(direccion, cookie)).status, direccion).toBe(200);
        }
      }

      expect(await estado()).toEqual(antes);
    });

    it('criterio 34: no bloquea: mientras la prueba retiene con FOR UPDATE las filas de quienes piden y las cajas, el resumen responde sin esperar', async () => {
      const retenedor = await abrirRetenedor(e.A.id);
      try {
        await retenerUsuarios(e.A.id, [e.secretariaA.id, e.adminA.id])(retenedor);
        for (const nombre of ['c1', 'c2', 'c4', 'c7']) await retenerCaja(e.A.id, id(nombre))(retenedor);

        for (const cookie of [cookies.admin, cookies.secretaria]) {
          const respuesta = await conLimite(
            ctx.http.get(rutaResumen(HOY), cookie),
            'el resumen del día esperó un bloqueo (las lecturas no deben bloquear filas)',
          );

          expect(respuesta.status, respuesta.texto).toBe(200);
        }
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    });
  });
});
