// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  conAbreEl,
  instantaneaDeAperturas,
  programarApertura,
  sembrarApertura,
} from '../../utilidades/aperturas-inscripcion';
import { fijarConfiguracion } from '../../utilidades/configuracion';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cargarContratosDe010d,
  type EscenarioMesSiguiente,
  mesesDe,
  pedirMeses,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import { codigoDe, conRetencion, retenerClases } from '../../utilidades/inscripciones';
import { contarAuditoria, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 16 (crítico, D-40, D-06, RNF-12): `GET /api/a/{nombreCorto}/inscripcion/meses` (criterio 1 de 010d) ofrece M+1 cuando el mes siguiente está abierto (`fechaInicio` el día 1 de M+1 e `inscripcionHasta` el último día de M, como hoy). `aperturaMesSiguiente` es el inicio de la inscripción de M+1 mientras no está abierto, y `null` cuando sí lo está. Con `RELOJ` fijo, N = 5, el proceso en `TZ=Asia/Tokyo` y la apertura de
// `2027-01` con `abre_el` `2026-12-10`: el 09/12/2026 a las 23:59:59.999 de Lima (`2026-12-10T04:59:59.999Z`) solo `2026-12` con apertura `2026-12-10`; el 10/12 a las 00:00:00.000 (`2026-12-10T05:00:00.000Z`) y el 31/12 a las 23:59:59.999 (`2027-01-01T04:59:59.999Z`) `2026-12` y `2027-01` con apertura `null`; el 01/01/2027 a las 00:00:00.000 (`2027-01-01T05:00:00.000Z`) solo `2027-01`
// con apertura `2027-01-27` (la ventana de enero), o `2027-01-15` si también está la apertura de `2027-02` con ese día. Sin ninguna apertura, todo es exactamente como en la 010d. Con `abre_el` `2026-12-29` y N = 5, M+1 se abre el 27/12 (la ventana manda). Una apertura de `2027-02` guardada en diciembre no abre nada en diciembre. Poner `abreEl: null` cierra M+1 desde la petición siguiente si la ventana no está
// abierta. Academia inexistente o suspendida, como el criterio 1 de 010d. No escribe, no bloquea y no audita.
// Lecturas elegidas: (1) las aperturas se siembran como dueño (el criterio 15 prueba el `PUT`), salvo las dos pruebas del final que usan el `PUT` del administrador; (2) «inicio de la inscripción de M+1» es el menor entre `abre_el` y el primer día de la ventana de M, también para `aperturaMesSiguiente`; (3) el 31/12 a las 23:59:59.999 `inscripcionHasta` de enero es `2026-12-31` (el último día de M, como en la 010d), y el
// 01/01/2027 el mes de enero tiene `fechaInicio` `2027-01-01` (hoy) e `inscripcionHasta` `2027-01-31`; (4) los casos se corren con el proceso en `TZ=Asia/Tokyo` y en UTC.

const ZONA_ORIGINAL = process.env['TZ'];
const APERTURA_ENERO = ['2027-01', '2026-12-10'] as const;

interface CasoDeMeses {
  nombre: string;
  instante: Date;
  /** Las filas de `aperturas_inscripcion` de A (mes `AAAA-MM`, `abre_el`). */
  aperturas: readonly (readonly [string, string | null])[];
  /** `diasPrioridadRenovacion` de A (por defecto, 5). */
  dias?: number;
  hoy: string;
  meses: { mes: string; fechaInicio: string; inscripcionHasta: string }[];
  aperturaMesSiguiente: string | null;
}

const DIC = (fechaInicio: string, inscripcionHasta = '2026-12-31') => ({
  mes: '2026-12',
  fechaInicio,
  inscripcionHasta,
});
const ENE_ABIERTO = { mes: '2027-01', fechaInicio: '2027-01-01', inscripcionHasta: '2026-12-31' };

const CASOS: CasoDeMeses[] = [
  {
    nombre:
      'el 09/12 a las 23:59:59.999 de Lima (2026-12-10T04:59:59.999Z), un instante antes de la apertura: solo diciembre, apertura 2026-12-10',
    instante: new Date('2026-12-10T04:59:59.999Z'),
    aperturas: [APERTURA_ENERO],
    hoy: '2026-12-09',
    meses: [DIC('2026-12-09')],
    aperturaMesSiguiente: '2026-12-10',
  },
  {
    nombre:
      'el 10/12 a las 00:00:00.000 de Lima (2026-12-10T05:00:00.000Z), el instante de la apertura: diciembre y enero, sin apertura',
    instante: new Date('2026-12-10T05:00:00.000Z'),
    aperturas: [APERTURA_ENERO],
    hoy: '2026-12-10',
    meses: [DIC('2026-12-10'), ENE_ABIERTO],
    aperturaMesSiguiente: null,
  },
  {
    nombre: 'el 18/12 (ya abierta, fuera de la ventana): diciembre y enero, sin apertura',
    instante: enLima('2026-12-18', '10:00'),
    aperturas: [APERTURA_ENERO],
    hoy: '2026-12-18',
    meses: [DIC('2026-12-18'), ENE_ABIERTO],
    aperturaMesSiguiente: null,
  },
  {
    nombre: 'el 31/12 a las 23:59:59.999 de Lima (2027-01-01T04:59:59.999Z): todavía diciembre y enero',
    instante: new Date('2027-01-01T04:59:59.999Z'),
    aperturas: [APERTURA_ENERO],
    hoy: '2026-12-31',
    meses: [DIC('2026-12-31'), ENE_ABIERTO],
    aperturaMesSiguiente: null,
  },
  {
    nombre:
      'el 01/01/2027 a las 00:00:00.000 (2027-01-01T05:00:00.000Z): solo enero (ya es M), apertura 2027-01-27 (la ventana de enero)',
    instante: new Date('2027-01-01T05:00:00.000Z'),
    aperturas: [APERTURA_ENERO],
    hoy: '2027-01-01',
    meses: [{ mes: '2027-01', fechaInicio: '2027-01-01', inscripcionHasta: '2027-01-31' }],
    aperturaMesSiguiente: '2027-01-27',
  },
  {
    nombre: 'el 01/01/2027 con también la apertura de 2027-02 el 15/01: solo enero, apertura 2027-01-15',
    instante: new Date('2027-01-01T05:00:00.000Z'),
    aperturas: [APERTURA_ENERO, ['2027-02', '2027-01-15']],
    hoy: '2027-01-01',
    meses: [{ mes: '2027-01', fechaInicio: '2027-01-01', inscripcionHasta: '2027-01-31' }],
    aperturaMesSiguiente: '2027-01-15',
  },
  {
    nombre: 'el 14/01/2027 a las 23:59:59.999 con la apertura de febrero el 15/01: solo enero, apertura 2027-01-15',
    instante: enLima('2027-01-14', '23:59:59.999'),
    aperturas: [['2027-02', '2027-01-15']],
    hoy: '2027-01-14',
    meses: [{ mes: '2027-01', fechaInicio: '2027-01-14', inscripcionHasta: '2027-01-31' }],
    aperturaMesSiguiente: '2027-01-15',
  },
  {
    nombre:
      'el 15/01/2027 a las 00:00:00.000 con la apertura de febrero el 15/01: enero y febrero (cambio de mes y de año ya pasado), sin apertura',
    instante: enLima('2027-01-15', '00:00:00.000'),
    aperturas: [['2027-02', '2027-01-15']],
    hoy: '2027-01-15',
    meses: [
      { mes: '2027-01', fechaInicio: '2027-01-15', inscripcionHasta: '2027-01-31' },
      { mes: '2027-02', fechaInicio: '2027-02-01', inscripcionHasta: '2027-01-31' },
    ],
    aperturaMesSiguiente: null,
  },
  {
    nombre:
      'una apertura con abre_el 2026-12-29 (después de la ventana): el 26/12 a las 23:59:59.999 solo diciembre, apertura 2026-12-27 (la ventana manda)',
    instante: enLima('2026-12-26', '23:59:59.999'),
    aperturas: [['2027-01', '2026-12-29']],
    hoy: '2026-12-26',
    meses: [DIC('2026-12-26')],
    aperturaMesSiguiente: '2026-12-27',
  },
  {
    nombre:
      'una apertura con abre_el 2026-12-29: el 27/12 a las 00:00:00.000 M+1 se abre por la ventana (diciembre y enero), sin apertura',
    instante: enLima('2026-12-27', '00:00:00.000'),
    aperturas: [['2027-01', '2026-12-29']],
    hoy: '2026-12-27',
    meses: [DIC('2026-12-27'), ENE_ABIERTO],
    aperturaMesSiguiente: null,
  },
  {
    nombre:
      'una apertura de 2027-02 guardada en diciembre (abre_el 2027-01-15) no abre nada en diciembre: solo diciembre, apertura 2026-12-27',
    instante: enLima('2026-12-18', '10:00'),
    aperturas: [['2027-02', '2027-01-15']],
    hoy: '2026-12-18',
    meses: [DIC('2026-12-18')],
    aperturaMesSiguiente: '2026-12-27',
  },
  {
    nombre: 'una fila con abre_el nula (sin apertura) el 10/12: solo diciembre, apertura 2026-12-27',
    instante: enLima('2026-12-10', '10:00'),
    aperturas: [['2027-01', null]],
    hoy: '2026-12-10',
    meses: [DIC('2026-12-10')],
    aperturaMesSiguiente: '2026-12-27',
  },
  {
    nombre:
      'sin ninguna apertura, el 26/12 a las 23:59:59.999 (un día antes de la ventana): solo diciembre, apertura 2026-12-27 (como en la 010d)',
    instante: enLima('2026-12-26', '23:59:59.999'),
    aperturas: [],
    hoy: '2026-12-26',
    meses: [DIC('2026-12-26')],
    aperturaMesSiguiente: '2026-12-27',
  },
  {
    nombre:
      'sin ninguna apertura, el 27/12 a las 00:00:00.000 (primer día de la ventana): diciembre y enero, sin apertura (como en la 010d)',
    instante: enLima('2026-12-27', '00:00:00.000'),
    aperturas: [],
    hoy: '2026-12-27',
    meses: [DIC('2026-12-27'), ENE_ABIERTO],
    aperturaMesSiguiente: null,
  },
  {
    nombre:
      'N = 15 con abre_el 2026-12-20 (después de la ventana, que empieza el 17/12): el 16/12 a las 23:59:59.999 solo diciembre, apertura 2026-12-17',
    instante: enLima('2026-12-16', '23:59:59.999'),
    dias: 15,
    aperturas: [['2027-01', '2026-12-20']],
    hoy: '2026-12-16',
    meses: [DIC('2026-12-16')],
    aperturaMesSiguiente: '2026-12-17',
  },
  {
    nombre: 'N = 15 con abre_el 2026-12-20: el 17/12 a las 00:00:00.000 (primer día de la ventana) diciembre y enero',
    instante: enLima('2026-12-17', '00:00:00.000'),
    dias: 15,
    aperturas: [['2027-01', '2026-12-20']],
    hoy: '2026-12-17',
    meses: [DIC('2026-12-17'), ENE_ABIERTO],
    aperturaMesSiguiente: null,
  },
  {
    nombre:
      'N = 5 con abre_el 2026-12-10 en un mes de 31 días: el 10/12 la apertura gana a la ventana (que empieza el 27/12)',
    instante: enLima('2026-12-10', '12:00'),
    dias: 5,
    aperturas: [APERTURA_ENERO],
    hoy: '2026-12-10',
    meses: [DIC('2026-12-10'), ENE_ABIERTO],
    aperturaMesSiguiente: null,
  },
];

describe.each(['UTC', 'Asia/Tokyo'])(
  'los meses de inscripción con apertura (criterio 16) con el proceso en TZ=%s',
  (zona) => {
    let ctx: AppCarnet;
    let esc: EscenarioMesSiguiente;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDeMesSiguiente(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;

    describe('los bordes de la apertura', () => {
      it.each(CASOS)('criterio 16: $nombre', async (caso) => {
        if (caso.dias !== undefined) await fijarConfiguracion(A(), { diasPrioridadRenovacion: caso.dias });
        for (const [mes, abreEl] of caso.aperturas) await sembrarApertura(A(), mes, abreEl, esc.e.adminA.id);
        ctx.reloj.fijar(caso.instante);

        const respuesta = await pedirMeses(ctx);

        expect(mesesDe(respuesta)).toEqual({
          hoy: caso.hoy,
          meses: caso.meses,
          aperturaMesSiguiente: caso.aperturaMesSiguiente,
        });
        expect(respuesta.cacheControl).toBe('no-store');
      });

      it('criterio 16: la respuesta cumple `mesesInscripcionSchema` (estricto): mismas claves que en la 010d (hoy, meses y aperturaMesSiguiente)', async () => {
        const { mesesInscripcionSchema } = await cargarContratosDe010d();
        await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
        ctx.reloj.fijar(enLima('2026-12-10', '10:00'));

        const respuesta = await pedirMeses(ctx);

        expect(Object.keys(mesesDe(respuesta)).sort()).toEqual(['aperturaMesSiguiente', 'hoy', 'meses']);
        expect(mesesInscripcionSchema.safeParse(respuesta.body).success, respuesta.texto).toBe(true);
        expect(mesesDe(respuesta).meses.map((m) => m.mes)).toEqual(['2026-12', '2027-01']);
      });
    });

    describe('cambiar la apertura vale para la petición siguiente', () => {
      it('criterio 16: `PUT` con `abreEl: null` cierra enero desde la petición siguiente (la ventana todavía no está abierta) y un `PUT` con una fecha ya pasada lo vuelve a abrir', async () => {
        await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
        const cookies = en(ctx, esc, enLima('2026-12-12', '10:00'));

        const abierta = mesesDe(await pedirMeses(ctx));
        const quitada = await programarApertura(ctx, cookies.admin, '2027-01', conAbreEl(null));
        const cerrada = mesesDe(await pedirMeses(ctx));
        const puesta = await programarApertura(ctx, cookies.admin, '2027-01', conAbreEl('2026-12-11'));
        const reabierta = mesesDe(await pedirMeses(ctx));

        expect(abierta.meses.map((m) => m.mes)).toEqual(['2026-12', '2027-01']);
        expect(quitada.status, quitada.texto).toBe(200);
        expect(cerrada.meses.map((m) => m.mes)).toEqual(['2026-12']);
        expect(cerrada.aperturaMesSiguiente).toBe('2026-12-27');
        expect(puesta.status, puesta.texto).toBe(200);
        expect(reabierta.meses.map((m) => m.mes)).toEqual(['2026-12', '2027-01']);
        expect(reabierta.aperturaMesSiguiente).toBeNull();
      });

      it('criterio 16: quitar la apertura con la ventana abierta (27/12) no cierra enero: la ventana manda', async () => {
        await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
        const cookies = en(ctx, esc, enLima('2026-12-28', '10:00'));

        const quitada = await programarApertura(ctx, cookies.admin, '2027-01', conAbreEl(null));
        const despues = mesesDe(await pedirMeses(ctx));

        expect(quitada.status, quitada.texto).toBe(200);
        expect(despues.meses.map((m) => m.mes)).toEqual(['2026-12', '2027-01']);
        expect(despues.aperturaMesSiguiente).toBeNull();
      });
    });

    describe('la academia', () => {
      it('criterio 16: una academia que no existe responde 404 ACADEMIA_NO_ENCONTRADA y una suspendida, 403 ACADEMIA_SUSPENDIDA, las dos con Cache-Control: no-store', async () => {
        ctx.reloj.fijar(enLima('2026-12-10', '10:00'));
        await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');

        const noExiste = await pedirMeses(ctx, 'no-existe');
        const suspendida = await pedirMeses(ctx, 'academia-b');

        expect([noExiste.status, codigoDe(noExiste)], noExiste.texto).toEqual([404, 'ACADEMIA_NO_ENCONTRADA']);
        expect([suspendida.status, codigoDe(suspendida)], suspendida.texto).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect(noExiste.cacheControl).toBe('no-store');
        expect(suspendida.cacheControl).toBe('no-store');
      });
    });

    describe('no escribe, no bloquea y no audita', () => {
      it('criterio 16: la lectura con una apertura no cambia ninguna tabla (ni las aperturas), no deja auditoría y no envía correo', async () => {
        await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
        ctx.reloj.fijar(enLima('2026-12-10', '10:00'));
        const antes = {
          a: await instantaneaDeLaAcademia(A()),
          b: await instantaneaDeLaAcademia(esc.e.B.id),
          aperturas: await instantaneaDeAperturas([A(), esc.e.B.id]),
        };
        const auditoria = await contarAuditoria(A());

        const respuesta = await pedirMeses(ctx);

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect({
          a: await instantaneaDeLaAcademia(A()),
          b: await instantaneaDeLaAcademia(esc.e.B.id),
          aperturas: await instantaneaDeAperturas([A(), esc.e.B.id]),
        }).toEqual(antes);
        expect(await contarAuditoria(A())).toBe(auditoria);
        expect(ctx.correo.mensajes).toEqual([]);
      });

      it('criterio 16: no bloquea: con las clases retenidas por otra transacción, la lectura responde 200 sin esperar', async () => {
        await sembrarApertura(A(), '2027-01', '2026-12-10', esc.e.adminA.id);
        ctx.reloj.fijar(enLima('2026-12-10', '10:00'));

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerClases([esc.c.id, esc.e.lunes.id], A()),
          enviar: [() => pedirMeses(ctx)],
          liberar: 'ROLLBACK',
        });

        expect(todasEsperaron, 'la lectura de los meses no debe esperar ningún bloqueo de las clases').toBe(false);
        expect(resultados[0]?.status, resultados[0]?.texto).toBe(200);
        expect(mesesDe(resultados[0] as NonNullable<(typeof resultados)[0]>).meses.map((m) => m.mes)).toEqual([
          '2026-12',
          '2027-01',
        ]);
      });
    });
  },
);
