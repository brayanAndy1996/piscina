// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 26 y «Impacto en especificaciones anteriores»; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): la vigencia de la clase ya no impide pagar otra vez; lo que puede impedirlo es el cupo de la hora (`detalles.horas`).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { vistaDe } from '../../utilidades/dia-y-hora';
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

// Criterio 26 (crítico, RN-28, D-05; cambia el criterio 8 de la 031a): un nuevo comprobante o el cobro en efectivo de una solicitud rechazada vuelven a pedir el cupo de sus horas. Que la clase de la matrícula ya no esté vigente en su mes ya no lo impide (queda sin
// entrenador); sin lugar en la hora (aquí, cerrada), 409 `SIN_CUPO` con la hora en `detalles.horas`, sin pago, sin archivo, sin movimiento de caja y sin auditoría.
// Lecturas elegidas: (1) la solicitud rechazada se siembra (matrícula `CANCELADA`, pago `RECHAZADO`) con la clase x sin vigencia, y después el administrador le pone la vigencia; (2) se prueban las dos puertas (comprobante y efectivo), los dos lados de la vigencia y los dos meses.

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
      x = await crearClaseConVigencia(esc.e.A.id, { dia: 4, hora: '10:00' });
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

    const horaCerrada = [{ diaSemana: 4, horaInicio: '10:00' }];
    const sinClase = async (solicitud: Awaited<ReturnType<typeof rechazada>>) =>
      (await vistaDe(A(), solicitud.matriculaId)).map((fila) => fila.clase_id);

    it('criterio 26: con la clase fuera de su vigencia, un nuevo comprobante entra (201, EN_VERIFICACION) y la matrícula queda sin clase', async () => {
      const solicitud = await rechazada();
      await ponerVigencia(A(), x.id, caso.fuera);

      const respuesta = await subir(solicitud);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(vistaDeRespuesta(respuesta)['estado']).toBe('EN_VERIFICACION');
      expect(await sinClase(solicitud)).toEqual([null]);
    });

    it('criterio 26: con la clase fuera de su vigencia, el cobro en efectivo entra (201) y la matrícula queda VIGENTE y sin clase', async () => {
      const solicitud = await rechazada();
      await ponerVigencia(A(), x.id, caso.fuera);

      const respuesta = await cobrar(solicitud.solicitudId);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerMatriculas(A())).map((m) => m.estado)).toEqual(['VIGENTE']);
      expect(await sinClase(solicitud)).toEqual([null]);
    });

    it.each(['comprobante', 'efectivo'] as const)(
      'criterio 26: con la hora cerrada, el %s responde 409 SIN_CUPO con la hora en `detalles.horas`, sin pago, sin archivo, sin caja y sin auditoría',
      async (puerta) => {
        const solicitud = await rechazada();
        await ponerCupo(A(), '10:00', null);
        const antes = await foto();

        const respuesta = puerta === 'comprobante' ? await subir(solicitud) : await cobrar(solicitud.solicitudId);

        expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
        expect(detallesDe(respuesta)['horas']).toEqual(horaCerrada);
        expect(await foto()).toBe(antes);
        expect((await leerMatriculas(A())).map((m) => m.estado)).toEqual(['CANCELADA']);
      },
    );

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
