// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { NOMBRE_GRADO_COLEGIO, NOMBRE_PARENTESCO } from '@aquagestion/contratos';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { conFilaRetenida } from '../../utilidades/carreras';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  AHORA_042,
  type AlumnoSembrado042,
  auditoriaDeEdiciones,
  type CambiosDelCuerpo042,
  cookie042,
  crearApp042,
  crearEscenario042,
  cuerpoDesde,
  editarDatos,
  enviarDatos,
  leerDatos,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import {
  cambiosAMenor,
  historialDe,
  sembrarAlumnoUnico,
  textosLibresDe,
} from '../../utilidades/datos-alumno-042-menores';
import { type AppInscripciones, type EscenarioInscripcion, IP_RE } from '../../utilidades/inscripciones';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  actualizarUsuario,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  dniInventado,
  fijarEstadoDeAcademia,
  pedir,
} from '../../utilidades/usuarios';
import { entradasDelZip, halladosEnElZip } from '../reportes-inscripciones-en-linea/utilidades';
import { PATRON_UUID, RUTA_AUDITORIA, sinCodigosNiIds, type Detalle, type Fila } from './utilidades';
import {
  ACCION_DATOS_CONSULTADOS,
  conInsercionesDeAuditoriaRetenidas,
  exigirRutaDatosAnteriores,
  exigirRutaXlsx,
  rutaDatosAnteriores,
  rutaXlsx,
} from './utilidades-036b';

// Criterio 23 (crítico, P-1, D-43 punto 14): «Ver datos anteriores» de una edición de alumno. Valor anterior y nuevo de lo personal, del contacto y del
// apoderado que cambió, DNI incluido; los de salud solo dicen que cambiaron; los valores salen solo por esta ruta; 404 para otra operación, B o inventado.
// Criterio 24 (crítico, P-3, RNF-05): queda `DATOS_ANTERIORES_CONSULTADOS`, como mucho una por persona, edición y día de Lima, también a la vez; sin
// registro no hay datos (500); si deja de estar vigente, 401.
//
// Lo que fija y la spec no dice: `alumno` de la respuesta es el mismo objeto que el `alumno` del detalle; un valor vacío es `null`; fechas `dd/mm/aaaa`
// y grado y parentesco con la palabra del sistema. «Celular» y «Teléfono» valen para los números (el ejemplo de la spec dice «Celular del apoderado»).

const AHORA = AHORA_042; // 11/11/2026 10:00 de Lima
/** Las ediciones se hacen seis días antes, así «de qué fecha es la edición» no se confunde con la consulta. */
const EDITADO_EL = new Date('2026-11-05T15:00:00.000Z');

const { destino, lineas } = crearDestinoDeRegistro();

let aplicacion: AppInscripciones;
let app: NestExpressApplication;
let e: EscenarioInscripcion;

beforeAll(async () => {
  aplicacion = await crearApp042({ nivelRegistro: 'trace', destinoRegistro: destino });
  app = aplicacion.app;
});
afterAll(async () => {
  await aplicacion?.app.close();
});
beforeEach(async () => {
  await quitarFallo();
  aplicacion.reloj.fijar(AHORA);
  e = await crearEscenario042();
});
afterEach(async () => {
  await quitarFallo();
});

const quitarFallo = () => ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.zz_fallo_036b() CASCADE');

interface Dato {
  dato: string;
  antes?: string | null;
  despues?: string | null;
  reservado?: boolean;
}
interface Respuesta {
  alumno: unknown;
  datos: Dato[];
}

const admin = (ahora: Date = AHORA): string => cookie042(e.adminA, ahora);

const pedirAnteriores = (id: string, cookie: string | undefined = admin()): request.Test =>
  pedir(app, 'get', rutaDatosAnteriores(id), { cookie });

async function anteriores(id: string, cookie: string = admin()): Promise<Respuesta> {
  exigirRutaDatosAnteriores(app);
  const r = await pedirAnteriores(id, cookie);
  expect(r.status, r.text).toBe(200);
  expect(r.headers['cache-control']).toContain('no-store');
  expect(Object.keys(r.body as object).sort()).toEqual(['alumno', 'datos']);
  return r.body as Respuesta;
}

