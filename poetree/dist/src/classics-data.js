// Literary texts from the identified public-domain editions, without modern notes or images.
export const classicPoems = [
  {
    id: "wordsworth-daffodils",
    engagementId: "dc6d295d-dbbd-40a0-9c57-0208717ab882",
    title: "I Wandered Lonely as a Cloud",
    author: "William Wordsworth",
    language: "English",
    themes: ["Nature", "Memory"],
    edition: "Poetical Works, Volume III, edited by William Knight (1896)",
    editionYear: 1896,
    source: "https://www.gutenberg.org/cache/epub/12383/pg12383-images.html",
    sourceName: "Project Gutenberg",
    note: "Also known as Daffodils. This edition includes the later four-stanza text.",
    stanzas: [
      "I wandered lonely as a cloud\nThat floats on high o'er vales and hills,\nWhen all at once I saw a crowd,\nA host, of golden daffodils;\nBeside the lake, beneath the trees,\nFluttering and dancing in the breeze.",
      "Continuous as the stars that shine\nAnd twinkle on the milky way,\nThey stretched in never-ending line\nAlong the margin of a bay:\nTen thousand saw I at a glance,\nTossing their heads in sprightly dance.",
      "The waves beside them danced; but they\nOut-did the sparkling waves in glee:\nA poet could not but be gay,\nIn such a jocund company:\nI gazed—and gazed—but little thought\nWhat wealth the show to me had brought:",
      "For oft, when on my couch I lie\nIn vacant or in pensive mood,\nThey flash upon that inward eye\nWhich is the bliss of solitude;\nAnd then my heart with pleasure fills,\nAnd dances with the daffodils.",
    ],
  },
  {
    id: "dickens-autumn-leaves",
    engagementId: "51cccb4c-d458-45e6-b438-9016b626ca81",
    title: "Autumn Leaves",
    author: "Charles Dickens",
    language: "English",
    themes: ["Nature", "Grief"],
    edition: "The Poems and Verses of Charles Dickens, edited by F. G. Kitton (1903), pp. 10–11",
    editionYear: 1903,
    source: "https://www.gutenberg.org/cache/epub/35536/pg35536-images.html",
    sourceName: "Project Gutenberg",
    note: "George Edmunds’ Song from The Village Coquettes (1836), presented as text.",
    stanzas: [
      "Autumn leaves, autumn leaves, lie strewn around me here;\nAutumn leaves, autumn leaves, how sad, how cold, how drear!\nHow like the hopes of childhood’s day,\nThick clust’ring on the bough!\nHow like those hopes in their decay—\nHow faded are they now!\nAutumn leaves, autumn leaves, lie strewn around me here;\nAutumn leaves, autumn leaves, how sad, how cold, how drear!",
      "Wither’d leaves, wither’d leaves, that fly before the gale:\nWithered leaves, withered leaves, ye tell a mournful tale,\nOf love once true, and friends once kind,\nAnd happy moments fled:\nDispersed by every breath of wind,\nForgotten, changed, or dead!\nAutumn leaves, autumn leaves, lie strewn around me here!\nAutumn leaves, autumn leaves, how sad, how cold, how drear!",
    ],
  },
  {
    id: "keats-bright-star",
    engagementId: "e42b96de-a5b7-45cf-912c-a92760345a92",
    title: "Bright Star",
    author: "John Keats",
    language: "English",
    themes: ["Love", "Nature"],
    edition:
      "The Complete Poetical Works and Letters of John Keats (1899), p. 232, The Last Sonnet",
    editionYear: 1899,
    source:
      "https://en.wikisource.org/w/index.php?title=Page:The_complete_poetical_works_and_letters_of_John_Keats,_1899.djvu/268&oldid=13664810",
    sourceName: "Wikisource",
    note: "The Last Sonnet, commonly known by its opening words, Bright Star.",
    stanzas: [
      "Bright star, would I were steadfast as thou art!\nNot in lone splendour hung aloft the night,\nAnd watching, with eternal lids apart,\nLike Nature's patient sleepless Eremite,\nThe moving waters at their priestlike task\nOf pure ablution round earth's human shores\nOr gazing on the new soft fallen mask\nOf snow upon the mountains and the moors:\nNo—yet still steadfast, still unchangeable,\nPillow'd upon my fair love's ripening breast,\nTo feel for ever its soft fall and swell,\nAwake for ever in a sweet unrest,\nStill, still to hear her tender-taken breath,\nAnd so live ever—or else swoon to death.",
    ],
  },
  {
    id: "dickinson-hope",
    engagementId: "be262dda-c8c3-429d-a1da-76f5d1e2f628",
    title: "Hope",
    author: "Emily Dickinson",
    language: "English",
    themes: ["Hope", "Resilience"],
    edition:
      "Poems: Second Series, edited by Mabel Loomis Todd and T. W. Higginson (1891), Life, VI",
    editionYear: 1891,
    source: "https://www.gutenberg.org/cache/epub/2679/pg2679-images.html",
    sourceName: "Project Gutenberg",
    note: "Hope is the thing with feathers, in the early published edition; later editions use different punctuation.",
    stanzas: [
      "Hope is the thing with feathers\nThat perches in the soul,\nAnd sings the tune without the words,\nAnd never stops at all,",
      "And sweetest in the gale is heard;\nAnd sore must be the storm\nThat could abash the little bird\nThat kept so many warm.",
      "I 've heard it in the chillest land,\nAnd on the strangest sea;\nYet, never, in extremity,\nIt asked a crumb of me.",
    ],
  },
];

export function findClassics(query = "", author = "all") {
  const words = query.normalize("NFKC").toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return classicPoems.filter(
    (poem) =>
      (author === "all" || poem.author === author) &&
      words.every((word) =>
        [poem.title, poem.author, poem.note, ...poem.themes, ...poem.stanzas]
          .join(" ")
          .normalize("NFKC")
          .toLocaleLowerCase()
          .includes(word),
      ),
  );
}
