import { FOTO_TAMANO_MAXIMO } from '@aquagestion/contratos';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archivoDePrueba, error, llamadas, mostrar, peticiones, sesionDe, simularApi } from '../../pruebas-api';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';
import {
  BEATRIZ,
  consentimiento,
  ERNESTO,
  foto,
  fotoDelPersonal,
  fotosDelAlumno,
  ID_FOTO_1,
  ID_FOTO_2,
  ID_FOTO_3,
  misFotos,
  RUTA_CONSENTIMIENTO,
  RUTA_FOTOS_DEL_ALUMNO,
  RUTA_MIS_FOTOS,
  RUTA_REGISTRAR_CONSENTIMIENTO,
  rutaBorrarFoto,
  RUTA_SUBIR_FOTO,
  SIN_CONSENTIMIENTO,
} from './pruebas-multimedia';

// Spec 014a, criterios 28, 29 y 30: «Fotos» del entrenador y del administrador, «Mis fotos» del alumno y «Uso de imagen» de recepción. La API se simula;
// quién ve cada archivo, el consentimiento y el límite los prueba el backend. El reloj del navegador marca otro mes que la API: la web usa el de la API.

const RUTA_FICHA = `GET /api/mis-alumnos/${ID_ALUMNO}`;
const RUTA_PROGRESO = `GET /api/mis-alumnos/${ID_ALUMNO}/evaluaciones`;
const RUTA_ASISTENCIA = `GET /api/mis-alumnos/${ID_ALUMNO}/asistencias?mes=2026-11`;
const RUTA_CARNET = `GET /api/alumnos/${ID_ALUMNO}/carnet`;

const FICHA = {
  hoy: '2026-11-30',
  mesesDeAsistencia: ['2026-11', '2026-10'],
  alumno: {
    id: ID_ALUMNO,
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    edad: 11,
    foto: null,
    nivel: 'BASICO',
  },
  fichaMedica: null,
  apoderado: null,
  clases: [],
};

const PROGRESO = {
  mesEnCurso: '2026-11',
  alumno: { id: ID_ALUMNO, nombres: 'Lucía Fernanda', apellidos: 'Prado Quispe', nivel: 'BASICO' },
  estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
  miEvaluacionDelMes: null,
  evaluaciones: [],
  recomendacion: null,
  pendienteDeOtro: null,
};

// El panel del alumno mínimo (sin mensualidad): lo que se prueba aquí es «Mis fotos»; el resto del panel lo prueba `panel-alumno/PanelDelAlumno.test.tsx`.
const PANEL_DEL_ALUMNO = {
  hoy: '2026-11-26',
  mesEnCurso: '2026-11',
  alumno: {
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    dni: '45678912',
    nivel: 'BASICO',
    edad: 11,
    estado: 'ALUMNO_ACTIVO',
  },
  mensualidad: { estado: null, actual: null, siguiente: null, pagadoHasta: null, proximoInicio: null },
  mesesDeAsistencia: ['2026-11', '2026-10'],
};
const MI_PROGRESO = {
  mesEnCurso: '2026-11',
  nivel: 'BASICO',
  estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
  evaluaciones: [],
};