const consultas = (academiaId = e.A.id) => leerAuditoriaDeAcademia(academiaId, ACCION_DATOS_CONSULTADOS);

/** Edita a `x` por la API (la secretaria de su academia, el día 05/11) y devuelve el id del registro `ALUMNO_DATOS_EDITADOS`. */
async function editar(x: AlumnoSembrado042, cambios: CambiosDelCuerpo042): Promise<string> {
  aplicacion.reloj.fijar(EDITADO_EL);
  const enB = x.academiaId === e.B.id;
  const antes = new Set((await auditoriaDeEdiciones(x.academiaId)).map((f) => f.id));
  const respuesta = await editarDatos(app, x.id, cookie042(enB ? e.secretariaB : e.secretariaA, EDITADO_EL), cambios);
  expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(200);
  aplicacion.reloj.fijar(AHORA);
  const nuevas = (await auditoriaDeEdiciones(x.academiaId)).filter((f) => !antes.has(f.id));
  expect(nuevas).toHaveLength(1);
  return nuevas[0]!.id;
}

const dato = (datos: Dato[], nombre: RegExp): Dato => {
  const hallados = datos.filter((d) => nombre.test(d.dato));
  expect(hallados, `«${String(nombre)}» en ${JSON.stringify(datos)}`).toHaveLength(1);
  return hallados[0]!;
};

const esperar = (d: Dato, antes: RegExp | string | null, despues: RegExp | string | null): void => {
  expect(Object.keys(d).sort(), d.dato).toEqual(['antes', 'dato', 'despues']);
  for (const [columna, valor, esperado] of [
    ['antes', d.antes, antes],
    ['después', d.despues, despues],
  ] as const) {
    if (esperado instanceof RegExp) expect(valor ?? '', `${d.dato}, ${columna}`).toMatch(esperado);
    else expect(valor, `${d.dato}, ${columna}`).toBe(esperado);
  }
};

const reservado = (d: Dato): void => {
  expect(d).toStrictEqual({ dato: d.dato, reservado: true });
};

const celular = (numero: string): RegExp =>
  new RegExp(`^${numero.slice(0, 3)} ?${numero.slice(3, 6)} ?${numero.slice(6)}$`);

async function ponerCelularDelApoderado(x: AlumnoSembrado042, telefono: string): Promise<void> {
  await ejecutarComo(
    'propietario',
    'UPDATE apoderados SET telefono = $2 WHERE alumno_id = $1::uuid',
    [x.id, telefono],
    { academiaId: x.academiaId },
  );
}

/** Un alumno con apoderado y una edición de casi todo. */
async function edicionCompleta() {
  const x = await sembrarAlumno042(e, { apoderado: true });
  await ponerCelularDelApoderado(x, '987000111');
  const dni = dniInventado();
  const dniDelApoderado = dniInventado();
  const id = await editar(x, {
    alumno: {
      dni,
      telefono: '911222333',
      direccion: 'Jr. Nueva 45',
      fechaNacimiento: '1996-06-21',
      gradoColegio: 'SUPERIOR_TECNICO',
      correo: null,
    },
    fichaMedica: {
      alergias: 'CanarioAlergiaNueva',
      tipoSangre: 'AB_NEGATIVO',
      seguro: 'CanarioSeguroNuevo',
      contactoEmergencia: { nombre: 'Pedro Vega Luna', telefono: '966555444' },
    },
    apoderado: { telefono: '987000222', parentesco: 'PADRE', dni: dniDelApoderado },
  });
  return { x, id, dni, dniDelApoderado };
}

