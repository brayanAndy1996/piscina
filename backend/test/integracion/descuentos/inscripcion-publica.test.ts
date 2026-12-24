// spec: 015-codigos-descuento (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 34; D-43 punto 9, aprobada por Bryan el 22/12/2026): la auditoría lleva `horario` en vez de `claseIds`.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_015,
  aCentimosDeTexto,
  camposConError,
  comprobarDescuentoAplicado,
  consultarSeguimiento,
  cotizarConCodigo,
  cuerpoDeEnvioConCodigo,
  descuentoDe,
  detallesDe,
  enviarInscripcion,
  type Escenario015,
  matriculasConDescuento,
  prepararEscenarioDe015,
  resumen,
  resumenDeMotivo,
  sembrarDescuento,
  type CodigoSembrado,
  vistaDeSeguimiento,
} from '../../utilidades/escenario-descuentos';
import { cuerpoParaMes, MES_DIC } from '../../utilidades/escenario-mes-siguiente';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import {
  ACCION_SOLICITUD_CREADA,
  cotizacionEsperada,
  IP_RE,
  leerMatriculas,
  llenarClase,
  type Objeto,
  solicitudDe,
} from '../../utilidades/inscripciones';
import { contarAuditoria } from '../../utilidades/usuarios';

// Criterio 18 (crítico, HU-10, 4.1, D-03): `POST /api/a/{nombreCorto}/inscripcion/cotizacion` admite `codigoDescuento` opcional. Sin él, la respuesta es la de hoy (`{ cotizacion }`, mismas claves). Con él, después de las comprobaciones de la 005 y la 010d, valida el código (criterio
// 14, sin `LIMITE_DEL_ALUMNO`, con el plan pedido, sin bloquear ni escribir) y responde `{ cotizacion, descuento }`: `cotizacion` igual que sin código (su `monto` es el total sin descuento) y `descuento` (`descuentoAplicadoSchema`: `codigo` normalizado, `tipo`, `valor`,
// `totalSinDescuento`, `montoDescontado` y `total`). Si el código no aplica, 409 `DESCUENTO_NO_APLICABLE`.
// Criterio 19 (crítico, HU-10, HU-01, D-03, criterio 19 de 005): `POST /api/a/{nombreCorto}/inscripcion` admite `inscripcion.codigoDescuento` opcional. Con él, `inscripcion.montoMostrado` debe ser el `total` con descuento. En la transacción del envío se bloquea el código, se valida con «ahora»,
// el plan y el alumno y se escribe el descuento aplicado en la matrícula nueva. Orden de los 409: el de la 005 y la 010d, con `DESCUENTO_NO_APLICABLE` después de `SIN_CUPO` y antes de `MONTO_CAMBIO`; `MONTO_CAMBIO` trae la cotización y, si hubo código, el `descuento` recalculado. El 201 suma
// `descuento` solo si hubo código; sin código, el 201 es el de hoy. La auditoría `SOLICITUD_INSCRIPCION_CREADA` conserva su `monto` y suma `descuento: { descuentoId, codigo, tipo, valor, montoDescontado, total }`. Un rechazo no escribe, no audita ni envía correo.
// Criterio 20 (crítico, DR-10 de 010, DR-3): el envío para M+1 (010d) y el de recepción con su sesión (criterio 34 de 007) admiten el código con las mismas reglas: la vigencia se mira con la fecha del envío y la base es la del mes siguiente desde el día 1. El 28/11/2026, con la ventana
// abierta, plan de S/ 120.00 y 12 clases, lunes, miércoles y viernes de diciembre (13 ocurrencias, tope 12) con 10 %: total S/ 108; con un código que vence el 28/11, también.
// Lecturas estrictas elegidas: (1) «las mismas claves de hoy» del 201 son `solicitud` (y nada más en el nivel de arriba) con `codigo`, `token`, `enlace`, `estado`, `reservaVenceEn` y `cotizacion`; con código se suma `descuento` en el nivel de arriba, junto a `solicitud` (la tabla del «Contrato»
// dice `201 { solicitud }` más `descuento?`); (2) la auditoría de la creación conserva todas sus claves (`montoCalculado` es «su `monto`») y suma `descuento`; (3) «sin cupo» se prueba llenando la clase del lunes (aforo 20); (4) el 201 con código no lleva ningún dato del código aparte de `descuento`.

