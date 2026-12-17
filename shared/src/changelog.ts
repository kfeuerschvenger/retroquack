import { z } from 'zod';

/** A version number written as three numbers separated by dots. */
const versionSchema = z.string().regex(/^\d+\.\d+\.\d+$/, 'a version has three numbers separated by dots');

/** One deployed version, with what a person can now do. */
export const changelogEntrySchema = z.strictObject({
  version: versionSchema,
  date: z.iso.date(),
  items: z.array(z.string().min(1).max(200)).min(1).max(12),
});

export type ChangelogEntry = z.infer<typeof changelogEntrySchema>;

/** Compares two versions. It is negative when `a` is older than `b`, and zero when they are the same. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Accepts a changelog that lists every version once, newest first. */
export const changelogSchema = z
  .array(changelogEntrySchema)
  .min(1)
  .superRefine((entries, context) => {
    entries.forEach((entry, index) => {
      const previous = entries[index - 1];
      if (previous && compareVersions(previous.version, entry.version) <= 0) {
        context.addIssue({ code: 'custom', message: `${entry.version} must be older than ${previous.version}`, path: [index, 'version'] });
      }
    });
  });

/** Whether a person who last saw `seen` has something new to read. A person who has seen nothing has. */
export function hasUnseen(entries: readonly ChangelogEntry[], seen: string | null): boolean {
  const newest = entries[0];
  if (!newest) return false;
  if (seen === null || !versionSchema.safeParse(seen).success) return true;
  return compareVersions(newest.version, seen) > 0;
}

/**
 * What each version brought, newest first. Each item is written in Spanish for people who use the app, and says what they can do now. A new version needs its entry before it is deployed.
 */
export const CHANGELOG: readonly ChangelogEntry[] = changelogSchema.parse([
  {
    version: '0.3.0',
    date: '2026-12-17',
    items: [
      'Ahora una persona puede tomar el rol de quien facilita con su clave, y todos ven con una estrella quién lo tiene.',
      'Quien facilita puede pasar el rol a otra persona de la oficina o soltarlo para que otra lo tome.',
      'Si quien facilita se va de la oficina, el rol queda libre.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-12-17',
    items: [
      'Ahora la oficina es compartida: entras con la clave del equipo y ves a tus compañeros.',
      'Creas tu personaje con categorías de ropa y accesorios, colores, dados para sorprenderte y candados para conservar lo que te gusta.',
      'Puedes cambiar de personaje cuando quieras desde el ropero de la oficina.',
      'Ves a todos moverse en tiempo real por la oficina.',
      'Puedes reaccionar con saludos, corazones, risas y más.',
      'El pato ahora es de todos: lo ven en el mismo lugar y haciendo lo mismo.',
      'Un cuaderno de novedades sobre la mesa de reuniones muestra qué cambió en cada versión.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-12-16',
    items: [
      'Primera prueba visual: un rincón de la oficina en pixel art.',
      'Tres personajes que caminan por la oficina.',
      'Un pato inquieto que va por su cuenta.',
      'Una ventana que sale del archivador y muestra las retros anteriores.',
    ],
  },
]);