describe('criterio 23: el antes y el después, con los de salud reservados', () => {
  it('el ejemplo de la spec y cada campo que cambió, con su valor, también el DNI; y nada más', async () => {
    const { x, id, dni, dniDelApoderado } = await edicionCompleta();

    const respuesta = await anteriores(id);
    const d = respuesta.datos;

    esperar(dato(d, /^DNI$/), x.dni, dni);
    esperar(dato(d, /^(Celular|Tel[eé]fono) del apoderado$/), celular('987000111'), celular('987000222'));
    esperar(dato(d, /^(Celular|Tel[eé]fono)$/), celular('987654321'), celular('911222333'));
    esperar(dato(d, /^Direcci[oó]n$/), 'Av. Los Pinos 123', 'Jr. Nueva 45');
    esperar(dato(d, /^Fecha de nacimiento$/), '20/05/1995', '21/06/1996');
    esperar(dato(d, /^Grado/), NOMBRE_GRADO_COLEGIO.UNIVERSIDAD, NOMBRE_GRADO_COLEGIO.SUPERIOR_TECNICO);
    esperar(dato(d, /^Correo$/), 'valeria.mendoza@ejemplo.test', null);
    esperar(dato(d, /^Nombre del contacto/), 'Carmen Salas Rojas', 'Pedro Vega Luna');
    esperar(dato(d, /^(Celular|Tel[eé]fono) del contacto/), celular('912345678'), celular('966555444'));
    esperar(dato(d, /^Parentesco/), NOMBRE_PARENTESCO.MADRE, NOMBRE_PARENTESCO.PADRE);
    esperar(dato(d, /^DNI del apoderado$/), x.datos.apoderado!.dni, dniDelApoderado);
    for (const nombre of [/^Alergias$/, /^Tipo de sangre$/, /^Seguro$/]) reservado(dato(d, nombre));
    expect(d).toHaveLength(14);

    const texto = JSON.stringify(respuesta);
    for (const oculto of ['Penicilina', 'CanarioAlergiaNueva', 'CanarioSeguroNuevo', 'Seguro Inventado', 'O+', 'AB−']) {
      expect(texto, `salud: ${oculto}`).not.toContain(oculto);
    }
    for (const codigo of ['O_POSITIVO', 'AB_NEGATIVO', 'SUPERIOR_TECNICO', 'fichaMedica', 'apoderado.', 'alumno.']) {
      expect(texto, codigo).not.toContain(codigo);
    }
  });

  it('el `alumno` es el mismo que el del detalle, y el detalle avisa que hay datos anteriores', async () => {
    const { id, x } = await edicionCompleta();

    const respuesta = await anteriores(id);
    const detalle = await pedir(app, 'get', `${RUTA_AUDITORIA}/${id}`, { cookie: admin() });

    expect(detalle.status).toBe(200);
    const d = detalle.body as Detalle;
    expect(d.tieneDatosAnteriores).toBe(true);
    expect(respuesta.alumno).toEqual(d.alumno);
    expect(d.alumno).toMatchObject({ id: x.id, nombres: 'Valeria', apellidos: 'Mendoza Salas' });
  });

  it('si solo cambió un dato de salud, dice que cambió y ningún valor', async () => {
    const x = await sembrarAlumno042(e);
    const id = await editar(x, { fichaMedica: { alergias: null, enfermedades: 'CanarioEnfermedad' } });

    const respuesta = await anteriores(id);

    expect(respuesta.datos).toHaveLength(2);
    reservado(dato(respuesta.datos, /^Alergias$/));
    reservado(dato(respuesta.datos, /^Enfermedades$/));
    for (const oculto of ['Penicilina', 'CanarioEnfermedad', 'Asma leve']) {
      expect(JSON.stringify(respuesta)).not.toContain(oculto);
    }
  });

  it('lo que estaba vacío va como null en «antes»', async () => {
    const x = await sembrarAlumno042(e, { sinDatosOpcionales: true });
    const id = await editar(x, { alumno: { correo: 'nuevo@ejemplo.test', direccion: 'Jr. Uno 1' } });

    const respuesta = await anteriores(id);

    expect(respuesta.datos).toHaveLength(2);
    esperar(dato(respuesta.datos, /^Correo$/), null, 'nuevo@ejemplo.test');
    esperar(dato(respuesta.datos, /^Direcci[oó]n$/), null, 'Jr. Uno 1');
  });

  it('un apoderado agregado sale entero, con «antes» vacío', async () => {
    const x = await sembrarAlumno042(e);
    const id = await editar(x, cambiosAMenor());

    const respuesta = await anteriores(id);

    const delApoderado = respuesta.datos.filter((d) => /apoderado/i.test(d.dato));
    expect(delApoderado).toHaveLength(6);
    for (const d of delApoderado) expect(d.antes, d.dato).toBeNull();
  });

  it('se ve el historial de una edición aunque después se vuelva a editar', async () => {
    const x = await sembrarAlumno042(e);
    const primera = await editar(x, { alumno: { telefono: '911222333' } });
    const segunda = await editar(x, { alumno: { telefono: '944555666' } });

    esperar(
      dato((await anteriores(primera)).datos, /^(Celular|Tel[eé]fono)$/),
      celular('987654321'),
      celular('911222333'),
    );
    esperar(
      dato((await anteriores(segunda)).datos, /^(Celular|Tel[eé]fono)$/),
      celular('911222333'),
      celular('944555666'),
    );
  });
});

