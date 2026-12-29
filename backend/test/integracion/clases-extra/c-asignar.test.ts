// spec: 045-clases-extra (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { instantaneaSinAgenda, instantaneaTotal, sembrarAgendada } from '../../utilidades/escenario-agenda';
import { desactivarClase } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { sembrarHabilitacion, sembrarMatriculaDeOrigen } from '../../utilidades/escenario-recuperables';
import { llenarClase } from '../../utilidades/inscripciones';
import { abrirRetenedor, conLimite, esperarEspera, observar } from '../../utilidades/planes-clases';
import {
  ABRIL,
  type AlumnoExtra,
  alumnoDeMarzo,
  cambiarExtras,
  codigoDe,
  detallesDe,
  enLima,
  type Escenario045,
  extrasApi,
  extrasDe,
  JUE1_ABR,
  JUE25,
  LUN22,
  LUN29,
  MAR23,
  MAR30,
  MARZO,
  mesDe,
  MIE24,
  MIE31,
  pedir,
  type Pedida,
  prepararEscenarioDe045,
  resumen,
  SAB20,
  SAB27,
  sembrarExtra,
  sesiones,
  sinLugar,
  verExtras,
  VIE26,
} from './utilidades';

// Criterio 5 (crítico, D-43 punto 15): el 22/03 a las 10:00, S asigna en un solo pedido las 7 que faltan: 201, F queda en 0; todo o nada; no toca la matrícula, pagos ni caja.
// Criterio 6 (crítico): 401 del actor → 404 del alumno → la clave → `ALUMNO_INACTIVO` → `MENSUALIDAD_NO_VIGENTE` → por cada clase, en orden de fecha y hora: 404 → `HORARIO_NO_PERMITIDO` (`PASADO`, `FUERA_DEL_MES`,
// `DIA_DE_LA_SEMANA`, `CLASE_INACTIVA`) → `NIVEL_DISTINTO` → `HORARIO_CERRADO` → `ALUMNO_CON_SESION_A_ESA_HORA` → `CLASES_EXTRA_DE_MAS` (`detalles.porAsignar`) → `SIN_CUPO` con todas las fechas y horas sin lugar. No se miran
// los días ni las horas del plan. Un rechazo no escribe ni audita.
// Criterio 7 (crítico, RNF-12): los bordes en Lima: la clase del 31/03 de 20:00 a 21:00 se asigna a las 19:59:59.999 y a las 20:00 es `PASADO`; abril es `FUERA_DEL_MES`; quien espera un bloqueo decide con la hora de después.

const AHORA = enLima(LUN22, '10:00');

