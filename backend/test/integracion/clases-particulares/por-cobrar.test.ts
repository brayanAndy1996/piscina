// spec: 016-clases-particulares (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  autorizarClaseApi,
  CLAVES_DE_LA_CLASE,
  type ClaseApi,
  type ClaseSembrada,
  instantaneaCompleta,
  type Escenario016,
  porCobrarApi,
  prepararEscenarioDe016,
  sembrarClase,
  sembrarClasesEnMasa,
  sembrarPagoDeClase,
} from '../../utilidades/escenario-clases-particulares';

// Criterio 17 (crítico, HU-24, RN-13): `GET /api/clases-particulares/por-cobrar` responde `{ clasesParticulares, hayMas }` con las `AUTORIZADA` de la academia, de cualquier fecha (también las que ya pasaron), ordenadas por fecha y hora, como mucho 200, con su último pago (para mostrar «en verificación» o el motivo de un rechazo). Una
// `CREADA`, `PAGADA`, `REALIZADA` o `CANCELADA` nunca aparece.
// Lecturas estrictas elegidas: (1) «último pago» es, como en las definiciones, el abierto si lo hay y, si no, el `RECHAZADO` más reciente (por `registrado_en` y, a igual instante, por `id`); sin pagos, `null`; (2) el orden es por fecha, hora de inicio y, a igual horario, por `id`; (3) con exactamente 200 clases `hayMas` es `false` y con 201 es `true` (la lista trae 200); (4) la lista no escribe, no
// audita y no lleva el DNI de la persona; (5) el elemento es `claseParticularSchema` (los mismos campos que en las demás respuestas).

interface ListaApi {
  clasesParticulares: ClaseApi[];
  hayMas: boolean;
}

