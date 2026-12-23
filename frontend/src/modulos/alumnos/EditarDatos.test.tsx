import { textosConsentimiento, VERSION_CONSENTIMIENTOS, type DatosDelAlumno } from '@aquagestion/contratos';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, mostrar, rutaActual, sesionDe, simularApi } from '../../pruebas-api';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';

// Spec 042, criterios 31 a 33: «Editar datos», sus avisos y sus errores. La API se simula.

const RUTA_DATOS = `GET /api/alumnos/${ID_ALUMNO}/datos`;
const RUTA_GUARDAR = `PUT /api/alumnos/${ID_ALUMNO}/datos`;
const RUTA_FICHA = `GET /api/alumnos/${ID_ALUMNO}/ficha`;
const EDITAR = `/panel/alumnos/${ID_ALUMNO}/editar`;

type Datos = DatosDelAlumno;

const APODERADO: NonNullable<Datos['apoderado']> = {
  nombres: 'Rosa',
  apellidos: 'Quispe Mamani',
  dni: '40123456',
  telefono: '912345678',
  parentesco: 'MADRE',
  correo: null,
};

function adulto(cambios: Partial<Datos> = {}): Datos {
  return {
    hoy: '2026-12-23',
    version: 'a'.repeat(64),
    alumno: {
      id: ID_ALUMNO,
      estado: 'ALUMNO_ACTIVO',
      dni: '45678912',
      nombres: 'Mario',
      apellidos: 'Prado Rojas',
      fechaNacimiento: '1996-06-02',
      telefono: '987111222',
      correo: null,
      direccion: null,
      gradoColegio: null,
    },
    fichaMedica: {
      tipoSangre: null,
      enfermedades: null,
      alergias: 'Alergia al cloro',
      medicamentos: null,
      seguro: null,
      contactoEmergencia: null,
    },
    apoderado: null,
    cuenta: { debeCambiarClave: false },
    ...cambios,
  };
}

function menor(cambios: Partial<Datos> = {}): Datos {
  const base = adulto();
  return {
    ...base,
    alumno: { ...base.alumno, fechaNacimiento: '2015-06-02' },
    fichaMedica: { ...base.fichaMedica, contactoEmergencia: { nombre: 'Rosa Quispe Mamani', telefono: '912345678' } },
    apoderado: APODERADO,
    ...cambios,
  };
}

const FICHA = {
  alumno: {
    id: ID_ALUMNO,
    dni: '45678912',
    nombres: 'Mario',
    apellidos: 'Prado Rojas',
    fechaNacimiento: '1996-06-02',
    edad: 30,
    esMenor: false,
    telefono: '987111222',
    correo: null,
    direccion: null,
    gradoColegio: null,
    nivel: 'INTERMEDIO',
    estado: 'ALUMNO_ACTIVO',
  },
  fichaMedica: null,
  apoderado: null,
};

/** Responde al `PUT` como la API: los datos de la solicitud sobre los guardados y los campos indicados en `cambios`. */
function guardado(base: Datos, cambios: string[], alumno: Partial<Datos['alumno']> = {}) {
  return { estado: 200, cuerpo: { datos: { ...base, alumno: { ...base.alumno, ...alumno } }, cambios } };
}

function servidor(datos: Datos, rutas: Parameters<typeof simularApi>[0] = {}, rol: 'ADMIN' | 'SECRETARIA' = 'ADMIN') {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [`GET /api/alumnos/${ID_ALUMNO}/carnet`]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [RUTA_FICHA]: () => ({ estado: 200, cuerpo: FICHA }),
    [RUTA_DATOS]: () => ({ estado: 200, cuerpo: datos }),
    ...rutas,
  });
}

async function abrir() {
  mostrar(EDITAR);
  await screen.findByRole('heading', { name: 'Editar datos' });
  await screen.findByRole('button', { name: 'Guardar cambios' });
  return userEvent.setup();
}

const campo = (nombre: string | RegExp) => screen.getByLabelText(nombre);
const guardar = () => screen.getByRole('button', { name: 'Guardar cambios' });

