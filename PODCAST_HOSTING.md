# Podcast hosting

The podcast is hosted by this project. There is no podcast platform in between:

| Part       | Where                                                                         |
| ---------- | ----------------------------------------------------------------------------- |
| RSS feed   | `https://www.chliebnaskazdodenny.sk/podcast/feed.xml` (`api/podcast-feed.js`) |
| Episodes   | `data/podcast/episodes.json` (written by the scripts, committed)              |
| Settings   | `data/podcast/show.json`                                                      |
| MP3 files  | Cloudflare R2, at `audioBaseUrl`; a local copy is in `podcast-audio/`         |
| DNS        | Cloudflare (the domain itself and its e-mail are at Websupport)               |
| Web player | `src/components/AudioPlayer.jsx`                                              |

Episodes are uploaded in advance. Each one appears in the feed and on the website at 04:00
Prague time on its day, without a cron job or a deploy. The feed does not need Notion or the
storage API, so it stays up when they are down.

> **Never change a `guid` in `episodes.json`.** Podcast apps use it to recognise an episode; a
> new GUID shows it to every subscriber as a new episode.

## Adding episodes

1. Put the recordings on the shared drive, in either place:
   - `EPIZÓDY/<YYYY>/<YYYYMMDD_slug>/FINAL/`
   - `Chlebik FINAL/<YY_MM_DD_Title>.wav`
2. Check that every day has a title in Notion.
3. Run:

   ```bash
   npm run podcast:build -- --year 2027 --dry-run   # what would be built
   npm run podcast:build -- --year 2027             # MP3s + manifest
   npm run podcast:upload                           # MP3s to the storage
   npm run podcast:check -- --audio                 # everything is online?
   ```

4. Commit `data/podcast/episodes.json` and deploy. **Upload before you deploy**, otherwise the
   feed would point to missing files.

`podcast:build` gives every episode the same loudness (about -16 LUFS), so listeners don't have
to adjust the volume from day to day. It warns if a recording could not be levelled.

All commands can be repeated safely: they skip what is already done. Nothing is ever deleted
from the storage. `podcast:check` also shows until which day episodes are recorded.

### Corrections

- **Wrong title:** fix it in Notion, run `podcast:build` for that year, commit and deploy.
- **New recording:** replace the file on the shared drive, then run all steps above. The episode
  gets a new audio URL but keeps its GUID. Remove the old file: if there are several, a WAV wins
  over an M4A or MP3.
- **New recording for a 2026 episode:** these came from RSS.com, so name the days explicitly:
  `npm run podcast:build -- --year 2026 --from 2026-07-01 --to 2026-07-31`.
- **Convert unchanged recordings again**, for example after changing the encoding: add `--force`.

## One-time setup

### 1. Storage and DNS

The audio is in **Cloudflare R2** and is served from `https://audio.chliebnaskazdodenny.sk`. The
podcast has its own Cloudflare account. R2 is free up to 10 GB; 477 episodes take 1.6 GB.

**DNS records are managed in Cloudflare.** Changing them at Websupport has no effect.

> **Keep every DNS record on "DNS only", except `audio`.** Cloudflare's proxy would break e-mail
> apps (`imap`, `smtp`, `pop3`, `mail`) and does not belong in front of Vercel. When records are
> imported, Cloudflare turns the proxy on by itself. The `audio` record belongs to the R2 bucket
> and is managed in the bucket's settings.

To upload from another computer, create an R2 API token with **Object Read & Write** for the
podcast bucket only, and add to `.env.local`:

```bash
PODCAST_STORAGE=s3
S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
S3_BUCKET=chliebnaskazdodenny
S3_ACCESS_KEY_ID=<key>
S3_SECRET_ACCESS_KEY=<secret>
```

The credentials are only needed on the computer that uploads. Do not add them to Vercel.

#### Setting it up again

1. Add the domain to Cloudflare (Free plan) and import the DNS records from the export of the old
   provider. Set all of them to **DNS only** and compare the answers of both providers with `dig`.
2. Turn off DNSSEC at the registrar. Wait until `dig DS chliebnaskazdodenny.sk` is empty, and
   then at least as long as the record's TTL. Changing the nameservers earlier can make the domain
   unreachable.