function servidor(rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO', rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': () => {
      const { usuario: quien } = sesionDe(rol, { id: 'a0000000-0000-4000-8000-0000000000a1' });
      // El entrenador de estas pruebas es Ernesto, autor de las dos fotos de noviembre; la de octubre es de Beatriz.
      return { estado: 200, cuerpo: { usuario: { ...quien, ...(rol === 'ENTRENADOR' ? ERNESTO : {}) } } };
    },
    [RUTA_FICHA]: () => ({ estado: 200, cuerpo: FICHA }),
    [RUTA_PROGRESO]: () => ({ estado: 200, cuerpo: PROGRESO }),
    [RUTA_ASISTENCIA]: () => ({ estado: 200, cuerpo: { mes: '2026-11', matricula: null, registros: [] } }),
    [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    'GET /api/mi-panel': () => ({ estado: 200, cuerpo: PANEL_DEL_ALUMNO }),
    'GET /api/mi-panel/asistencias?mes=2026-11': () => ({
      estado: 200,
      cuerpo: { mes: '2026-11', matricula: null, registros: [] },
    }),
    'GET /api/mi-panel/progreso': () => ({ estado: 200, cuerpo: MI_PROGRESO }),
    // Spec 041a: los comentarios de cada pantalla (su contenido lo prueba `comentarios/Comentarios.test.tsx`); aquí no hay ninguno.
    [`GET /api/mis-alumnos/${ID_ALUMNO}/comentarios`]: () => ({
      estado: 200,
      cuerpo: { comentarios: [], hayMas: false },
    }),
    [`GET /api/alumnos/${ID_ALUMNO}/comentarios`]: () => ({ estado: 200, cuerpo: { comentarios: [], hayMas: false } }),
    'GET /api/mi-panel/comentarios': () => ({ estado: 200, cuerpo: { comentarios: [], hayMas: false } }),
    ...rutas,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // El reloj del navegador marca marzo de 2027; la API, noviembre de 2026. Solo se finge la fecha.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-15T15:00:00.000Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

const usuario = () => userEvent.setup();

/** La sección ya cargada: mientras carga o cuando falla es otro elemento que cuando muestra la lista, así que se espera a que deje de decir «Cargando…». */
async function seccionCargada(nombre: string) {
  await waitFor(() => {
    const seccion = screen.getByRole('region', { name: nombre });
    expect(within(seccion).queryByText(/^Cargando /)).not.toBeInTheDocument();
  });
  return screen.getByRole('region', { name: nombre });
}

const seccionFotos = () => seccionCargada('Fotos');

describe('ficha del entrenador: sección «Fotos» (criterio 28)', () => {
  it('muestra las fotos por mes con miniaturas que cargan con la sesión, su autor, «N de 20 este mes» y «Borrar» solo en las suyas', async () => {
    servidor('ENTRENADOR', { [RUTA_FOTOS_DEL_ALUMNO]: () => ({ estado: 200, cuerpo: fotosDelAlumno() }) });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    await within(seccion).findByRole('list', { name: 'Fotos de noviembre de 2026' });
    expect(within(seccion).getByRole('heading', { name: 'Noviembre de 2026' })).toBeInTheDocument();
    expect(within(seccion).getByRole('heading', { name: 'Octubre de 2026' })).toBeInTheDocument();
    expect(within(seccion).getByText('2 de 20 este mes')).toBeInTheDocument();
    // Las miniaturas son imágenes de la API: la cookie de la sesión viaja sola, sin direcciones firmadas ni datos en el JSON.
    const miniaturas = [...seccion.querySelectorAll('img')].map((img) => img.getAttribute('src'));
    expect(miniaturas).toEqual([
      `/api/multimedia/${ID_FOTO_1}/miniatura`,
      `/api/multimedia/${ID_FOTO_2}/miniatura`,
      `/api/multimedia/${ID_FOTO_3}/miniatura`,
    ]);
    // Las dos de noviembre son suyas; la de octubre, de Beatriz: la ve, pero no la puede borrar (041b, criterio 44).
    expect(within(seccion).getAllByRole('button', { name: /^Borrar la foto del / })).toHaveLength(2);
    expect(within(seccion).queryByRole('button', { name: 'Borrar la foto del 28/10/2026' })).not.toBeInTheDocument();
    expect(within(seccion).getByLabelText('Subir fotos')).toBeInTheDocument();
    // No usa el reloj del navegador: ninguna marca de marzo de 2027.
    expect(seccion).not.toHaveTextContent('2027');
    expect(within(seccion).getAllByText('Subida por Ernesto Valdivia Soto')).toHaveLength(2);
    expect(within(seccion).getByText('Subida por Beatriz Montoya Ríos')).toBeInTheDocument();
    expect(within(seccion).queryByText('Pendiente')).not.toBeInTheDocument();
  });

  it('sin fotos lo dice, y sin autorización de uso de imagen no hay botón de subir', async () => {
    servidor('ENTRENADOR', {
      [RUTA_FOTOS_DEL_ALUMNO]: () => ({
        estado: 200,
        cuerpo: fotosDelAlumno({
          consentimientoImagen: false,
          multimedia: [],
          subidasDelMes: { usadas: 0, maximo: 20 },
        }),
      }),
    });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    expect(
      await within(seccion).findByText(
        'Lucía Fernanda no tiene autorización de uso de imagen. Pide a recepción que la registre.',
      ),
    ).toBeInTheDocument();
    expect(within(seccion).getByText('Todavía no hay fotos de este alumno.')).toBeInTheDocument();
    expect(within(seccion).queryByLabelText('Subir fotos')).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it('con las 20 del mes dice que ya no caben y no ofrece subir', async () => {
    servidor('ENTRENADOR', {
      [RUTA_FOTOS_DEL_ALUMNO]: () => ({
        estado: 200,
        cuerpo: fotosDelAlumno({ subidasDelMes: { usadas: 20, maximo: 20 } }),
      }),
    });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    expect(await within(seccion).findByText('20 de 20 este mes')).toBeInTheDocument();
    expect(
      within(seccion).getByText('Lucía Fernanda ya tiene las 20 fotos de este mes. Borra alguna para subir otra.'),
    ).toBeInTheDocument();
    expect(within(seccion).queryByLabelText('Subir fotos')).not.toBeInTheDocument();
  });

  it('al tocar una miniatura abre la foto completa con quién la subió y la cierra con «Cerrar»', async () => {
    servidor('ENTRENADOR', { [RUTA_FOTOS_DEL_ALUMNO]: () => ({ estado: 200, cuerpo: fotosDelAlumno() }) });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    const persona = usuario();
    await persona.click(
      await within(seccion).findByRole('button', {
        name: 'Ver la foto del 20/11/2026, subida por Ernesto Valdivia Soto',
      }),
    );
    const visor = await screen.findByRole('dialog', { name: 'Foto del 20/11/2026' });
    expect(within(visor).getByRole('img').getAttribute('src')).toBe(`/api/multimedia/${ID_FOTO_1}/archivo`);
    expect(within(visor).getByText('Subida por Ernesto Valdivia Soto el 20/11/2026 10:00')).toBeInTheDocument();
    await persona.click(within(visor).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('con un 404 (el alumno dejó de estar activo) lo dice sin ofrecer reintentar, y el resto de la ficha sigue', async () => {
    const api = servidor('ENTRENADOR', { [RUTA_FOTOS_DEL_ALUMNO]: () => error('NO_ENCONTRADO', 404) });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    expect(await screen.findByRole('region', { name: 'Progreso' })).toBeInTheDocument();
    const seccion = await seccionFotos();
    expect(await within(seccion).findByRole('alert')).toHaveTextContent('No encontramos');
    expect(within(seccion).queryByRole('button', { name: 'Volver a intentar' })).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_FOTOS_DEL_ALUMNO)).toHaveLength(1);
  });

  it('con otro error ofrece «Volver a intentar» y vuelve a pedir las fotos', async () => {
    let falla = true;
    const api = servidor('ENTRENADOR', {
      [RUTA_FOTOS_DEL_ALUMNO]: () => (falla ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: fotosDelAlumno() }),
    });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    const antes = llamadas(api, RUTA_FOTOS_DEL_ALUMNO).length;
    falla = false;
    await usuario().click(await within(seccion).findByRole('button', { name: 'Volver a intentar' }));
    // Con la lista cargada la sección es otro elemento que mientras fallaba.
    await within(await seccionFotos()).findByRole('list', { name: 'Fotos de noviembre de 2026' });
    expect(llamadas(api, RUTA_FOTOS_DEL_ALUMNO)).toHaveLength(antes + 1);
  });
});

describe('«Fotos» con aprobación (041b, criterio 48)', () => {
  const MOTIVO = 'Se ve a otro niño en la foto.';
  const conEstados = () =>
    fotosDelAlumno({
      multimedia: [
        fotoDelPersonal(ID_FOTO_1, { estado: 'PENDIENTE' }),
        fotoDelPersonal(ID_FOTO_2, {
          estado: 'RECHAZADA',
          motivoRechazo: MOTIVO,
          subidaEn: '2026-11-05T15:00:00.000Z',
        }),
        fotoDelPersonal(ID_FOTO_3, { mes: '2026-10', subidaEn: '2026-10-28T15:00:00.000Z', subidoPor: BEATRIZ }),
      ],
    });
  const fotos = () => ({ [RUTA_FOTOS_DEL_ALUMNO]: () => ({ estado: 200, cuerpo: conEstados() }) });

  it('el entrenador ve las suyas con «Pendiente» o «Rechazada: {motivo}», sin imagen ni «Borrar» en la rechazada', async () => {
    servidor('ENTRENADOR', fotos());
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    await within(seccion).findByRole('list', { name: 'Fotos de noviembre de 2026' });
    expect(within(seccion).getByText('Pendiente')).toBeInTheDocument();
    expect(within(seccion).getByText(`Rechazada: ${MOTIVO}`)).toBeInTheDocument();
    expect(within(seccion).getByText('La foto se borró.')).toBeInTheDocument();
    // La rechazada no tiene archivo: no se pide ni su miniatura ni su foto.
    expect([...seccion.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      `/api/multimedia/${ID_FOTO_1}/miniatura`,
      `/api/multimedia/${ID_FOTO_3}/miniatura`,
    ]);
    expect(within(seccion).getAllByRole('button', { name: /^Ver la foto del / })).toHaveLength(2);
    // La pendiente es suya: la puede borrar. La aprobada de Beatriz, no.
    expect(
      within(seccion)
        .getAllByRole('button', { name: /^Borrar la foto del / })
        .map((boton) => boton.getAttribute('aria-label')),
    ).toEqual(['Borrar la foto del 20/11/2026']);
    expect(
      within(seccion).getByText(
        'Las fotos que subas quedan pendientes: la familia las verá cuando recepción las apruebe.',
      ),
    ).toBeInTheDocument();
  });

  it('al administrador no se le avisa que quede pendiente, y puede borrar las pendientes y las aprobadas', async () => {
    servidor('ADMIN', {
      ...fotos(),
      [RUTA_CONSENTIMIENTO]: () => ({ estado: 200, cuerpo: consentimiento() }),
      [`GET /api/alumnos/${ID_ALUMNO}/ficha`]: () => error('NO_ENCONTRADO', 404),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    await within(seccion).findByRole('list', { name: 'Fotos de noviembre de 2026' });
    expect(within(seccion).queryByText(/quedan pendientes/)).not.toBeInTheDocument();
    expect(within(seccion).getByLabelText('Subir fotos')).toBeInTheDocument();
    expect(within(seccion).getAllByRole('button', { name: /^Borrar la foto del / })).toHaveLength(2);
  });
});

describe('«Subir fotos» (criterio 28)', () => {
  function conFotos(rutas: Parameters<typeof simularApi>[0] = {}, datos = fotosDelAlumno()) {
    return servidor('ENTRENADOR', { [RUTA_FOTOS_DEL_ALUMNO]: () => ({ estado: 200, cuerpo: datos }), ...rutas });
  }
  const subida = (id: string) => ({ estado: 201, cuerpo: { multimedia: foto(id) } });

  async function entrada() {
    const seccion = await seccionFotos();
    return { seccion, campo: await within(seccion).findByLabelText('Subir fotos') };
  }

  it('sube cada foto con su propia clave de idempotencia y su tipo, de a una, y vuelve a pedir la lista', async () => {
    const api = conFotos({ [RUTA_SUBIR_FOTO]: () => subida(ID_FOTO_1) });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const { seccion, campo } = await entrada();
    const antes = llamadas(api, RUTA_FOTOS_DEL_ALUMNO).length;
    await usuario().upload(campo, [archivoDePrueba('a.jpg', 'image/jpeg'), archivoDePrueba('b.png', 'image/png')]);
    expect(
      await within(seccion).findByText('Se subieron 2 fotos. Quedan pendientes hasta que recepción las apruebe.'),
    ).toBeInTheDocument();
    const envios = peticiones(api, RUTA_SUBIR_FOTO);
    expect(envios).toHaveLength(2);
    const claves = envios.map((envio) => (envio.headers as Record<string, string>)['X-Clave-Idempotencia']);
    expect(claves[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(claves[1]).toMatch(/^[0-9a-f]{8}-/);
    expect(claves[0]).not.toBe(claves[1]);
    expect(envios.map((envio) => (envio.headers as Record<string, string>)['Content-Type'])).toEqual([
      'image/jpeg',
      'image/png',
    ]);
    expect(envios.every((envio) => envio.method === 'POST' && envio.body instanceof Blob)).toBe(true);
    await waitFor(() => expect(llamadas(api, RUTA_FOTOS_DEL_ALUMNO).length).toBeGreaterThan(antes));
  });

  it('un archivo que no es JPG ni PNG se avisa y no se manda', async () => {
    const api = conFotos({ [RUTA_SUBIR_FOTO]: () => subida(ID_FOTO_1) });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const { seccion, campo } = await entrada();
    // El selector ya filtra por tipo; se fuerza el cambio como lo haría un navegador que no respeta `accept`.
    await userEvent.setup({ applyAccept: false }).upload(campo, archivoDePrueba('dibujo.gif', 'image/gif'));
    expect(await within(seccion).findByText('dibujo.gif: La foto debe ser un archivo JPG o PNG.')).toBeInTheDocument();
    expect(peticiones(api, RUTA_SUBIR_FOTO)).toHaveLength(0);
  });

  it('una foto de más de 5 MB que el navegador no puede achicar no se manda y lo dice', async () => {
    const api = conFotos({ [RUTA_SUBIR_FOTO]: () => subida(ID_FOTO_1) });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const { seccion, campo } = await entrada();
    await usuario().upload(campo, archivoDePrueba('enorme.jpg', 'image/jpeg', FOTO_TAMANO_MAXIMO + 1));
    expect(
      await within(seccion).findByText('No pudimos achicar la foto por debajo de 5 MB. Elige otra.'),
    ).toBeInTheDocument();
    expect(peticiones(api, RUTA_SUBIR_FOTO)).toHaveLength(0);
    // La foto con error se puede quitar de la lista; no se reintenta, porque volver a achicarla daría lo mismo.
    expect(within(seccion).queryByRole('button', { name: /^Volver a intentar con / })).not.toBeInTheDocument();
    await usuario().click(within(seccion).getByRole('button', { name: 'Quitar enorme.jpg' }));
    expect(within(seccion).queryByRole('list', { name: 'Fotos por subir' })).not.toBeInTheDocument();
  });

  it('con un corte de red ofrece «Volver a intentar» y reutiliza la misma clave de idempotencia', async () => {
    let intentos = 0;
    const api = conFotos({
      [RUTA_SUBIR_FOTO]: () => (++intentos === 1 ? error('ERROR_INTERNO', 500) : subida(ID_FOTO_1)),
    });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const { seccion, campo } = await entrada();
    const persona = usuario();
    await persona.upload(campo, archivoDePrueba('a.jpg', 'image/jpeg'));
    await persona.click(await within(seccion).findByRole('button', { name: 'Volver a intentar con a.jpg' }));
    expect(
      await within(seccion).findByText('Se subió 1 foto. Queda pendiente hasta que recepción la apruebe.'),
    ).toBeInTheDocument();
    const claves = peticiones(api, RUTA_SUBIR_FOTO).map(
      (envio) => (envio.headers as Record<string, string>)['X-Clave-Idempotencia'],
    );
    expect(claves).toHaveLength(2);
    expect(claves[1]).toBe(claves[0]);
  });

  it('con el límite del mes lo dice, corta el resto del lote y no pide reintentar', async () => {
    const api = conFotos({
      [RUTA_SUBIR_FOTO]: () => error('LIMITE_DE_MULTIMEDIA', 409, { maximo: 20 }),
    });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const { seccion, campo } = await entrada();
    await usuario().upload(campo, [
      archivoDePrueba('a.jpg', 'image/jpeg'),
      archivoDePrueba('b.jpg', 'image/jpeg'),
      archivoDePrueba('c.jpg', 'image/jpeg'),
    ]);
    expect(
      await within(seccion).findByText(
        'Lucía Fernanda ya tiene las 20 fotos de este mes. Borra alguna para subir otra.',
      ),
    ).toBeInTheDocument();
    expect(await within(seccion).findByText('No se subieron las otras 2 fotos que elegiste.')).toBeInTheDocument();
    expect(peticiones(api, RUTA_SUBIR_FOTO)).toHaveLength(1);
    expect(within(seccion).queryByRole('button', { name: /^Volver a intentar con / })).not.toBeInTheDocument();
  });

  it('con una imagen no válida lo dice y deja quitarla; las demás fotos siguen', async () => {
    let n = 0;
    const api = conFotos({
      [RUTA_SUBIR_FOTO]: () => (++n === 1 ? error('IMAGEN_NO_VALIDA', 400) : subida(ID_FOTO_1)),
    });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const { seccion, campo } = await entrada();
    await usuario().upload(campo, [
      archivoDePrueba('rota.jpg', 'image/jpeg'),
      archivoDePrueba('buena.jpg', 'image/jpeg'),
    ]);
    expect(await within(seccion).findByText('La imagen no es válida. Elige otra foto JPG o PNG.')).toBeInTheDocument();
    expect(
      await within(seccion).findByText('Se subió 1 foto. Queda pendiente hasta que recepción la apruebe.'),
    ).toBeInTheDocument();
    expect(peticiones(api, RUTA_SUBIR_FOTO)).toHaveLength(2);
    expect(within(seccion).getByRole('button', { name: 'Quitar rota.jpg' })).toBeInTheDocument();
    expect(within(seccion).queryByRole('button', { name: /^Volver a intentar con / })).not.toBeInTheDocument();
  });

  it('una foto de más de 5 MB del servidor (413), una sin autorización y un alumno que ya no es suyo tienen su mensaje', async () => {
    const casos: [Parameters<typeof error>, string][] = [
      [['CARGA_EXCESIVA', 413], 'La foto pesa más de 5 MB. Elige una más liviana.'],
      [
        ['SIN_CONSENTIMIENTO_DE_IMAGEN', 409],
        'Lucía Fernanda no tiene autorización de uso de imagen. Pide a recepción que la registre.',
      ],
      [['NO_ENCONTRADO', 404], 'No encontramos a Lucía Fernanda. Actualizamos la lista.'],
    ];
    for (const [respuesta, texto] of casos) {
      conFotos({ [RUTA_SUBIR_FOTO]: () => error(...respuesta) });
      const { unmount } = mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
      const { seccion, campo } = await entrada();
      await usuario().upload(campo, archivoDePrueba('a.jpg', 'image/jpeg'));
      expect(await within(seccion).findByText(texto)).toBeInTheDocument();
      unmount();
    }
  });

  it('si hay lugar para menos fotos que las elegidas, sube las primeras y avisa', async () => {
    const api = conFotos(
      { [RUTA_SUBIR_FOTO]: () => subida(ID_FOTO_1) },
      fotosDelAlumno({ subidasDelMes: { usadas: 19, maximo: 20 } }),
    );
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const { seccion, campo } = await entrada();
    await usuario().upload(campo, [archivoDePrueba('a.jpg', 'image/jpeg'), archivoDePrueba('b.jpg', 'image/jpeg')]);
    expect(
      await within(seccion).findByText('Solo hay lugar para 1 foto más este mes: subimos las primeras 1.'),
    ).toBeInTheDocument();
    await within(seccion).findByText('Se subió 1 foto. Queda pendiente hasta que recepción la apruebe.');
    expect(peticiones(api, RUTA_SUBIR_FOTO)).toHaveLength(1);
  });
});

describe('«Borrar» una foto (criterio 28; DR-4)', () => {
  function conFotos(rutas: Parameters<typeof simularApi>[0] = {}) {
    return servidor('ENTRENADOR', {
      [RUTA_FOTOS_DEL_ALUMNO]: () => ({ estado: 200, cuerpo: fotosDelAlumno() }),
      ...rutas,
    });
  }

  it('pide confirmación, borra solo esa foto y vuelve a pedir la lista', async () => {
    const api = conFotos({ [rutaBorrarFoto(ID_FOTO_2)]: () => ({ estado: 204 }) });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    const persona = usuario();
    await persona.click(await within(seccion).findByRole('button', { name: 'Borrar la foto del 05/11/2026' }));
    const dialogo = screen.getByRole('dialog', { name: 'Borrar la foto' });
    expect(within(dialogo).getByText(/No se puede deshacer\./)).toBeInTheDocument();
    // Antes de confirmar no se borró nada.
    expect(llamadas(api, rutaBorrarFoto(ID_FOTO_2))).toHaveLength(0);
    await persona.click(within(dialogo).getByRole('button', { name: 'Borrar la foto' }));
    expect(await within(seccion).findByText('Se borró la foto.')).toBeInTheDocument();
    expect(llamadas(api, rutaBorrarFoto(ID_FOTO_2))).toHaveLength(1);
    expect(llamadas(api, rutaBorrarFoto(ID_FOTO_1))).toHaveLength(0);
    expect(llamadas(api, RUTA_FOTOS_DEL_ALUMNO).length).toBeGreaterThan(1);
  });

  it('«Volver» no borra nada', async () => {
    const api = conFotos({ [rutaBorrarFoto(ID_FOTO_1)]: () => ({ estado: 204 }) });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    const persona = usuario();
    await persona.click(await within(seccion).findByRole('button', { name: 'Borrar la foto del 20/11/2026' }));
    await persona.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Volver' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(llamadas(api, rutaBorrarFoto(ID_FOTO_1))).toHaveLength(0);
  });

  it('para el entrenador, un 404 dice que no se pudo: la foto ya no está o la subió otra persona, y vuelve a pedir la lista', async () => {
    const api = conFotos({ [rutaBorrarFoto(ID_FOTO_1)]: () => error('NO_ENCONTRADO', 404) });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    const persona = usuario();
    await persona.click(await within(seccion).findByRole('button', { name: 'Borrar la foto del 20/11/2026' }));
    const antes = llamadas(api, RUTA_FOTOS_DEL_ALUMNO).length;
    await persona.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Borrar la foto' }));
    expect(
      await within(seccion).findByText(
        'No se pudo borrar: la foto ya no está o la subió otra persona. Actualizamos la lista.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(seccion).queryByText('Se borró la foto.')).not.toBeInTheDocument();
    await waitFor(() => expect(llamadas(api, RUTA_FOTOS_DEL_ALUMNO).length).toBeGreaterThan(antes));
  });

  it('para el administrador, un 404 (otra persona ya la borró) se trata como hecho: dice que ya no estaba', async () => {
    servidor('ADMIN', {
      [RUTA_FOTOS_DEL_ALUMNO]: () => ({ estado: 200, cuerpo: fotosDelAlumno() }),
      [RUTA_CONSENTIMIENTO]: () => ({ estado: 200, cuerpo: consentimiento() }),
      [`GET /api/alumnos/${ID_ALUMNO}/ficha`]: () => error('NO_ENCONTRADO', 404),
      [rutaBorrarFoto(ID_FOTO_1)]: () => error('NO_ENCONTRADO', 404),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    const persona = usuario();
    await persona.click(await within(seccion).findByRole('button', { name: 'Borrar la foto del 20/11/2026' }));
    await persona.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Borrar la foto' }));
    expect(await within(seccion).findByText('Esa foto ya no estaba. Actualizamos la lista.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('un error del servidor se dice en el diálogo, que sigue abierto', async () => {
    conFotos({ [rutaBorrarFoto(ID_FOTO_1)]: () => error('ERROR_INTERNO', 500) });
    mostrar(`/panel/mis-alumnos/${ID_ALUMNO}`);
    const seccion = await seccionFotos();
    const persona = usuario();
    await persona.click(await within(seccion).findByRole('button', { name: 'Borrar la foto del 20/11/2026' }));
    const dialogo = screen.getByRole('dialog');
    await persona.click(within(dialogo).getByRole('button', { name: 'Borrar la foto' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
  });
});

describe('panel del alumno: «Mis fotos» (criterio 29)', () => {
  it('muestra la galería por mes con el nombre de quien subió cada foto, también las del mes en curso, y abre la foto completa', async () => {
    servidor('ALUMNO', { [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos() }) });
    mostrar('/panel');
    const seccion = await seccionCargada('Mis fotos');
    await within(seccion).findByRole('list', { name: 'Fotos de noviembre de 2026' });
    expect(within(seccion).getByRole('heading', { name: 'Noviembre de 2026' })).toBeInTheDocument();
    expect(within(seccion).getByRole('heading', { name: 'Octubre de 2026' })).toBeInTheDocument();
    expect(within(seccion).getAllByText('Subida por Ernesto Valdivia Soto')).toHaveLength(2);
    expect(within(seccion).getByText('Subida por Beatriz Montoya Ríos')).toBeInTheDocument();
    expect([...seccion.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      `/api/mi-panel/multimedia/${ID_FOTO_1}/miniatura`,
      `/api/mi-panel/multimedia/${ID_FOTO_2}/miniatura`,
      `/api/mi-panel/multimedia/${ID_FOTO_3}/miniatura`,
    ]);
    await usuario().click(
      within(seccion).getByRole('button', { name: 'Ver la foto del 28/10/2026, subida por Beatriz Montoya Ríos' }),
    );
    const visor = await screen.findByRole('dialog', { name: 'Foto del 28/10/2026' });
    expect(within(visor).getByRole('img').getAttribute('src')).toBe(`/api/mi-panel/multimedia/${ID_FOTO_3}/archivo`);
  });

  it('es de solo lectura: sin botones de subir ni de borrar, sin campos y sin pedir ningún id', async () => {
    const api = servidor('ALUMNO', { [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos() }) });
    mostrar('/panel');
    const seccion = await seccionCargada('Mis fotos');
    await within(seccion).findByRole('list', { name: 'Fotos de noviembre de 2026' });
    expect(within(seccion).queryByRole('button', { name: /borrar|subir|eliminar/i })).not.toBeInTheDocument();
    expect(seccion.querySelector('input, textarea, select, form')).toBeNull();
    const direcciones = api.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('multimedia'));
    expect(direcciones).toEqual(['/api/mi-panel/multimedia']);
    expect(api.mock.calls.every(([, opciones]) => (opciones?.method ?? 'GET') === 'GET')).toBe(true);
  });

  it('sin fotos dice «Todavía no hay fotos.»; sin autorización, además, dice cómo darla', async () => {
    servidor('ALUMNO', {
      [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos({ multimedia: [], consentimientoImagen: false }) }),
    });
    mostrar('/panel');
    const seccion = await seccionCargada('Mis fotos');
    expect(await within(seccion).findByText('Todavía no hay fotos.')).toBeInTheDocument();
    expect(
      within(seccion).getByText('Para que el entrenador pueda subir fotos, autoriza el uso de imagen en recepción.'),
    ).toBeInTheDocument();
  });

  it('con autorización y sin fotos no pide autorizar', async () => {
    servidor('ALUMNO', { [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos({ multimedia: [] }) }) });
    mostrar('/panel');
    const seccion = await seccionCargada('Mis fotos');
    expect(await within(seccion).findByText('Todavía no hay fotos.')).toBeInTheDocument();
    expect(within(seccion).queryByText(/autoriza el uso de imagen/)).not.toBeInTheDocument();
  });

  it('un error de las fotos no afecta al resto del panel y ofrece «Volver a intentar»', async () => {
    servidor('ALUMNO', { [RUTA_MIS_FOTOS]: () => error('ERROR_INTERNO', 500) });
    mostrar('/panel');
    const seccion = await seccionCargada('Mis fotos');
    expect(await within(seccion).findByRole('button', { name: 'Volver a intentar' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Mis datos' })).toBeInTheDocument();
  });

  it('el entrenador, la secretaria y el administrador no ven «Mis fotos» ni piden la galería', async () => {
    for (const rol of ['ADMIN', 'SECRETARIA', 'ENTRENADOR'] as const) {
      const api = servidor(rol, { [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos() }) });
      const { unmount } = mostrar('/panel');
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('region', { name: 'Mis fotos' })).not.toBeInTheDocument();
      expect(llamadas(api, RUTA_MIS_FOTOS)).toHaveLength(0);
      unmount();
    }
  });
});

describe('ficha de recepción: «Uso de imagen» y «Fotos» (criterio 30)', () => {
  const RUTA_FICHA_PERSONAL = `GET /api/alumnos/${ID_ALUMNO}/ficha`;
  function recepcion(rol: 'ADMIN' | 'SECRETARIA', rutas: Parameters<typeof simularApi>[0] = {}) {
    return servidor(rol, {
      [RUTA_CONSENTIMIENTO]: () => ({ estado: 200, cuerpo: consentimiento() }),
      [RUTA_FOTOS_DEL_ALUMNO]: () => ({ estado: 200, cuerpo: fotosDelAlumno() }),
      [RUTA_FICHA_PERSONAL]: () => ({ estado: 404, cuerpo: { codigo: 'NO_ENCONTRADO', mensaje: 'x' } }),
      ...rutas,
    });
  }
  const seccionUso = () => seccionCargada('Uso de imagen');

  it('la secretaria ve «Uso de imagen: autorizado» con el origen y la fecha, y «Fotos» sin subir ni borrar', async () => {
    const api = recepcion('SECRETARIA');
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = await seccionUso();
    expect(await within(seccion).findByText('Uso de imagen: autorizado')).toBeInTheDocument();
    expect(within(seccion).getByText('Marcado en la inscripción el 02/11/2026, por su apoderado')).toBeInTheDocument();
    expect(within(seccion).getByRole('button', { name: 'Registrar revocación' })).toBeInTheDocument();
    const fotos = await seccionFotos();
    await within(fotos).findByRole('list', { name: 'Fotos de noviembre de 2026' });
    expect(within(fotos).getByText('Subida por Beatriz Montoya Ríos')).toBeInTheDocument();
    expect(within(fotos).queryByRole('button', { name: /Borrar/ })).not.toBeInTheDocument();
    expect(within(fotos).queryByLabelText('Subir fotos')).not.toBeInTheDocument();
    expect(fotos.querySelector('input')).toBeNull();
    expect(llamadas(api, RUTA_FOTOS_DEL_ALUMNO).length).toBeGreaterThan(0);
  });

  it('sin autorización ofrece «Registrar autorización», pide confirmar y manda {aceptado: true}', async () => {
    let vigente: unknown = consentimiento({ vigente: null });
    const api = recepcion('SECRETARIA', {
      [RUTA_CONSENTIMIENTO]: () => ({ estado: 200, cuerpo: vigente }),
      [RUTA_REGISTRAR_CONSENTIMIENTO]: () => {
        vigente = consentimiento({
          vigente: {
            aceptado: true,
            otorgadoPor: 'APODERADO',
            origen: 'RECEPCION',
            registradoEn: '2026-11-30T15:00:00.000Z',
          },
        });
        return { estado: 201, cuerpo: { vigente: (vigente as { vigente: unknown }).vigente } };
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = await seccionUso();
    expect(await within(seccion).findByText('Uso de imagen: no autorizado')).toBeInTheDocument();
    const persona = usuario();
    await persona.click(within(seccion).getByRole('button', { name: 'Registrar autorización' }));
    const dialogo = screen.getByRole('dialog', { name: 'Registrar autorización' });
    expect(
      within(dialogo).getByText(/el apoderado de Lucía Fernanda Prado Quispe firmó en recepción/),
    ).toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR_CONSENTIMIENTO)).toHaveLength(0);
    await persona.click(within(dialogo).getByRole('button', { name: 'Registrar autorización' }));
    expect(
      await within(seccion).findByText('Se registró la autorización de uso de imagen de Lucía Fernanda Prado Quispe.'),
    ).toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR_CONSENTIMIENTO)).toEqual([{ aceptado: true }]);
    // La sección vuelve a pedir el estado: ahora dice autorizado, con origen «recepción».
    expect(await within(seccion).findByText('Uso de imagen: autorizado')).toBeInTheDocument();
    expect(within(seccion).getByText('Registrado en recepción el 30/11/2026, por su apoderado')).toBeInTheDocument();
  });

  it('la revocación de la secretaria avisa cuántas fotos se borrarán y que no se puede deshacer', async () => {
    const api = recepcion('SECRETARIA', {
      [RUTA_REGISTRAR_CONSENTIMIENTO]: () => ({
        estado: 201,
        cuerpo: {
          vigente: {
            aceptado: false,
            otorgadoPor: 'APODERADO',
            origen: 'RECEPCION',
            registradoEn: '2026-11-30T15:00:00.000Z',
          },
        },
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = await seccionUso();
    const persona = usuario();
    await within(await seccionFotos()).findByRole('list', { name: 'Fotos de noviembre de 2026' });
    await persona.click(await within(seccion).findByRole('button', { name: 'Registrar revocación' }));
    const dialogo = screen.getByRole('dialog', { name: 'Registrar revocación' });
    expect(
      within(dialogo).getByText('Se borrarán las 3 fotos de Lucía Fernanda Prado Quispe. No se puede deshacer.'),
    ).toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR_CONSENTIMIENTO)).toHaveLength(0);
    await persona.click(within(dialogo).getByRole('button', { name: 'Registrar revocación' }));
    expect(await within(seccion).findByText(/Se registró la revocación del uso de imagen/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_REGISTRAR_CONSENTIMIENTO)).toEqual([{ aceptado: false }]);
  });

  it('el administrador ve «Fotos» con todas y quién subió cada una, y la revocación dice cuántas se borran', async () => {
    recepcion('ADMIN');
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const fotos = await seccionFotos();
    await within(fotos).findByRole('list', { name: 'Fotos de noviembre de 2026' });
    expect(within(fotos).getAllByText('Subida por Ernesto Valdivia Soto')).toHaveLength(2);
    expect(within(fotos).getByText('Subida por Beatriz Montoya Ríos')).toBeInTheDocument();
    expect(within(fotos).getAllByRole('button', { name: /^Borrar la foto del / })).toHaveLength(3);
    const persona = usuario();
    const uso = await seccionUso();
    await persona.click(await within(uso).findByRole('button', { name: 'Registrar revocación' }));
    expect(
      within(screen.getByRole('dialog')).getByText(
        'Se borrarán las 3 fotos de Lucía Fernanda Prado Quispe. No se puede deshacer.',
      ),
    ).toBeInTheDocument();
  });

  it('el administrador sin autorización lo ve dicho en «Fotos», sin botón de subir', async () => {
    recepcion('ADMIN', {
      [RUTA_CONSENTIMIENTO]: () => ({ estado: 200, cuerpo: SIN_CONSENTIMIENTO }),
      [RUTA_FOTOS_DEL_ALUMNO]: () => ({
        estado: 200,
        cuerpo: fotosDelAlumno({
          consentimientoImagen: false,
          multimedia: [],
          subidasDelMes: { usadas: 0, maximo: 20 },
        }),
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const fotos = await seccionFotos();
    expect(
      await within(fotos).findByText(
        'Lucía Fernanda no tiene autorización de uso de imagen. Regístrala en la sección «Uso de imagen» de esta página.',
      ),
    ).toBeInTheDocument();
    expect(within(fotos).queryByLabelText('Subir fotos')).not.toBeInTheDocument();
    expect(within(fotos).getByText('Todavía no hay fotos de este alumno.')).toBeInTheDocument();
  });

  it('un 404 al consultar el uso de imagen se dice sin ofrecer reintentar', async () => {
    recepcion('SECRETARIA', { [RUTA_CONSENTIMIENTO]: () => error('NO_ENCONTRADO', 404) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = await seccionUso();
    expect(await within(seccion).findByText('No encontramos el uso de imagen de este alumno.')).toBeInTheDocument();
    expect(within(seccion).queryByRole('button', { name: 'Volver a intentar' })).not.toBeInTheDocument();
  });

  it('con un error al registrar lo dice en el diálogo, que sigue abierto', async () => {
    recepcion('SECRETARIA', { [RUTA_REGISTRAR_CONSENTIMIENTO]: () => error('ERROR_INTERNO', 500) });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = await seccionUso();
    const persona = usuario();
    await persona.click(await within(seccion).findByRole('button', { name: 'Registrar revocación' }));
    const dialogo = screen.getByRole('dialog');
    await persona.click(within(dialogo).getByRole('button', { name: 'Registrar revocación' }));
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
  });
});

describe('«Mis fotos»: descargar (lote 037, cambio 8)', () => {
  const RUTA_ARCHIVO = (id: string) => `/api/mi-panel/multimedia/${id}/archivo`;
  const NOMBRES = [
    '2026-11/foto-2026-11-20-1000.jpg',
    '2026-11/foto-2026-11-05-1000.jpg',
    '2026-10/foto-2026-10-28-1000.jpg',
  ];

  let entregados: { nombre: string; contenido: Blob }[];

  beforeEach(() => {
    entregados = [];
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => `blob:prueba-${blobs.push(blob)}`);
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      if (!this.download) return;
      entregados.push({ nombre: this.download, contenido: blobs.at(-1)! });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** La API simulada de la galería, con los archivos en binario: `fallos` dice qué estado responde cada id. */
  function galeria(opciones: { fotos?: unknown; fallos?: Record<string, number>; espera?: Promise<void> } = {}) {
    const json = servidor('ALUMNO', {
      [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: opciones.fotos ?? misFotos() }),
    });
    const pedidas: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const id = /^\/api\/mi-panel\/multimedia\/([^/]+)\/archivo$/.exec(url)?.[1];
      if (id === undefined) return json(url, init);
      pedidas.push(url);
      await opciones.espera;
      if (init?.signal?.aborted) throw new DOMException('cancelada', 'AbortError');
      const estado = opciones.fallos?.[id] ?? 200;
      if (estado !== 200) {
        return new Response(JSON.stringify({ codigo: 'X', mensaje: 'x' }), { status: estado });
      }
      return new Response(new TextEncoder().encode(`jpeg de ${id}`), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    });
    return { pedidas };
  }

  async function seccionDeFotos() {
    mostrar('/panel');
    const seccion = await seccionCargada('Mis fotos');
    await within(seccion).findByRole('list', { name: 'Fotos de noviembre de 2026' });
    return seccion;
  }

  const contenidoDelZip = async (blob: Blob) => unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const botonTodas = (seccion: HTMLElement) => within(seccion).getByRole('button', { name: 'Descargar todas (3)' });

  it('una foto: la pide con la ruta de hoy y la guarda con la fecha y la hora de Lima', async () => {
    const { pedidas } = galeria();
    const seccion = await seccionDeFotos();
    const persona = usuario();
    await persona.click(within(seccion).getByRole('button', { name: /Ver la foto del 20\/11\/2026/ }));
    await persona.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Descargar' }));
    await waitFor(() => expect(entregados).toHaveLength(1));
    expect(entregados[0]!.nombre).toBe('foto-2026-11-20-1000.jpg');
    expect(pedidas).toEqual([RUTA_ARCHIVO(ID_FOTO_1)]);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it('todas: un ZIP con las carpetas por mes, solo con los ids de la lista y sin nombres ni ids', async () => {
    const { pedidas } = galeria();
    const seccion = await seccionDeFotos();
    await usuario().click(botonTodas(seccion));
    await waitFor(() => expect(entregados).toHaveLength(1));
    expect(entregados[0]!.nombre).toBe('mis-fotos.zip');
    const zip = await contenidoDelZip(entregados[0]!.contenido);
    expect(Object.keys(zip)).toEqual(NOMBRES);
    expect(new TextDecoder().decode(zip[NOMBRES[0]!])).toBe(`jpeg de ${ID_FOTO_1}`);
    expect([...pedidas].sort()).toEqual([ID_FOTO_1, ID_FOTO_2, ID_FOTO_3].map(RUTA_ARCHIVO).sort());
    expect(within(seccion).queryByText(/No se pudo incluir/)).not.toBeInTheDocument();
  });

  it('una foto que responde 404 se salta y se dice al final', async () => {
    galeria({ fallos: { [ID_FOTO_2]: 404 } });
    const seccion = await seccionDeFotos();
    await usuario().click(botonTodas(seccion));
    expect(
      await within(seccion).findByText('No se pudo incluir 1 foto(s): puede que las hayan borrado.'),
    ).toBeInTheDocument();
    expect(Object.keys(await contenidoDelZip(entregados[0]!.contenido))).toEqual([NOMBRES[0], NOMBRES[2]]);
  });

  it('si todas responden 404 no hay ZIP', async () => {
    galeria({ fallos: { [ID_FOTO_1]: 404, [ID_FOTO_2]: 404, [ID_FOTO_3]: 404 } });
    const seccion = await seccionDeFotos();
    await usuario().click(botonTodas(seccion));
    expect(
      await within(seccion).findByText('No se pudo incluir 3 foto(s): puede que las hayan borrado.'),
    ).toBeInTheDocument();
    expect(entregados).toHaveLength(0);
  });

  it('otro error corta con el mensaje y no entrega nada', async () => {
    galeria({ fallos: { [ID_FOTO_2]: 500 } });
    const seccion = await seccionDeFotos();
    await usuario().click(botonTodas(seccion));
    expect(
      await within(seccion).findByText(
        'No se pudo preparar la descarga. Inténtalo de nuevo o descarga las fotos una por una.',
      ),
    ).toBeInTheDocument();
    expect(entregados).toHaveLength(0);
    expect(botonTodas(seccion)).toBeEnabled();
  });

  it('muestra el avance, desactiva el botón y «Cancelar» no entrega nada', async () => {
    let soltar: () => void = () => undefined;
    const espera = new Promise<void>((resolver) => {
      soltar = resolver;
    });
    galeria({ espera });
    const seccion = await seccionDeFotos();
    const persona = usuario();
    await persona.click(botonTodas(seccion));
    expect(await within(seccion).findByText('Preparando 1 de 3…')).toBeInTheDocument();
    expect(botonTodas(seccion)).toBeDisabled();
    await persona.click(within(seccion).getByRole('button', { name: 'Cancelar' }));
    expect(botonTodas(seccion)).toBeEnabled();
    soltar();
    await new Promise((resolver) => setTimeout(resolver, 20));
    expect(entregados).toHaveLength(0);
    expect(within(seccion).queryByText(/No se pudo/)).not.toBeInTheDocument();
  });

  it('el foco va a «Cancelar» al empezar y vuelve a «Descargar todas» al cancelar, sin caer al body', async () => {
    galeria({ espera: new Promise<void>(() => undefined) });
    const seccion = await seccionDeFotos();
    const persona = usuario();
    await persona.click(botonTodas(seccion));
    const cancelar = await within(seccion).findByRole('button', { name: 'Cancelar' });
    await waitFor(() => expect(cancelar).toHaveFocus());
    await persona.click(cancelar);
    await waitFor(() => expect(botonTodas(seccion)).toHaveFocus());
  });

  it('pide las fotos de tres en tres: la cuarta espera a que termine una', async () => {
    const ids = [1, 2, 3, 4, 5].map((numero) => `f0000000-0000-4000-8000-00000000000${numero}`);
    const json = servidor('ALUMNO', {
      [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos({ multimedia: ids.map((id) => foto(id)) }) }),
    });
    const porResponder: (() => void)[] = [];
    let pedidas = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!url.endsWith('/archivo')) return json(url, init);
      pedidas += 1;
      await new Promise<void>((resolver) => porResponder.push(resolver));
      return new Response('jpeg', { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
    });
    const seccion = await seccionDeFotos();
    await usuario().click(within(seccion).getByRole('button', { name: 'Descargar todas (5)' }));
    await waitFor(() => expect(pedidas).toBe(3));
    await new Promise((resolver) => setTimeout(resolver, 20));
    expect(pedidas).toBe(3);
    porResponder.shift()!();
    await waitFor(() => expect(pedidas).toBe(4));
    await new Promise((resolver) => setTimeout(resolver, 20));
    expect(pedidas).toBe(4);
    for (let numero = 0; numero < 4; numero += 1) {
      await waitFor(() => expect(porResponder.length).toBeGreaterThan(0));
      porResponder.shift()!();
    }
    await waitFor(() => expect(entregados).toHaveLength(1));
    expect(pedidas).toBe(5);
  });

  it('un 401 corta sin ZIP y sigue la regla de sesión perdida', async () => {
    let conSesion = true;
    const json = servidor('ALUMNO', {
      [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos() }),
      'GET /api/sesion': () => (conSesion ? { estado: 200, cuerpo: sesionDe('ALUMNO') } : error('NO_AUTENTICADO', 401)),
    });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!url.endsWith('/archivo')) return json(url, init);
      conSesion = false;
      return new Response(JSON.stringify({ codigo: 'NO_AUTENTICADO', mensaje: 'x' }), { status: 401 });
    });
    const seccion = await seccionDeFotos();
    await usuario().click(botonTodas(seccion));
    expect(await screen.findByRole('heading', { name: 'Entra por el enlace de tu academia' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Mis fotos' })).not.toBeInTheDocument();
    expect(entregados).toHaveLength(0);
  });

  it('mientras se cierra la sesión, los botones de descargar quedan desactivados y no se pide nada', async () => {
    const json = servidor('ALUMNO', {
      [RUTA_MIS_FOTOS]: () => ({ estado: 200, cuerpo: misFotos() }),
      'DELETE /api/sesion': () => new Promise<never>(() => undefined),
    });
    const pedidas: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/archivo')) pedidas.push(url);
      return json(url, init);
    });
    const seccion = await seccionDeFotos();
    const persona = usuario();
    await persona.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await waitFor(() => expect(botonTodas(seccion)).toBeDisabled());
    await persona.click(within(seccion).getByRole('button', { name: /Ver la foto del 20\/11\/2026/ }));
    const descargarUna = within(screen.getByRole('dialog')).getByRole('button', { name: 'Descargar' });
    expect(descargarUna).toBeDisabled();
    // La galería ya cargada pide sus miniaturas por `<img>`, no por `fetch`: aquí no debe haber ninguna petición de archivo.
    expect(pedidas).toHaveLength(0);
  });

  it('sin fotos no hay botón', async () => {
    galeria({ fotos: misFotos({ multimedia: [] }) });
    mostrar('/panel');
    const seccion = await seccionCargada('Mis fotos');
    expect(await within(seccion).findByText('Todavía no hay fotos.')).toBeInTheDocument();
    expect(within(seccion).queryByRole('button', { name: /Descargar/ })).not.toBeInTheDocument();
  });

  it('la galería del personal no ofrece descargar', async () => {
    servidor('ADMIN', {
      [`GET /api/alumnos/${ID_ALUMNO}/ficha`]: () => error('NO_ENCONTRADO', 404),
      [RUTA_CONSENTIMIENTO]: () => ({ estado: 200, cuerpo: consentimiento() }),
      [RUTA_FOTOS_DEL_ALUMNO]: () => ({ estado: 200, cuerpo: fotosDelAlumno() }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const seccion = await seccionCargada('Fotos');
    const persona = usuario();
    await persona.click((await within(seccion).findAllByRole('button', { name: /Ver la foto del 20\/11\/2026/ }))[0]!);
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Descargar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Descargar todas/ })).not.toBeInTheDocument();
  });
});
