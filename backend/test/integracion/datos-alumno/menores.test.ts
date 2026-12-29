// spec: 042-edicion-datos-alumno (pruebas protegidas)
import { VERSION_CONSENTIMIENTOS } from '@aquagestion/contratos';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AHORA_042,
  type AlumnoSembrado042,
  type CambiosDelCuerpo042,
  cookie042,
  crearApp042,
  crearEscenario042,
  editarDatos,
  FECHA_DE_MAYOR,
  FECHA_DE_MENOR,
  filasDelAlumno,
  fotoDeDatos,
  leerDatos,
  type OpcionesAlumno042,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import {
  apoderadoNuevo,
  cambiosAMenor,
  CONTACTO_NUEVO,
  consentimientosDe,
  registrarImagenEnRecepcion,
} from '../../utilidades/datos-alumno-042-menores';
import {
  type AppInscripciones,
  camposConError,
  type EscenarioInscripcion,
  IP_RE,
  type Objeto,
} from '../../utilidades/inscripciones';

// Criterios 21 (un menor lleva apoderado y contacto), 22 (pasar a ser menor) y 23 (mayores de edad).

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
const editar = (x: AlumnoSembrado042, cambios: CambiosDelCuerpo042, cookie = secretaria()) =>
  editarDatos(app, x.id, cookie, cambios);

const campos = (respuesta: request.Response): string[] => camposConError({ body: respuesta.body as Objeto });

function exigir200(respuesta: request.Response): { cambios: string[] } {
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return respuesta.body as { cambios: string[] };
}

/** La edición se rechaza con 400 `SOLICITUD_INVALIDA` en esos campos y no escribe ni audita nada. */
async function exigir400(x: AlumnoSembrado042, cambios: CambiosDelCuerpo042, enCampos: string[]): Promise<string[]> {
  const antes = await fotoDeDatos(e.A.id);

  const respuesta = await editar(x, cambios);

  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
  expect(respuesta.body).toMatchObject({ codigo: 'SOLICITUD_INVALIDA' });
  for (const campo of enCampos) expect(campos(respuesta)).toContain(campo);
  expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  return campos(respuesta);
}

async function exigir409(x: AlumnoSembrado042, cambios: CambiosDelCuerpo042, codigo: string): Promise<void> {
  const antes = await fotoDeDatos(e.A.id);

  const respuesta = await editar(x, cambios);

  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
  expect(respuesta.body).toMatchObject({ codigo });
  expect(await fotoDeDatos(e.A.id)).toEqual(antes);
}

const CONTACTO = 'fichaMedica.contactoEmergencia';
const CONFIRMACION = 'confirmacionDelApoderado';

