// spec: 015-codigos-descuento (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_DESCUENTO_APLICADO,
  ACCION_DESCUENTO_QUITADO,
  aplicarEnMatricula,
  aplicarEnRecepcion,
  comprobarDescuentoAplicado,
  descuentoDe,
  detallesDe,
  type Escenario015,
  leerMatriculaConDescuento,
  prepararEscenarioDe015,
  quitarEnRecepcion,
  resumen,
  retenerMatricula,
  resumenDeMotivo,
  sembrarDescuento,
  sembrarUsoDeOtroMes,
  sinErroresDelServidor,
  solicitudDeRespuesta,
  usosDelCodigo,
  AHORA_015,
  type CodigoSembrado,
} from '../../utilidades/escenario-descuentos';
import { cuerpoAjuste, cuerpoCobro, rutaAjuste, rutaCobro, sembrarCobrable } from '../../utilidades/escenario-pagos';
import {
  datosDeComprobante,
  sembrarEnVerificacion,
  sembrarRechazada,
  subirComprobante,
} from '../../utilidades/escenario-pagos-007b';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import {
  conRetencion,
  IP_RE,
  type Objeto,
  type RespuestaApi,
  type SolicitudSembrada,
} from '../../utilidades/inscripciones';
import { ACCION_MONTO_AJUSTADO, leerPagos } from '../../utilidades/pagos';

// Criterio 21 (crítico, HU-10, 2.1, RN-22, DR-7): `PUT /api/solicitudes/{id}/descuento` con `{ codigo }` (`aplicarDescuentoSchema`, estricto) aplica el código a la matrícula de la solicitud, y `DELETE` lo quita. Solo con estado visible `PENDIENTE_PAGO` o `PAGO_RECHAZADO`; en los demás, 409
// `SOLICITUD_NO_AJUSTABLE` con `detalles: { estado }`. Orden: actor (401) → solicitud (404) → estado → código (409 `DESCUENTO_NO_APLICABLE`, con `LIMITE_DEL_ALUMNO`). Responde 200 con `{ solicitud }` (el elemento del panel, con su `monto` nuevo y su `descuento`). Reemplazar un código por otro libera el uso del anterior y
// toma el del nuevo. El mismo código que ya tiene, o quitar cuando no hay, responde 200 sin escribir ni auditar. Audita `MATRICULA_DESCUENTO_APLICADO` o `MATRICULA_DESCUENTO_QUITADO` (entidad `matricula`, con `datosAntes` y `datosDespues` de `{ descuento, total }`, sin DNI). Con `PAGO_RECHAZADO`, la matrícula
// está `CANCELADA` y el uso se toma al volver a pagar (criterio 27).
// Criterio 22 (crítico, D-03, RN-25): el ajuste del administrador (criterio 11 de 007) y el descuento se combinan en el orden de D-03: el ajuste reemplaza la base y el código se aplica sobre él. Ajustar una solicitud con descuento recalcula el total; la auditoría `MATRICULA_MONTO_AJUSTADO` guarda el total con descuento. Un ajuste y un `PUT …/descuento`
// simultáneos sobre la misma solicitud terminan los dos, en cualquier orden, sin `40P01`, y el total final es el de los dos aplicados.
// Criterio 23 (crítico, HU-07, HU-08, HU-10, D-03, D-04): el cobro en efectivo (007a) y el comprobante público (007b) de una solicitud con descuento usan el total a cobrar. Con un `PUT …/descuento` mientras la secretaria tiene el cobro abierto, el cobro responde 409 `MONTO_CAMBIO` con el total nuevo; con un comprobante
// subido con el monto sin descuento, 409 `MONTO_DISTINTO`. Un cobro y un `PUT …/descuento` simultáneos terminan de uno de dos modos: el cobro primero (201 con el total de antes) y el `PUT` con 409 `SOLICITUD_NO_AJUSTABLE`; o el `PUT` primero y el cobro con `MONTO_CAMBIO`. Nunca queda un pago con un monto distinto del total de su matrícula.
// Lecturas estrictas elegidas: (1) los estados visibles que no se ajustan son `CONFIRMADA`, `VENCIDA`, `CANCELADA` y `EN_VERIFICACION`; (2) en `datosAntes` y `datosDespues`, `descuento` es el descuento aplicado (`null` si no hay) y `total` el total con dos decimales; (3) las carreras se arman reteniendo la fila del alumno: las dos
// peticiones quedan esperando en el mismo orden en que se envían y, al soltar, terminan en ese orden; (4) «simultáneos» de ajuste y descuento se prueba en los dos órdenes de llegada.

