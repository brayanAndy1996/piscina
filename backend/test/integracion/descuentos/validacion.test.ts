// spec: 015-codigos-descuento (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_015,
  aplicarEnMatricula,
  aplicarEnRecepcion,
  cotizarConCodigo,
  crearPlanCompatible,
  cuerpoDeEnvioConCodigo,
  descuentoDe,
  enviarInscripcion,
  type Escenario015,
  prepararEscenarioDe015,
  resumen,
  resumenDeMotivo,
  sembrarDescuento,
  sembrarUsoDeOtroMes,
  sembrarUsoDelCodigo,
  usosDelCodigo,
} from '../../utilidades/escenario-descuentos';
import { sembrarCobrable } from '../../utilidades/escenario-pagos';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  INSTANTES,
  registrarRenovacion,
  renovacionDe,
} from '../../utilidades/escenario-renovacion';
import { rutaRechazo } from '../../utilidades/escenario-pagos-007b';
import { sembrarSolicitud } from '../../utilidades/inscripciones';

// Criterio 14 (crítico, HU-10, DR-10): al cotizar o aplicar, el código se valida con los motivos de la definición, en su orden (`NO_EXISTE`, `NO_VIGENTE`, `NO_APLICA_AL_PLAN`, `AGOTADO`, `LIMITE_DEL_ALUMNO`): el primero que falla responde 409
// `DESCUENTO_NO_APLICABLE` con `detalles: { motivo }`, sin escribir ni auditar. Un código inactivo responde igual que uno que no existe (byte a byte). La cotización no conoce al alumno y no comprueba `LIMITE_DEL_ALUMNO`.
// Criterio 15 (crítico, RNF-12, DR-3): con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo` (y en UTC), un código del 1/12 al 31/12/2026: a `2026-12-01T04:59:59.999Z` (30/11, 23:59:59.999 de Lima), `NO_VIGENTE`; a `2026-12-01T05:00:00.000Z`, se aplica; el 31/12 a las 19:30 de Lima
// (`2027-01-01T00:30:00.000Z`), se aplica; a `2027-01-01T04:59:59.999Z`, se aplica; a `2027-01-01T05:00:00.000Z`, `NO_VIGENTE`. La vigencia se mira con la fecha del momento en que se aplica, no con el mes de la mensualidad: el 30/11 se aplica a una inscripción de diciembre un
// código que vence el 30/11. Con un código que vence el 15/12, una cotización a las 23:59:59.999 del 15/12 y un envío a las 00:00:00.000 del 16/12: el envío responde `NO_VIGENTE` (va antes de `MONTO_CAMBIO`).
// Criterio 16 (crítico, HU-10): con `plan_ids` igual a `[P1]`, el código aplica a una matrícula de P1 y responde `NO_APLICA_AL_PLAN` con P2; con `plan_ids` nulo, aplica a cualquier plan de la academia, también a uno creado después. Se compara con el plan elegido, no con su precio.
// Criterio 17 (crítico, RN-12, HU-10, DR-4): los usos se cuentan con la definición y «ahora». Con `usos_maximos` 2: K1 y K2 aplican; K3 recibe `AGOTADO`; vence la reserva de K1 sin pagar y K3 aplica. Con `usos_por_alumno` 1: el alumno A renueva diciembre con el código y, al renovar enero con el
// mismo código, recibe `LIMITE_DEL_ALUMNO`; si su pago de diciembre se rechaza, el uso se libera y puede usarlo en enero. Con `usos_por_alumno` nulo, solo cuenta el límite total. Las matrículas `FINALIZADA` cuentan.
// Lecturas estrictas elegidas: (1) los motivos se prueban con la cotización pública (que no escribe) y, para `LIMITE_DEL_ALUMNO`, con `PUT …/descuento` y con la renovación, donde el alumno se conoce; (2) los bordes de Lima usan la cotización: el 30/11 a las 23:59:59.999 la de diciembre es la del
// mes siguiente (`mes: "2026-12"`, con la ventana abierta), y el 31/12 la de enero también; (3) la comparación de «igual que uno que no existe» es el texto completo de la respuesta; (4) el envío a las 00:00:00.000 del 16/12 con un `montoMostrado` equivocado y el código vencido responde
// `NO_VIGENTE`, y el mismo cuerpo con el código vigente responde `MONTO_CAMBIO` (el control).

