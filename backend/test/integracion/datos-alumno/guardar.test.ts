// spec: 042-edicion-datos-alumno (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  type AlumnoSembrado042,
  auditoriaDeEdiciones,
  cargarContratos042,
  cookie042,
  crearApp042,
  crearEscenario042,
  type CuerpoDeEdicion042,
  cuerpoDesde,
  type DatosLeidos042,
  enviarDatos,
  filasDelAlumno,
  fotoDeDatos,
  leerDatos,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import {
  type AppInscripciones,
  camposConError,
  type EscenarioInscripcion,
  type Objeto,
} from '../../utilidades/inscripciones';
import { dniInventado, leerUsuario, pedir } from '../../utilidades/usuarios';

// Criterios 8 (el cuerpo va completo), 9 (todo o nada) y 10 (sin cambios y reintentos; las dos peticiones a la vez, en concurrencia.test.ts).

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
  e = await crearEscenario042();
});

const secretaria = () => cookie042(e.secretariaA);

/** El alumno, su lectura y un cuerpo completo con un cambio de celular (para que un rechazo no se confunda con «sin cambios»). */
async function preparar(
  opciones: Parameters<typeof sembrarAlumno042>[1] = {},
): Promise<{ x: AlumnoSembrado042; leidos: DatosLeidos042; cuerpo: CuerpoDeEdicion042 }> {
  const x = await sembrarAlumno042(e, opciones);
  const leidos = await leerDatos(app, x.id, secretaria());
  return { x, leidos, cuerpo: cuerpoDesde(leidos, { alumno: { telefono: '911222333' } }) };
}

/** Una copia del cuerpo con la clave de la ruta (`alumno.dni`) quitada o puesta. */
function alterado(cuerpo: unknown, ruta: string, cambio: { quitar: true } | { valor: unknown }): Objeto {
  const copia = structuredClone(cuerpo) as Objeto;
  const partes = ruta.split('.');
  const ultima = partes.pop()!;
  let destino = copia;
  for (const parte of partes) destino = destino[parte] as Objeto;
  if ('quitar' in cambio) delete destino[ultima];
  else destino[ultima] = cambio.valor;
  return copia;
}

const CLAVES_OBLIGATORIAS = [
  'version',
  'alumno',
  'fichaMedica',
  'apoderado',
  ...['dni', 'nombres', 'apellidos', 'fechaNacimiento', 'telefono', 'correo', 'direccion', 'gradoColegio'].map(
    (c) => `alumno.${c}`,
  ),
  ...['tipoSangre', 'enfermedades', 'alergias', 'medicamentos', 'seguro', 'contactoEmergencia'].map(
    (c) => `fichaMedica.${c}`,
  ),
  'fichaMedica.contactoEmergencia.nombre',
  'fichaMedica.contactoEmergencia.telefono',
  ...['nombres', 'apellidos', 'dni', 'telefono', 'parentesco', 'correo'].map((c) => `apoderado.${c}`),
];

const CLAVES_DE_MAS = [
  'nivel',
  'estado',
  'foto',
  'usuarioId',
  'rol',
  'clave',
  'alumno.nivel',
  'alumno.estado',
  'alumno.foto',
  'alumno.id',
  'alumno.usuarioId',
  'fichaMedica.nivel',
  'fichaMedica.contactoEmergencia.parentesco',
  'apoderado.id',
  'apoderado.fechaNacimiento',
];

