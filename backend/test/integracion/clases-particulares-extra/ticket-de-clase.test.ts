// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { respuestaTicketSchema } from '@aquagestion/contratos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cuerpoCobro, rutaCobro, rutaTicket, sembrarCobrable } from '../../utilidades/escenario-pagos';
import { LEYENDA_DEL_TICKET } from '../../utilidades/pagos';
import {
  cobrarEnEfectivoApi,
  codigoDe,
  cuerpoCobroDeClase,
  type Escenario016,
  instantaneaCompleta,
  leerPagoDeClase,
  prepararEscenarioDe016,
  sembrarClase,
  sembrarPagoDeClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import { periodoDe, type Periodo } from '../../utilidades/periodo';

// Spec 016, criterio 27 (prueba obligatoria, no protegida): `GET /api/pagos/{id}/ticket` de un pago confirmado de una clase particular responde el ticket con concepto `CLASE_PARTICULAR`, la persona, el monto (el
// precio), el método, el número de operación (Yape o transferencia), quién cobró, la leyenda y `claseParticular: { fecha, horaInicio, horaFin, entrenador: { nombres, apellidos } }`, sin `plan` ni `mes` (DT-9). El
// ticket de una mensualidad no cambia.

interface TicketApi {
  academia: { nombre: string };
  numero: number;
  fechaHora: string;
  alumno: { nombres: string; apellidos: string };
  concepto: string;
  claseParticular?: {
    fecha: string;
    horaInicio: string;
    horaFin: string;
    entrenador: { nombres: string; apellidos: string };
  };
  plan?: { nombre: string };
  periodo?: Periodo;
  metodo: string;
  numeroOperacion: string | null;
  monto: string;
  cobradoPor: { nombres: string; apellidos: string };
  leyenda: string;
  [clave: string]: unknown;
}

describe('el ticket de una clase particular (criterio 27)', () => {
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
  const pedir = (pagoId: string, cookie: string | undefined = esc.cookies.secretaria) =>
    ctx.http.get(rutaTicket(pagoId), { cookie });
  const ticketDe = async (pagoId: string, cookie?: string): Promise<TicketApi> => {
    const respuesta = await pedir(pagoId, cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(Object.keys(respuesta.body ?? {})).toEqual(['ticket']);
    expect(respuestaTicketSchema.safeParse(respuesta.body).success, respuesta.texto).toBe(true);
    return respuesta.body?.['ticket'] as TicketApi;
  };

  it('el pago en efectivo: concepto CLASE_PARTICULAR, la persona, el monto, el método sin número de operación, quién cobró, la leyenda y la clase con su horario y su entrenador', async () => {
    const persona = { nombres: 'Qzxana', apellidos: 'Lunaq Rojas' };
    const clase = await sembrarClase(esc, {
      estado: 'PAGADA',
      metodo: 'EFECTIVO',
      precio: '80',
      fecha: '2026-12-15',
      horaInicio: '16:00',
      duracionMinutos: 45,
      alumnoId: (await sembrarPersona(A(), persona)).id,
    });

    const ticket = await ticketDe(clase.pagoId ?? '');

    expect(ticket).toMatchObject({
      academia: { nombre: 'Academia A' },
      numero: 1,
      alumno: persona,
      concepto: 'CLASE_PARTICULAR',
      claseParticular: {
        fecha: '2026-12-15',
        horaInicio: '16:00',
        horaFin: '16:45',
        entrenador: { nombres: esc.e.entrenadorA.nombres, apellidos: esc.e.entrenadorA.apellidos },
      },
      metodo: 'EFECTIVO',
      numeroOperacion: null,
      monto: '80.00',
      cobradoPor: { nombres: esc.e.secretariaA.nombres, apellidos: esc.e.secretariaA.apellidos },
      leyenda: LEYENDA_DEL_TICKET,
    });
    expect(Object.keys(ticket).sort()).toEqual([
      'academia',
      'alumno',
      'claseParticular',
      'cobradoPor',
      'concepto',
      'fechaHora',
      'leyenda',
      'metodo',
      'monto',
      'numero',
      'numeroOperacion',
    ]);
    expect(Object.keys(ticket.claseParticular ?? {}).sort()).toEqual(['entrenador', 'fecha', 'horaFin', 'horaInicio']);
  });

  it('sin plan ni mes, y sin el DNI de nadie ni ids internos', async () => {
    const clase = await sembrarClase(esc, { estado: 'PAGADA' });

    const respuesta = await pedir(clase.pagoId ?? '');

    expect(respuesta.status, respuesta.texto).toBe(200);
    const ticket = respuesta.body?.['ticket'] as TicketApi;
    expect(ticket).not.toHaveProperty('plan');
    expect(ticket).not.toHaveProperty('mes');
    expect(ticket).not.toHaveProperty('periodo');
    expect(ticket).not.toHaveProperty('descuento');
    expect(respuesta.texto).not.toContain('"dni"');
    expect(respuesta.texto).not.toContain(clase.alumnoId);
    expect(respuesta.texto).not.toContain(clase.entrenadorId);
    expect(respuesta.texto).not.toContain(clase.id);
  });

  it.each(['YAPE', 'TRANSFERENCIA'] as const)(
    'un pago de %s trae el método y el número de operación tal como se registró',
    async (metodo) => {
      const clase = await sembrarClase(esc, { estado: 'PAGADA', metodo });
      const guardado = await leerPagoDeClase(A(), clase.pagoId ?? '');

      const ticket = await ticketDe(clase.pagoId ?? '');

      expect(ticket.metodo).toBe(metodo);
      expect(guardado.numero_operacion).not.toBeNull();
      expect(ticket.numeroOperacion).toBe(guardado.numero_operacion);
      expect(ticket.monto).toBe('50.00');
    },
  );

  it('con el cobro hecho por la API: el ticket del pago que respondió el cobro es el de la clase, con el número siguiente de la academia', async () => {
    const clase = await sembrarClase(esc, { estado: 'AUTORIZADA', precio: '50', horaInicio: '09:00' });
    const cobro = await cobrarEnEfectivoApi(ctx, esc.cookies.secretaria, clase.id, cuerpoCobroDeClase('50.00'));
    expect(cobro.status, cobro.texto).toBe(201);
    const pagoId = (cobro.body?.['pago'] as { id: string }).id;

    const delSecretaria = await ticketDe(pagoId);
    const delAdmin = await ticketDe(pagoId, esc.cookies.admin);

    expect(delSecretaria).toMatchObject({
      numero: 1,
      concepto: 'CLASE_PARTICULAR',
      claseParticular: { fecha: '2026-12-15', horaInicio: '09:00', horaFin: '10:00' },
      metodo: 'EFECTIVO',
      monto: '50.00',
      cobradoPor: { nombres: esc.e.secretariaA.nombres },
    });
    expect(delAdmin).toEqual(delSecretaria);
  });

  it('pedir el ticket no escribe ni audita', async () => {
    const clase = await sembrarClase(esc, { estado: 'PAGADA' });
    const antes = await instantaneaCompleta(ctx, esc);

    await pedir(clase.pagoId ?? '');
    await pedir(clase.pagoId ?? '', esc.cookies.admin);

    expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
  });

  it('un pago pendiente o rechazado de una clase no tiene ticket: 404 NO_ENCONTRADO', async () => {
    const pendiente = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '08:00' });
    const rechazada = await sembrarClase(esc, { estado: 'AUTORIZADA', horaInicio: '09:00' });
    const pagoPendiente = await sembrarPagoDeClase(esc, pendiente, { estado: 'PENDIENTE_VERIFICACION' });
    const pagoRechazado = await sembrarPagoDeClase(esc, rechazada, { estado: 'RECHAZADO' });

    for (const pago of [pagoPendiente, pagoRechazado]) {
      const respuesta = await pedir(pago.id);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
    }
  });

  describe('el ticket de una mensualidad no cambia', () => {
    it('con una clase particular cobrada en la misma academia, el ticket de una inscripción sigue con plan y mes, sin claseParticular', async () => {
      await sembrarClase(esc, { estado: 'PAGADA' });
      const solicitud = await sembrarCobrable(esc.e);
      const cobro = await ctx.http.post(rutaCobro(solicitud.solicitudId), cuerpoCobro('42.00'), {
        cookie: esc.cookies.secretaria,
      });
      expect(cobro.status, cobro.texto).toBe(201);
      const pagoId = (cobro.body?.['pago'] as { id: string }).id;

      const ticket = await ticketDe(pagoId);

      expect(ticket.concepto).toBe('INSCRIPCION');
      expect(ticket.numero).toBe(2);
      expect(ticket).not.toHaveProperty('claseParticular');
      expect(ticket.plan).toEqual({ nombre: expect.any(String) as string });
      expect(ticket.periodo).toEqual(periodoDe(ticket.periodo?.desde ?? ''));
      expect(ticket.periodo?.desde).toMatch(/^[0-9]{4}-(0[1-9]|1[0-2])$/);
      expect(Object.keys(ticket).sort()).toEqual([
        'academia',
        'alumno',
        'cobradoPor',
        'concepto',
        'fechaHora',
        'leyenda',
        'metodo',
        'monto',
        'numero',
        'numeroOperacion',
        'periodo',
        'plan',
      ]);
    });
  });
});
