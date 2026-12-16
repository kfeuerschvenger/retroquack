import type { Category, Part } from '@retroquack/shared';

/** Every text of the character editor, in Spanish. */
export const editorTexts = {
  preview: 'Vista previa de tu personaje',
  turn: 'Girar',
  dice: 'Sorprenderme',
  animations: { label: 'Ver en movimiento', idle: 'Quieto', walk: 'Caminar', sit: 'Sentarse', emote: 'Saludar' },
  parts: 'Partes del personaje',
  none: 'Ninguno',
  colour: 'Color',
  lock: (part: string) => `Que el dado no cambie: ${part}`,
  body: 'Cuerpo',
  skin: 'Piel',
  eyes: 'Ojos',
  bodies: { broad: 'Ancho', slim: 'Delgado' },
} as const;

export const PART_NAMES: Record<Part, string> = {
  body: 'Cuerpo',
  skin: 'Piel',
  eyes: 'Ojos',
  head: 'Cabeza',
  hair: 'Pelo',
  eyebrows: 'Cejas',
  beard: 'Barba',
  glasses: 'Lentes',
  hat: 'Sombrero',
  top: 'Parte de arriba',
  outerwear: 'Encima',
  shoulders: 'Hombros',
  neck: 'Cuello',
  bottom: 'Parte de abajo',
  shoes: 'Calzado',
  extra: 'Extras',
};

export const PIECE_NAMES: Record<Category, Record<string, string>> = {
  head: {
    human: 'Persona', plump: 'Persona de cara redonda', gaunt: 'Persona de cara angosta', elder: 'Persona mayor', orc: 'Orco', goblin: 'Duende', troll: 'Trol', lizard: 'Lagarto', wolf: 'Lobo',
    minotaur: 'Minotauro', rabbit: 'Conejo', mouse: 'Ratón', pig: 'Cerdo', sheep: 'Oveja', alien: 'Extraterrestre', vampire: 'Vampiro', frankenstein: 'Frankenstein', zombie: 'Zombi', skeleton: 'Esqueleto', pumpkin: 'Calabaza',
  },
  eyebrows: { thick: 'Gruesas', thin: 'Finas' },
  hair: {
    afro: 'Afro', bob: 'Melena corta', buzzcut: 'Rapado', curly_short: 'Rizado corto', curly_long: 'Rizado largo', dreadlocks_short: 'Rastas cortas', messy1: 'Despeinado', page: 'Paje', parted: 'Con raya', pixie: 'Pixie',
    plain: 'Corto simple', spiked: 'En punta', bangslong: 'Flequillo largo', long: 'Largo', cornrows: 'Trenzas pegadas', longhawk: 'Cresta larga', natural: 'Natural', bedhead: 'Recién levantado', mop: 'Tupido', bangs: 'Flequillo',
    swoop: 'De costado', curtains: 'Cortina', half_up: 'Semirrecogido', flat_top_fade: 'Corte plano', pigtails: 'Coletas con cintas', spiked_liberty: 'Púas', ponytail: 'Cola de caballo', braid: 'Trenza', high_ponytail: 'Cola alta',
    bunches: 'Dos coletas', princess: 'Princesa', wavy: 'Ondulado', xlong: 'Larguísimo', curls_large: 'Rizos grandes', long_tied: 'Largo recogido',
  },
  beard: {
    stubble: 'De unos días', basic: 'Barba corta', medium: 'Barba media', trimmed: 'Barba recortada', winter: 'Barba larga', bigstache: 'Bigotazo', walrus: 'Bigote de morsa', french: 'Bigote francés', chevron: 'Bigote recto', horseshoe: 'Bigote herradura',
  },
  glasses: {
    nerd: 'De marco grueso', secretary: 'De oficina', shades: 'Oscuros', classic: 'Clásicos', round: 'Redondos', halfmoon: 'Media luna', sunglasses: 'De sol', monocle: 'Monóculo', mask: 'Antifaz', eyepatch: 'Parche',
  },
  top: {
    tshirt: 'Camiseta', tshirt_vneck: 'Camiseta escote en V', tshirt_buttoned: 'Camiseta con botones', polo_short: 'Polo', longsleeve: 'Manga larga', longsleeve_vneck: 'Manga larga escote en V', shirt: 'Camisa', polo: 'Polo manga larga', cardigan: 'Cárdigan', sleeveless: 'Sin mangas',
  },
  outerwear: { overalls: 'Overol', suspenders: 'Tirantes', leather: 'Chaleco de cuero', plate: 'Armadura', legion: 'Armadura romana', chainmail: 'Cota de malla' },
  shoulders: { pauldrons: 'Hombreras', epaulets: 'Charreteras' },
  neck: { necktie: 'Corbata', bowtie: 'Moño', scarf: 'Bufanda', cravat: 'Pañuelo' },
  bottom: {
    pants: 'Pantalón', pants_loose: 'Pantalón suelto', pants_cuffed: 'Pantalón arremangado', pants_striped: 'Pantalón a rayas', leggings: 'Leggings', hose: 'Mallas', pantaloons: 'Pantalón bombacho', shorts: 'Bermudas', shorts_short: 'Shorts', legion_skirt: 'Falda romana',
  },
  shoes: { shoes: 'Zapatos', shoes_sport: 'Zapatillas', shoes_low: 'Zapatos bajos', boots: 'Botas', boots_fold: 'Botas con doblez', boots_rimmed: 'Botas con borde', sandals: 'Sandalias', slippers: 'Pantuflas', plate: 'Botas de armadura' },
  hat: {
    tophat: 'Sombrero de copa', bowler: 'Bombín', crown: 'Corona', tiara: 'Tiara', wizard: 'Mago', celestial: 'Mago estrellado', santa: 'Navidad', christmas: 'Duende navideño', elf: 'Elfo', bandana: 'Bandana', hood: 'Capucha', leather_cap: 'Gorro de cuero',
    headband: 'Cinta en la frente', nasal: 'Casco de caballero', viking: 'Casco vikingo', horned: 'Casco con púas', legion: 'Casco romano', maximus: 'Casco de gladiador', tricorne: 'Tricornio', bicorne: 'Bicornio', cavalier: 'Mosquetero', bonnie: 'Boina con pluma',
    pirate_bandana: 'Pañuelo pirata', hijab: 'Hiyab', greathelm: 'Yelmo', horns: 'Cuernos',
  },
  extra: { tail: 'Cola de lagarto', wings: 'Alas', bat_wings: 'Alas de murciélago' },
};

