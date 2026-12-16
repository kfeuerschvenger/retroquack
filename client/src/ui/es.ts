/** Every text of the interface. A second language is a second object with this shape. */
export const es = {
  office: { label: 'Oficina virtual en pixel art' },
  hint: { move: 'Para moverte, usa WASD, las flechas o un clic en el piso.' },
  cabinet: { name: 'Archivo', action: 'Ver retros anteriores', key: 'Enter', pointer: 'Clic' },
  credits: 'Créditos',
  duck: { quack: '¡Cuac!' },
  folder: {
    archive: 'Archivo de retros',
    close: 'Guardar en el archivo',
    archived: 'Archivada',
    title: 'Retro Equipo Estanque',
    description: 'Tableros de retros anteriores, en modo solo lectura. Cada pestaña es una retro.',
    page: (page: number, pages: number) => `${page} de ${pages}`,
    previousNotes: (region: string) => `Post-its anteriores de ${region}`,
    nextNotes: (region: string) => `Post-its siguientes de ${region}`,
  },
  regions: {
    well: {
      title: '¿Qué salió bien?',
      questions: '¿Qué deberíamos seguir haciendo? ¿Qué deberíamos celebrar? ¿Dónde progresamos?',
    },
    badly: {
      title: '¿Qué salió mal?',
      questions: '¿Dónde tuvimos problemas? ¿Qué nos frustró? ¿Qué nos frenó?',
    },
    ideas: {
      title: '¿Qué ideas tienen?',
      questions: '¿Qué ideas tienen para mejorar el día a día de trabajo? ¿Dónde ven oportunidades de mejora? ¿Qué sienten que tiene potencial y no lo aprovechamos?',
    },
    actions: {
      title: '¿Cómo deberíamos actuar?',
      questions: '¿Qué creen que deberíamos hacer? ¿Qué cosas específicas deberíamos cambiar? ¿Qué debería trascender esta reunión?',
    },
  },
} as const;
