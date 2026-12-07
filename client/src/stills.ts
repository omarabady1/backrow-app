/**
 * Film stills for the lobby. One is picked each time the app (or the website) loads.
 * They are copyrighted frames from the films named below, used as credited art; the list with
 * each film's credit is in client/public/stills/CREDITS.md.
 */
export interface Still {
  src: string;
  alt: string;
  /** The film and its year, shown in the corner. */
  film: string;
  /** The copyright line, where the frame itself shows one. */
  copyright?: string;
  /** CSS object-position, so the crop keeps the subject in frame. */
  position?: string;
}

export const STILLS: Still[] = [
  {
    src: "/stills/lotr-return-of-the-king.jpg",
    alt: "Two hobbits at night, one with wide blue eyes, the other leaning close and speaking urgently",
    film: "The Lord of the Rings: The Return of the King (2003)",
    copyright: "© 2003 Lord Dritte Productions Deutschland Filmproduktion GmbH & Co. KG",
    position: "24% 50%",
  },
  {
    src: "/stills/back-to-the-future-mansion.jpg",
    alt: "A teenager in a red vest and a wild-haired scientist in a dressing gown face each other in a lamplit mansion",
    film: "Back to the Future (1985)",
    position: "66% 40%",
  },
  {
    src: "/stills/back-to-the-future-clock-tower.jpg",
    alt: "A wild-haired scientist grimacing at night, a lit clock face behind him",
    film: "Back to the Future (1985)",
    position: "42% 40%",
  },
  {
    src: "/stills/back-to-the-future-sunglasses.jpg",
    alt: "A teenager in a denim jacket lifting mirrored aviator sunglasses",
    film: "Back to the Future (1985)",
    position: "50% 40%",
  },
  {
    src: "/stills/blade-runner-2049-neon.jpg",
    alt: "A bloodied man with a taped nose lit in magenta against a teal haze",
    film: "Blade Runner 2049 (2017)",
    position: "45% 40%",
  },
  {
    src: "/stills/blade-runner-2049-snow.jpg",
    alt: "Seen from above, a man in a long coat lies on snow-covered steps as snow falls",
    film: "Blade Runner 2049 (2017)",
    position: "44% 50%",
  },
  {
    src: "/stills/drive.jpg",
    alt: "A driver half in shadow behind the wheel at night, a toothpick in his mouth",
    film: "Drive (2011)",
    position: "45% 40%",
  },
  {
    src: "/stills/dune-part-two-leap.jpg",
    alt: "Three silhouetted figures leaping from a cliff toward a dune under an orange sky",
    film: "Dune: Part Two (2024)",
    position: "66% 50%",
  },
  {
    src: "/stills/dune-part-two-sunset.jpg",
    alt: "A young man in desert robes silhouetted against an orange sun setting over the dunes",
    film: "Dune: Part Two (2024)",
    position: "48% 40%",
  },
  {
    src: "/stills/eternal-sunshine.jpg",
    alt: "Seen from above, a woman with blue hair and a man in a black coat lie side by side on cracked ice",
    film: "Eternal Sunshine of the Spotless Mind (2004)",
    position: "50% 50%",
  },
  {
    src: "/stills/good-will-hunting.jpg",
    alt: "A young man and a bearded man in glasses sit facing each other in a book-filled office",
    film: "Good Will Hunting (1997)",
    position: "74% 50%",
  },
  {
    src: "/stills/memento.jpg",
    alt: "In black and white, a man holds a telephone receiver to his face",
    film: "Memento (2000)",
    position: "48% 40%",
  },
  {
    src: "/stills/parasite.jpg",
    alt: "A stern man drives while a smiling woman talks on the phone in the back seat",
    film: "Parasite (2019)",
    position: "62% 40%",
  },
  {
    src: "/stills/pulp-fiction-painting.jpg",
    alt: "A man in a black suit holding a drink stands by a fireplace under a large painting of a reclining woman",
    film: "Pulp Fiction (1994)",
    position: "50% 50%",
  },
  {
    src: "/stills/pulp-fiction-elevator.jpg",
    alt: "Two men in black suits and ties stand side by side in a cream-walled elevator",
    film: "Pulp Fiction (1994)",
    position: "22% 40%",
  },
  {
    src: "/stills/saving-private-ryan.jpg",
    alt: "Two soldiers in helmets look up in the rain, one shouting",
    film: "Saving Private Ryan (1998)",
    position: "45% 40%",
  },
  {
    src: "/stills/shutter-island-steps.jpg",
    alt: "Two men sit talking on stone steps, one smoking a cigarette",
    film: "Shutter Island (2010)",
    position: "27% 40%",
  },
  {
    src: "/stills/shutter-island-embrace.jpg",
    alt: "A man holds a woman in a yellow floral dress from behind as ash falls through a room",
    film: "Shutter Island (2010)",
    position: "50% 40%",
  },
  {
    src: "/stills/shutter-island-drinks.jpg",
    alt: "Two men in 1950s suits holding glasses stand under fringed lamps in a dark-panelled room",
    film: "Shutter Island (2010)",
    position: "56% 40%",
  },
];

const LAST_KEY = "backrow.lastStill";

function pickStill(): Still {
  let last = -1;
  try {
    last = Number(localStorage.getItem(LAST_KEY) ?? -1);
  } catch {
    // Storage blocked; any still will do.
  }
  // Never the same still twice in a row: draw from the others, then step over the last one.
  const hadLast = Number.isInteger(last) && last >= 0 && last < STILLS.length;
  let i = Math.floor(Math.random() * (STILLS.length - (hadLast ? 1 : 0)));
  if (hadLast && i >= last) i += 1;
  try {
    localStorage.setItem(LAST_KEY, String(i));
  } catch {
    // Not remembered; fine.
  }
  return STILLS[i] ?? STILLS[0]!;
}

/** Picked once per load, so moving between lobby screens keeps the same still. */
export const lobbyStill: Still = pickStill();
