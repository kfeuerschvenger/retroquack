import type { Region } from '@retroquack/shared';

export type RegionId = Region;

/** A past retro. These are invented, and stand in for the stored ones. */
export interface PastRetro {
  id: string;
  sprint: string;
  subtitle: string;
  notes: Record<RegionId, readonly string[]>;
}

/** Past retros, from the most recent to the oldest. */
export const PAST_RETROS: readonly PastRetro[] = [
  {
    id: '41',
    sprint: 'Sprint 41',
    subtitle: 'El sprint en que el pato aprendió a usar la impresora.',
    notes: {
      well: [
        'El deploy del martes no despertó a nadie',
        'Buen ritmo de revisiones de código',
        'El pato se portó bien en la demo',
        'Las historias llegaron bien definidas',
        'Cerramos tres bugs viejos',
        'Se sumó gente nueva y ya aporta',
        'La documentación está al día',
      ],
      badly: ['El ambiente de pruebas se cayó dos veces', 'Alguien le dio café al pato', 'Muchas reuniones el mismo día', 'Cambios de alcance a mitad del sprint'],
      ideas: ['Rotar quién facilita la retro', 'Un sombrero para quien rompa el build', 'Probar sesiones de a dos', 'Viernes sin reuniones', 'Grabar las demos'],
      actions: ['Alertas para el ambiente de pruebas', 'Esconder la cafetera del pato'],
    },
  },
  {
    id: '40',
    sprint: 'Sprint 40',
    subtitle: 'Tres releases, dos feriados y un ganso.',
    notes: {
      well: ['Salieron los tres releases', 'QA encontró el error antes que el cliente', 'Buena comunicación en el canal', 'El tablero estuvo siempre al día'],
      badly: ['Los feriados nos cortaron el ritmo', 'El ganso ocupó la sala de reuniones'],
      ideas: ['Planificar mirando los feriados', 'Automatizar las notas de cada release', 'Adoptar al ganso'],
      actions: ['Revisar el calendario en la planning', 'Plantilla para las notas de release', 'Devolver el ganso', 'Repasar las alertas cada lunes'],
    },
  },
  {
    id: '39',
    sprint: 'Sprint 39',
    subtitle: 'Nadie tocó el botón rojo. Casi nadie.',
    notes: {
      well: ['La migración terminó sin cortes', 'Nos ayudamos entre todos'],
      badly: ['Alguien tocó el botón rojo', 'Las pruebas tardan demasiado', 'Faltó contexto en algunos tickets', 'Dos personas hicieron la misma tarea'],
      ideas: ['Correr las pruebas en paralelo', 'Una tapa para el botón rojo'],
      actions: ['Dividir las pruebas en dos grupos', 'Comprar la tapa'],
    },
  },
  {
    id: '38',
    sprint: 'Sprint 38',
    subtitle: 'El comienzo de todo. Todavía no había pato.',
    notes: {
      well: ['Primera retro del equipo', 'Definimos cómo trabajar'],
      badly: ['Nos faltaban accesos', 'No teníamos mascota'],
      ideas: ['Conseguir una mascota', 'Una guía de bienvenida'],
      actions: ['Pedir los accesos pendientes', 'Traer un pato'],
    },
  },
];
