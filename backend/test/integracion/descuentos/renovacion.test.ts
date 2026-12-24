// spec: 015-codigos-descuento (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 34; D-43 punto 9, aprobada por Bryan el 22/12/2026): la auditoría lleva `horario` en vez de `claseIds`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerCajas, leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_015,
  aCentimosDeTexto,
  comprobarDescuentoAplicado,
  descuentoDe,
  detallesDe,
  type Escenario015,
  matriculasConDescuento,
  prepararEscenarioDe015,
  resumen,
  resumenDeMotivo,
  sembrarDescuento,
  sembrarUsoDeOtroMes,
  usosDelCodigo,
  type CodigoSembrado,
} from '../../utilidades/escenario-descuentos';
import { rutaTicket } from '../../utilidades/escenario-pagos';
import {
  abrirCajaPara,
  ACCION_RENOVACION,
  cotizarRenovacion,
  crearAlumnoDeNoviembre,
  cuerpoCotizacionRenovacion,
  DICIEMBRE,
  INSTANTES,
  instantaneaDeRenovacion,
  matriculaDelMes,
  registrarRenovacion,
  renovacionDe,
  seleccionDeDiciembre,
  sinErroresDelServidor,
  type Via,
} from '../../utilidades/escenario-renovacion';
import { llenarClase, type Objeto } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';

// Criterio 24 (crítico, HU-12, HU-10, D-03, «Reglas para las historias siguientes» de 010): `POST /api/alumnos/{id}/renovacion/cotizacion`, `POST …/renovacion/efectivo` y la cabecera `X-Renovacion-Datos` de `PUT …/renovacion/comprobante` admiten `codigoDescuento` opcional. La cotización responde
// `{ cotizacion }` sin código y `{ cotizacion, descuento }` con él, validando también `LIMITE_DEL_ALUMNO`. El registro bloquea el código después de las clases y antes de la caja, lo valida con «ahora» y escribe el descuento en la matrícula nueva; `montoMostrado` (efectivo) o `monto` (comprobante) debe ser
// el total con descuento. El 409 `DESCUENTO_NO_APLICABLE` va después de `SIN_CUPO` y antes de `MONTO_CAMBIO` o `MONTO_DISTINTO`, y antes de la caja. `renovacionRegistradaSchema` suma `descuento` solo si lo hay, y su `total` es el total con descuento. `RENOVACION_REGISTRADA` suma el descuento como
// el criterio 19. Ejemplo: diciembre completo de S/ 120.00 con S/ 20 fijo: S/ 100, en la caja de hoy.
// Criterio 29 (crítico, idempotencia): la renovación con la misma clave y el mismo pedido, incluido el mismo código normalizado, responde 200 con lo registrado, y con otro código, 409 `CLAVE_YA_USADA`; nunca toma dos usos.
// Lecturas estrictas elegidas: (1) `descuento` de la renovación va dentro de `renovacion` (es `renovacionRegistradaSchema`), no junto a `pago`; (2) «el mismo pedido sin código» y «con código» son pedidos distintos: la misma clave con y sin código responde `CLAVE_YA_USADA`; (3) el 200 repetido es igual al 201 original con
// `repetida: true`; (4) «antes de la caja» se prueba con la caja de otro día: un código que no existe responde `DESCUENTO_NO_APLICABLE`, no `CAJA_DE_OTRO_DIA`; (5) la auditoría conserva sus siete claves y suma `descuento` con las mismas seis del criterio 19.

const VIAS: Via[] = ['EFECTIVO', 'YAPE'];
const CLAVES_DE_LA_AUDITORIA_DE_HOY = ['clasesTotales', 'conPrioridad', 'horario', 'mes', 'metodo', 'planId', 'total'];
const FIJO_20 = { tipo: 'MONTO_FIJO', valor: '20.00' } as const;