describe('criterio 21: un menor lleva apoderado y contacto', () => {
  it.each<[string, CambiosDelCuerpo042, string[], string[]]>([
    ['se le quita el apoderado', { apoderado: null }, ['apoderado'], [CONTACTO]],
    ['se le quita el contacto', { fichaMedica: { contactoEmergencia: null } }, [CONTACTO], ['apoderado']],
    [
      'se le quitan los dos (los dos errores a la vez)',
      { apoderado: null, fichaMedica: { contactoEmergencia: null } },
      ['apoderado', CONTACTO],
      [],
    ],
  ])('criterio 21: a quien ya es menor, si %s, 400 en ese campo', async (_caso, cambios, con, sin) => {
    const x = await sembrarAlumno042(e, { menor: true });

    const errores = await exigir400(x, cambios, con);

    for (const campo of sin) expect(errores).not.toContain(campo);
  });

  it.each<[string, OpcionesAlumno042, string[]]>([
    ['sin apoderado guardado', { menor: true, apoderado: false }, ['apoderado']],
    ['sin ficha médica', { menor: true, sinFicha: true }, [CONTACTO]],
    ['sin apoderado ni ficha', { menor: true, apoderado: false, sinFicha: true }, ['apoderado', CONTACTO]],
  ])('criterio 21: un menor %s no se puede guardar ni para cambiar el celular', async (_caso, opciones, esperados) => {
    const x = await sembrarAlumno042(e, opciones);

    await exigir400(x, { alumno: { telefono: '911222333' } }, esperados);
  });

  it('criterio 21: un menor sin apoderado ni contacto se guarda cuando llegan los dos', async () => {
    const x = await sembrarAlumno042(e, { menor: true, apoderado: false, sinFicha: true });

    exigir200(await editar(x, { apoderado: apoderadoNuevo(), fichaMedica: { contactoEmergencia: CONTACTO_NUEVO } }));

    const leidos = await leerDatos(app, x.id, secretaria());
    expect(leidos.apoderado).toMatchObject({ nombres: 'Julia' });
    expect(leidos.fichaMedica.contactoEmergencia).toEqual(CONTACTO_NUEVO);
  });

  it('criterio 21: pasar a ser menor sin apoderado ni contacto es 400 en los dos campos', async () => {
    const x = await sembrarAlumno042(e, { sinFicha: true });

    await exigir400(
      x,
      { alumno: { fechaNacimiento: FECHA_DE_MENOR }, confirmacionDelApoderado: { version: VERSION_CONSENTIMIENTOS } },
      ['apoderado', CONTACTO],
    );
  });

  it('criterio 21: el contacto puede ser el mismo apoderado, pero la API no lo copia: sin contacto, 400', async () => {
    const x = await sembrarAlumno042(e, { menor: true });
    const apoderado = x.datos.apoderado!;
    await exigir400(x, { fichaMedica: { contactoEmergencia: null } }, [CONTACTO]);

    const mismo = { nombre: `${apoderado.nombres} ${apoderado.apellidos}`, telefono: apoderado.telefono };
    exigir200(await editar(x, { fichaMedica: { contactoEmergencia: mismo } }));

    expect((await leerDatos(app, x.id, secretaria())).fichaMedica.contactoEmergencia).toEqual(mismo);
  });

  it('criterio 21: las reglas del menor se deciden antes que el DNI repetido', async () => {
    const x = await sembrarAlumno042(e, { menor: true });

    await exigir400(x, { apoderado: null, alumno: { dni: e.secretariaA.dni } }, ['apoderado']);
  });
});

