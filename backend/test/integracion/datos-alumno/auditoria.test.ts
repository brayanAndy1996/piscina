// spec: 042-edicion-datos-alumno (pruebas protegidas)
import { VERSION_CONSENTIMIENTOS } from '@aquagestion/contratos';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACCION_DATOS_EDITADOS,
  AHORA_042,
  type AlumnoSembrado042,
  auditoriaDeEdiciones,
  type CambiosDelCuerpo042,
  CLAVE_ELEGIDA,
  cookie042,
  crearApp042,
  crearEscenario042,
  cuerpoDesde,
  editarDatos,
  enviarDatos,
  fotoDeDatos,
  leerDatos,
  type OpcionesAlumno042,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import {
  apoderadoNuevo,
  cambiosAMenor,
  CONTACTO_NUEVO,
  type FilaCambio,
  historialDe,
  provocarFallo,
  quitarFallo,
  sembrarAlumnoUnico,
  todosLosValoresDe,
} from '../../utilidades/datos-alumno-042-menores';
import { type AppInscripciones, type EscenarioInscripcion, IP_RE } from '../../utilidades/inscripciones';
import { dniInventado, leerUsuario, pedir } from '../../utilidades/usuarios';

// Criterios 25 (la entrada dice qué cambió, no los valores), 26 (los valores quedan aparte) y 28 (sin auditoría no hay cambio).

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
  await quitarFallo();
  aplicacion.reloj.fijar(AHORA_042);
  e = await crearEscenario042();
});
afterEach(quitarFallo);

const secretaria = () => cookie042(e.secretariaA);

async function editar(x: AlumnoSembrado042, cambios: CambiosDelCuerpo042, cookie = secretaria()): Promise<string[]> {
  const respuesta = await editarDatos(app, x.id, cookie, cambios);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  return [...(respuesta.body as { cambios: string[] }).cambios].sort();
}

interface DatosDeLaEntrada {
  campos: string[];
  sesionesCerradas: boolean;
  pasaASerMenor: boolean;
  consentimientos: string[];
}

async function unicaEntrada() {
  const entradas = await auditoriaDeEdiciones(e.A.id);
  expect(entradas).toHaveLength(1);
  return { fila: entradas[0]!, datos: entradas[0]!.datos_despues as DatosDeLaEntrada };
}

async function unicoCambio(alumnoId: string): Promise<FilaCambio> {
  const filas = await historialDe(e.A.id, alumnoId);
  expect(filas).toHaveLength(1);
  return filas[0]!;
}

const claves = (mapa: Record<string, unknown>): string[] => Object.keys(mapa).sort();

