// spec: 015-codigos-descuento (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_DESCUENTO_ACTUALIZADO,
  ACCION_DESCUENTO_CREADO,
  aCentimosDeTexto,
  AHORA_015,
  aplicarEnMatricula,
  aplicarEnRecepcion,
  camposConError,
  consultarSeguimiento,
  cotizarConCodigo,
  crearDescuentoApi,
  cuerpoDescuento,
  detallesDe,
  editarDescuento,
  type Escenario015,
  leerDescuento,
  leerDescuentos,
  leerMatriculaConDescuento,
  listarDescuentos,
  prepararEscenarioDe015,
  resumen,
  resumenDeMotivo,
  RUTA_DESCUENTOS,
  rutaDescuento,
  sembrarDescuento,
  sembrarUsoDelCodigo,
  vistaDeSeguimiento,
} from '../../utilidades/escenario-descuentos';
import { cuerpoCobro, rutaCobro, sembrarCobrable } from '../../utilidades/escenario-pagos';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { IP_RE, type Objeto } from '../../utilidades/inscripciones';
import { cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 6 (crítico, HU-10, RN-12): `POST /api/descuentos` con `crearDescuentoSchema` (estricto: `codigo`, `descripcion?`, `tipo`, `valor`, `fechaInicio`, `fechaFin`, `usosMaximos`, `usosPorAlumno` —entero o `null`—, `planIds` —1 a 50 UUID sin repetidos, o
// `null` para todos—, `activo?`, por defecto `true`) responde 201 con `{ descuento }`. `PORCENTAJE` con `valor` entero de `"1"` a `"99"`; `MONTO_FIJO` con hasta dos decimales, de `"0.01"` a `"99999.99"`; `fechaInicio ≤ fechaFin` (400 en `fechaFin`);
// `usosMaximos` de 1 a 10000; `usosPorAlumno` de 1 a 100 o `null`. Un campo fuera de esas reglas, 400 `SOLICITUD_INVALIDA` con el campo. Un plan que no es de la academia, 409 `PLANES_NO_ENCONTRADOS` con `detalles.planIds`, sin escribir. Un texto ya usado en la
// academia (también por uno inactivo, comparado normalizado), 409 `CODIGO_DESCUENTO_DUPLICADO`.
// Criterio 7 (crítico, DR-8): el `codigo` del alta pasa por la normalización antes de validar, guardar y comparar; uno no válido responde 400 en `codigo`. `" verano-10 "` se guarda `VERANO10`; con `VERANO10` ya creado, `"verano 10"` y `"VERANO-10"` responden
// `CODIGO_DESCUENTO_DUPLICADO`; `"VERAÑO10"`, `"ＶＥＲＡＮＯ10"`, `"VERANO10"` con un carácter invisible (U+200B) en medio, `"ıNVIERNO"` y uno de 21 caracteres responden 400. Dos altas simultáneas con `"verano10"` y `"VERANO-10"`: una 201 y la otra 409.
// Criterio 8 (prueba obligatoria, HU-10, DR-11): `GET /api/descuentos` responde `{ descuentos, hayMas }` con `estado` (calculado con hoy de Lima), `usos`, `usosConfirmados` y `montoDescontado`; ejemplo: un código de 10 % con dos usos confirmados (S/ 42 → S/ 38 y
// S/ 100 → S/ 90) y una reserva vigente: `usos` 3, `usosConfirmados` 2, `montoDescontado` `"14.00"`; al vencer la reserva, `usos` 2.
// Criterio 9 (crítico, HU-10, RN-12): `PATCH /api/descuentos/{id}` con `actualizarDescuentoSchema` (estricto; los campos del alta salvo `codigo`, todos opcionales) responde 200 con `{ descuento }`; valida el resultado completo; `usosMaximos` menor que los usos actuales
// responde 409 `USOS_MENORES_QUE_LOS_USADOS` con `detalles.usos`, sin escribir; lo editado vale solo para lo que se aplique después; desactivar hace que el código responda `NO_EXISTE` desde la petición siguiente y reactivarlo lo devuelve; sin cambios, 200 sin escribir ni auditar;
// no hay `DELETE`.
// Criterio 10 (crítico, RN-22, RNF-06): el alta escribe `DESCUENTO_CREADO` (entidad `descuento`, actor el administrador, `datosDespues` con todos los campos) y cada `PATCH` con cambios, `DESCUENTO_ACTUALIZADO` con `datosAntes` y `datosDespues` solo de los campos que
// cambiaron, con la IP; un rechazo no audita.
// Lecturas estrictas elegidas: (1) «el código» de `entidadId` es la fila del código (su `id`), como en las demás entidades; (2) el campo de un 400 se busca como el nombre del campo de la API o uno que empieza por él (`planIds` o `planIds.0`); (3) los nombres de los campos
// de `datosAntes` y `datosDespues` son los de la API (camelCase); `valor` se compara por su cantidad, con o sin decimales; (4) la edición «sin cambios» es un `PATCH` vacío o con los mismos valores; (5) «ya no cuenta» el uso de una reserva vencida se prueba moviendo «ahora»
// pasadas las 24 horas.

describe('gestión de los códigos de descuento por el administrador (criterios 6 a 10)', () => {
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
  const instantanea = async () => ({
    tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
    auditoria: JSON.stringify(await leerAuditoriaDeAcademia(A())),
  });
  const alta = (sobre: Objeto = {}, cookie = esc.cookies.admin) =>
    crearDescuentoApi(ctx, cookie, cuerpoDescuento(sobre));
  const descuentoDeCuerpo = (respuesta: { body: Objeto | null; texto: string }): Objeto => {
    const descuento = respuesta.body?.['descuento'];
    expect(descuento, respuesta.texto).toBeTruthy();
    return descuento as Objeto;
  };
  /** El campo (de `detalles.errores`) que es `campo` o empieza por `campo.` */
  const tieneCampo = (respuesta: { body: Objeto | null }, campo: string): boolean =>
    camposConError(respuesta).some((c) => c === campo || c.startsWith(`${campo}.`) || c.startsWith(`${campo}[`));

  describe('criterio 6: crear un código', () => {
    it('201 con { descuento }: lo escrito, el estado calculado y los usos en cero; la fila queda con el administrador como creador', async () => {
      const respuesta = await alta({
        codigo: 'VERANO10',
        descripcion: 'Promoción de verano',
        tipo: 'PORCENTAJE',
        valor: '10',
        fechaInicio: '2026-11-01',
        fechaFin: '2026-12-31',
        usosMaximos: 50,
        usosPorAlumno: 1,
        planIds: [esc.e.plan.id],
      });

      expect(respuesta.status, respuesta.texto).toBe(201);
      const descuento = descuentoDeCuerpo(respuesta);
      expect(descuento).toMatchObject({
        codigo: 'VERANO10',
        descripcion: 'Promoción de verano',
        tipo: 'PORCENTAJE',
        fechaInicio: '2026-11-01',
        fechaFin: '2026-12-31',
        usosMaximos: 50,
        usosPorAlumno: 1,
        planes: [{ id: esc.e.plan.id, nombre: esc.e.plan.nombre }],
        activo: true,
        estado: 'VIGENTE',
        usos: 0,
        usosConfirmados: 0,
        montoDescontado: '0.00',
      });
      expect(aCentimosDeTexto(descuento['valor'])).toBe(1000n);
      expect(typeof descuento['id']).toBe('string');
      const [fila] = await leerDescuentos(A());
      expect(fila).toMatchObject({
        id: descuento['id'],
        codigo: 'VERANO10',
        tipo: 'PORCENTAJE',
        valor: '10.00',
        usos_maximos: 50,
        usos_por_alumno: 1,
        plan_ids: [esc.e.plan.id],
        activo: true,
        creado_por: esc.e.adminA.id,
      });
      expect(respuesta.cacheControl).toBe('no-store');
    });

    it('sin descripción, sin límite por alumno y con planIds nulo (todos los planes): se acepta, planes es null y activo es true por omisión', async () => {
      const respuesta = await alta({
        codigo: 'PARATODOS',
        usosPorAlumno: null,
        planIds: null,
        descripcion: undefined,
        activo: undefined,
      });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(descuentoDeCuerpo(respuesta)).toMatchObject({
        descripcion: null,
        usosPorAlumno: null,
        planes: null,
        activo: true,
      });
      expect((await leerDescuentos(A()))[0]).toMatchObject({
        descripcion: null,
        usos_por_alumno: null,
        plan_ids: null,
      });
    });

    it('un código con activo false queda INACTIVO, uno que empieza mañana PROGRAMADO y uno que terminó ayer VENCIDO (con hoy de Lima)', async () => {
      const inactivo = await alta({ codigo: 'APAGADO10', activo: false });
      const programado = await alta({ codigo: 'FUTURO10', fechaInicio: '2026-11-12', fechaFin: '2026-12-31' });
      const vencido = await alta({ codigo: 'PASADO10', fechaInicio: '2026-01-01', fechaFin: '2026-11-10' });
      const ultimoDia = await alta({ codigo: 'HOYFIN10', fechaInicio: '2026-11-01', fechaFin: '2026-11-11' });
      const primerDia = await alta({ codigo: 'HOYINI10', fechaInicio: '2026-11-11', fechaFin: '2026-11-30' });

      expect(descuentoDeCuerpo(inactivo)['estado']).toBe('INACTIVO');
      expect(descuentoDeCuerpo(programado)['estado']).toBe('PROGRAMADO');
      expect(descuentoDeCuerpo(vencido)['estado']).toBe('VENCIDO');
      expect(descuentoDeCuerpo(ultimoDia)['estado'], 'las dos fechas están incluidas (DR-3)').toBe('VIGENTE');
      expect(descuentoDeCuerpo(primerDia)['estado']).toBe('VIGENTE');
    });

    it.each([
      ['sin código', { codigo: undefined }, 'codigo'],
      ['sin tipo', { tipo: undefined }, 'tipo'],
      ['un tipo que no existe', { tipo: 'GRATIS' }, 'tipo'],
      ['un porcentaje de 0', { tipo: 'PORCENTAJE', valor: '0' }, 'valor'],
      ['un porcentaje de 100', { tipo: 'PORCENTAJE', valor: '100' }, 'valor'],
      ['un porcentaje con decimales (10.50)', { tipo: 'PORCENTAJE', valor: '10.50' }, 'valor'],
      ['un porcentaje negativo', { tipo: 'PORCENTAJE', valor: '-5' }, 'valor'],
      ['un valor que no es un número', { valor: 'diez' }, 'valor'],
      ['un valor vacío', { valor: '' }, 'valor'],
      ['sin valor', { valor: undefined }, 'valor'],
      ['un monto fijo de 0', { tipo: 'MONTO_FIJO', valor: '0' }, 'valor'],
      ['un monto fijo de 0.00', { tipo: 'MONTO_FIJO', valor: '0.00' }, 'valor'],
      ['un monto fijo con tres decimales', { tipo: 'MONTO_FIJO', valor: '5.001' }, 'valor'],
      ['un monto fijo de 100000', { tipo: 'MONTO_FIJO', valor: '100000' }, 'valor'],
      ['un monto fijo negativo', { tipo: 'MONTO_FIJO', valor: '-1' }, 'valor'],
      ['fechaFin anterior a fechaInicio', { fechaInicio: '2026-12-01', fechaFin: '2026-11-30' }, 'fechaFin'],
      ['una fecha que no existe (2026-02-30)', { fechaInicio: '2026-02-30' }, 'fechaInicio'],
      ['una fecha con otro formato (30/11/2026)', { fechaFin: '30/11/2026' }, 'fechaFin'],
      ['sin fechaInicio', { fechaInicio: undefined }, 'fechaInicio'],
      ['sin fechaFin', { fechaFin: undefined }, 'fechaFin'],
      ['usosMaximos 0', { usosMaximos: 0 }, 'usosMaximos'],
      ['usosMaximos 10001', { usosMaximos: 10_001 }, 'usosMaximos'],
      ['usosMaximos con decimales', { usosMaximos: 5.5 }, 'usosMaximos'],
      ['usosMaximos como texto', { usosMaximos: '5' }, 'usosMaximos'],
      ['sin usosMaximos', { usosMaximos: undefined }, 'usosMaximos'],
      ['usosPorAlumno 0', { usosPorAlumno: 0 }, 'usosPorAlumno'],
      ['usosPorAlumno 101', { usosPorAlumno: 101 }, 'usosPorAlumno'],
      ['usosPorAlumno con decimales', { usosPorAlumno: 1.5 }, 'usosPorAlumno'],
      ['planIds vacío', { planIds: [] }, 'planIds'],
      ['planIds con un texto que no es UUID', { planIds: ['no-es-uuid'] }, 'planIds'],
      ['planIds con un plan repetido', { planIds: ['__PLAN__', '__PLAN__'] }, 'planIds'],
      ['planIds con más de 50 planes', { planIds: Array.from({ length: 51 }, () => randomUUID()) }, 'planIds'],
      ['una descripción vacía', { descripcion: '' }, 'descripcion'],
      ['una descripción de solo espacios', { descripcion: '   ' }, 'descripcion'],
      ['una descripción de más de 200 caracteres', { descripcion: 'd'.repeat(201) }, 'descripcion'],
      ['un campo de más (creadoPor)', { creadoPor: randomUUID() }, 'creadoPor'],
      ['un campo de más (estado)', { estado: 'VIGENTE' }, 'estado'],
      ['un campo de más (usos)', { usos: 0 }, 'usos'],
    ] as [string, Objeto, string][])(
      '%s responde 400 SOLICITUD_INVALIDA con el campo, sin escribir ni auditar',
      async (_nombre, sobre, campo) => {
        const planes = sobre['planIds'] as unknown[] | undefined;
        const cuerpo = { ...sobre };
        if (planes?.includes('__PLAN__')) cuerpo['planIds'] = planes.map((p) => (p === '__PLAN__' ? esc.e.plan.id : p));
        const antes = await instantanea();

        const respuesta = await alta(cuerpo);

        expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(tieneCampo(respuesta, campo), `campos con error: ${camposConError(respuesta).join(', ')}`).toBe(true);
        expect(await instantanea()).toEqual(antes);
      },
    );

    it('un cuerpo vacío o sin objeto responde 400 y no escribe', async () => {
      const antes = await instantanea();

      const vacio = await crearDescuentoApi(ctx, esc.cookies.admin, {});
      const sinCuerpo = await crearDescuentoApi(ctx, esc.cookies.admin, undefined);

      expect(resumen(vacio)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(resumen(sinCuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantanea()).toEqual(antes);
    });

    it('los límites válidos se aceptan: 1 y 99 %, S/ 0.01 y S/ 99999.99, 1 y 10000 usos, 1 y 100 por alumno, 200 caracteres y un solo día de vigencia', async () => {
      const casos: Objeto[] = [
        { codigo: 'MINPORC01', tipo: 'PORCENTAJE', valor: '1' },
        { codigo: 'MAXPORC99', tipo: 'PORCENTAJE', valor: '99' },
        { codigo: 'MINMONTO1', tipo: 'MONTO_FIJO', valor: '0.01' },
        { codigo: 'MAXMONTO9', tipo: 'MONTO_FIJO', valor: '99999.99' },
        { codigo: 'MONTOENT5', tipo: 'MONTO_FIJO', valor: '5' },
        { codigo: 'USOSMIN01', usosMaximos: 1, usosPorAlumno: 1 },
        { codigo: 'USOSMAX10', usosMaximos: 10_000, usosPorAlumno: 100 },
        { codigo: 'DESCRIP200', descripcion: 'd'.repeat(200) },
        { codigo: 'UNSOLODIA1', fechaInicio: '2026-12-31', fechaFin: '2026-12-31' },
      ];

      for (const caso of casos) {
        const respuesta = await alta(caso);
        expect(respuesta.status, `${JSON.stringify(caso)}: ${respuesta.texto.slice(0, 200)}`).toBe(201);
      }
      expect(await leerDescuentos(A())).toHaveLength(casos.length);
    });

    it('un plan que no es de la academia o no existe responde 409 PLANES_NO_ENCONTRADOS con detalles.planIds (solo los que faltan), sin escribir ni auditar', async () => {
      const inexistente = randomUUID();
      const antes = await instantanea();

      const deOtraAcademia = await alta({ planIds: [esc.e.planB.id] });
      const mezcla = await alta({ planIds: [esc.e.plan.id, inexistente, esc.e.planB.id] });

      expect(resumen(deOtraAcademia), deOtraAcademia.texto).toEqual([409, 'PLANES_NO_ENCONTRADOS']);
      expect(detallesDe(deOtraAcademia)['planIds']).toEqual([esc.e.planB.id]);
      expect(resumen(mezcla)).toEqual([409, 'PLANES_NO_ENCONTRADOS']);
      expect([...(detallesDe(mezcla)['planIds'] as string[])].sort()).toEqual([inexistente, esc.e.planB.id].sort());
      expect(await instantanea()).toEqual(antes);
    });

    it('un texto ya usado en la academia, también por un código inactivo, responde 409 CODIGO_DESCUENTO_DUPLICADO sin escribir ni auditar; el de otra academia no cuenta', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'REPETIDO10' });
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'APAGADO20', activo: false });
      await sembrarDescuento(esc.e.B.id, esc.e.adminB.id, { codigo: 'SOLOENB10' });

      const repetido = await alta({ codigo: 'REPETIDO10' });
      const deInactivo = await alta({ codigo: 'APAGADO20' });
      const deOtraAcademia = await alta({ codigo: 'SOLOENB10' });

      expect(resumen(repetido), repetido.texto).toEqual([409, 'CODIGO_DESCUENTO_DUPLICADO']);
      expect(resumen(deInactivo), deInactivo.texto).toEqual([409, 'CODIGO_DESCUENTO_DUPLICADO']);
      expect(deOtraAcademia.status, deOtraAcademia.texto).toBe(201);
      expect((await leerDescuentos(A())).map((d) => d.codigo).sort()).toEqual(['APAGADO20', 'REPETIDO10', 'SOLOENB10']);
    });

    it('un rechazo por texto repetido no deja nada escrito ni auditado', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'REPETIDO10' });
      const antes = await instantanea();

      await alta({ codigo: 'repetido-10' });

      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('criterio 7: el texto del código', () => {
    it('" verano-10 " se guarda VERANO10 (y la respuesta lo dice)', async () => {
      const respuesta = await alta({ codigo: ' verano-10 ' });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(descuentoDeCuerpo(respuesta)['codigo']).toBe('VERANO10');
      expect((await leerDescuentos(A()))[0]?.codigo).toBe('VERANO10');
    });

    it.each(['verano 10', 'VERANO-10', ' Verano10 ', 'verano10', 'V-E R-A-N-O-1-0'])(
      'con VERANO10 ya creado, "%s" responde 409 CODIGO_DESCUENTO_DUPLICADO',
      async (texto) => {
        await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'VERANO10' });

        const respuesta = await alta({ codigo: texto });

        expect(resumen(respuesta), respuesta.texto).toEqual([409, 'CODIGO_DESCUENTO_DUPLICADO']);
        expect(await leerDescuentos(A())).toHaveLength(1);
      },
    );

    it('VERANO010 es otro código que VERANO10: se acepta', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'VERANO10' });

      const respuesta = await alta({ codigo: 'VERANO010' });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it.each([
      ['VERAÑO10', 'VERAÑO10'],
      ['letras de ancho completo', 'ＶＥＲＡＮＯ10'],
      ['un carácter invisible (U+200B)', 'VERANO\u200B10'],
      ['una ı sin punto', 'ıNVIERNO'],
      ['21 caracteres', 'ABCDEFGHIJ01234567890'],
      ['3 caracteres', 'VER'],
      ['solo espacios y guiones', ' - - '],
      ['un símbolo', 'VERANO#10'],
    ])('un texto con %s responde 400 SOLICITUD_INVALIDA en codigo, sin escribir', async (_nombre, texto) => {
      const antes = await instantanea();

      const respuesta = await alta({ codigo: texto });

      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(tieneCampo(respuesta, 'codigo'), camposConError(respuesta).join(', ')).toBe(true);
      expect(await instantanea()).toEqual(antes);
    });

    it('dos altas simultáneas con "verano10" y "VERANO-10" (de dos administradores): una 201 y la otra 409, y queda un solo código', async () => {
      const otroAdmin = await crearUsuarioDePrueba({ academiaId: A(), rol: 'ADMIN' });

      const [uno, dos] = await Promise.all([
        alta({ codigo: 'verano10' }),
        alta({ codigo: 'VERANO-10' }, cookieDeUsuario(otroAdmin, AHORA_015)),
      ]);

      expect([uno.status, dos.status].sort(), `${uno.texto} | ${dos.texto}`).toEqual([201, 409]);
      const rechazada = uno.status === 409 ? uno : dos;
      expect(resumen(rechazada)).toEqual([409, 'CODIGO_DESCUENTO_DUPLICADO']);
      expect((await leerDescuentos(A())).map((d) => d.codigo)).toEqual(['VERANO10']);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_DESCUENTO_CREADO)).toHaveLength(1);
    });

    it('al aplicar (cotización pública), el texto que escribe la persona pasa por la misma función: "verano 10" aplica VERANO10, uno no válido responde NO_EXISTE (no 400) y uno de más de 40 caracteres responde 400 en ese campo', async () => {
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'VERANO10' });

      const bueno = await cotizarConCodigo(ctx, esc, ' verano 10 ');
      const noValido = await cotizarConCodigo(ctx, esc, 'VERAÑO10');
      const largo = await cotizarConCodigo(ctx, esc, 'x'.repeat(41));

      expect(bueno.status, bueno.texto).toBe(200);
      expect((bueno.body?.['descuento'] as Objeto)['codigo']).toBe('VERANO10');
      expect(resumenDeMotivo(noValido)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect([largo.status, largo.body?.['codigo']]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(tieneCampo(largo, 'codigoDescuento'), camposConError(largo).join(', ')).toBe(true);
    });
  });

  describe('criterio 8: la lista con estado y uso', () => {
    it('responde { descuentos, hayMas } del más reciente al más antiguo, con todos los campos, sin escribir ni auditar', async () => {
      const primero = await alta({ codigo: 'PRIMERO10' });
      // El reloj de la prueba está fijo: se adelanta un minuto para que «el más reciente» no dependa de un empate.
      ctx.reloj.fijar(new Date(AHORA_015.getTime() + 60_000));
      const segundo = await alta({ codigo: 'SEGUNDO10', planIds: [esc.e.plan.id] });
      const antes = await instantanea();

      const respuesta = await listarDescuentos(ctx, esc.cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['descuentos', 'hayMas']);
      expect(respuesta.body?.['hayMas']).toBe(false);
      const lista = respuesta.body?.['descuentos'] as Objeto[];
      expect(lista.map((d) => d['codigo'])).toEqual(['SEGUNDO10', 'PRIMERO10']);
      expect(lista[0]).toMatchObject({
        id: descuentoDeCuerpo(segundo)['id'],
        tipo: 'PORCENTAJE',
        fechaInicio: '2026-01-01',
        fechaFin: '2026-12-31',
        usosMaximos: 100,
        usosPorAlumno: null,
        planes: [{ id: esc.e.plan.id, nombre: esc.e.plan.nombre }],
        activo: true,
        estado: 'VIGENTE',
        usos: 0,
        usosConfirmados: 0,
        montoDescontado: '0.00',
      });
      expect(lista[1]?.['id']).toBe(descuentoDeCuerpo(primero)['id']);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(await instantanea(), 'una lectura no escribe ni audita').toEqual(antes);
    });

    it('el ejemplo de la spec: dos usos confirmados (S/ 42 → S/ 38 y S/ 100 → S/ 90) y una reserva vigente dan usos 3, usosConfirmados 2 y montoDescontado 14.00; al vencer la reserva, usos 2', async () => {
      const codigo = await sembrarDescuento(A(), esc.e.adminA.id, {
        codigo: 'VERANO10',
        tipo: 'PORCENTAJE',
        valor: '10',
      });
      const primera = await sembrarCobrable(esc.e);
      const segunda = await sembrarCobrable(esc.e, { clasesTotales: 12, monto: '100.00' });
      const tercera = await sembrarCobrable(esc.e);
      for (const cliente of [primera, segunda, tercera]) await aplicarEnMatricula(A(), cliente.matriculaId, codigo);
      const cobro1 = await ctx.http.post(rutaCobro(primera.solicitudId), cuerpoCobro('38.00'), {
        cookie: esc.cookies.secretaria,
      });
      const cobro2 = await ctx.http.post(rutaCobro(segunda.solicitudId), cuerpoCobro('90.00'), {
        cookie: esc.cookies.secretaria,
      });
      expect(cobro1.status, cobro1.texto).toBe(201);
      expect(cobro2.status, cobro2.texto).toBe(201);

      const hoy = await listarDescuentos(ctx, esc.cookies.admin);
      const cookies = en(ctx, esc, enLima('2026-11-12', '11:00'));
      const mañana = await listarDescuentos(ctx, cookies.admin);

      const delCodigo = (respuesta: { body: Objeto | null }) =>
        (respuesta.body?.['descuentos'] as Objeto[]).find((d) => d['id'] === codigo.id) as Objeto;
      expect(delCodigo(hoy)).toMatchObject({ usos: 3, usosConfirmados: 2, montoDescontado: '14.00' });
      expect(delCodigo(mañana), 'la reserva de 24 horas ya venció: deja de ser uso').toMatchObject({
        usos: 2,
        usosConfirmados: 2,
        montoDescontado: '14.00',
      });
    });

    it('un código AGOTADO (usos igual a usosMaximos) tiene ese estado, y uno inactivo gana a uno vencido', async () => {
      const agotado = await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'AGOTADO10', usosMaximos: 1 });
      const cliente = await sembrarCobrable(esc.e);
      await sembrarUsoDelCodigo(A(), cliente.matriculaId, agotado);
      await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'APAGADOVENCIDO', activo: false, fechaFin: '2026-11-01' });

      const respuesta = await listarDescuentos(ctx, esc.cookies.admin);

      const estados = Object.fromEntries(
        (respuesta.body?.['descuentos'] as Objeto[]).map((d) => [d['codigo'] as string, d['estado']]),
      );
      expect(estados).toEqual({ AGOTADO10: 'AGOTADO', APAGADOVENCIDO: 'INACTIVO' });
    });

    it('HEAD /api/descuentos responde 404 sin leer la tabla (/descuentos está en PREFIJOS_SIN_HEAD)', async () => {
      const respuesta = await ctx.http.enviar('HEAD', RUTA_DESCUENTOS, { cookie: esc.cookies.admin });

      expect(respuesta.status).toBe(404);
    });
  });

  describe('criterio 9: editar, desactivar y reactivar', () => {
    it('200 con { descuento } y los cambios guardados; lo que no se manda no cambia', async () => {
      const creado = descuentoDeCuerpo(await alta({ codigo: 'EDITABLE10', descripcion: 'Original' }));

      const respuesta = await editarDescuento(ctx, esc.cookies.admin, creado['id'] as string, {
        descripcion: 'Editada',
        valor: '15',
        fechaFin: '2027-03-31',
        usosMaximos: 30,
        usosPorAlumno: 2,
        planIds: [esc.e.plan.id, esc.plan2.id],
      });

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(descuentoDeCuerpo(respuesta)).toMatchObject({
        id: creado['id'],
        codigo: 'EDITABLE10',
        descripcion: 'Editada',
        tipo: 'PORCENTAJE',
        fechaInicio: '2026-01-01',
        fechaFin: '2027-03-31',
        usosMaximos: 30,
        usosPorAlumno: 2,
        activo: true,
      });
      const fila = await leerDescuento(A(), creado['id'] as string);
      expect(fila).toMatchObject({ valor: '15.00', fecha_fin: '2027-03-31', usos_maximos: 30, usos_por_alumno: 2 });
      expect([...(fila?.plan_ids ?? [])].sort()).toEqual([esc.e.plan.id, esc.plan2.id].sort());
      expect(fila?.codigo).toBe('EDITABLE10');
    });

    it('cambiar el tipo de un monto fijo de S/ 25.50 a PORCENTAJE sin mandar el valor responde 400, y mandando un valor entero se acepta', async () => {
      const fijo = descuentoDeCuerpo(await alta({ codigo: 'FIJO25', tipo: 'MONTO_FIJO', valor: '25.50' }));

      const sinValor = await editarDescuento(ctx, esc.cookies.admin, fijo['id'] as string, { tipo: 'PORCENTAJE' });
      const conValor = await editarDescuento(ctx, esc.cookies.admin, fijo['id'] as string, {
        tipo: 'PORCENTAJE',
        valor: '25',
      });

      expect([sinValor.status, sinValor.body?.['codigo']], sinValor.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(conValor.status, conValor.texto).toBe(200);
      expect(await leerDescuento(A(), fijo['id'] as string)).toMatchObject({ tipo: 'PORCENTAJE', valor: '25.00' });
    });

    it('las fechas se comparan con las guardadas: una fechaFin anterior a la fechaInicio guardada y una fechaInicio posterior a la fechaFin guardada responden 400', async () => {
      const creado = descuentoDeCuerpo(
        await alta({ codigo: 'FECHAS10', fechaInicio: '2026-06-01', fechaFin: '2026-12-31' }),
      );

      const finAntes = await editarDescuento(ctx, esc.cookies.admin, creado['id'] as string, {
        fechaFin: '2026-05-31',
      });
      const inicioDespues = await editarDescuento(ctx, esc.cookies.admin, creado['id'] as string, {
        fechaInicio: '2027-01-01',
      });
      const ambasBien = await editarDescuento(ctx, esc.cookies.admin, creado['id'] as string, {
        fechaInicio: '2027-01-01',
        fechaFin: '2027-02-01',
      });

      expect([finAntes.status, finAntes.body?.['codigo']], finAntes.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(tieneCampo(finAntes, 'fechaFin')).toBe(true);
      expect([inicioDespues.status, inicioDespues.body?.['codigo']], inicioDespues.texto).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect(ambasBien.status, ambasBien.texto).toBe(200);
    });

    it.each([
      ['un campo fuera de las reglas', { usosMaximos: 0 }],
      ['el texto del código (campo de más)', { codigo: 'OTROTEXTO' }],
      ['un campo que no existe', { estado: 'VIGENTE' }],
      ['un porcentaje con decimales', { valor: '10.50' }],
    ])('%s responde 400 SOLICITUD_INVALIDA, sin escribir ni auditar', async (_nombre, cuerpo) => {
      const creado = descuentoDeCuerpo(await alta({ codigo: 'EDITABLE10' }));
      const antes = await instantanea();

      const respuesta = await editarDescuento(ctx, esc.cookies.admin, creado['id'] as string, cuerpo);

      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantanea()).toEqual(antes);
    });

    it('un plan que no es de la academia responde 409 PLANES_NO_ENCONTRADOS con detalles.planIds, sin escribir', async () => {
      const creado = descuentoDeCuerpo(await alta({ codigo: 'EDITABLE10' }));
      const antes = await instantanea();

      const respuesta = await editarDescuento(ctx, esc.cookies.admin, creado['id'] as string, {
        planIds: [esc.e.planB.id],
      });

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'PLANES_NO_ENCONTRADOS']);
      expect(detallesDe(respuesta)['planIds']).toEqual([esc.e.planB.id]);
      expect(await instantanea()).toEqual(antes);
    });

    it('usosMaximos menor que los usos actuales responde 409 USOS_MENORES_QUE_LOS_USADOS con detalles.usos, sin escribir; igual a los usos se acepta; una reserva vencida no es uso', async () => {
      const codigo = await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'USOS10', usosMaximos: 10 });
      const confirmado = await sembrarCobrable(esc.e);
      const finalizado = await sembrarCobrable(esc.e);
      const reservado = await sembrarCobrable(esc.e);
      const vencido = await sembrarCobrable(esc.e, { estado: 'PENDIENTE_PAGO_VENCIDA' });
      const cancelado = await sembrarCobrable(esc.e, { estado: 'CANCELADA' });
      await sembrarUsoDelCodigo(A(), confirmado.matriculaId, codigo, 'VIGENTE');
      await sembrarUsoDelCodigo(A(), finalizado.matriculaId, codigo, 'FINALIZADA');
      await aplicarEnMatricula(A(), reservado.matriculaId, codigo);
      await aplicarEnMatricula(A(), vencido.matriculaId, codigo);
      await aplicarEnMatricula(A(), cancelado.matriculaId, codigo);

      const pocos = await editarDescuento(ctx, esc.cookies.admin, codigo.id, { usosMaximos: 2 });
      const justos = await editarDescuento(ctx, esc.cookies.admin, codigo.id, { usosMaximos: 3 });

      expect(resumen(pocos), pocos.texto).toEqual([409, 'USOS_MENORES_QUE_LOS_USADOS']);
      expect(detallesDe(pocos)['usos'], 'VIGENTE, FINALIZADA y la reserva vigente; no la vencida ni la cancelada').toBe(
        3,
      );
      expect(justos.status, justos.texto).toBe(200);
      expect((await leerDescuento(A(), codigo.id))?.usos_maximos).toBe(3);
    });

    it('un 409 de usos menores no escribe ni audita', async () => {
      const codigo = await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'USOS10', usosMaximos: 10 });
      const cliente = await sembrarCobrable(esc.e);
      await sembrarUsoDelCodigo(A(), cliente.matriculaId, codigo, 'VIGENTE');
      const cliente2 = await sembrarCobrable(esc.e);
      await sembrarUsoDelCodigo(A(), cliente2.matriculaId, codigo, 'VIGENTE');
      const antes = await instantanea();

      await editarDescuento(ctx, esc.cookies.admin, codigo.id, { usosMaximos: 1, descripcion: 'No se debe guardar' });

      expect(await instantanea()).toEqual(antes);
    });

    it('lo editado vale solo para lo que se aplique después: la matrícula con el 10 % conserva su tipo y su valor aunque el código pase a 50 %, y la solicitud nueva usa el 50 %', async () => {
      const codigo = await sembrarDescuento(A(), esc.e.adminA.id, {
        codigo: 'VERANO10',
        tipo: 'PORCENTAJE',
        valor: '10',
      });
      const vieja = await sembrarCobrable(esc.e);
      const nueva = await sembrarCobrable(esc.e);
      expect((await aplicarEnRecepcion(ctx, esc.cookies.secretaria, vieja.solicitudId, 'VERANO10')).status).toBe(200);

      const edicion = await editarDescuento(ctx, esc.cookies.admin, codigo.id, { valor: '50' });
      const conLaNueva = await aplicarEnRecepcion(ctx, esc.cookies.secretaria, nueva.solicitudId, 'VERANO10');

      expect(edicion.status, edicion.texto).toBe(200);
      expect(await leerMatriculaConDescuento(A(), vieja.matriculaId)).toMatchObject({
        descuento_tipo: 'PORCENTAJE',
        descuento_valor: '10.00',
      });
      expect(await leerMatriculaConDescuento(A(), nueva.matriculaId)).toMatchObject({
        descuento_tipo: 'PORCENTAJE',
        descuento_valor: '50.00',
      });
      expect(conLaNueva.status, conLaNueva.texto).toBe(200);
      const seguimiento = vistaDeSeguimiento(await consultarSeguimiento(ctx, vieja.token));
      expect(seguimiento['monto'], 'la vieja sigue en S/ 38').toBe('38.00');
    });

    it('desactivar hace que el código responda NO_EXISTE desde la petición siguiente (igual que uno inexistente, byte a byte) y reactivarlo lo devuelve', async () => {
      const codigo = await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'VERANO10' });
      const funciona = await cotizarConCodigo(ctx, esc, 'VERANO10');

      const desactivar = await editarDescuento(ctx, esc.cookies.admin, codigo.id, { activo: false });
      const apagado = await cotizarConCodigo(ctx, esc, 'VERANO10');
      const inexistente = await cotizarConCodigo(ctx, esc, 'NOEXISTE99');
      const reactivar = await editarDescuento(ctx, esc.cookies.admin, codigo.id, { activo: true });
      const devuelto = await cotizarConCodigo(ctx, esc, 'VERANO10');

      expect(funciona.status, funciona.texto).toBe(200);
      expect(desactivar.status, desactivar.texto).toBe(200);
      expect(descuentoDeCuerpo(desactivar)).toMatchObject({ activo: false, estado: 'INACTIVO' });
      expect(resumenDeMotivo(apagado)).toEqual([409, 'DESCUENTO_NO_APLICABLE', 'NO_EXISTE']);
      expect(apagado.texto, 'un código desactivado responde igual que uno que no existe').toBe(inexistente.texto);
      expect(reactivar.status, reactivar.texto).toBe(200);
      expect(devuelto.status, devuelto.texto).toBe(200);
    });

    it('sin cambios (un PATCH vacío o con los mismos valores) responde 200 sin escribir ni auditar', async () => {
      const creado = descuentoDeCuerpo(await alta({ codigo: 'IGUAL10', descripcion: 'Igual', usosMaximos: 20 }));
      const id = creado['id'] as string;
      const antes = await instantanea();
      const filaAntes = await leerDescuento(A(), id);

      const vacio = await editarDescuento(ctx, esc.cookies.admin, id, {});
      const iguales = await editarDescuento(ctx, esc.cookies.admin, id, {
        descripcion: 'Igual',
        usosMaximos: 20,
        activo: true,
        valor: '10',
      });

      expect(vacio.status, vacio.texto).toBe(200);
      expect(iguales.status, iguales.texto).toBe(200);
      expect(descuentoDeCuerpo(iguales)).toMatchObject({ codigo: 'IGUAL10', usosMaximos: 20 });
      expect(await leerDescuento(A(), id), 'ni siquiera actualizado_en cambia').toEqual(filaAntes);
      expect(await instantanea()).toEqual(antes);
    });

    it('no hay DELETE: DELETE /api/descuentos/{id} no borra el código', async () => {
      const codigo = await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'VERANO10' });

      const respuesta = await ctx.http.enviar('DELETE', rutaDescuento(codigo.id), { cookie: esc.cookies.admin });

      expect(respuesta.status, respuesta.texto).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(await leerDescuento(A(), codigo.id)).toBeDefined();
    });
  });

  describe('criterio 10: auditoría de la gestión', () => {
    it('el alta escribe una sola DESCUENTO_CREADO (entidad descuento, el código, el administrador, la IP y todos los campos)', async () => {
      const respuesta = await alta({
        codigo: 'AUDIT10',
        descripcion: 'Con auditoría',
        tipo: 'MONTO_FIJO',
        valor: '12.50',
        fechaInicio: '2026-11-01',
        fechaFin: '2026-12-31',
        usosMaximos: 7,
        usosPorAlumno: 2,
        planIds: [esc.e.plan.id],
      });

      const creado = descuentoDeCuerpo(respuesta);
      const filas = await leerAuditoriaDeAcademia(A(), ACCION_DESCUENTO_CREADO);
      expect(filas).toHaveLength(1);
      const [fila] = filas;
      expect(fila).toMatchObject({
        accion: ACCION_DESCUENTO_CREADO,
        entidad: 'descuento',
        entidad_id: creado['id'],
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA.id,
        datos_antes: null,
      });
      expect(fila?.ip).toMatch(IP_RE);
      const despues = fila?.datos_despues as Objeto;
      expect(despues).toMatchObject({
        codigo: 'AUDIT10',
        descripcion: 'Con auditoría',
        tipo: 'MONTO_FIJO',
        fechaInicio: '2026-11-01',
        fechaFin: '2026-12-31',
        usosMaximos: 7,
        usosPorAlumno: 2,
        planIds: [esc.e.plan.id],
        activo: true,
      });
      expect(aCentimosDeTexto(despues['valor'])).toBe(1250n);
    });

    it('un PATCH con cambios escribe una DESCUENTO_ACTUALIZADO con datosAntes y datosDespues solo de los campos que cambiaron', async () => {
      const creado = descuentoDeCuerpo(
        await alta({ codigo: 'CAMBIO10', valor: '10', usosMaximos: 100, descripcion: 'Antes' }),
      );

      const respuesta = await editarDescuento(ctx, esc.cookies.admin, creado['id'] as string, {
        valor: '15',
        activo: false,
        descripcion: 'Antes',
        usosMaximos: 100,
      });

      expect(respuesta.status, respuesta.texto).toBe(200);
      const filas = await leerAuditoriaDeAcademia(A(), ACCION_DESCUENTO_ACTUALIZADO);
      expect(filas).toHaveLength(1);
      const [fila] = filas;
      expect(fila).toMatchObject({
        entidad: 'descuento',
        entidad_id: creado['id'],
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA.id,
      });
      expect(fila?.ip).toMatch(IP_RE);
      const antesDeLosCambios = fila?.datos_antes as Objeto;
      const despues = fila?.datos_despues as Objeto;
      expect(Object.keys(antesDeLosCambios).sort(), 'solo lo que cambió').toEqual(['activo', 'valor']);
      expect(Object.keys(despues).sort()).toEqual(['activo', 'valor']);
      expect(antesDeLosCambios['activo']).toBe(true);
      expect(despues['activo']).toBe(false);
      expect(aCentimosDeTexto(antesDeLosCambios['valor'])).toBe(1000n);
      expect(aCentimosDeTexto(despues['valor'])).toBe(1500n);
    });

    it('cada PATCH con cambios escribe su propia entrada; uno sin cambios no escribe ninguna', async () => {
      const creado = descuentoDeCuerpo(await alta({ codigo: 'CAMBIO10' }));
      const id = creado['id'] as string;

      await editarDescuento(ctx, esc.cookies.admin, id, { activo: false });
      await editarDescuento(ctx, esc.cookies.admin, id, { activo: false });
      await editarDescuento(ctx, esc.cookies.admin, id, { activo: true });

      expect(await leerAuditoriaDeAcademia(A(), ACCION_DESCUENTO_ACTUALIZADO)).toHaveLength(2);
    });

    it('ningún rechazo audita: validación, duplicado, plan que falta, usos menores y código que no existe', async () => {
      const codigo = await sembrarDescuento(A(), esc.e.adminA.id, { codigo: 'UNICO10' });
      const cliente = await sembrarCobrable(esc.e);
      await sembrarUsoDelCodigo(A(), cliente.matriculaId, codigo, 'VIGENTE');
      const cliente2 = await sembrarCobrable(esc.e);
      await sembrarUsoDelCodigo(A(), cliente2.matriculaId, codigo, 'VIGENTE');

      await alta({ codigo: 'x' });
      await alta({ codigo: 'UNICO10' });
      await alta({ codigo: 'OTRO10', planIds: [esc.e.planB.id] });
      await editarDescuento(ctx, esc.cookies.admin, codigo.id, { usosMaximos: 1 });
      await editarDescuento(ctx, esc.cookies.admin, randomUUID(), { descripcion: 'x' });
      await editarDescuento(ctx, esc.cookies.admin, codigo.id, { valor: '10.5' });

      expect(await leerAuditoriaDeAcademia(A(), ACCION_DESCUENTO_CREADO)).toHaveLength(0);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_DESCUENTO_ACTUALIZADO)).toHaveLength(0);
    });

    it('la auditoría de un alta y de una edición de A no aparece en B', async () => {
      const creado = descuentoDeCuerpo(await alta({ codigo: 'SOLOENA10' }));
      await editarDescuento(ctx, esc.cookies.admin, creado['id'] as string, { activo: false });

      expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
    });
  });
});
