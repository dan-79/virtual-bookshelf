/**
 * Fills the LOCAL stand-in store with sample books so the shelf has something to show
 * during development. These are not the real library, and this never touches Supabase.
 * Covers are looked up online (Open Library, Google Books), so this needs a connection.
 * Usage: npm run seed:samples
 */
import { proposeBook } from "../lib/importer";
import { getStore } from "../lib/store";
import type { BookInput, Format } from "../lib/types";

// [title, author, pages, published, topic, formats(p/k/a), yearRead(0 = to read), loved, summary]
const RAW: [string, string, number, number, string, string, number, number, string][] = [
  ["Sapiens", "Yuval Noah Harari", 443, 2011, "History", "pa", 2016, 1, "A sweep through 70,000 years of human history."],
  ["The Creative Act", "Rick Rubin", 432, 2023, "Arts", "p", 2023, 1, "A producer's meditations on making things."],
  ["Shoe Dog", "Phil Knight", 386, 2016, "Business", "ak", 2017, 1, "The founder of Nike on the messy early years."],
  ["Dune", "Frank Herbert", 612, 1965, "Fiction", "p", 2014, 1, "Politics, religion and ecology on a desert planet."],
  ["The Rest Is Noise", "Alex Ross", 624, 2007, "Arts", "p", 2019, 0, "The twentieth century heard through its music."],
  ["How Music Works", "David Byrne", 345, 2012, "Arts", "p", 2015, 1, "How venue, technology and money shape songs."],
  ["Thinking, Fast and Slow", "Daniel Kahneman", 499, 2011, "Science", "p", 2013, 0, "Two systems of thought and where they fail us."],
  ["The Three-Body Problem", "Liu Cixin", 400, 2008, "Fiction", "k", 2020, 0, "First contact, starting in Cultural Revolution China."],
  ["Zero to One", "Peter Thiel", 195, 2014, "Business", "p", 2015, 0, "Notes on building companies that create new things."],
  ["The Hard Thing About Hard Things", "Ben Horowitz", 304, 2014, "Business", "a", 2018, 0, "Running a company when there are no easy answers."],
  ["Project Hail Mary", "Andy Weir", 476, 2021, "Fiction", "a", 2022, 1, "A lone astronaut wakes up with a mission to save Earth."],
  ["Born a Crime", "Trevor Noah", 304, 2016, "Memoir", "a", 2019, 0, "Growing up mixed-race under apartheid."],
  ["Educated", "Tara Westover", 334, 2018, "Memoir", "k", 2020, 0, "From a survivalist childhood to a Cambridge doctorate."],
  ["The Song Machine", "John Seabrook", 338, 2015, "Arts", "p", 2016, 0, "Inside the factory that writes modern pop hits."],
  ["Just Kids", "Patti Smith", 304, 2010, "Memoir", "p", 2021, 1, "Two young artists in late-sixties New York."],
  ["The Innovators", "Walter Isaacson", 542, 2014, "History", "pa", 2017, 0, "The people who built the computer and the internet."],
  ["A Gentleman in Moscow", "Amor Towles", 462, 2016, "Fiction", "p", 2021, 1, "A count spends decades confined to a grand hotel."],
  ["The Pillars of the Earth", "Ken Follett", 973, 1989, "Fiction", "p", 2012, 0, "Building a cathedral in twelfth-century England."],
  ["Atomic Habits", "James Clear", 320, 2018, "Business", "pk", 2019, 0, "Small changes that compound into big results."],
  ["The Gene", "Siddhartha Mukherjee", 592, 2016, "Science", "k", 2022, 0, "The history and future of heredity."],
  ["Cosmos", "Carl Sagan", 365, 1980, "Science", "p", 2013, 0, "A tour of the universe and our place in it."],
  ["Guns, Germs, and Steel", "Jared Diamond", 480, 1997, "History", "p", 2014, 0, "Why some societies came to dominate others."],
  ["The Wright Brothers", "David McCullough", 320, 2015, "History", "a", 2018, 0, "Two bicycle makers from Ohio learn to fly."],
  ["Neuromancer", "William Gibson", 271, 1984, "Fiction", "p", 2015, 0, "The novel that gave cyberspace its name."],
  ["The Remains of the Day", "Kazuo Ishiguro", 258, 1989, "Fiction", "p", 2023, 0, "An English butler looks back on a life of service."],
  ["Bird by Bird", "Anne Lamott", 237, 1994, "Arts", "p", 2024, 0, "Advice on writing and on getting through it."],
  ["Chronicles: Volume One", "Bob Dylan", 293, 2004, "Memoir", "p", 2016, 0, "Dylan on his early years, in his own voice."],
  ["Creativity, Inc.", "Ed Catmull", 368, 2014, "Business", "pa", 2017, 1, "How Pixar protects new ideas from itself."],
  ["The Martian", "Andy Weir", 369, 2011, "Fiction", "k", 2015, 0, "A stranded astronaut farms potatoes on Mars."],
  ["Endurance", "Alfred Lansing", 282, 1959, "History", "a", 2024, 1, "Shackleton's crew survives the Antarctic ice."],
  ["The Overstory", "Richard Powers", 502, 2018, "Fiction", "p", 2025, 0, "Nine lives bound together by trees."],
  ["This Is Your Brain on Music", "Daniel Levitin", 322, 2006, "Science", "p", 2014, 0, "What happens in the brain when we listen."],
  ["East of Eden", "John Steinbeck", 601, 1952, "Fiction", "p", 2025, 0, "Two families in California's Salinas Valley."],
  ["Open", "Andre Agassi", 388, 2009, "Memoir", "a", 2026, 0, "A tennis champion who hated tennis."],
  ["The Power Broker", "Robert Caro", 1336, 1974, "History", "p", 0, 0, "How Robert Moses reshaped New York."],
  ["Middlemarch", "George Eliot", 880, 1871, "Fiction", "p", 0, 0, "Provincial life and thwarted ambition in the 1830s."],
  ["Gödel, Escher, Bach", "Douglas Hofstadter", 777, 1979, "Science", "p", 0, 0, "Loops, logic and how minds might arise."],
  ["The Brothers Karamazov", "Fyodor Dostoevsky", 796, 1880, "Fiction", "p", 0, 0, "Three brothers, a murder and the question of faith."],
  ["Children of Time", "Adrian Tchaikovsky", 600, 2015, "Fiction", "k", 0, 0, "Humanity's last ship meets an evolved spider world."],
  ["The Making of the Atomic Bomb", "Richard Rhodes", 886, 1986, "History", "p", 0, 0, "The physics and politics behind the bomb."],
  ["Titan", "Ron Chernow", 774, 1998, "History", "p", 0, 0, "The life of John D. Rockefeller."],
  ["Team of Rivals", "Doris Kearns Goodwin", 916, 2005, "History", "a", 0, 0, "Lincoln and the cabinet of opponents he assembled."],
];
const FMT: Record<string, Format> = { p: "print", k: "kindle", a: "audiobook" };