const DIEZ_POR_CIENTO = { tipo: 'PORCENTAJE', valor: '10' } as const;

describe('recepción: aplicar y quitar un código en una solicitud (criterios 21 a 23)', () => {
  let ctx: AppCarnet;
  let esc: Escenario015;
  let verano10: CodigoSembrado;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe015(ctx);
    verano10 = await sembrarDescuento(esc.e.A.id, esc.e.adminA.id, {
      codigo: 'VERANO10',
      tipo: 'PORCENTAJE',
      valor: '10',
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const admin = () => esc.e.adminA.id;
  const instantanea = async () => ({
    tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
    auditoria: JSON.stringify(await leerAuditoriaDeAcademia(A())),
  });
  const aplicar = (c: SolicitudSembrada, codigo: unknown, cookie = esc.cookies.secretaria) =>
    aplicarEnRecepcion(ctx, cookie, c.solicitudId, codigo);
  const quitar = (c: SolicitudSembrada, cookie = esc.cookies.secretaria) =>
    quitarEnRecepcion(ctx, cookie, c.solicitudId);
  const cobrar = (c: SolicitudSembrada, monto: string, cookie = esc.cookies.secretaria) =>
    ctx.http.post(rutaCobro(c.solicitudId), cuerpoCobro(monto), { cookie });
  const ajustar = (c: SolicitudSembrada, monto: string, cookie = esc.cookies.admin) =>
    ctx.http.post(rutaAjuste(c.solicitudId), cuerpoAjuste(monto), { cookie });
  const matricula = (c: SolicitudSembrada) => leerMatriculaConDescuento(A(), c.matriculaId);

  describe('criterio 21: aplicar o quitar un código', () => {
    it('PUT aplica el código a una solicitud PENDIENTE_PAGO: 200 con { solicitud } (el elemento del panel) con el monto nuevo y su descuento, y la matrícula guarda el tipo y el valor', async () => {
      const cliente = await sembrarCobrable(esc.e);

      const respuesta = await aplicar(cliente, ' verano-10 ');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['solicitud']);
      const solicitud = solicitudDeRespuesta(respuesta);
      expect(solicitud).toMatchObject({ id: cliente.solicitudId, estado: 'PENDIENTE_PAGO', monto: '38.00' });
      comprobarDescuentoAplicado(descuentoDe(solicitud), {
        codigo: 'VERANO10',
        ...DIEZ_POR_CIENTO,
        totalSinDescuento: '42.00',
        montoDescontado: '4.00',
        total: '38.00',
      });
      expect(await matricula(cliente)).toMatchObject({
        estado: 'RESERVADA',
        monto_calculado: '42.00',
        descuento_id: verano10.id,
        descuento_tipo: 'PORCENTAJE',
        descuento_valor: '10.00',
      });
      expect(respuesta.texto).not.toContain(verano10.id);
    });

    it('audita MATRICULA_DESCUENTO_APLICADO (entidad matricula, el actor, la IP, datosAntes y datosDespues de { descuento, total }), sin el DNI', async () => {
      const cliente = await sembrarCobrable(esc.e);

      await aplicar(cliente, 'VERANO10', esc.cookies.admin);

      const filas = await leerAuditoriaDeAcademia(A(), ACCION_DESCUENTO_APLICADO);
      expect(filas).toHaveLength(1);
      const [fila] = filas;
      expect(fila).toMatchObject({
        entidad: 'matricula',
        entidad_id: cliente.matriculaId,
        actor_tipo: 'USUARIO',
        actor_id: admin(),
      });
      expect(fila?.ip).toMatch(IP_RE);
      const antes = fila?.datos_antes as Objeto;
      const despues = fila?.datos_despues as Objeto;
      expect(Object.keys(antes).sort()).toEqual(['descuento', 'total']);
      expect(Object.keys(despues).sort()).toEqual(['descuento', 'total']);
      expect(antes['descuento'] ?? null).toBeNull();
      expect(antes['total']).toBe('42.00');
      expect((despues['descuento'] as Objeto)['codigo']).toBe('VERANO10');
      expect(despues['total']).toBe('38.00');
      expect(JSON.stringify(fila), 'la auditoría no lleva el DNI').not.toContain(cliente.dni);
    });

    it('un monto fijo mayor que el total deja S/ 1 (nunca S/ 0)', async () => {
      await sembrarDescuento(A(), admin(), { codigo: 'GRANDE50', tipo: 'MONTO_FIJO', valor: '50.00' });
      const cliente = await sembrarCobrable(esc.e);

      const respuesta = await aplicar(cliente, 'GRANDE50');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(solicitudDeRespuesta(respuesta)['monto']).toBe('1.00');
      comprobarDescuentoAplicado(descuentoDe(solicitudDeRespuesta(respuesta)), {
        codigo: 'GRANDE50',
        tipo: 'MONTO_FIJO',
        valor: '50.00',
        totalSinDescuento: '42.00',
        montoDescontado: '41.00',
        total: '1.00',
      });
    });

    it('con PAGO_RECHAZADO también se aplica: la matrícula está CANCELADA y el uso no se toma todavía (se toma al volver a pagar)', async () => {
      const rechazada = await sembrarRechazada(esc.e, {});

      const respuesta = await aplicar(rechazada, 'VERANO10');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(solicitudDeRespuesta(respuesta)).toMatchObject({ estado: 'PAGO_RECHAZADO', monto: '38.00' });
      expect(await matricula(rechazada)).toMatchObject({ estado: 'CANCELADA', descuento_id: verano10.id });
      expect(await usosDelCodigo(A(), verano10.id, AHORA_015), 'una matrícula cancelada no es uso').toBe(0);
    });

    it.each([
      [
        'CONFIRMADA',
        async (e: Escenario015) => {
          const cliente = await sembrarCobrable(e.e);
          await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro('42.00'), { cookie: e.cookies.secretaria });
          return cliente;
        },
      ],
      ['VENCIDA', (e: Escenario015) => sembrarCobrable(e.e, { estado: 'PENDIENTE_PAGO_VENCIDA' })],
      ['CANCELADA', (e: Escenario015) => sembrarCobrable(e.e, { estado: 'CANCELADA' })],
      ['EN_VERIFICACION', (e: Escenario015) => sembrarEnVerificacion(e.e)],
    ] as [string, (e: Escenario015) => Promise<SolicitudSembrada>][])(
      'una solicitud %s responde 409 SOLICITUD_NO_AJUSTABLE con detalles.estado, tanto con PUT como con DELETE, sin escribir ni auditar',
      async (estado, preparar) => {
        const cliente = await preparar(esc);
        const antes = await instantanea();

        const poner = await aplicar(cliente, 'VERANO10');
        const sacar = await quitar(cliente);

        for (const respuesta of [poner, sacar]) {
          expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SOLICITUD_NO_AJUSTABLE']);
          expect(detallesDe(respuesta)['estado']).toBe(estado);
        }
        expect(await instantanea()).toEqual(antes);
      },
    );

    it('el orden de las respuestas: la solicitud que no existe (404) va antes que el código, y el estado (409 SOLICITUD_NO_AJUSTABLE) antes que el código (409 DESCUENTO_NO_APLICABLE)', async () => {
      const confirmada = await sembrarCobrable(esc.e);
      await cobrar(confirmada, '42.00');
      const pendiente = await sembrarCobrable(esc.e);

      const inexistente = await aplicarEnRecepcion(
        ctx,
        esc.cookies.secretaria,
        '00000000-0000-4000-8000-000000000000',
        'NOEXISTE99',
      );
      const estadoPrimero = await aplicar(confirmada, 'NOEXISTE99');
      const codigoDespues = await aplicar(pendiente, 'NOEXISTE99');

      expect(resumen(inexistente)).toEqual([404, 'NO_ENCONTRADO']);
      expect(resumen(estadoPrimero)).toEqual([409, 'SOLICITUD_NO_AJUSTABLE']);
      expect(resumenDeMotivo(codigoDespues)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
    });

    it.each([
      ['un código que no existe', () => 'NOEXISTE99', 'NO_EXISTE'],
      ['un texto no válido', () => 'VERAÑO10', 'NO_EXISTE'],
      [
        'un código que ya venció',
        async () => (await sembrarDescuento(A(), admin(), { codigo: 'VENCIDO10', fechaFin: '2026-11-10' })).codigo,
        'NO_VIGENTE',
      ],
      [
        'un código de otro plan',
        async () => (await sembrarDescuento(A(), admin(), { codigo: 'SOLOPLAN2', planIds: [esc.plan2.id] })).codigo,
        'NO_APLICA_AL_PLAN',
      ],
    ] as [string, () => string | Promise<string>, string][])(
      '%s responde 409 DESCUENTO_NO_APLICABLE y no escribe ni audita',
      async (_nombre, codigo, motivo) => {
        const cliente = await sembrarCobrable(esc.e);
        const texto = await codigo();
        const antes = await instantanea();

        const respuesta = await aplicar(cliente, texto);

        expect(resumenDeMotivo(respuesta), respuesta.texto).toEqual([409, 'DESCUENTO_NO_APLICABLE', motivo]);
        expect(await instantanea()).toEqual(antes);
      },
    );

    it('un código agotado responde AGOTADO y uno que el alumno ya usó el máximo de veces responde LIMITE_DEL_ALUMNO (con el alumno de la solicitud)', async () => {
      const agotado = await sembrarDescuento(A(), admin(), { codigo: 'AGOTADO10', usosMaximos: 1 });
      const unaVez = await sembrarDescuento(A(), admin(), { codigo: 'UNAVEZ10', usosMaximos: 50, usosPorAlumno: 1 });
      const otro = await sembrarCobrable(esc.e);
      await aplicarEnMatricula(A(), otro.matriculaId, agotado);
      const cliente = await sembrarCobrable(esc.e);
      await sembrarUsoDeOtroMes(A(), cliente.alumnoId, esc.e.plan.id, { anio: 2026, mes: 10 }, unaVez);

      const sinUsos = await aplicar(cliente, 'AGOTADO10');
      const limite = await aplicar(cliente, 'UNAVEZ10');

      expect(resumenDeMotivo(sinUsos)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
      expect(resumenDeMotivo(limite)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'LIMITE_DEL_ALUMNO']);
    });

    it('un cuerpo que no es { codigo } (campo de más, vacío, texto muy largo o que no es texto) responde 400 SOLICITUD_INVALIDA', async () => {
      const cliente = await sembrarCobrable(esc.e);
      const antes = await instantanea();
      const cuerpos: unknown[] = [
        { codigo: 'VERANO10', otro: 1 },
        {},
        { codigo: '' },
        { codigo: 'x'.repeat(41) },
        { codigo: 10 },
        { codigo: 'VERANO10', academiaId: esc.e.B.id },
      ];

      for (const cuerpo of cuerpos) {
        const respuesta = await ctx.http.enviar('PUT', `/api/solicitudes/${cliente.solicitudId}/descuento`, {
          cookie: esc.cookies.secretaria,
          cuerpo,
        });
        expect([respuesta.status, respuesta.body?.['codigo']], JSON.stringify(cuerpo)).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('reemplazar un código por otro libera el uso del anterior y toma el del nuevo', async () => {
      const primero = await sembrarDescuento(A(), admin(), { codigo: 'PRIMERO10', usosMaximos: 1 });
      const segundo = await sembrarDescuento(A(), admin(), {
        codigo: 'SEGUNDO20',
        tipo: 'MONTO_FIJO',
        valor: '20.00',
        usosMaximos: 1,
      });
      const uno = await sembrarCobrable(esc.e);
      const dos = await sembrarCobrable(esc.e);
      await aplicar(uno, 'PRIMERO10');
      const sinUsos = await aplicar(dos, 'PRIMERO10');

      const reemplazo = await aplicar(uno, 'SEGUNDO20');
      const ahoraSi = await aplicar(dos, 'PRIMERO10');

      expect(resumenDeMotivo(sinUsos)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
      expect(reemplazo.status, reemplazo.texto).toBe(200);
      expect(solicitudDeRespuesta(reemplazo)['monto']).toBe('22.00');
      expect(ahoraSi.status, 'el uso del primero quedó libre: lo toma la otra solicitud').toBe(200);
      expect(await matricula(uno)).toMatchObject({
        descuento_id: segundo.id,
        descuento_tipo: 'MONTO_FIJO',
        descuento_valor: '20.00',
      });
      expect(await matricula(dos)).toMatchObject({ descuento_id: primero.id });
      expect(await usosDelCodigo(A(), primero.id, AHORA_015)).toBe(1);
      expect(await usosDelCodigo(A(), segundo.id, AHORA_015)).toBe(1);
      const filas = await leerAuditoriaDeAcademia(A(), ACCION_DESCUENTO_APLICADO);
      expect(filas.filter((f) => f.entidad_id === uno.matriculaId)).toHaveLength(2);
    });

    it('reemplazar un código por otro cuando el nuevo no aplica no cambia nada: la solicitud conserva el anterior y su uso', async () => {
      await sembrarDescuento(A(), admin(), { codigo: 'ACTUAL10', usosMaximos: 1 });
      const cliente = await sembrarCobrable(esc.e);
      await aplicar(cliente, 'ACTUAL10');
      const antes = await instantanea();

      const respuesta = await aplicar(cliente, 'NOEXISTE99');

      expect(resumenDeMotivo(respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect(await instantanea()).toEqual(antes);
    });

    it('el mismo código que ya tiene responde 200 sin escribir ni auditar (aunque el código esté agotado por ella misma)', async () => {
      await sembrarDescuento(A(), admin(), { codigo: 'UNICO10', usosMaximos: 1 });
      const cliente = await sembrarCobrable(esc.e);
      await aplicar(cliente, 'UNICO10');
      const antes = await instantanea();
      const filaAntes = await matricula(cliente);

      const repetida = await aplicar(cliente, 'unico-10');

      expect(repetida.status, repetida.texto).toBe(200);
      expect(solicitudDeRespuesta(repetida)['monto']).toBe('38.00');
      expect(await matricula(cliente)).toEqual(filaAntes);
      expect(await instantanea()).toEqual(antes);
    });

    it('DELETE quita el código: la matrícula queda sin descuento, el monto vuelve al total sin descuento, el uso se libera y audita MATRICULA_DESCUENTO_QUITADO', async () => {
      await sembrarDescuento(A(), admin(), { codigo: 'UNICO10', usosMaximos: 1 });
      const cliente = await sembrarCobrable(esc.e);
      await aplicar(cliente, 'UNICO10');

      const respuesta = await quitar(cliente, esc.cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const solicitud = solicitudDeRespuesta(respuesta);
      expect(solicitud['monto']).toBe('42.00');
      expect('descuento' in solicitud, 'sin descuento, la clave no existe').toBe(false);
      expect(await matricula(cliente)).toMatchObject({
        descuento_id: null,
        descuento_tipo: null,
        descuento_valor: null,
      });
      const filas = await leerAuditoriaDeAcademia(A(), ACCION_DESCUENTO_QUITADO);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ entidad: 'matricula', entidad_id: cliente.matriculaId, actor_id: admin() });
      const antes = filas[0]?.datos_antes as Objeto;
      const despues = filas[0]?.datos_despues as Objeto;
      expect(Object.keys(antes).sort()).toEqual(['descuento', 'total']);
      expect(Object.keys(despues).sort()).toEqual(['descuento', 'total']);
      expect((antes['descuento'] as Objeto)['codigo']).toBe('UNICO10');
      expect(antes['total']).toBe('38.00');
      expect(despues['descuento'] ?? null).toBeNull();
      expect(despues['total']).toBe('42.00');
      const otra = await sembrarCobrable(esc.e);
      expect((await aplicar(otra, 'UNICO10')).status, 'el uso quedó libre').toBe(200);
    });

    it('quitar cuando no hay código responde 200 sin escribir ni auditar', async () => {
      const cliente = await sembrarCobrable(esc.e);
      const antes = await instantanea();

      const respuesta = await quitar(cliente);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(solicitudDeRespuesta(respuesta)['monto']).toBe('42.00');
      expect(await instantanea()).toEqual(antes);
    });

    it('con PAGO_RECHAZADO también se quita: DELETE deja la solicitud con el total sin descuento', async () => {
      const rechazada = await sembrarRechazada(esc.e, {});
      await aplicar(rechazada, 'VERANO10');

      const respuesta = await quitar(rechazada);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(solicitudDeRespuesta(respuesta)).toMatchObject({ estado: 'PAGO_RECHAZADO', monto: '42.00' });
    });

    it('no cambia el cupo, la reserva ni las clases de la matrícula (solo el descuento)', async () => {
      const cliente = await sembrarCobrable(esc.e);
      const antes = await matricula(cliente);

      await aplicar(cliente, 'VERANO10');
      const conCodigo = await matricula(cliente);
      await quitar(cliente);
      const sinCodigo = await matricula(cliente);

      expect(conCodigo).toMatchObject({ estado: antes.estado, monto_calculado: antes.monto_calculado });
      expect(conCodigo.reserva_vence_en).toEqual(antes.reserva_vence_en);
      expect(sinCodigo).toMatchObject({ descuento_id: null, estado: antes.estado });
      expect(sinCodigo.reserva_vence_en).toEqual(antes.reserva_vence_en);
    });
  });

  describe('criterio 22: ajuste y descuento juntos', () => {
    it('ajustar a S/ 35 y después aplicar el 10 %, o aplicar el 10 % y después ajustar a S/ 35, da el mismo total: S/ 32 (31.50 hacia arriba)', async () => {
      const ajusteYCodigo = await sembrarCobrable(esc.e);
      const codigoYAjuste = await sembrarCobrable(esc.e);

      await ajustar(ajusteYCodigo, '35');
      const a = await aplicar(ajusteYCodigo, 'VERANO10');
      await aplicar(codigoYAjuste, 'VERANO10');
      const b = await ajustar(codigoYAjuste, '35');

      for (const respuesta of [a, b]) {
        expect(respuesta.status, respuesta.texto).toBe(200);
        const solicitud = solicitudDeRespuesta(respuesta);
        expect(solicitud['monto']).toBe('32.00');
        comprobarDescuentoAplicado(descuentoDe(solicitud), {
          codigo: 'VERANO10',
          ...DIEZ_POR_CIENTO,
          totalSinDescuento: '35.00',
          montoDescontado: '3.00',
          total: '32.00',
        });
      }
    });

    it('el código se aplica sobre el ajuste y no sobre el monto calculado: ajuste de S/ 100 sobre una matrícula de S/ 42 y 10 % → S/ 90', async () => {
      const cliente = await sembrarCobrable(esc.e);
      await aplicar(cliente, 'VERANO10');

      const respuesta = await ajustar(cliente, '100');

      expect(solicitudDeRespuesta(respuesta)['monto']).toBe('90.00');
      expect(await matricula(cliente)).toMatchObject({
        monto_calculado: '42.00',
        monto_ajustado: '100.00',
        descuento_valor: '10.00',
      });
    });

    it('la auditoría MATRICULA_MONTO_AJUSTADO de una solicitud con descuento guarda el total con descuento', async () => {
      const cliente = await sembrarCobrable(esc.e);
      await aplicar(cliente, 'VERANO10');

      await ajustar(cliente, '35');

      const [fila] = await leerAuditoriaDeAcademia(A(), ACCION_MONTO_AJUSTADO);
      const antes = fila?.datos_antes as Objeto;
      const despues = fila?.datos_despues as Objeto;
      expect(antes['total'], 'el total de antes (el 10 % de S/ 42)').toBe('38.00');
      expect(despues['total'], 'el total de después (el 10 % de S/ 35)').toBe('32.00');
    });

    it('el cobro posterior cobra el total de los dos aplicados: S/ 32, con el pago, el movimiento de caja y el MONTO_CAMBIO de S/ 38', async () => {
      const cliente = await sembrarCobrable(esc.e);
      await aplicar(cliente, 'VERANO10');
      await ajustar(cliente, '35');

      const viejo = await cobrar(cliente, '38.00');
      const bueno = await cobrar(cliente, '32.00');

      expect(resumen(viejo)).toEqual([409, 'MONTO_CAMBIO']);
      expect(detallesDe(viejo)['total']).toBe('32.00');
      expect(bueno.status, bueno.texto).toBe(201);
      expect((await leerPagos(A())).map((p) => p.monto)).toEqual(['32.00']);
      expect((await leerMovimientos(A())).map((m) => m.monto)).toEqual(['32.00']);
    });

    it.each([
      ['el ajuste llega primero', true],
      ['el descuento llega primero', false],
    ])(
      'un ajuste y un PUT …/descuento simultáneos (%s) terminan los dos, sin 40P01, y el total final es el de los dos aplicados: S/ 32',
      async (_nombre, ajustePrimero) => {
        const cliente = await sembrarCobrable(esc.e);
        const pedirAjuste = () => ajustar(cliente, '35', esc.cookies.admin);
        const pedirCodigo = () => aplicar(cliente, 'VERANO10', esc.cookies.secretaria);

        const { resultados, todasEsperaron } = await conRetencion<RespuestaApi>({
          academiaId: A(),
          retener: retenerMatricula(A(), cliente.matriculaId),
          enviar: ajustePrimero ? [pedirAjuste, pedirCodigo] : [pedirCodigo, pedirAjuste],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron, 'las dos debían quedar esperando lo que retuvo la prueba').toBe(true);
        sinErroresDelServidor(resultados);
        for (const respuesta of resultados) expect(respuesta.status, respuesta.texto).toBe(200);
        expect(await matricula(cliente)).toMatchObject({ monto_ajustado: '35.00', descuento_id: verano10.id });
        const panel = await ctx.http.get('/api/solicitudes?estado=TODAS', { cookie: esc.cookies.admin });
        const delPanel = (panel.body?.['solicitudes'] as Objeto[]).find((s) => s['id'] === cliente.solicitudId);
        expect(delPanel?.['monto']).toBe('32.00');
      },
    );
  });

  describe('criterio 23: cobro y comprobante con descuento', () => {
    it('con un PUT mientras la secretaria tiene el cobro abierto, el cobro con el monto que vio (S/ 42) responde 409 MONTO_CAMBIO con el total nuevo y no cobra; con el total nuevo cobra', async () => {
      const cliente = await sembrarCobrable(esc.e);
      await aplicar(cliente, 'VERANO10', esc.cookies.admin);

      const conLoQueVio = await cobrar(cliente, '42.00');
      const conElNuevo = await cobrar(cliente, '38.00');

      expect(resumen(conLoQueVio), conLoQueVio.texto).toEqual([409, 'MONTO_CAMBIO']);
      expect(detallesDe(conLoQueVio)['total']).toBe('38.00');
      expect(conElNuevo.status, conElNuevo.texto).toBe(201);
      expect((await leerPagos(A())).map((p) => p.monto)).toEqual(['38.00']);
    });

    it('un comprobante subido con el monto sin descuento responde 409 MONTO_DISTINTO con el total con descuento; con ese total crea el pago por él', async () => {
      const cliente = await sembrarCobrable(esc.e);
      await aplicar(cliente, 'VERANO10');

      const mal = await subirComprobante(ctx, 'academia-a', {
        token: cliente.token,
        datos: datosDeComprobante({ monto: '42.00' }),
      });
      const bien = await subirComprobante(ctx, 'academia-a', {
        token: cliente.token,
        datos: datosDeComprobante({ monto: '38.00' }),
      });

      expect(resumen(mal), mal.texto).toEqual([409, 'MONTO_DISTINTO']);
      expect(detallesDe(mal)['total']).toBe('38.00');
      expect(bien.status, bien.texto).toBe(201);
      expect((await leerPagos(A())).map((p) => [p.estado, p.monto])).toEqual([['PENDIENTE_VERIFICACION', '38.00']]);
    });

    it('con el comprobante ya en revisión, PUT y DELETE …/descuento responden 409 SOLICITUD_NO_AJUSTABLE (EN_VERIFICACION) y el pago conserva su monto', async () => {
      const cliente = await sembrarCobrable(esc.e);
      await aplicar(cliente, 'VERANO10');
      const subido = await subirComprobante(ctx, 'academia-a', {
        token: cliente.token,
        datos: datosDeComprobante({ monto: '38.00' }),
      });
      expect(subido.status, subido.texto).toBe(201);

      const quitando = await quitar(cliente);
      const otro = await sembrarDescuento(A(), admin(), { codigo: 'OTRO50', tipo: 'PORCENTAJE', valor: '50' });
      const reemplazando = await aplicar(cliente, otro.codigo);

      expect(resumen(quitando)).toEqual([409, 'SOLICITUD_NO_AJUSTABLE']);
      expect(detallesDe(quitando)['estado']).toBe('EN_VERIFICACION');
      expect(resumen(reemplazando)).toEqual([409, 'SOLICITUD_NO_AJUSTABLE']);
      expect((await leerPagos(A())).map((p) => p.monto)).toEqual(['38.00']);
      expect(await matricula(cliente)).toMatchObject({ descuento_id: verano10.id });
    });

    it.each([
      ['el cobro llega primero', true],
      ['el PUT llega primero', false],
    ])(
      'un cobro y un PUT …/descuento simultáneos (%s) terminan de uno de los dos modos y nunca queda un pago con un monto distinto del total de su matrícula',
      async (_nombre, cobroPrimero) => {
        const cliente = await sembrarCobrable(esc.e);
        const pedirCobro = () => cobrar(cliente, '42.00', esc.cookies.secretaria);
        const pedirCodigo = () => aplicar(cliente, 'VERANO10', esc.cookies.admin);

        const { resultados, todasEsperaron } = await conRetencion<RespuestaApi>({
          academiaId: A(),
          retener: retenerMatricula(A(), cliente.matriculaId),
          enviar: cobroPrimero ? [pedirCobro, pedirCodigo] : [pedirCodigo, pedirCobro],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron, 'las dos debían quedar esperando lo que retuvo la prueba').toBe(true);
        sinErroresDelServidor(resultados);
        const cobro = resultados[cobroPrimero ? 0 : 1] as RespuestaApi;
        const codigo = resultados[cobroPrimero ? 1 : 0] as RespuestaApi;
        const pagos = await leerPagos(A());
        if (cobroPrimero) {
          expect(cobro.status, cobro.texto).toBe(201);
          expect(resumen(codigo), codigo.texto).toEqual([409, 'SOLICITUD_NO_AJUSTABLE']);
          expect(pagos.map((p) => p.monto)).toEqual(['42.00']);
          expect(await matricula(cliente)).toMatchObject({ descuento_id: null, estado: 'VIGENTE' });
        } else {
          expect(codigo.status, codigo.texto).toBe(200);
          expect(resumen(cobro), cobro.texto).toEqual([409, 'MONTO_CAMBIO']);
          expect(detallesDe(cobro)['total']).toBe('38.00');
          expect(pagos).toEqual([]);
          expect(await matricula(cliente)).toMatchObject({ descuento_id: verano10.id, estado: 'RESERVADA' });
        }
      },
    );
  });
});
