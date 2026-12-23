// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 29; D-43 punto 9, aprobada por Bryan el 22/12/2026): `SIN_CUPO` informa `detalles.horas` (antes `claseIds`).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { diaYHoraDeClase, horarioDeClases, ponerCupo } from '../../utilidades/cupos-por-hora';
import { ejecutarComo } from '../../utilidades/base-datos';
import { crearAlumnoDeAgenda, sembrarAgendada } from '../../utilidades/escenario-agenda';
import {
  type AlumnoDeAsistencia,
  en,
  enLima,
  filaAsistenciaValida,
  insertarAsistencia,
  leerAsistencias,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { respuestaAntesDe, sembrarCierre } from '../../utilidades/escenario-cierres';
import { sembrarAlumno } from '../../utilidades/escenario-cierre';
import { detallesDe, instantaneaCompleta, resumen } from '../../utilidades/escenario-clases-particulares';
import { consultaDe, consultarMes } from '../../utilidades/escenario-faltas';
import { llenarClase } from '../../utilidades/inscripciones';
import { abrirRetenedor, actualizarFila } from '../../utilidades/planes-clases';
import { esSuperusuario } from '../../utilidades/ronda5';
import {
  AHORA_020,
  autorizadasDe,
  autorizar,
  clasesEnCurso,
  clasesEnCursoCrudo,
  CLAVES_DE_LA_CONSULTA_020,
  CLAVES_DE_UNA_CLASE_EN_CURSO,
  consultaEnCursoDe,
  crearAlumno020,
  type Escenario020,
  LUNES_14,
  ocupacionDe020,
  ocuparClase,
  prepararEscenarioDe020,
  resultadoDe020,
  retenerMatricula,
  sembrarAutorizada,
} from './ayudantes';

// Criterio 16 (crítico, D-23): todo corre en la transacción de la academia de la sesión con RLS forzada. «Como app» (siempre): un QR, un `alumnoId` o un `claseId` de B pedidos con una sesión de A responden 404 y no escriben en ninguna de las dos; las autorizadas de B no cuentan en la ocupación de las clases de A, ni las de A en las de B; la consulta del mes de un alumno de A no muestra filas de B. «Como propietario»
// (se salta con `esSuperusuario()`, regla A3 de 019): el dueño sin ser superusuario, con el contexto de una academia, ve solo las filas de esa academia.
// Criterio 20 (crítico, sección 2.1, D-23): `GET /api/asistencias/fuera-de-horario/clases?alumnoId=`: la consulta es estricta (un parámetro de más o sin `alumnoId`, 400; un alumno que no es UUID, que no existe, de otra academia o `CLIENTE`, 404 `NO_ENCONTRADO`); responde `clasesParaAutorizarSchema` (`hoy`, `alumno.nivel`, `claseNormalPendiente`, `clases` con `id`, `nivel`, `horaInicio`, `horaFin`, `entrenador`, `cuposLibres`, `nivelDistinto`);
// lista las activas de la academia con `dia_semana` de hoy que están en curso y no están cerradas, menos las de la matrícula del día del alumno, ordenadas por `horaInicio`, nivel e `id`, y las que no tienen cupo salen con `cuposLibres: 0`; sin bloqueos, sin escribir ni auditar, con `Cache-Control: no-store`. Criterio 21: con una sesión de A no aparecen clases, entrenadores ni ocupación de B.
// Lecturas estrictas elegidas: (1) 400 para el parámetro de más y para el que falta (códigos `SOLICITUD_INVALIDA`); (2) el orden por nivel se prueba solo entre clases del mismo nivel y la misma hora (por `id`); la lista siempre sale con `horaInicio` no decreciente; (3) «sin bloqueos» se prueba con la matrícula, el alumno y la clase retenidos con `FOR UPDATE`: la consulta responde sin esperar; (4) «hoy» es el 14/12/2026 en Lima; (5) la matrícula del día excluye sus clases de la lista aunque estén en curso;
// (6) `claseNormalPendiente` es la clase normal más temprana de hoy que todavía no empieza y no está cerrada (a las 17:30, la de las 18:00) o `null`; (7) «como propietario» corre con un dueño que no es superusuario; con uno que lo es, la prueba se salta.

describe('el aislamiento entre academias de la autorización y de la consulta (criterios 16, 20 y 21)', () => {
  let ctx: AppCarnet;
  let esc: Escenario020;
  let cookies: ReturnType<typeof en>;
  let alumno: AlumnoDeAsistencia;
  let superusuario = false;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    superusuario = await esSuperusuario();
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
  const B = () => esc.e.B.id;
  const C = () => esc.lunes19.id;
  const deB = () => crearAlumno020(ctx, esc, { academia: 'B', claseIds: [esc.e.lunesB.id] });
  const autorizadasDeLaTabla = async (
    rol: 'app' | 'propietario',
    contexto: { academiaId?: string; plataforma?: boolean },
  ) => {
    const { rows } = await ejecutarComo(
      rol,
      `SELECT id::text AS id, academia_id::text AS academia_id FROM asistencias WHERE tipo = 'FUERA_HORARIO'::tipo_asistencia ORDER BY 1`,
      [],
      contexto,
    );
    return rows as { id: string; academia_id: string }[];
  };

  describe('como app: la autorización y la ocupación (criterio 16)', () => {
    it('un QR, un alumnoId y un claseId de B pedidos con la sesión de A responden 404 y no escriben en ninguna de las dos academias', async () => {
      const alumnoDeB = await deB();
      const antes = await instantaneaCompleta(ctx, esc);

      const porQr = await autorizar(ctx, cookies.secretaria, alumnoDeB, C(), 'QR');
      const porId = await autorizar(ctx, cookies.secretaria, alumnoDeB, C(), 'MANUAL');
      const claseDeB = await autorizar(ctx, cookies.secretaria, alumno, esc.lunes19B.id);

      expect(resumen(porQr)).toEqual([404, 'QR_NO_RECONOCIDO']);
      expect(resumen(porId)).toEqual([404, 'NO_ENCONTRADO']);
      expect(resumen(claseDeB)).toEqual([404, 'NO_ENCONTRADO']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('con la sesión de B, el QR, el alumnoId y la clase de A responden 404 y tampoco escriben', async () => {
      const alumnoDeB = await deB();
      const antes = await instantaneaCompleta(ctx, esc);

      const porQr = await autorizar(ctx, cookies.secretariaB, alumno, esc.lunes19B.id, 'QR');
      const porId = await autorizar(ctx, cookies.secretariaB, alumno, esc.lunes19B.id, 'MANUAL');
      const claseDeA = await autorizar(ctx, cookies.secretariaB, alumnoDeB, C());

      expect(resumen(porQr)).toEqual([404, 'QR_NO_RECONOCIDO']);
      expect(resumen(porId)).toEqual([404, 'NO_ENCONTRADO']);
      expect(resumen(claseDeA)).toEqual([404, 'NO_ENCONTRADO']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('las autorizadas de B no cuentan en la ocupación de las clases de A: con 19 matrículas en C y 5 autorizadas en la clase de B, A todavía autoriza', async () => {
      await ocuparClase(esc, C(), 19);
      for (let i = 0; i < 5; i++) {
        const otro = await deB();
        await sembrarAutorizada(esc, {
          academia: 'B',
          alumnoId: otro.alumnoId,
          matriculaId: otro.matriculaId,
          claseId: esc.lunes19B.id,
        });
      }

      const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await ocupacionDe020(A(), C(), LUNES_14, AHORA_020)).toBe(20);
    });

    it('las autorizadas de A no cuentan en la ocupación de las clases de B: con 19 matrículas en la clase de B y 5 autorizadas en C de A, B autoriza uno (201) y el siguiente responde SIN_CUPO', async () => {
      await llenarClase(B(), esc.lunes19B.id, esc.e.planB.id, 19, { ahora: AHORA_020 });
      for (let i = 0; i < 5; i++) {
        const otro = await crearAlumno020(ctx, esc);
        await sembrarAutorizada(esc, { alumnoId: otro.alumnoId, matriculaId: otro.matriculaId, claseId: C() });
      }
      const uno = await deB();
      const otro = await deB();

      const primera = await autorizar(ctx, cookies.secretariaB, uno, esc.lunes19B.id);
      const segunda = await autorizar(ctx, cookies.secretariaB, otro, esc.lunes19B.id);

      expect(primera.status, primera.texto.slice(0, 300)).toBe(201);
      expect(resumen(segunda), segunda.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
      expect(await autorizadasDe(A(), uno.alumnoId)).toEqual([]);
    });

    it('la consulta del mes de un alumno de A no muestra filas de B, y la de un alumno de B pedida con la sesión de A responde 404', async () => {
      const alumnoDeB = await deB();
      resultadoDe020(await autorizar(ctx, cookies.secretaria, alumno, C()));
      resultadoDe020(await autorizar(ctx, cookies.secretariaB, alumnoDeB, esc.lunes19B.id));

      const deA = consultaDe(await consultarMes(ctx, cookies.secretaria, alumno.alumnoId, '2026-12'));
      const ajena = await consultarMes(ctx, cookies.secretaria, alumnoDeB.alumnoId, '2026-12');

      expect(deA.registros.filter((registro) => registro.tipo === 'ASISTENCIA')).toHaveLength(1);
      expect(resumen(ajena)).toEqual([404, 'NO_ENCONTRADO']);
    });

    it('la secretaria de B autoriza en B sin tocar nada de A (las demás filas de A no cambian)', async () => {
      const alumnoDeB = await deB();
      const antes = await instantaneaCompleta(ctx, esc);
      expect(antes).toBeTruthy();

      const respuesta = await autorizar(ctx, cookies.secretariaB, alumnoDeB, esc.lunes19B.id);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await autorizadasDe(B(), alumnoDeB.alumnoId)).toHaveLength(1);
      expect((await leerAsistencias(A())).filter((fila) => fila.tipo === 'FUERA_HORARIO')).toEqual([]);
    });

    it('la tabla: en contexto de A solo se ven las autorizadas de A, en el de B las de B; sin contexto o en el de plataforma, ninguna; un INSERT de B en el contexto de A falla con 42501', async () => {
      const alumnoDeB = await deB();
      const deA = await sembrarAutorizada(esc, {
        alumnoId: alumno.alumnoId,
        matriculaId: alumno.matriculaId,
        claseId: C(),
      });
      const delB = await sembrarAutorizada(esc, {
        academia: 'B',
        alumnoId: alumnoDeB.alumnoId,
        matriculaId: alumnoDeB.matriculaId,
        claseId: esc.lunes19B.id,
      });

      expect((await autorizadasDeLaTabla('app', { academiaId: A() })).map((fila) => fila.id)).toEqual([deA.id]);
      expect((await autorizadasDeLaTabla('app', { academiaId: B() })).map((fila) => fila.id)).toEqual([delB.id]);
      expect(await autorizadasDeLaTabla('app', { plataforma: true })).toEqual([]);
      expect(await autorizadasDeLaTabla('app', {})).toEqual([]);
      const fila = filaAsistenciaValida(
        {
          alumnoId: alumnoDeB.alumnoId,
          matriculaId: alumnoDeB.matriculaId,
          claseId: esc.lunes19B.id,
          usuarioId: esc.e.secretariaB.id,
        },
        { tipo: 'FUERA_HORARIO', fecha: '2026-12-07' },
      );
      await expect(insertarAsistencia('app', B(), fila, { contexto: { academiaId: A() } })).rejects.toMatchObject({
        code: '42501',
      });
    });
  });

  describe('como propietario (se salta si el dueño es superusuario)', () => {
    it('con el contexto de A el dueño ve solo las autorizadas de A, y con el de B solo las de B', async (prueba) => {
      if (superusuario) prueba.skip();
      const alumnoDeB = await deB();
      const deA = await sembrarAutorizada(esc, {
        alumnoId: alumno.alumnoId,
        matriculaId: alumno.matriculaId,
        claseId: C(),
      });
      const delB = await sembrarAutorizada(esc, {
        academia: 'B',
        alumnoId: alumnoDeB.alumnoId,
        matriculaId: alumnoDeB.matriculaId,
        claseId: esc.lunes19B.id,
      });

      expect((await autorizadasDeLaTabla('propietario', { academiaId: A() })).map((fila) => fila.id)).toEqual([deA.id]);
      expect((await autorizadasDeLaTabla('propietario', { academiaId: B() })).map((fila) => fila.id)).toEqual([
        delB.id,
      ]);
    });
  });

  describe('la consulta de las clases en curso (criterio 20)', () => {
    const lista = async (cookie = cookies.secretaria, a: AlumnoDeAsistencia = alumno) =>
      consultaEnCursoDe(await clasesEnCurso(ctx, cookie, a.alumnoId));

    it('responde 200 con hoy, el nivel del alumno, la clase normal pendiente y las clases; las claves son exactamente las del esquema y sin DNI ni datos médicos', async () => {
      const respuesta = await clasesEnCurso(ctx, cookies.secretaria, alumno.alumnoId);

      const consulta = consultaEnCursoDe(respuesta);
      expect(Object.keys(consulta).sort()).toEqual(CLAVES_DE_LA_CONSULTA_020);
      expect(consulta.hoy).toBe(LUNES_14);
      expect(consulta.alumno).toEqual({ nivel: 'BASICO' });
      expect(consulta.clases.length).toBeGreaterThan(0);
      for (const clase of consulta.clases) {
        expect(Object.keys(clase).sort()).toEqual(CLAVES_DE_UNA_CLASE_EN_CURSO);
        expect(Object.keys(clase.entrenador).sort()).toEqual(['apellidos', 'nombres']);
      }
      expect(respuesta.texto).not.toContain(alumno.dni);
      expect(respuesta.texto).not.toMatch(/alergia|enfermedad|medicamento|tipo_sangre|seguro|apoderado/i);
    });

    it('a las 19:30 lista las clases del lunes de las 19:00 que están en curso (C BASICO, la AVANZADO y la INTERMEDIO) con su nivel, horas y entrenador; no lista la de las 18:00 (ya terminó), la del martes ni las de B', async () => {
      const consulta = await lista();

      const ids = consulta.clases.map((clase) => clase.id);
      expect(ids).toContain(C());
      expect(ids).toContain(esc.lunes19b.id);
      expect(ids).toContain(esc.lunes19Intermedio.id);
      expect(ids).not.toContain(esc.e.lunes.id);
      expect(ids).not.toContain(esc.martes08.id);
      expect(ids).not.toContain(esc.lunes19B.id);
      const c = consulta.clases.find((clase) => clase.id === C());
      expect(c).toMatchObject({
        nivel: 'BASICO',
        horaInicio: '19:00',
        horaFin: '20:00',
        entrenador: { nombres: esc.e.entrenadorA.nombres, apellidos: esc.e.entrenadorA.apellidos },
        cuposLibres: 20,
        nivelDistinto: false,
      });
      expect(consulta.clases.find((clase) => clase.id === esc.lunes19Intermedio.id)?.nivelDistinto).toBe(true);
      expect(consulta.clases.find((clase) => clase.id === esc.lunes19b.id)).toMatchObject({
        nivel: 'AVANZADO',
        nivelDistinto: true,
      });
    });

    it('el orden es por horaInicio y nivel (BASICO, INTERMEDIO, AVANZADO, el orden del tipo en la base): las clases de las 19:00 salen por nivel y no en el orden en que se crearon; el desempate por id no se alcanza porque la base no admite dos clases activas del mismo nivel y bloque', async () => {
      const consulta = await lista();

      const de19 = consulta.clases.filter((clase) => clase.horaInicio === '19:00').map((clase) => clase.id);
      expect(de19).toEqual([C(), esc.lunes19Intermedio.id, esc.lunes19b.id]);
      const inicios = consulta.clases.map((clase) => clase.horaInicio);
      expect(inicios).toEqual([...inicios].sort());
    });

    it('no lista las clases de la matrícula del día del alumno aunque estén en curso, ni las inactivas ni las cerradas por un cierre', async () => {
      const conDos = await crearAlumno020(ctx, esc, { claseIds: [esc.e.lunes.id, esc.lunes19b.id] });
      await actualizarFila('propietario', 'clases', A(), esc.lunes19Intermedio.id, { activo: false });

      const sinSuyas = await lista(cookies.secretaria, conDos);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });
      const cerradas = await lista(cookies.secretaria, alumno);

      const ids = sinSuyas.clases.map((clase) => clase.id);
      expect(ids).toEqual([C()]);
      expect(cerradas.clases, 'un cierre de 19:00 a 20:00 cierra todas las clases de esa hora').toEqual([]);
    });

    it('un cierre de otra franja o de otra academia no esconde las clases en curso', async () => {
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '18:00', horaFin: '19:00' });
      await sembrarCierre(esc, { academia: 'B', fecha: LUNES_14, horaInicio: '19:00', horaFin: '20:00' });

      const consulta = await lista();

      expect(consulta.clases.map((clase) => clase.id)).toContain(C());
    });

    it('038b, criterio 29: cuposLibres es el de la hora (cupo menos las matrículas, agendadas y autorizadas de hoy a esa hora): las tres clases del lunes a las 19:00 dicen lo mismo', async () => {
      await ocuparClase(esc, C(), 20);
      await ocuparClase(esc, esc.lunes19b.id, 18);
      const agendado = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
      await sembrarAgendada(esc, {
        habilitacionId: agendado.h.id,
        alumnoId: agendado.alumnoId,
        claseId: esc.lunes19b.id,
        fecha: LUNES_14,
      });
      const otro = await crearAlumno020(ctx, esc);
      await sembrarAutorizada(esc, {
        alumnoId: otro.alumnoId,
        matriculaId: otro.matriculaId,
        claseId: esc.lunes19b.id,
      });

      const hora = diaYHoraDeClase(C()).horaInicio;
      const libres = async (cupo: number) => {
        await ponerCupo(A(), hora, cupo);
        const consulta = await lista();
        return [C(), esc.lunes19b.id, esc.lunes19Intermedio.id].map(
          (id) => consulta.clases.find((clase) => clase.id === id)?.cuposLibres,
        );
      };

      // A las 19:00 hay 20 de C, 18 de la otra clase básica, una agendada y una autorizada: 40.
      expect(await libres(40)).toEqual([0, 0, 0]);
      expect(await libres(45)).toEqual([5, 5, 5]);
      expect(await libres(30), 'nunca negativo').toEqual([0, 0, 0]);
    });

    it('claseNormalPendiente: a las 17:30 es la de las 18:00; a las 19:30, null; con la de las 18:00 cerrada por un cierre, null', async () => {
      const lunes17 = esc.e.lunes17;
      const temprano = en(ctx, esc, enLima(LUNES_14, '17:30')).secretaria;
      const pendiente = await lista(temprano);
      await sembrarCierre(esc, { fecha: LUNES_14, horaInicio: '18:00', horaFin: '19:00' });
      const cerrada = await lista(temprano);
      const tarde = await lista(en(ctx, esc, AHORA_020).secretaria);

      expect(pendiente.claseNormalPendiente).toEqual({ horaInicio: '18:00', horaFin: '19:00' });
      expect(pendiente.clases.map((clase) => clase.id)).toContain(lunes17.id);
      expect(cerrada.claseNormalPendiente).toBeNull();
      expect(tarde.claseNormalPendiente).toBeNull();
    });

    it('con el alumno sin matrícula del día lista todas las clases en curso y la clase normal pendiente es null', async () => {
      const vencido = await crearAlumno020(ctx, esc, { estadoDelAlumno: 'ALUMNO_VENCIDO' });
      await ejecutarComo(
        'propietario',
        `UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [A(), vencido.matriculaId],
        { academiaId: A() },
      );

      const consulta = await lista(cookies.secretaria, vencido);

      expect(consulta.claseNormalPendiente).toBeNull();
      expect(consulta.clases.map((clase) => clase.id)).toEqual(expect.arrayContaining([C(), esc.lunes19b.id]));
    });

    it('la consulta es estricta: un parámetro de más o sin alumnoId responde 400 SOLICITUD_INVALIDA; un alumno que no es UUID, que no existe, de otra academia o CLIENTE, 404 NO_ENCONTRADO', async () => {
      const alumnoDeB = await deB();
      const cliente = await sembrarAlumno(esc, { estado: 'CLIENTE', matriculas: [] });

      const masUno = await clasesEnCursoCrudo(ctx, cookies.secretaria, `?alumnoId=${alumno.alumnoId}&otro=1`);
      const sinAlumno = await clasesEnCursoCrudo(ctx, cookies.secretaria, '');
      const vacio = await clasesEnCursoCrudo(ctx, cookies.secretaria, '?alumnoId=');
      const noUuid = await clasesEnCurso(ctx, cookies.secretaria, 'no-es-un-uuid');
      const inexistente = await clasesEnCurso(ctx, cookies.secretaria, '4d6c0a3e-6f0b-4a1a-9b5e-0c2f7d9a1e11');
      const ajeno = await clasesEnCurso(ctx, cookies.secretaria, alumnoDeB.alumnoId);
      const deCliente = await clasesEnCurso(ctx, cookies.secretaria, cliente.alumnoId);

      expect(resumen(masUno)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(resumen(sinAlumno)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(resumen(vacio)[0]).toBeGreaterThanOrEqual(400);
      for (const respuesta of [noUuid, inexistente, ajeno, deCliente])
        expect(resumen(respuesta)).toEqual([404, 'NO_ENCONTRADO']);
      expect(
        new Set([noUuid.texto, inexistente.texto, ajeno.texto, deCliente.texto]).size,
        'el mismo cuerpo de error',
      ).toBe(1);
    });

    it('responde con Cache-Control no-store, no escribe nada ni audita, y no toma bloqueos: con la matrícula, el alumno y la clase retenidos con FOR UPDATE responde sin esperar', async () => {
      const antes = await instantaneaCompleta(ctx, esc);
      const retenedor = await abrirRetenedor(A());
      try {
        await retenerMatricula(A(), alumno.matriculaId)(retenedor);
        await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          alumno.alumnoId,
        ]);
        await retenedor.consultar('SELECT id FROM clases WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          A(),
          C(),
        ]);

        const respuesta = await respuestaAntesDe(
          clasesEnCurso(ctx, cookies.secretaria, alumno.alumnoId),
          5_000,
          'la consulta esperó un bloqueo: debía responder sin tomar ninguno',
        );

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
        expect(respuesta.cacheControl ?? '').toContain('no-store');
      } finally {
        await retenedor.liberar('ROLLBACK');
      }
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('es solo una guía: una clase de la lista puede responder SIN_CUPO al autorizar si se llenó después; la decisión es del POST', async () => {
      const consulta = await lista();
      expect(consulta.clases.find((clase) => clase.id === C())?.cuposLibres).toBe(20);
      await ocuparClase(esc, C(), 20);

      const respuesta = await autorizar(ctx, cookies.secretaria, alumno, C());

      expect(resumen(respuesta)).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(respuesta)).toEqual({ horas: horarioDeClases([C()]) });
    });
  });

  describe('el aislamiento de la consulta (criterio 21)', () => {
    it('con la sesión de A no aparecen las clases, los entrenadores ni la ocupación de B: con la clase de B llena, la lista de A es la misma', async () => {
      const antes = await clasesEnCurso(ctx, cookies.secretaria, alumno.alumnoId);
      await llenarClase(B(), esc.lunes19B.id, esc.e.planB.id, 20, { ahora: AHORA_020 });
      const otro = await deB();
      await sembrarAutorizada(esc, {
        academia: 'B',
        alumnoId: otro.alumnoId,
        matriculaId: otro.matriculaId,
        claseId: esc.lunes19B.id,
      });

      const despues = await clasesEnCurso(ctx, cookies.secretaria, alumno.alumnoId);

      expect(despues.texto).toBe(antes.texto);
      expect(despues.texto).not.toContain(esc.lunes19B.id);
      expect(despues.texto).not.toContain(esc.e.lunesB.entrenador_id);
    });

    it('un alumnoId de B con la sesión de A responde 404, y la lista de la secretaria de B son solo las clases de B', async () => {
      const alumnoDeB = await deB();

      const ajeno = await clasesEnCurso(ctx, cookies.secretaria, alumnoDeB.alumnoId);
      const propia = consultaEnCursoDe(await clasesEnCurso(ctx, cookies.secretariaB, alumnoDeB.alumnoId));

      expect(resumen(ajeno)).toEqual([404, 'NO_ENCONTRADO']);
      expect(propia.clases.map((clase) => clase.id)).toEqual([esc.lunes19B.id]);
    });
  });
});
