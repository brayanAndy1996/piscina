// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CLAVES_DE_LA_ASISTENCIA,
  CLAVES_DE_LA_CLASE,
  CLAVES_DE_LAS_CLASES,
  CLAVES_DEL_ALUMNO,
  CLAVES_DEL_RECHAZO,
  CLAVES_DEL_RESULTADO,
  crearAlumnoDeAsistencia,
  en,
  enLima,
  marcar,
  rechazoDe,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  type Escenario017,
  LUNES_23,
  LUNES_30,
  prepararEscenarioDe017,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import {
  CLAVES_DE_LA_CONSULTA,
  CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA,
  consultarMes,
  consultaDe,
  registrarPosterior,
} from '../../utilidades/escenario-faltas';
import { RUTA_MI_PANEL } from '../../utilidades/escenario-panel';
import {
  abrirCajaPara,
  cotizarRenovacion,
  crearAlumnoDeNoviembre,
  cuerpoCotizacionRenovacion,
  INSTANTES,
  pedirOferta,
  registrarRenovacion,
  renovacionDe,
  seleccionDeDiciembre,
  MES_DICIEMBRE,
} from '../../utilidades/escenario-renovacion';
import { cuerpoCotizacion, rutaPublica } from '../../utilidades/inscripciones';
import { periodoDe } from '../../utilidades/periodo';

// Criterio 18 (prueba obligatoria): sin cierres, el marcado, el registro posterior, la tarea de faltas, la consulta del mes, la inscripción, la cotización, la renovación, el cobro y los paneles responden lo de hoy, sin claves nuevas. Con un cierre, el cálculo del cobro y las clases restantes de la inscripción y la renovación no cambian (DR-5).
// Lecturas estrictas elegidas: (1) «lo de hoy» se prueba con cierres que NO afectan a lo que se consulta (otras fechas y otras horas) y con las claves de las respuestas de la 009, la 010 y la 011 (las que ya fijan sus pruebas protegidas); (2) «el cálculo no cambia» se prueba igualando la respuesta antes y después de registrar cierres sobre todas las clases del mes, y con el cobro de la 007 y la renovación de la 010 por los mismos montos de
// siempre (si el cierre quitara una clase del cálculo, el monto mostrado ya no coincidiría y el cobro respondería 409); (3) los cierres se siembran como dueño de las tablas, con la fecha de registro del 10/11.

const ZONA_ORIGINAL = process.env['TZ'];

/** Los miércoles, viernes y lunes de lo que queda de noviembre de 2026 (las clases del plan de A), desde hoy 11/11. */
const DIAS_DE_CLASE_DE_NOVIEMBRE = [
  '2026-11-11',
  '2026-11-13',
  '2026-11-16',
  '2026-11-18',
  '2026-11-20',
  '2026-11-23',
  '2026-11-25',
  '2026-11-27',
  '2026-11-30',
];

/** Los lunes, miércoles y viernes de diciembre de 2026. */
const DIAS_DE_CLASE_DE_DICIEMBRE = [
  '2026-12-02',
  '2026-12-04',
  '2026-12-07',
  '2026-12-09',
  '2026-12-11',
  '2026-12-14',
  '2026-12-16',
  '2026-12-18',
  '2026-12-21',
  '2026-12-23',
  '2026-12-25',
  '2026-12-28',
  '2026-12-30',
];