/** Names of the colours of every palette. */
export const COLOUR_NAMES: Record<string, string> = {
  amber: 'Ámbar', ash: 'Ceniza', black: 'Negro', blonde: 'Rubio', blue: 'Azul', bluegray: 'Gris azulado', brass: 'Latón', bright_green: 'Verde brillante', bronze: 'Bronce', brown: 'Marrón', carrot: 'Zanahoria', ceramic: 'Cerámica',
  charcoal: 'Carbón', chestnut: 'Castaño', copper: 'Cobre', dark_brown: 'Marrón oscuro', dark_gray: 'Gris oscuro', dark_green: 'Verde oscuro', forest: 'Verde bosque', fur_black: 'Pelaje negro', fur_brown: 'Pelaje marrón',
  fur_copper: 'Pelaje cobrizo', fur_gold: 'Pelaje dorado', fur_grey: 'Pelaje gris', fur_tan: 'Pelaje arena', fur_white: 'Pelaje blanco', ginger: 'Jengibre', gold: 'Dorado', gray: 'Gris', green: 'Verde', iron: 'Hierro', lavender: 'Lavanda',
  leather: 'Cuero', light: 'Claro', light_brown: 'Marrón claro', maroon: 'Granate', navy: 'Azul marino', olive: 'Oliva', orange: 'Naranja', pale_green: 'Verde pálido', pink: 'Rosa', platinum: 'Platino', purple: 'Violeta', raven: 'Azabache',
  red: 'Rojo', redhead: 'Pelirrojo', rose: 'Rosado', sandy: 'Arena', silver: 'Plateado', sky: 'Celeste', slate: 'Pizarra', steel: 'Acero', strawberry: 'Fresa', tan: 'Beige', taupe: 'Topo', teal: 'Verde azulado', violet: 'Lila', walnut: 'Nogal',
  white: 'Blanco', yellow: 'Amarillo', zombie: 'Zombi', zombie_green: 'Zombi verde',
};