describe('criterio 23: los valores salen solo por esta ruta', () => {
  /** El cuerpo como buffer, aunque sea un Excel. */
  async function binario(peticion: request.Test): Promise<{ status: number; cuerpo: Buffer }> {
    const r = await peticion.buffer(true).parse((flujo, listo) => {
      const trozos: Buffer[] = [];
      flujo.on('data', (trozo: Buffer) => trozos.push(trozo));
      flujo.on('end', () => listo(null, Buffer.concat(trozos)));
    });
    return { status: r.status, cuerpo: r.body as Buffer };
  }

  it('ni la lista, ni el detalle, ni las opciones, ni el Excel, ni el registro técnico los llevan', async () => {
    const { x, antes, despues } = await sembrarAlumnoUnico(e);
    const cookieDeSecretaria = cookie042(e.secretariaA);
    const leidos = await leerDatos(app, x.id, cookieDeSecretaria);
    await enviarDatos(
      app,
      x.id,
      cuerpoDesde(leidos, {
        alumno: despues.alumno,
        fichaMedica: despues.fichaMedica,
        apoderado: despues.apoderado,
      }),
      cookieDeSecretaria,
    ).expect(200);
    const [edicion] = await auditoriaDeEdiciones(e.A.id);
    const fechas = ['23/07/1993', '24/08/1994'];
    // Los nombres de hoy se ven en la lista; los anteriores y lo demás, no.
    const prohibidos = [
      ...textosLibresDe(antes),
      ...textosLibresDe(despues).filter((v) => v !== despues.alumno.nombres && v !== despues.alumno.apellidos),
      ...fechas,
    ];
    exigirRutaXlsx(app);
    exigirRutaDatosAnteriores(app);
    lineas.length = 0;

    for (const ruta of [
      `${RUTA_AUDITORIA}?desde=2026-11-01`,
      `${RUTA_AUDITORIA}/${edicion!.id}`,
      `${RUTA_AUDITORIA}/opciones`,
    ]) {
      const r = await pedir(app, 'get', ruta, { cookie: admin() });
      expect(r.status, r.text).toBe(200);
      for (const valor of prohibidos) expect(r.text.replace(PATRON_UUID, ''), `${ruta}: ${valor}`).not.toContain(valor);
    }
    const excel = await binario(pedir(app, 'get', rutaXlsx('desde=2026-11-01'), { cookie: admin() }));
    expect(excel.status, excel.cuerpo.toString().slice(0, 300)).toBe(200);
    expect(halladosEnElZip(await entradasDelZip(excel.cuerpo), prohibidos)).toEqual([]);

    // La consulta sí los entrega (control), y el registro técnico no los anota.
    const respuesta = await anteriores(edicion!.id);
    expect(JSON.stringify(respuesta)).toContain(antes.alumno.dni);
    const registro = lineas.join('\n');
    expect(registro.length, 'el registro técnico debe anotar las peticiones').toBeGreaterThan(0);
    for (const valor of [...prohibidos, antes.alumno.nombres, despues.alumno.nombres]) {
      expect(registro, `registro técnico: ${valor}`).not.toContain(valor);
    }
  });
});

