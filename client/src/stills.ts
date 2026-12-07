/**
 * Film stills for the lobby. One is picked each time the app (or the website) loads.
 * Every still here is public domain, because the installer and the website are public.
 * Each one's source and the reason it is free are in client/public/stills/CREDITS.md.
 */
export interface Still {
  src: string;
  alt: string;
  /** The film, shown in the corner; it links to the image's Wikimedia Commons page. */
  film: string;
  source: string;
  /** CSS object-position, so the crop keeps the subject in frame. */
  position?: string;
}

const COMMONS = "https://commons.wikimedia.org/wiki/File:";

export const STILLS: Still[] = [
  {
    src: "/stills/charade-colonnade.jpg",
    alt: "A night scene under a stone colonnade: a woman in a yellow coat, a man waiting behind a pillar",
    film: "Charade (1963)",
    source: COMMONS + "Charade_1963_Audrey_Hepburn.jpg",
    position: "40% 50%",
  },
  {
    src: "/stills/charade-red-coat.jpg",
    alt: "A man in a grey suit and a woman in a red coat standing side by side in front of a hedge",
    film: "Charade (1963)",
    source: COMMONS + "Cary_Grant_and_Audrey_Hepburn_in_Charade_2.jpg",
    position: "66% 30%",
  },
  {
    src: "/stills/the-stranger.jpg",
    alt: "A man in a dark coat climbing past the giant face of a clock tower beside a gargoyle",
    film: "The Stranger (1946)",
    source: COMMONS + "Franz_Kindler_(The_Stranger).jpg",
    position: "55% 40%",
  },
  {
    src: "/stills/scarlet-street.jpg",
    alt: "A woman with dark curls holding a glass at a candlelit table",
    film: "Scarlet Street (1945)",
    source: COMMONS + "Joan_Bennett_in_Scarlet_Street_(2).jpg",
    position: "70% 40%",
  },
  {
    src: "/stills/carnival-of-souls.jpg",
    alt: "A woman in a soaked dress wading out of a river, looking straight ahead",
    film: "Carnival of Souls (1962)",
    source: COMMONS + "COS_02.JPG",
    position: "50% 35%",
  },
  {
    src: "/stills/trip-to-the-moon.jpg",
    alt: "A hand-coloured moon with a face and a rocket stuck in its eye",
    film: "A Trip to the Moon (1902)",
    source: COMMONS + "Melies_color_Voyage_dans_la_lune.jpg",
  },
  {
    src: "/stills/charade-close-up.jpg",
    alt: "Close-up of a wide-eyed woman in a red coat",
    film: "Charade (1963)",
    source: COMMONS + "Audrey_Hepburn_in_Charade_4.jpg",
    position: "50% 30%",
  },
  {
    src: "/stills/charade-paris-walk.jpg",
    alt: "A man in a white trench coat and a woman in a yellow coat walking through a Paris park",
    film: "Charade (1963)",
    source: COMMONS + "Charade_1963_Audrey_Hepburn_and_Cary_Grant.jpg",
    position: "58% 40%",
  },
  {
    src: "/stills/sherlock-jr.jpg",
    alt: "A packed silent-film theatre with a pianist at the front and a couple on the screen",
    film: "Sherlock Jr. (1924)",
    source: COMMONS + "Silent_film_theater_in_Sherlock_Jr.,_1924,_with_Buster_Keaton.png",
    position: "40% 50%",
  },
  {
    src: "/stills/safety-last.jpg",
    alt: "A man in glasses hanging from the hands of a clock high above a busy street",
    film: "Safety Last! (1923)",
    source: COMMONS + "De_Amerikaanse_komiek_Harold_Lloyd_(1893-1971)_in_een_beroemde_sc%C3%A8ne_uit_zijn_film_Safety_Last,_SFA002014420.jpg",
  },
  {
    src: "/stills/the-general.jpg",
    alt: "A man lying on the cow-catcher of a steam locomotive, holding a wooden beam",
    film: "The General (1926)",
    source: COMMONS + "Buster_Keaton_on_the_cow-catcher_in_The_General.jpg",
  },
  {
    src: "/stills/detour.jpg",
    alt: "A woman and a man in a fedora looking toward the camera in a dark diner",
    film: "Detour (1945)",
    source: COMMONS + "Ann_Savage_and_Tom_Neal_in_Detour.jpg",
  },
  {
    src: "/stills/beat-the-devil.jpg",
    alt: "A man in a light jacket and a blonde woman in a headscarf smiling at each other by the sea",
    film: "Beat the Devil (1953)",
    source: COMMONS + "Beat_the_Devil_(film)_Bogart_%26_Jones.png",
  },
  {
    src: "/stills/royal-wedding.jpg",
    alt: "A dancer in white tie dancing up the wall of a lamplit room",
    film: "Royal Wedding (1951)",
    source: COMMONS + "Astaire_-_You%27re_All_the_World_to_Me.jpg",
    position: "70% 50%",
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