describe('asignar clases extra (criterios 5 a 7)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const secretaria = (instante: Date = AHORA) => sesiones(ctx, esc, instante).secretaria;
  const asignar = (a: AlumnoExtra, pedidas: readonly Pedida[], instante: Date = AHORA) =>
    cambiarExtras(ctx, secretaria(instante), a.alumnoId, { asignar: pedidas });

  /** Las 7 del ejemplo de la spec: 23, 25, 27 y 30 a las 18:00; 24, 26 y 29 a las 19:00 (después de su clase). */
  const lasSiete = (): Pedida[] => [
    pedir(esc.e.martes.id, MAR23),
    pedir(esc.jueves18.id, JUE25),
    pedir(esc.sabado18.id, SAB27),
    pedir(esc.e.martes.id, MAR30),
    pedir(esc.miercoles19.id, MIE24),
    pedir(esc.viernes19.id, VIE26),
    pedir(esc.lunes19.id, LUN29),
  ];

  /** Un rechazo con su código (y motivo), que no escribe ni audita. */
  async function rechazo(
    llamada: () => ReturnType<typeof asignar>,
    estado: number,
    codigo: string,
    motivo?: string,
  ): Promise<Awaited<ReturnType<typeof asignar>>> {
    const antes = await instantaneaTotal(esc);
    const respuesta = await llamada();
    expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([estado, codigo]);
    if (motivo !== undefined) expect(detallesDe(respuesta)['motivo']).toBe(motivo);
    expect(await instantaneaTotal(esc), 'un rechazo no escribe ni audita').toBe(antes);
    return respuesta;
  }

  describe('varias a la vez (criterio 5)', () => {
    it('las 7 que faltan en un pedido: 201, F = 0, una fila AGENDADA con la matrícula de M por cada una; no toca matrículas, asistencias, pagos ni caja', async () => {
      const a = await alumnoDeMarzo(esc, { creadaEn: AHORA, fechaInicio: LUN22 });
      const antes = await instantaneaSinAgenda(esc);
      const pedidas = lasSiete();

      const respuesta = await asignar(a, pedidas);

      const cuerpo = extrasApi(respuesta, 201);
      expect([cuerpo.mes?.porAsignar, cuerpo.mes?.extras, cuerpo.mes?.enSuHorario]).toEqual([0, 7, 5]);
      expect(cuerpo.clasesExtra.map((x) => [x.fecha, x.horaInicio]).sort()).toEqual(
        [
          [MAR23, '18:00'],
          [MIE24, '19:00'],
          [JUE25, '18:00'],
          [VIE26, '19:00'],
          [SAB27, '18:00'],
          [LUN29, '19:00'],
          [MAR30, '18:00'],
        ].sort(),
      );
      const filas = await extrasDe(a);
      expect(filas).toHaveLength(7);
      for (const fila of filas) {
        expect(fila).toMatchObject({
          estado: 'AGENDADA',
          matricula_id: a.matriculaId,
          clase_recuperable_id: null,
          asistencia_id: null,
          agendada_por: esc.e.secretariaA.id,
        });
      }
      expect(filas.map((f) => f.clave_idempotencia).sort()).toEqual(pedidas.map((p) => p.claveIdempotencia).sort());
      expect(await instantaneaSinAgenda(esc)).toBe(antes);
      expect(mesDe(await verExtras(ctx, secretaria(), a.alumnoId)).porAsignar).toBe(0);
    });

    it('es todo o nada: con 6 que se pueden y una que ya pasó, no se escribe ninguna', async () => {
      const a = await alumnoDeMarzo(esc, { creadaEn: AHORA, fechaInicio: LUN22 });
      const pedidas = [...lasSiete().slice(0, 6), pedir(esc.c.id, SAB20)];

      await rechazo(() => asignar(a, pedidas), 409, 'HORARIO_NO_PERMITIDO', 'PASADO');
      expect(await extrasDe(a)).toEqual([]);
    });

    it('no mira los días ni las horas de su plan: un sábado a las 10:00 entra, y también una clase de hoy que aún no empieza', async () => {
      const a = await alumnoDeMarzo(esc, { creadaEn: AHORA, fechaInicio: LUN22 });

      const respuesta = await asignar(a, [pedir(esc.c.id, SAB27), pedir(esc.lunes19.id, LUN22)]);

      extrasApi(respuesta, 201);
      expect((await extrasDe(a)).map((f) => [f.fecha, f.clase_id])).toEqual([
        [LUN22, esc.lunes19.id],
        [SAB27, esc.c.id],
      ]);
    });
  });

  describe('reglas y orden (criterio 6)', () => {
    /** Un alumno con F = 7. */
    const conSiete = () => alumnoDeMarzo(esc, { creadaEn: AHORA, fechaInicio: LUN22 });
    const inactivar = (a: AlumnoExtra) => cambiarAlumno(a.academiaId, a.alumnoId, { estado: 'INACTIVO' });
    const finalizar = (a: AlumnoExtra) =>
      ejecutarComo(
        'propietario',
        `UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [a.academiaId, a.matriculaId],
        { academiaId: a.academiaId },
      );
    const cerrarEl25 = () => sembrarCierre(esc, { fecha: JUE25, horaInicio: '18:00', horaFin: '19:00' });
    async function recuperable(a: AlumnoExtra) {
      const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes: { anio: 2027, mes: 2 } });
      return sembrarHabilitacion(esc, {
        alumnoId: a.alumnoId,
        matriculaOrigenId: origenId,
        fechaLimite: '2027-03-31',
        autorizadoEn: enLima('2027-03-01', '10:00'),
      });
    }

    it('404: un alumno que no existe, y una clase que no existe', async () => {
      const a = await conSiete();

      await rechazo(
        () => cambiarExtras(ctx, secretaria(), randomUUID(), { asignar: [pedir(esc.jueves18.id, JUE25)] }),
        404,
        'NO_ENCONTRADO',
      );
      await rechazo(() => asignar(a, [pedir(randomUUID(), JUE25)]), 404, 'NO_ENCONTRADO');
    });

    it('ALUMNO_INACTIVO', async () => {
      const a = await conSiete();
      await inactivar(a);

      await rechazo(() => asignar(a, [pedir(esc.jueves18.id, JUE25)]), 409, 'ALUMNO_INACTIVO');
    });

    it('MENSUALIDAD_NO_VIGENTE: la matrícula de marzo ya no está VIGENTE', async () => {
      const a = await conSiete();
      await finalizar(a);

      await rechazo(() => asignar(a, [pedir(esc.jueves18.id, JUE25)]), 409, 'MENSUALIDAD_NO_VIGENTE');
    });

    it.each([
      ['un día anterior a hoy', () => pedir(esc.c.id, SAB20), 'PASADO'],
      ['el jueves 1 de abril, pedido en marzo', () => pedir(esc.jueves18.id, JUE1_ABR), 'FUERA_DEL_MES'],
      ['una fecha que no es del día de la clase', () => pedir(esc.jueves18.id, MAR23), 'DIA_DE_LA_SEMANA'],
    ])('HORARIO_NO_PERMITIDO: %s', async (_nombre, pedida, motivo) => {
      const a = await conSiete();

      await rechazo(() => asignar(a, [pedida()]), 409, 'HORARIO_NO_PERMITIDO', motivo);
    });

    it('HORARIO_NO_PERMITIDO PASADO: la clase de hoy que empieza justo ahora (lunes de las 17:00, a las 17:00)', async () => {
      const a = await conSiete();

      await rechazo(
        () => asignar(a, [pedir(esc.e.lunes17.id, LUN22)], enLima(LUN22, '17:00')),
        409,
        'HORARIO_NO_PERMITIDO',
        'PASADO',
      );
    });

    it('HORARIO_NO_PERMITIDO CLASE_INACTIVA', async () => {
      const a = await conSiete();
      await desactivarClase(A(), esc.jueves18.id);

      await rechazo(() => asignar(a, [pedir(esc.jueves18.id, JUE25)]), 409, 'HORARIO_NO_PERMITIDO', 'CLASE_INACTIVA');
    });

    it('NIVEL_DISTINTO: una clase de otro nivel (P-3)', async () => {
      const a = await conSiete();

      await rechazo(() => asignar(a, [pedir(esc.interJueves18.id, JUE25)]), 409, 'NIVEL_DISTINTO');
    });

    it('HORARIO_CERRADO: la hora está cerrada ese día', async () => {
      const a = await conSiete();
      await cerrarEl25();

      await rechazo(() => asignar(a, [pedir(esc.jueves18.id, JUE25)]), 409, 'HORARIO_CERRADO');
    });

    describe('ALUMNO_CON_SESION_A_ESA_HORA', () => {
      const CODIGO = 'ALUMNO_CON_SESION_A_ESA_HORA';

      it('su horario: la clase de los miércoles a las 18:00, pedida como extra', async () => {
        const a = await conSiete();

        await rechazo(() => asignar(a, [pedir(esc.e.miercoles.id, MIE24)]), 409, CODIGO);
      });

      it('una recuperación de cierre suya a esa hora', async () => {
        const a = await conSiete();
        const cierre = await sembrarCierre(esc, { fecha: MIE24, horaInicio: '18:00', horaFin: '19:00' });
        await sembrarRecuperacion(esc, {
          cierreId: cierre.id,
          claseId: esc.e.miercoles.id,
          fecha: SAB27,
          horaInicio: '10:00',
        });

        await rechazo(() => asignar(a, [pedir(esc.c.id, SAB27)]), 409, CODIGO);
      });

      it('una agendada de la 018 a esa hora', async () => {
        const a = await conSiete();
        const h = await recuperable(a);
        await sembrarAgendada(esc, {
          habilitacionId: h.id,
          alumnoId: a.alumnoId,
          claseId: esc.jueves18.id,
          fecha: JUE25,
        });

        await rechazo(() => asignar(a, [pedir(esc.jueves18.id, JUE25)]), 409, CODIGO);
      });

      it('otra extra que ya tiene a esa hora, y otra del mismo pedido', async () => {
        const a = await conSiete();
        await sembrarExtra(esc, a, esc.jueves18.id, JUE25);

        await rechazo(() => asignar(a, [pedir(esc.jueves18.id, JUE25)]), 409, CODIGO);
        await rechazo(() => asignar(a, [pedir(esc.c.id, SAB27), pedir(esc.c.id, SAB27)]), 409, CODIGO);
      });
    });

    it('CLASES_EXTRA_DE_MAS: con F = 7, pedir 8 responde detalles.porAsignar 7 y no escribe', async () => {
      const a = await conSiete();

      const respuesta = await rechazo(
        () => asignar(a, [...lasSiete(), pedir(esc.c.id, SAB27)]),
        409,
        'CLASES_EXTRA_DE_MAS',
      );

      expect(detallesDe(respuesta)['porAsignar']).toBe(7);
    });

    it('CLASES_EXTRA_DE_MAS: con F = 0 (ya completa el plan) una sola extra es de más', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 7 });

      const respuesta = await rechazo(() => asignar(a, [pedir(esc.c.id, SAB27)]), 409, 'CLASES_EXTRA_DE_MAS');

      expect(detallesDe(respuesta)['porAsignar']).toBe(0);
    });

    it('SIN_CUPO: informa todas las fechas y horas sin lugar y no escribe ninguna', async () => {
      const a = await conSiete();
      await llenarClase(A(), esc.jueves18.id, esc.e.plan.id, 20, { mes: MARZO, ahora: AHORA });
      await llenarClase(A(), esc.c.id, esc.e.plan.id, 20, { mes: MARZO, ahora: AHORA });

      const respuesta = await rechazo(
        () => asignar(a, [pedir(esc.c.id, SAB27), pedir(esc.e.martes.id, MAR23), pedir(esc.jueves18.id, JUE25)]),
        409,
        'SIN_CUPO',
      );

      expect(sinLugar(respuesta)).toEqual([
        { fecha: JUE25, horaInicio: '18:00' },
        { fecha: SAB27, horaInicio: '10:00' },
      ]);
    });

    describe('el orden', () => {
      it('ALUMNO_INACTIVO antes que MENSUALIDAD_NO_VIGENTE, y la mensualidad antes que la clase que no existe', async () => {
        const a = await conSiete();
        await finalizar(a);
        await rechazo(() => asignar(a, [pedir(randomUUID(), JUE25)]), 409, 'MENSUALIDAD_NO_VIGENTE');
        await inactivar(a);

        await rechazo(() => asignar(a, [pedir(randomUUID(), JUE25)]), 409, 'ALUMNO_INACTIVO');
      });

      it('decide la clase de la fecha y hora más temprana, sin importar el orden del pedido', async () => {
        const a = await conSiete();
        const temprana = () => pedir(esc.interLunes19.id, LUN29);
        const tardia = () => pedir(esc.jueves18.id, JUE1_ABR);

        await rechazo(() => asignar(a, [tardia(), temprana()]), 409, 'NIVEL_DISTINTO');
        await rechazo(() => asignar(a, [temprana(), tardia()]), 409, 'NIVEL_DISTINTO');
        await rechazo(
          () => asignar(a, [pedir(esc.interJueves18.id, JUE25), pedir(randomUUID(), MAR23)]),
          404,
          'NO_ENCONTRADO',
        );
      });

      it.each([
        ['PASADO antes que FUERA_DEL_MES (25 de febrero)', () => pedir(esc.jueves18.id, '2027-02-25'), 'PASADO'],
        [
          'FUERA_DEL_MES antes que DIA_DE_LA_SEMANA (el viernes 2 de abril con la clase de los jueves)',
          () => pedir(esc.jueves18.id, '2027-04-02'),
          'FUERA_DEL_MES',
        ],
        ['DIA_DE_LA_SEMANA antes que NIVEL_DISTINTO', () => pedir(esc.interJueves18.id, MIE24), 'DIA_DE_LA_SEMANA'],
      ])('%s', async (_nombre, pedida, motivo) => {
        const a = await conSiete();

        await rechazo(() => asignar(a, [pedida()]), 409, 'HORARIO_NO_PERMITIDO', motivo);
      });

      it('DIA_DE_LA_SEMANA antes que CLASE_INACTIVA', async () => {
        const a = await conSiete();
        await desactivarClase(A(), esc.jueves18.id);

        await rechazo(
          () => asignar(a, [pedir(esc.jueves18.id, MIE24)]),
          409,
          'HORARIO_NO_PERMITIDO',
          'DIA_DE_LA_SEMANA',
        );
      });

      it('NIVEL_DISTINTO antes que HORARIO_CERRADO, y HORARIO_CERRADO antes que la sesión a esa hora', async () => {
        const a = await conSiete();
        await cerrarEl25();
        await sembrarCierre(esc, { fecha: MIE24, horaInicio: '18:00', horaFin: '19:00' });

        await rechazo(() => asignar(a, [pedir(esc.interJueves18.id, JUE25)]), 409, 'NIVEL_DISTINTO');
        await rechazo(() => asignar(a, [pedir(esc.e.miercoles.id, MIE24)]), 409, 'HORARIO_CERRADO');
      });

      it('la sesión a esa hora antes que CLASES_EXTRA_DE_MAS, y de más antes que SIN_CUPO', async () => {
        const a = await alumnoDeMarzo(esc, { usadas: 7 });
        await llenarClase(A(), esc.jueves18.id, esc.e.plan.id, 20, { mes: MARZO, ahora: AHORA });

        await rechazo(() => asignar(a, [pedir(esc.e.miercoles.id, MIE24)]), 409, 'ALUMNO_CON_SESION_A_ESA_HORA');
        await rechazo(() => asignar(a, [pedir(esc.jueves18.id, JUE25)]), 409, 'CLASES_EXTRA_DE_MAS');
      });
    });
  });

  describe('los bordes en Lima (criterio 7)', () => {
    const CLASE_20 = () => esc.miercoles20.id;

    it.each(['UTC', 'Asia/Tokyo'])(
      'la clase del miércoles 31/03 de 20:00 se asigna a las 19:59:59.999 y a las 20:00:00.000 es PASADO (TZ=%s)',
      async (zona) => {
        const original = process.env['TZ'];
        process.env['TZ'] = zona;
        try {
          const uno = await alumnoDeMarzo(esc, { usadas: 6 });
          const otro = await alumnoDeMarzo(esc, { usadas: 6 });

          const antes = await asignar(uno, [pedir(CLASE_20(), MIE31)], enLima(MIE31, '19:59:59.999'));
          const despues = await asignar(otro, [pedir(CLASE_20(), MIE31)], enLima(MIE31, '20:00:00.000'));

          extrasApi(antes, 201);
          expect([codigoDe(despues), detallesDe(despues)['motivo']]).toEqual(['HORARIO_NO_PERMITIDO', 'PASADO']);
          expect(await extrasDe(otro)).toEqual([]);
        } finally {
          if (original === undefined) delete process.env['TZ'];
          else process.env['TZ'] = original;
        }
      },
    );

    /** Envía el pedido a las 19:59:59.999 del 31/03 con la matrícula de marzo retenida, mueve el reloj a `suelta` y la suelta. */
    async function esperando(a: AlumnoExtra, suelta: Date) {
      const cookie = secretaria(enLima(MIE31, '19:59:59.999'));
      const retenedor = await abrirRetenedor(A());
      try {
        await retenedor.consultar(
          `SELECT id FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE`,
          [A(), a.matriculaId],
        );
        const peticion = observar(cambiarExtras(ctx, cookie, a.alumnoId, { asignar: [pedir(CLASE_20(), MIE31)] }));
        expect(
          await esperarEspera(
            async () => (await retenedor.sesionesEsperando()) >= 1,
            [peticion],
            'el pedido ni respondió ni quedó esperando la matrícula.',
          ),
          'el pedido debía esperar la matrícula del alumno',
        ).toBe(true);
        ctx.reloj.fijar(suelta);
        await retenedor.liberar('COMMIT');
        return await conLimite(peticion.resultado, 'Límite de seguridad: el pedido no respondió tras soltar.');
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
    }

    it('quien espera un bloqueo decide con la hora de después: si cruza el inicio, PASADO y no escribe', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 6 });

      const respuesta = await esperando(a, enLima(MIE31, '20:00:00.000'));

      expect([codigoDe(respuesta), detallesDe(respuesta)['motivo']], respuesta.texto).toEqual([
        'HORARIO_NO_PERMITIDO',
        'PASADO',
      ]);
      expect(await extrasDe(a)).toEqual([]);
    });

    it('si cruza a abril, MENSUALIDAD_NO_VIGENTE, aunque abril esté pagado, y no escribe', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 6 });
      await sembrarMatriculaDeOrigen(esc, {
        alumnoId: a.alumnoId,
        mes: ABRIL,
        estado: 'VIGENTE',
        clasesUsadas: 0,
      });

      const respuesta = await esperando(a, enLima('2027-04-01', '00:00:00.000'));

      expect(codigoDe(respuesta), respuesta.texto).toBe('MENSUALIDAD_NO_VIGENTE');
      expect(await extrasDe(a)).toEqual([]);
    });
  });
});