const TOPIC: Record<string, string> = { History: "History & Politics", Arts: "Music & Film", Business: "Business & Finance", Fiction: "Contemporary Fiction", Science: "Science & Nature", Memoir: "Memoir & Biography" };

async function main() {
  const store = getStore();
  if (store.kind !== "local") throw new Error("Refusing to seed samples: Supabase is configured, and samples are for the local stand-in only.");
  if ((await store.listBooks()).length) throw new Error("The local store already has books. Delete .data/ first if you want to reseed.");
  for (const [i, r] of RAW.entries()) {
    // Look the cover up the same way a real import does; a book whose lookup fails still goes on, without a cover.
    let cover: Partial<BookInput> = {};
    try {
      const p = await proposeBook(store, r[0], r[1]);
      if (p.cover_path) cover = { cover_path: p.cover_path, cover_aspect: p.cover_aspect, spine_color: p.spine_color };
    } catch { /* offline, or the catalogue did not answer */ }
    await store.insertBook({ title: r[0], author: r[1], pages: r[2], year_published: r[3], topic: TOPIC[r[4]] ?? r[4], formats: [...r[5]].map((k) => FMT[k]), status: r[6] ? "read" : "to_read", year_read: r[6] || null, loved: !!r[7], summary: r[8], ...cover });
    console.log(`${i + 1}/${RAW.length} ${r[0]}${cover.cover_path ? "" : " (no cover found)"}`);
  }
  console.log(`Seeded ${RAW.length} sample books into .data/ (local stand-in only).`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
