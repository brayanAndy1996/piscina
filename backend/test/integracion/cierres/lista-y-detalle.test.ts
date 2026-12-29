// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 10; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): el detalle del cierre suma `horariosSinClase` a la lista exacta de claves, y `agregada_en` se cambia en `matricula_horarios`. No se quitó ni se cambió nada más.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  cambiarMatricula,
  crearAlumnoDeAsistencia,
  desactivarClase,
  ponerPagoEnVerificacion,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { camposConError, resumen, sembrarClase, sembrarPersona } from '../../utilidades/escenario-clases-particulares';
import {
  CLAVES_DEL_CIERRE,
  detalleCierreApi,
  detalleDe,
  type Escenario017,
  HOY_017,
  listaDe,
  listarCierresApi,
  LUNES_16,
  LUNES_23,
  LUNES_30,
  MARTES_8_DIC,
  prepararEscenarioDe017,
  sembrarCierre,
  sembrarCierresEnMasa,
} from '../../utilidades/escenario-cierres';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { ejecutarComo } from '../../utilidades/base-datos';

// Criterio 11 (prueba obligatoria, HU-41): `GET /api/cierres?desde=&hasta=` responde `{ desde, hasta, cierres, hayMas }`: los de la academia con `fecha` en el rango, de los dos estados, ordenados por fecha, inicio e id, como mucho 500; cada uno con `clasesAfectadas`. Rango por omisión: del primer día del mes en curso a hoy + 92 días; las reglas de extremos
// (un solo extremo: el otro a 123 días), ancho máximo de 366 días y `parametroCrudo` del criterio 16 de la 016. No escribe, no bloquea y no audita.
// Criterio 12 (prueba obligatoria, HU-41): `GET /api/cierres/{id}` responde `{ cierre, clases, clasesParticulares }`: cada clase afectada (`id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin`, `entrenador { nombres, apellidos }`, `alumnos` —`{ id, nombres, apellidos, pagoPendiente }`, por apellidos, nombres e id—), ordenadas por hora y nivel; y cada particular afectada (`id`, `fecha`,
// `horaInicio`, `horaFin`, `estado`, la persona y el entrenador). Sin DNI, ficha médica, apoderado ni contacto. Un cierre `ANULADO` responde sus datos con `clases` y `clasesParticulares` vacías. No escribe ni audita.
// Lecturas estrictas elegidas: (1) `clasesAfectadas` es el número de clases afectadas (0 para un cierre anulado); (2) el «ahora» por defecto es el 11/11/2026, así que el rango por omisión es 2026-11-01 a 2027-02-11; (3) un cierre `ANULADO` y uno vigente en la misma franja se ordenan por id; (4) la lista no admite otros parámetros (400);
// (5) las particulares afectadas se comparan como conjunto (la spec no fija su orden) y la persona y el entrenador se buscan por su nombre en el JSON (la spec no fija las claves); (6) una matrícula entra como afectada si su `creado_en` y su `matricula_clases.agregada_en` son anteriores a la ocurrencia (se prueba con días de diferencia).

const HORA = (valor: string) => (texto: string) => texto.slice(0, 5) === valor;