const CLAVES_DE_LA_SOLICITUD = ['codigo', 'cotizacion', 'enlace', 'estado', 'reservaVenceEn', 'token'];
const CLAVES_DE_LA_AUDITORIA_DE_HOY = [
  'clasesTotales',
  'codigo',
  'esProporcional',
  'horario',
  'menorDeEdad',
  'mes',
  'montoCalculado',
  'planId',
  'reservaVenceEn',
];
const DIEZ_POR_CIENTO = { tipo: 'PORCENTAJE', valor: '10' } as const;

describe('inscripción pública con código de descuento (criterios 18 a 20)', () => {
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
  const clases = () => [esc.e.lunes, esc.e.miercoles, esc.e.viernes];
  const estado = async () => ({
    filas: await instantaneaDeLaAcademia(A()),
    auditoria: await contarAuditoria(A()),
    correos: ctx.correo.mensajes.length,
  });

  describe('criterio 18: la cotización con código', () => {
    it('sin código responde solo { cotizacion }, la de hoy: 9 de 12 clases, S/ 90.00', async () => {
      const respuesta = await cotizarConCodigo(ctx, esc);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['cotizacion']);
      expect(respuesta.body?.['cotizacion']).toEqual(cotizacionEsperada(esc.e.plan, clases(), AHORA_015));
      expect((respuesta.body?.['cotizacion'] as Objeto)['monto']).toBe('90.00');
    });

    it('con código responde { cotizacion, descuento }: la cotización es la misma (su monto es el total sin descuento) y el descuento trae el código normalizado y los tres montos', async () => {
      const sin = await cotizarConCodigo(ctx, esc);

      const con = await cotizarConCodigo(ctx, esc, ' verano-10 ');

      expect(con.status, con.texto).toBe(200);
      expect(Object.keys(con.body ?? {}).sort()).toEqual(['cotizacion', 'descuento']);
      expect(con.body?.['cotizacion']).toEqual(sin.body?.['cotizacion']);
      comprobarDescuentoAplicado(descuentoDe(con.body), {
        codigo: 'VERANO10',
        ...DIEZ_POR_CIENTO,
        totalSinDescuento: '90.00',
        montoDescontado: '9.00',
        total: '81.00',
      });
      expect(con.texto, 'no lleva el id del código ni sus usos').not.toContain(verano10.id);
    });

    it('un monto fijo de S/ 20 da S/ 70 y uno de S/ 5.50 da S/ 85 (hacia arriba, una sola vez, al final)', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'FIJO20', tipo: 'MONTO_FIJO', valor: '20.00' });
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'FIJO550', tipo: 'MONTO_FIJO', valor: '5.50' });

      const veinte = await cotizarConCodigo(ctx, esc, 'FIJO20');
      const cincoConCincuenta = await cotizarConCodigo(ctx, esc, 'FIJO550');

      comprobarDescuentoAplicado(descuentoDe(veinte.body), {
        codigo: 'FIJO20',
        tipo: 'MONTO_FIJO',
        valor: '20.00',
        totalSinDescuento: '90.00',
        montoDescontado: '20.00',
        total: '70.00',
      });
      comprobarDescuentoAplicado(descuentoDe(cincoConCincuenta.body), {
        codigo: 'FIJO550',
        tipo: 'MONTO_FIJO',
        valor: '5.50',
        totalSinDescuento: '90.00',
        montoDescontado: '5.00',
        total: '85.00',
      });
    });

    it('no escribe, no bloquea el código y no audita (ni cuando aplica ni cuando se rechaza)', async () => {
      const antes = await estado();

      await cotizarConCodigo(ctx, esc, 'VERANO10');
      await cotizarConCodigo(ctx, esc, 'NOEXISTE99');

      expect(await estado()).toEqual(antes);
    });

    it('un código que no aplica responde 409 DESCUENTO_NO_APLICABLE con detalles.motivo', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'SOLOPLAN2', planIds: [esc.plan2.id] });

      const otroPlan = await cotizarConCodigo(ctx, esc, 'SOLOPLAN2');
      const noExiste = await cotizarConCodigo(ctx, esc, 'NOEXISTE99');

      expect(resumenDeMotivo(otroPlan)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_APLICA_AL_PLAN']);
      expect(resumenDeMotivo(noExiste)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
    });

    it('el código se valida con el plan pedido: un código del plan 2 aplica al pedir el plan 2', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'SOLOPLAN2', planIds: [esc.plan2.id] });

      const respuesta = await cotizarConCodigo(ctx, esc, 'SOLOPLAN2', {
        planId: esc.plan2.id,
        claseIds: [esc.e.lunes.id],
      });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(descuentoDe(respuesta.body)?.codigo).toBe('SOLOPLAN2');
    });

    it('va después de las comprobaciones de la 005: con una selección inválida y un código que no existe responde el error de la selección, igual que sin código', async () => {
      const sinCodigo = await cotizarConCodigo(ctx, esc, undefined, { planId: randomUUID() });
      const conCodigo = await cotizarConCodigo(ctx, esc, 'NOEXISTE99', { planId: randomUUID() });

      expect(sinCodigo.status).toBeGreaterThanOrEqual(400);
      expect(resumen(conCodigo)).toEqual(resumen(sinCodigo));
    });

    it.each([
      ['vacío', ''],
      ['de más de 40 caracteres', 'x'.repeat(41)],
      ['un número', 10],
      ['un objeto', { codigo: 'VERANO10' }],
    ])('un codigoDescuento %s responde 400 SOLICITUD_INVALIDA en ese campo', async (_nombre, codigo) => {
      const respuesta = await cotizarConCodigo(ctx, esc, codigo);

      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta)).toContain('codigoDescuento');
    });

    it('la cotización de diciembre con ventana abierta (mes siguiente) también valida el código y usa la base de diciembre desde el día 1', async () => {
      ctx.reloj.fijar(enLima('2026-11-28', '10:00'));

      const respuesta = await cotizarConCodigo(ctx, esc, 'VERANO10', { mes: '2026-12' });

      expect(respuesta.status, respuesta.texto).toBe(200);
      comprobarDescuentoAplicado(descuentoDe(respuesta.body), {
        codigo: 'VERANO10',
        ...DIEZ_POR_CIENTO,
        totalSinDescuento: '120.00',
        montoDescontado: '12.00',
        total: '108.00',
      });
    });
  });

  describe('criterio 19: el envío con código', () => {
    it('sin código, el 201 es el de hoy: solo { solicitud } con sus seis claves y la auditoría con sus nueve claves', async () => {
      const respuesta = await enviarInscripcion(ctx, await cuerpoDeEnvioConCodigo(esc));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['solicitud']);
      expect(Object.keys(respuesta.body?.['solicitud'] as Objeto).sort()).toEqual(CLAVES_DE_LA_SOLICITUD);
      const [fila] = await leerAuditoriaDeAcademia(A(), ACCION_SOLICITUD_CREADA);
      expect(Object.keys(fila?.datos_despues as Objeto).sort()).toEqual(CLAVES_DE_LA_AUDITORIA_DE_HOY);
      expect(await matriculasConDescuento(A())).toEqual([]);
    });

    it('con código y el total con descuento como montoMostrado: 201 con solicitud y descuento; la cotización es la del total sin descuento', async () => {
      const respuesta = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, { codigo: ' verano-10 ', descuento: DIEZ_POR_CIENTO }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['descuento', 'solicitud']);
      const solicitud = solicitudDe(respuesta);
      expect(Object.keys(solicitud).sort()).toEqual(CLAVES_DE_LA_SOLICITUD);
      expect(solicitud.estado).toBe('PENDIENTE_PAGO');
      expect(solicitud.cotizacion).toEqual(cotizacionEsperada(esc.e.plan, clases(), AHORA_015));
      expect(solicitud.cotizacion['monto'], 'la cotización muestra el total sin descuento').toBe('90.00');
      comprobarDescuentoAplicado(descuentoDe(respuesta.body), {
        codigo: 'VERANO10',
        ...DIEZ_POR_CIENTO,
        totalSinDescuento: '90.00',
        montoDescontado: '9.00',
        total: '81.00',
      });
      expect(respuesta.texto).not.toContain(verano10.id);
    });

    it('la matrícula nueva guarda el descuento aplicado (id, tipo y valor del código) y el monto calculado sin descuento; el seguimiento muestra el total con descuento', async () => {
      const respuesta = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, { codigo: 'VERANO10', descuento: DIEZ_POR_CIENTO }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      const [matricula] = await leerMatriculas(A());
      const [aplicada] = await matriculasConDescuento(A());
      expect(aplicada).toMatchObject({
        id: matricula?.id,
        estado: 'RESERVADA',
        monto_calculado: '90.00',
        descuento_id: verano10.id,
        descuento_tipo: 'PORCENTAJE',
        descuento_valor: '10.00',
      });
      const seguimiento = vistaDeSeguimiento(await consultarSeguimiento(ctx, solicitudDe(respuesta).token));
      expect(seguimiento['monto']).toBe('81.00');
      comprobarDescuentoAplicado(descuentoDe(seguimiento), {
        codigo: 'VERANO10',
        ...DIEZ_POR_CIENTO,
        totalSinDescuento: '90.00',
        montoDescontado: '9.00',
        total: '81.00',
      });
    });

    it('la auditoría SOLICITUD_INSCRIPCION_CREADA conserva su monto (el total sin descuento) y suma descuento con el id del código, el código, el tipo, el valor, lo descontado y el total', async () => {
      const respuesta = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, { codigo: 'VERANO10', descuento: DIEZ_POR_CIENTO }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      const filas = await leerAuditoriaDeAcademia(A(), ACCION_SOLICITUD_CREADA);
      expect(filas).toHaveLength(1);
      const datos = filas[0]?.datos_despues as Objeto;
      expect(Object.keys(datos).sort()).toEqual([...CLAVES_DE_LA_AUDITORIA_DE_HOY, 'descuento'].sort());
      expect(datos['montoCalculado']).toBe('90.00');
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
        descuentoId: verano10.id,
        codigo: 'VERANO10',
        tipo: 'PORCENTAJE',
        montoDescontado: '9.00',
        total: '81.00',
      });
      expect(aCentimosDeTexto(descuento['valor'])).toBe(1000n);
      expect(filas[0]?.ip).toMatch(IP_RE);
    });

    it('con el monto sin descuento como montoMostrado responde 409 MONTO_CAMBIO con la cotización y el descuento recalculado, y no escribe, no audita ni envía correo', async () => {
      const antes = await estado();

      const respuesta = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, { codigo: 'VERANO10', montoMostrado: '90.00' }),
      );

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'MONTO_CAMBIO']);
      expect(detallesDe(respuesta)['cotizacion']).toEqual(cotizacionEsperada(esc.e.plan, clases(), AHORA_015));
      comprobarDescuentoAplicado(descuentoDe(detallesDe(respuesta)), {
        codigo: 'VERANO10',
        ...DIEZ_POR_CIENTO,
        totalSinDescuento: '90.00',
        montoDescontado: '9.00',
        total: '81.00',
      });
      expect(await estado()).toEqual(antes);
    });

    it('sin código, MONTO_CAMBIO no trae descuento (como hoy)', async () => {
      const respuesta = await enviarInscripcion(ctx, await cuerpoDeEnvioConCodigo(esc, { montoMostrado: '81.00' }));

      expect(resumen(respuesta)).toEqual([409, 'MONTO_CAMBIO']);
      expect('descuento' in detallesDe(respuesta)).toBe(false);
    });

    it('con un código que no aplica responde 409 DESCUENTO_NO_APLICABLE y no escribe, no audita ni envía correo; el código no gasta un uso', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'SOLOPLAN2', planIds: [esc.plan2.id] });
      const antes = await estado();

      const respuesta = await enviarInscripcion(
        ctx,
        await cuerpoDeEnvioConCodigo(esc, { codigo: 'SOLOPLAN2', montoMostrado: '90.00' }),
      );

      expect(resumenDeMotivo(respuesta), respuesta.texto).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_APLICA_AL_PLAN']);
      expect(await estado()).toEqual(antes);
    });

    it('el orden de los 409: SIN_CUPO va antes que DESCUENTO_NO_APLICABLE, y este antes que MONTO_CAMBIO', async () => {
      const cuerpoMalo = (codigo: string) => cuerpoDeEnvioConCodigo(esc, { codigo, montoMostrado: '1.00' });

      // Con un código que no existe y un monto equivocado: DESCUENTO_NO_APLICABLE gana a MONTO_CAMBIO.
      const descuentoGanaAlMonto = await enviarInscripcion(ctx, await cuerpoMalo('NOEXISTE99'));
      // Con la clase llena, un código que no existe y un monto equivocado: SIN_CUPO gana a los dos.
      await llenarClase(A(), esc.e.lunes.id, esc.e.plan.id, 20);
      const cupoGanaAlDescuento = await enviarInscripcion(ctx, await cuerpoMalo('NOEXISTE99'));

      expect(resumen(descuentoGanaAlMonto), descuentoGanaAlMonto.texto).toEqual([409, 'DESCUENTO_NO_APLICABLE']);
      expect(resumen(cupoGanaAlDescuento), cupoGanaAlDescuento.texto).toEqual([409, 'SIN_CUPO']);
    });

    it('un envío con texto de código no válido responde NO_EXISTE (no 400), y uno de más de 40 caracteres responde 400 en inscripcion.codigoDescuento', async () => {
      const noValido = await enviarInscripcion(ctx, await cuerpoDeEnvioConCodigo(esc, { codigo: 'VERAÑO10' }));
      const largo = await enviarInscripcion(ctx, await cuerpoDeEnvioConCodigo(esc, { codigo: 'x'.repeat(41) }));

      expect(resumenDeMotivo(noValido)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect([largo.status, largo.body?.['codigo']]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(largo).some((campo) => campo.includes('codigoDescuento'))).toBe(true);
    });

    it('un envío con el mismo código dos veces con la misma clave responde como hoy (SOLICITUD_YA_REGISTRADA) y deja un solo uso', async () => {
      const cuerpo = await cuerpoDeEnvioConCodigo(esc, { codigo: 'VERANO10', descuento: DIEZ_POR_CIENTO });
      const primera = await enviarInscripcion(ctx, cuerpo);

      const repetida = await enviarInscripcion(ctx, cuerpo);

      expect(primera.status, primera.texto).toBe(201);
      expect(resumen(repetida), repetida.texto).toEqual([409, 'SOLICITUD_YA_REGISTRADA']);
      expect(await matriculasConDescuento(A())).toHaveLength(1);
    });
  });

  describe('criterio 20: el mes siguiente y «Nueva inscripción»', () => {
    const VENTANA = () => enLima('2026-11-28', '10:00');

    it('el 28/11 con la ventana abierta, el envío para diciembre (13 ocurrencias, tope 12) con 10 % cobra S/ 108 y guarda la matrícula de diciembre con el descuento', async () => {
      ctx.reloj.fijar(VENTANA());
      const cuerpo = await cuerpoParaMes(esc.e, MES_DIC, {
        sobre: { inscripcion: { codigoDescuento: 'VERANO10', montoMostrado: '108.00' } },
      });

      const respuesta = await enviarInscripcion(ctx, cuerpo);

      expect(respuesta.status, respuesta.texto).toBe(201);
      comprobarDescuentoAplicado(descuentoDe(respuesta.body), {
        codigo: 'VERANO10',
        ...DIEZ_POR_CIENTO,
        totalSinDescuento: '120.00',
        montoDescontado: '12.00',
        total: '108.00',
      });
      expect(solicitudDe(respuesta).cotizacion).toMatchObject({ mes: '2026-12', clasesTotales: 12, monto: '120.00' });
      expect(await matriculasConDescuento(A())).toMatchObject([
        { monto_calculado: '120.00', descuento_id: verano10.id, descuento_valor: '10.00', estado: 'RESERVADA' },
      ]);
    });

    it('un código que vence el 28/11 también se aplica ese día a una inscripción de diciembre (la vigencia se mira con la fecha del envío)', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, {
        codigo: 'VENCEEL28',
        fechaInicio: '2026-11-01',
        fechaFin: '2026-11-28',
      });
      ctx.reloj.fijar(VENTANA());
      const cuerpo = await cuerpoParaMes(esc.e, MES_DIC, {
        sobre: { inscripcion: { codigoDescuento: 'VENCEEL28', montoMostrado: '108.00' } },
      });

      const respuesta = await enviarInscripcion(ctx, cuerpo);

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('con un código que ya venció, el envío para diciembre responde NO_VIGENTE', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, {
        codigo: 'VENCIDO27',
        fechaInicio: '2026-11-01',
        fechaFin: '2026-11-27',
      });
      ctx.reloj.fijar(VENTANA());
      const cuerpo = await cuerpoParaMes(esc.e, MES_DIC, {
        sobre: { inscripcion: { codigoDescuento: 'VENCIDO27', montoMostrado: '108.00' } },
      });

      const respuesta = await enviarInscripcion(ctx, cuerpo);

      expect(resumenDeMotivo(respuesta)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_VIGENTE']);
    });

    it('«Nueva inscripción» desde recepción, con la sesión de la secretaria, admite el código con las mismas reglas y el mismo total', async () => {
      const cuerpo = await cuerpoDeEnvioConCodigo(esc, { codigo: 'VERANO10', descuento: DIEZ_POR_CIENTO });
      const sinSesion = await cuerpoDeEnvioConCodigo(esc, { codigo: 'NOEXISTE99' });

      const respuesta = await enviarInscripcion(ctx, cuerpo, { cookie: esc.cookies.secretaria });
      const rechazada = await enviarInscripcion(ctx, sinSesion, { cookie: esc.cookies.secretaria });

      expect(respuesta.status, respuesta.texto).toBe(201);
      comprobarDescuentoAplicado(descuentoDe(respuesta.body), {
        codigo: 'VERANO10',
        ...DIEZ_POR_CIENTO,
        totalSinDescuento: '90.00',
        montoDescontado: '9.00',
        total: '81.00',
      });
      expect(await matriculasConDescuento(A())).toMatchObject([{ descuento_id: verano10.id }]);
      expect(resumenDeMotivo(rechazada)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
    });
  });
});
