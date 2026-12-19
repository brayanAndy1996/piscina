// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioMesSiguiente, prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import {
  comprobanteDe,
  instantaneaConArchivos,
  sembrarRechazada,
  vistaDeRespuesta,
} from '../../utilidades/escenario-pagos-007b';
import { abrirCajaPara, DICIEMBRE, resumen } from '../../utilidades/escenario-renovacion';
import { detallesDe, leerMatriculas, type RespuestaApi } from '../../utilidades/inscripciones';
import type { ClaseDePrueba, PlanDePrueba } from '../../utilidades/planes-clases';
import { contarAuditoria } from '../../utilidades/usuarios';
import { crearClaseConVigencia, crearPlanDeVigencia, MES_ENE_2027, T27_DIC } from '../../utilidades/vigencia-clases';

// Criterio 8 b (crítico, RN-28, RN-11, D-05), ataque ronda 1 de 031a, F1: una clase inactiva no está vigente en ningún mes, así que para el criterio 8 cuenta como sin cupo. Dada una solicitud con la matrícula `CANCELADA` y el pago `RECHAZADO` en la clase x, y el ADMIN que hace
// `PATCH /api/clases/{x}` con `{ activo: false }` (200, porque una matrícula cancelada no ocupa cupo): un nuevo comprobante responde 409 `SIN_CUPO` con x en `detalles.clasesSinCupo`, sin pago, sin archivo guardado y sin auditoría; el cobro en efectivo responde el mismo 409, sin pago, sin movimiento de caja
// y sin auditoría. En los dos casos la matrícula sigue `CANCELADA` y nunca queda `RESERVADA` ni `VIGENTE` en x.
// Lecturas elegidas: (1) los dos meses que repitió el adversarial: diciembre, con «ahora» el 20/12, y enero, con «ahora» el 27/12 (dentro de la ventana); (2) la clase x se desactiva de verdad por la API (`PATCH`), como en los pasos del adversarial, y la prueba comprueba antes que responde 200; (3) «sin pago, archivo, caja ni
// auditoría» se comprueba con la instantánea de la academia (incluida la caja), los archivos del almacén y la cuenta de la auditoría, tomada después del `PATCH`; (4) el control reactiva x (`activo: true`) y el mismo comprobante entra (201 `EN_VERIFICACION`), para fijar que lo que lo frena es `activo`, no otra cosa.

const T20_DIC = enLima('2026-12-20', '10:00');

const MESES = [
  { nombre: 'diciembre (ahora el 20/12)', mes: DICIEMBRE, ahora: T20_DIC, fechaOperacion: '2026-12-20' },
  { nombre: 'enero (ahora el 27/12)', mes: MES_ENE_2027, ahora: T27_DIC, fechaOperacion: '2026-12-27' },
];

describe.each(MESES)(
  'el nuevo pago de una solicitud rechazada cuya clase se desactivó (criterio 8 b): $nombre',
  (caso) => {
    let ctx: AppCarnet;
    let esc: EscenarioMesSiguiente;
    let cookies: ReturnType<typeof en>;
    let plan: PlanDePrueba;
    let x: ClaseDePrueba;

    beforeAll(async () => {
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      esc = await prepararEscenarioDeMesSiguiente(ctx);
      cookies = en(ctx, esc, caso.ahora);
      await abrirCajaPara(esc, caso.ahora);
      plan = await crearPlanDeVigencia(esc.e.A.id);
      x = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '10:00', aforo: 30 });
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
    });

    const A = () => esc.e.A.id;
    const rechazada = () =>
      sembrarRechazada(esc.e, {
        planId: plan.id,
        claseIds: [x.id],
        mes: caso.mes,
        ahora: caso.ahora,
        clasesTotales: 4,
        clasesPorMesPlan: 4,
        precioPlan: '40.00',
        monto: '40.00',
      });
    const foto = async (): Promise<string> =>
      JSON.stringify({ base: await instantaneaConArchivos(ctx, esc.e), auditoria: await contarAuditoria(A()) });
    const cambiarActivo = (activo: boolean) =>
      ctx.http.enviar('PATCH', `/api/clases/${x.id}`, { cookie: cookies.admin, cuerpo: { activo } });
    const subir = (solicitud: Awaited<ReturnType<typeof rechazada>>): Promise<RespuestaApi> =>
      comprobanteDe(ctx, solicitud, { monto: '40.00', fechaOperacion: caso.fechaOperacion });
    const cobrar = (solicitudId: string): Promise<RespuestaApi> =>
      ctx.http.post(rutaCobro(solicitudId), cuerpoCobro('40.00'), { cookie: cookies.secretaria });

    it('criterio 8 b: con la clase desactivada, un nuevo comprobante responde 409 SIN_CUPO con la clase en `detalles.clasesSinCupo`, sin pago, sin archivo y sin auditoría; la matrícula sigue CANCELADA', async () => {
      const solicitud = await rechazada();
      const desactivada = await cambiarActivo(false);
      expect(desactivada.status, desactivada.texto).toBe(200);
      const antes = await foto();

      const respuesta = await subir(solicitud);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(respuesta)['clasesSinCupo']).toEqual([x.id]);
      expect(await foto()).toBe(antes);
      expect((await leerMatriculas(A())).map((m) => m.estado)).toEqual(['CANCELADA']);
    });

    it('criterio 8 b: con la clase desactivada, el cobro en efectivo responde 409 SIN_CUPO con la clase en `detalles.clasesSinCupo`, sin pago, sin movimiento de caja y sin auditoría; la matrícula sigue CANCELADA', async () => {
      const solicitud = await rechazada();
      const desactivada = await cambiarActivo(false);
      expect(desactivada.status, desactivada.texto).toBe(200);
      const antes = await foto();

      const respuesta = await cobrar(solicitud.solicitudId);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(respuesta)['clasesSinCupo']).toEqual([x.id]);
      expect(await foto()).toBe(antes);
      expect((await leerMatriculas(A())).map((m) => m.estado)).toEqual(['CANCELADA']);
    });

    it('criterio 8 b (control): si la clase se vuelve a activar, el mismo comprobante entra (201, EN_VERIFICACION)', async () => {
      const solicitud = await rechazada();
      expect((await cambiarActivo(false)).status).toBe(200);
      expect((await cambiarActivo(true)).status).toBe(200);

      const respuesta = await subir(solicitud);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(vistaDeRespuesta(respuesta)['estado']).toBe('EN_VERIFICACION');
    });
  },
);
