// spec: 042-edicion-datos-alumno (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conClienteComo, ejecutarComo } from '../../utilidades/base-datos';
import {
  AHORA_042,
  type AlumnoSembrado042,
  cargarContratos042,
  cookie042,
  crearApp042,
  crearEscenario042,
  cuerpoDesde,
  cuerpoValido,
  enviarDatos,
  fotoDeDatos,
  leerDatos,
  pedirDatos,
  respuestaEsperada,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import type { AppInscripciones, EscenarioInscripcion } from '../../utilidades/inscripciones';
import { dniInventado, pedir } from '../../utilidades/usuarios';

// Criterios 5 (leer para editar), 6 (a quién se puede editar) y 7 (dos academias).

let aplicacion: AppInscripciones;
let app: NestExpressApplication;
let e: EscenarioInscripcion;

beforeAll(async () => {
  aplicacion = await crearApp042();
  app = aplicacion.app;
});
afterAll(async () => {
  await aplicacion.app.close();
});
beforeEach(async () => {
  aplicacion.reloj.fijar(AHORA_042);
  e = await crearEscenario042();
});

const secretaria = () => cookie042(e.secretariaA);

/** `UPDATE` directo como dueño, para cambiar lo guardado sin pasar por la API. */
const comoDueno = (academiaId: string, sql: string, parametros: unknown[]) =>
  ejecutarComo('propietario', sql, parametros, { academiaId });

describe('criterio 5: leer para editar', () => {
  it.each([
    ['un mayor con todo', {}],
    ['un menor con apoderado', { menor: true }],
    ['uno sin ficha médica', { sinFicha: true }],
    ['uno sin correo, dirección ni grado', { sinDatosOpcionales: true }],
    ['uno con la contraseña inicial pendiente', { cuenta: 'inicial' as const }],
    ['uno sin cuenta', { cuenta: 'ninguna' as const }],
    ['un alumno vencido', { estado: 'ALUMNO_VENCIDO' as const }],
    ['un alumno inactivo', { estado: 'INACTIVO' as const }],
  ])('criterio 5: el GET de %s devuelve exactamente sus datos', async (_caso, opciones) => {
    const x = await sembrarAlumno042(e, opciones);

    const respuesta = await pedirDatos(app, x.id, secretaria());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toStrictEqual({ ...respuestaEsperada(x), version: expect.any(String) as unknown });
    expect((respuesta.body as { version: string }).version.length).toBeGreaterThan(0);
    for (const secreto of [x.qrToken, x.cuenta?.id, x.tokenSeguimiento, x.codigo]) {
      if (secreto) expect(respuesta.text).not.toContain(secreto);
    }
  });

  it('criterio 5: datosDelAlumnoSchema acepta la respuesta y es estricto', async () => {
    const { datosDelAlumnoSchema } = await cargarContratos042();
    const x = await sembrarAlumno042(e, { menor: true });

    const leidos = await leerDatos(app, x.id, secretaria());

    expect(datosDelAlumnoSchema.safeParse(leidos).success).toBe(true);
    for (const conDeMas of [
      { ...leidos, nivel: 'BASICO' },
      { ...leidos, alumno: { ...leidos.alumno, nivel: 'BASICO' } },
      { ...leidos, fichaMedica: { ...leidos.fichaMedica, extra: null } },
      { ...leidos, apoderado: { ...leidos.apoderado, id: 'x' } },
      { ...leidos, cuenta: { debeCambiarClave: false, id: x.cuenta!.id } },
    ]) {
      expect(datosDelAlumnoSchema.safeParse(conDeMas).success).toBe(false);
    }
  });

  it('criterio 5: hoy es la fecha de Lima, también cuando en UTC ya es el día siguiente', async () => {
    const x = await sembrarAlumno042(e);
    const noche = new Date('2026-11-12T04:30:00.000Z');
    aplicacion.reloj.fijar(noche);

    const leidos = await leerDatos(app, x.id, cookie042(e.secretariaA, noche));

    expect(leidos.hoy).toBe('2026-11-11');
  });

  it('criterio 5: el GET no escribe ni audita, y responde con las filas del alumno bloqueadas por otra transacción', async () => {
    const x = await sembrarAlumno042(e, { menor: true });
    const antes = await fotoDeDatos(e.A.id);

    await conClienteComo('propietario', async (cliente) => {
      await cliente.query('BEGIN');
      try {
        await cliente.query("SELECT set_config('app.academia_id', $1, true)", [e.A.id]);
        for (const [tabla, columna, id] of [
          ['usuarios', 'id', x.cuenta!.id],
          ['alumnos', 'id', x.id],
          ['fichas_medicas', 'alumno_id', x.id],
          ['apoderados', 'alumno_id', x.id],
        ]) {
          await cliente.query(`SELECT 1 FROM ${tabla} WHERE ${columna} = $1::uuid FOR UPDATE`, [id]);
        }
        let temporizador: NodeJS.Timeout | undefined;
        const limite = new Promise<'bloqueado'>((resolver) => {
          temporizador = setTimeout(() => resolver('bloqueado'), 8_000);
        });
        const resultado = await Promise.race([leerDatos(app, x.id, secretaria()), limite]);
        clearTimeout(temporizador);
        expect(resultado, 'el GET no debe bloquear filas').not.toBe('bloqueado');
      } finally {
        await cliente.query('ROLLBACK');
      }
    });

    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  });

  it('criterio 5: la versión no cambia entre lecturas ni con el nivel, la foto o el estado', async () => {
    const x = await sembrarAlumno042(e);
    const primera = (await leerDatos(app, x.id, secretaria())).version;
    expect((await leerDatos(app, x.id, secretaria())).version).toBe(primera);

    for (const cambio of [
      "nivel = 'AVANZADO'",
      "foto_clave = 'academias/x/alumnos/y/foto-otra.jpg'",
      "estado = 'ALUMNO_VENCIDO'",
      "actualizado_en = '2026-11-10T00:00:00Z'",
    ]) {
      await comoDueno(e.A.id, `UPDATE alumnos SET ${cambio} WHERE id = $1::uuid`, [x.id]);
      expect((await leerDatos(app, x.id, secretaria())).version, cambio).toBe(primera);
    }
  });

  it('criterio 5: la versión cambia con cualquier dato editable y vuelve con el dato anterior', async () => {
    const x = await sembrarAlumno042(e, { menor: true });
    const version = async () => (await leerDatos(app, x.id, secretaria())).version;
    const primera = await version();
    const columnas: [string, string, string, string][] = [
      ['alumnos', 'id', 'dni', "'11112222'"],
      ['alumnos', 'id', 'nombres', "'Otra'"],
      ['alumnos', 'id', 'apellidos', "'Persona'"],
      ['alumnos', 'id', 'fecha_nacimiento', "'2013-01-01'"],
      ['alumnos', 'id', 'telefono', "'911000111'"],
      ['alumnos', 'id', 'correo', "'otro@ejemplo.test'"],
      ['alumnos', 'id', 'direccion', "'Jr. Otro 9'"],
      ['alumnos', 'id', 'grado_colegio', "'PRIMARIA_1'"],
      ['fichas_medicas', 'alumno_id', 'tipo_sangre', "'A_NEGATIVO'"],
      ['fichas_medicas', 'alumno_id', 'enfermedades', "'Otra enfermedad'"],
      ['fichas_medicas', 'alumno_id', 'alergias', "'Otra alergia'"],
      ['fichas_medicas', 'alumno_id', 'medicamentos', "'Otro medicamento'"],
      ['fichas_medicas', 'alumno_id', 'seguro', "'Seguro distinto'"],
      ['fichas_medicas', 'alumno_id', 'contacto_emergencia_nombre', "'Otro Contacto'"],
      ['fichas_medicas', 'alumno_id', 'contacto_emergencia_telefono', "'900000001'"],
      ['apoderados', 'alumno_id', 'nombres', "'Raul'"],
      ['apoderados', 'alumno_id', 'apellidos', "'Mendoza'"],
      ['apoderados', 'alumno_id', 'dni', "'33334444'"],
      ['apoderados', 'alumno_id', 'telefono', "'900000002'"],
      ['apoderados', 'alumno_id', 'parentesco', "'PADRE'"],
      ['apoderados', 'alumno_id', 'correo', "'raul@ejemplo.test'"],
    ];

    for (const [tabla, llave, columna, valor] of columnas) {
      const { rows } = await comoDueno(e.A.id, `SELECT ${columna}::text AS v FROM ${tabla} WHERE ${llave} = $1::uuid`, [
        x.id,
      ]);
      await comoDueno(e.A.id, `UPDATE ${tabla} SET ${columna} = ${valor} WHERE ${llave} = $1::uuid`, [x.id]);
      expect(await version(), `${tabla}.${columna}`).not.toBe(primera);
      await comoDueno(e.A.id, `UPDATE ${tabla} SET ${columna} = $2 WHERE ${llave} = $1::uuid`, [
        x.id,
        (rows[0] as { v: string }).v,
      ]);
      expect(await version(), `${tabla}.${columna} restaurado`).toBe(primera);
    }
  });
});

describe('criterio 6: a quién se puede editar', () => {
  it.each(['ALUMNO_ACTIVO', 'ALUMNO_VENCIDO', 'INACTIVO'] as const)(
    'criterio 6: un alumno %s se lee y se edita, sin cambiar de estado',
    async (estado) => {
      const x = await sembrarAlumno042(e, { estado });
      const leidos = await leerDatos(app, x.id, secretaria());

      const respuesta = await enviarDatos(
        app,
        x.id,
        cuerpoDesde(leidos, { alumno: { telefono: '911222333' } }),
        secretaria(),
      );

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
      const { rows } = await comoDueno(
        e.A.id,
        'SELECT a.estado::text AS alumno, u.estado::text AS cuenta FROM alumnos a JOIN usuarios u ON u.id = a.usuario_id WHERE a.id = $1::uuid',
        [x.id],
      );
      expect(rows).toEqual([{ alumno: estado, cuenta: 'ACTIVO' }]);
    },
  );

  it('criterio 6: un id que no es UUID, uno inexistente, uno de B y un CLIENTE dan el mismo 404 de la 008, byte a byte', async () => {
    const deB = await sembrarAlumno042(e, { academia: 'B' });
    const cliente = await sembrarAlumno042(e, { estado: 'CLIENTE' });
    const sinSolicitud = await sembrarAlumno042(e, { estado: 'CLIENTE', solicitud: 'ninguna' });
    const de008 = await pedir(app, 'get', `/api/alumnos/${randomUUID()}/carnet`, { cookie: secretaria() });
    expect(de008.status).toBe(404);
    expect(de008.body).toMatchObject({ codigo: 'NO_ENCONTRADO' });
    const antesA = await fotoDeDatos(e.A.id);
    const antesB = await fotoDeDatos(e.B.id);

    const casos: [string, ReturnType<typeof cuerpoValido>][] = [
      ['no-es-un-uuid', cuerpoValido()],
      ['123', cuerpoValido()],
      [randomUUID(), cuerpoValido()],
      ...[deB, cliente, sinSolicitud].map((x: AlumnoSembrado042): [string, ReturnType<typeof cuerpoValido>] => [
        x.id,
        { ...cuerpoValido(), ...x.datos },
      ]),
    ];
    for (const [id, cuerpo] of casos) {
      const lectura = await pedirDatos(app, id, secretaria());
      const escritura = await enviarDatos(app, id, cuerpo, secretaria());
      for (const respuesta of [lectura, escritura]) {
        expect({ status: respuesta.status, texto: respuesta.text }, id).toEqual({ status: 404, texto: de008.text });
      }
    }
    expect(await fotoDeDatos(e.A.id)).toEqual(antesA);
    expect(await fotoDeDatos(e.B.id)).toEqual(antesB);
  });
});

describe('criterio 7: dos academias', () => {
  it('criterio 7: editar en A a quien también es alumna en B no toca su alumno, su cuenta, su sesión ni su auditoría en B', async () => {
    const enA = await sembrarAlumno042(e);
    const enB = await sembrarAlumno042(e, { academia: 'B', dni: enA.dni });
    const antesB = await fotoDeDatos(e.B.id);
    const leidos = await leerDatos(app, enA.id, secretaria());

    const respuesta = await enviarDatos(
      app,
      enA.id,
      cuerpoDesde(leidos, {
        alumno: { dni: dniInventado(), nombres: 'Cambiada', telefono: '911222333' },
        fichaMedica: { alergias: 'Polvo' },
      }),
      secretaria(),
    );

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(await fotoDeDatos(e.B.id)).toEqual(antesB);
    const sesionB = await pedir(app, 'get', '/api/sesion', { cookie: cookie042(enB.cuenta!) });
    expect(sesionB.status).toBe(200);
  });

  it('criterio 7: un DNI que solo existe en B se acepta en A', async () => {
    const enA = await sembrarAlumno042(e);
    const enB = await sembrarAlumno042(e, { academia: 'B' });
    const antesB = await fotoDeDatos(e.B.id);
    const leidos = await leerDatos(app, enA.id, secretaria());

    const respuesta = await enviarDatos(app, enA.id, cuerpoDesde(leidos, { alumno: { dni: enB.dni } }), secretaria());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(await fotoDeDatos(e.B.id)).toEqual(antesB);
  });

  it('criterio 7: una academiaId en el cuerpo es 400; en la consulta o en una cabecera no cambia nada', async () => {
    const x = await sembrarAlumno042(e);
    const antesB = await fotoDeDatos(e.B.id);
    const leidos = await leerDatos(app, x.id, secretaria());
    const cuerpo = cuerpoDesde(leidos, { alumno: { telefono: '911222333' } });

    for (const malo of [
      { ...cuerpo, academiaId: e.B.id },
      { ...cuerpo, alumno: { ...cuerpo.alumno, academiaId: e.B.id } },
    ]) {
      const respuesta = await enviarDatos(app, x.id, malo, secretaria());
      expect(respuesta.status).toBe(400);
    }
    const respuesta = await enviarDatos(app, x.id, cuerpo, secretaria())
      .query({ academiaId: e.B.id })
      .set('X-Academia-Id', e.B.id);
    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const lectura = await pedirDatos(app, x.id, secretaria())
      .query({ academiaId: e.B.id })
      .set('X-Academia-Id', e.B.id);
    expect(lectura.status).toBe(200);
    expect(lectura.body).toMatchObject({ alumno: { id: x.id, telefono: '911222333' } });
    expect(await fotoDeDatos(e.B.id)).toEqual(antesB);
  });
});
