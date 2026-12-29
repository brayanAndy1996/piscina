// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { sembrarCobro, sembrarPagoPendiente } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { retenerConsultivoDeCierres } from '../../utilidades/escenario-cierres';
import { rutaAprobacion } from '../../utilidades/escenario-pagos-007b';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import {
  alas,
  anular,
  asistencias,
  codigo,
  crearClase,
  elDia,
  enLima,
  type Escenario035,
  faltas,
  leer,
  LUNES,
  LUNES_SIGUIENTE,
  manual,
  MARTES,
  prepararEscenario,
  rechazo,
  resultado,
  resumenDeFaltas,
  resumenDeValidas,
  sembrarAlumno,
  sinErrores,
  validas,
  vuelta,
  ZONAS,
} from './utilidades';

// Ronda 1 adversarial de la 035a (specs/035-asistencia-entrenadores/rondas.md).
// Criterio 18, «Un cambio vale desde que se hace», a) a e), y el caso límite «Clase reasignada mientras se dicta» (A-1 a A-4 y M-2).
// Criterio 11 (M-1): anular un reemplazo mientras se lee otro QR no da 500 ni `40P01`.

type Cuerpo = Record<string, unknown>;

interface SesionDelDia {
  clase: { id: string };
  titular: { id: string };
  estado: string;
  asistencia: { tipo: string; entrenador: { id: string } } | null;
}

const ZONA_ORIGINAL = process.env['TZ'];
const restaurarZona = (): void => {
  if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = ZONA_ORIGINAL;
};

/** El `PATCH` de una clase por el administrador, con el `RELOJ` en esa hora de Lima. */
async function cambiar(
  ctx: AppCarnet,
  esc: Escenario035,
  claseId: string,
  cuerpo: Cuerpo,
  hora: string,
  fecha = LUNES,
): Promise<void> {
  const cookie = alas(ctx, esc, hora, fecha).admin;
  const respuesta = await ctx.http.enviar('PATCH', `/api/clases/${claseId}`, { cookie, cuerpo });
  expect(respuesta.status, respuesta.texto).toBe(200);
}

async function desactivarE1(ctx: AppCarnet, esc: Escenario035, hora: string): Promise<void> {
  const cookie = alas(ctx, esc, hora).admin;
  const respuesta = await ctx.http.post(`/api/usuarios/${esc.e1.id}/desactivar`, {}, { cookie });
  expect(respuesta.status, respuesta.texto).toBe(200);
}

/** El reemplazo de `c1` por E2, registrado a mano el lunes a esa hora. */
async function cubrirC1(ctx: AppCarnet, esc: Escenario035, hora: string): Promise<void> {
  const cookie = alas(ctx, esc, hora).secretaria;
  resultado(
    await manual(ctx, cookie, { entrenadorId: esc.e2.id, claseId: esc.c1.id, reemplazo: true, motivo: 'Cubre' }),
  );
}

const tarea = (ctx: AppCarnet, hora: string, fecha = LUNES) => vuelta(ctx, enLima(fecha, hora));

async function sesionDe(ctx: AppCarnet, esc: Escenario035, claseId: string): Promise<SesionDelDia | undefined> {
  const respuesta = await elDia(ctx, alas(ctx, esc, '09:00', MARTES).secretaria, `?fecha=${LUNES}`);
  expect(respuesta.status, respuesta.texto).toBe(200);
  return (respuesta.body?.['sesiones'] as SesionDelDia[]).find((sesion) => sesion.clase.id === claseId);
}

/** Las faltas de una sola fecha, como texto `entrenador fecha hora`. */
const faltasDel = async (esc: Escenario035, fecha: string) =>
  (await resumenDeFaltas(esc)).filter((falta) => falta.includes(fecha));

