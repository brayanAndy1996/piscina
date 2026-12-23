import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { error, llamadas, mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { carnetDePrueba, ID_ALUMNO } from '../carnet/pruebas-carnet';

// Spec 012, criterio 26 (DR-6): la sección «Ficha» de `/panel/alumnos/{id}` para quien tiene `VER_FICHA_ALUMNO` con alcance `TODO`, con los datos médicos
// destacados primero, los datos personales y el apoderado, en solo lectura. La API se simula.

const RUTA_CARNET = `GET /api/alumnos/${ID_ALUMNO}/carnet`;
const RUTA_FICHA = `GET /api/alumnos/${ID_ALUMNO}/ficha`;

const FICHA = {
  alumno: {
    id: ID_ALUMNO,
    dni: '45678912',
    nombres: 'Lucía Fernanda',
    apellidos: 'Prado Quispe',
    fechaNacimiento: '2015-06-02',
    edad: 11,
    esMenor: true,
    telefono: '987 111 222',
    correo: 'lucia@example.com',
    direccion: null,
    gradoColegio: 'PRIMARIA_5',
    nivel: 'INTERMEDIO',
    estado: 'ALUMNO_ACTIVO',
  },
  fichaMedica: {
    tipoSangre: 'A_NEGATIVO',
    alergias: 'Alergia a la penicilina',
    enfermedades: 'Asma leve',
    medicamentos: null,
    seguro: 'Seguro Pacífico',
    contactoEmergencia: { nombre: 'Rosa Quispe', telefono: '987 654 321' },
  },
  apoderado: {
    nombres: 'Rosa',
    apellidos: 'Quispe Mamani',
    dni: '40123456',
    parentesco: 'MADRE',
    telefono: '912 345 678',
    correo: null,
  },
};

function servidor(rol: 'ADMIN' | 'SECRETARIA' | 'ENTRENADOR' | 'ALUMNO', rutas: Parameters<typeof simularApi>[0] = {}) {
  return simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
    [RUTA_CARNET]: () => ({ estado: 200, cuerpo: carnetDePrueba() }),
    [RUTA_FICHA]: () => ({ estado: 200, cuerpo: FICHA }),
    ...rutas,
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('/panel/alumnos/{id}: sección «Ficha» (criterio 26)', () => {
  it.each(['ADMIN', 'SECRETARIA'] as const)(
    'el rol %s ve los datos médicos primero, luego los datos personales y el apoderado',
    async (rol) => {
      servidor(rol);
      mostrar(`/panel/alumnos/${ID_ALUMNO}`);
      const ficha = await screen.findByRole('region', { name: 'Ficha' });
      await within(ficha).findByRole('region', { name: 'Datos médicos' });
      const secciones = within(ficha)
        .getAllByRole('region')
        .map((r) => r.querySelector('h2, h3')?.textContent);
      expect(secciones).toEqual(['Datos médicos', 'Datos personales', 'Apoderado']);

      const medicos = within(ficha).getByRole('region', { name: 'Datos médicos' });
      expect(medicos).toHaveTextContent('Alergia a la penicilina');
      expect(medicos).toHaveTextContent('Asma leve');
      expect(medicos).toHaveTextContent('A−');
      expect(medicos).toHaveTextContent('Seguro Pacífico');
      expect(within(medicos).getByRole('link', { name: '987 654 321' })).toHaveAttribute('href', 'tel:987654321');
      expect(within(medicos).getAllByText('Sin datos registrados')).toHaveLength(1); // medicamentos

      const personales = within(ficha).getByRole('region', { name: 'Datos personales' });
      expect(personales).toHaveTextContent('45678912');
      expect(personales).toHaveTextContent('02/06/2015');
      expect(personales).toHaveTextContent('11 años · Menor de edad');
      expect(within(personales).getByRole('link', { name: '987 111 222' })).toHaveAttribute('href', 'tel:987111222');
      expect(personales).toHaveTextContent('lucia@example.com');
      expect(personales).toHaveTextContent('5.° de primaria');
      expect(personales).toHaveTextContent('Intermedio');
      expect(personales).toHaveTextContent('Activo');
      expect(personales).toHaveTextContent('DirecciónSin datos registrados');

      const apoderado = within(ficha).getByRole('region', { name: 'Apoderado' });
      expect(apoderado).toHaveTextContent('Rosa Quispe Mamani');
      expect(apoderado).toHaveTextContent('Madre');
      expect(apoderado).toHaveTextContent('40123456');
      expect(within(apoderado).getByRole('link', { name: '912 345 678' })).toHaveAttribute('href', 'tel:912345678');
    },
  );

  it('un adulto sin apoderado ni ficha médica no muestra la sección del apoderado y dice que no hay ficha médica', async () => {
    servidor('SECRETARIA', {
      [RUTA_FICHA]: () => ({ estado: 200, cuerpo: { ...FICHA, fichaMedica: null, apoderado: null } }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const ficha = await screen.findByRole('region', { name: 'Ficha' });
    expect(await within(ficha).findByRole('region', { name: 'Datos médicos' })).toHaveTextContent(
      'Sin ficha médica registrada. Avisa a recepción.',
    );
    expect(within(ficha).queryByRole('region', { name: 'Apoderado' })).not.toBeInTheDocument();
  });

  it('sin contacto de emergencia muestra «No registrado» (lote 029, criterio 4.5)', async () => {
    servidor('ADMIN', {
      [RUTA_FICHA]: () => ({
        estado: 200,
        cuerpo: { ...FICHA, fichaMedica: { ...FICHA.fichaMedica, contactoEmergencia: null } },
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const ficha = await screen.findByRole('region', { name: 'Ficha' });
    const medicos = await within(ficha).findByRole('region', { name: 'Datos médicos' });
    const contacto = within(medicos).getByText('Contacto de emergencia').closest('div');
    expect(contacto).toHaveTextContent('No registrado');
    expect(within(medicos).queryByRole('link', { name: '987 654 321' })).not.toBeInTheDocument();
  });

  it.each([
    [null, 'Tipo de sangreNo registrado'],
    ['NO_SABE', 'Tipo de sangreNo sé'],
  ])('tipo de sangre %s se muestra como «%s» (lote 037, criterio 4.4)', async (tipoSangre, texto) => {
    servidor('ADMIN', {
      [RUTA_FICHA]: () => ({
        estado: 200,
        cuerpo: { ...FICHA, fichaMedica: { ...FICHA.fichaMedica, tipoSangre } },
      }),
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const ficha = await screen.findByRole('region', { name: 'Ficha' });
    const medicos = await within(ficha).findByRole('region', { name: 'Datos médicos' });
    expect(within(medicos).getByText('Tipo de sangre').closest('div')).toHaveTextContent(texto);
  });

  it('es de solo lectura: no agrega campos, su único botón es «Cambiar nivel» y «Editar datos» lleva a otra página (029, 2.10; 042, 31)', async () => {
    servidor('ADMIN');
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const ficha = await screen.findByRole('region', { name: 'Ficha' });
    await within(ficha).findByRole('region', { name: 'Datos personales' });
    expect(ficha.querySelector('input, textarea, select, form')).toBeNull();
    expect(
      within(ficha)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Cambiar nivel']);
    expect(
      within(ficha)
        .getAllByRole('link')
        .map((l) => l.getAttribute('href')),
    ).toEqual([`/panel/alumnos/${ID_ALUMNO}/editar`, 'tel:987654321', 'tel:987111222', 'tel:912345678']);
  });

  it('con un error de la ficha, el carnet sigue y se puede volver a intentar', async () => {
    let intentos = 0;
    servidor('SECRETARIA', {
      [RUTA_FICHA]: () => {
        intentos += 1;
        return intentos === 1 ? error('ERROR_INTERNO', 500) : { estado: 200, cuerpo: FICHA };
      },
    });
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    const ficha = await screen.findByRole('region', { name: 'Ficha' });
    expect(await within(ficha).findByRole('alert')).toHaveTextContent('No se pudo contactar al servidor');
    expect(screen.getByRole('article', { name: 'Carnet de Lucía Fernanda Prado Quispe' })).toBeInTheDocument();
    await userEvent.setup().click(within(ficha).getByRole('button', { name: 'Volver a intentar' }));
    expect(await within(ficha).findByRole('region', { name: 'Datos médicos' })).toBeInTheDocument();
  });

  it.each(['ENTRENADOR', 'ALUMNO'] as const)('el rol %s no tiene esta página ni consulta la ficha', async (rol) => {
    const api = servidor(rol);
    mostrar(`/panel/alumnos/${ID_ALUMNO}`);
    expect(await screen.findByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeInTheDocument();
    expect(llamadas(api, RUTA_FICHA)).toHaveLength(0);
  });
});
