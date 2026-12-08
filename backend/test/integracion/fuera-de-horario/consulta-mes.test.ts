// spec: 020-asistencia-otro-horario (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { type AlumnoDeAsistencia, en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { rutaMiAsistencia as rutaAsistenciaDelEntrenador } from '../../utilidades/escenario-entrenador';
import {
  CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA,
  CLAVES_DE_UN_REGISTRO_DE_FALTA,
  consultaDe,
  consultarMes,
  ejecutarFaltas,
  filaInasistenciaValida,
  insertarInasistencia,
} from '../../utilidades/escenario-faltas';
import { pedirCrudo } from '../../utilidades/escenario-panel';
import { asistenciaEn } from '../../utilidades/panel-alumno-lima';
import {
  AHORA_020,
  autorizar,
  crearAlumno020,
  type Escenario020,
  LUNES_14,
  MOTIVO_020,
  prepararEscenarioDe020,
  resultadoDe020,
  sembrarAsistenciaDeHoy,
} from './ayudantes';

// Criterio 28 de la 020 (consulta del mes, HU-38, D-14). En `leerDelMes` (009b), una fila `FUERA_HORARIO` sale con la clave nueva `fueraDeHorario: true` en `registroDeAsistenciaSchema`; las demás filas no la llevan. Se ve igual en tres lugares: la ficha de recepción (`GET /api/alumnos/{id}/asistencias`), el panel del alumno
// (`GET /api/mi-panel/asistencias`) y la vista del entrenador (`GET /api/mis-alumnos/{id}/asistencias`, filtrada por sus clases, 012 sin cambios). Sin quién la autorizó ni el motivo (regla de 009). Si cubrió una falta, `faltaCubierta: true`. Hoy es el lunes 14/12/2026 a las 19:30; la clase C es la de los lunes de 19:00 a 20:00 del entrenador de A; la clase normal del alumno es la de las 18:00.

const MES = '2026-12';
const CLAVES_DEL_REGISTRO_AUTORIZADO = [...CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA, 'fueraDeHorario'].sort();

interface RegistroDelMes {
  tipo: string;
  fecha: string;
  clase: { horaInicio: string; horaFin: string };
  horaLlegada?: string;
  estadoLlegada?: string;
  metodo?: string;
  registroPosterior?: boolean;
  faltaCubierta?: boolean;
  fueraDeHorario?: boolean;
}

interface CuerpoDelMes {
  mes: string;
  matricula: { clasesTotales: number; clasesUsadas: number; clasesRestantes: number } | null;
  registros: RegistroDelMes[];
}

