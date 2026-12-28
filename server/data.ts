import path from 'node:path'

/** Carpeta con el historial y las tarifas. No se sube al repositorio. */
export const DATA = process.env.DATA_DIR?.trim() || path.join(import.meta.dirname, '..', 'data')
