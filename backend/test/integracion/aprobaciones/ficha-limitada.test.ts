// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { edadEnFecha, fichaDelEntrenadorSchema } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  CLAVES_DE_LA_CLASE_DE_LA_FICHA,
  crearAlumnoDe012,
  crearAlumnoSinFicha,
  HOY_012,
  MES_012,
  MES_ANTERIOR_012,
} from '../../utilidades/escenario-entrenador';
import { clavesDe, grabarSentencias, pedirCrudo } from '../../utilidades/escenario-panel';
import {
  type Escenario041,
  fichaDe041,
  rutaMiAlumno,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// 041a, criterio 3 (crítico; D-43, RN-21, P-1): `GET /api/mis-alumnos/{id}` responde con `fichaDelEntrenadorSchema`, estricto: `hoy`, `mesesDeAsistencia`,
// `alumno` (`id`, `nombres`, `apellidos`, `edad`, `nivel`, `foto`), `fichaMedica` (`alergias`, `enfermedades`, `medicamentos`; o `null`), `apoderado`
// (`nombres`, `apellidos`; o `null`) y `clases` (las de E1 en la matrícula de M; `[]` si no es de sus clases). Claves exactas para X1 y X2, un adulto sin
// apoderado, un menor con todo y un alumno sin ficha médica. La API lee de la base solo esas columnas.

const CLAVES_DE_LA_FICHA = ['alumno', 'apoderado', 'clases', 'fichaMedica', 'hoy', 'mesesDeAsistencia'];
const CLAVES_DEL_ALUMNO = ['apellidos', 'edad', 'foto', 'id', 'nivel', 'nombres'];
const CLAVES_DE_LA_FICHA_MEDICA = ['alergias', 'enfermedades', 'medicamentos'];
const CLAVES_DEL_APODERADO = ['apellidos', 'nombres'];
const NACIMIENTO_DEL_ESCENARIO = '2014-03-10';

interface Ficha {
  hoy: string;
  mesesDeAsistencia: string[];
  alumno: { id: string; nombres: string; apellidos: string; edad: number; nivel: string; foto: string | null };
  fichaMedica: Record<string, string | null> | null;
  apoderado: Record<string, string> | null;
  clases: { id: string }[];
}

describe('la ficha limitada del alumno (041a, criterio 3)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let cookie: string;
  let adulto: AlumnoDeAsistencia;
  let conTodo: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    adulto = await crearAlumnoDe012(esc, {
      claseIds: [esc.c2.id],
      fechaNacimiento: '1990-06-15',
      nombres: 'Bruno',
      apellidos: 'AdultoZq',
    });
    conTodo = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1b.id, esc.c1.id, esc.c2.id],
      conApoderado: true,
      fechaNacimiento: '2013-08-17',
      nombres: 'Ana',
      apellidos: 'MenorZq',
    });
    await ejecutarComo(
      'propietario',
      `UPDATE fichas_medicas SET tipo_sangre = 'O_NEGATIVO'::tipo_sangre, alergias = 'ALERGIA-TODO', enfermedades = 'ENFERMEDAD-TODO',
              medicamentos = 'MEDICAMENTO-TODO', seguro = 'SEGURO-TODO', contacto_emergencia_nombre = 'CONTACTO-TODO',
              contacto_emergencia_telefono = 'TELEFONO-TODO' WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [esc.e.A.id, conTodo.alumnoId],
      { academiaId: esc.e.A.id },
    );
    cookie = sesiones041(ctx, esc).e1;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (id: string) => pedirCrudo(ctx.app, 'GET', rutaMiAlumno(id), { cookie });

  async function fichaDe(id: string): Promise<Ficha> {
    const respuesta = await pedir(id);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as unknown as Ficha;
  }

  async function apoderadoDe(alumnoId: string): Promise<{ nombres: string; apellidos: string }> {
    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT nombres, apellidos FROM apoderados WHERE academia_id = $1::uuid AND alumno_id = $2::uuid',
      [esc.e.A.id, alumnoId],
      { academiaId: esc.e.A.id },
    );
    return rows[0] as { nombres: string; apellidos: string };
  }

  /** Las claves exactas de la ficha a toda profundidad. */
  function comprobarClaves(ficha: Ficha): void {
    expect(Object.keys(ficha).sort()).toEqual(CLAVES_DE_LA_FICHA);
    expect(Object.keys(ficha.alumno).sort()).toEqual(CLAVES_DEL_ALUMNO);
    if (ficha.fichaMedica !== null) {
      expect(Object.keys(ficha.fichaMedica).sort()).toEqual(CLAVES_DE_LA_FICHA_MEDICA);
    }
    if (ficha.apoderado !== null) expect(Object.keys(ficha.apoderado).sort()).toEqual(CLAVES_DEL_APODERADO);
    for (const clase of ficha.clases) expect(Object.keys(clase).sort()).toEqual(CLAVES_DE_LA_CLASE_DE_LA_FICHA);
    const esperadas = new Set([
      ...CLAVES_DE_LA_FICHA,
      ...CLAVES_DEL_ALUMNO,
      ...(ficha.fichaMedica === null ? [] : CLAVES_DE_LA_FICHA_MEDICA),
      ...(ficha.apoderado === null ? [] : CLAVES_DEL_APODERADO),
      ...(ficha.clases.length === 0 ? [] : CLAVES_DE_LA_CLASE_DE_LA_FICHA),
    ]);
    expect(clavesDe(ficha)).toEqual([...esperadas].sort());
  }

  it('X1 (de su clase): claves exactas, su ficha médica de tres datos, el apoderado con nombre y apellido y su clase', async () => {
    const ficha = await fichaDe(esc.x1.alumnoId);

    comprobarClaves(ficha);
    expect(ficha.hoy).toBe(HOY_012);
    expect(ficha.mesesDeAsistencia).toEqual([MES_012, MES_ANTERIOR_012]);
    expect(ficha.alumno).toEqual({
      id: esc.x1.alumnoId,
      nombres: 'Ximena',
      apellidos: 'Primera Zq',
      edad: edadEnFecha(NACIMIENTO_DEL_ESCENARIO, HOY_012),
      nivel: 'AVANZADO',
      foto: null,
    });
    expect(ficha.fichaMedica).toEqual(fichaDe041('X1'));
    expect(ficha.apoderado).toEqual(await apoderadoDe(esc.x1.alumnoId));
    expect(ficha.clases).toEqual([
      { id: esc.c1.id, nivel: 'AVANZADO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
    ]);
  });

  it('X2 (de la clase de E2): las mismas claves y datos, con `clases: []`', async () => {
    const ficha = await fichaDe(esc.x2.alumnoId);

    comprobarClaves(ficha);
    expect(ficha.alumno).toMatchObject({ id: esc.x2.alumnoId, nombres: 'Xavier', apellidos: 'Segunda Zq' });
    expect(ficha.fichaMedica).toEqual(fichaDe041('X2'));
    expect(ficha.apoderado).toEqual(await apoderadoDe(esc.x2.alumnoId));
    expect(ficha.clases).toEqual([]);
  });

  it('un adulto sin apoderado: `apoderado: null` y el resto de las claves', async () => {
    const ficha = await fichaDe(adulto.alumnoId);

    comprobarClaves(ficha);
    expect(ficha.apoderado).toBeNull();
    expect(ficha.fichaMedica, 'tiene la ficha médica de la inscripción').not.toBeNull();
    expect(ficha.alumno.edad).toBe(edadEnFecha('1990-06-15', HOY_012));
    expect(ficha.clases).toEqual([]);
  });

  it('un menor con todo: solo los tres datos médicos y el nombre del apoderado, y solo las clases de E1, por día y hora', async () => {
    const respuesta = await pedir(conTodo.alumnoId);
    const ficha = await fichaDe(conTodo.alumnoId);

    comprobarClaves(ficha);
    expect(ficha.fichaMedica).toEqual({
      alergias: 'ALERGIA-TODO',
      enfermedades: 'ENFERMEDAD-TODO',
      medicamentos: 'MEDICAMENTO-TODO',
    });
    expect(ficha.apoderado).toEqual(await apoderadoDe(conTodo.alumnoId));
    expect(ficha.clases.map((clase) => clase.id)).toEqual([esc.c1.id, esc.c1b.id]);
    for (const prohibido of ['SEGURO-TODO', 'CONTACTO-TODO', 'TELEFONO-TODO', 'O_NEGATIVO', 'esMenor', 'parentesco']) {
      expect(respuesta.texto, prohibido).not.toContain(prohibido);
    }
  });

  it('un alumno sin ficha médica, de su clase o no: `fichaMedica: null`', async () => {
    const propio = await crearAlumnoSinFicha(esc, { claseIds: [esc.c1.id], nombres: 'Sin', apellidos: 'FichaUnoZq' });
    const ajeno = await crearAlumnoSinFicha(esc, { claseIds: [esc.c2.id], nombres: 'Sin', apellidos: 'FichaDosZq' });

    for (const [alumno, clases] of [
      [propio, [esc.c1.id]],
      [ajeno, []],
    ] as const) {
      const ficha = await fichaDe(alumno.alumnoId);

      comprobarClaves(ficha);
      expect(ficha.fichaMedica).toBeNull();
      expect(ficha.apoderado).toBeNull();
      expect(ficha.clases.map((clase) => clase.id)).toEqual(clases);
    }
  });

  it('las respuestas cumplen `fichaDelEntrenadorSchema`, que es estricto: una clave de más (las que se quitaron incluidas) lo hace fallar', async () => {
    const ficha = await fichaDe(esc.x1.alumnoId);
    const validacion = fichaDelEntrenadorSchema.safeParse(ficha);
    expect(validacion.success, validacion.error?.message).toBe(true);

    const conClaveDeMas: [string, unknown][] = [
      ['alumno.esMenor', { ...ficha, alumno: { ...ficha.alumno, esMenor: true } }],
      ['alumno.dni', { ...ficha, alumno: { ...ficha.alumno, dni: '12345678' } }],
      ['fichaMedica.tipoSangre', { ...ficha, fichaMedica: { ...ficha.fichaMedica, tipoSangre: 'O_NEGATIVO' } }],
      ['fichaMedica.seguro', { ...ficha, fichaMedica: { ...ficha.fichaMedica, seguro: 'x' } }],
      [
        'fichaMedica.contactoEmergencia',
        { ...ficha, fichaMedica: { ...ficha.fichaMedica, contactoEmergencia: { nombre: 'x', telefono: '1' } } },
      ],
      ['apoderado.telefono', { ...ficha, apoderado: { ...ficha.apoderado, telefono: '1' } }],
      ['apoderado.parentesco', { ...ficha, apoderado: { ...ficha.apoderado, parentesco: 'MADRE' } }],
      ['raíz', { ...ficha, pagos: [] }],
    ];
    for (const [nombre, valor] of conClaveDeMas) {
      expect(fichaDelEntrenadorSchema.safeParse(valor).success, nombre).toBe(false);
    }
  });

  it('la API lee de la base solo esas columnas: ni sangre, seguro ni contacto; del apoderado ni teléfono, parentesco, DNI ni correo; del alumno ni DNI ni contacto', async () => {
    for (const id of [esc.x1.alumnoId, esc.x2.alumnoId, conTodo.alumnoId]) {
      const { resultado, sentencias } = await grabarSentencias(() => pedir(id));
      expect(resultado.status, resultado.texto.slice(0, 300)).toBe(200);
      const lecturas = sentencias.filter((sentencia) => /^\s*(select|with)\b/i.test(sentencia));
      const de = (tabla: string) => lecturas.filter((sentencia) => new RegExp(`\\b${tabla}\\b`).test(sentencia));

      const medicas = de('fichas_medicas');
      expect(medicas.join('\n'), 'control: se lee la ficha médica').toMatch(/\balergias\b/);
      for (const sentencia of medicas) {
        expect(sentencia).not.toMatch(
          /\b(tipo_sangre|seguro|contacto_emergencia_nombre|contacto_emergencia_telefono)\b/,
        );
        expect(sentencia).not.toMatch(/SELECT \*|\w\.\*/i);
      }
      const apoderados = de('apoderados');
      expect(apoderados.join('\n'), 'control: se lee el apoderado').toMatch(/\bapellidos\b/);
      for (const sentencia of apoderados) {
        expect(sentencia).not.toMatch(/\b(telefono|parentesco|dni|correo)\b/);
        expect(sentencia).not.toMatch(/SELECT \*|\w\.\*/i);
      }
      const alumnos = de('alumnos').filter((sentencia) => !/\busuarios\b/.test(sentencia));
      expect(alumnos.length, 'control: se lee al alumno').toBeGreaterThan(0);
      for (const sentencia of alumnos) {
        expect(sentencia).not.toMatch(/\b(dni|telefono|correo|direccion|grado_colegio)\b/);
      }
    }
  });
});