describe('criterio 22: pasar a ser menor', () => {
  it.each(['adminA', 'secretariaA'] as const)(
    'criterio 22: con la confirmación, %s guarda DATOS_PERSONALES, DESLINDE e IMAGEN a nombre del apoderado, sin tocar lo anterior',
    async (quien) => {
      const x = await sembrarAlumno042(e);
      const antes = await consentimientosDe(e.A.id, x.id);
      const filaAntes = (await filasDelAlumno(e.A.id, x.id)).alumno!;
      expect(antes).toHaveLength(3);

      exigir200(await editar(x, cambiosAMenor(), cookie042(e[quien])));

      const despues = await consentimientosDe(e.A.id, x.id);
      const ids = new Set(antes.map((fila) => fila.id));
      expect(despues.filter((fila) => ids.has(fila.id))).toEqual(antes);
      const nuevas = despues.filter((fila) => !ids.has(fila.id));
      expect(nuevas.map((fila) => fila.tipo).sort()).toEqual(['DATOS_PERSONALES', 'DESLINDE', 'IMAGEN']);
      for (const fila of nuevas) {
        expect(fila, fila.tipo).toMatchObject({
          version: VERSION_CONSENTIMIENTOS,
          otorgado_por: 'APODERADO',
          registrado_por: e[quien].id,
          solicitud_id: null,
          aceptado: true,
          aceptado_en: AHORA_042,
        });
        expect(fila.ip, fila.tipo).toMatch(IP_RE);
      }
      expect((await filasDelAlumno(e.A.id, x.id)).alumno!['foto_clave']).toBe(filaAntes['foto_clave']);
    },
  );

  it('criterio 22: con un apoderado que ya tenía, también se exige la confirmación y quedan los consentimientos', async () => {
    const x = await sembrarAlumno042(e, { apoderado: true });
    await exigir400(x, { alumno: { fechaNacimiento: FECHA_DE_MENOR } }, [CONFIRMACION]);

    exigir200(
      await editar(x, {
        alumno: { fechaNacimiento: FECHA_DE_MENOR },
        confirmacionDelApoderado: { version: VERSION_CONSENTIMIENTOS },
      }),
    );

    const delApoderado = (await consentimientosDe(e.A.id, x.id)).filter((fila) => fila.otorgado_por === 'APODERADO');
    expect(delApoderado.map((fila) => fila.tipo).sort()).toEqual(['DATOS_PERSONALES', 'DESLINDE', 'IMAGEN']);
  });

  it.each<[string, OpcionesAlumno042, boolean]>([
    ['nunca autorizó la imagen', { usoDeImagen: false }, false],
    ['no tiene ningún consentimiento', { solicitud: 'ninguna' }, false],
    ['revocó después la imagen', {}, true],
  ])(
    'criterio 22: si %s, se agregan solo DATOS_PERSONALES y DESLINDE, ninguna autorización de imagen',
    async (_caso, opciones, revocar) => {
      const x = await sembrarAlumno042(e, opciones);
      if (revocar) {
        await registrarImagenEnRecepcion(x, e.secretariaA.id, false, new Date('2026-11-05T15:00:00.000Z'));
      }
      const antes = await consentimientosDe(e.A.id, x.id);

      exigir200(await editar(x, cambiosAMenor()));

      const ids = new Set(antes.map((fila) => fila.id));
      const despues = await consentimientosDe(e.A.id, x.id);
      expect(despues.filter((fila) => ids.has(fila.id))).toEqual(antes);
      expect(
        despues
          .filter((fila) => !ids.has(fila.id))
          .map((fila) => fila.tipo)
          .sort(),
      ).toEqual(['DATOS_PERSONALES', 'DESLINDE']);
    },
  );

  it('criterio 22: la IMAGEN del apoderado queda posterior a la vigente, aunque esa se registrara en este mismo instante', async () => {
    const x = await sembrarAlumno042(e, { usoDeImagen: false });
    await registrarImagenEnRecepcion(x, e.secretariaA.id, true, AHORA_042);

    exigir200(await editar(x, cambiosAMenor()));

    const imagenes = (await consentimientosDe(e.A.id, x.id)).filter((fila) => fila.tipo === 'IMAGEN');
    expect(imagenes).toHaveLength(2);
    expect(imagenes[1]).toMatchObject({ otorgado_por: 'APODERADO', aceptado: true });
    expect(imagenes[1]!.aceptado_en.getTime()).toBeGreaterThan(AHORA_042.getTime());
  });

  it('criterio 22: sin la confirmación, 400 en ese campo y no se escribe nada', async () => {
    const x = await sembrarAlumno042(e);

    await exigir400(x, cambiosAMenor({ confirmacionDelApoderado: undefined }), [CONFIRMACION]);
  });

  it('criterio 22: con otra versión de los textos, 409 TEXTOS_ACTUALIZADOS y no se escribe nada', async () => {
    const x = await sembrarAlumno042(e);

    await exigir409(x, cambiosAMenor({ confirmacionDelApoderado: { version: '2020-01-v0' } }), 'TEXTOS_ACTUALIZADOS');
  });

  it.each<[string, OpcionesAlumno042, CambiosDelCuerpo042]>([
    ['un mayor que sigue siendo mayor', {}, { alumno: { telefono: '911222333' } }],
    ['quien ya era menor', { menor: true }, { alumno: { telefono: '911222333' } }],
    [
      'un menor cuya fecha se corrige a la de un mayor',
      { menor: true },
      { alumno: { fechaNacimiento: FECHA_DE_MAYOR } },
    ],
  ])('criterio 22: la confirmación para %s no toca: 400 en ese campo', async (_caso, opciones, cambios) => {
    const x = await sembrarAlumno042(e, opciones);

    for (const version of [VERSION_CONSENTIMIENTOS, '2020-01-v0']) {
      await exigir400(x, { ...cambios, confirmacionDelApoderado: { version } }, [CONFIRMACION]);
    }
  });

  it('criterio 22: sin ningún cambio, una confirmación de más responde 200 sin escribir', async () => {
    const x = await sembrarAlumno042(e);
    const antes = await fotoDeDatos(e.A.id);

    const respuesta = await editar(x, { confirmacionDelApoderado: { version: VERSION_CONSENTIMIENTOS } });

    expect(exigir200(respuesta).cambios).toEqual([]);
    expect(await fotoDeDatos(e.A.id)).toEqual(antes);
  });

  it('criterio 22: TEXTOS_ACTUALIZADOS va antes que DNI_EN_USO, y un DNI_EN_USO no deja consentimientos', async () => {
    const x = await sembrarAlumno042(e);
    const dni = e.secretariaA.dni;

    await exigir409(
      x,
      cambiosAMenor({ alumno: { dni }, confirmacionDelApoderado: { version: '2020-01-v0' } }),
      'TEXTOS_ACTUALIZADOS',
    );
    await exigir409(x, cambiosAMenor({ alumno: { dni } }), 'DNI_EN_USO');
  });
});

