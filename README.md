# Virtual Bookshelf

Every book you own, print, Kindle and audiobook, floating in one place. Each book is a 3D object
with a spine drawn in its own cover's colours; click one for its cover, a summary and the formats
you own it in. Books get in from photos of your shelves, your Kindle and Audible libraries and
your Amazon order export, and nothing appears until you confirm it.

The original: https://books.dandemole.com. How it was built: https://projects.dandemole.com/bookshelf/

## Build yours with Claude

You need [Claude Code](https://claude.com/claude-code), Node 22+, and about an hour. Paste this
into Claude Code in an empty folder:

> Clone https://github.com/dan-79/virtual-bookshelf and follow the CLAUDE.md in it to build my own
> bookshelf. Start with the sample shelf running on my machine, then walk me through the rest.

Claude runs the sample shelf first (no accounts needed), then sets up the real thing with you.

## What it costs

| Piece | Needed for | Cost |
|---|---|---|
| Supabase | Storing your books and covers | Free tier is enough |
| Netlify | Hosting, and the nightly photo check | Free tier is enough |
| Anthropic API key | Reading titles off shelf photos | Pay as you go, billed per photo read |
| Google Books API key | A second source for covers (optional) | Free |

## Run it by hand

```bash
npm install
npm run seed:samples   # 42 sample books into a local stand-in store
npm run dev            # http://localhost:3210
```

Settings live in `.env.local` (copy `.env.example`). With no Supabase settings the app uses a
stand-in store in `.data/`, so it runs with no accounts at all. `CLAUDE.md` has the full setup.

## Pieces

| Where | What |
|---|---|
| `/` | The shelf. Arrange by author, year or topic; search and filter; Adult and Kids shelves. |
| `/admin` | Private. Review queue, add a book, upload shelf photos, import exports, edit the library. |
| `supabase/schema.sql` | Tables, row-level security and storage buckets. Run once in the Supabase SQL editor. |
| `lib/vision.ts` | Claude reads titles and authors from a photo. |
| `lib/lookup.ts` | Open Library and Google Books lookup, cover choice, spine colour from the cover's edge. |
| `lib/importer.ts` | Photo to books to de-duplicate to review queue. |
| `lib/icloud.ts` | Reads an iCloud shared album anonymously. Unofficial: it fails with a clear error if Apple changes it. |
| `netlify/functions/` | The nightly album check and the background jobs that read photos. |

MIT licence. Not affiliated with Amazon, Apple or Audible.