3. Change the nameservers at the registrar and wait until Cloudflare shows the domain as active.
4. Create the R2 bucket (Standard storage) and run `npm run podcast:upload`.
5. Try the bucket with a temporary **custom domain** first. A new one returns errors 401, 403 and
   522 for a minute or two.
6. Delete the old `audio` DNS record. While it exists, Cloudflare refuses the custom domain (error
   409). Then connect `audio.chliebnaskazdodenny.sk` right away and remove the temporary domain.

#### Other storage

Any storage with a public HTTPS address, byte ranges and an upload API works. Because the episode
links use our own address, the files can move without changing the feed. There are drivers for
S3-compatible storage and for **Bunny**, which costs about $1 a month and only needs a `CNAME`
record for `audio`:

1. Create a storage zone (HTTP API) and connect a pull zone to it, with **Optimize for large
   object delivery** turned on. Without it, seeking fails for files that are not cached yet.
2. Add the hostname to the pull zone, create the DNS record, then turn on SSL and **Force SSL**.
3. Set `PODCAST_STORAGE=bunny`, `BUNNY_STORAGE_ZONE` and `BUNNY_STORAGE_PASSWORD` in `.env.local`.
   The password is on the storage zone's **Access** tab; it is not the account API key. Regions
   other than the default one also need `BUNNY_STORAGE_ENDPOINT`.

### 2. Turn it on

1. `npm run podcast:upload`
2. Set `audioBaseUrl` in `data/podcast/show.json` to `https://audio.chliebnaskazdodenny.sk`.
3. `npm run podcast:check -- --audio`
4. Commit, merge and deploy.

While `audioBaseUrl` is `null`, the feed returns an error and the website keeps using the
embedded player. After step 4 the website plays our own files, and falls back to the embedded
player on days that have no episode in the manifest.

## Moving subscribers from RSS.com

RSS.com publishes the last episode it has on **31 December 2026 at 04:00**. The first one that
exists only here is **1 January 2027 at 04:00**. The switch belongs between the two.

Now, not on 31 December:

- [x] In RSS.com, choose a plan that keeps the podcast active and turn off **Copy Protection**.
      Free is enough for the redirect. Without a plan the redirect is not available, and
      nothing guarantees that the episodes until 31 December are released.
- [x] Finish the one-time setup above.

On 31 December, after 04:00:

1. Copy the last episodes with their GUIDs. Until this is done, the check reports 24 to 31
   December as missing. Afterwards it must report no problems and 365 old episodes:

   ```bash
   npm run podcast:import
   npm run podcast:upload
   npm run podcast:check -- --old-feed --audio
   ```

2. Commit `data/podcast/episodes.json`, deploy, then compare the live feed:

   ```bash
   npm run podcast:check -- --live-feed
   ```

3. In RSS.com, set the redirect to `https://www.chliebnaskazdodenny.sk/podcast/feed.xml`.
4. Check that it answers with `301` and the new address:

   ```bash
   curl -sI https://media.rss.com/chlieb-nas-kazdodenny/feed.xml
   ```

5. Add the feed to `<head>` in `index.html`:

   ```html
   <link
     rel="alternate"
     type="application/rss+xml"
     title="Chlieb náš každodenný"
     href="/podcast/feed.xml"
   />
   ```

Afterwards:

- On 1 January, check that the new episode appears in Spotify, Apple Podcasts and Pocket Casts.
- If an app does not follow the redirect, change the feed address in its dashboard
  (Apple Podcasts Connect, Spotify for Creators).
- Keep the RSS.com account active for at least 90 days, so that every app sees the redirect.

**If the switch is late:** upload the first January episodes to RSS.com by hand. Then run
`podcast:import` before switching; it takes over the GUIDs RSS.com gave them.

## Good to know

- `podcast:locked` is `yes` in the feed, which tells other platforms not to import the podcast.
  Change it in `api/_podcast.js` before moving to another host.
- Download statistics: set `enclosurePrefix` in `show.json` to `https://op3.dev/e/` to count
  downloads with [OP3](https://op3.dev). Its statistics are public.
- To try the player with local files:
  `PODCAST_AUDIO_BASE_URL=http://localhost:5173/podcast-audio npm run dev`
- `npm test` covers the feed, the manifest rules, the importer and the storage drivers.