describe('la consulta del mes con una asistencia autorizada en otro horario (criterio 28)', () => {
  let ctx: AppCarnet;
  let esc: Escenario020;
  let cookies: ReturnType<typeof en>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe020(ctx);
    alumno = await crearAlumno020(ctx, esc);
    cookies = en(ctx, esc, AHORA_020);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const C = () => esc.lunes19.id;
  const claves = (objeto: object): string[] => Object.keys(objeto).sort();

  const deRecepcion = async (mes = MES): Promise<CuerpoDelMes> => {
    ctx.reloj.fijar(AHORA_020);
    return consultaDe(await consultarMes(ctx, cookies.secretaria, alumno.alumnoId, mes));
  };
  const delPanel = async (mes = MES): Promise<{ cuerpo: CuerpoDelMes; texto: string }> => {
    const respuesta = await asistenciaEn(ctx, alumno, AHORA_020, mes);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return { cuerpo: respuesta.body as unknown as CuerpoDelMes, texto: respuesta.texto };
  };
  const delEntrenador = async (
    cookie: string = cookies.entrenador,
    mes = MES,
  ): Promise<{ status: number; cuerpo: CuerpoDelMes; texto: string }> => {
    ctx.reloj.fijar(AHORA_020);
    const respuesta = await pedirCrudo(ctx.app, 'GET', rutaAsistenciaDelEntrenador(alumno.alumnoId, mes), { cookie });
    return { status: respuesta.status, cuerpo: respuesta.body as unknown as CuerpoDelMes, texto: respuesta.texto };
  };
  const autorizadaDelDia = (cuerpo: CuerpoDelMes): RegistroDelMes | undefined =>
    cuerpo.registros.find(
      (registro) =>
        registro.tipo === 'ASISTENCIA' && registro.fecha === LUNES_14 && registro.clase.horaInicio === '19:00',
    );

  describe('la ficha de recepción', () => {
    it('la autorizada sale como ASISTENCIA con fueraDeHorario: true, la hora de llegada, el estado contra el inicio de C y el método con que se autorizó', async () => {
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C(), 'QR'));

      const mes = await deRecepcion();

      const registro = autorizadaDelDia(mes);
      expect(registro, JSON.stringify(mes.registros)).toBeDefined();
      expect(registro).toMatchObject({
        tipo: 'ASISTENCIA',
        fecha: LUNES_14,
        clase: { horaInicio: '19:00', horaFin: '20:00' },
        horaLlegada: '19:30',
        estadoLlegada: 'TARDE',
        metodo: 'QR',
        registroPosterior: false,
        faltaCubierta: false,
        fueraDeHorario: true,
      });
      expect(claves(registro as RegistroDelMes)).toEqual(CLAVES_DEL_REGISTRO_AUTORIZADO);
      expect(mes.matricula).toMatchObject({ clasesUsadas: 1 });
    });

    it('con el método MANUAL el registro lo dice y lleva la misma marca', async () => {
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C(), 'MANUAL'));

      const registro = autorizadaDelDia(await deRecepcion());

      expect(registro).toMatchObject({ metodo: 'MANUAL', fueraDeHorario: true });
    });

    it('no trae quién la autorizó ni el motivo, ni en las claves ni en el texto de la respuesta', async () => {
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));
      ctx.reloj.fijar(AHORA_020);

      const respuesta = await consultarMes(ctx, cookies.secretaria, alumno.alumnoId, MES);

      expect(respuesta.status).toBe(200);
      for (const clave of [
        'motivo',
        'autorizadoPor',
        'registradoPor',
        'registrado_por',
        'autorizador',
        'claveIdempotencia',
      ]) {
        expect(respuesta.texto, `la clave ${clave}`).not.toContain(`"${clave}"`);
      }
      expect(respuesta.texto).not.toContain(MOTIVO_020);
      expect(respuesta.texto).not.toContain(esc.e.secretariaA.nombres);
      expect(respuesta.texto).not.toContain(esc.e.secretariaA.id);
    });

    it('las demás filas del mes no llevan la clave fueraDeHorario ni siquiera con valor false: ni una asistencia normal ni una falta', async () => {
      await sembrarAsistenciaDeHoy(esc, {
        alumnoId: alumno.alumnoId,
        matriculaId: alumno.matriculaId,
        claseId: alumno.claseId,
        fecha: '2026-12-07',
        llegadaEn: enLima('2026-12-07', '18:05'),
      });
      await insertarInasistencia(
        'propietario',
        A(),
        filaInasistenciaValida(
          { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId: alumno.claseId },
          { fecha: '2026-12-01', registrada_en: enLima('2026-12-01', '19:05') },
        ),
      );
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

      const mes = await deRecepcion();

      const normal = mes.registros.find(
        (registro) => registro.tipo === 'ASISTENCIA' && registro.fecha === '2026-12-07',
      );
      const falta = mes.registros.find((registro) => registro.tipo === 'FALTA' && registro.fecha === '2026-12-01');
      expect(normal, JSON.stringify(mes.registros)).toBeDefined();
      expect(falta, JSON.stringify(mes.registros)).toBeDefined();
      expect(claves(normal as RegistroDelMes)).toEqual([...CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA].sort());
      expect(claves(falta as RegistroDelMes)).toEqual([...CLAVES_DE_UN_REGISTRO_DE_FALTA].sort());
      expect(mes.registros.filter((registro) => registro.fueraDeHorario !== undefined)).toHaveLength(1);
      expect(mes.registros.filter((registro) => registro.fueraDeHorario === true)).toHaveLength(1);
    });

    it('sin autorización, ninguna fila lleva la clave; y el mes de noviembre no muestra la del 14/12', async () => {
      const sinAutorizar = await deRecepcion();
      expect(sinAutorizar.registros.filter((registro) => 'fueraDeHorario' in registro)).toEqual([]);

      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));
      const noviembre = await deRecepcion('2026-11');

      expect(noviembre.registros.filter((registro) => 'fueraDeHorario' in registro)).toEqual([]);
    });

    it('los registros siguen ordenados por fecha: la autorizada del 14/12 va después de la asistencia normal del 7/12', async () => {
      await sembrarAsistenciaDeHoy(esc, {
        alumnoId: alumno.alumnoId,
        matriculaId: alumno.matriculaId,
        claseId: alumno.claseId,
        fecha: '2026-12-07',
        llegadaEn: enLima('2026-12-07', '18:05'),
      });
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

      const fechas = (await deRecepcion()).registros.map((registro) => registro.fecha);

      expect(fechas).toEqual([...fechas].sort());
      expect(fechas).toEqual(expect.arrayContaining(['2026-12-07', LUNES_14]));
    });
  });

  describe('la falta cubierta', () => {
    it('si la autorización cubrió la falta de su clase normal de hoy, la fila trae faltaCubierta: true y la falta no aparece como falta', async () => {
      await ejecutarFaltas(ctx, enLima(LUNES_14, '19:05'));
      cookies = en(ctx, esc, AHORA_020);
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

      const mes = await deRecepcion();

      expect(autorizadaDelDia(mes)).toMatchObject({ faltaCubierta: true, fueraDeHorario: true });
      expect(mes.registros.filter((registro) => registro.tipo === 'FALTA' && registro.fecha === LUNES_14)).toEqual([]);
    });

    it('si no había falta que cubrir, faltaCubierta es false', async () => {
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

      expect(autorizadaDelDia(await deRecepcion())).toMatchObject({ faltaCubierta: false, fueraDeHorario: true });
    });

    it('la misma fila con la falta cubierta se ve igual en el panel del alumno', async () => {
      await ejecutarFaltas(ctx, enLima(LUNES_14, '19:05'));
      cookies = en(ctx, esc, AHORA_020);
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

      const { cuerpo } = await delPanel();

      expect(autorizadaDelDia(cuerpo)).toMatchObject({ faltaCubierta: true, fueraDeHorario: true });
      expect(cuerpo.registros.filter((registro) => registro.tipo === 'FALTA' && registro.fecha === LUNES_14)).toEqual(
        [],
      );
    });
  });

  describe('el panel del alumno y del apoderado', () => {
    it('muestra la autorizada con fueraDeHorario: true y las mismas claves que la ficha, sin motivo ni quién la autorizó', async () => {
      await sembrarAsistenciaDeHoy(esc, {
        alumnoId: alumno.alumnoId,
        matriculaId: alumno.matriculaId,
        claseId: alumno.claseId,
        fecha: '2026-12-07',
        llegadaEn: enLima('2026-12-07', '18:05'),
      });
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

      const { cuerpo, texto } = await delPanel();

      const registro = autorizadaDelDia(cuerpo);
      expect(registro, texto.slice(0, 500)).toMatchObject({
        tipo: 'ASISTENCIA',
        horaLlegada: '19:30',
        estadoLlegada: 'TARDE',
        registroPosterior: false,
        fueraDeHorario: true,
      });
      expect(claves(registro as RegistroDelMes)).toEqual(CLAVES_DEL_REGISTRO_AUTORIZADO);
      const normal = cuerpo.registros.find((fila) => fila.fecha === '2026-12-07');
      expect(normal && 'fueraDeHorario' in normal, 'la normal no lleva la clave').toBe(false);
      for (const clave of ['motivo', 'autorizadoPor', 'registradoPor']) expect(texto).not.toContain(`"${clave}"`);
      expect(texto).not.toContain(MOTIVO_020);
      expect(texto).not.toContain(esc.e.secretariaA.id);
    });

    it('un alumno solo ve la suya: la autorizada de otro alumno no aparece en su panel', async () => {
      const otro = await crearAlumno020(ctx, esc);
      resultadoDe020(await autorizar(ctx, cookies.secretaria, otro, C()));

      const { cuerpo } = await delPanel();

      expect(autorizadaDelDia(cuerpo)).toBeUndefined();
      expect(cuerpo.registros.filter((registro) => 'fueraDeHorario' in registro)).toEqual([]);
    });
  });

  describe('la vista del entrenador (filtrada por sus clases, 012 sin cambios)', () => {
    it('el entrenador de C ve la autorizada en su clase con fueraDeHorario: true y las mismas claves', async () => {
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));

      const { status, cuerpo, texto } = await delEntrenador();

      expect(status, texto.slice(0, 300)).toBe(200);
      const registro = autorizadaDelDia(cuerpo);
      expect(registro, texto.slice(0, 500)).toMatchObject({
        tipo: 'ASISTENCIA',
        fueraDeHorario: true,
        horaLlegada: '19:30',
      });
      expect(claves(registro as RegistroDelMes)).toEqual(CLAVES_DEL_REGISTRO_AUTORIZADO);
      for (const clave of ['motivo', 'autorizadoPor', 'registradoPor']) expect(texto).not.toContain(`"${clave}"`);
      expect(texto).not.toContain(MOTIVO_020);
    });

    it('si C es de otro entrenador, la autorizada no aparece en la vista de quien da la clase de las 18:00 del alumno, pero sí en la ficha de recepción', async () => {
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, esc.lunes19b.id));

      const delSuyo = await delEntrenador();
      const deRecep = await deRecepcion();

      expect(delSuyo.status, delSuyo.texto.slice(0, 300)).toBe(200);
      expect(
        delSuyo.cuerpo.registros.filter((registro) => registro.fecha === LUNES_14 && registro.tipo === 'ASISTENCIA'),
      ).toEqual([]);
      expect(delSuyo.cuerpo.registros.filter((registro) => 'fueraDeHorario' in registro)).toEqual([]);
      expect(autorizadaDelDia(deRecep)).toMatchObject({ fueraDeHorario: true });
    });
  });
});