describe('criterio 23: un registro de otra operación, de B o inventado, el mismo 404', () => {
  it('responden igual y no dejan registro', async () => {
    const x = await sembrarAlumno042(e);
    const mio = await editar(x, { alumno: { telefono: '911222333' } });
    const deB = await sembrarAlumno042(e, { academia: 'B' });
    const ajeno = await editar(deB, { alumno: { telefono: '911222333' } });
    const otra = randomUUID();
    await ejecutarComo(
      'propietario',
      `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id)
       VALUES ($1::uuid, $2::uuid, $3, 'USUARIO', $4::uuid, 'ALUMNO_FOTO_ACTUALIZADA', 'alumno', $5)`,
      [otra, e.A.id, AHORA, e.secretariaA.id, x.id],
      { academiaId: e.A.id },
    );
    exigirRutaDatosAnteriores(app);

    const inventado = await pedirAnteriores(randomUUID());
    expect(inventado.status, inventado.text).toBe(404);
    expect(inventado.body).toMatchObject({ codigo: 'NO_ENCONTRADO' });
    for (const [caso, id] of [
      ['de B', ajeno],
      ['otra operación', otra],
      ['no es un uuid', 'no-es-un-uuid'],
      ['el alumno', x.id],
    ] as const) {
      const r = await pedirAnteriores(id);
      expect([r.status, r.body], caso).toEqual([404, inventado.body]);
      expect(r.headers['cache-control'], caso).toContain('no-store');
    }
    // B no ve lo de A.
    const desdeB = await pedirAnteriores(mio, cookie042(e.adminB));
    expect([desdeB.status, desdeB.body]).toEqual([404, inventado.body]);
    expect(await consultas()).toEqual([]);
    expect(await consultas(e.B.id)).toEqual([]);
    // El de A, con su administrador, sí (control).
    expect((await pedirAnteriores(mio)).status).toBe(200);
    expect((await pedirAnteriores(ajeno, cookie042(e.adminB))).status).toBe(200);
  });
});

describe('criterio 23: solo el administrador', () => {
  let id = '';
  beforeEach(async () => {
    const x = await sembrarAlumno042(e);
    id = await editar(x, { alumno: { telefono: '911222333' } });
  });

  const rechazo = async (cookie: string | undefined, estado: number, codigo: string, quien: string) => {
    const r = await pedirAnteriores(id, cookie ?? '');
    expect([r.status, (r.body as { codigo?: string }).codigo], `${quien}: ${r.text}`).toEqual([estado, codigo]);
    expect(r.headers['cache-control'], quien).toContain('no-store');
    expect(r.text, quien).not.toContain('987654321');
  };

  it('secretaria, entrenador y alumno, 403; sin sesión o Superadmin, 401; suspendida o clave pendiente, los 403; nada se escribe', async () => {
    exigirRutaDatosAnteriores(app);
    for (const quien of ['secretariaA', 'entrenadorA', 'alumnoA'] as const) {
      await rechazo(cookie042(e[quien]), 403, 'SIN_PERMISO', quien);
    }
    await rechazo(undefined, 401, 'NO_AUTENTICADO', 'sin sesión');
    await rechazo(cookieDeSesion(e.superadmin, AHORA), 401, 'NO_AUTENTICADO', 'Superadmin');
    const pendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', debeCambiarClave: true });
    await rechazo(cookie042(pendiente), 403, 'CAMBIO_DE_CLAVE_OBLIGATORIO', 'clave pendiente');
    await actualizarUsuario(e.A.id, e.adminA.id, { estado: 'INACTIVO', version_token: 1 });
    await rechazo(cookieDeUsuario(e.adminA, AHORA), 401, 'NO_AUTENTICADO', 'desactivado');
    await actualizarUsuario(e.A.id, e.adminA.id, { estado: 'ACTIVO', version_token: 0 });
    await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');
    await rechazo(admin(), 403, 'ACADEMIA_SUSPENDIDA', 'suspendida');
    expect(await consultas()).toEqual([]);
  });

  it('HEAD, POST, PUT, PATCH y DELETE responden 404 y no escriben', async () => {
    exigirRutaDatosAnteriores(app);
    for (const metodo of ['head', 'post', 'put', 'patch', 'delete'] as const) {
      const cuerpo = metodo === 'head' ? undefined : {};
      const r = await pedir(app, metodo, rutaDatosAnteriores(id), { cookie: admin(), cuerpo });
      expect(r.status, metodo).toBe(404);
    }
    expect(await consultas()).toEqual([]);
  });
});

