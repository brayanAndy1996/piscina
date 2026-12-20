// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACCION_APERTURA,
  aperturaDe,
  aperturasDe,
  cargarContratosDe031b,
  conAbreEl,
  instantaneaDeAperturas,
  leerAperturas,
  pedirAperturas,
  programarApertura,
  sembrarApertura,
} from '../../utilidades/aperturas-inscripcion';
import { fijarConfiguracion } from '../../utilidades/configuracion';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  type EscenarioMesSiguiente,
  mesesDe,
  pedirMeses,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { camposConError, codigoDe, detallesDe } from '../../utilidades/inscripciones';
import { contarAuditoria } from '../../utilidades/usuarios';
import { T18_DIC } from '../../utilidades/vigencia-clases';

// Criterio 15 (crítico, D-40, RN-22): `GET /api/inscripciones/aperturas` responde 200 `aperturasInscripcionSchema` (estricto): `hoy` y `meses`, con M+1 y M+2 en orden. Cada uno trae `mes`, `abreEl` (o `null`), `ventanaDesde` (el primer día de la ventana del mes anterior, con el `diasPrioridadRenovacion` de hoy), `inscripcionDesde` (el inicio de la inscripción de ese
// mes) y `abierta` (solo M+1 puede estar abierta). `PUT /api/inscripciones/aperturas/{mes}` con `{ abreEl }` (`fechaSchema` o `null`, estricto): `{mes}` que no es `AAAA-MM`: 400; un mes que no es M+1 ni M+2: 409 `MES_NO_PERMITIDO` con `detalles.mesesPermitidos`; un `abreEl` que no es un día del mes anterior a `{mes}`: 400 `SOLICITUD_INVALIDA` en `abreEl`. Si no, crea o actualiza la fila (`abre_el`,
// `actualizado_por`, `actualizado_en`) y audita `APERTURA_INSCRIPCION_ACTUALIZADA` (entidad `apertura_inscripcion`, actor `USUARIO`, `datosAntes: { mes, abreEl }`, `datosDespues: { mes, abreEl }`); el mismo valor responde 200 sin escribir ni auditar; responde 200 con el `GET`. Un `abreEl` de un día ya pasado del mes en curso se acepta: M+1 queda abierto desde ya. Dos `PUT` a la
// vez sobre el mismo mes, sin fila previa: los dos responden 200, nunca 500, y quedan una fila y dos auditorías encadenadas. Con `RELOJ` fijo el 18/12/2026: `PUT /2027-01` con `2026-12-20` responde 200; con `2026-11-30` o `2027-01-05`, 400; `PUT /2027-02` con `2027-01-15`, 200; `PUT /2026-12` o `/2027-03`, 409.
// Lecturas elegidas: (1) la ventana de un mes es la de la 010: los últimos `diasPrioridadRenovacion` días del mes anterior (con N = 5, del 27/12 al 31/12; del 27/01 al 31/01; del 24/02 al 28/02); (2) `inscripcionDesde` es el menor entre `abreEl` y `ventanaDesde` (la definición «Inicio de la inscripción de M+1» de la spec; para M+2 también); `abierta` es `hoy >= inscripcionDesde` y solo M+1 puede ser `true`; (3) de la
// auditoría se comprueba la acción, la entidad, el actor, el actor tipo y los dos objetos (`mes` como `AAAA-MM` y `abreEl` como `AAAA-MM-DD` o `null`), no el `entidad_id`; (4) el cambio de mes se prueba en el borde de Lima (31/12 a las 23:59:59.999 y 01/01 a las 00:00:00.000) con el proceso en `TZ=Asia/Tokyo`; (5) el cuerpo inválido por forma (sin `abreEl`, con claves de más, de otro
// tipo) responde 400 `SOLICITUD_INVALIDA`, y no se fija el orden entre ese 400 y el 409 de un mes no permitido; (6) el `PUT` de una fila sin cambios (el mismo valor) no deja auditoría ni cambia la fila.

const ZONA_ORIGINAL = process.env['TZ'];
const CLAVES_DE_LA_RESPUESTA = ['hoy', 'meses'];
const CLAVES_DEL_MES = ['abierta', 'abreEl', 'inscripcionDesde', 'mes', 'ventanaDesde'];

