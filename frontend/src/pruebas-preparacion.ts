import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// El segundo que espera `waitFor` por omisión no alcanza en una máquina lenta (la CI de Windows) para la primera pantalla de un archivo. Solo cambia
// cuánto se espera antes de dar por fallida la comprobación.
configure({ asyncUtilTimeout: 5_000 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
