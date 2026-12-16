/** Every text of the interface. A second language is a second object with this shape. */
export const es = {
  office: { label: 'Oficina virtual en pixel art' },
  hint: { move: 'Para moverte, usa WASD, las flechas o un clic en el piso.' },
  cabinet: { name: 'Archivo', action: 'Ver retros anteriores', key: 'Enter', pointer: 'Clic' },
  credits: 'Créditos',
  duck: { quack: '¡Cuac!' },
  folder: {
    close: 'Guardar en el archivo',
    archived: 'Archivada',
    title: 'Retro Equipo Estanque',
    sprint: 'Sprint 41',
    subtitle: 'El sprint en que el pato aprendió a usar la impresora.',
    description: 'Tablero de una retro anterior, en modo solo lectura.',
  },
} as const;
