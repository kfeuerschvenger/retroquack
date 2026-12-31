import { z } from 'zod';

/** A version number written as three numbers separated by dots. */
const versionSchema = z.string().regex(/^\d+\.\d+\.\d+$/, 'a version has three numbers separated by dots');

/** The longest item of a version, in characters, and how many items a version lists. */
const ITEM_MAX = 200;
const ITEMS_MAX = 12;
/** The numbers of a version: major, minor and patch. */
const VERSION_PARTS = 3;

/** One deployed version, with what a person can now do. */
export const changelogEntrySchema = z.strictObject({
  version: versionSchema,
  date: z.iso.date(),
  items: z.array(z.string().min(1).max(ITEM_MAX)).min(1).max(ITEMS_MAX),
});

export type ChangelogEntry = z.infer<typeof changelogEntrySchema>;

/** Compares two versions. It is negative when `a` is older than `b`, and zero when they are the same. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let index = 0; index < VERSION_PARTS; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) {return difference;}
  }
  return 0;
}

/** Accepts a changelog that lists every version once, newest first. */
export const changelogSchema = z
  .array(changelogEntrySchema)
  .min(1)
  .superRefine((entries, context) => {
    for (const [index, entry] of entries.entries()) {
      const previous = entries[index - 1];
      if (previous && compareVersions(previous.version, entry.version) <= 0) {
        context.addIssue({ code: 'custom', message: `${entry.version} must be older than ${previous.version}`, path: [index, 'version'] });
      }
    }
  });

/** Whether a person who last saw `seen` has something new to read. A person who has seen nothing has. */
export function hasUnseen(entries: readonly ChangelogEntry[], seen: string | null): boolean {
  const newest = entries[0];
  if (!newest) {return false;}
  if (seen === null || !versionSchema.safeParse(seen).success) {return true;}
  return compareVersions(newest.version, seen) > 0;
}

/** The days on which more than one version shipped, so that each date is written once. */
const released = { dec17: '2026-12-17', dec18: '2026-12-18', dec21: '2026-12-21' } as const;

/**
 * What each version brought, newest first. Each item is written in Spanish for people who use the app, and says what they can do now. A new version needs its entry before it is deployed.
 */