describe('GET y PUT de las aperturas de inscripción (criterio 15) con el proceso en TZ=Asia/Tokyo', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    cookies = en(ctx, esc, T18_DIC);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const B = () => esc.e.B.id;
  const leer = async (cookie = cookies.admin) => aperturasDe(await pedirAperturas(ctx, cookie));
  const poner = (mes: string, abreEl: string | null, cookie = cookies.admin) =>
    programarApertura(ctx, cookie, mes, conAbreEl(abreEl));
  const auditoria = () => leerAuditoriaDeAcademia(A(), ACCION_APERTURA);

  describe('GET', () => {
    it('criterio 15: sin aperturas y con N = 5, el 18/12/2026 trae enero y febrero con su ventana y sin abrir', async () => {
      const cuerpo = await leer();

      expect(cuerpo).toEqual({
        hoy: '2026-12-18',
        meses: [
          { mes: '2027-01', abreEl: null, ventanaDesde: '2026-12-27', inscripcionDesde: '2026-12-27', abierta: false },
          { mes: '2027-02', abreEl: null, ventanaDesde: '2027-01-27', inscripcionDesde: '2027-01-27', abierta: false },
        ],
      });
    });

    it('criterio 15: la respuesta cumple `aperturasInscripcionSchema` (estricto) y sus claves son exactamente hoy y meses, y las de cada mes', async () => {
      const { aperturasInscripcionSchema } = await cargarContratosDe031b();
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);

      const respuesta = await pedirAperturas(ctx, cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(aperturasInscripcionSchema.safeParse(respuesta.body).success, respuesta.texto).toBe(true);
      expect(Object.keys(aperturasDe(respuesta)).sort()).toEqual(CLAVES_DE_LA_RESPUESTA);
      for (const mes of aperturasDe(respuesta).meses) expect(Object.keys(mes).sort()).toEqual(CLAVES_DEL_MES);
    });

    it('criterio 15: con diasPrioridadRenovacion = 10 la ventana de enero empieza el 22/12 y la de febrero, el 22/01', async () => {
      await fijarConfiguracion(A(), { diasPrioridadRenovacion: 10 });

      const { meses } = await leer();

      expect(meses.map((m) => [m.mes, m.ventanaDesde, m.inscripcionDesde, m.abierta])).toEqual([
        ['2027-01', '2026-12-22', '2026-12-22', false],
        ['2027-02', '2027-01-22', '2027-01-22', false],
      ]);
    });

    it('criterio 15: una apertura de enero del 10/12 (ya pasada) se ve abierta, con inscripcionDesde igual a abreEl; febrero sigue sin abrir', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);

      const { meses } = await leer();

      expect(meses[0]).toEqual({
        mes: '2027-01',
        abreEl: '2026-12-10',
        ventanaDesde: '2026-12-27',
        inscripcionDesde: '2026-12-10',
        abierta: true,
      });
      expect(meses[1]).toMatchObject({ mes: '2027-02', abreEl: null, abierta: false });
    });

    it('criterio 15: una apertura futura (el 20/12) no está abierta todavía; una del día de hoy (18/12) sí', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-20', esc.e.adminA.id);
      const futura = (await leer()).meses[0];
      await sembrarApertura(A(), '2027-01', '2026-12-18', esc.e.adminA.id);
      const deHoy = (await leer()).meses[0];

      expect(futura).toMatchObject({ abreEl: '2026-12-20', inscripcionDesde: '2026-12-20', abierta: false });
      expect(deHoy).toMatchObject({ abreEl: '2026-12-18', inscripcionDesde: '2026-12-18', abierta: true });
    });

    it('criterio 15: una apertura posterior al inicio de la ventana (29/12) no atrasa nada: inscripcionDesde es el 27/12 (la ventana manda)', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-29', esc.e.adminA.id);

      const { meses } = await leer();

      expect(meses[0]).toEqual({
        mes: '2027-01',
        abreEl: '2026-12-29',
        ventanaDesde: '2026-12-27',
        inscripcionDesde: '2026-12-27',
        abierta: false,
      });
    });

    it('criterio 15: la apertura de febrero del 15/01 trae inscripcionDesde 2027-01-15 y nunca queda abierta el 18/12 (solo M+1 puede estarlo)', async () => {
      await sembrarApertura(A(), '2027-02', '2027-01-15', esc.e.adminA.id);

      const { meses } = await leer();

      expect(meses[1]).toEqual({
        mes: '2027-02',
        abreEl: '2027-01-15',
        ventanaDesde: '2027-01-27',
        inscripcionDesde: '2027-01-15',
        abierta: false,
      });
      expect(meses[0]).toMatchObject({ mes: '2027-01', abierta: false });
    });

    it('criterio 15: una fila con abre_el nula se ve como sin apertura', async () => {
      await sembrarApertura(A(), '2027-01', null, esc.e.adminA.id);

      const { meses } = await leer();

      expect(meses[0]).toMatchObject({ mes: '2027-01', abreEl: null, inscripcionDesde: '2026-12-27', abierta: false });
    });

    it('criterio 15: el 01/01/2027 a las 00:00:00.000 de Lima (ya M es enero) trae febrero y marzo; el 31/12 a las 23:59:59.999, enero y febrero', async () => {
      const el31 = en(ctx, esc, enLima('2026-12-31', '23:59:59.999'));
      const antes = await leer(el31.admin);
      const despuesDeLaCookie = en(ctx, esc, enLima('2027-01-01', '00:00:00.000'));
      const despues = await leer(despuesDeLaCookie.admin);

      expect([antes.hoy, antes.meses.map((m) => m.mes)]).toEqual(['2026-12-31', ['2027-01', '2027-02']]);
      expect(despues.hoy).toBe('2027-01-01');
      expect(despues.meses.map((m) => [m.mes, m.ventanaDesde])).toEqual([
        ['2027-02', '2027-01-27'],
        ['2027-03', '2027-02-24'],
      ]);
    });
  });

  describe('PUT', () => {
    it('criterio 15 (ejemplo): `PUT /2027-01` con 2026-12-20 responde 200 con lo mismo que el GET y crea la fila de A', async () => {
      const respuesta = await poner('2027-01', '2026-12-20');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(aperturasDe(respuesta)).toEqual(await leer());
      expect(aperturasDe(respuesta).meses[0]).toMatchObject({ mes: '2027-01', abreEl: '2026-12-20', abierta: false });
      const fila = await aperturaDe(A(), '2027-01');
      expect(fila).toMatchObject({ anio: 2027, mes: 1, abre_el: '2026-12-20', actualizado_por: esc.e.adminA.id });
      expect(await leerAperturas(B())).toEqual([]);
    });

    it('criterio 15: audita APERTURA_INSCRIPCION_ACTUALIZADA (entidad apertura_inscripcion, actor USUARIO) con datosAntes y datosDespues { mes, abreEl }', async () => {
      await poner('2027-01', '2026-12-20');

      const filas = await auditoria();

      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        accion: ACCION_APERTURA,
        entidad: 'apertura_inscripcion',
        actor_tipo: 'USUARIO',
        actor_id: esc.e.adminA.id,
        datos_antes: { mes: '2027-01', abreEl: null },
        datos_despues: { mes: '2027-01', abreEl: '2026-12-20' },
      });
      expect(await leerAuditoriaDeAcademia(B(), ACCION_APERTURA)).toEqual([]);
    });

    it('criterio 15 (ejemplo): `PUT /2027-02` con 2027-01-15 responde 200 y deja la fila de febrero', async () => {
      const respuesta = await poner('2027-02', '2027-01-15');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(aperturasDe(respuesta).meses[1]).toMatchObject({ mes: '2027-02', abreEl: '2027-01-15' });
      expect(await aperturaDe(A(), '2027-02')).toMatchObject({ abre_el: '2027-01-15' });
    });

    it('criterio 15: cambiar la fecha actualiza la misma fila (una sola) y audita el cambio con el valor anterior', async () => {
      await poner('2027-01', '2026-12-20');

      const respuesta = await poner('2027-01', '2026-12-22', cookies.admin2);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const filas = await leerAperturas(A());
      expect(filas.map((f) => [f.mes, f.abre_el, f.actualizado_por])).toEqual([[1, '2026-12-22', esc.e.adminA2.id]]);
      const auditorias = await auditoria();
      expect(auditorias.map((f) => [f.datos_antes, f.datos_despues])).toEqual([
        [
          { mes: '2027-01', abreEl: null },
          { mes: '2027-01', abreEl: '2026-12-20' },
        ],
        [
          { mes: '2027-01', abreEl: '2026-12-20' },
          { mes: '2027-01', abreEl: '2026-12-22' },
        ],
      ]);
    });

    it('criterio 15: `abreEl: null` quita la apertura (la fila sigue con abre_el nula), audita el cambio y el GET la ve sin abrir', async () => {
      await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);

      const respuesta = await poner('2027-01', null);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(aperturasDe(respuesta).meses[0]).toMatchObject({
        abreEl: null,
        abierta: false,
        inscripcionDesde: '2026-12-27',
      });
      expect((await leerAperturas(A())).map((f) => f.abre_el)).toEqual([null]);
      expect((await auditoria()).map((f) => [f.datos_antes, f.datos_despues])).toEqual([
        [
          { mes: '2027-01', abreEl: '2026-12-10' },
          { mes: '2027-01', abreEl: null },
        ],
      ]);
    });

    it('criterio 15: el mismo valor responde 200 sin escribir ni auditar (la fila y la auditoría quedan igual)', async () => {
      await poner('2027-01', '2026-12-20');
      const antes = await instantaneaDeAperturas([A(), B()]);
      const auditorias = await contarAuditoria(A());

      const repetida = await poner('2027-01', '2026-12-20');

      expect(repetida.status, repetida.texto).toBe(200);
      expect(aperturasDe(repetida).meses[0]).toMatchObject({ abreEl: '2026-12-20' });
      expect(await instantaneaDeAperturas([A(), B()])).toBe(antes);
      expect(await contarAuditoria(A())).toBe(auditorias);
    });

    it('criterio 15: un abreEl de un día ya pasado del mes en curso (el 01/12) se acepta y enero queda abierto desde ya (también en los meses de inscripción públicos)', async () => {
      const respuesta = await poner('2027-01', '2026-12-01');

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(aperturasDe(respuesta).meses[0]).toMatchObject({
        abreEl: '2026-12-01',
        abierta: true,
        inscripcionDesde: '2026-12-01',
      });
      expect(mesesDe(await pedirMeses(ctx)).meses.map((m) => m.mes)).toEqual(['2026-12', '2027-01']);
    });

    it.each([
      ['el primer día del mes anterior', '2026-12-01'],
      ['el último día del mes anterior', '2026-12-31'],
    ])('criterio 15: %s se acepta', async (_nombre, abreEl) => {
      const respuesta = await poner('2027-01', abreEl);

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it.each([
      ['2026-11-30 (dos meses antes)', '2026-11-30'],
      ['2027-01-05 (el mismo mes)', '2027-01-05'],
      ['2027-01-01 (el primer día del mismo mes)', '2027-01-01'],
      ['2027-02-01 (el mes siguiente)', '2027-02-01'],
      ['2025-12-15 (el mes anterior de otro año)', '2025-12-15'],
      ['2026-12 (un mes, no un día)', '2026-12'],
      ['2026-12-32 (un día que no existe)', '2026-12-32'],
      ['20/12/2026 (otro formato)', '20/12/2026'],
      ['un texto vacío', ''],
    ])(
      'criterio 15: `PUT /2027-01` con abreEl %s responde 400 SOLICITUD_INVALIDA en abreEl y no escribe ni audita',
      async (_nombre, abreEl) => {
        const antes = await instantaneaDeAperturas([A(), B()]);
        const auditorias = await contarAuditoria(A());

        const respuesta = await poner('2027-01', abreEl);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(camposConError(respuesta)).toContain('abreEl');
        expect(await instantaneaDeAperturas([A(), B()])).toBe(antes);
        expect(await contarAuditoria(A())).toBe(auditorias);
      },
    );

    it.each([
      ['sin abreEl', {}],
      ['con abreEl de otro tipo (un número)', { abreEl: 20261220 }],
      ['con claves de más', { abreEl: '2026-12-20', mesNuevo: '2027-02' }],
      ['con otro nombre de campo', { abre_el: '2026-12-20' }],
    ])('criterio 15: el cuerpo %s responde 400 SOLICITUD_INVALIDA y no escribe', async (_nombre, cuerpo) => {
      const antes = await instantaneaDeAperturas([A(), B()]);

      const respuesta = await programarApertura(ctx, cookies.admin, '2027-01', cuerpo);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantaneaDeAperturas([A(), B()])).toBe(antes);
    });

    it.each(['2027-1', '202701', 'enero', '2027-13', '2027-00', '2027-01-01', '2027_01'])(
      'criterio 15: la dirección con {mes} = %s (no es AAAA-MM) responde 400 y no escribe',
      async (mes) => {
        const antes = await instantaneaDeAperturas([A(), B()]);

        const respuesta = await programarApertura(ctx, cookies.admin, mes, conAbreEl('2026-12-20'));

        expect(respuesta.status, respuesta.texto).toBe(400);
        expect(await instantaneaDeAperturas([A(), B()])).toBe(antes);
      },
    );

    it.each([
      ['2026-12 (el mes en curso)', '2026-12', '2026-11-15'],
      ['2027-03 (M+3)', '2027-03', '2027-02-10'],
      ['2026-11 (un mes pasado)', '2026-11', '2026-10-10'],
      ['2028-01 (otro año)', '2028-01', '2027-12-10'],
    ])(
      'criterio 15: `PUT` de %s responde 409 MES_NO_PERMITIDO con mesesPermitidos [2027-01, 2027-02] y no escribe ni audita',
      async (_nombre, mes, abreEl) => {
        const antes = await instantaneaDeAperturas([A(), B()]);
        const auditorias = await contarAuditoria(A());

        const respuesta = await poner(mes, abreEl);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'MES_NO_PERMITIDO']);
        expect(detallesDe(respuesta)['mesesPermitidos']).toEqual(['2027-01', '2027-02']);
        expect(await instantaneaDeAperturas([A(), B()])).toBe(antes);
        expect(await contarAuditoria(A())).toBe(auditorias);
      },
    );

    it('criterio 15 (borde de Lima): el 31/12 a las 23:59:59.999 enero todavía es M+1 (200) y el 01/01 a las 00:00:00.000 ya es M: 409 MES_NO_PERMITIDO con [2027-02, 2027-03]', async () => {
      const el31 = en(ctx, esc, enLima('2026-12-31', '23:59:59.999'));
      const antes = await poner('2027-01', '2026-12-31', el31.admin);
      const el1 = en(ctx, esc, enLima('2027-01-01', '00:00:00.000'));

      const despues = await poner('2027-01', '2026-12-31', el1.admin);
      const febrero = await poner('2027-02', '2027-01-20', el1.admin);

      expect(antes.status, antes.texto).toBe(200);
      expect([despues.status, codigoDe(despues)], despues.texto).toEqual([409, 'MES_NO_PERMITIDO']);
      expect(detallesDe(despues)['mesesPermitidos']).toEqual(['2027-02', '2027-03']);
      expect(febrero.status, febrero.texto).toBe(200);
    });
  });

  describe('dos PUT a la vez sobre el mismo mes, sin fila previa', () => {
    it.each([1, 2, 3])(
      'criterio 15 (ronda %i): los dos responden 200 (nunca 500), queda una fila y dos auditorías encadenadas',
      async () => {
        const [uno, otro] = await Promise.all([
          poner('2027-01', '2026-12-20', cookies.admin),
          poner('2027-01', '2026-12-22', cookies.admin2),
        ]);

        for (const respuesta of [uno, otro]) {
          expect(respuesta.status, respuesta.texto).toBe(200);
          expect(respuesta.texto).not.toMatch(/40P01|deadlock|interbloqueo|23505/i);
        }
        const filas = await leerAperturas(A());
        expect(filas).toHaveLength(1);
        const auditorias = await auditoria();
        expect(auditorias).toHaveLength(2);
        const pares = auditorias.map((f) => ({
          antes: (f.datos_antes as { abreEl: string | null }).abreEl,
          despues: (f.datos_despues as { abreEl: string | null }).abreEl,
        }));
        // La primera parte de nada (null) y la segunda parte de lo que dejó la primera: una cadena.
        expect(pares[0]?.antes).toBeNull();
        expect(pares[1]?.antes).toBe(pares[0]?.despues);
        expect(new Set([pares[0]?.despues, pares[1]?.despues])).toEqual(new Set(['2026-12-20', '2026-12-22']));
        expect(filas[0]?.abre_el).toBe(pares[1]?.despues);
      },
    );

    it('criterio 15: dos PUT a la vez con el mismo valor y sin fila previa responden 200 los dos y dejan una sola fila', async () => {
      const [uno, otro] = await Promise.all([
        poner('2027-01', '2026-12-20', cookies.admin),
        poner('2027-01', '2026-12-20', cookies.admin2),
      ]);

      expect([uno.status, otro.status], `${uno.texto} ${otro.texto}`).toEqual([200, 200]);
      expect(await leerAperturas(A())).toHaveLength(1);
      expect((await auditoria()).length).toBeLessThanOrEqual(2);
      expect((await auditoria()).length).toBeGreaterThanOrEqual(1);
    });
  });
});