describe('criterio 23: mayores de edad', () => {
  it('criterio 23: a un mayor no se le agrega un apoderado que no tenía', async () => {
    const x = await sembrarAlumno042(e);

    await exigir400(x, { apoderado: apoderadoNuevo() }, ['apoderado']);
  });

  it('criterio 23: tampoco al corregir la fecha de un menor sin apoderado a la de un mayor', async () => {
    const x = await sembrarAlumno042(e, { menor: true, apoderado: false });

    await exigir400(x, { alumno: { fechaNacimiento: FECHA_DE_MAYOR }, apoderado: apoderadoNuevo() }, ['apoderado']);
  });

  it('criterio 23: el apoderado que un mayor ya tiene se conserva al editar otra cosa', async () => {
    const x = await sembrarAlumno042(e, { apoderado: true });
    const antes = await filasDelAlumno(e.A.id, x.id);

    exigir200(await editar(x, { alumno: { telefono: '911222333' } }));

    expect((await filasDelAlumno(e.A.id, x.id)).apoderado).toEqual(antes.apoderado);
  });

  it('criterio 23: se corrige sin volver a pedir consentimientos ni borrar los que dio', async () => {
    const x = await sembrarAlumno042(e, { apoderado: true });
    const consentimientos = await consentimientosDe(e.A.id, x.id);

    exigir200(await editar(x, { apoderado: apoderadoNuevo() }));

    expect((await leerDatos(app, x.id, secretaria())).apoderado).toMatchObject({ nombres: 'Julia' });
    expect(await consentimientosDe(e.A.id, x.id)).toEqual(consentimientos);
  });

  it('criterio 23: se quita con null, sin volver a pedir consentimientos ni borrar los que dio', async () => {
    const x = await sembrarAlumno042(e, { apoderado: true });
    const consentimientos = await consentimientosDe(e.A.id, x.id);

    const { cambios } = exigir200(await editar(x, { apoderado: null }));

    expect(cambios.length).toBeGreaterThan(0);
    for (const campo of cambios) expect(campo).toMatch(/^apoderado/);
    expect((await leerDatos(app, x.id, secretaria())).apoderado).toBeNull();
    expect((await filasDelAlumno(e.A.id, x.id)).apoderado).toBeUndefined();
    expect(await consentimientosDe(e.A.id, x.id)).toEqual(consentimientos);
  });

  it('criterio 23: al corregir a mayor la fecha de un menor, el apoderado no se quita solo y el contacto deja de exigirse', async () => {
    const x = await sembrarAlumno042(e, { menor: true });
    const antes = await filasDelAlumno(e.A.id, x.id);
    const consentimientos = await consentimientosDe(e.A.id, x.id);

    exigir200(
      await editar(x, {
        alumno: { fechaNacimiento: FECHA_DE_MAYOR },
        fichaMedica: { contactoEmergencia: null },
      }),
    );

    expect((await filasDelAlumno(e.A.id, x.id)).apoderado).toEqual(antes.apoderado);
    expect(await consentimientosDe(e.A.id, x.id)).toEqual(consentimientos);
  });

  it('criterio 23: en la misma corrección de la fecha se puede quitar el apoderado', async () => {
    const x = await sembrarAlumno042(e, { menor: true });

    exigir200(await editar(x, { alumno: { fechaNacimiento: FECHA_DE_MAYOR }, apoderado: null }));

    expect((await filasDelAlumno(e.A.id, x.id)).apoderado).toBeUndefined();
  });

  it('criterio 23: cambiar el apoderado de un menor tampoco vuelve a pedir consentimientos', async () => {
    const x = await sembrarAlumno042(e, { menor: true });
    const consentimientos = await consentimientosDe(e.A.id, x.id);

    exigir200(await editar(x, { apoderado: apoderadoNuevo() }));

    expect(await consentimientosDe(e.A.id, x.id)).toEqual(consentimientos);
  });
});