describe('035a, ronda 1: un cambio vale desde que se hace (criterio 18)', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const soloC1 = (opciones: { conAlumnos?: boolean } = {}) => prepararEscenario(ctx, { horas: ['17:00'], ...opciones });

  /** Las clases con mensualidades `FINALIZADA`: tienen alumnos (P-4) y se pueden desactivar o acortar (004, DR-5). */
  async function conFinalizadas(horas: readonly string[]): Promise<Escenario035> {
    const esc = await prepararEscenario(ctx, { horas, conAlumnos: false });
    await sembrarAlumno(
      esc,
      Object.values(esc.clases).map((clase) => clase.id),
      { estado: 'FINALIZADA' },
    );
    return esc;
  }

  const sql = async (esc: Escenario035, consulta: string): Promise<void> => {
    await ejecutarComo('propietario', consulta, [esc.c1.id], { academiaId: esc.A.id });
  };
  const dejarInactiva = (esc: Escenario035) => sql(esc, 'UPDATE clases SET activo = false WHERE id = $1::uuid');
  const dejarVigenciaDeAbril = (esc: Escenario035) =>
    sql(esc, `UPDATE clases SET vigencia_inicio = DATE '2027-04-01' WHERE id = $1::uuid`);

  describe('c) y A-1: quien cubrió una clase no recibe su falta aunque pase a ser el titular', () => {
    it('reasignada a quien la cubre mientras se dicta: al hacer el cambio queda la falta del titular de antes', async () => {
      const esc = await soloC1();
      await cubrirC1(ctx, esc, '17:15');

      await cambiar(ctx, esc, esc.c1.id, { entrenadorId: esc.e2.id }, '17:30');

      expect(await resumenDeFaltas(esc), 'la falta se guarda al hacer el cambio').toEqual([`e1 ${LUNES} 17:00`]);
      await tarea(ctx, '18:05');
      expect(await resumenDeFaltas(esc), 'E2 no tiene falta').toEqual([`e1 ${LUNES} 17:00`]);
      const sesion = await sesionDe(ctx, esc, esc.c1.id);
      expect(sesion).toMatchObject({
        estado: 'REEMPLAZADA',
        titular: { id: esc.e1.id },
        asistencia: { tipo: 'REEMPLAZO', entrenador: { id: esc.e2.id } },
      });
    });

    it.each<[string, Cuerpo]>([
      ['desactivar la clase', { activo: false }],
      ['quitarle la vigencia del mes', { vigenciaFin: '2027-02' }],
    ])(
      '%s mientras se dicta y la cubre un reemplazo: se guarda la falta del titular, no la de quien cubre',
      async (_nombre, cuerpo) => {
        const esc = await conFinalizadas(['17:00']);
        await cubrirC1(ctx, esc, '17:15');

        await cambiar(ctx, esc, esc.c1.id, cuerpo, '17:30');

        expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
        await tarea(ctx, '18:05');
        expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
        expect(await resumenDeValidas(esc)).toEqual([`e2 ${LUNES} 17:00 REEMPLAZO -`]);
      },
    );
  });

  describe('d) con una asistencia válida, esa persona no tiene falta y el día la muestra REGISTRADA', () => {
    it('titular inactivo, E2 cubrió y después de terminar pasa a titular: sin falta de E2 y REGISTRADA', async () => {
      const esc = await soloC1();
      await desactivarE1(ctx, esc, '10:00');
      await cubrirC1(ctx, esc, '17:05');
      await tarea(ctx, '18:05');
      expect(await resumenDeFaltas(esc)).toEqual([]);

      await cambiar(ctx, esc, esc.c1.id, { entrenadorId: esc.e2.id }, '18:30');
      await tarea(ctx, '18:35');
      await tarea(ctx, '09:05', MARTES);

      expect(await resumenDeFaltas(esc)).toEqual([]);
      expect(await sesionDe(ctx, esc, esc.c1.id)).toMatchObject({
        estado: 'REGISTRADA',
        asistencia: { entrenador: { id: esc.e2.id } },
      });
    });

    it('quien la cubre pasa a titular antes de empezar: sin falta de nadie y REGISTRADA', async () => {
      const esc = await soloC1();
      await cubrirC1(ctx, esc, '16:40');

      await cambiar(ctx, esc, esc.c1.id, { entrenadorId: esc.e2.id }, '16:50');
      await tarea(ctx, '18:05');

      expect(await resumenDeFaltas(esc)).toEqual([]);
      expect(await sesionDe(ctx, esc, esc.c1.id)).toMatchObject({
        estado: 'REGISTRADA',
        asistencia: { entrenador: { id: esc.e2.id } },
      });
    });
  });

  describe('a) y A-2: reasignar la clase de un entrenador dado de baja no pone la falta de una sesión empezada', () => {
    it.each<[string, string, string]>([
      ['al día siguiente', '09:00', MARTES],
      ['el mismo día, ya terminada', '18:30', LUNES],
    ])('reasignada %s: ninguna falta', async (_nombre, hora, fecha) => {
      const esc = await soloC1();
      await desactivarE1(ctx, esc, '10:00');
      await tarea(ctx, '18:05');
      expect(await resumenDeFaltas(esc)).toEqual([]);

      await cambiar(ctx, esc, esc.c1.id, { entrenadorId: esc.e2.id }, hora, fecha);
      await tarea(ctx, '18:35');
      await tarea(ctx, '09:05', MARTES);

      expect(await resumenDeFaltas(esc)).toEqual([]);
    });

    it('control: reasignada antes de empezar, vale el nuevo, con su falta', async () => {
      const esc = await soloC1();
      await desactivarE1(ctx, esc, '10:00');

      await cambiar(ctx, esc, esc.c1.id, { entrenadorId: esc.e2.id }, '11:00');
      await tarea(ctx, '18:05');

      expect(await resumenDeFaltas(esc)).toEqual([`e2 ${LUNES} 17:00`]);
    });
  });

  describe('a) y A-3: activar una clase o adelantar su vigencia no pone falta por una sesión que no se dictaba', () => {
    const casos = [
      ['activar la clase', dejarInactiva, { activo: true }],
      ['adelantar su vigencia', dejarVigenciaDeAbril, { vigenciaInicio: '2027-03' }],
    ] as const;
    const momentos = [
      ['el mismo día, a mitad de la sesión', '17:30', LUNES],
      ['el mismo día, ya terminada', '18:30', LUNES],
      ['al día siguiente', '09:00', MARTES],
    ] as const;

    describe.each(casos)('%s', (_caso, preparar, cuerpo) => {
      it.each(momentos)('%s: sin falta', async (_momento, hora, fecha) => {
        const esc = await soloC1();
        await preparar(esc);

        await cambiar(ctx, esc, esc.c1.id, cuerpo, hora, fecha);
        await tarea(ctx, '18:35');
        await tarea(ctx, '09:05', MARTES);

        expect(await resumenDeFaltas(esc)).toEqual([]);
        expect(await asistencias(esc.A.id)).toEqual([]);
      });

      it('control: antes de empezar, hay falta del titular', async () => {
        const esc = await soloC1();
        await preparar(esc);

        await cambiar(ctx, esc, esc.c1.id, cuerpo, '16:00');
        await tarea(ctx, '18:05');

        expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
      });
    });
  });

  describe('a) en curso sin que nadie marque (caso límite «Clase reasignada mientras se dicta»)', () => {
    it('reasignada a las 17:30: ninguno de los dos tiene falta, ni ese día ni al siguiente', async () => {
      const esc = await soloC1();

      await cambiar(ctx, esc, esc.c1.id, { entrenadorId: esc.e2.id }, '17:30');
      await tarea(ctx, '18:00');
      await tarea(ctx, '18:05');
      await tarea(ctx, '09:05', MARTES);

      expect(await resumenDeFaltas(esc)).toEqual([]);
      expect(await asistencias(esc.A.id)).toEqual([]);
    });

    it('el nuevo puede marcarla a las 17:40, y nadie tiene falta', async () => {
      const esc = await soloC1();
      await cambiar(ctx, esc, esc.c1.id, { entrenadorId: esc.e2.id }, '17:30');

      const marcada = resultado(await leer(ctx, alas(ctx, esc, '17:40').secretaria, esc.qr.e2));
      await tarea(ctx, '18:05');

      expect(marcada.clase.id).toBe(esc.c1.id);
      expect(marcada.asistencia.tipo).toBe('TITULAR');
      expect(await resumenDeFaltas(esc)).toEqual([]);
    });

    describe.each(ZONAS)('en el borde del inicio, con el proceso en TZ=%s', (zona) => {
      it.each<[string, string[]]>([
        ['16:59:59.999', [`e2 ${LUNES} 17:00`]],
        ['17:00:00.000', []],
      ])('reasignada a las %s: faltas %j', async (hora, esperadas) => {
        process.env['TZ'] = zona;
        try {
          const esc = await soloC1();

          await cambiar(ctx, esc, esc.c1.id, { entrenadorId: esc.e2.id }, hora);
          await tarea(ctx, '18:05');

          expect(await resumenDeFaltas(esc)).toEqual(esperadas);
        } finally {
          restaurarZona();
        }
      });
    });

    it('tampoco guarda una seguida al nuevo en la sesión ya empezada', async () => {
      // E2 dicta su propia clase de 17:00 y marca; c2 (18:00, de E1, sin marcas) pasa a E2 mientras se dicta.
      const esc = await prepararEscenario(ctx, { horas: ['18:00'] });
      await crearClase(esc.A.id, esc.e2.id, '17:00', { nivel: 'INTERMEDIO' });
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e2));
      await tarea(ctx, '18:05');

      await cambiar(ctx, esc, esc.c2.id, { entrenadorId: esc.e2.id }, '18:30');
      await tarea(ctx, '19:05');

      expect(await resumenDeValidas(esc)).toEqual([`e2 ${LUNES} 17:00 TITULAR PUNTUAL`]);
      expect(await resumenDeFaltas(esc)).toEqual([]);
    });
  });

  describe('b) y A-4: una seguida en curso sigue siendo del titular y su bloque no se corta', () => {
    const LAS_TRES_DE_E1 = [
      `e1 ${LUNES} 17:00 TITULAR PUNTUAL`,
      `e1 ${LUNES} 18:00 TITULAR PUNTUAL`,
      `e1 ${LUNES} 19:00 TITULAR PUNTUAL`,
    ];
    /** E1 marca a las 17:05 con c1, c2 y c3 seguidas; a las 18:05 la tarea guarda c1. */
    async function marcadoYEnC2(): Promise<Escenario035> {
      const esc = await conFinalizadas(['17:00', '18:00', '19:00']);
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
      await tarea(ctx, '18:05');
      return esc;
    }
    const hastaElFinal = async () => {
      await tarea(ctx, '19:05');
      await tarea(ctx, '20:05');
    };

    it.each<[string, (esc: Escenario035) => Cuerpo]>([
      ['reasignar c2', (esc) => ({ entrenadorId: esc.e2.id })],
      ['desactivar c2', () => ({ activo: false })],
      ['quitar a c2 la vigencia del mes', () => ({ vigenciaFin: '2027-02' })],
    ])(
      '%s a las 18:30: su asistencia se guarda al hacer el cambio, E1 termina con c1, c2 y c3 y nadie tiene falta',
      async (_nombre, cuerpo) => {
        const esc = await marcadoYEnC2();

        await cambiar(ctx, esc, esc.c2.id, cuerpo(esc), '18:30');

        expect(await resumenDeValidas(esc), 'c2 se guarda al hacer el cambio').toEqual(LAS_TRES_DE_E1.slice(0, 2));
        await hastaElFinal();
        expect(await resumenDeValidas(esc)).toEqual(LAS_TRES_DE_E1);
        expect(await resumenDeFaltas(esc)).toEqual([]);
      },
    );

    it('reasignada c2, el nuevo recibe SIN_CLASE_AHORA', async () => {
      const esc = await marcadoYEnC2();
      await cambiar(ctx, esc, esc.c2.id, { entrenadorId: esc.e2.id }, '18:30');

      rechazo(await leer(ctx, alas(ctx, esc, '18:40').secretaria, esc.qr.e2), 'SIN_CLASE_AHORA');
    });

    it('desactivar a E1 a las 18:30: c2 sigue suya y c3 no le da falta', async () => {
      const esc = await marcadoYEnC2();

      await desactivarE1(ctx, esc, '18:30');

      expect(await resumenDeValidas(esc), 'c2 se guarda al desactivarlo').toEqual(LAS_TRES_DE_E1.slice(0, 2));
      await hastaElFinal();
      expect((await resumenDeValidas(esc)).slice(0, 2)).toEqual(LAS_TRES_DE_E1.slice(0, 2));
      expect(await resumenDeFaltas(esc)).toEqual([]);
    });
  });

  describe('la semana siguiente la clase cambiada vuelve a dar faltas normales', () => {
    it.each<[string, (esc: Escenario035) => Promise<void>, string]>([
      ['reasignada en curso', async (esc) => cambiar(ctx, esc, esc.c1.id, { entrenadorId: esc.e2.id }, '17:30'), 'e2'],
      [
        'reasignada al día siguiente, con el titular de baja',
        async (esc) => {
          await desactivarE1(ctx, esc, '10:00');
          await cambiar(ctx, esc, esc.c1.id, { entrenadorId: esc.e2.id }, '09:00', MARTES);
        },
        'e2',
      ],
      [
        'activada al día siguiente',
        async (esc) => {
          await dejarInactiva(esc);
          await cambiar(ctx, esc, esc.c1.id, { activo: true }, '09:00', MARTES);
        },
        'e1',
      ],
      [
        'con la vigencia adelantada ya terminada la sesión',
        async (esc) => {
          await dejarVigenciaDeAbril(esc);
          await cambiar(ctx, esc, esc.c1.id, { vigenciaInicio: '2027-03' }, '18:30');
        },
        'e1',
      ],
    ])('%s', async (_nombre, cambio, titular) => {
      const esc = await soloC1();
      await cambio(esc);

      await tarea(ctx, '18:05', LUNES_SIGUIENTE);

      expect(await faltasDel(esc, LUNES_SIGUIENTE)).toEqual([`${titular} ${LUNES_SIGUIENTE} 17:00`]);
    });

    it('c2 reasignada en curso: la semana siguiente la falta de c2 es del nuevo', async () => {
      const esc = await prepararEscenario(ctx);
      resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
      await cambiar(ctx, esc, esc.c2.id, { entrenadorId: esc.e2.id }, '18:30');

      await tarea(ctx, '20:05', LUNES_SIGUIENTE);

      expect(await faltasDel(esc, LUNES_SIGUIENTE)).toEqual([
        `e1 ${LUNES_SIGUIENTE} 17:00`,
        `e2 ${LUNES_SIGUIENTE} 18:00`,
        `e1 ${LUNES_SIGUIENTE} 19:00`,
      ]);
    });
  });

  describe('e) y M-2: los alumnos de la P-4 son los que había al empezar', () => {
    /** Una mensualidad de marzo en `RESERVADA` con su Yape en verificación y la caja de quien lo aprueba abierta. */
    async function conPagoPendiente(): Promise<{
      esc: Escenario035;
      aprobar: (h: string, f?: string) => Promise<void>;
    }> {
      const esc = await soloC1({ conAlumnos: false });
      const cobro = await sembrarCobro({
        academiaId: esc.A.id,
        planId: esc.planA.id,
        claseIds: [esc.c1.id],
        desde: { anio: 2027, mes: 3 },
        meses: 1,
        conSolicitud: false,
        estado: 'RESERVADA',
        estadoAlumno: 'ALUMNO_ACTIVO',
        clasesTotales: 12,
        creadoEn: enLima('2027-02-20', '10:00'),
      });
      const { pagoId } = await sembrarPagoPendiente(cobro);
      const aprobar = async (hora: string, fecha = LUNES) => {
        await crearCajaDePrueba(esc.A.id, esc.secretaria.id, { fecha, monto_inicial: '100.00' });
        const cookie = alas(ctx, esc, hora, fecha).secretaria;
        const respuesta = await ctx.http.post(rutaAprobacion(pagoId), {}, { cookie });
        expect(respuesta.status, respuesta.texto).toBe(200);
      };
      return { esc, aprobar };
    }

    it('pago confirmado al día siguiente: no trae una falta hacia atrás', async () => {
      const { esc, aprobar } = await conPagoPendiente();
      await tarea(ctx, '18:05');
      expect(await resumenDeFaltas(esc)).toEqual([]);

      await aprobar('09:00', MARTES);
      await tarea(ctx, '09:05', MARTES);

      expect(await resumenDeFaltas(esc)).toEqual([]);
    });

    it('pago confirmado con la clase ya empezada: sin falta, y la semana siguiente sí cuenta', async () => {
      const { esc, aprobar } = await conPagoPendiente();

      await aprobar('17:30');
      await tarea(ctx, '18:05');

      expect(await resumenDeFaltas(esc)).toEqual([]);
      await tarea(ctx, '18:05', LUNES_SIGUIENTE);
      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES_SIGUIENTE} 17:00`]);
    });

    it('control: confirmado antes de empezar, hay falta', async () => {
      const { esc, aprobar } = await conPagoPendiente();

      await aprobar('16:00');
      await tarea(ctx, '18:05');

      expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    });
  });
});

describe('035a, ronda 1: anular un reemplazo mientras se lee otro QR (criterio 11, M-1)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'warn', destinoRegistro: destino });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /**
   * El interbloqueo depende del orden de los id al bloquear `usuarios`: se repite la siembra hasta que quien lee (`admin`) tenga un id menor que E2.
   */
  async function sembrarConElOrdenDelInterbloqueo(): Promise<Escenario035> {
    for (;;) {
      const esc = await prepararEscenario(ctx);
      if (esc.admin.id < esc.e2.id) return esc;
    }
  }

  it.each(['primero la anulación', 'primero la lectura'])(
    '%s: sin 500 ni 40P01, se anula y no queda nada duplicado',
    async (orden) => {
      const esc = await sembrarConElOrdenDelInterbloqueo();
      // E1 marca con `admin`; E2 cubre c2 (registrado por la secretaria); a las 19:10 ya corrió la tarea.
      resultado(await leer(ctx, alas(ctx, esc, '17:05').admin, esc.qr.e1));
      const reemplazo = resultado(
        await manual(ctx, alas(ctx, esc, '18:10').secretaria, {
          entrenadorId: esc.e2.id,
          claseId: esc.c2.id,
          reemplazo: true,
          motivo: 'Por error',
        }),
      );
      await tarea(ctx, '19:10');
      const cookies = alas(ctx, esc, '19:10');
      lineas.length = 0;

      const anulacion = () => anular(ctx, cookies.secretaria, reemplazo.asistencia.id);
      const lectura = () => leer(ctx, cookies.admin, esc.qr.e2);
      const anulacionPrimero = orden === 'primero la anulación';
      const salida = await conRetencion<RespuestaApi>({
        academiaId: esc.A.id,
        retener: retenerConsultivoDeCierres(esc.A.id, 'EXCLUSIVO'),
        liberar: 'COMMIT',
        enOrden: true,
        enviar: anulacionPrimero ? [anulacion, lectura] : [lectura, anulacion],
      });
      const [anulada, leida] = (anulacionPrimero ? salida.resultados : [...salida.resultados].reverse()) as [
        RespuestaApi,
        RespuestaApi,
      ];

      expect(salida.todasEsperaron, 'las dos peticiones debían coincidir').toBe(true);
      sinErrores([anulada, leida]);
      expect(lineas.join('\n'), 'sin interbloqueo en el registro técnico').not.toMatch(/40P01|deadlock/i);
      expect(anulada.status, anulada.texto).toBe(200);
      // A las 19:10 E2 no tiene ninguna sesión suya que marcar.
      expect([leida.status, codigo(leida)]).toEqual([409, 'SIN_CLASE_AHORA']);
      const vivas = await validas(esc.A.id);
      expect(vivas.filter((fila) => fila.entrenador_id === esc.e2.id)).toEqual([]);
      expect(new Set(vivas.map((fila) => fila.clase_id)).size).toBe(vivas.length);
      expect((await faltas(esc.A.id)).filter((falta) => falta.entrenador_id === esc.e2.id)).toEqual([]);
    },
  );
});