describe('criterio 25: la entrada de auditoría', () => {
  it.each(['adminA', 'secretariaA'] as const)(
    'criterio 25: %s deja una sola ALUMNO_DATOS_EDITADOS con el alumno, el actor, la IP, la hora y los cuatro datos',
    async (quien) => {
      const x = await sembrarAlumno042(e);

      await editar(x, { alumno: { telefono: '911222333' } }, cookie042(e[quien]));

      const { fila, datos } = await unicaEntrada();
      expect(fila).toMatchObject({
        accion: ACCION_DATOS_EDITADOS,
        entidad: 'alumno',
        entidad_id: x.id,
        actor_tipo: 'USUARIO',
        actor_id: e[quien].id,
        fecha_hora: AHORA_042,
      });
      expect(fila.ip).toMatch(IP_RE);
      expect(datos).toStrictEqual({
        campos: ['alumno.telefono'],
        sesionesCerradas: false,
        pasaASerMenor: false,
        consentimientos: [],
      });
    },
  );

  it('criterio 25: cambiar el DNI marca sesionesCerradas; cambiar además el nombre y la alergia suma sus campos', async () => {
    const x = await sembrarAlumno042(e);

    const cambios = await editar(x, {
      alumno: { dni: dniInventado(), nombres: 'Valentina' },
      fichaMedica: { alergias: 'Polvo' },
    });

    const { datos } = await unicaEntrada();
    expect([...datos.campos].sort()).toEqual(['alumno.dni', 'alumno.nombres', 'fichaMedica.alergias']);
    expect([...datos.campos].sort()).toEqual(cambios);
    expect(datos).toMatchObject({ sesionesCerradas: true, pasaASerMenor: false, consentimientos: [] });
  });

  it('criterio 25: cambiar solo el nombre no cierra sesiones', async () => {
    const x = await sembrarAlumno042(e);

    await editar(x, { alumno: { nombres: 'Valentina' } });

    expect((await unicaEntrada()).datos.sesionesCerradas).toBe(false);
  });

  it.each<[string, OpcionesAlumno042, string[]]>([
    ['con uso de imagen', {}, ['DATOS_PERSONALES', 'DESLINDE', 'IMAGEN']],
    ['sin uso de imagen', { usoDeImagen: false }, ['DATOS_PERSONALES', 'DESLINDE']],
  ])(
    'criterio 25: al pasar a ser menor %s dice pasaASerMenor y qué consentimientos',
    async (_caso, opciones, tipos) => {
      const x = await sembrarAlumno042(e, opciones);

      await editar(x, cambiosAMenor());

      const { datos } = await unicaEntrada();
      expect(datos.pasaASerMenor).toBe(true);
      expect([...datos.consentimientos].sort()).toEqual(tipos);
    },
  );

  it('criterio 25: editando todos los campos, la entrada no lleva ningún valor anterior ni nuevo, ni la contraseña', async () => {
    const { x, antes, despues } = await sembrarAlumnoUnico(e);

    await editar(x, {
      alumno: despues.alumno,
      fichaMedica: despues.fichaMedica,
      apoderado: despues.apoderado,
    });

    const { fila } = await unicaEntrada();
    const texto = JSON.stringify(fila);
    for (const valor of [...todosLosValoresDe(antes), ...todosLosValoresDe(despues), CLAVE_ELEGIDA]) {
      expect(texto).not.toContain(valor);
    }
    expect(texto).not.toContain('argon2');
    const usuario = await leerUsuario(e.A.id, x.cuenta!.id);
    expect(texto).not.toContain(usuario!.clave_hash);
  });

  it('criterio 25: ningún 4xx ni una edición sin cambios deja entrada ni historial', async () => {
    const x = await sembrarAlumno042(e);
    const menor = await sembrarAlumno042(e, { menor: true });
    const cliente = await sembrarAlumno042(e, { estado: 'CLIENTE' });
    const leidos = await leerDatos(app, x.id, secretaria());
    const vieja = cuerpoDesde(leidos, { version: '0'.repeat(64), alumno: { telefono: '911222333' } });

    const respuestas = [
      await enviarDatos(app, x.id, { ...vieja, nivel: 'BASICO' }, secretaria()),
      await enviarDatos(app, x.id, vieja, secretaria()),
      await editarDatos(app, x.id, secretaria(), { alumno: { dni: e.secretariaA.dni } }),
      await editarDatos(app, menor.id, secretaria(), { apoderado: null }),
      await editarDatos(app, x.id, secretaria(), cambiosAMenor({ confirmacionDelApoderado: { version: 'vieja' } })),
      await enviarDatos(app, cliente.id, vieja, secretaria()),
      await enviarDatos(app, x.id, vieja, cookie042(e.entrenadorA)),
      await enviarDatos(app, x.id, cuerpoDesde(leidos), secretaria()),
    ];

    expect(respuestas.map((r) => r.status)).toEqual([400, 409, 409, 400, 409, 404, 403, 200]);
    expect(await auditoriaDeEdiciones(e.A.id)).toEqual([]);
    expect(await historialDe(e.A.id)).toEqual([]);
  });
});