describe('lo existente no cambia con los cierres (criterio 18)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const cerrarTodoNoviembre = async () => {
    for (const fecha of DIAS_DE_CLASE_DE_NOVIEMBRE) await sembrarCierre(esc, { fecha, todoElDia: true });
  };

  describe('la inscripción y el cobro (DR-5)', () => {
    it('la cotización pública de la inscripción es la misma con cierres en todas las clases que quedan del mes', async () => {
      const cotizar = () =>
        ctx.http.post(rutaPublica('academia-a', '/inscripcion/cotizacion'), cuerpoCotizacion(esc.e));
      const antes = await cotizar();
      expect(antes.status, antes.texto.slice(0, 300)).toBe(200);

      await cerrarTodoNoviembre();
      const despues = await cotizar();

      expect(despues.status).toBe(200);
      expect(despues.body).toEqual(antes.body);
    });

    it('el cobro en efectivo de una inscripción por el monto de siempre se acepta con cierres en todas las clases que quedan del mes', async () => {
      await cerrarTodoNoviembre();

      const alumno = await crearAlumnoDeAsistencia(ctx, esc);

      expect(alumno.alumnoId).toBeTruthy();
      expect(alumno.matriculaId).toBeTruthy();
    });
  });

  describe('la renovación (DR-5)', () => {
    it('la oferta y la cotización de diciembre son las mismas con cierres en todos los días de clase del mes, y la renovación por el total de siempre se acepta', async () => {
      const sesion = en(ctx, esc, INSTANTES.jueves26);
      await abrirCajaPara(esc, INSTANTES.jueves26);
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      const sel = seleccionDeDiciembre(esc);
      const oferta = () => pedirOferta(ctx, sesion.secretaria, alumno.alumnoId, MES_DICIEMBRE);
      const cotizar = () => cotizarRenovacion(ctx, sesion.secretaria, alumno.alumnoId, cuerpoCotizacionRenovacion(sel));
      const ofertaAntes = await oferta();
      const cotizacionAntes = await cotizar();
      expect(ofertaAntes.status, ofertaAntes.texto.slice(0, 300)).toBe(200);
      expect(cotizacionAntes.status, cotizacionAntes.texto.slice(0, 300)).toBe(200);

      for (const fecha of DIAS_DE_CLASE_DE_DICIEMBRE) await sembrarCierre(esc, { fecha, todoElDia: true });
      const ofertaDespues = await oferta();
      const cotizacionDespues = await cotizar();

      expect(ofertaDespues.body).toEqual(ofertaAntes.body);
      expect(cotizacionDespues.body).toEqual(cotizacionAntes.body);
      const registro = await registrarRenovacion(ctx, esc, 'EFECTIVO', sesion.secretaria, alumno.alumnoId);
      const renovacion = renovacionDe(registro.respuesta, 201);
      expect(renovacion.renovacion).toMatchObject({
        periodo: periodoDe(MES_DICIEMBRE),
        clasesTotales: 12,
        total: '120.00',
      });
    });
  });

  describe('el marcado, el registro posterior y la consulta del mes', () => {
    it('con cierres de otros días y de otras horas, el marcado responde 201 con las claves de siempre y la consulta del mes no cambia de forma', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      await sembrarCierre(esc, { fecha: LUNES_23, todoElDia: true });
      await sembrarCierre(esc, { fecha: '2026-11-16', horaInicio: '19:00', horaFin: '20:00' });
      await sembrarCierre(esc, { fecha: '2026-11-16', horaInicio: '08:00', horaFin: '12:00' });
      const sesion = en(ctx, esc, enLima('2026-11-16', '18:20'));

      const respuesta = await marcar(ctx, 'QR', sesion.secretaria, alumno);

      const resultado = resultadoDe(respuesta, 201);
      expect(Object.keys(resultado).sort()).toEqual(CLAVES_DEL_RESULTADO);
      expect(Object.keys(resultado.asistencia).sort()).toEqual(CLAVES_DE_LA_ASISTENCIA);
      expect(Object.keys(resultado.alumno).sort()).toEqual(CLAVES_DEL_ALUMNO);
      expect(Object.keys(resultado.clase).sort()).toEqual(CLAVES_DE_LA_CLASE);
      expect(Object.keys(resultado.clases).sort()).toEqual(CLAVES_DE_LAS_CLASES);
      expect(resultado.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
      const mes = consultaDe(await consultarMes(ctx, sesion.secretaria, alumno.alumnoId));
      expect(Object.keys(mes).sort()).toEqual(CLAVES_DE_LA_CONSULTA);
      expect(mes.registros).toHaveLength(1);
      expect(Object.keys(mes.registros[0] ?? {}).sort()).toEqual(CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA);
    });

    it('con un cierre de otra hora, un rechazo del marcado trae las mismas claves de siempre', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      await sembrarCierre(esc, { fecha: '2026-11-16', horaInicio: '19:00', horaFin: '20:00' });
      const sesion = en(ctx, esc, enLima('2026-11-16', '19:30'));

      const respuesta = await marcar(ctx, 'MANUAL', sesion.secretaria, alumno);

      const detalles = rechazoDe(respuesta, 'FUERA_DE_HORARIO', 'AMARILLA');
      expect(Object.keys(detalles).sort()).toEqual(CLAVES_DEL_RECHAZO);
    });

    it('el registro posterior de una clase que no está cerrada responde 201 con las claves de siempre aunque haya cierres ese día y el siguiente', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      await sembrarCierre(esc, { fecha: '2026-11-16', horaInicio: '08:00', horaFin: '12:00' });
      await sembrarCierre(esc, { fecha: '2026-11-17', todoElDia: true });
      const sesion = en(ctx, esc, enLima('2026-11-16', '19:30'));

      const respuesta = await registrarPosterior(ctx, sesion.secretaria, alumno.alumnoId, '2026-11-16', '18:10');

      const resultado = resultadoDe(respuesta, 201);
      expect(Object.keys(resultado).sort()).toEqual(CLAVES_DEL_RESULTADO);
      expect(resultado.asistencia.registroPosterior).toBe(true);
    });
  });

  describe('el panel del alumno', () => {
    it('lo que ve el alumno en /api/mi-panel es lo mismo antes y después de registrar cierres de otros días', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      const panel = () => ctx.http.get(RUTA_MI_PANEL, { cookie: alumno.cookie });
      const antes = await panel();
      expect(antes.status, antes.texto.slice(0, 300)).toBe(200);

      await sembrarCierre(esc, { fecha: LUNES_23, todoElDia: true });
      await sembrarCierre(esc, { fecha: LUNES_30, horaInicio: '19:00', horaFin: '20:00' });
      const despues = await panel();

      expect(despues.status).toBe(200);
      expect(despues.body).toEqual(antes.body);
    });
  });
});