describe('la lista y el detalle de los cierres (criterios 11 y 12)', () => {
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
  });

  const A = () => esc.e.A.id;
  const lista = async (consulta = '') => {
    const respuesta = await listarCierresApi(ctx, esc.cookies.admin, consulta);
    expect(respuesta.status, `${consulta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['cierres', 'desde', 'hasta', 'hayMas']);
    return listaDe(respuesta);
  };
  const ids = (resultado: { cierres: { id: string }[] }) => resultado.cierres.map((cierre) => cierre.id);
  const detalle = async (id: string) => detalleDe(await detalleCierreApi(ctx, esc.cookies.admin, id));

  it('el reloj del escenario es el 11/11/2026 en Lima', () => {
    expect(HOY_017).toBe('2026-11-11');
  });

  describe('la lista: el rango por omisión', () => {
    it('va del primer día del mes en curso a hoy + 92 días, con los dos extremos incluidos y de los dos estados', async () => {
      const antes = await sembrarCierre(esc, { fecha: '2026-10-31', todoElDia: true });
      const primero = await sembrarCierre(esc, { fecha: '2026-11-01', todoElDia: true });
      const hoy = await sembrarCierre(esc, { fecha: HOY_017, horaInicio: '08:00', horaFin: '09:00' });
      const anulado = await sembrarCierre(esc, { fecha: LUNES_16, estado: 'ANULADO' });
      const ultimo = await sembrarCierre(esc, { fecha: '2027-02-11', todoElDia: true });
      const despues = await sembrarCierre(esc, { fecha: '2027-02-12', todoElDia: true });

      const resultado = await lista();

      expect([resultado.desde, resultado.hasta]).toEqual(['2026-11-01', '2027-02-11']);
      expect(ids(resultado)).toEqual([primero.id, hoy.id, anulado.id, ultimo.id]);
      expect(ids(resultado)).not.toContain(antes.id);
      expect(ids(resultado)).not.toContain(despues.id);
      expect(resultado.hayMas).toBe(false);
      expect(resultado.cierres.map((cierre) => cierre.estado)).toEqual(['VIGENTE', 'VIGENTE', 'ANULADO', 'VIGENTE']);
    });

    it('cada elemento trae las claves de cierreSchema y clasesAfectadas, y la academia no ve los cierres de otra', async () => {
      await sembrarCierre(esc, {
        fecha: LUNES_23,
        horaInicio: '18:00',
        horaFin: '19:00',
        detalle: 'Cambio del filtro',
      });
      await sembrarCierre(esc, { academia: 'B', fecha: LUNES_30 });

      const resultado = await lista();

      expect(resultado.cierres).toHaveLength(1);
      const [cierre] = resultado.cierres;
      expect(Object.keys(cierre ?? {}).sort()).toEqual(
        [...CLAVES_DEL_CIERRE, 'clasesAfectadas', 'clasesSinRecuperacion'].sort(),
      );
      expect(cierre).toMatchObject({
        fecha: LUNES_23,
        todoElDia: false,
        motivo: 'FERIADO',
        detalle: 'Cambio del filtro',
        estado: 'VIGENTE',
        anulacion: null,
      });
    });

    it('sin cierres, la lista está vacía y no hay más', async () => {
      const resultado = await lista();

      expect(resultado.cierres).toEqual([]);
      expect(resultado.hayMas).toBe(false);
    });
  });

  describe('la lista: las clases afectadas que cuenta', () => {
    it('cuenta las clases activas del día de la semana de la fecha que caen en el cierre, y 0 con el cierre anulado', async () => {
      // Los lunes de A: 08:00, 17:00, 18:00 (BASICO e INTERMEDIO) y 19:00.
      const todoElDia = await sembrarCierre(esc, { fecha: LUNES_23, todoElDia: true });
      const franja = await sembrarCierre(esc, { fecha: LUNES_30, horaInicio: '18:00', horaFin: '19:00' });
      const sinClases = await sembrarCierre(esc, { fecha: '2026-11-22', todoElDia: true });
      const anulado = await sembrarCierre(esc, { fecha: '2026-11-16', estado: 'ANULADO', todoElDia: true });
      const martes = await sembrarCierre(esc, { fecha: MARTES_8_DIC, todoElDia: true });

      const porId = new Map((await lista('?desde=2026-11-01&hasta=2026-12-31')).cierres.map((c) => [c.id, c]));

      expect(porId.get(todoElDia.id)?.clasesAfectadas).toBe(5);
      expect(porId.get(franja.id)?.clasesAfectadas).toBe(2);
      expect(porId.get(sinClases.id)?.clasesAfectadas).toBe(0);
      expect(porId.get(anulado.id)?.clasesAfectadas).toBe(0);
      expect(porId.get(martes.id)?.clasesAfectadas).toBe(2);
    });

    it('una clase desactivada no cuenta', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, todoElDia: true });
      await desactivarClase(A(), esc.lunes19.id);

      const resultado = await lista('?desde=2026-11-01&hasta=2026-12-31');

      expect(resultado.cierres.find((c) => c.id === cierre.id)?.clasesAfectadas).toBe(4);
    });
  });

  describe('la lista: un solo extremo y el ancho del rango (como la 016)', () => {
    it('solo `desde`: el `hasta` es desde + 123 días', async () => {
      const dentro = await sembrarCierre(esc, { fecha: '2027-04-03', todoElDia: true });
      const fuera = await sembrarCierre(esc, { fecha: '2027-04-04', todoElDia: true });
      const antes = await sembrarCierre(esc, { fecha: '2026-11-30', todoElDia: true });

      const resultado = await lista('?desde=2026-12-01');

      expect([resultado.desde, resultado.hasta]).toEqual(['2026-12-01', '2027-04-03']);
      expect(ids(resultado)).toEqual([dentro.id]);
      expect(ids(resultado)).not.toContain(fuera.id);
      expect(ids(resultado)).not.toContain(antes.id);
    });

    it('solo `hasta`: el `desde` es hasta − 123 días', async () => {
      const dentro = await sembrarCierre(esc, { fecha: '2026-07-31', todoElDia: true });
      const fuera = await sembrarCierre(esc, { fecha: '2026-07-30', todoElDia: true });
      const despues = await sembrarCierre(esc, { fecha: '2026-12-02', todoElDia: true });

      const resultado = await lista('?hasta=2026-12-01');

      expect([resultado.desde, resultado.hasta]).toEqual(['2026-07-31', '2026-12-01']);
      expect(ids(resultado)).toEqual([dentro.id]);
      expect(ids(resultado)).not.toContain(fuera.id);
      expect(ids(resultado)).not.toContain(despues.id);
    });

    it('el mismo día es un rango válido; un `hasta` anterior al `desde` es 400 en `hasta`', async () => {
      const dia = await lista('?desde=2026-12-15&hasta=2026-12-15');
      const invertido = await listarCierresApi(ctx, esc.cookies.admin, '?desde=2026-12-15&hasta=2026-12-14');

      expect([dia.desde, dia.hasta]).toEqual(['2026-12-15', '2026-12-15']);
      expect(resumen(invertido)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(invertido)).toEqual(['hasta']);
    });

    it('con 366 días de diferencia se acepta y con 367 es 400 en `hasta`, también con un año bisiesto de por medio', async () => {
      const permitido = await lista('?desde=2026-01-01&hasta=2027-01-02');
      const demasiado = await listarCierresApi(ctx, esc.cookies.admin, '?desde=2026-01-01&hasta=2027-01-03');
      const bisiesto = await lista('?desde=2027-03-01&hasta=2028-03-01');
      const bisiestoDeMas = await listarCierresApi(ctx, esc.cookies.admin, '?desde=2027-03-01&hasta=2028-03-02');

      expect([permitido.desde, permitido.hasta]).toEqual(['2026-01-01', '2027-01-02']);
      expect(resumen(demasiado)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(demasiado)).toEqual(['hasta']);
      expect([bisiesto.desde, bisiesto.hasta]).toEqual(['2027-03-01', '2028-03-01']);
      expect(resumen(bisiestoDeMas)).toEqual([400, 'SOLICITUD_INVALIDA']);
    });

    it('con el año 9999 el ancho se mide en días y no como texto', async () => {
      const justo = await lista('?desde=9998-12-30&hasta=9999-12-31');
      const demasiado = await listarCierresApi(ctx, esc.cookies.admin, '?desde=9998-12-29&hasta=9999-12-31');

      expect([justo.desde, justo.hasta]).toEqual(['9998-12-30', '9999-12-31']);
      expect(resumen(demasiado)).toEqual([400, 'SOLICITUD_INVALIDA']);
    });
  });

  describe('la lista: el orden y el máximo', () => {
    it('ordena por fecha, hora de inicio e id (un cierre anulado en la misma franja se ordena por id)', async () => {
      const tarde = await sembrarCierre(esc, { fecha: LUNES_30, horaInicio: '15:00', horaFin: '16:00' });
      const temprano = await sembrarCierre(esc, { fecha: LUNES_30, horaInicio: '09:00', horaFin: '10:00' });
      const otroDia = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '19:00', horaFin: '20:00' });
      const anulado = await sembrarCierre(esc, {
        fecha: LUNES_30,
        horaInicio: '12:00',
        horaFin: '13:00',
        estado: 'ANULADO',
      });
      const vigente = await sembrarCierre(esc, { fecha: LUNES_30, horaInicio: '12:00', horaFin: '13:00' });

      const resultado = await lista();

      const mismaFranja = [anulado.id, vigente.id].sort();
      expect(ids(resultado)).toEqual([otroDia.id, temprano.id, ...mismaFranja, tarde.id]);
    });

    it('como mucho 500: con 501 trae 500 y `hayMas`, y con 500 no', async () => {
      await sembrarCierresEnMasa(esc, 501);

      const mucho = await lista('?desde=2027-01-01&hasta=2027-12-31');

      expect(mucho.cierres).toHaveLength(500);
      expect(mucho.hayMas).toBe(true);
      const fechas = mucho.cierres.map((cierre) => `${cierre.fecha} ${cierre.horaInicio ?? ''}`);
      expect(fechas).toEqual([...fechas].sort());

      await ejecutarComo('propietario', 'TRUNCATE recuperaciones_cierre, cierres');
      await sembrarCierresEnMasa(esc, 500);
      const justo = await lista('?desde=2027-01-01&hasta=2027-12-31');
      expect(justo.cierres).toHaveLength(500);
      expect(justo.hayMas).toBe(false);
    });
  });

  describe('la lista: los parámetros', () => {
    it.each([
      ['`desde` repetido', '?desde=2026-12-01&desde=2026-12-02', 'desde'],
      ['`hasta` repetido', '?hasta=2026-12-01&hasta=2026-12-02', 'hasta'],
      ['`desde` con corchetes', '?desde[]=2026-12-01', 'desde'],
      ['`hasta` con objeto', '?hasta[x]=2026-12-01', 'hasta'],
    ])('%s es 400 en ese campo', async (_nombre, consulta, campo) => {
      const respuesta = await listarCierresApi(ctx, esc.cookies.admin, consulta);

      expect(resumen(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta)).toContain(campo);
      expect(respuesta.body?.['cierres']).toBeUndefined();
    });

    it.each([
      ['una fecha que no existe', '?desde=2026-02-30'],
      ['una fecha con otra forma', '?desde=15/12/2026'],
      ['una fecha vacía', '?hasta='],
      ['un parámetro que la API no define', '?foo=1'],
      ['una academia en la dirección', '?academiaId=00000000-0000-4000-8000-000000000001'],
      ['`__proto__` como parámetro', '?__proto__=1'],
    ])('%s es 400', async (_nombre, consulta) => {
      const respuesta = await listarCierresApi(ctx, esc.cookies.admin, consulta);

      expect(resumen(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
    });
  });

  describe('la lista y el detalle son lecturas', () => {
    it('no escriben, no cambian ninguna fila y no auditan, con o sin filtros', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, todoElDia: true });
      await sembrarCierre(esc, { fecha: LUNES_30, estado: 'ANULADO' });
      const antes = JSON.stringify(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]));
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      await lista();
      await lista('?desde=2026-12-01');
      await listarCierresApi(ctx, esc.cookies.admin, '?desde=2026-12-15&hasta=2026-12-01');
      await detalle(cierre.id);

      expect(JSON.stringify(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]))).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
    });
  });

  describe('el detalle: las clases afectadas y sus alumnos', () => {
    it('responde { cierre, clases, clasesParticulares, horariosSinClase } con las clases de ese día y hora, ordenadas por hora y nivel, con el entrenador', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, todoElDia: true });

      const resultado = await detalle(cierre.id);

      expect(Object.keys(resultado).sort()).toEqual(['cierre', 'clases', 'clasesParticulares', 'horariosSinClase']);
      expect(Object.keys(resultado.cierre).sort()).toEqual(CLAVES_DEL_CIERRE);
      expect(resultado.cierre).toMatchObject({ id: cierre.id, fecha: LUNES_23, todoElDia: true, estado: 'VIGENTE' });
      expect(resultado.clases.map((clase) => clase.id)).toEqual([
        esc.e.lunes08.id,
        esc.e.lunes17.id,
        esc.e.lunes.id,
        esc.e.intermedioLunes.id,
        esc.lunes19.id,
      ]);
      const [primera, , tercera] = resultado.clases;
      expect(primera).toMatchObject({ id: esc.e.lunes08.id, nivel: 'BASICO', diaSemana: 1, alumnos: [] });
      expect(HORA('08:00')(primera?.horaInicio ?? '')).toBe(true);
      expect(HORA('09:00')(primera?.horaFin ?? '')).toBe(true);
      expect(tercera).toMatchObject({
        id: esc.e.lunes.id,
        nivel: 'BASICO',
        diaSemana: 1,
        entrenador: { nombres: esc.e.entrenadorA.nombres, apellidos: esc.e.entrenadorA.apellidos },
      });
      expect(resultado.clasesParticulares).toEqual([]);
    });

    it('una franja trae solo las clases que caen dentro, y un martes trae las del martes', async () => {
      const franja = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '17:00', horaFin: '19:00' });
      const martes = await sembrarCierre(esc, { fecha: MARTES_8_DIC, horaInicio: '08:00', horaFin: '09:00' });

      const delLunes = await detalle(franja.id);
      const delMartes = await detalle(martes.id);

      expect(delLunes.clases.map((clase) => clase.id)).toEqual([
        esc.e.lunes17.id,
        esc.e.lunes.id,
        esc.e.intermedioLunes.id,
      ]);
      expect(delMartes.clases.map((clase) => clase.id)).toEqual([esc.martes08.id]);
    });

    it('una clase desactivada no aparece', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '19:00', horaFin: '20:00' });
      await desactivarClase(A(), esc.lunes19.id);

      const resultado = await detalle(cierre.id);

      expect(resultado.clases).toEqual([]);
    });

    it('los alumnos afectados salen por apellidos, nombres e id, con las claves { id, nombres, apellidos, pagoPendiente }', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '18:00', horaFin: '19:00' });
      const beatriz = await crearAlumnoDeAsistencia(ctx, esc, { nombres: 'Beatriz', apellidos: 'Zegarra Ruiz' });
      const ana1 = await crearAlumnoDeAsistencia(ctx, esc, { nombres: 'Ana', apellidos: 'Zegarra Ruiz' });
      const ana2 = await crearAlumnoDeAsistencia(ctx, esc, { nombres: 'Ana', apellidos: 'Zegarra Ruiz' });
      const carlos = await crearAlumnoDeAsistencia(ctx, esc, { nombres: 'Carlos', apellidos: 'Aguirre Sol' });

      const resultado = await detalle(cierre.id);

      const clase = resultado.clases.find((c) => c.id === esc.e.lunes.id);
      const mismos = [ana1.alumnoId, ana2.alumnoId].sort();
      expect(clase?.alumnos.map((alumno) => alumno.id)).toEqual([carlos.alumnoId, ...mismos, beatriz.alumnoId]);
      for (const alumno of clase?.alumnos ?? []) {
        expect(Object.keys(alumno).sort()).toEqual(['apellidos', 'id', 'nombres', 'pagoPendiente']);
        expect(alumno.pagoPendiente).toBe(false);
      }
      expect(clase?.alumnos[0]).toMatchObject({ nombres: 'Carlos', apellidos: 'Aguirre Sol' });
      expect(resultado.clases.find((c) => c.id === esc.e.intermedioLunes.id)?.alumnos).toEqual([]);
    });

    it('un alumno con la matrícula RESERVADA por un Yape pendiente aparece con pagoPendiente verdadero', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '18:00', horaFin: '19:00' });
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { nombres: 'Rita', apellidos: 'Quispe Mamani' });
      await ponerPagoEnVerificacion(esc, alumno);

      const resultado = await detalle(cierre.id);

      const afectado = resultado.clases
        .find((c) => c.id === esc.e.lunes.id)
        ?.alumnos.find((a) => a.id === alumno.alumnoId);
      expect(afectado).toMatchObject({ nombres: 'Rita', apellidos: 'Quispe Mamani', pagoPendiente: true });
    });

    it.each([
      ['FINALIZADA', 'FINALIZADA'],
      ['CANCELADA', 'CANCELADA'],
    ])('un alumno con la matrícula %s no es afectado', async (_nombre, estado) => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '18:00', horaFin: '19:00' });
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      await cambiarMatricula(A(), alumno.matriculaId, { estado });

      const resultado = await detalle(cierre.id);

      expect(resultado.clases.find((c) => c.id === esc.e.lunes.id)?.alumnos).toEqual([]);
    });

    it('un alumno con la matrícula de otro mes no es afectado, y uno de B nunca aparece', async () => {
      const diciembre = await sembrarCierre(esc, { fecha: '2026-12-07', horaInicio: '18:00', horaFin: '19:00' });
      const noviembre = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '18:00', horaFin: '19:00' });
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      await crearAlumnoDeAsistencia(ctx, esc, { academia: 'B' });

      const deDiciembre = await detalle(diciembre.id);
      const deNoviembre = await detalle(noviembre.id);

      expect(deDiciembre.clases.find((c) => c.id === esc.e.lunes.id)?.alumnos).toEqual([]);
      expect(deNoviembre.clases.find((c) => c.id === esc.e.lunes.id)?.alumnos.map((a) => a.id)).toEqual([
        alumno.alumnoId,
      ]);
    });

    it('un alumno cuya matrícula se creó después de la ocurrencia, o cuya clase se agregó después, no es afectado', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '18:00', horaFin: '19:00' });
      const normal = await crearAlumnoDeAsistencia(ctx, esc, {
        matriculaCreadaEn: new Date('2026-11-22T15:00:00.000Z'),
      });
      const creadaDespues = await crearAlumnoDeAsistencia(ctx, esc, {
        matriculaCreadaEn: new Date('2026-11-24T15:00:00.000Z'),
      });
      const agregadaDespues = await crearAlumnoDeAsistencia(ctx, esc);
      const agregadaAntes = await crearAlumnoDeAsistencia(ctx, esc);
      await ejecutarComo(
        'propietario',
        'UPDATE matricula_horarios SET agregada_en = $3::timestamptz WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
        [A(), agregadaDespues.matriculaId, '2026-11-24T15:00:00.000Z'],
        { academiaId: A() },
      );
      await ejecutarComo(
        'propietario',
        'UPDATE matricula_horarios SET agregada_en = $3::timestamptz WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
        [A(), agregadaAntes.matriculaId, '2026-11-20T15:00:00.000Z'],
        { academiaId: A() },
      );

      const resultado = await detalle(cierre.id);

      const alumnos = resultado.clases.find((c) => c.id === esc.e.lunes.id)?.alumnos.map((a) => a.id) ?? [];
      expect(alumnos.sort()).toEqual([normal.alumnoId, agregadaAntes.alumnoId].sort());
      expect(alumnos).not.toContain(creadaDespues.alumnoId);
      expect(alumnos).not.toContain(agregadaDespues.alumnoId);
    });

    it('no trae DNI, ficha médica, apoderado ni contacto de los alumnos ni del entrenador', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '18:00', horaFin: '19:00' });
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { conApoderado: true });

      const respuesta = await detalleCierreApi(ctx, esc.cookies.admin, cierre.id);

      const texto = respuesta.texto;
      expect(texto).toContain(alumno.alumnoId);
      expect(texto).not.toContain(alumno.dni);
      expect(texto).not.toContain(esc.e.entrenadorA.dni);
      expect(texto.toLowerCase()).not.toMatch(/dni|apoderado|ficha|medic|telefono|celular|correo|email|direccion/);
    });
  });

  describe('el detalle: las particulares afectadas', () => {
    it('trae las CREADA, AUTORIZADA y PAGADA cuya franja se cruza con el cierre, con la persona y el entrenador, y deja fuera las demás', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, horaInicio: '10:00', horaFin: '12:00' });
      const persona = await sembrarPersona(A(), { nombres: 'Valeria', apellidos: 'Mendoza Salas' });
      const autorizada = await sembrarClase(esc, {
        alumnoId: persona.id,
        fecha: LUNES_23,
        horaInicio: '10:00',
        estado: 'AUTORIZADA',
      });
      const pagada = await sembrarClase(esc, {
        alumnoId: persona.id,
        fecha: LUNES_23,
        horaInicio: '11:00',
        estado: 'PAGADA',
      });
      const otra = await sembrarPersona(A(), { nombres: 'Lucero', apellidos: 'Pinedo Rios' });
      const creada = await sembrarClase(esc, {
        alumnoId: otra.id,
        fecha: LUNES_23,
        horaInicio: '10:30',
        estado: 'CREADA',
        entrenadorId: esc.entrenadorA2.id,
      });
      const antes = await sembrarClase(esc, {
        alumnoId: persona.id,
        fecha: LUNES_23,
        horaInicio: '09:00',
        estado: 'AUTORIZADA',
      });
      const despues = await sembrarClase(esc, {
        alumnoId: persona.id,
        fecha: LUNES_23,
        horaInicio: '12:00',
        estado: 'AUTORIZADA',
      });
      const cancelada = await sembrarClase(esc, {
        alumnoId: otra.id,
        fecha: LUNES_23,
        horaInicio: '11:30',
        estado: 'CANCELADA',
        entrenadorId: esc.entrenadorA2.id,
      });
      const otroDia = await sembrarClase(esc, {
        alumnoId: persona.id,
        fecha: LUNES_30,
        horaInicio: '10:00',
        estado: 'AUTORIZADA',
      });

      const resultado = await detalle(cierre.id);

      const idsAfectadas = resultado.clasesParticulares.map((clase) => clase['id']);
      expect([...idsAfectadas].sort()).toEqual([autorizada.id, pagada.id, creada.id].sort());
      for (const fuera of [antes, despues, cancelada, otroDia]) expect(idsAfectadas).not.toContain(fuera.id);
      const delAutorizada = resultado.clasesParticulares.find((clase) => clase['id'] === autorizada.id);
      expect(delAutorizada).toMatchObject({ fecha: LUNES_23, estado: 'AUTORIZADA' });
      expect(String(delAutorizada?.['horaInicio'] as string).slice(0, 5)).toBe('10:00');
      expect(String(delAutorizada?.['horaFin'] as string).slice(0, 5)).toBe('11:00');
      const texto = JSON.stringify(delAutorizada);
      expect(texto).toContain('Valeria');
      expect(texto).toContain('Mendoza Salas');
      expect(texto).toContain(esc.e.entrenadorA.nombres);
      expect(texto).toContain(esc.e.entrenadorA.apellidos);
      expect(texto).not.toContain(persona.dni);
    });

    it('una particular de otra academia nunca aparece', async () => {
      const cierre = await sembrarCierre(esc, { fecha: LUNES_23, todoElDia: true });
      const deB = await sembrarClase(esc, {
        academia: 'B',
        fecha: LUNES_23,
        horaInicio: '10:00',
        estado: 'AUTORIZADA',
      });

      const resultado = await detalle(cierre.id);

      expect(resultado.clasesParticulares.map((clase) => clase['id'])).not.toContain(deB.id);
    });
  });

  describe('el detalle de un cierre anulado', () => {
    it('responde sus datos con la anulación y con `clases` y `clasesParticulares` vacías, aunque haya alumnos y particulares en esa franja', async () => {
      const cierre = await sembrarCierre(esc, {
        fecha: LUNES_23,
        horaInicio: '18:00',
        horaFin: '19:00',
        estado: 'ANULADO',
      });
      await crearAlumnoDeAsistencia(ctx, esc);
      await sembrarClase(esc, {
        fecha: LUNES_23,
        horaInicio: '18:00',
        estado: 'AUTORIZADA',
        entrenadorId: esc.entrenadorA2.id,
      });

      const resultado = await detalle(cierre.id);

      expect(resultado.cierre).toMatchObject({ id: cierre.id, estado: 'ANULADO' });
      expect(resultado.cierre.anulacion).toMatchObject({ motivo: 'Se anuló para la prueba' });
      expect(resultado.clases).toEqual([]);
      expect(resultado.clasesParticulares).toEqual([]);
    });
  });
});