describe('criterio 8: el cuerpo va completo', () => {
  it('criterio 8: una clave que falta, en cualquier nivel, es 400 SOLICITUD_INVALIDA y no se borra nada', async () => {
    const { x, cuerpo } = await preparar({ menor: true });
    const antes = await fotoDeDatos(e.A.id);

    for (const ruta of CLAVES_OBLIGATORIAS) {
      const respuesta = await enviarDatos(app, x.id, alterado(cuerpo, ruta, { quitar: true }), secretaria());
      expect({ ruta, status: respuesta.status }).toEqual({ ruta, status: 400 });
      expect(respuesta.body).toMatchObject({ codigo: 'SOLICITUD_INVALIDA' });
    }

    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  });

  it('criterio 8: una clave de más, en cualquier nivel, es 400 SOLICITUD_INVALIDA y no cambia nada', async () => {
    const { x, cuerpo } = await preparar({ menor: true });
    const antes = await fotoDeDatos(e.A.id);

    for (const ruta of CLAVES_DE_MAS) {
      const respuesta = await enviarDatos(app, x.id, alterado(cuerpo, ruta, { valor: 'x' }), secretaria());
      expect({ ruta, status: respuesta.status }).toEqual({ ruta, status: 400 });
      expect(respuesta.body).toMatchObject({ codigo: 'SOLICITUD_INVALIDA' });
    }

    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  });

  it('criterio 8: editarDatosAlumnoSchema es estricto y exige todas las claves', async () => {
    const { editarDatosAlumnoSchema } = await cargarContratos042();
    const { cuerpo } = await preparar({ menor: true });

    expect(editarDatosAlumnoSchema.safeParse(cuerpo).success).toBe(true);
    for (const ruta of CLAVES_OBLIGATORIAS) {
      expect(editarDatosAlumnoSchema.safeParse(alterado(cuerpo, ruta, { quitar: true })).success, ruta).toBe(false);
    }
    for (const ruta of CLAVES_DE_MAS) {
      expect(editarDatosAlumnoSchema.safeParse(alterado(cuerpo, ruta, { valor: 'x' })).success, ruta).toBe(false);
    }
  });

  it.each<[string, unknown, string?]>([
    ['alumno.dni', '1234567'],
    ['alumno.dni', 'abcdefgh'],
    ['alumno.dni', null],
    ['alumno.nombres', 'a'],
    ['alumno.nombres', null],
    ['alumno.apellidos', '   '],
    ['alumno.apellidos', 'Mala\u202ELinea'],
    ['alumno.fechaNacimiento', '2000-13-01'],
    ['alumno.fechaNacimiento', null],
    ['alumno.telefono', '812345678'],
    ['alumno.telefono', null],
    ['alumno.correo', 'no-es-un-correo'],
    ['alumno.correo', ''],
    ['alumno.direccion', 'ab'],
    ['alumno.gradoColegio', 'DOCTORADO'],
    ['fichaMedica.tipoSangre', 'Z_POSITIVO'],
    ['fichaMedica.enfermedades', 'a'],
    ['fichaMedica.alergias', 'x'.repeat(501)],
    ['fichaMedica.medicamentos', 'Dos\nlíneas'],
    ['fichaMedica.seguro', 'x'.repeat(101)],
    ['fichaMedica.contactoEmergencia.nombre', 'x'.repeat(122)],
    ['fichaMedica.contactoEmergencia.telefono', '123'],
    ['apoderado.nombres', 'a'],
    ['apoderado.dni', '12'],
    ['apoderado.telefono', '12345'],
    ['apoderado.parentesco', 'TIO'],
    ['apoderado.correo', 'mal@'],
  ])('criterio 8: %s con %j usa las reglas de la inscripción (400 en ese campo)', async (ruta, valor) => {
    const { x, cuerpo } = await preparar({ menor: true });
    const antes = await fotoDeDatos(e.A.id);

    const respuesta = await enviarDatos(app, x.id, alterado(cuerpo, ruta, { valor }), secretaria());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
    expect(camposConError({ body: respuesta.body as Objeto })).toContain(ruta);
    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  });

  it('criterio 8: lo vacío va como null y se guarda vacío, también el tipo de sangre; un nombre de contacto de 121 se acepta', async () => {
    const { x, cuerpo } = await preparar();
    const vacio: CuerpoDeEdicion042 = {
      ...cuerpo,
      alumno: { ...cuerpo.alumno, correo: null, direccion: null, gradoColegio: null },
      fichaMedica: {
        tipoSangre: null,
        enfermedades: null,
        alergias: null,
        medicamentos: null,
        seguro: null,
        contactoEmergencia: null,
      },
    };

    const respuesta = await enviarDatos(app, x.id, vacio, secretaria());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const despues = await leerDatos(app, x.id, secretaria());
    expect(despues.alumno).toMatchObject({ correo: null, direccion: null, gradoColegio: null });
    expect(despues.fichaMedica).toEqual(vacio.fichaMedica);
    const largo = `${'N'.repeat(60)} ${'A'.repeat(60)}`;
    const otra = await enviarDatos(
      app,
      x.id,
      cuerpoDesde(despues, { fichaMedica: { contactoEmergencia: { nombre: largo, telefono: '912345678' } } }),
      secretaria(),
    );
    expect(otra.status, JSON.stringify(otra.body)).toBe(200);
    expect((await leerDatos(app, x.id, secretaria())).fichaMedica.contactoEmergencia?.nombre).toBe(largo);
  });
});

