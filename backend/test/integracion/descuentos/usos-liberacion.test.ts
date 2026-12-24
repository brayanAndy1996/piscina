// spec: 015-codigos-descuento (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 26; D-43 punto 9, aprobada por Bryan el 22/12/2026): `SIN_CUPO` informa `detalles.horas`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases } from '../../utilidades/cupos-por-hora';
import { leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_015,
  aplicarEnMatricula,
  cambiarDescuento,
  cotizarConCodigo,
  cuerpoDeEnvioConCodigo,
  detallesDe,
  enviarInscripcion,
  type Escenario015,
  leerDescuentos,
  leerMatriculaConDescuento,
  prepararEscenarioDe015,
  quitarEnRecepcion,
  resumen,
  resumenDeMotivo,
  sembrarDescuento,
  sembrarUsoDeOtroMes,
  usosDelCodigo,
  type CodigoSembrado,
} from '../../utilidades/escenario-descuentos';
import { cuerpoCobro, rutaCancelar, rutaCobro, sembrarCobrable } from '../../utilidades/escenario-pagos';
import {
  datosDeComprobante,
  rutaAprobacion,
  rutaRechazo,
  sembrarEnVerificacion,
  instantaneaConArchivos,
  sembrarRechazada,
  subirComprobante,
} from '../../utilidades/escenario-pagos-007b';
import { llenarClase, type SolicitudSembrada } from '../../utilidades/inscripciones';
import { archivosBajo } from '../../utilidades/inscripciones-005b';
import { leerPagos } from '../../utilidades/pagos';

// Criterio 25 (crítico, DR-6, D-04, RN-28): una vez aplicado, el tipo y el valor no cambian aunque el administrador edite, desactive el código o este venza: con un Yape en verificación de una solicitud con 10 %, el código vence y se desactiva, y la aprobación confirma el total con 10 %, sin volver a
// validar el código, en la caja abierta de ese día. Igual con el cobro en efectivo de una solicitud `PENDIENTE_PAGO` cuya reserva sigue vigente.
// Criterio 26 (crítico, DR-4, RN-28, D-05): el uso deja de contar, sin escribir nada en `descuentos`, cuando la reserva vence, cuando recepción cancela la solicitud, cuando se rechaza el pago (la matrícula pasa a `CANCELADA`) o cuando se quita el código. Un pago confirmado nunca libera su uso. Pruebas con
// `usos_maximos` 1 para cada caso: después de liberar, otra persona aplica el código (201).
// Criterio 27 (crítico, D-05, DR-5): al cobrar en efectivo o subir otro comprobante de una solicitud `PAGO_RECHAZADO` con descuento, el uso se vuelve a pedir con el código bloqueado (después de `SIN_CUPO`): si los usos del código ya llegaron a `usos_maximos`, o los del alumno a `usos_por_alumno`, 409
// `DESCUENTO_NO_APLICABLE` con `AGOTADO` o `LIMITE_DEL_ALUMNO`, sin pago, sin archivo y sin auditoría; recepción puede quitar el código y cobrar el total sin descuento. La vigencia, el estado `activo` y los planes no se vuelven a mirar: el descuento quedó fijo. Con usos disponibles, se paga con el descuento aplicado.
// Lecturas estrictas elegidas: (1) «sin escribir nada en `descuentos`» es que las filas de la tabla quedan idénticas, `actualizado_en` incluido; (2) «otra persona aplica el código» es un envío público nuevo con el código (201); (3) el cobro y el comprobante de una solicitud `PAGO_RECHAZADO` con el código
// agotado se mandan con el total con descuento (S/ 38.00): el uso se pide antes que el monto, pero así el rechazo no depende de ese orden; (4) «sin pago, sin archivo y sin auditoría» se comprueba con la instantánea de las dos academias más los archivos del almacén.

const DIEZ_POR_CIENTO = { tipo: 'PORCENTAJE', valor: '10' } as const;
const MOTIVO = 'La imagen no se lee';

