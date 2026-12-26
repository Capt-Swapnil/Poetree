export const people = [
  ["Elena Woods", "elenawoods", "I write about the landscape of ordinary days.", 1260, 184],
  ["Arjun Mehta", "arjunwrites", "Mumbai • Stories, street photography and chai.", 847, 240],
  ["Isla Hart", "islahart", "Finding poems in old letters and new cities.", 2090, 129],
  ["Theo Ellis", "theoellis", "Short fiction and very long walks.", 931, 206],
  ["Amara Cole", "amaracole", "Writing for the places we call home.", 1460, 126],
  ["Leo Kim", "leokim", "A notebook on the windowsill.", 595, 92],
  ["Mira Sen", "mirasen", "", 162, 78],
];
export const me = 6;
export const rooms = [
  ["Poetree Café", "Coffee", 128, "A table for everyday conversation."],
  ["Midnight Ink", "Moon", 84, "Late-night thoughts and works in progress."],
  ["Writers’ Circle", "Feather", 56, "Share a draft and give thoughtful feedback."],
  ["The Open Mic", "Mic", 32, "A stage for a few lines of your own."],
  ["Global Lounge", "Globe2", 26, "Meet readers across languages."],
  ["Book Club", "BookOpen", 18, "What are you reading this week?"],
];
export const writings = [
  [
    0,
    "Poem",
    "Where the Light Lingers",
    "I left a little of myself\nin the quiet of the trees,\nwhere sunlight learns to linger\nand time forgets to leave.\n\nThe lake put on its coat of gold,\nthe swallows stitched the sky.\nI stayed until the mountains turned\nthe colour of goodbye.",
    248,
    36,
    "12 min",
    "English",
  ],
  [
    1,
    "Post",
    "",
    "A window seat, a half-filled notebook, and nowhere to be. What’s your favorite place to write?",
    124,
    18,
    "35 min",
    "English",
    6,
  ],
  [
    2,
    "Story",
    "The Key Under the Pot",
    "Every summer, June returned to the house with a different key. This year it was brass, small enough to wear on a thread around her neck.\n\nShe tried the blue door first. Then the medicine cabinet. By dusk there was only the piano left. She took her mother’s old stool, turned the key and lifted the lid.\n\nA note lay across the ivory. Play something, it said, in her own childhood hand.",
    196,
    22,
    "1 hr",
    "English",
    7,
  ],
  [
    3,
    "Blog",
    "Learning to leave a line alone",
    "I used to edit every sentence before writing the next. Now I take a walk between drafts. A little distance lets me hear the rhythm I missed at my desk.\n\nTry reading a draft aloud outside. Which words did you leave out without noticing? Those are often the ones to cut.",
    89,
    12,
    "2 hr",
    "English",
  ],
  [
    4,
    "Poem",
    "La mañana",
    "En la mesa de la cocina\nuna taza guarda el sol.\nMi abuela parte el silencio\ncomo una barra de pan.",
    308,
    42,
    "3 hr",
    "Español",
    8,
  ],
  [
    1,
    "Poem",
    "घर की धूप",
    "खिड़की से आई थोड़ी धूप\nमेरी किताब में सो गई।\nशाम को पन्ना जो खोला\nघर की याद आ गई।",
    154,
    17,
    "4 hr",
    "हिन्दी",
  ],
  [
    5,
    "Post",
    "",
    "I found the very first poem I wrote in the margins of a secondhand book. I think I’ll leave it there for the next reader.",
    72,
    9,
    "5 hr",
    "English",
  ],
].map(([author, type, title, body, likes, count, time, language, photo], id) => ({
  id,
  author,
  type,
  title,
  body,
  likes,
  count,
  time,
  language,
  photo,
}));
export const prompts = [
  "Write about a place that only exists in your memory.",
  "Give the moon an ordinary day job.",
  "Describe a goodbye without using the word.",
  "Write a letter to a street you once lived on.",
];
export function initial() {
  return {
    following: [3, 5],
    ignored: [],
    blocked: [],
    liked: [],
    saved: [],
    posts: [],
    comments: {},
    threads: {},
    read: [],
    gifts: [],
    leaves: 485,
    xp: 2200,
    photo: "",
    bio: "",
    setup: false,
    notified: false,
    joined: [],
    hosted: [],
  };
}
export function visible(state, id) {
  return !state.ignored.includes(id) && !state.blocked.includes(id);
}
export function flip(list, id) {
  if (list.includes(id)) list.splice(list.indexOf(id), 1);
  else list.push(id);
}
export function moderate(state, id, key) {
  if (id === me) return;
  flip(state[key], id);
  if (key === "blocked" && state.blocked.includes(id)) {
    state.following = state.following.filter((n) => n !== id);
    state.ignored = state.ignored.filter((n) => n !== id);
  }
}
export function comment(state, item, body) {
  if (!body.trim()) return 0;
  const thread = (state.comments[item.id] ??= []);
  const earns = item.type === "Poem" && item.author !== me && !thread.length;
  thread.push(body.trim());
  if (earns) {
    state.leaves += 5;
    state.xp += 10;
  }
  return earns ? 5 : 0;
}
export function spend(state, amount) {
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > state.leaves) return false;
  state.leaves -= amount;
  return true;
}