describe.each(VIAS)('la renovación con código de descuento por %s (criterios 24 y 29)', (via) => {
  let ctx: AppCarnet;
  let esc: Escenario015;
  let cookies: ReturnType<typeof en>;
  let fijo20: CodigoSembrado;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe015(ctx);
    await abrirCajaPara(esc, INSTANTES.viernes27);
    cookies = en(ctx, esc, INSTANTES.viernes27);
    fijo20 = await sembrarDescuento(esc.e.A.id, esc.e.adminA.id, {
      codigo: 'FIJO20',
      tipo: 'MONTO_FIJO',
      valor: '20.00',
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const registrar = (alumnoId: string, total: string, codigo?: unknown, sobre: Objeto = {}) =>
    registrarRenovacion(ctx, esc, via, cookies.secretaria, alumnoId, {
      total,
      sobre: { ...(codigo === undefined ? {} : { codigoDescuento: codigo }), ...sobre },
    });

  describe('el registro con código', () => {
    it('diciembre completo de S/ 120.00 con S/ 20 fijo cobra S/ 100: 201 con el total y el descuento en la renovación, y el pago por S/ 100', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);

      const { respuesta } = await registrar(alumno.alumnoId, '100.00', 'fijo-20');

      const resultado = renovacionDe(respuesta, 201);
      expect(resultado.renovacion.total).toBe('100.00');
      comprobarDescuentoAplicado(descuentoDe(resultado.renovacion), {
        codigo: 'FIJO20',
        ...FIJO_20,
        totalSinDescuento: '120.00',
        montoDescontado: '20.00',
        total: '100.00',
      });
      expect(Object.keys(resultado).sort(), 'el nivel de arriba es el de hoy').toEqual([
        'pago',
        'renovacion',
        'repetida',
      ]);
      expect(resultado.pago).toMatchObject({ monto: '100.00', metodo: via, concepto: 'MENSUALIDAD' });
      expect(resultado.pago.estado).toBe(via === 'EFECTIVO' ? 'CONFIRMADO' : 'PENDIENTE_VERIFICACION');
      expect(respuesta.texto).not.toContain(fijo20.id);
    });

    it('la matrícula de diciembre guarda el descuento aplicado y el monto calculado sin descuento', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);

      const { respuesta } = await registrar(alumno.alumnoId, '100.00', 'FIJO20');

      renovacionDe(respuesta, 201);
      const matricula = await matriculaDelMes(A(), alumno.alumnoId, DICIEMBRE);
      expect(matricula).toMatchObject({
        monto_calculado: '120.00',
        monto_ajustado: null,
        estado: via === 'EFECTIVO' ? 'VIGENTE' : 'RESERVADA',
      });
      const [aplicada] = (await matriculasConDescuento(A())).filter((m) => m.id === matricula.id);
      expect(aplicada).toMatchObject({
        descuento_id: fijo20.id,
        descuento_tipo: 'MONTO_FIJO',
        descuento_valor: '20.00',
      });
    });

    it('con el efectivo, el ingreso en la caja de hoy es por S/ 100; con el comprobante, el pago en revisión es por S/ 100 y no hay ingreso todavía', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const abierta = (await leerCajas(A())).find((c) => c.estado === 'ABIERTA');

      const { respuesta } = await registrar(alumno.alumnoId, '100.00', 'FIJO20');

      const resultado = renovacionDe(respuesta, 201);
      const movimientos = await leerMovimientos(A());
      if (via === 'EFECTIVO') {
        expect(movimientos).toHaveLength(1);
        expect(movimientos[0]).toMatchObject({ monto: '100.00', caja_id: abierta?.id, pago_id: resultado.pago.id });
        const ticket = await ctx.http.get(rutaTicket(resultado.pago.id), { cookie: cookies.secretaria });
        expect(ticket.status, ticket.texto).toBe(200);
        expect((ticket.body?.['ticket'] as Objeto)['monto']).toBe('100.00');
        comprobarDescuentoAplicado(descuentoDe(ticket.body?.['ticket'] as Objeto), {
          codigo: 'FIJO20',
          ...FIJO_20,
          totalSinDescuento: '120.00',
          montoDescontado: '20.00',
          total: '100.00',
        });
      } else {
        expect(movimientos).toEqual([]);
        expect((await leerPagos(A())).map((p) => [p.estado, p.monto])).toEqual([['PENDIENTE_VERIFICACION', '100.00']]);
      }
    });

    it('con el monto sin descuento responde 409 con el total con descuento (MONTO_CAMBIO en el efectivo, MONTO_DISTINTO en el comprobante) y no escribe', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const antes = await instantaneaDeRenovacion(ctx, esc);

      const { respuesta } = await registrar(alumno.alumnoId, '120.00', 'FIJO20');

      expect(resumen(respuesta), respuesta.texto).toEqual([
        409,
        via === 'EFECTIVO' ? 'MONTO_CAMBIO' : 'MONTO_DISTINTO',
      ]);
      expect(detallesDe(respuesta)['total']).toBe('100.00');
      expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
    });

    it('sin código, la renovación es la de hoy: el nivel de arriba y la renovación no traen descuento y el total es S/ 120', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);

      const { respuesta } = await registrar(alumno.alumnoId, '120.00');

      const resultado = renovacionDe(respuesta, 201);
      expect('descuento' in resultado.renovacion).toBe(false);
      expect(resultado.renovacion.total).toBe('120.00');
      expect(await matriculasConDescuento(A())).toEqual([]);
    });

    it('RENOVACION_REGISTRADA conserva sus siete claves y suma descuento con el id del código, el código, el tipo, el valor, lo descontado y el total', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);

      const { respuesta } = await registrar(alumno.alumnoId, '100.00', 'FIJO20');

      renovacionDe(respuesta, 201);
      const filas = await leerAuditoriaDeAcademia(A(), ACCION_RENOVACION);
      expect(filas).toHaveLength(1);
      const datos = filas[0]?.datos_despues as Objeto;
      expect(Object.keys(datos).sort()).toEqual([...CLAVES_DE_LA_AUDITORIA_DE_HOY, 'descuento'].sort());
      expect(datos['total'], 'el total registrado es el de cobro').toBe('100.00');
      const descuento = datos['descuento'] as Objeto;
      expect(Object.keys(descuento).sort()).toEqual([
        'codigo',
        'descuentoId',
        'montoDescontado',
        'tipo',
        'total',
        'valor',
      ]);
      expect(descuento).toMatchObject({
        descuentoId: fijo20.id,
        codigo: 'FIJO20',
        tipo: 'MONTO_FIJO',
        montoDescontado: '20.00',
        total: '100.00',
      });
      expect(aCentimosDeTexto(descuento['valor'])).toBe(2000n);
    });

    it('un código que no aplica responde 409 DESCUENTO_NO_APLICABLE y no escribe, no audita ni deja archivos', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'VENCIDO10', fechaFin: '2026-11-10' });
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'SOLOPLAN2', planIds: [esc.plan2.id] });
      const antes = await instantaneaDeRenovacion(ctx, esc);

      const noExiste = await registrar(alumno.alumnoId, '100.00', 'NOEXISTE99');
      const vencido = await registrar(alumno.alumnoId, '100.00', 'VENCIDO10');
      const otroPlan = await registrar(alumno.alumnoId, '100.00', 'SOLOPLAN2');

      expect(resumenDeMotivo(noExiste.respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect(resumenDeMotivo(vencido.respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_VIGENTE']);
      expect(resumenDeMotivo(otroPlan.respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_APLICA_AL_PLAN']);
      expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
    });

    it('un código con un uso por alumno ya usado por ese alumno responde LIMITE_DEL_ALUMNO; el de otro alumno se acepta', async () => {
      const unaVez = await sembrarDescuento(A(), esc.e.adminA.id, {
        codigo: 'UNAVEZ10',
        usosPorAlumno: 1,
        usosMaximos: 50,
      });
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const otro = await crearAlumnoDeNoviembre(ctx, esc);
      await sembrarUsoDeOtroMes(A(), alumno.alumnoId, esc.e.plan.id, { anio: 2026, mes: 9 }, unaVez);

      const delAlumno = await registrar(alumno.alumnoId, '108.00', 'UNAVEZ10');
      const delOtro = await registrar(otro.alumnoId, '108.00', 'UNAVEZ10');

      expect(resumenDeMotivo(delAlumno.respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'LIMITE_DEL_ALUMNO']);
      expect(delOtro.respuesta.status, delOtro.respuesta.texto).toBe(201);
    });

    it('el orden de los 409: SIN_CUPO va antes que DESCUENTO_NO_APLICABLE, y este antes que MONTO_CAMBIO o MONTO_DISTINTO y antes de la caja', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const otro = await crearAlumnoDeNoviembre(ctx, esc);
      // Con un código que no existe y un monto equivocado: el código gana al monto.
      const alMonto = await registrar(alumno.alumnoId, '1.00', 'NOEXISTE99');
      // Con la caja abierta de otro día (la del 27/11, el 28/11) y un código que no existe: el código gana a la caja.
      const cookiesDelSabado = en(ctx, esc, INSTANTES.sabado28);
      const aLaCaja = await registrarRenovacion(ctx, esc, via, cookiesDelSabado.secretaria, alumno.alumnoId, {
        total: '120.00',
        fechaOperacion: '2026-11-28',
        sobre: { codigoDescuento: 'NOEXISTE99' },
      });
      cookies = en(ctx, esc, INSTANTES.viernes27);
      // Con la clase llena en diciembre, un código que no existe y un monto equivocado: SIN_CUPO gana a los dos.
      await llenarClase(A(), esc.e.lunes.id, esc.e.plan.id, 20, { mes: { anio: 2026, mes: 12 } });
      const alCupo = await registrar(otro.alumnoId, '1.00', 'NOEXISTE99');

      expect(resumenDeMotivo(alMonto.respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect(resumenDeMotivo(aLaCaja.respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect(resumen(alCupo.respuesta), alCupo.respuesta.texto).toEqual([409, 'SIN_CUPO']);
    });

    it('un texto de código de más de 40 caracteres responde 400 SOLICITUD_INVALIDA y uno no válido responde NO_EXISTE', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);

      const largo = await registrar(alumno.alumnoId, '100.00', 'x'.repeat(41));
      const noValido = await registrar(alumno.alumnoId, '100.00', 'FIJOÑ20');

      expect([largo.respuesta.status, largo.respuesta.body?.['codigo']], largo.respuesta.texto).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect(resumenDeMotivo(noValido.respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
    });
  });

  describe('la cotización de la renovación', () => {
    const cotizar = (alumnoId: string, codigo?: unknown) =>
      cotizarRenovacion(
        ctx,
        cookies.secretaria,
        alumnoId,
        cuerpoCotizacionRenovacion(seleccionDeDiciembre(esc), codigo === undefined ? {} : { codigoDescuento: codigo }),
      );

    it('sin código responde solo { cotizacion }; con código, { cotizacion, descuento } con la misma cotización', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);

      const sin = await cotizar(alumno.alumnoId);
      const con = await cotizar(alumno.alumnoId, 'fijo 20');

      expect(sin.status, sin.texto).toBe(200);
      expect(Object.keys(sin.body ?? {})).toEqual(['cotizacion']);
      expect(con.status, con.texto).toBe(200);
      expect(Object.keys(con.body ?? {}).sort()).toEqual(['cotizacion', 'descuento']);
      expect(con.body?.['cotizacion']).toEqual(sin.body?.['cotizacion']);
      comprobarDescuentoAplicado(descuentoDe(con.body), {
        codigo: 'FIJO20',
        ...FIJO_20,
        totalSinDescuento: '120.00',
        montoDescontado: '20.00',
        total: '100.00',
      });
    });

    it('valida también LIMITE_DEL_ALUMNO (conoce al alumno), sin escribir ni auditar', async () => {
      const unaVez = await sembrarDescuento(A(), esc.e.adminA.id, {
        codigo: 'UNAVEZ10',
        usosPorAlumno: 1,
        usosMaximos: 50,
      });
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      await sembrarUsoDeOtroMes(A(), alumno.alumnoId, esc.e.plan.id, { anio: 2026, mes: 9 }, unaVez);
      const antes = await instantaneaDeRenovacion(ctx, esc);

      const limite = await cotizar(alumno.alumnoId, 'UNAVEZ10');
      const noExiste = await cotizar(alumno.alumnoId, 'NOEXISTE99');

      expect(resumenDeMotivo(limite)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'LIMITE_DEL_ALUMNO']);
      expect(resumenDeMotivo(noExiste)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
    });
  });

  describe('criterio 29: idempotencia de la renovación con código', () => {
    it('la misma clave y el mismo pedido, con el mismo código escrito de otra forma, responden 200 con lo registrado y repetida: true, sin tomar otro uso', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const primero = await registrar(alumno.alumnoId, '100.00', 'FIJO20');
      const original = renovacionDe(primero.respuesta, 201);
      const antes = await instantaneaDeRenovacion(ctx, esc);
      const usosAntes = await usosDelCodigo(A(), fijo20.id, INSTANTES.viernes27);

      const segundo = await registrar(alumno.alumnoId, '100.00', ' fijo-20 ', {
        claveIdempotencia: primero.cuerpo['claveIdempotencia'],
        ...(via === 'EFECTIVO' ? {} : { numeroOperacion: primero.cuerpo['numeroOperacion'] }),
      });

      expect(renovacionDe(segundo.respuesta, 200)).toEqual({ ...original, repetida: true });
      expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
      expect(usosAntes).toBe(1);
      expect(await usosDelCodigo(A(), fijo20.id, INSTANTES.viernes27)).toBe(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_RENOVACION)).toHaveLength(1);
    });

    it.each([
      ['con otro código', 'OTRO20'],
      ['sin código', undefined],
    ])('la misma clave %s responde 409 CLAVE_YA_USADA y no escribe', async (_nombre, codigo) => {
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'OTRO20', tipo: 'MONTO_FIJO', valor: '10.00' });
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const primero = await registrar(alumno.alumnoId, '100.00', 'FIJO20');
      renovacionDe(primero.respuesta, 201);
      const antes = await instantaneaDeRenovacion(ctx, esc);

      const segundo = await registrar(alumno.alumnoId, codigo === 'OTRO20' ? '110.00' : '120.00', codigo, {
        claveIdempotencia: primero.cuerpo['claveIdempotencia'],
        ...(via === 'EFECTIVO' ? {} : { numeroOperacion: primero.cuerpo['numeroOperacion'] }),
      });

      expect(resumen(segundo.respuesta), segundo.respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
    });

    it('dos peticiones iguales a la vez (misma clave y mismo código) terminan: una 201 y la otra 200 repetida, sin 5xx, y queda un solo uso', async () => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const primero = await registrar(alumno.alumnoId, '100.00', 'FIJO20');
      renovacionDe(primero.respuesta, 201);

      const iguales = await Promise.all(
        [0, 1].map(() =>
          registrar(alumno.alumnoId, '100.00', 'FIJO20', {
            claveIdempotencia: primero.cuerpo['claveIdempotencia'],
            ...(via === 'EFECTIVO' ? {} : { numeroOperacion: primero.cuerpo['numeroOperacion'] }),
          }),
        ),
      );

      sinErroresDelServidor(iguales.map((i) => i.respuesta));
      for (const { respuesta } of iguales) expect(renovacionDe(respuesta, 200).repetida).toBe(true);
      expect(await usosDelCodigo(A(), fijo20.id, AHORA_015)).toBe(1);
    });
  });
});