describe('usos y pagos de los códigos de descuento (criterios 25 a 27)', () => {
  let ctx: AppCarnet;
  let esc: Escenario015;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe015(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const admin = () => esc.e.adminA.id;
  const codigoEstrecho = (codigo = 'UNICO10', opciones: Parameters<typeof sembrarDescuento>[2] = {}) =>
    sembrarDescuento(A(), admin(), { codigo, usosMaximos: 1, ...opciones });
  /** Una solicitud cobrable (S/ 42) con el código aplicado y, por tanto, un uso tomado. */
  async function conElCodigo(
    codigo: CodigoSembrado,
    opciones: Parameters<typeof sembrarCobrable>[1] = {},
  ): Promise<SolicitudSembrada> {
    const cliente = await sembrarCobrable(esc.e, opciones);
    await aplicarEnMatricula(A(), cliente.matriculaId, codigo);
    return cliente;
  }
  /** Otra persona se inscribe con el código: 201 si hay un uso libre. */
  const otraPersona = async (codigo: string, ahora: Date = AHORA_015) => {
    ctx.reloj.fijar(ahora);
    return enviarInscripcion(ctx, await cuerpoDeEnvioConCodigo(esc, { codigo, ahora, descuento: DIEZ_POR_CIENTO }));
  };
  const instantanea = async () => ({
    academias: await instantaneaConArchivos(ctx, esc.e),
    auditoria: JSON.stringify(await leerAuditoriaDeAcademia(esc.e.B.id)),
  });
  const cobrar = (c: SolicitudSembrada, monto: string, cookie = esc.cookies.secretaria) =>
    ctx.http.post(rutaCobro(c.solicitudId), cuerpoCobro(monto), { cookie });

  describe('criterio 25: el descuento queda fijo', () => {
    it('un Yape en verificación con 10 %, con el código vencido, desactivado y editado: la aprobación confirma el total con 10 % (S/ 38), en la caja abierta de hoy, sin volver a validar el código', async () => {
      const codigo = await codigoEstrecho('FIJO10', { usosMaximos: 5 });
      const cliente = await sembrarEnVerificacion(esc.e, { monto: '42.00', sobrePago: { monto: '38.00' } });
      await aplicarEnMatricula(A(), cliente.matriculaId, codigo);
      await cambiarDescuento(A(), codigo.id, { fecha_fin: '2026-11-01', activo: false, valor: '50', usos_maximos: 1 });
      const descuentosAntes = await leerDescuentos(A());

      const aprobacion = await ctx.http.post(rutaAprobacion(cliente.pagoId), {}, { cookie: esc.cookies.secretaria });

      expect(aprobacion.status, aprobacion.texto).toBe(200);
      const pagos = await leerPagos(A());
      expect(pagos.map((p) => [p.estado, p.monto])).toEqual([['CONFIRMADO', '38.00']]);
      const movimientos = await leerMovimientos(A());
      expect(movimientos).toHaveLength(1);
      expect(movimientos[0]).toMatchObject({ monto: '38.00', caja_id: esc.cajaA, pago_id: cliente.pagoId });
      expect(await leerMatriculaConDescuento(A(), cliente.matriculaId)).toMatchObject({
        estado: 'VIGENTE',
        descuento_id: codigo.id,
        descuento_tipo: 'PORCENTAJE',
        descuento_valor: '10.00',
      });
      expect(await leerDescuentos(A()), 'la aprobación no escribe en descuentos').toEqual(descuentosAntes);
    });

    it('el cobro en efectivo de una solicitud PENDIENTE_PAGO con el código vencido y desactivado cobra el total con descuento mientras la reserva sigue vigente', async () => {
      const codigo = await codigoEstrecho('FIJO10', { usosMaximos: 5 });
      const cliente = await conElCodigo(codigo);
      await cambiarDescuento(A(), codigo.id, { fecha_fin: '2026-11-01', activo: false, valor: '50' });

      const cobro = await cobrar(cliente, '38.00');

      expect(cobro.status, cobro.texto).toBe(201);
      expect((await leerPagos(A())).map((p) => p.monto)).toEqual(['38.00']);
      expect(await leerMatriculaConDescuento(A(), cliente.matriculaId)).toMatchObject({
        estado: 'VIGENTE',
        descuento_valor: '10.00',
      });
    });

    it('el ticket de un pago confirmado sigue mostrando el descuento aunque el código se edite o se desactive después', async () => {
      const codigo = await codigoEstrecho('FIJO10', { usosMaximos: 5 });
      const cliente = await conElCodigo(codigo);
      const cobro = await cobrar(cliente, '38.00');
      await cambiarDescuento(A(), codigo.id, { activo: false, valor: '99' });

      const ticket = await ctx.http.get(`/api/pagos/${(cobro.body?.['pago'] as { id: string }).id}/ticket`, {
        cookie: esc.cookies.secretaria,
      });

      expect(ticket.status, ticket.texto).toBe(200);
      const delTicket = ticket.body?.['ticket'] as {
        monto: string;
        descuento?: { codigo: string; total: string; montoDescontado: string };
      };
      expect(delTicket.monto).toBe('38.00');
      expect(delTicket.descuento).toMatchObject({ codigo: 'FIJO10', total: '38.00', montoDescontado: '4.00' });
    });
  });

  describe('criterio 26: cuándo se libera un uso', () => {
    it('cuando la reserva vence: el uso deja de contar y otra persona aplica el código (201), sin escribir nada en descuentos', async () => {
      const codigo = await codigoEstrecho();
      await conElCodigo(codigo);
      const antes = await leerDescuentos(A());
      expect(resumenDeMotivo(await otraPersona('UNICO10')), 'mientras la reserva vive, el código está agotado').toEqual(
        [409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO'],
      );

      const despues = await otraPersona('UNICO10', enLima('2026-11-12', '11:00'));

      expect(despues.status, despues.texto).toBe(201);
      expect(await leerDescuentos(A())).toEqual(antes);
    });

    it('cuando recepción cancela la solicitud: otra persona aplica el código (201)', async () => {
      const codigo = await codigoEstrecho();
      const cliente = await conElCodigo(codigo);
      const antes = await leerDescuentos(A());

      const cancelada = await ctx.http.post(
        rutaCancelar(cliente.solicitudId),
        { motivo: 'La persona ya no viene' },
        { cookie: esc.cookies.admin },
      );
      const despues = await otraPersona('UNICO10');

      expect(cancelada.status, cancelada.texto).toBe(200);
      expect(await leerMatriculaConDescuento(A(), cliente.matriculaId)).toMatchObject({
        estado: 'CANCELADA',
        descuento_id: codigo.id,
      });
      expect(despues.status, despues.texto).toBe(201);
      expect(await leerDescuentos(A())).toEqual(antes);
    });

    it('cuando se rechaza el pago (la matrícula pasa a CANCELADA): otra persona aplica el código (201)', async () => {
      const codigo = await codigoEstrecho();
      const cliente = await sembrarEnVerificacion(esc.e, { monto: '42.00', sobrePago: { monto: '38.00' } });
      await aplicarEnMatricula(A(), cliente.matriculaId, codigo);
      const antes = await leerDescuentos(A());
      expect(await usosDelCodigo(A(), codigo.id, AHORA_015), 'en verificación sigue siendo un uso').toBe(1);

      const rechazo = await ctx.http.post(
        rutaRechazo(cliente.pagoId),
        { motivo: MOTIVO },
        { cookie: esc.cookies.secretaria },
      );
      const despues = await otraPersona('UNICO10');

      expect(rechazo.status, rechazo.texto).toBe(200);
      expect(await leerMatriculaConDescuento(A(), cliente.matriculaId)).toMatchObject({
        estado: 'CANCELADA',
        descuento_id: codigo.id,
      });
      expect(despues.status, despues.texto).toBe(201);
      expect(await leerDescuentos(A())).toEqual(antes);
    });

    it('cuando se quita el código (DELETE …/descuento): otra persona aplica el código (201)', async () => {
      const codigo = await codigoEstrecho();
      const cliente = await conElCodigo(codigo);
      const antes = await leerDescuentos(A());

      const quitado = await quitarEnRecepcion(ctx, esc.cookies.secretaria, cliente.solicitudId);
      const despues = await otraPersona('UNICO10');

      expect(quitado.status, quitado.texto).toBe(200);
      expect(despues.status, despues.texto).toBe(201);
      expect(await leerDescuentos(A())).toEqual(antes);
    });

    it('un pago confirmado nunca libera su uso: ni el mismo día, ni con el reloj tres semanas después, ni cuando el mes termina', async () => {
      const codigo = await codigoEstrecho();
      const cliente = await conElCodigo(codigo);
      expect((await cobrar(cliente, '38.00')).status).toBe(201);
      const antes = await leerDescuentos(A());

      const elMismoDia = await cotizarConCodigo(ctx, esc, 'UNICO10');
      ctx.reloj.fijar(enLima('2026-11-12', '11:00'));
      const alDiaSiguiente = await cotizarConCodigo(ctx, esc, 'UNICO10');
      ctx.reloj.fijar(enLima('2026-12-02', '10:00'));
      const enDiciembre = await cotizarConCodigo(ctx, esc, 'UNICO10');

      for (const respuesta of [elMismoDia, alDiaSiguiente, enDiciembre]) {
        expect(resumenDeMotivo(respuesta), respuesta.texto).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
      }
      expect(await leerDescuentos(A())).toEqual(antes);
      expect(await usosDelCodigo(A(), codigo.id, enLima('2026-12-02', '10:00'))).toBe(1);
    });

    it('sin liberar nada, el uso sigue tomado: un código con usos_maximos 1 y una reserva vigente responde AGOTADO a otra persona', async () => {
      const codigo = await codigoEstrecho();
      await conElCodigo(codigo);

      const otra = await otraPersona('UNICO10');

      expect(resumenDeMotivo(otra)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
    });
  });

  describe('criterio 27: volver a pagar tras un rechazo', () => {
    /** Una solicitud con el pago rechazado y el descuento del código aplicado (la matrícula está CANCELADA: sin uso). */
    async function rechazadaConElCodigo(codigo: CodigoSembrado): Promise<SolicitudSembrada> {
      const rechazada = await sembrarRechazada(esc.e, { monto: '42.00' });
      await aplicarEnMatricula(A(), rechazada.matriculaId, codigo);
      return rechazada;
    }

    it('con el código agotado por otra persona, el cobro en efectivo responde 409 DESCUENTO_NO_APLICABLE con AGOTADO, sin pago nuevo, sin auditoría y sin cambiar nada', async () => {
      const codigo = await codigoEstrecho();
      const rechazada = await rechazadaConElCodigo(codigo);
      await conElCodigo(codigo);
      const antes = await instantanea();
      const pagosAntes = await leerPagos(A());

      const cobro = await cobrar(rechazada, '38.00');

      expect(resumenDeMotivo(cobro), cobro.texto).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
      expect(await leerPagos(A())).toEqual(pagosAntes);
      expect(await instantanea()).toEqual(antes);
    });

    it('con el código agotado por otra persona, otro comprobante responde 409 DESCUENTO_NO_APLICABLE con AGOTADO, sin pago, sin archivo y sin auditoría', async () => {
      const codigo = await codigoEstrecho();
      const rechazada = await rechazadaConElCodigo(codigo);
      await conElCodigo(codigo);
      const antes = await instantanea();
      const archivosAntes = archivosBajo(ctx.raiz);

      const comprobante = await subirComprobante(ctx, 'academia-a', {
        token: rechazada.token,
        datos: datosDeComprobante({ monto: '38.00' }),
      });

      expect(resumenDeMotivo(comprobante), comprobante.texto).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
      expect(archivosBajo(ctx.raiz), 'no deja ningún archivo').toEqual(archivosAntes);
      expect(await instantanea()).toEqual(antes);
    });

    it('con el límite por alumno alcanzado por otra matrícula del alumno, el cobro responde LIMITE_DEL_ALUMNO', async () => {
      const codigo = await sembrarDescuento(A(), admin(), { codigo: 'UNAVEZ10', usosPorAlumno: 1, usosMaximos: 50 });
      const rechazada = await rechazadaConElCodigo(codigo);
      await sembrarUsoDeOtroMes(A(), rechazada.alumnoId, esc.e.plan.id, { anio: 2026, mes: 10 }, codigo);

      const cobro = await cobrar(rechazada, '38.00');
      const comprobante = await subirComprobante(ctx, 'academia-a', {
        token: rechazada.token,
        datos: datosDeComprobante({ monto: '38.00' }),
      });

      expect(resumenDeMotivo(cobro), cobro.texto).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'LIMITE_DEL_ALUMNO']);
      expect(resumenDeMotivo(comprobante), comprobante.texto).toEqual([
        409,
        'DESCUENTO_NO_APLICABLE',
        'LIMITE_DEL_ALUMNO',
      ]);
    });

    it('recepción quita el código y cobra el total sin descuento: S/ 42 (201)', async () => {
      const codigo = await codigoEstrecho();
      const rechazada = await rechazadaConElCodigo(codigo);
      await conElCodigo(codigo);

      const quitado = await quitarEnRecepcion(ctx, esc.cookies.secretaria, rechazada.solicitudId);
      const cobro = await cobrar(rechazada, '42.00');

      expect(quitado.status, quitado.texto).toBe(200);
      expect(cobro.status, cobro.texto).toBe(201);
      expect((await leerPagos(A())).filter((p) => p.estado === 'CONFIRMADO').map((p) => p.monto)).toEqual(['42.00']);
      expect(await leerMatriculaConDescuento(A(), rechazada.matriculaId)).toMatchObject({
        estado: 'VIGENTE',
        descuento_id: null,
      });
    });

    it('con usos disponibles se paga con el descuento aplicado (S/ 38), por cobro y por comprobante, y el uso vuelve a contar', async () => {
      const codigo = await codigoEstrecho();
      const rechazada = await rechazadaConElCodigo(codigo);
      expect(await usosDelCodigo(A(), codigo.id, AHORA_015)).toBe(0);

      const cobro = await cobrar(rechazada, '38.00');

      expect(cobro.status, cobro.texto).toBe(201);
      expect((await leerPagos(A())).filter((p) => p.estado === 'CONFIRMADO').map((p) => p.monto)).toEqual(['38.00']);
      expect(await leerMatriculaConDescuento(A(), rechazada.matriculaId)).toMatchObject({
        estado: 'VIGENTE',
        descuento_id: codigo.id,
        descuento_valor: '10.00',
      });
      expect(await usosDelCodigo(A(), codigo.id, AHORA_015)).toBe(1);
    });

    it('con usos disponibles, otro comprobante crea el pago en revisión por S/ 38 y el uso vuelve a contar', async () => {
      const codigo = await codigoEstrecho();
      const rechazada = await rechazadaConElCodigo(codigo);

      const comprobante = await subirComprobante(ctx, 'academia-a', {
        token: rechazada.token,
        datos: datosDeComprobante({ monto: '38.00' }),
      });

      expect(comprobante.status, comprobante.texto).toBe(201);
      expect((await leerPagos(A())).map((p) => [p.estado, p.monto]).sort()).toEqual([
        ['PENDIENTE_VERIFICACION', '38.00'],
        ['RECHAZADO', '42.00'],
      ]);
      expect(await usosDelCodigo(A(), codigo.id, AHORA_015)).toBe(1);
    });

    it('la vigencia, el estado activo y los planes no se vuelven a mirar: con usos disponibles, un código vencido, desactivado y de otro plan igual se respeta (S/ 38)', async () => {
      const codigo = await codigoEstrecho('FIJO10', { usosMaximos: 5 });
      const rechazada = await rechazadaConElCodigo(codigo);
      await cambiarDescuento(A(), codigo.id, { fecha_fin: '2026-11-01', activo: false, plan_ids: [esc.plan2.id] });

      const cobro = await cobrar(rechazada, '38.00');

      expect(cobro.status, cobro.texto).toBe(201);
      expect((await leerPagos(A())).filter((p) => p.estado === 'CONFIRMADO').map((p) => p.monto)).toEqual(['38.00']);
    });

    it('SIN_CUPO va antes que el uso: con la clase llena y el código agotado, el cobro responde SIN_CUPO', async () => {
      const codigo = await codigoEstrecho();
      const rechazada = await rechazadaConElCodigo(codigo);
      await conElCodigo(codigo);
      await llenarClase(A(), esc.e.lunes.id, esc.e.plan.id, 20);

      const cobro = await cobrar(rechazada, '38.00');

      expect(resumen(cobro), cobro.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(cobro)['horas']).toEqual(horarioDeClases([esc.e.lunes.id]));
    });

    it('el reintento de cobro con la misma clave tras el 409 de uso agotado no deja nada, y al quedar un uso libre se paga con descuento', async () => {
      const codigo = await codigoEstrecho();
      const rechazada = await rechazadaConElCodigo(codigo);
      const otra = await conElCodigo(codigo);
      const clave = cuerpoCobro('38.00');

      const primero = await ctx.http.post(rutaCobro(rechazada.solicitudId), clave, { cookie: esc.cookies.secretaria });
      await quitarEnRecepcion(ctx, esc.cookies.secretaria, otra.solicitudId);
      const reintento = await ctx.http.post(rutaCobro(rechazada.solicitudId), clave, {
        cookie: esc.cookies.secretaria,
      });

      expect(resumenDeMotivo(primero)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'AGOTADO']);
      expect(reintento.status, reintento.texto).toBe(201);
      expect((await leerPagos(A())).filter((p) => p.estado === 'CONFIRMADO').map((p) => p.monto)).toEqual(['38.00']);
    });
  });
});
