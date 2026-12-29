// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo. No cambia ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_AGENDA,
  agendarApi,
  clasesDeLaOferta,
  codigoDe,
  cuerpoAgendar,
  detallesDe,
  instantaneaTotal,
  ofertaApi,
  resumen,
} from '../../utilidades/escenario-agenda';
import { sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import type { ClaseDePrueba } from '../../utilidades/planes-clases';
import { crearClaseConVigencia, ponerVigencia, type VigenciaSembrada } from '../../utilidades/vigencia-clases';
import { instantaneaCompleta } from '../../utilidades/escenario-clases-particulares';
import {
  AHORA_020,
  autorizar,
  autorizadasDe,
  clasesEnCurso,
  consultaEnCursoDe,
  crearAlumno020,
  type Escenario020,
  prepararEscenarioDe020,
} from '../fuera-de-horario/ayudantes';

// Criterio 9 (crítico, HU-36, HU-38, RN-30, D-40): una clase no vigente en el mes del día pedido se trata como inactiva: la agenda de recuperación (018b) no la ofrece para ese día y su registro responde 409 `HORARIO_NO_PERMITIDO` con `motivo: 'CLASE_INACTIVA'`; la autorización en otro
// horario (020) no la ofrece y responde 409 `CLASE_NO_EN_CURSO` con `motivo: 'CLASE_INACTIVA'`. Sin escribir ni auditar. Los motivos no cambian (DT-8).
// Lecturas elegidas: (1) la agenda se prueba con «ahora» el 9/12/2026 (`AHORA_AGENDA`) y el jueves 31/12/2026 (el último día de la habilitación y del mes: el mes del día pedido es diciembre), con cuatro clases BASICO de los jueves: una sin vigencia, una con fin en diciembre, una que terminó en noviembre y una que
// empieza en enero; (2) la autorización se prueba con «ahora» el lunes 14/12/2026 a las 19:30 (`AHORA_020`) y la clase C (el lunes BASICO de 19:00 a 20:00), a la que se le fija la vigencia como dueño: terminó en noviembre o empieza en enero (fuera de diciembre) y termina en diciembre o
// empieza en diciembre (dentro); (3) «no la ofrece» es: la oferta de la habilitación para ese día (agenda) y la consulta de clases en curso del alumno (autorización) no traen la clase; (4) cada rechazo se compara con una instantánea de todo lo que no puede cambiar (tablas, auditoría y caja).

const FECHA_DE_LA_AGENDA = '2026-12-31';
const FUERA: [string, VigenciaSembrada][] = [
  ['terminó en noviembre', { fin: '2026-11-30' }],
  ['empieza en enero', { inicio: '2027-01-01' }],
];
const DENTRO: [string, VigenciaSembrada][] = [
  ['termina en diciembre', { fin: '2026-12-31' }],
  ['empieza en diciembre', { inicio: '2026-12-01' }],
  ['dura solo diciembre', { inicio: '2026-12-01', fin: '2026-12-31' }],
];

describe('la agenda de recuperación (018b) y la asistencia en otro horario (020) con la vigencia de las clases (criterio 9)', () => {
  let ctx: AppCarnet;
  let esc: Escenario020;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe020(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  describe('la agenda de recuperación (018b)', () => {
    let cookies: ReturnType<typeof en>;
    let habilitacionId: string;
    let horaDeLaClase = 13;

    beforeEach(async () => {
      cookies = en(ctx, esc, AHORA_AGENDA);
      const alumno = await sembrarAlumnoDeRecuperables(esc);
      habilitacionId = (
        await sembrarHabilitacion(esc, {
          alumnoId: alumno.alumnoId,
          matriculaOrigenId: alumno.matriculaId,
          fechaLimite: FECHA_DE_LA_AGENDA,
        })
      ).id;
      horaDeLaClase = 13;
    });

    /** Una clase BASICO de los jueves (un entrenador propio) con la vigencia dada; cada llamada usa una hora distinta. */
    const claseDeLosJueves = (vigencia: VigenciaSembrada): Promise<ClaseDePrueba> => {
      horaDeLaClase += 1;
      return crearClaseConVigencia(A(), {
        dia: 4,
        hora: `${String(horaDeLaClase).padStart(2, '0')}:00`,
        ...vigencia,
      });
    };
    const agendar = (claseId: string) =>
      agendarApi(ctx, cookies.secretaria, habilitacionId, cuerpoAgendar(claseId, FECHA_DE_LA_AGENDA));

    it.each(FUERA)(
      'criterio 9: una clase que %s no se ofrece para el 31/12 y su registro responde 409 HORARIO_NO_PERMITIDO con motivo CLASE_INACTIVA, sin escribir ni auditar',
      async (_nombre, vigencia) => {
        const fuera = await claseDeLosJueves(vigencia);
        const antes = await instantaneaTotal(esc);

        const oferta = await ofertaApi(ctx, cookies.secretaria, habilitacionId, FECHA_DE_LA_AGENDA);
        const respuesta = await agendar(fuera.id);

        expect(clasesDeLaOferta(oferta).map((clase) => clase.id)).not.toContain(fuera.id);
        expect(resumen(respuesta), respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
        expect(detallesDe(respuesta)['motivo']).toBe('CLASE_INACTIVA');
        expect(await instantaneaTotal(esc)).toBe(antes);
      },
    );

    it.each(DENTRO)(
      'criterio 9 (control): una clase que %s sí se ofrece para el 31/12 y se agenda (201)',
      async (_nombre, vigencia) => {
        const dentro = await claseDeLosJueves(vigencia);

        const oferta = await ofertaApi(ctx, cookies.secretaria, habilitacionId, FECHA_DE_LA_AGENDA);
        const respuesta = await agendar(dentro.id);

        expect(clasesDeLaOferta(oferta).map((clase) => clase.id)).toContain(dentro.id);
        expect(respuesta.status, respuesta.texto).toBe(201);
      },
    );

    it('criterio 9: el motivo es el de una clase inactiva y no cambia: la misma respuesta que una clase desactivada, y el orden de los motivos se conserva (el día de la semana antes que la inactiva)', async () => {
      const fuera = await claseDeLosJueves({ fin: '2026-11-30' });
      const inactiva = await crearClaseConVigencia(A(), { dia: 4, hora: '19:00', activo: false });

      const porVigencia = await agendar(fuera.id);
      const desactivada = await agendar(inactiva.id);
      // Otro día de la semana (un viernes) con la clase fuera de vigencia: el día de la semana va antes (DIA_DE_LA_SEMANA).
      const otroDia = await agendarApi(ctx, cookies.secretaria, habilitacionId, cuerpoAgendar(fuera.id, '2026-12-25'));

      expect([porVigencia.status, codigoDe(porVigencia), detallesDe(porVigencia)['motivo']]).toEqual([
        409,
        'HORARIO_NO_PERMITIDO',
        'CLASE_INACTIVA',
      ]);
      expect([desactivada.status, codigoDe(desactivada), detallesDe(desactivada)['motivo']]).toEqual([
        409,
        'HORARIO_NO_PERMITIDO',
        'CLASE_INACTIVA',
      ]);
      expect(detallesDe(otroDia)['motivo']).toBe('DIA_DE_LA_SEMANA');
    });
  });

  describe('la autorización de asistencia en otro horario (020)', () => {
    let cookies: ReturnType<typeof en>;
    let alumno: Awaited<ReturnType<typeof crearAlumno020>>;

    beforeEach(async () => {
      alumno = await crearAlumno020(ctx, esc);
      cookies = en(ctx, esc, AHORA_020);
    });

    const C = () => esc.lunes19.id;
    const intentar = () => autorizar(ctx, cookies.secretaria, alumno, C());

    it.each(FUERA)(
      'criterio 9: si C %s no se ofrece en las clases en curso y la autorización responde 409 CLASE_NO_EN_CURSO con motivo CLASE_INACTIVA (y solo ese detalle), sin escribir ni auditar',
      async (_nombre, vigencia) => {
        await ponerVigencia(A(), C(), vigencia);
        const antes = await instantaneaCompleta(ctx, esc);

        const consulta = consultaEnCursoDe(await clasesEnCurso(ctx, cookies.secretaria, alumno.alumnoId));
        const respuesta = await intentar();

        expect(consulta.clases.map((clase) => clase.id)).not.toContain(C());
        expect(resumen(respuesta), respuesta.texto).toEqual([409, 'CLASE_NO_EN_CURSO']);
        expect(detallesDe(respuesta)).toEqual({ motivo: 'CLASE_INACTIVA' });
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
        expect(await autorizadasDe(A(), alumno.alumnoId)).toEqual([]);
      },
    );

    it.each(DENTRO)(
      'criterio 9 (control): si C %s se ofrece en las clases en curso y se autoriza (201)',
      async (_nombre, vigencia) => {
        await ponerVigencia(A(), C(), vigencia);

        const consulta = consultaEnCursoDe(await clasesEnCurso(ctx, cookies.secretaria, alumno.alumnoId));
        const respuesta = await intentar();

        expect(consulta.clases.map((clase) => clase.id)).toContain(C());
        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
      },
    );

    it('criterio 9: el motivo es el mismo que el de una clase desactivada, y el orden de los motivos no cambia (la clase fuera de vigencia y de otro día de la semana responde CLASE_INACTIVA, como una desactivada)', async () => {
      await ponerVigencia(A(), C(), { fin: '2026-11-30' });
      const porVigencia = await intentar();
      await ponerVigencia(A(), C(), { fin: null });
      await ponerVigencia(A(), esc.martes08.id, { fin: '2026-11-30' });
      const deOtroDia = await autorizar(ctx, cookies.secretaria, alumno, esc.martes08.id);

      expect(detallesDe(porVigencia)).toEqual({ motivo: 'CLASE_INACTIVA' });
      expect(detallesDe(deOtroDia)).toEqual({ motivo: 'CLASE_INACTIVA' });
    });
  });
});
