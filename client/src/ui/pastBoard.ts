/** One of the four regions of a retro board. */
export interface BoardRegion {
  title: string;
  questions: string;
  tone: 'green' | 'red' | 'yellow' | 'blue';
  notes: readonly string[];
}

/** An invented past board, used to judge the look of the folder. */
export const PAST_BOARD: readonly BoardRegion[] = [
  {
    title: '¿Qué salió bien?',
    questions: '¿Qué deberíamos seguir haciendo? ¿Qué deberíamos celebrar? ¿Dónde progresamos?',
    tone: 'green',
    notes: ['El deploy del martes no despertó a nadie', 'Buen ritmo de revisiones de código', 'El pato se portó bien en la demo'],
  },
  {
    title: '¿Qué salió mal?',
    questions: '¿Dónde tuvimos problemas? ¿Qué nos frustró? ¿Qué nos frenó?',
    tone: 'red',
    notes: ['El ambiente de pruebas se cayó dos veces', 'Alguien le dio café al pato'],
  },
  {
    title: '¿Qué ideas tienen?',
    questions: '¿Qué ideas tienen para mejorar el día a día de trabajo? ¿Dónde ven oportunidades de mejora? ¿Qué sienten que tiene potencial y no lo aprovechamos?',
    tone: 'yellow',
    notes: ['Rotar quién facilita la retro', 'Un sombrero para quien rompa el build', 'Probar sesiones de a dos'],
  },
  {
    title: '¿Cómo deberíamos actuar?',
    questions: '¿Qué creen que deberíamos hacer? ¿Qué cosas específicas deberíamos cambiar? ¿Qué debería trascender esta reunión?',
    tone: 'blue',
    notes: ['Alertas para el ambiente de pruebas', 'Esconder la cafetera del pato'],
  },
];