export const CHANGELOG: readonly ChangelogEntry[] = changelogSchema.parse([
  {
    version: '0.17.1',
    date: '2026-12-30',
    items: [
      'Tu personaje camina hasta un objeto lejano antes de usarlo.',
      'Hay tres sillas con ruedas: violeta, roja y verde.',
      'Los tomates y las bolas de papel golpean de verdad y dejan marcas en el piso hasta que termina la retro.',
      'El botón rojo, la cafetera, el cajón de patos, las sillas y los muebles responden cuando los usas.',
      'El engranaje reúne el sonido y el movimiento, y el botón de información muestra la versión y los créditos.',
      'La oficina tiene vida propia: los monitores cambian, la gente respira y mira alrededor, y los patos duermen la siesta.',
      'Las sombras siguen la luz de las ventanas, pasan nubes y en el apagón se ve la ciudad de noche.',
    ],
  },
  {
    version: '0.17.0',
    date: '2026-12-30',
    items: [
      'La oficina se ve menos repetida: el piso, la pared, los escritorios, las plantas y las tazas ahora varían.',
      'Con dos o más cafés, tu personaje corre.',
      'Correr, andar en la silla y asustar patos levanta polvo, y los patos y el ganso sueltan plumas.',
      'En gravedad baja, corres en el aire, y si tu personaje tiene alas, vuela.',
      'Todo se mueve con más fluidez cuando hay mucha gente o empieza un evento.',
    ],
  },
  {
    version: '0.16.0',
    date: '2026-12-29',
    items: [
      'Puedes soltar patos desde el cajón. Si ya hay cinco en la oficina, llega un ganso a espantarlos.',
      'La cafetera sirve café: caminas más rápido con una o dos tazas, y con la tercera tiemblas.',
      'Hay una silla con ruedas para pasear por la oficina y chocar a los demás.',
      'Puedes lanzar bolas de papel y tomates de goma desde la barra de reacciones.',
      'El botón rojo tiene un evento nuevo: la lluvia de patos.',
    ],
  },
  {
    version: '0.15.0',
    date: '2026-12-23',
    items: [
      'El facilitador puede activar el modo foco tocando el gong, que suena para todos.',
      'Hay un botón rojo que no hay que presionar: dispara una fiesta disco, un apagón con cascos mineros o gravedad baja.',
      'El panel del facilitador agrupa la fase y el temporizador, y el tiempo agregado aparece flotando sobre el reloj.',
      'Puedes elegir cuánto se anima la oficina desde el botón "Animaciones".',
    ],
  },
  {
    version: '0.14.1',
    date: '2026-12-22',
    items: [
      'Los post-its y los títulos del tablero se leen mejor con lectores de pantalla.',
      'Corregimos varios errores internos y la app es más confiable.',
    ],
  },
  {
    version: '0.14.0',
    date: released.dec21,
    items: [
      'La oficina abre mucho más rápido, sobre todo con una conexión lenta.',
      'Caminar y recibir gente nueva se siente más fluido.',
      'El tablero responde mejor cuando hay muchas notas.',
    ],
  },
  {
    version: '0.13.1',
    date: released.dec21,
    items: ['El buzón de sugerencias brilla y lleva una flecha hasta que lo abres, como los demás objetos.'],
  },
  {
    version: '0.13.0',
    date: released.dec21,
    items: [
      'Hay un buzón de sugerencias en la oficina: puedes dejar una opinión, firmada o no.',
      'El buzón muestra las opiniones de todos, así no se repiten.',
    ],
  },
  {
    version: '0.12.0',
    date: released.dec21,
    items: [
      'Las acciones pueden tener responsable.',
      'En el cierre, quien facilita decide qué acciones se mantienen. La retro no se cierra hasta decidirlas todas.',
      'La retro siguiente arranca con las acciones que se mantuvieron, y cada una cuenta por cuántas retros pasó.',
      'El archivador abre las retros cerradas, en solo lectura, con una pestaña por retro.',
      'Puedes descargar una retro cerrada en Markdown.',
      'Una retro cerrada ya no admite cambios.',
    ],
  },
  {
    version: '0.11.0',
    date: released.dec21,
    items: [
      'Ya se puede votar. Quien facilita inicia una votación desde la revelación en adelante, sobre uno a cuatro post-its revelados o sobre una pregunta libre, con sí o no o con dos a cuatro opciones.',
      'En una votación por zonas respondes caminando a una de las zonas dibujadas en el piso. Es pública: todos ven quién está en cada una, y el panel lo avisa antes de votar.',
      'Si prefieres el teclado, cada zona tiene un botón "Ir a la zona" que camina a tu personaje hasta ahí.',
      'En una votación anónima respondes con botones, una vez por conexión y sin poder cambiar tu voto. Mientras corre solo se ve cuántas personas votaron.',
      'Los totales de una votación anónima se muestran solo si votan al menos 3 personas. Con menos, solo se ve cuántas votaron. Si todas eligen lo mismo, se sabe que todas respondieron igual.',
      'El servidor no liga un voto anónimo a nadie: solo anota que una conexión ya votó, sin su respuesta y mientras dura la votación. Si recargas la página, abres una conexión nueva.',
      'Quien facilita termina la votación y todos ven el resultado en un panel, y sobre cada post-it si la votación era sobre post-its. Si el resultado no se pudo guardar, el panel lo avisa.',
      'La votación termina sola si quien facilita cambia de fase, suelta el rol o se va, y un post-it que está en una votación abierta no se puede borrar. Si el servidor se reinicia, se pierde.',
    ],
  },
  {
    version: '0.10.0',
    date: '2026-12-19',
    items: [
      'RetroQuack estrena marca: al entrar ves el pato enmascarado y el nombre dibujado en píxeles, y la pestaña del navegador y la pantalla de inicio usan los íconos nuevos.',
      'El botón para cerrar cada ventana, como "Cerrar el tablero", es ahora una pestaña pegada al borde de la ventana, igual en el tablero, las novedades, el ropero y el archivo.',
      'La versión y "Créditos" se leen sobre un papel y el aviso de una región vacía tiene más contraste. El borde de foco del teclado se ve sobre el piso, el papel y los fondos oscuros.',
      'El pato incógnito de los post-its secretos se dibuja siempre a uno o dos tamaños enteros de su dibujo, así que sus píxeles salen parejos.',
      'En la ventana de un post-it, "Cancelar" y "Guardar" siempre están a la vista. Las imágenes quedan plegadas bajo "Agregar una imagen" y se abren solas al subir una.',
      'Si quien facilita destaca un post-it y tienes el tablero cerrado, ves "Quien facilita destacó un post-it." con un botón "Ver el tablero". No dice de quién es y se va al terminar el destacado.',
      'Al entrar en una ventana de 720 píxeles de alto, la pared con el tablero ya está a la vista.',
      'Las ventanas usan sombras de bordes duros, como el resto de la oficina.',
      'Al revelar los post-its, todos giran a la vez del pato incógnito a su texto, también los tuyos. Si el sistema pide menos movimiento, el texto aparece con un fundido corto.',
      'Con el zoom del navegador al 200 %, las regiones del tablero mantienen su altura y el tablero se desplaza hasta cada post-it, en vez de quedar reducidas a su título.',
    ],
  },
  {
    version: '0.9.0',
    date: released.dec18,
    items: [
      'La retro tiene ahora cinco fases: En espera, Escritura privada, Revelar y leer, Discutir ideas y escribir acciones, y Revisión de cierre. Preparación y Llegada se unieron en En espera.',
      'Al tomar el rol de quien facilita, la retro se crea sola, en espera, con el título "Retro" y el número de sprint que sigue al de la última. Si ya había una retro abierta, solo tomas el rol.',
      'Mientras la retro espera, quien facilita cambia el título, el subtítulo y el sprint con "Editar título y sprint". El tablero todavía no acepta post-its.',
      'Desde la escritura privada puedes volver a En espera. Al cerrar una retro, "Nueva retro" abre la siguiente directamente en espera.',
      'Si abriste una retro sin querer, "Descartar retro" la borra mientras espera, sin dejar rastro en el archivo, y conservas el rol. Si no se pudo abrir la retro, te lo avisa.',
      'Las retros que estaban en Preparación o Llegada pasan solas a En espera.',
      'Si dejas la pestaña abierta y sale una versión nueva, aparece un aviso con un botón "Recargar". Nunca recarga solo, así que no pierdes lo que estés escribiendo.',
    ],
  },
  {
    version: '0.8.0',
    date: released.dec18,
    items: [
      'Ahora puedes poner una imagen en un post-it: subes un archivo, lo arrastras a la ventana del post-it, lo pegas desde el portapapeles o das el enlace de un GIF de Giphy o Tenor.',
      'La imagen se reduce a unos 1200 píxeles de lado y se guarda como WebP, animado si era un GIF. El original se descarta junto con sus metadatos, como los datos de la cámara.',
      'Cada post-it lleva como máximo una imagen, y un tablero puede tener hasta 40 post-its con imagen. Puedes escribir una descripción para quien no la ve, y un post-it puede ser solo una imagen.',
      'El límite de 200 caracteres sigue contando solo el texto.',
      'La imagen de un post-it privado no sale del servidor hasta que se revelan los post-its, igual que su texto.',
      'Un GIF largo se prepara aparte y no frena el movimiento de la oficina. Si llegan demasiadas imágenes a la vez, el servidor te avisa para que pruebes de nuevo en un momento.',
      'Con un enlace, el servidor solo descarga de los sitios de Giphy y Tenor de la lista, y solo sigue redirecciones entre ellos. Cualquier otro enlace se rechaza.',
      'Las imágenes que ningún post-it usa se borran solas pasadas 24 horas. Si el espacio se agota, se borran antes las más antiguas, nunca las que un post-it muestra.',
    ],
  },
  {
    version: '0.7.2',
    date: released.dec18,
    items: [
      'Tu personaje camina a la misma velocidad desde el primer paso. Antes, al entrar o al volver a la pestaña, avanzaba más lento durante unos segundos si la imagen no llegaba a 60 cuadros por segundo.',
      'Si la imagen va a tirones, el personaje ya no pierde el tiempo de esos cuadros: recorre la misma distancia y sigue sin atravesar muebles ni paredes.',
      'Al hacer clic para caminar, la velocidad ya no baja un poco en cada esquina del recorrido.',
    ],
  },
  {
    version: '0.7.1',
    date: released.dec18,
    items: [
      'El panel de la retro pasó a la esquina inferior izquierda, y ya no tapa el armario donde personalizas a tu personaje.',
      'Ahora puedes minimizar el panel con su botón: queda una barra con el nombre de la fase y, si corre, el tiempo. El navegador recuerda si lo dejaste minimizado.',
      'Si la fase cambia con el panel minimizado, la barra se resalta un momento y los lectores de pantalla lo anuncian.',
    ],
  },
  {
    version: '0.7.0',
    date: released.dec18,
    items: [
      'Ahora puedes dar formato al texto de un post-it: negrita, cursiva, subrayado, tachado, listas con viñetas o numeradas y saltos de línea.',
      'Aplica el formato con los botones, con atajos como Ctrl+B, Ctrl+I y Ctrl+U, o escribiendo Markdown: **negrita**, ~~tachado~~ o un guion al inicio de la línea para una lista.',
      'Los emojis se escriben con el selector de tu sistema, y el límite de 200 caracteres cuenta solo el texto, no el formato.',
      'El título y el subtítulo de la retro aceptan el mismo formato y se pueden alinear a la izquierda, al centro o a la derecha. El título además tiene cuatro tamaños, y así se ven en el tablero.',
      'Mientras se escribe en privado, nadie recibe el texto ni el formato de un post-it ajeno. Los post-its que ya existían se ven igual.',
    ],
  },
  {
    version: '0.6.0',
    date: released.dec18,
    items: [
      'Ya puedes escribir post-its: las tres primeras regiones se abren en la escritura privada, y las acciones al discutir. Cada región tiene su botón "Agregar post-it".',
      'En la escritura privada, los post-its ajenos se ven como un pato incógnito, y nadie recibe su texto hasta que se revela. Ningún post-it muestra quién lo escribió, ni a quien facilita.',
      'Mueve tus post-its dentro de una región con el ratón o las flechas, y edítalos o elimínalos. Si borras los datos del navegador ya no podrás editarlos, pero quien facilita sí.',
      'Un post-it no puede tapar a otro casi por completo, y quien facilita tiene un botón "Ordenar" que acomoda en cuadrícula los de una región para todos.',
      'Al revelar, todos ven el texto de todos los post-its y cualquiera puede moverlos, apilar uno sobre otro como parecidos y separarlos. Solo quien lo escribió, o quien facilita, edita el texto.',
      'Quien facilita puede mostrar un post-it a todos, ampliado sobre el tablero, y preguntar a la sala si quien lo escribió quiere ampliarlo, sin revelar quién fue.',
      'Hay límites para que el tablero siga usable: 200 caracteres por post-it, 30 post-its por región y 120 en todo el tablero. Quien facilita puede eliminar cualquier post-it.',
    ],
  },
  {
    version: '0.5.0',
    date: released.dec18,
    items: [
      'El tablero de la pared ahora se usa: acércate y pulsa Enter, haz clic en él o toca el botón "Tablero" de la esquina, y se abre en una ventana grande con la oficina visible alrededor.',
      'El tablero muestra sus cuatro regiones, con su título y sus preguntas guía: qué salió bien, qué salió mal, ideas y acciones.',
      'Cada región indica si acepta post-its en la fase actual, y las que todavía no lo hacen se ven cerradas. Los post-its llegan en una próxima versión.',
      'Si no hay una retro abierta, el tablero lo dice. Con una retro creada, muestra su título, su subtítulo y su fase.',
      'Quien facilita puede expandir una región para todos y volver al tablero completo. Quien abra el tablero más tarde la ve expandida, y la región se contrae sola al cambiar de fase.',
      'Consejos en contexto te guían la primera vez: cómo moverte y cómo usar un objeto. Puedes omitirlos y no vuelven a aparecer.',
    ],
  },
  {
    version: '0.4.0',
    date: released.dec17,
    items: [
      'Quien facilita puede crear una retro con título, subtítulo opcional y número de sprint. La oficina sugiere el sprint que sigue al de la última retro.',
      'Todos ven en qué fase está la retro: Preparación, Llegada, Escritura privada, Revelar y leer, Discutir ideas y escribir acciones, o Revisión de cierre.',
      'Solo quien facilita mueve la retro de una fase a la siguiente, y si se adelantó por error puede volver a la fase anterior.',
      'En la escritura privada, quien facilita inicia un temporizador, le suma tiempo o lo detiene. Todos ven la misma cuenta regresiva, que avisa al terminar sin cortar a nadie.',
      'Cada persona marca "Listo" o "Necesito más tiempo". Todos ven cuántas hay de cada una, y quien facilita ve los nombres.',
      'Si la oficina se reinicia, la retro sigue en la misma fase y con el mismo temporizador.',
      'Quien facilita cierra la retro, con una confirmación, y después puede crear la siguiente.',
    ],
  },
  {
    version: '0.3.0',
    date: released.dec17,
    items: [
      'Ahora una persona puede tomar el rol de quien facilita con su clave, y todos ven con una estrella quién lo tiene.',
      'Quien facilita puede pasar el rol a otra persona de la oficina o soltarlo para que otra lo tome.',
      'Si quien facilita se va de la oficina, el rol queda libre.',
    ],
  },
  {
    version: '0.2.0',
    date: released.dec17,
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