describe('las clases por cobrar (criterio 17)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const lista = async (cookie: string | undefined = esc.cookies.secretaria): Promise<ListaApi> => {
    const respuesta = await porCobrarApi(ctx, cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['clasesParticulares', 'hayMas']);
    return respuesta.body as unknown as ListaApi;
  };
  const ids = (l: ListaApi) => l.clasesParticulares.map((c) => c.id);

  it('solo aparecen las AUTORIZADA: una CREADA, PAGADA, REALIZADA o CANCELADA nunca', async () => {
    const autorizada = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '08:00' });
    for (const [estado, hora] of [
      ['CREADA', '09:00'],
      ['PAGADA', '10:00'],
      ['REALIZADA', '11:00'],
      ['CANCELADA', '12:00'],
    ] as const) {
      await sembrarClase(esc, { estado, horaInicio: hora });
    }

    const resultado = await lista();

    expect(ids(resultado)).toEqual([autorizada.id]);
    expect(resultado.hayMas).toBe(false);
  });

  it('una clase CREADA no aparece y empieza a aparecer al autorizarse', async () => {
    const creada = await sembrarClase(esc, { estado: 'CREADA' });
    expect(ids(await lista())).toEqual([]);

    await autorizarClaseApi(ctx, esc.cookies.admin, creada.id);

    expect(ids(await lista())).toEqual([creada.id]);
  });

  it('también aparecen las autorizadas cuya fecha ya pasó (se pueden cobrar mientras estén autorizadas, DR-8), ordenadas por fecha y hora', async () => {
    const tarde = await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2026-12-15', horaInicio: '15:00' });
    const temprano = await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2026-12-15', horaInicio: '09:00' });
    const pasada = await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2026-11-05', horaInicio: '17:00' });
    const siguiente = await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2026-12-16', horaInicio: '08:00' });
    const lejana = await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2027-10-01', horaInicio: '08:00' });

    const resultado = await lista();

    expect(ids(resultado)).toEqual([pasada.id, temprano.id, tarde.id, siguiente.id, lejana.id]);
  });

  it('cada elemento es la clase completa (claseParticularSchema), con la persona, el entrenador, el horario y el precio con dos decimales, sin el DNI', async () => {
    const clase = await sembrarClase(esc, {
      estado: 'AUTORIZADA',
      precio: '80',
      horaInicio: '16:00',
      duracionMinutos: 45,
    });

    const respuesta = await porCobrarApi(ctx, esc.cookies.secretaria);

    const [elemento] = (respuesta.body as unknown as ListaApi).clasesParticulares;
    expect(Object.keys(elemento ?? {}).sort()).toEqual(CLAVES_DE_LA_CLASE);
    expect(elemento).toMatchObject({
      id: clase.id,
      alumno: { id: clase.alumnoId, estado: 'CLIENTE' },
      entrenador: { id: esc.e.entrenadorA.id },
      fecha: '2026-12-15',
      horaInicio: '16:00',
      horaFin: '16:45',
      duracionMinutos: 45,
      precio: '80.00',
      estado: 'AUTORIZADA',
      ultimoPago: null,
      cancelacion: null,
    });
    expect(respuesta.texto).not.toContain('"dni"');
  });

  describe('el último pago', () => {
    it('sin pagos es null; con un Yape pendiente, el pendiente (para mostrar «en verificación»)', async () => {
      const sin = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '08:00' });
      const con = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '10:00' });
      const pago = await sembrarPagoDeClase(esc, con, { numeroOperacion: '5551234' });

      const resultado = await lista();

      const porId = new Map(resultado.clasesParticulares.map((c) => [c.id, c]));
      expect(porId.get(sin.id)?.ultimoPago).toBeNull();
      expect(porId.get(con.id)?.ultimoPago).toEqual({
        id: pago.id,
        estado: 'PENDIENTE_VERIFICACION',
        metodo: 'YAPE',
        monto: '50.00',
        numeroTicket: null,
        motivoRechazo: null,
      });
      expect(Object.keys(porId.get(con.id)?.ultimoPago ?? {}).sort()).toEqual([
        'estado',
        'id',
        'metodo',
        'monto',
        'motivoRechazo',
        'numeroTicket',
      ]);
    });

    it('con un pago rechazado, el rechazado con su motivo (la clase vuelve a «por cobrar»)', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      const pago = await sembrarPagoDeClase(esc, clase, { estado: 'RECHAZADO', motivoRechazo: 'La foto está cortada' });

      const [elemento] = (await lista()).clasesParticulares;

      expect(elemento?.ultimoPago).toMatchObject({
        id: pago.id,
        estado: 'RECHAZADO',
        motivoRechazo: 'La foto está cortada',
        numeroTicket: null,
      });
    });

    it('con varios rechazados, el más reciente (por registrado_en), y con uno pendiente después de un rechazado, el pendiente', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      await sembrarPagoDeClase(esc, clase, {
        estado: 'RECHAZADO',
        motivoRechazo: 'El primero',
        registradoEn: enLima('2026-11-11', '08:00'),
      });
      const ultimo = await sembrarPagoDeClase(esc, clase, {
        estado: 'RECHAZADO',
        motivoRechazo: 'El último',
        registradoEn: enLima('2026-11-11', '09:00'),
      });
      await sembrarPagoDeClase(esc, clase, {
        estado: 'RECHAZADO',
        motivoRechazo: 'El del medio',
        registradoEn: enLima('2026-11-11', '08:30'),
      });

      const rechazado = (await lista()).clasesParticulares[0]?.ultimoPago;
      const pendiente = await sembrarPagoDeClase(esc, clase, { registradoEn: enLima('2026-11-11', '09:30') });
      const abierto = (await lista()).clasesParticulares[0]?.ultimoPago;

      expect(rechazado).toMatchObject({ id: ultimo.id, motivoRechazo: 'El último' });
      expect(abierto).toMatchObject({ id: pendiente.id, estado: 'PENDIENTE_VERIFICACION', motivoRechazo: null });
    });

    it('un rechazado más antiguo que otro registrado en el mismo instante se desempata por id (el mayor es el último)', async () => {
      const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      const instante = enLima('2026-11-11', '08:00');
      const uno = await sembrarPagoDeClase(esc, clase, {
        estado: 'RECHAZADO',
        registradoEn: instante,
        motivoRechazo: 'Uno',
      });
      const otro = await sembrarPagoDeClase(esc, clase, {
        estado: 'RECHAZADO',
        registradoEn: instante,
        motivoRechazo: 'Otro',
      });

      const ultimo = (await lista()).clasesParticulares[0]?.ultimoPago;

      expect(ultimo?.id).toBe([uno.id, otro.id].sort().at(-1));
    });
  });

  describe('el tope de 200', () => {
    it('con 200 autorizadas trae las 200 y hayMas es false; con 201 trae las 200 primeras (por fecha) y hayMas es true', async () => {
      const sembradas = await sembrarClasesEnMasa(esc, 200);

      const exacto = await lista();
      await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2027-12-31', horaInicio: '08:00' });
      const conUna = await lista();

      expect(exacto.clasesParticulares).toHaveLength(200);
      expect(exacto.hayMas).toBe(false);
      expect(conUna.clasesParticulares).toHaveLength(200);
      expect(conUna.hayMas).toBe(true);
      expect(ids(conUna)).toEqual(sembradas);
    });
  });

  describe('es una lectura', () => {
    it('no escribe, no audita y responde igual al administrador que a la secretaria', async () => {
      const clase: ClaseSembrada = await sembrarClase(esc, { estado: 'AUTORIZADA' });
      await sembrarPagoDeClase(esc, clase, { estado: 'RECHAZADO' });
      const antes = await instantaneaCompleta(ctx, esc);

      const secretaria = await lista(esc.cookies.secretaria);
      const admin = await lista(esc.cookies.admin);

      expect(admin).toEqual(secretaria);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual([]);
    });
  });
});