describe('criterio 24: queda registrado quién los vio', () => {
  let x: AlumnoSembrado042;
  let id = '';
  beforeEach(async () => {
    x = await sembrarAlumno042(e, { apoderado: true });
    await ponerCelularDelApoderado(x, '987000111');
    id = await editar(x, { apoderado: { telefono: '987000222' }, fichaMedica: { alergias: 'CanarioAlergiaNueva' } });
  });

  it('una entrada con quién, cuándo, la IP, de qué alumno y edición, sin valores', async () => {
    await anteriores(id);

    const filas = await consultas();
    expect(filas).toHaveLength(1);
    const [fila] = filas;
    expect(fila).toMatchObject({ actor_tipo: 'USUARIO', actor_id: e.adminA.id, fecha_hora: AHORA });
    expect(fila!.ip).toMatch(IP_RE);
    const texto = JSON.stringify(fila);
    expect(texto, 'de qué alumno').toContain(x.id);
    const [cambio] = await historialDe(e.A.id, x.id);
    expect(
      [id, cambio!.id].some((edicion) => texto.includes(edicion)),
      `de qué edición: ${texto}`,
    ).toBe(true);
    for (const valor of [
      '987000111',
      '987000222',
      'CanarioAlergiaNueva',
      'Penicilina',
      x.dni,
      x.datos.apoderado!.dni,
    ]) {
      expect(texto, valor).not.toContain(valor);
    }
    expect(await consultas(e.B.id)).toEqual([]);
  });

  it('en la auditoría se lee «Vio los datos anteriores de un alumno», con de quién y de qué fecha es la edición', async () => {
    await anteriores(id);
    const [fila] = await consultas();

    const r = await pedir(app, 'get', `${RUTA_AUDITORIA}/${fila!.id}`, { cookie: admin() });

    expect(r.status, r.text).toBe(200);
    const d = r.body as Detalle;
    expect(d).toMatchObject({
      tipo: 'Consultas y descargas',
      operacion: 'Vio los datos anteriores de un alumno',
      hayOtrosDatos: false,
      tieneDatosAnteriores: false,
      motivo: null,
      quien: { rol: 'Administrador', inactivo: false },
    });
    expect(d.ip).toMatch(IP_RE);
    expect(d.alumno).toEqual({ id: x.id, nombres: 'Valeria', apellidos: 'Mendoza Salas', inactivo: false });
    expect(
      `${d.sobre ?? ''} ${d.datos.map((uno) => `${uno.antes ?? ''} ${uno.despues}`).join(' ')}`,
      'la fecha de la edición (05/11/2026), no la de la consulta',
    ).toContain('05/11/2026');
    sinCodigosNiIds(d);
    for (const valor of ['987000111', '987000222', 'Penicilina', x.dni]) expect(r.text).not.toContain(valor);
    // Y es un registro sobre ese alumno.
    const lista = await pedir(app, 'get', `${RUTA_AUDITORIA}?desde=2026-11-01&alumnoId=${x.id}`, { cookie: admin() });
    expect((lista.body as { operaciones: Fila[] }).operaciones.map((f) => f.id)).toContain(fila!.id);
    const otro = await sembrarAlumno042(e);
    const delOtro = await pedir(app, 'get', `${RUTA_AUDITORIA}?desde=2026-11-01&alumnoId=${otro.id}`, {
      cookie: admin(),
    });
    expect((delOtro.body as { operaciones: Fila[] }).operaciones).toEqual([]);
  });

  it('una sola por persona, edición y día; otra persona u otra edición suman la suya', async () => {
    const otroAdmin = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN' });
    const segunda = await editar(x, { alumno: { telefono: '911222333' } });

    for (let i = 0; i < 3; i += 1) await anteriores(id);
    expect(await consultas()).toHaveLength(1);
    await anteriores(id, cookie042(otroAdmin));
    expect(await consultas()).toHaveLength(2);
    await anteriores(segunda);
    await anteriores(segunda);

    const filas = await consultas();
    expect(filas).toHaveLength(3);
    expect(filas.map((f) => f.actor_id).sort()).toEqual([e.adminA.id, e.adminA.id, otroAdmin.id].sort());
  });

  describe.each(['UTC', 'Asia/Tokyo'])('el día es el de Lima, con el proceso en TZ=%s', (zona) => {
    let tzOriginal: string | undefined;
    beforeEach(() => {
      tzOriginal = process.env['TZ'];
      process.env['TZ'] = zona;
    });
    afterEach(() => {
      if (tzOriginal === undefined) delete process.env['TZ'];
      else process.env['TZ'] = tzOriginal;
    });

    const consultarEn = async (instante: string): Promise<number> => {
      const ahora = new Date(instante);
      aplicacion.reloj.fijar(ahora);
      await anteriores(id, admin(ahora));
      return (await consultas()).length;
    };

    it('las 18:59 y las 19:01 de Lima (otro día en UTC) son el mismo día; las 23:59:59.999 y las 00:00, dos', async () => {
      expect(await consultarEn('2026-11-11T18:59:00.000-05:00')).toBe(1);
      expect(await consultarEn('2026-11-11T19:01:00.000-05:00')).toBe(1);
      expect(await consultarEn('2026-11-11T23:59:59.999-05:00')).toBe(1);
      expect(await consultarEn('2026-11-12T00:00:00.000-05:00')).toBe(2);
      expect(await consultarEn('2026-11-12T23:59:59.999-05:00')).toBe(2);
    });
  });

  it('dos pedidos a la vez de la misma persona dejan una sola entrada y los dos reciben los datos', async () => {
    exigirRutaDatosAnteriores(app);

    const { resultados, todasEsperaron } = await conInsercionesDeAuditoriaRetenidas(
      [0, 1].map(() => () => pedirAnteriores(id).then((r) => r)),
    );

    expect(todasEsperaron, 'los dos pedidos deben quedar esperando antes de soltar').toBe(true);
    expect(resultados.map((r) => r.status)).toEqual([200, 200]);
    expect(await consultas()).toHaveLength(1);
  });

  it('dos personas a la vez dejan una cada una', async () => {
    exigirRutaDatosAnteriores(app);
    const otroAdmin = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN' });
    const cookies = [admin(), cookie042(otroAdmin)];

    const { resultados } = await conInsercionesDeAuditoriaRetenidas(
      cookies.map((cookie) => () => pedirAnteriores(id, cookie).then((r) => r)),
    );

    expect(resultados.map((r) => r.status)).toEqual([200, 200]);
    expect((await consultas()).map((f) => f.actor_id).sort()).toEqual([e.adminA.id, otroAdmin.id].sort());
  });

  it('si no se puede escribir el registro, 500 y no se entrega nada; al quitar el fallo, sí', async () => {
    exigirRutaDatosAnteriores(app);
    await ejecutarComo(
      'propietario',
      `CREATE FUNCTION public.zz_fallo_036b() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN RAISE EXCEPTION 'fallo de prueba 036b'; END $$`,
    );
    await ejecutarComo(
      'propietario',
      `CREATE TRIGGER zz_fallo_036b BEFORE INSERT ON auditoria FOR EACH ROW
        WHEN (NEW.accion = '${ACCION_DATOS_CONSULTADOS}') EXECUTE FUNCTION public.zz_fallo_036b()`,
    );

    const r = await pedirAnteriores(id);

    expect(r.status, r.text).toBe(500);
    expect(r.headers['cache-control']).toContain('no-store');
    for (const valor of ['987000111', '987000222', 'Valeria', 'fallo de prueba']) expect(r.text).not.toContain(valor);
    expect(await consultas()).toEqual([]);

    await quitarFallo();
    expect((await pedirAnteriores(id)).status).toBe(200);
    expect(await consultas()).toHaveLength(1);
  });

  it.each([
    ['desactivar', 401, 0],
    ['solo-version', 401, 0],
    ['bloquear-sin-cambiar', 200, 1],
  ] as const)(
    'si deja de estar vigente mientras tanto (%s), responde %i y quedan %i entradas',
    async (cambio, estado, entradas) => {
      exigirRutaDatosAnteriores(app);

      const { resultado } = await conFilaRetenida({
        academiaId: e.A.id,
        actorId: e.adminA.id,
        cambio,
        liberar: 'COMMIT',
        enviar: () => pedirAnteriores(id).then((r) => r),
      });

      expect(resultado.status, resultado.text).toBe(estado);
      if (estado !== 200) expect(resultado.text).not.toContain('987000111');
      expect(await consultas()).toHaveLength(entradas);
    },
  );
});