const ZONA_ORIGINAL = process.env['TZ'];

describe.each(['UTC', 'Asia/Tokyo'])(
  'validación de los códigos con el proceso en TZ=%s (criterios 14 a 17)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: Escenario015;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe015(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const admin = () => esc.e.adminA.id;
    const instantanea = async () => ({
      tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
      auditoria: JSON.stringify(await leerAuditoriaDeAcademia(A())),
    });
    const cotizar = (codigo: string, opciones: { planId?: string; claseIds?: string[]; mes?: string } = {}) =>
      cotizarConCodigo(ctx, esc, codigo, opciones);

    describe('criterio 14: los motivos y su orden', () => {
      it('un código que no existe, uno con un texto no válido y uno inactivo responden NO_EXISTE; el inactivo, igual que el inexistente (byte a byte)', async () => {
        await sembrarDescuento(A(), admin(), { codigo: 'APAGADO10', activo: false });

        const inexistente = await cotizar('NOEXISTE99');
        const noValido = await cotizar('ÑAÑA-ÑAÑA');
        const inactivo = await cotizar('APAGADO10');

        for (const respuesta of [inexistente, noValido, inactivo]) {
          expect(resumenDeMotivo(respuesta), respuesta.texto).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
        }
        expect(inactivo.texto, 'un código desactivado se informa como no existe').toBe(inexistente.texto);
      });

      it('un código fuera de sus fechas responde NO_VIGENTE: uno que ya venció y uno que empieza mañana', async () => {
        await sembrarDescuento(A(), admin(), {
          codigo: 'VENCIDO10',
          fechaInicio: '2026-01-01',
          fechaFin: '2026-11-10',
        });
        await sembrarDescuento(A(), admin(), { codigo: 'FUTURO10', fechaInicio: '2026-11-12', fechaFin: '2026-12-31' });

        const vencido = await cotizar('VENCIDO10');
        const futuro = await cotizar('FUTURO10');

        expect(resumenDeMotivo(vencido)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_VIGENTE']);
        expect(resumenDeMotivo(futuro)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_VIGENTE']);
      });

      it('las dos fechas están incluidas: un código que empieza hoy y uno que termina hoy se aplican', async () => {
        await sembrarDescuento(A(), admin(), {
          codigo: 'EMPIEZAHOY',
          fechaInicio: '2026-11-11',
          fechaFin: '2026-11-30',
        });
        await sembrarDescuento(A(), admin(), {
          codigo: 'TERMINAHOY',
          fechaInicio: '2026-11-01',
          fechaFin: '2026-11-11',
        });

        expect((await cotizar('EMPIEZAHOY')).status).toBe(200);
        expect((await cotizar('TERMINAHOY')).status).toBe(200);
      });

      it('un código de otros planes responde NO_APLICA_AL_PLAN y uno sin usos disponibles responde AGOTADO', async () => {
        await sembrarDescuento(A(), admin(), { codigo: 'SOLOPLAN2', planIds: [esc.plan2.id] });
        const agotado = await sembrarDescuento(A(), admin(), { codigo: 'AGOTADO10', usosMaximos: 1 });
        await sembrarUsoDelCodigo(A(), (await sembrarCobrable(esc.e)).matriculaId, agotado, 'VIGENTE');

        const otroPlan = await cotizar('SOLOPLAN2');
        const sinUsos = await cotizar('AGOTADO10');

        expect(resumenDeMotivo(otroPlan)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_APLICA_AL_PLAN']);
        expect(resumenDeMotivo(sinUsos)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
      });

      it('un código que falla por varios motivos responde el primero de la lista', async () => {
        const usado = async (codigo: string, opciones: Parameters<typeof sembrarDescuento>[2]) => {
          const sembrado = await sembrarDescuento(A(), admin(), { codigo, usosMaximos: 1, ...opciones });
          await sembrarUsoDelCodigo(A(), (await sembrarCobrable(esc.e)).matriculaId, sembrado, 'VIGENTE');
        };
        await usado('VENCIDOAGOTA', { fechaFin: '2026-11-10' });
        await usado('PLANYAGOTADO', { planIds: [esc.plan2.id] });
        await usado('TODOMAL10', { fechaFin: '2026-11-10', planIds: [esc.plan2.id], activo: false });
        await usado('VENCIDOYPLAN', { fechaFin: '2026-11-10', planIds: [esc.plan2.id] });

        expect(resumenDeMotivo(await cotizar('VENCIDOAGOTA'))[2], 'vencido y agotado').toBe('NO_VIGENTE');
        expect(resumenDeMotivo(await cotizar('PLANYAGOTADO'))[2], 'otro plan y agotado').toBe('NO_APLICA_AL_PLAN');
        expect(resumenDeMotivo(await cotizar('TODOMAL10'))[2], 'inactivo, vencido, otro plan y agotado').toBe(
          'NO_EXISTE',
        );
        expect(resumenDeMotivo(await cotizar('VENCIDOYPLAN'))[2], 'vencido y de otro plan').toBe('NO_VIGENTE');
      });

      it('la cotización no conoce al alumno y no comprueba LIMITE_DEL_ALUMNO: un código con un uso por alumno ya usado sigue cotizando', async () => {
        const limitado = await sembrarDescuento(A(), admin(), {
          codigo: 'UNPORALUMNO',
          usosPorAlumno: 1,
          usosMaximos: 50,
        });
        await sembrarUsoDelCodigo(A(), (await sembrarCobrable(esc.e)).matriculaId, limitado, 'VIGENTE');

        const respuesta = await cotizar('UNPORALUMNO');

        expect(respuesta.status, respuesta.texto).toBe(200);
      });

      it('PUT …/descuento sí conoce al alumno: LIMITE_DEL_ALUMNO cuando ya usó el código, y AGOTADO va antes que LIMITE_DEL_ALUMNO', async () => {
        const limitado = await sembrarDescuento(A(), admin(), {
          codigo: 'UNPORALUMNO',
          usosPorAlumno: 1,
          usosMaximos: 50,
        });
        const estrecho = await sembrarDescuento(A(), admin(), {
          codigo: 'ESTRECHO10',
          usosPorAlumno: 1,
          usosMaximos: 1,
        });
        const alumno = await sembrarCobrable(esc.e);
        // El mismo alumno ya tiene una matrícula pagada de otro mes con cada código: son sus usos.
        await sembrarUsoDeOtroMes(A(), alumno.alumnoId, esc.e.plan.id, { anio: 2026, mes: 10 }, limitado);
        await sembrarUsoDeOtroMes(A(), alumno.alumnoId, esc.e.plan.id, { anio: 2026, mes: 9 }, estrecho);
        const antes = await instantanea();

        const limite = await aplicarEnRecepcion(ctx, esc.cookies.secretaria, alumno.solicitudId, 'UNPORALUMNO');
        const agotadoGanaAlLimite = await aplicarEnRecepcion(
          ctx,
          esc.cookies.secretaria,
          alumno.solicitudId,
          'ESTRECHO10',
        );

        expect(resumenDeMotivo(limite)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'LIMITE_DEL_ALUMNO']);
        expect(resumenDeMotivo(agotadoGanaAlLimite)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
        expect(await instantanea(), 'un rechazo no escribe ni audita').toEqual(antes);
      });

      it('ningún rechazo escribe ni audita: la instantánea de todas las tablas no cambia con ninguno de los cinco motivos', async () => {
        await sembrarDescuento(A(), admin(), { codigo: 'VENCIDO10', fechaFin: '2026-11-10' });
        await sembrarDescuento(A(), admin(), { codigo: 'SOLOPLAN2', planIds: [esc.plan2.id] });
        const antes = await instantanea();

        for (const codigo of ['NOEXISTE99', 'VENCIDO10', 'SOLOPLAN2']) await cotizar(codigo);

        expect(await instantanea()).toEqual(antes);
      });
    });

    describe('criterio 15: vigencia en America/Lima', () => {
      const CODIGO_DE_DICIEMBRE = { codigo: 'DICIEMBRE10', fechaInicio: '2026-12-01', fechaFin: '2026-12-31' };

      it.each([
        [
          '2026-12-01T04:59:59.999Z',
          '30/11 a las 23:59:59.999 de Lima (la inscripción es de diciembre, el mes siguiente)',
          '2026-12',
          false,
        ],
        ['2026-12-01T05:00:00.000Z', '1/12 a las 00:00:00.000 de Lima', undefined, true],
        [
          '2027-01-01T00:30:00.000Z',
          '31/12 a las 19:30 de Lima (ya es 1/1 en UTC; la inscripción es de enero)',
          '2027-01',
          true,
        ],
        ['2027-01-01T04:59:59.999Z', '31/12 a las 23:59:59.999 de Lima', '2027-01', true],
        ['2027-01-01T05:00:00.000Z', '1/1 a las 00:00:00.000 de Lima', undefined, false],
      ] as [string, string, string | undefined, boolean][])(
        'con un código del 1/12 al 31/12/2026, a las %s (%s): %s',
        async (instante, _nombre, mes, seAplica) => {
          await sembrarDescuento(A(), admin(), CODIGO_DE_DICIEMBRE);
          ctx.reloj.fijar(new Date(instante));

          const respuesta = await cotizar('DICIEMBRE10', { mes });

          if (seAplica) {
            expect(respuesta.status, respuesta.texto).toBe(200);
            expect(descuentoDe(respuesta.body)?.codigo).toBe('DICIEMBRE10');
          } else {
            expect(resumenDeMotivo(respuesta), respuesta.texto).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_VIGENTE']);
          }
        },
      );

      it('la fecha que cuenta es la de Lima, no la de UTC ni la del servidor: el 31/12 a las 19:30 de Lima (1/1 en UTC) el código que vence el 31/12 sigue vigente', async () => {
        await sembrarDescuento(A(), admin(), {
          codigo: 'FINDEANIO',
          fechaInicio: '2026-12-01',
          fechaFin: '2026-12-31',
        });
        ctx.reloj.fijar(enLima('2026-12-31', '19:30'));

        const respuesta = await cotizar('FINDEANIO', { mes: '2027-01' });

        expect(respuesta.status, respuesta.texto).toBe(200);
      });

      it('la vigencia se mira con la fecha del momento en que se aplica, no con el mes de la mensualidad: el 30/11 se aplica a diciembre un código que vence el 30/11', async () => {
        await sembrarDescuento(A(), admin(), {
          codigo: 'VENCEEL30',
          fechaInicio: '2026-11-01',
          fechaFin: '2026-11-30',
        });

        ctx.reloj.fijar(enLima('2026-11-30', '10:00'));
        const el30 = await cotizar('VENCEEL30', { mes: '2026-12' });
        ctx.reloj.fijar(enLima('2026-12-01', '00:00'));
        const el1 = await cotizar('VENCEEL30', { mes: '2026-12' });

        expect(el30.status, el30.texto).toBe(200);
        expect(resumenDeMotivo(el1)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_VIGENTE']);
      });

      it('un código que vence el 15/12: la cotización a las 23:59:59.999 del 15/12 lo acepta y el envío a las 00:00:00.000 del 16/12 responde NO_VIGENTE, antes que MONTO_CAMBIO', async () => {
        await sembrarDescuento(A(), admin(), {
          codigo: 'VENCEEL15',
          fechaInicio: '2026-12-01',
          fechaFin: '2026-12-15',
        });
        await sembrarDescuento(A(), admin(), {
          codigo: 'VIGENTE16',
          fechaInicio: '2026-12-01',
          fechaFin: '2026-12-31',
        });
        const cotizacion = enLima('2026-12-15', '23:59:59.999');
        const envio = enLima('2026-12-16', '00:00:00.000');
        ctx.reloj.fijar(cotizacion);
        const cotizada = await cotizar('VENCEEL15');
        // Un monto equivocado a propósito: si MONTO_CAMBIO fuera antes que el código, el envío con el código vencido lo respondería.
        const vencido = await cuerpoDeEnvioConCodigo(esc, {
          codigo: 'VENCEEL15',
          ahora: cotizacion,
          montoMostrado: '1.00',
        });
        const vigente = await cuerpoDeEnvioConCodigo(esc, {
          codigo: 'VIGENTE16',
          ahora: cotizacion,
          montoMostrado: '1.00',
        });
        ctx.reloj.fijar(envio);
        const antes = await instantanea();

        const conElVencido = await enviarInscripcion(ctx, vencido);
        const control = await enviarInscripcion(ctx, vigente);

        expect(cotizada.status, cotizada.texto).toBe(200);
        expect(resumenDeMotivo(conElVencido), conElVencido.texto).toEqual([
          409,
          'DESCUENTO_NO_APLICABLE',
          'NO_VIGENTE',
        ]);
        expect(resumen(control), 'control: con un código vigente y el mismo monto equivocado, MONTO_CAMBIO').toEqual([
          409,
          'MONTO_CAMBIO',
        ]);
        expect(await instantanea(), 'los dos rechazos no escriben ni auditan').toEqual(antes);
      });
    });

    describe('criterio 16: planes', () => {
      it('con plan_ids igual a [P1], el código aplica a P1 y responde NO_APLICA_AL_PLAN con P2, sin importar el precio', async () => {
        await sembrarDescuento(A(), admin(), { codigo: 'SOLOP1', planIds: [esc.e.plan.id] });
        const gemelo = await crearPlanCompatible(A(), { nombre: 'Plan gemelo del P1', precio: esc.e.plan.precio });

        const conP1 = await cotizar('SOLOP1');
        const conP2 = await cotizar('SOLOP1', { planId: esc.plan2.id, claseIds: [esc.e.lunes.id] });
        const conElMismoPrecio = await cotizar('SOLOP1', { planId: gemelo.id });

        expect(conP1.status, conP1.texto).toBe(200);
        expect(resumenDeMotivo(conP2)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_APLICA_AL_PLAN']);
        expect(resumenDeMotivo(conElMismoPrecio), 'se compara con el plan, no con su precio').toEqual([
          409,
          'DESCUENTO_NO_APLICABLE',
          'NO_APLICA_AL_PLAN',
        ]);
      });

      it('con plan_ids nulo, el código aplica a cualquier plan de la academia, también a uno creado después', async () => {
        await sembrarDescuento(A(), admin(), { codigo: 'PARATODOS', planIds: null });
        const posterior = await crearPlanCompatible(A(), { nombre: 'Plan creado después del código', precio: '95.00' });

        const conP1 = await cotizar('PARATODOS');
        const conP2 = await cotizar('PARATODOS', { planId: esc.plan2.id, claseIds: [esc.e.lunes.id] });
        const conElPosterior = await cotizar('PARATODOS', { planId: posterior.id });

        for (const respuesta of [conP1, conP2, conElPosterior]) expect(respuesta.status, respuesta.texto).toBe(200);
      });

      it('con varios planes en plan_ids aplica a cada uno de ellos y a ningún otro', async () => {
        await sembrarDescuento(A(), admin(), { codigo: 'DOSPLANES', planIds: [esc.e.plan.id, esc.plan2.id] });
        const otro = await crearPlanCompatible(A(), { nombre: 'Plan fuera de la lista', precio: '60.00' });

        expect((await cotizar('DOSPLANES')).status).toBe(200);
        expect((await cotizar('DOSPLANES', { planId: esc.plan2.id, claseIds: [esc.e.lunes.id] })).status).toBe(200);
        expect(resumenDeMotivo(await cotizar('DOSPLANES', { planId: otro.id }))[2]).toBe('NO_APLICA_AL_PLAN');
      });
    });

    describe('criterio 17: usos totales y por alumno', () => {
      it('con usos_maximos 2: K1 y K2 aplican, K3 recibe AGOTADO y, cuando vence la reserva de K1 sin pagar, K3 aplica', async () => {
        const codigo = await sembrarDescuento(A(), admin(), { codigo: 'DOSUSOS10', usosMaximos: 2 });
        const descuento = { tipo: 'PORCENTAJE', valor: '10' } as const;
        const t1 = AHORA_015;
        const t2 = enLima('2026-11-11', '12:00');
        const t3 = enLima('2026-11-11', '13:00');
        const t4 = enLima('2026-11-12', '10:30');
        const enviar = async (instante: Date) => {
          ctx.reloj.fijar(instante);
          return enviarInscripcion(
            ctx,
            await cuerpoDeEnvioConCodigo(esc, { codigo: 'DOSUSOS10', ahora: instante, descuento }),
          );
        };

        const k1 = await enviar(t1);
        const k2 = await enviar(t2);
        const k3 = await enviar(t3);
        const despues = await enviar(t4);

        expect(k1.status, k1.texto).toBe(201);
        expect(k2.status, k2.texto).toBe(201);
        expect(resumenDeMotivo(k3), k3.texto).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
        expect(despues.status, 'la reserva de K1 venció el 12/11 a las 10:00: ya no es uso').toBe(201);
        expect(await usosDelCodigo(A(), codigo.id, t4)).toBe(2);
      });

      it('las matrículas FINALIZADA cuentan: un uso de un mes pasado sigue siendo uso', async () => {
        const codigo = await sembrarDescuento(A(), admin(), { codigo: 'PASADO10', usosMaximos: 1 });
        const vieja = await sembrarSolicitud(A(), {
          planId: esc.e.plan.id,
          claseIds: [esc.e.lunes.id],
          mes: { anio: 2026, mes: 9 },
          // Una matrícula FINALIZADA de un mes pasado ya no tiene reserva (el CHECK matriculas_reserva_dentro_del_mes
          // no admite una reserva fuera del mes).
          reservaVenceEn: null,
        });
        await sembrarUsoDelCodigo(A(), vieja.matriculaId, codigo, 'FINALIZADA');

        const respuesta = await cotizar('PASADO10');

        expect(resumenDeMotivo(respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
      });

      it('una matrícula cancelada y una reserva vencida no son uso', async () => {
        const codigo = await sembrarDescuento(A(), admin(), { codigo: 'LIBRES10', usosMaximos: 1 });
        const cancelada = await sembrarCobrable(esc.e, { estado: 'CANCELADA' });
        const vencida = await sembrarCobrable(esc.e, { estado: 'PENDIENTE_PAGO_VENCIDA' });
        await aplicarEnMatricula(A(), cancelada.matriculaId, codigo);
        await aplicarEnMatricula(A(), vencida.matriculaId, codigo);

        const respuesta = await cotizar('LIBRES10');

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(await usosDelCodigo(A(), codigo.id, AHORA_015)).toBe(0);
      });

      it('con usos_por_alumno nulo, solo cuenta el límite total: el mismo alumno puede usar el código en otro mes', async () => {
        const codigo = await sembrarDescuento(A(), admin(), {
          codigo: 'SINLIMITE',
          usosPorAlumno: null,
          usosMaximos: 50,
        });
        const alumno = await crearAlumnoDeNoviembre(ctx, esc);
        await abrirCajaPara(esc, INSTANTES.viernes27);
        const cookies = en(ctx, esc, INSTANTES.viernes27);

        const uno = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
          total: '108.00',
          sobre: { codigoDescuento: 'SINLIMITE' },
        });

        renovacionDe(uno.respuesta, 201);
        await abrirCajaPara(esc, enLima('2026-12-28', '10:00'));
        const cookiesDeEnero = en(ctx, esc, enLima('2026-12-28', '10:00'));
        const dos = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookiesDeEnero.secretaria, alumno.alumnoId, {
          seleccion: { mes: '2027-01' },
          total: '108.00',
          sobre: { codigoDescuento: 'SINLIMITE' },
        });
        renovacionDe(dos.respuesta, 201);
        expect(await usosDelCodigo(A(), codigo.id, enLima('2026-12-28', '10:00'), alumno.alumnoId)).toBe(2);
      });

      it('con usos_por_alumno 1: el alumno renueva diciembre con el código y al renovar enero recibe LIMITE_DEL_ALUMNO; otro alumno sí puede usarlo', async () => {
        await sembrarDescuento(A(), admin(), { codigo: 'UNAVEZ10', usosPorAlumno: 1, usosMaximos: 50 });
        const alumno = await crearAlumnoDeNoviembre(ctx, esc);
        const otro = await crearAlumnoDeNoviembre(ctx, esc);
        await abrirCajaPara(esc, INSTANTES.viernes27);
        const noviembre = en(ctx, esc, INSTANTES.viernes27);
        const diciembre = await registrarRenovacion(ctx, esc, 'EFECTIVO', noviembre.secretaria, alumno.alumnoId, {
          total: '108.00',
          sobre: { codigoDescuento: 'UNAVEZ10' },
        });
        renovacionDe(diciembre.respuesta, 201);

        const instante = enLima('2026-12-28', '10:00');
        await abrirCajaPara(esc, instante);
        const cookies = en(ctx, esc, instante);
        const enero = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
          seleccion: { mes: '2027-01' },
          total: '108.00',
          sobre: { codigoDescuento: 'UNAVEZ10' },
        });
        const deOtro = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, otro.alumnoId, {
          seleccion: { mes: '2027-01' },
          total: '108.00',
          sobre: { codigoDescuento: 'UNAVEZ10' },
        });

        expect(resumenDeMotivo(enero.respuesta), enero.respuesta.texto).toEqual([
          409,
          'DESCUENTO_NO_APLICABLE',
          'LIMITE_DEL_ALUMNO',
        ]);
        expect(deOtro.respuesta.status, deOtro.respuesta.texto).toBe(201);
      });

      it('con usos_por_alumno 1: si el pago de diciembre se rechaza, el uso se libera y el alumno puede usarlo en enero', async () => {
        const codigo = await sembrarDescuento(A(), admin(), { codigo: 'UNAVEZ10', usosPorAlumno: 1, usosMaximos: 50 });
        const alumno = await crearAlumnoDeNoviembre(ctx, esc);
        await abrirCajaPara(esc, INSTANTES.viernes27);
        const noviembre = en(ctx, esc, INSTANTES.viernes27);
        const diciembre = await registrarRenovacion(ctx, esc, 'YAPE', noviembre.secretaria, alumno.alumnoId, {
          total: '108.00',
          sobre: { codigoDescuento: 'UNAVEZ10' },
        });
        const registrada = renovacionDe(diciembre.respuesta, 201);
        expect(
          await usosDelCodigo(A(), codigo.id, INSTANTES.viernes27, alumno.alumnoId),
          'en verificación: ya es un uso',
        ).toBe(1);

        const rechazo = await ctx.http.post(
          rutaRechazo(registrada.pago.id),
          { motivo: 'La imagen no se lee' },
          { cookie: noviembre.secretaria },
        );
        const instante = enLima('2026-12-28', '10:00');
        await abrirCajaPara(esc, instante);
        const cookies = en(ctx, esc, instante);
        const enero = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumno.alumnoId, {
          seleccion: { mes: '2027-01' },
          total: '108.00',
          sobre: { codigoDescuento: 'UNAVEZ10' },
        });

        expect(rechazo.status, rechazo.texto).toBe(200);
        renovacionDe(enero.respuesta, 201);
        expect(
          await usosDelCodigo(A(), codigo.id, instante, alumno.alumnoId),
          'el de diciembre se liberó y queda el de enero',
        ).toBe(1);
      });
    });
  },
);