async function reemplazar(user: ReturnType<typeof userEvent.setup>, etiqueta: string, texto: string) {
  await user.clear(campo(etiqueta));
  await user.type(campo(etiqueta), texto);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('«Editar datos»: la pantalla (criterio 31)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)(
    'la ficha ofrece «Editar datos» al rol %s y abre la página',
    async (rol) => {
      servidor(adulto(), {}, rol);
      mostrar(`/panel/alumnos/${ID_ALUMNO}`);
      const ficha = await screen.findByRole('region', { name: 'Ficha' });
      await userEvent.setup().click(await within(ficha).findByRole('link', { name: 'Editar datos' }));
      expect(await screen.findByRole('heading', { name: 'Editar datos' })).toBeInTheDocument();
      expect(rutaActual()).toBe(EDITAR);
    },
  );

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('el rol %s no tiene la página ni pide los datos', async (rol) => {
    const api = simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }) });
    mostrar(EDITAR);
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_DATOS)).toHaveLength(0);
  });

  it('muestra los tres bloques con lo guardado; a un mayor sin apoderado no le muestra ese bloque', async () => {
    servidor(adulto());
    await abrir();
    expect(screen.getByRole('region', { name: 'Datos personales' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Ficha médica' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Apoderado' })).not.toBeInTheDocument();
    expect(campo('DNI')).toHaveValue('45678912');
    expect(campo('Fecha de nacimiento')).toHaveValue('1996-06-02');
    expect(campo('Alergias (opcional)')).toHaveValue('Alergia al cloro');
    expect(screen.getByRole('group', { name: 'Contacto de emergencia (opcional)' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Es el apoderado/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
  });

  it('envía el cuerpo completo, con null en lo vacío, y vuelve a la ficha con «Se guardaron los cambios.»', async () => {
    const base = adulto();
    const api = servidor(base, { [RUTA_GUARDAR]: () => guardado(base, ['alumno.telefono']) });
    const user = await abrir();
    await reemplazar(user, 'Celular', '999888777');
    await user.click(guardar());
    expect(await screen.findByText('Se guardaron los cambios.')).toBeInTheDocument();
    expect(rutaActual()).toBe(`/panel/alumnos/${ID_ALUMNO}`);
    expect(screen.queryByText(/Avísale/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Descarga el carnet/)).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_GUARDAR)).toEqual([
      {
        version: base.version,
        alumno: {
          dni: '45678912',
          nombres: 'Mario',
          apellidos: 'Prado Rojas',
          fechaNacimiento: '1996-06-02',
          telefono: '999888777',
          correo: null,
          direccion: null,
          gradoColegio: null,
        },
        fichaMedica: {
          tipoSangre: null,
          enfermedades: null,
          alergias: 'Alergia al cloro',
          medicamentos: null,
          seguro: null,
          contactoEmergencia: null,
        },
        apoderado: null,
      },
    ]);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('usa los mensajes de la inscripción y no envía con errores', async () => {
    const api = servidor(adulto());
    const user = await abrir();
    await user.clear(campo('DNI'));
    await reemplazar(user, 'Celular', '123');
    await user.type(campo('Nombre del contacto'), 'Ana Rojas');
    await user.click(guardar());
    expect(campo('DNI')).toHaveAccessibleDescription(/Este dato es obligatorio\./);
    expect(campo('Celular')).toHaveAccessibleDescription(/El celular debe tener 9 dígitos y empezar con 9\./);
    expect(campo('Celular del contacto')).toHaveAccessibleDescription(/Completa también el celular del contacto\./);
    expect(screen.getByText('Revisa los campos marcados.')).toBeInTheDocument();
    expect(llamadas(api, RUTA_GUARDAR)).toHaveLength(0);
  });

  it('a un menor le marca «Es el apoderado» si el contacto coincide, y el contacto deja de ser opcional', async () => {
    servidor(menor());
    const user = await abrir();
    expect(screen.getByRole('region', { name: 'Apoderado' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Contacto de emergencia' })).toBeInTheDocument();
    expect(campo(/^Es el apoderado/)).toBeChecked();
    expect(campo('Nombre del contacto')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Quitar apoderado' })).not.toBeInTheDocument();
    // El contacto sigue al apoderado mientras la casilla está marcada.
    await reemplazar(user, 'Celular del apoderado', '955555555');
    expect(campo('Celular del contacto')).toHaveValue('955555555');
  });

  it('a un menor sin apoderado ni contacto no le deja guardar hasta que los tiene', async () => {
    const base = menor({ apoderado: null, fichaMedica: { ...menor().fichaMedica, contactoEmergencia: null } });
    const api = servidor(base, { [RUTA_GUARDAR]: () => guardado(base, ['apoderado']) });
    const user = await abrir();
    expect(campo(/^Es el apoderado/)).not.toBeChecked();
    await user.click(guardar());
    expect(campo('Nombres del apoderado')).toHaveAccessibleDescription(/Este dato es obligatorio\./);
    expect(campo('Parentesco')).toHaveAccessibleDescription(/Elige una opción\./);
    expect(screen.getByText(/el contacto de emergencia es obligatorio/)).toBeInTheDocument();
    expect(llamadas(api, RUTA_GUARDAR)).toHaveLength(0);

    await user.type(campo('Nombres del apoderado'), 'Rosa');
    await user.type(campo('Apellidos del apoderado'), 'Quispe');
    await user.type(campo('DNI del apoderado'), '40123456');
    await user.type(campo('Celular del apoderado'), '912345678');
    await user.selectOptions(campo('Parentesco'), 'MADRE');
    await user.click(campo(/^Es el apoderado/));
    await user.click(guardar());
    await screen.findByText('Se guardaron los cambios.');
    expect(llamadas(api, RUTA_GUARDAR)[0]).toMatchObject({
      apoderado: { nombres: 'Rosa', dni: '40123456', parentesco: 'MADRE', correo: null },
      fichaMedica: { contactoEmergencia: { nombre: 'Rosa Quispe', telefono: '912345678' } },
    });
    // Ya era menor: no se pide la confirmación.
    expect(llamadas(api, RUTA_GUARDAR)[0]).not.toHaveProperty('confirmacionDelApoderado');
  });

  it('a un mayor con apoderado le ofrece quitarlo, se puede deshacer y se envía null', async () => {
    const base = adulto({ apoderado: APODERADO });
    const api = servidor(base, { [RUTA_GUARDAR]: () => guardado(base, ['apoderado']) });
    const user = await abrir();
    await user.click(screen.getByRole('button', { name: 'Quitar apoderado' }));
    expect(screen.queryByLabelText('DNI del apoderado')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'No quitarlo' }));
    expect(campo('DNI del apoderado')).toHaveValue('40123456');
    await user.click(screen.getByRole('button', { name: 'Quitar apoderado' }));
    await user.click(guardar());
    await screen.findByText('Se guardaron los cambios.');
    expect(llamadas(api, RUTA_GUARDAR)[0]).toMatchObject({ apoderado: null });
  });

  it('sin cambios, «Cancelar» vuelve enseguida', async () => {
    servidor(adulto());
    const user = await abrir();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rutaActual()).toBe(`/panel/alumnos/${ID_ALUMNO}`);
  });

  it('con cambios, cancelar o tocar un enlace pide confirmar; recargar la página también', async () => {
    servidor(adulto());
    const user = await abrir();
    const recarga = () => {
      const evento = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(evento);
      return evento.defaultPrevented;
    };
    expect(recarga()).toBe(false);
    await reemplazar(user, 'Celular', '999888777');
    expect(recarga()).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Seguir editando' }));
    expect(rutaActual()).toBe(EDITAR);
    expect(campo('Celular')).toHaveValue('999888777');

    const menu = screen.getByRole('navigation', { name: 'Menú principal' });
    await user.click(within(menu).getByRole('link', { name: /^Inicio/ }));
    expect(rutaActual()).toBe(EDITAR);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salir sin guardar' }));
    await waitFor(() => expect(rutaActual()).toBe('/panel'));
  });

  it('con cambios, «Cerrar sesión» pide confirmar antes de cerrarla', async () => {
    const api = servidor(adulto(), { 'DELETE /api/sesion': () => ({ estado: 204 }) });
    const user = await abrir();
    const cerrar = () => screen.getByRole('button', { name: 'Cerrar sesión' });
    await user.type(campo('Seguro de salud (opcional)'), 'EsSalud');
    await user.click(cerrar());
    const dialogo = screen.getByRole('dialog', { name: '¿Salir sin guardar?' });
    await user.click(within(dialogo).getByRole('button', { name: 'Seguir editando' }));
    expect(llamadas(api, 'DELETE /api/sesion')).toHaveLength(0);
    expect(campo('Seguro de salud (opcional)')).toHaveValue('EsSalud');

    await user.click(cerrar());
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salir sin guardar' }));
    await waitFor(() => expect(llamadas(api, 'DELETE /api/sesion')).toHaveLength(1));
  });

  it.each([
    [404, 'No encontramos la ficha de este alumno.'],
    [500, 'No se pudo contactar al servidor.'],
  ])('si los datos no llegan (%i) lo dice', async (estado, texto) => {
    servidor(adulto(), { [RUTA_DATOS]: () => error('NO_ENCONTRADO', estado) });
    mostrar(EDITAR);
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();
  });
});

describe('«Editar datos»: avisos (criterio 32)', () => {
  it('cambiar el DNI pide confirmar y después avisa del usuario y del carnet', async () => {
    const base = adulto();
    const api = servidor(base, { [RUTA_GUARDAR]: () => guardado(base, ['alumno.dni'], { dni: '70000001' }) });
    const user = await abrir();
    await reemplazar(user, 'DNI', '70000001');
    await user.click(guardar());
    const dialogo = screen.getByRole('dialog');
    expect(dialogo).toHaveTextContent(
      'Su usuario de ingreso pasará a ser 70000001. Se cerrarán sus sesiones y su contraseña no cambia.',
    );
    await user.click(within(dialogo).getByRole('button', { name: 'Volver' }));
    expect(llamadas(api, RUTA_GUARDAR)).toHaveLength(0);

    await user.click(guardar());
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cambiar el DNI' }));
    expect(await screen.findByText('Avísale que ahora entra con 70000001.')).toBeInTheDocument();
    expect(screen.getByText('Descarga el carnet de nuevo si lo tiene impreso; el QR es el mismo.')).toBeInTheDocument();
    expect(screen.queryByText(/contraseña inicial/)).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_GUARDAR)).toHaveLength(1);
    // El DNI nuevo no va en la dirección.
    expect(rutaActual()).not.toContain('70000001');
  });

  it('sin cuenta, cambiar el DNI no pide confirmar ni habla de usuario ni de sesiones', async () => {
    const base = adulto({ cuenta: null });
    const api = servidor(base, { [RUTA_GUARDAR]: () => guardado(base, ['alumno.dni'], { dni: '70000001' }) });
    const user = await abrir();
    await reemplazar(user, 'DNI', '70000001');
    await user.click(guardar());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Se guardaron los cambios.')).toBeInTheDocument();
    expect(screen.getByText('Descarga el carnet de nuevo si lo tiene impreso; el QR es el mismo.')).toBeInTheDocument();
    expect(screen.queryByText(/Avísale|sesiones|usuario de ingreso|contraseña inicial/)).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_GUARDAR)).toHaveLength(1);
  });

  it('si tenía pendiente cambiar la contraseña inicial, lo recuerda con el enlace para restablecerla', async () => {
    const base = adulto({ cuenta: { debeCambiarClave: true } });
    servidor(base, { [RUTA_GUARDAR]: () => guardado(base, ['alumno.dni'], { dni: '70000001' }) }, 'SECRETARIA');
    const user = await abrir();
    await reemplazar(user, 'DNI', '70000001');
    await user.click(guardar());
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cambiar el DNI' }));
    const aviso = (await screen.findByText('Se guardaron los cambios.')).closest('[role="status"]') as HTMLElement;
    expect(aviso).toHaveTextContent(
      'Todavía no cambió su contraseña inicial: el DNI nuevo no le servirá como contraseña. Si quieres que sea el nuevo, restablécela.',
    );
    expect(within(aviso).getByRole('link', { name: 'Restablecer contraseña' })).toHaveAttribute(
      'href',
      '/panel/restablecer',
    );
  });

  it('si se pierde la respuesta y se repite (la API responde sin cambios), avisa igual del DNI, la clave y el carnet', async () => {
    const base = adulto({ cuenta: { debeCambiarClave: true } });
    let intentos = 0;
    let fichas = 0;
    const api = servidor(base, {
      [RUTA_FICHA]: () => {
        fichas += 1;
        return { estado: 200, cuerpo: FICHA };
      },
      [RUTA_GUARDAR]: () => {
        intentos += 1;
        return intentos === 1 ? Promise.reject(new TypeError('sin red')) : guardado(base, [], { dni: '70000001' });
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: 'Editar datos' }));
    await screen.findByRole('button', { name: 'Guardar cambios' });
    await reemplazar(user, 'DNI', '70000001');
    for (let vez = 0; vez < 2; vez += 1) {
      await user.click(guardar());
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cambiar el DNI' }));
      if (vez === 0) await screen.findByRole('alert');
    }
    expect(await screen.findByText('Avísale que ahora entra con 70000001.')).toBeInTheDocument();
    expect(screen.getByText(/Todavía no cambió su contraseña inicial/)).toBeInTheDocument();
    expect(screen.getByText(/Descarga el carnet de nuevo/)).toBeInTheDocument();
    // La ficha guardada en memoria se descartó: se vuelve a pedir.
    await waitFor(() => expect(fichas).toBe(2));
    expect(llamadas(api, RUTA_GUARDAR)).toHaveLength(2);
  });

  it('cambiar el nombre avisa del carnet, sin pedir confirmación', async () => {
    const base = adulto();
    servidor(base, { [RUTA_GUARDAR]: () => guardado(base, ['alumno.nombres'], { nombres: 'Marco' }) });
    const user = await abrir();
    await reemplazar(user, 'Nombres', 'Marco');
    await user.click(guardar());
    expect(await screen.findByText(/Descarga el carnet de nuevo/)).toBeInTheDocument();
    expect(screen.queryByText(/Avísale/)).not.toBeInTheDocument();
  });

  it('al pasar a menor muestra los textos y la casilla, y envía la versión aceptada', async () => {
    const base = adulto({ apoderado: APODERADO });
    const api = servidor(base, { [RUTA_GUARDAR]: () => guardado(base, ['alumno.fechaNacimiento']) });
    const user = await abrir();
    expect(screen.queryByLabelText('El apoderado los leyó y los aceptó')).not.toBeInTheDocument();
    await user.clear(campo('Fecha de nacimiento'));
    await user.type(campo('Fecha de nacimiento'), '2016-03-04');
    const textos = textosConsentimiento('Academia de Natación Los Delfines', { menor: true });
    const bloque = screen.getByRole('region', { name: 'Apoderado' });
    expect(bloque).toHaveTextContent(textos.DATOS_PERSONALES);
    expect(bloque).toHaveTextContent(textos.DESLINDE);
    await user.type(campo('Nombre del contacto'), 'Ana Rojas');
    await user.type(campo('Celular del contacto'), '933333333');

    await user.click(guardar());
    expect(campo('El apoderado los leyó y los aceptó')).toHaveAccessibleDescription(/leer y aceptar los textos/);
    expect(llamadas(api, RUTA_GUARDAR)).toHaveLength(0);

    await user.click(campo('El apoderado los leyó y los aceptó'));
    await user.click(guardar());
    await screen.findByText('Se guardaron los cambios.');
    expect(llamadas(api, RUTA_GUARDAR)[0]).toMatchObject({
      confirmacionDelApoderado: { version: VERSION_CONSENTIMIENTOS },
    });
  });
});

