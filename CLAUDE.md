# Setting up a Virtual Bookshelf (instructions for Claude)

You are helping someone build their own copy of this bookshelf. They may not be a developer.
Work in the stages below, in order, and stop at the end of each stage to show them the result
before going on. Stage 1 needs no accounts; do it first so they see a shelf within minutes.

Rules for the whole setup:

- The person creates accounts, signs in, and pastes keys and passwords themselves. Never ask them
  to paste a secret into the chat; have them put it straight into `.env.local` or the host's
  settings page, and never print the contents of `.env.local`.
- Never commit `.env.local`, `.data/` or anything holding a key.
- Nothing goes on the public shelf without the owner confirming it in `/admin`. Do not approve
  queue entries for them unless they ask.
- This repo uses a recent Next.js; read `AGENTS.md` before changing app code.

## Stage 1: the sample shelf, locally

```bash
npm install
cp .env.example .env.local
npm run seed:samples
npm run dev
```

Open http://localhost:3210. With Supabase unset, the app uses a stand-in store in `.data/`.
`seed:samples` looks covers up online and takes a couple of minutes. Ask what the shelf should be
called and set `NEXT_PUBLIC_SHELF_NAME` (and optionally `NEXT_PUBLIC_OWNER_NAME`) in `.env.local`.

## Stage 2: their own repository

They need their own copy to deploy from. If this folder is a plain clone, make a private repo on
their GitHub account and point `origin` at it (`gh repo create <name> --private --source . --push`).
Ask before creating it.

## Stage 3: the database (Supabase)

1. They create a free project at supabase.com.
2. They open the SQL editor and run all of `supabase/schema.sql` once.
3. They copy the project URL and the service-role key (Project Settings > API) into
   `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`.
4. They choose a long `ADMIN_PASSWORD`; you can generate `SESSION_SECRET` and `IMPORT_SECRET`
   with `openssl rand -hex 32` and write them to `.env.local` without displaying them.
5. Restart `npm run dev`. The shelf is now empty (the samples live only in the stand-in store).
   Sign in at `/admin` and add one book by hand to confirm the database works.

The service-role key is a full-access key. It stays on the server; it must never be given a
`NEXT_PUBLIC_` name or sent to the browser.

## Stage 4: books in

All routes end in the review queue on `/admin`. Suggest starting with one shelf photo.

| Source | How |
|---|---|
| Shelf photos | `/admin` > upload a photo. Needs `ANTHROPIC_API_KEY` (console.anthropic.com); tell them it is billed per use. Straight-on, well-lit photos of 20 to 40 spines read best. |
| iCloud shared album | Optional. They make a shared album with a public link; the last part of the link is `ICLOUD_ALBUM_TOKEN`. `npm run import:album` reads new photos; on Netlify it runs nightly. |
| Amazon, Kindle, Audible export | They request their data from Amazon ("Request your data"), which takes days. `/admin` > "Kindle & Audible" reads the zip or CSVs; `scripts/import-export.mts` does the same for large files. |
| Kindle or Audible, today | If you have a browser tool and they sign in themselves, read the titles and authors from their library pages (amazon.com/hz/mycd/digital-console/contentlist/booksAll and audible.com/library), write `[{ "source": "kindle" or "audible", "asin", "title", "author", "year" }]` to a JSON file, and run `npx tsx --env-file=.env.local scripts/import-list.mts rows.json`. Leave out free samples. Never sign in for them. |
| One at a time | `/admin` > add a book by title and author. |

After an import, `npx tsx --env-file=.env.local scripts/retopic.mts` re-sorts books into the 20
topics in `lib/types.ts` (uses the Anthropic key). Books in "Children's & Young Adult" form the
Kids shelf; everything else is the Adult shelf.

## Stage 5: live on the web (Netlify)

1. They create a free Netlify account and add a new project from their GitHub repo. The build
   settings come from `netlify.toml`.
2. They enter every value from `.env.local` under Project configuration > Environment variables.
3. Deploy, open the site, sign in at `/admin`.
4. Netlify builds on Linux, so the image library needs no extra step. Deploying from a Mac with
   the Netlify CLI instead does: the Linux build of `sharp` has to be added first.

The nightly album check (`netlify/functions/album-nightly.mts`, 09:00 UTC) and the background
photo reader need `IMPORT_SECRET` set on Netlify.

## Known rough edges

- Catalogue lookups sometimes return the wrong edition, a wrong year or no cover. `/admin` lets
  the owner fix any field and search for another cover.
- A short title with no author can match the wrong book; those entries arrive less certain.
- The iCloud album route is unofficial and may break; uploading on `/admin` always works.
- Check with `npm run typecheck` and `npm run build` after any code change.
