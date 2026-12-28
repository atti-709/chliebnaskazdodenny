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

**DNSSEC** protects the domain against forged DNS answers. It was turned on in Cloudflare on
28 December 2026 (**DNS → Settings**). The .sk registry reads the key from Cloudflare and adds the
DS record by itself after three days, so nothing has to be entered at Websupport. The protection
works once `dig +short DS chliebnaskazdodenny.sk` returns a record.

**E-mail:** nobody sends e-mail from this domain, and the SPF and DMARC records (`_dmarc`) ask other
mail servers to refuse messages that pretend to come from it. Before somebody uses a mailbox at this
domain, turn on DKIM at Websupport and send test messages, otherwise some of them will be refused.

To upload from another computer, create an R2 API token with **Object Read & Write** for the
podcast bucket only, and add to `.env.local`:

```bash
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
   unreachable. Then turn DNSSEC off at the old DNS provider too: while that provider publishes its
   key, the .sk registry adds the DS record again after three days.
3. Change the nameservers at the registrar and wait until Cloudflare shows the domain as active.
4. Create the R2 bucket (Standard storage) and run `npm run podcast:upload`.
5. Try the bucket with a temporary **custom domain** first. A new one returns errors 401, 403 and
   522 for a minute or two.
6. Delete the old `audio` DNS record. While it exists, Cloudflare refuses the custom domain (error
   409). Then connect `audio.chliebnaskazdodenny.sk` right away and remove the temporary domain.
7. When the website, the feed and e-mail work, turn DNSSEC on in Cloudflare (**DNS → Settings**).

#### Other storage

Any S3-compatible storage with a public HTTPS address and byte ranges works. Change the `S3_*`
settings in `.env.local`, and add `S3_REGION` if the storage needs one. Because the episode links
use our own address, the files can move without changing the feed.

### 2. Turn it on

1. `npm run podcast:upload`
2. Set `audioBaseUrl` in `data/podcast/show.json` to `https://audio.chliebnaskazdodenny.sk`.
3. `npm run podcast:check -- --audio`
4. Commit, merge and deploy.

While `audioBaseUrl` is `null`, the feed returns an error and the website keeps using the
embedded player. After step 4 the website plays our own files, and falls back to the embedded
player on days that have no episode in the manifest.

## The move from RSS.com

The podcast moved on **28 December 2026**. The old feed address on RSS.com now answers with `301`
and the address of our feed, so podcast apps take their subscribers along. Every episode that
RSS.com had published kept its GUID.

- **Keep the RSS.com account until the end of March 2027**, so that every app sees the redirect.
  The Free plan is enough; without a plan the redirect stops working.
- Check the redirect:

  ```bash
  curl -sI https://media.rss.com/chlieb-nas-kazdodenny/feed.xml
  ```

- `https://itunes.apple.com/lookup?id=1865524479` shows which feed address Apple uses.
- If an app does not follow the redirect, change the feed address in its dashboard
  (Apple Podcasts Connect, Spotify for Creators).
- To undo it, press **Cancel my redirect** in the podcast's settings on RSS.com. It only has the
  episodes until 31 December 2026, so upload the newer ones there first.
- `podcast:import` and `podcast:check -- --old-feed` read the old address, so they now reach our
  own feed. They are not needed any more.

## Good to know

- `podcast:locked` is `yes` in the feed, which tells other platforms not to import the podcast.
  Change it in `api/_podcast.js` before moving to another host.
- Download statistics come from [OP3](https://op3.dev). The numbers are public, at
  `https://op3.dev/show/5f923c46-2bdc-58eb-a65c-9ce6769532ec`.
  - Podcast apps get the audio through OP3, which counts the download and redirects to our storage.
  - The website's player gets the audio straight from our storage and only tells OP3 when an episode
    starts playing, so it does not depend on OP3.
  - If OP3 causes trouble, set `enclosurePrefix` in `show.json` to `null` and deploy. This turns off
    both.
- The privacy notice of the website (`src/components/Privacy.jsx`) names the services that get data
  about visitors and listeners. Update it when they change, and before a day uses the embedded
  player again: that one sends data to its own platform.
- To try the player with local files:
  `PODCAST_AUDIO_BASE_URL=http://localhost:5173/podcast-audio npm run dev`
- `npm test` covers the feed, the manifest rules, the importer and the upload.
