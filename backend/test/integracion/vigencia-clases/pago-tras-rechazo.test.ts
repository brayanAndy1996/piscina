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
import {
  crearClaseConVigencia,
  crearPlanDeVigencia,
  MES_ENE_2027,
  ponerVigencia,
  T27_DIC,
  type VigenciaSembrada,
} from '../../utilidades/vigencia-clases';

// Criterio 8 (crítico, RN-28, D-05): cuando un nuevo comprobante o el cobro en efectivo de una solicitud rechazada vuelven a pedir el cupo (criterios 18 c y 41 de 007; criterio 10 de 010d), una clase de la matrícula que ya no está vigente en su mes cuenta como sin cupo: 409
// `SIN_CUPO` con esa clase en `detalles.clasesSinCupo`, sin pago, sin archivo, sin movimiento de caja y sin auditoría.
// Lecturas elegidas: (1) la solicitud rechazada se siembra (matrícula `CANCELADA`, pago `RECHAZADO`) con la clase x sin vigencia, y después el administrador le pone la vigencia (con la matrícula cancelada ya no hay ocupación: el cambio se permite, criterio 4); (2) se prueban las dos puertas
// (comprobante y efectivo), los dos lados de la vigencia (termina antes del mes o empieza después) y los dos meses (diciembre, con «ahora» el 20/12, y enero, con «ahora» el 27/12, dentro de la ventana); (3) «sin movimiento de caja» y «sin auditoría» se comprueban con una
// instantánea de la academia (incluida la caja), los archivos del almacén y la cuenta de la auditoría; (4) el control (x sigue vigente en el mes) fija que sin la vigencia el mismo pedido entra: comprobante 201 `EN_VERIFICACION`, efectivo 201 con la matrícula `VIGENTE`.

const T20_DIC = enLima('2026-12-20', '10:00');

interface Caso {
  nombre: string;
  mes: { anio: number; mes: number };
  ahora: Date;
  fechaOperacion: string;
  fuera: VigenciaSembrada;
  dentro: VigenciaSembrada;
}

const CASOS: Caso[] = [
  {
    nombre: 'diciembre: la clase terminó en noviembre',
    mes: DICIEMBRE,
    ahora: T20_DIC,
    fechaOperacion: '2026-12-20',
    fuera: { fin: '2026-11-30' },
    dentro: { fin: '2026-12-31' },
  },
  {
    nombre: 'diciembre: la clase empieza en enero',
    mes: DICIEMBRE,
    ahora: T20_DIC,
    fechaOperacion: '2026-12-20',
    fuera: { inicio: '2027-01-01' },
    dentro: { inicio: '2026-12-01' },
  },
  {
    nombre: 'enero: la clase termina en diciembre',
    mes: MES_ENE_2027,
    ahora: T27_DIC,
    fechaOperacion: '2026-12-27',
    fuera: { fin: '2026-12-31' },
    dentro: { fin: '2027-03-31' },
  },
];

describe.each(CASOS)(
  'el nuevo pago de una solicitud rechazada con la vigencia de la clase (criterio 8): $nombre',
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
    const subir = (solicitud: Awaited<ReturnType<typeof rechazada>>): Promise<RespuestaApi> =>
      comprobanteDe(ctx, solicitud, { monto: '40.00', fechaOperacion: caso.fechaOperacion });
    const cobrar = (solicitudId: string): Promise<RespuestaApi> =>
      ctx.http.post(rutaCobro(solicitudId), cuerpoCobro('40.00'), { cookie: cookies.secretaria });

    it('criterio 8: con la clase fuera de su vigencia, un nuevo comprobante responde 409 SIN_CUPO con la clase en `detalles.clasesSinCupo`, sin pago, sin archivo y sin auditoría', async () => {
      const solicitud = await rechazada();
      await ponerVigencia(A(), x.id, caso.fuera);
      const antes = await foto();

      const respuesta = await subir(solicitud);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(respuesta)['clasesSinCupo']).toEqual([x.id]);
      expect(await foto()).toBe(antes);
    });

    it('criterio 8: con la clase fuera de su vigencia, el cobro en efectivo responde 409 SIN_CUPO con la clase en `detalles.clasesSinCupo`, sin pago, sin movimiento de caja y sin auditoría', async () => {
      const solicitud = await rechazada();
      await ponerVigencia(A(), x.id, caso.fuera);
      const antes = await foto();

      const respuesta = await cobrar(solicitud.solicitudId);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(respuesta)['clasesSinCupo']).toEqual([x.id]);
      expect(await foto()).toBe(antes);
      expect((await leerMatriculas(A())).map((m) => m.estado)).toEqual(['CANCELADA']);
    });

    it('criterio 8 (control): con la clase todavía vigente en el mes de la matrícula, el nuevo comprobante entra (201, EN_VERIFICACION)', async () => {
      const solicitud = await rechazada();
      await ponerVigencia(A(), x.id, caso.dentro);

      const respuesta = await subir(solicitud);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(vistaDeRespuesta(respuesta)['estado']).toBe('EN_VERIFICACION');
    });

    it('criterio 8 (control): con la clase todavía vigente en el mes de la matrícula, el cobro en efectivo entra (201)', async () => {
      const solicitud = await rechazada();
      await ponerVigencia(A(), x.id, caso.dentro);

      const respuesta = await cobrar(solicitud.solicitudId);

      expect(respuesta.status, respuesta.texto).toBe(201);
    });
  },
);