describe('criterio 9: todo o nada', () => {
  it.each<[string, Parameters<typeof cuerpoDesde>[1], ('alumno' | 'ficha' | 'apoderado' | 'cuenta')[]]>([
    ['el celular', { alumno: { telefono: '911222333' } }, ['alumno']],
    ['las alergias', { fichaMedica: { alergias: 'Polvo' } }, ['ficha']],
    ['el celular del apoderado', { apoderado: { telefono: '944555666' } }, ['apoderado']],
    ['los nombres', { alumno: { nombres: 'Valentina' } }, ['alumno', 'cuenta']],
  ])('criterio 9: cambiar solo %s escribe solo las filas que cambian', async (_caso, cambios, escritas) => {
    const x = await sembrarAlumno042(e, { menor: true });
    const leidos = await leerDatos(app, x.id, secretaria());
    const antes = await filasDelAlumno(e.A.id, x.id);

    const respuesta = await enviarDatos(app, x.id, cuerpoDesde(leidos, cambios), secretaria());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const despues = await filasDelAlumno(e.A.id, x.id);
    for (const fila of ['alumno', 'ficha', 'apoderado', 'cuenta'] as const) {
      if (escritas.includes(fila)) expect(despues[fila], fila).not.toEqual(antes[fila]);
      else expect(despues[fila], fila).toEqual(antes[fila]);
    }
  });

  it('criterio 9: editar todos los datos no toca nivel, estado, foto, QR, matrículas, solicitudes, pagos, asistencias ni consentimientos', async () => {
    const x = await sembrarAlumno042(e, { menor: true });
    const leidos = await leerDatos(app, x.id, secretaria());
    const antes = await fotoDeDatos(e.A.id);
    const filaAntes = (await filasDelAlumno(e.A.id, x.id)).alumno!;

    const respuesta = await enviarDatos(
      app,
      x.id,
      cuerpoDesde(leidos, {
        alumno: {
          dni: dniInventado(),
          nombres: 'Otra',
          apellidos: 'Persona',
          fechaNacimiento: '2015-04-04',
          telefono: '911222333',
          correo: 'otra@ejemplo.test',
          direccion: 'Jr. Nuevo 1',
          gradoColegio: 'PRIMARIA_1',
        },
        fichaMedica: {
          tipoSangre: 'B_NEGATIVO',
          enfermedades: 'Ninguna conocida',
          alergias: 'Polvo',
          medicamentos: 'Ninguno',
          seguro: 'Otro seguro',
          contactoEmergencia: { nombre: 'Otro Contacto', telefono: '900000003' },
        },
        apoderado: {
          nombres: 'Raul',
          apellidos: 'Mendoza',
          dni: dniInventado(),
          telefono: '900000004',
          parentesco: 'PADRE',
          correo: null,
        },
      }),
      secretaria(),
    );

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const despues = await fotoDeDatos(e.A.id);
    for (const tabla of ['consentimientos', 'solicitudes_inscripcion', 'matriculas', 'pagos', 'asistencias'] as const) {
      expect(despues[tabla], tabla).toEqual(antes[tabla]);
    }
    const filaDespues = (await filasDelAlumno(e.A.id, x.id)).alumno!;
    for (const columna of ['nivel', 'estado', 'foto_clave', 'qr_token', 'qr_generado_en', 'usuario_id', 'creado_en']) {
      expect(filaDespues[columna], columna).toEqual(filaAntes[columna]);
    }
  });

  it('criterio 9: la respuesta trae los datos como quedaron y los nombres de los campos que cambiaron', async () => {
    const x = await sembrarAlumno042(e);
    const leidos = await leerDatos(app, x.id, secretaria());

    const respuesta = await enviarDatos(
      app,
      x.id,
      cuerpoDesde(leidos, { alumno: { telefono: '911222333' }, fichaMedica: { alergias: 'Polvo' } }),
      secretaria(),
    );

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    const despues = await leerDatos(app, x.id, secretaria());
    expect(Object.keys(respuesta.body as Objeto).sort()).toEqual(['cambios', 'datos']);
    expect((respuesta.body as { datos: unknown }).datos).toEqual(despues);
    expect([...(respuesta.body as { cambios: string[] }).cambios].sort()).toEqual([
      'alumno.telefono',
      'fichaMedica.alergias',
    ]);
    expect(despues.version).not.toBe(leidos.version);
  });

  it('criterio 9: la primera edición que trae un dato médico crea la ficha; sin dato médico no la crea', async () => {
    const x = await sembrarAlumno042(e, { sinFicha: true });
    const leidos = await leerDatos(app, x.id, secretaria());

    await enviarDatos(app, x.id, cuerpoDesde(leidos, { alumno: { telefono: '911222333' } }), secretaria()).expect(200);
    expect((await filasDelAlumno(e.A.id, x.id)).ficha).toBeUndefined();

    const otra = await leerDatos(app, x.id, secretaria());
    await enviarDatos(app, x.id, cuerpoDesde(otra, { fichaMedica: { alergias: 'Polvo' } }), secretaria()).expect(200);
    expect((await filasDelAlumno(e.A.id, x.id)).ficha).toMatchObject({ alergias: 'Polvo', tipo_sangre: null });
  });

  const comoDueno = (sql: string) => ejecutarComo('propietario', sql);
  const quitarFallo = async (): Promise<void> => {
    await comoDueno('DROP FUNCTION IF EXISTS public.zz_fallo_042() CASCADE');
  };
  afterEach(quitarFallo);

  it.each([
    ['alumnos', 'UPDATE', ''],
    ['fichas_medicas', 'INSERT OR UPDATE', ''],
    ['apoderados', 'INSERT OR UPDATE', ''],
    ['usuarios', 'UPDATE', "WHEN (NEW.rol = 'ALUMNO')"],
  ])(
    'criterio 9: si falla la escritura en %s, no queda nada y la sesión del alumno sigue',
    async (tabla, momento, condicion) => {
      const x = await sembrarAlumno042(e, { menor: true });
      const leidos = await leerDatos(app, x.id, secretaria());
      const antes = await fotoDeDatos(e.A.id);
      await quitarFallo();
      await comoDueno(
        `CREATE FUNCTION public.zz_fallo_042() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo provocado'; END $$`,
      );
      await comoDueno(
        `CREATE TRIGGER zz_fallo_042 BEFORE ${momento} ON public.${tabla} FOR EACH ROW ${condicion} EXECUTE FUNCTION public.zz_fallo_042()`,
      );

      const respuesta = await enviarDatos(
        app,
        x.id,
        cuerpoDesde(leidos, {
          alumno: { dni: dniInventado(), nombres: 'Valentina' },
          fichaMedica: { alergias: 'Polvo' },
          apoderado: { telefono: '944555666' },
        }),
        secretaria(),
      );

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBeGreaterThanOrEqual(500);
      await quitarFallo();
      expect(await fotoDeDatos(e.A.id)).toEqual(antes);
      expect((await pedir(app, 'get', '/api/sesion', { cookie: cookie042(x.cuenta!) })).status).toBe(200);
    },
  );
});