describe('«Editar datos»: errores (criterio 33)', () => {
  it.each([
    ['ALUMNO', 'Ese DNI ya es de otro alumno.'],
    ['INSCRIPCION', 'Ese DNI ya es de una inscripción que no se pagó.'],
    ['PERSONAL', 'Ese DNI ya es de una persona del personal.'],
  ])('DNI_EN_USO de %s se muestra en el campo y se conserva lo escrito', async (en, mensaje) => {
    servidor(adulto(), { [RUTA_GUARDAR]: () => error('DNI_EN_USO', 409, { en }) });
    const user = await abrir();
    await reemplazar(user, 'DNI', '70000001');
    await user.click(guardar());
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cambiar el DNI' }));
    await waitFor(() => expect(campo('DNI')).toHaveAccessibleDescription(new RegExp(mensaje)));
    expect(campo('DNI')).toHaveValue('70000001');
    expect(rutaActual()).toBe(EDITAR);
  });

  it('DATOS_CAMBIARON conserva lo escrito hasta pedir los datos de ahora, que recargan el formulario', async () => {
    let vez = 0;
    const deAhora = adulto({ version: 'b'.repeat(64), alumno: { ...adulto().alumno, telefono: '911111111' } });
    const api = servidor(adulto(), {
      [RUTA_DATOS]: () => ({ estado: 200, cuerpo: vez++ === 0 ? adulto() : deAhora }),
      [RUTA_GUARDAR]: () => error('DATOS_CAMBIARON', 409),
    });
    const user = await abrir();
    await user.type(campo('Seguro de salud (opcional)'), 'EsSalud');
    await user.click(guardar());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Otra persona cambió estos datos mientras los editabas.',
    );
    expect(campo('Seguro de salud (opcional)')).toHaveValue('EsSalud');
    expect(llamadas(api, RUTA_DATOS)).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Ver los datos de ahora' }));
    await waitFor(() => expect(campo('Celular')).toHaveValue('911111111'));
    expect(campo('Seguro de salud (opcional)')).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('si «Ver los datos de ahora» falla, lo dice, conserva lo escrito y deja repetir', async () => {
    let vez = 0;
    const deAhora = adulto({ version: 'b'.repeat(64), alumno: { ...adulto().alumno, telefono: '911111111' } });
    const api = servidor(adulto(), {
      [RUTA_DATOS]: () => {
        vez += 1;
        if (vez === 2) return Promise.reject(new TypeError('sin red'));
        return { estado: 200, cuerpo: vez === 1 ? adulto() : deAhora };
      },
      [RUTA_GUARDAR]: () => error('DATOS_CAMBIARON', 409),
    });
    const user = await abrir();
    await user.type(campo('Seguro de salud (opcional)'), 'EsSalud');
    await user.click(guardar());
    await user.click(await screen.findByRole('button', { name: 'Ver los datos de ahora' }));
    expect(await screen.findByText(/No se pudo contactar al servidor/)).toBeInTheDocument();
    expect(screen.getByText('Otra persona cambió estos datos mientras los editabas.')).toBeInTheDocument();
    expect(campo('Seguro de salud (opcional)')).toHaveValue('EsSalud');

    await user.click(screen.getByRole('button', { name: 'Ver los datos de ahora' }));
    await waitFor(() => expect(campo('Celular')).toHaveValue('911111111'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(llamadas(api, RUTA_DATOS)).toHaveLength(3);
  });

  it('un error de red deja «Guardar cambios» listo para repetir', async () => {
    let intentos = 0;
    const base = adulto();
    const api = servidor(base, {
      [RUTA_GUARDAR]: () => {
        intentos += 1;
        return intentos === 1 ? Promise.reject(new TypeError('sin red')) : guardado(base, ['alumno.telefono']);
      },
    });
    const user = await abrir();
    await reemplazar(user, 'Celular', '999888777');
    await user.click(guardar());
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor.');
    expect(guardar()).toBeEnabled();
    expect(campo('Celular')).toHaveValue('999888777');
    await user.click(guardar());
    await screen.findByText('Se guardaron los cambios.');
    expect(llamadas(api, RUTA_GUARDAR)).toHaveLength(2);
  });

  it('un 400 de la API cae en su campo', async () => {
    servidor(adulto(), {
      [RUTA_GUARDAR]: () =>
        error('SOLICITUD_INVALIDA', 400, {
          errores: [{ campo: 'fichaMedica.contactoEmergencia', mensaje: 'Falta el contacto de emergencia.' }],
        }),
    });
    const user = await abrir();
    await reemplazar(user, 'Celular', '999888777');
    await user.click(guardar());
    expect(await screen.findByText('Falta el contacto de emergencia.')).toBeInTheDocument();
  });

  it('abierta antes de medianoche: si la API pide la confirmación, aparece la casilla sin perder lo escrito', async () => {
    // Cumple 18 el 24: con la `hoy` de la página pasar a 2010 no lo hace menor (ya lo era); con la de la API, sí.
    const base = menor();
    base.alumno.fechaNacimiento = '2008-12-24';
    let lecturas = 0;
    const falta = 'Confirma que el apoderado leyó y aceptó los textos para menores de edad.';
    let intentos = 0;
    const api = servidor(base, {
      [RUTA_DATOS]: () => {
        lecturas += 1;
        return { estado: 200, cuerpo: lecturas === 1 ? base : { ...base, hoy: '2026-12-24' } };
      },
      [RUTA_GUARDAR]: () => {
        intentos += 1;
        return intentos === 1
          ? error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'confirmacionDelApoderado', mensaje: falta }] })
          : guardado(base, ['alumno.fechaNacimiento'], { fechaNacimiento: '2010-01-01' });
      },
    });
    const user = await abrir();
    await user.clear(campo('Fecha de nacimiento'));
    await user.type(campo('Fecha de nacimiento'), '2010-01-01');
    await user.type(campo('Seguro de salud (opcional)'), 'EsSalud');
    await user.click(guardar());
    const casilla = await screen.findByLabelText('El apoderado los leyó y los aceptó');
    expect(casilla).toHaveAccessibleDescription(new RegExp(falta));
    expect(screen.getByText('Revisa los campos marcados.')).toBeInTheDocument();
    expect(campo('Seguro de salud (opcional)')).toHaveValue('EsSalud');
    expect(campo('Fecha de nacimiento')).toHaveValue('2010-01-01');

    await user.click(casilla);
    await user.click(guardar());
    await screen.findByText('Se guardaron los cambios.');
    expect(llamadas(api, RUTA_GUARDAR)[1]).toMatchObject({
      version: base.version,
      confirmacionDelApoderado: { version: VERSION_CONSENTIMIENTOS },
    });
  });

  it('el error de un campo que no está a la vista se dice con su mensaje, sin «Revisa los campos marcados»', async () => {
    const sobra = 'La confirmación del apoderado solo va cuando la persona pasa a ser menor de edad.';
    servidor(adulto(), {
      [RUTA_GUARDAR]: () =>
        error('SOLICITUD_INVALIDA', 400, { errores: [{ campo: 'confirmacionDelApoderado', mensaje: sobra }] }),
    });
    const user = await abrir();
    await reemplazar(user, 'Celular', '999888777');
    await user.click(guardar());
    expect(await screen.findByText(sobra)).toBeInTheDocument();
    expect(screen.queryByText('Revisa los campos marcados.')).not.toBeInTheDocument();
  });

  it('TEXTOS_ACTUALIZADOS muestra los textos nuevos y pide aceptarlos otra vez', async () => {
    const base = adulto({ apoderado: APODERADO });
    const nuevos = { DATOS_PERSONALES: 'Texto nuevo de datos', DESLINDE: 'Deslinde nuevo', IMAGEN: 'Imagen nueva' };
    let intentos = 0;
    const api = servidor(base, {
      [RUTA_GUARDAR]: () => {
        intentos += 1;
        return intentos === 1
          ? error('TEXTOS_ACTUALIZADOS', 409, { version: 'v-nueva', textos: nuevos })
          : guardado(base, ['alumno.fechaNacimiento']);
      },
    });
    const user = await abrir();
    await user.clear(campo('Fecha de nacimiento'));
    await user.type(campo('Fecha de nacimiento'), '2016-03-04');
    await user.type(campo('Nombre del contacto'), 'Ana Rojas');
    await user.type(campo('Celular del contacto'), '933333333');
    await user.click(campo('El apoderado los leyó y los aceptó'));
    await user.click(guardar());
    expect(await screen.findByText('Texto nuevo de datos')).toBeInTheDocument();
    expect(campo('El apoderado los leyó y los aceptó')).not.toBeChecked();
    await user.click(campo('El apoderado los leyó y los aceptó'));
    await user.click(guardar());
    await screen.findByText('Se guardaron los cambios.');
    expect(llamadas(api, RUTA_GUARDAR)[1]).toMatchObject({ confirmacionDelApoderado: { version: 'v-nueva' } });
  });
});
