import InfoPage from './InfoPage'

const EMAIL = 'innetwork.sk@gmail.com'

/**
 * Privacy notice
 *
 * Names every service that gets data of visitors or listeners. Change it together with:
 * - hosting or statistics of the website (Vercel, see main.jsx)
 * - audio storage or download statistics (Cloudflare and OP3, see data/podcast/show.json)
 * - anything new that the browser loads from another server, e.g. fonts, embedded players, videos
 * - cookies or other data stored in the browser (there are none now)
 */
function Privacy() {
  return (
    <InfoPage title="Ochrana súkromia" path="/ochrana-sukromia">
      <p className="text-chnk-dark font-body leading-relaxed">
        Na tomto webe sa nemusíte registrovať, nepoužívame cookies a nezobrazujeme reklamu. Niektoré
        údaje sa však pri návšteve webu a počúvaní podcastu spracúvajú automaticky. Tu sa dočítate,
        ktoré to sú, na čo slúžia a kto ich dostane.
      </p>

      <Section title="Kto za údaje zodpovedá">
        <p>
          Prevádzkovateľom je IN Network Slovakia, n.o., Sokolská 12, 984 01 Lučenec, e-mail{' '}
          <TextLink href={`mailto:${EMAIL}`}>{EMAIL}</TextLink>.
        </p>
      </Section>

      <Section title="Návšteva webu">
        <p>
          Web beží na serveroch spoločnosti{' '}
          <TextLink href="https://vercel.com/legal/privacy-notice">Vercel</TextLink>. Pri každom
          načítaní stránky dostanú vašu IP adresu a základné informácie o prehliadači. Bez IP adresy
          by vám stránku nevedeli poslať.
        </p>
        <p>
          Nástrojmi Vercel Web Analytics a Speed Insights meriame návštevnosť a rýchlosť webu.
          Zaznamenávajú, ktorú stránku ste si otvorili a kedy, odkiaľ ste na ňu prišli (napríklad z
          Facebooku), približnú polohu (krajinu, región a mesto), typ zariadenia, operačný systém,
          prehliadač a rýchlosť pripojenia a načítania. IP adresu do štatistík neukladajú.
          Návštevníkov odlišujú len kódom, ktorý platí najviac 24 hodín, a my vidíme iba súhrnné
          čísla.
        </p>
      </Section>

      <Section title="Počúvanie podcastu">
        <p>
          Nahrávky sú uložené u spoločnosti{' '}
          <TextLink href="https://www.cloudflare.com/privacypolicy/">Cloudflare</TextLink>. Jej
          servery pri prehrávaní alebo sťahovaní dostanú vašu IP adresu, aby vám nahrávku mohli
          poslať.
        </p>
        <p>
          Počúvanie počíta služba <TextLink href="https://op3.dev/privacy">OP3</TextLink> (Open
          Podcast Prefix Project). Vo väčšine podcastových aplikácií cez ňu prechádza každé
          stiahnutie epizódy, na webe jej náš prehrávač oznámi, že ste nahrávku spustili. OP3 pri
          tom dostane vašu IP adresu a ukladá ju len v zašifrovanej podobe. Okrem nej zaznamená čas,
          epizódu, aplikáciu alebo prehliadač, približnú polohu (krajinu a región) a poskytovateľa
          internetového pripojenia.
        </p>
        <p>
          OP3 záznamy o počúvaní zverejňuje. IP adresu v nich nahrádza kód, z ktorého sa nedá zistiť
          a ktorý sa každý mesiac mení.
        </p>
        <p>
          Ak počúvate v aplikácii, napríklad v Spotify alebo Apple Podcasts, vaše údaje spracúva aj
          jej prevádzkovateľ podľa vlastných pravidiel.
        </p>
      </Section>

      <Section title="Správy a telefonáty">
        <p>
          Keď nám napíšete alebo zavoláte, vaše údaje použijeme len na to, aby sme vám odpovedali a
          vybavili, o čo nás žiadate. Necháme si ich len tak dlho, ako je to potrebné. E-maily
          prijímame cez Gmail od spoločnosti Google, písať nám môžete aj cez WhatsApp od spoločnosti
          Meta.
        </p>
      </Section>

      <Section title="Na akom základe údaje spracúvame">
        <p>
          Právnym základom je náš oprávnený záujem podľa článku 6 ods. 1 písm. f) GDPR. Potrebujeme,
          aby web a podcast spoľahlivo fungovali, chceme vedieť, koľko ľudí ich číta a počúva, a
          potrebujeme odpovedať na správy.
        </p>
      </Section>

      <Section title="Kde sú údaje uložené a ako dlho">
        <p>
          Vercel a Cloudflare sú americké spoločnosti. Obe sú zapojené do rámca ochrany osobných
          údajov EÚ – USA (Data Privacy Framework), ktorý podľa Európskej komisie zaručuje primeranú
          ochranu. OP3 je nezávislý projekt a údaje má uložené u spoločnosti Cloudflare.
        </p>
        <p>
          Štatistiky návštevnosti vidíme najviac mesiac dozadu, Vercel ich môže uchovávať aj dlhšie.
          OP3 vo svojich pravidlách neuvádza, ako dlho si záznamy o počúvaní necháva. Záznamy
          svojich serverov si Vercel a Cloudflare nechávajú podľa vlastných pravidiel.
        </p>
      </Section>

      <Section title="Vaše práva">
        <p>
          Môžete sa nás opýtať, aké údaje o vás máme, a žiadať ich opravu, vymazanie alebo
          obmedzenie spracúvania. Stačí nám napísať na{' '}
          <TextLink href={`mailto:${EMAIL}`}>{EMAIL}</TextLink>. V štatistikách však konkrétneho
          človeka nájsť nevieme.
        </p>
        <p className="font-bold">
          Proti spracúvaniu na základe oprávneného záujmu môžete kedykoľvek namietať.
        </p>
        <p>
          Ak si myslíte, že s vašimi údajmi nezaobchádzame správne, môžete podať sťažnosť na{' '}
          <TextLink href="https://dataprotection.gov.sk/">
            Úrad na ochranu osobných údajov Slovenskej republiky
          </TextLink>
          .
        </p>
      </Section>

      <p className="border-t border-chnk-dark/20 pt-6 text-sm text-chnk-dark/70 font-body">
        Naposledy upravené 28. decembra 2026
      </p>
    </InfoPage>
  )
}

function Section({ title, children }) {
  return (
    <section className="border-t border-chnk-dark/20 pt-6 space-y-4 text-chnk-dark font-body leading-relaxed">
      <h2 className="text-xl font-display font-bold">{title}</h2>
      {children}
    </section>
  )
}

function TextLink({ href, children }) {
  const isWebsite = href.startsWith('https:')
  return (
    <a
      href={href}
      {...(isWebsite && { target: '_blank', rel: 'noopener noreferrer' })}
      className="underline hover:text-chnk-dark/70 smooth-transition"
    >
      {children}
    </a>
  )
}

export default Privacy
