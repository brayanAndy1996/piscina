// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fijarFilaConfiguracion } from '../../utilidades/configuracion';
import {
  abrirCajaDeHoy,
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  type EscenarioPagos,
  exigirRutasDePagos,
  rutaCobro,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import {
  consultarPorCodigo,
  consultarPorToken,
  sembrarEnVerificacion,
  sembrarRechazada,
} from '../../utilidades/escenario-pagos-007b';
import {
  type AppInscripciones,
  crearAppInscripciones,
  type Objeto,
  rutaPublica,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';

// Criterio 26 de la 023b (crítico, D-05, D-23; DT-7 y DT-12 del plan): `POST /api/a/{nombreCorto}/solicitudes/consulta` devuelve `whatsappComprobantes` dentro de
// `academia.datosDePago` con las mismas reglas que los demás datos de pago (criterio 53 de 007): solo si tiene valor y solo con la solicitud `PENDIENTE_PAGO` o
// `PAGO_RECHAZADO`. Con `EN_VERIFICACION`, `CONFIRMADA`, `VENCIDA` o `CANCELADA` no aparece; una academia sin datos de pago responde exactamente lo de hoy
// (`{ nombre, telefono }`); el de una academia nunca aparece en la consulta de otra. `GET /api/a/{nombreCorto}` no expone datos de pago. La consulta por
// `{ codigo, dni }` también devuelve el WhatsApp con las mismas reglas («Casos límite»). La configuración se siembra por SQL (clave `whatsapp_comprobantes`,
// valor JSON de 9 dígitos): así la prueba depende solo del contrato de la tabla de configuración y de la consulta pública.

const WHATSAPP_A = '955512345';
const WHATSAPP_B = '966698765';
const CLAVE = 'whatsapp_comprobantes';

describe('WhatsApp de la academia en la consulta del seguimiento (criterio 26)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppInscripciones({ ahora: AHORA_007 });
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    e = await crearEscenarioDePagos();
    exigirRutasDePagos(ctx.app);
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const academiaDe = (respuesta: { body: Objeto | null; status: number; texto: string }): Objeto => {
    expect(respuesta.status, respuesta.texto).toBe(200);
    return respuesta.body?.['academia'] as Objeto;
  };
  const datosDePagoDe = (respuesta: { body: Objeto | null; status: number; texto: string }): Objeto | undefined =>
    academiaDe(respuesta)['datosDePago'] as Objeto | undefined;
  const confirmar = async (solicitudId: string) => {
    await abrirCajaDeHoy(e);
    const cobro = await ctx.http.post(rutaCobro(solicitudId), cuerpoCobro('42.00'), { cookie: cookies.secretaria });
    expect(cobro.status, cobro.texto).toBe(201);
  };

  describe('con la solicitud que puede pagar', () => {
    it('PENDIENTE_PAGO: academia.datosDePago trae whatsappComprobantes (por token y por código con DNI)', async () => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      const cliente = await sembrarCobrable(e);

      const porToken = await consultarPorToken(ctx, cliente.token);
      const porCodigo = await consultarPorCodigo(ctx, cliente.codigo, cliente.dni);

      expect(academiaDe(porToken)).toEqual({
        nombre: 'Academia A',
        telefono: null,
        datosDePago: { whatsappComprobantes: WHATSAPP_A },
      });
      expect(academiaDe(porCodigo)).toEqual(academiaDe(porToken));
    });

    it('PAGO_RECHAZADO: también lo trae (por token y por código con DNI)', async () => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      const cliente = await sembrarRechazada(e);

      const porToken = await consultarPorToken(ctx, cliente.token);
      const porCodigo = await consultarPorCodigo(ctx, cliente.codigo, cliente.dni);

      expect((porToken.body?.['solicitud'] as Objeto)['estado']).toBe('PAGO_RECHAZADO');
      expect(datosDePagoDe(porToken)).toEqual({ whatsappComprobantes: WHATSAPP_A });
      expect(datosDePagoDe(porCodigo)).toEqual({ whatsappComprobantes: WHATSAPP_A });
    });

    it('viaja junto a los demás datos de pago, sin cambiarlos, y el WhatsApp puede ser el mismo número que el teléfono de la academia', async () => {
      await fijarFilaConfiguracion(e.A.id, 'yape_numero', '987654321');
      await fijarFilaConfiguracion(e.A.id, 'yape_titular', 'Academia Delfines SAC');
      await fijarFilaConfiguracion(e.A.id, 'telefono', '955512345');
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      const cliente = await sembrarCobrable(e);

      const respuesta = await consultarPorToken(ctx, cliente.token);

      expect(academiaDe(respuesta)).toEqual({
        nombre: 'Academia A',
        telefono: '955512345',
        datosDePago: {
          yapeNumero: '987654321',
          yapeTitular: 'Academia Delfines SAC',
          whatsappComprobantes: WHATSAPP_A,
        },
      });
    });

    it('sin valor no aparece, ni como null: la academia solo con Yape no trae la clave, y la que lo quitó con null tampoco', async () => {
      await fijarFilaConfiguracion(e.A.id, 'yape_numero', '987654321');
      const cliente = await sembrarCobrable(e);
      expect(datosDePagoDe(await consultarPorToken(ctx, cliente.token))).toEqual({ yapeNumero: '987654321' });

      const guardado = await ctx.http.patch('/api/configuracion', cookies.admin, { whatsappComprobantes: WHATSAPP_A });
      expect(guardado.status, guardado.texto).toBe(200);
      expect(datosDePagoDe(await consultarPorToken(ctx, cliente.token))).toEqual({
        yapeNumero: '987654321',
        whatsappComprobantes: WHATSAPP_A,
      });
      const quitado = await ctx.http.patch('/api/configuracion', cookies.admin, { whatsappComprobantes: null });
      expect(quitado.status, quitado.texto).toBe(200);

      const respuesta = await consultarPorToken(ctx, cliente.token);
      expect(datosDePagoDe(respuesta)).toEqual({ yapeNumero: '987654321' });
      expect(respuesta.texto).not.toContain('whatsappComprobantes');
    });

    it('una academia sin ningún dato de pago responde exactamente lo de hoy: { nombre, telefono }', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await consultarPorToken(ctx, cliente.token);

      expect(academiaDe(respuesta)).toEqual({ nombre: 'Academia A', telefono: null });
      expect(respuesta.texto).not.toContain('datosDePago');
      expect(respuesta.texto).not.toContain('whatsapp');
    });
  });

  describe('con la solicitud que ya no puede pagar', () => {
    it('EN_VERIFICACION: no aparece el WhatsApp ni el bloque de datos de pago, aunque la academia lo tenga', async () => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      await fijarFilaConfiguracion(e.A.id, 'yape_numero', '987654321');
      const cliente = await sembrarEnVerificacion(e);

      const respuesta = await consultarPorToken(ctx, cliente.token);
      const porCodigo = await consultarPorCodigo(ctx, cliente.codigo, cliente.dni);

      expect((respuesta.body?.['solicitud'] as Objeto)['estado']).toBe('EN_VERIFICACION');
      for (const r of [respuesta, porCodigo]) {
        expect(academiaDe(r)).toEqual({ nombre: 'Academia A', telefono: null });
        expect(r.texto).not.toContain(WHATSAPP_A);
        expect(r.texto).not.toContain('datosDePago');
      }
    });

    it('CONFIRMADA: no aparece (por token y por código con DNI)', async () => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      const cliente = await sembrarCobrable(e);
      await confirmar(cliente.solicitudId);

      const respuesta = await consultarPorToken(ctx, cliente.token);
      const porCodigo = await consultarPorCodigo(ctx, cliente.codigo, cliente.dni);

      expect((respuesta.body?.['solicitud'] as Objeto)['estado']).toBe('CONFIRMADA');
      for (const r of [respuesta, porCodigo]) {
        expect(academiaDe(r)).toEqual({ nombre: 'Academia A', telefono: null });
        expect(r.texto).not.toContain(WHATSAPP_A);
      }
    });

    it.each([
      ['VENCIDA (la fila lo dice)', { estado: 'VENCIDA' as const }],
      [
        'VENCIDA (la reserva ya venció y la fila aún dice PENDIENTE_PAGO)',
        { estado: 'PENDIENTE_PAGO_VENCIDA' as const },
      ],
      ['CANCELADA', { estado: 'CANCELADA' as const }],
    ])('%s: no aparece', async (_nombre, opciones) => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      const cliente = await sembrarCobrable(e, opciones);

      const respuesta = await consultarPorToken(ctx, cliente.token);
      const porCodigo = await consultarPorCodigo(ctx, cliente.codigo, cliente.dni);

      for (const r of [respuesta, porCodigo]) {
        expect(academiaDe(r)).toEqual({ nombre: 'Academia A', telefono: null });
        expect(r.texto).not.toContain(WHATSAPP_A);
      }
    });

    it('el límite de la reserva: con el vencimiento en este mismo instante ya es VENCIDA y no lo trae; un milisegundo antes de vencer, sí', async () => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      const justo = await sembrarCobrable(e, { reservaVenceEn: new Date(AHORA_007.getTime()) });
      const casi = await sembrarCobrable(e, { reservaVenceEn: new Date(AHORA_007.getTime() + 1) });

      const deJusto = await consultarPorToken(ctx, justo.token);
      const deCasi = await consultarPorToken(ctx, casi.token);

      expect((deJusto.body?.['solicitud'] as Objeto)['estado']).toBe('VENCIDA');
      expect(academiaDe(deJusto)).toEqual({ nombre: 'Academia A', telefono: null });
      expect((deCasi.body?.['solicitud'] as Objeto)['estado']).toBe('PENDIENTE_PAGO');
      expect(datosDePagoDe(deCasi)).toEqual({ whatsappComprobantes: WHATSAPP_A });
    });

    it('el límite del mes en Lima: la PAGO_RECHAZADO lo trae hasta las 23:59:59.999 del 30 de noviembre y a las 00:00 del 1 de diciembre ya es VENCIDA y no lo trae', async () => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      const cliente = await sembrarRechazada(e);

      ctx.reloj.fijar(new Date('2026-12-01T04:59:59.999Z'));
      const antes = await consultarPorToken(ctx, cliente.token);
      ctx.reloj.fijar(new Date('2026-12-01T05:00:00.000Z'));
      const despues = await consultarPorToken(ctx, cliente.token);

      expect((antes.body?.['solicitud'] as Objeto)['estado']).toBe('PAGO_RECHAZADO');
      expect(datosDePagoDe(antes)).toEqual({ whatsappComprobantes: WHATSAPP_A });
      expect((despues.body?.['solicitud'] as Objeto)['estado']).toBe('VENCIDA');
      expect(academiaDe(despues)).toEqual({ nombre: 'Academia A', telefono: null });
      expect(despues.texto).not.toContain(WHATSAPP_A);
    });
  });

  describe('aislamiento entre academias (D-23)', () => {
    it('cada academia ve solo su WhatsApp, y la que no lo configuró no ve el de la otra', async () => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      await fijarFilaConfiguracion(e.B.id, CLAVE, WHATSAPP_B);
      const deA = await sembrarCobrable(e);
      const deB = await sembrarSolicitud(e.B.id, {
        planId: e.planB.id,
        claseIds: [e.lunesB.id],
        clasesTotales: 5,
        clasesPorMesPlan: 12,
        precioPlan: '100.00',
        monto: '42.00',
      });

      const enA = await consultarPorToken(ctx, deA.token);
      const enB = await consultarPorToken(ctx, deB.token, 'academia-b');

      expect(datosDePagoDe(enA)).toEqual({ whatsappComprobantes: WHATSAPP_A });
      expect(enA.texto).not.toContain(WHATSAPP_B);
      expect(datosDePagoDe(enB)).toEqual({ whatsappComprobantes: WHATSAPP_B });
      expect(enB.texto).not.toContain(WHATSAPP_A);
    });

    it('la academia sin WhatsApp no recibe el de otra: responde lo de hoy', async () => {
      await fijarFilaConfiguracion(e.B.id, CLAVE, WHATSAPP_B);
      const deA = await sembrarCobrable(e);

      const respuesta = await consultarPorToken(ctx, deA.token);

      expect(academiaDe(respuesta)).toEqual({ nombre: 'Academia A', telefono: null });
      expect(respuesta.texto).not.toContain(WHATSAPP_B);
    });

    it('el token y el código de A, consultados por la dirección de B, dan el 404 de siempre y no filtran el WhatsApp de ninguna', async () => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      await fijarFilaConfiguracion(e.B.id, CLAVE, WHATSAPP_B);
      const deA = await sembrarCobrable(e);

      const porToken = await consultarPorToken(ctx, deA.token, 'academia-b');
      const porCodigo = await consultarPorCodigo(ctx, deA.codigo, deA.dni, 'academia-b');

      for (const r of [porToken, porCodigo]) {
        expect(r.status, r.texto).toBe(404);
        expect(r.texto).not.toContain(WHATSAPP_A);
        expect(r.texto).not.toContain(WHATSAPP_B);
      }
    });
  });

  describe('lectura pública de la academia', () => {
    it('GET /api/a/{nombreCorto} no expone datos de pago, ni el WhatsApp ni los demás', async () => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);
      await fijarFilaConfiguracion(e.A.id, 'yape_numero', '987654321');
      await fijarFilaConfiguracion(e.A.id, 'transferencia_cci', '00219100000000000055');
      await sembrarCobrable(e);

      const respuesta = await ctx.http.get(rutaPublica('academia-a'));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['nombre', 'nombreCorto', 'telefono']);
      for (const prohibido of [WHATSAPP_A, '987654321', '00219100000000000055', 'datosDePago', 'whatsapp']) {
        expect(respuesta.texto).not.toContain(prohibido);
      }
    });

    it('GET /api/a/{nombreCorto}/inscripcion (el formulario) tampoco lo expone', async () => {
      await fijarFilaConfiguracion(e.A.id, CLAVE, WHATSAPP_A);

      const respuesta = await ctx.http.get(rutaPublica('academia-a', '/inscripcion'));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.texto).not.toContain(WHATSAPP_A);
      expect(respuesta.texto).not.toContain('datosDePago');
    });
  });
});