describe('criterio 10: sin cambios y reintentos', () => {
  /** Responde 200 con `cambios: []` sin escribir, sin auditar y sin cerrar la sesión del alumno. */
  async function exigirSinCambios(x: AlumnoSembrado042, cuerpo: unknown): Promise<void> {
    const antes = await fotoDeDatos(e.A.id);

    const respuesta = await enviarDatos(app, x.id, cuerpo, secretaria());

    expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
    expect(respuesta.body).toMatchObject({ cambios: [] });
    expect((respuesta.body as { datos: unknown }).datos).toEqual(await leerDatos(app, x.id, secretaria()));
    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
    expect((await pedir(app, 'get', '/api/sesion', { cookie: cookie042(x.cuenta!) })).status).toBe(200);
  }

  it.each([
    ['un mayor', {}],
    ['un menor', { menor: true }],
    ['uno sin ficha', { sinFicha: true }],
    ['uno sin datos opcionales', { sinDatosOpcionales: true }],
  ])('criterio 10: enviar lo mismo que se leyó de %s no escribe ni audita', async (_caso, opciones) => {
    const x = await sembrarAlumno042(e, opciones);
    const leidos = await leerDatos(app, x.id, secretaria());

    await exigirSinCambios(x, cuerpoDesde(leidos));
  });

  it('criterio 10: lo mismo con una versión vieja o inventada también responde 200 sin cambios', async () => {
    const x = await sembrarAlumno042(e);
    const leidos = await leerDatos(app, x.id, secretaria());

    await exigirSinCambios(x, cuerpoDesde(leidos, { version: '0'.repeat(64) }));
  });

  it('criterio 10: un espacio de más, un celular con guiones o un correo en mayúsculas no son un cambio', async () => {
    const x = await sembrarAlumno042(e, { menor: true });
    const leidos = await leerDatos(app, x.id, secretaria());
    const { alumno, apoderado, fichaMedica } = x.datos;

    await exigirSinCambios(
      x,
      cuerpoDesde(leidos, {
        version: '0'.repeat(64),
        alumno: {
          nombres: `  ${alumno.nombres} `,
          apellidos: `${alumno.apellidos}  `,
          dni: ` ${alumno.dni} `,
          telefono: '987-654-321',
          correo: ` ${alumno.correo!.toUpperCase()} `,
          direccion: ` ${alumno.direccion}`,
        },
        fichaMedica: {
          alergias: `${fichaMedica.alergias} `,
          contactoEmergencia: { nombre: ` ${fichaMedica.contactoEmergencia!.nombre}`, telefono: '912 345 678' },
        },
        apoderado: { telefono: '955 123 456', correo: apoderado!.correo!.toUpperCase() },
      }),
    );
  });

  it('criterio 10: repetir el mismo envío deja una sola edición, una sola entrada de auditoría y una sola subida de version_token', async () => {
    const x = await sembrarAlumno042(e);
    const leidos = await leerDatos(app, x.id, secretaria());
    const cuerpo = cuerpoDesde(leidos, { alumno: { dni: dniInventado(), telefono: '911222333' } });

    const primera = await enviarDatos(app, x.id, cuerpo, secretaria());
    expect(primera.status, JSON.stringify(primera.body)).toBe(200);
    const despues = await fotoDeDatos(e.A.id);
    const segunda = await enviarDatos(app, x.id, cuerpo, secretaria());

    expect(segunda.status, JSON.stringify(segunda.body)).toBe(200);
    expect(segunda.body).toMatchObject({ cambios: [] });
    expect(await fotoDeDatos(e.A.id)).toEqual(despues);
    expect(await auditoriaDeEdiciones(e.A.id)).toHaveLength(1);
    expect((await leerUsuario(e.A.id, x.cuenta!.id))?.version_token).toBe(1);
  });
});