describe('criterio 26: los valores quedan guardados aparte', () => {
  it('criterio 26: una fila por edición, unida a su entrada, con el valor anterior y el nuevo de lo que cambió y de nada más', async () => {
    const x = await sembrarAlumno042(e, { menor: true });
    const nuevo = dniInventado();

    await editar(x, {
      alumno: { dni: nuevo, telefono: '911-222-333' },
      fichaMedica: { alergias: 'Polvo' },
      apoderado: { telefono: '944555666' },
    });

    const fila = await unicoCambio(x.id);
    const { fila: entrada, datos } = await unicaEntrada();
    expect(fila).toMatchObject({ alumno_id: x.id, auditoria_id: entrada.id });
    expect(fila.valores_antes).toStrictEqual({
      'alumno.dni': x.dni,
      'alumno.telefono': '987654321',
      'fichaMedica.alergias': 'Penicilina',
      'apoderado.telefono': '955123456',
    });
    expect(fila.valores_despues).toStrictEqual({
      'alumno.dni': nuevo,
      'alumno.telefono': '911222333',
      'fichaMedica.alergias': 'Polvo',
      'apoderado.telefono': '944555666',
    });
    expect(claves(fila.valores_antes)).toEqual([...datos.campos].sort());
  });

  it('criterio 26: lo que estaba vacío se guarda como null, y lo que se vacía, también', async () => {
    const x = await sembrarAlumno042(e, { sinDatosOpcionales: true });

    await editar(x, { alumno: { correo: 'nuevo@ejemplo.test' }, fichaMedica: { alergias: null } });

    const fila = await unicoCambio(x.id);
    expect(fila.valores_antes).toStrictEqual({ 'alumno.correo': null, 'fichaMedica.alergias': 'Penicilina' });
    expect(fila.valores_despues).toStrictEqual({
      'alumno.correo': 'nuevo@ejemplo.test',
      'fichaMedica.alergias': null,
    });
  });

  it('criterio 26: el contacto de emergencia que cambia queda con su valor anterior y el nuevo', async () => {
    const x = await sembrarAlumno042(e);

    const cambios = await editar(x, { fichaMedica: { contactoEmergencia: CONTACTO_NUEVO } });

    const fila = await unicoCambio(x.id);
    for (const campo of cambios) expect(campo).toMatch(/^fichaMedica\.contactoEmergencia/);
    expect(claves(fila.valores_antes)).toEqual(cambios);
    expect(claves(fila.valores_despues)).toEqual(cambios);
    for (const valor of ['Carmen Salas Rojas', '912345678']) {
      expect(JSON.stringify(fila.valores_antes)).toContain(valor);
    }
    for (const valor of Object.values(CONTACTO_NUEVO)) {
      expect(JSON.stringify(fila.valores_despues)).toContain(valor);
    }
  });

  it.each(['agregado', 'quitado'] as const)('criterio 26: un apoderado %s se guarda entero', async (caso) => {
    const agregado = caso === 'agregado';
    const x = await sembrarAlumno042(e, agregado ? {} : { apoderado: true });
    const nuevo = apoderadoNuevo();
    const entero = agregado ? nuevo : x.datos.apoderado!;

    const cambios = await editar(x, agregado ? cambiosAMenor({ apoderado: nuevo }) : { apoderado: null });

    const fila = await unicoCambio(x.id);
    expect(claves(fila.valores_antes)).toEqual(cambios);
    expect(claves(fila.valores_despues)).toEqual(cambios);
    const [conEl, sinEl] = agregado
      ? [fila.valores_despues, fila.valores_antes]
      : [fila.valores_antes, fila.valores_despues];
    for (const valor of Object.values(entero)) {
      expect(JSON.stringify(conEl)).toContain(String(valor));
      expect(JSON.stringify(sinEl)).not.toContain(String(valor));
    }
  });

  it('criterio 26: con tres ediciones seguidas se reconstruye el dato original', async () => {
    const x = await sembrarAlumno042(e);
    const ediciones: CambiosDelCuerpo042[] = [
      { alumno: { dni: dniInventado() }, fichaMedica: { alergias: 'Polvo' } },
      { alumno: { telefono: '911222333', correo: null }, fichaMedica: { alergias: 'Polen' } },
      { alumno: { dni: dniInventado() }, fichaMedica: { alergias: 'Ninguna conocida' } },
    ];
    const filas: FilaCambio[] = [];

    for (const [i, cambios] of ediciones.entries()) {
      aplicacion.reloj.fijar(new Date(AHORA_042.getTime() + i * 60_000));
      await editar(x, cambios);
      const todas = await historialDe(e.A.id, x.id);
      const nuevas = todas.filter((fila) => !filas.some((vista) => vista.id === fila.id));
      expect(nuevas).toHaveLength(1);
      filas.push(nuevas[0]!);
    }

    const actual = await leerDatos(app, x.id, secretaria());
    const dato: Record<string, unknown> = {
      'alumno.dni': actual.alumno.dni,
      'alumno.telefono': actual.alumno.telefono,
      'alumno.correo': actual.alumno.correo,
      'fichaMedica.alergias': actual.fichaMedica.alergias,
    };
    for (const fila of [...filas].reverse()) Object.assign(dato, fila.valores_antes);
    expect(dato).toEqual({
      'alumno.dni': x.dni,
      'alumno.telefono': '987654321',
      'alumno.correo': 'valeria.mendoza@ejemplo.test',
      'fichaMedica.alergias': 'Penicilina',
    });
    expect(new Set(filas.map((fila) => fila.auditoria_id)).size).toBe(3);
  });
});

describe('criterio 28: sin auditoría no hay cambio', () => {
  it.each<[string, string, string]>([
    ['la entrada de auditoría', 'auditoria', `WHEN (NEW.accion = '${ACCION_DATOS_EDITADOS}')`],
    ['el historial', 'cambios_datos_alumno', ''],
  ])(
    'criterio 28: si falla %s, se deshace todo, también la cuenta y los consentimientos, y el alumno conserva su sesión',
    async (_caso, tabla, condicion) => {
      const x = await sembrarAlumno042(e);
      const leidos = await leerDatos(app, x.id, secretaria());
      const cuerpo = cuerpoDesde(
        leidos,
        cambiosAMenor({
          alumno: { dni: dniInventado(), nombres: 'Valentina' },
          confirmacionDelApoderado: { version: VERSION_CONSENTIMIENTOS },
        }),
      );
      const antes = await fotoDeDatos(e.A.id);
      await provocarFallo(tabla, 'INSERT', condicion);

      const respuesta = await enviarDatos(app, x.id, cuerpo, secretaria());

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(500);
      expect(respuesta.body).toMatchObject({ codigo: 'ERROR_INTERNO' });
      await quitarFallo();
      expect(await fotoDeDatos(e.A.id)).toEqual(antes);
      expect((await pedir(app, 'get', '/api/sesion', { cookie: cookie042(x.cuenta!) })).status).toBe(200);
      // Sin el fallo, el mismo envío entra: el 500 venía de la auditoría y no dejó nada a medias.
      const otra = await enviarDatos(app, x.id, cuerpo, secretaria());
      expect(otra.status, JSON.stringify(otra.body)).toBe(200);
    },
  );
});
