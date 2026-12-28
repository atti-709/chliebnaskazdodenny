import InfoPage from './InfoPage'
import qrDonate from '../assets/qr-donate.png'

function Contact() {
  return (
    <InfoPage title="Kontakt" path="/kontakt">
      <div id="podporte-nas" className="scroll-mt-20">
        <h2 className="text-xl font-display font-bold text-chnk-dark mb-4">Podporte nás</h2>
        <div className="space-y-4 text-chnk-dark font-body">
          <p>
            Naša nezisková organizácia je plne prevádzkovaná z dobrovoľných darov a príspevkov
            jednotlivcom, či organizácií. Môžete podporiť našu činnosť zaslaním finančného daru na
            účet:
          </p>
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <img
              src={qrDonate}
              alt="QR kód pre darovanie"
              className="w-[120px] h-[120px] rounded-xl border-2 border-chnk-dark"
            />
            <div className="leading-relaxed">
              <p>
                <span className="font-medium">IBAN:</span> SK15 5600 0000 0060 1444 0004
              </p>
              <p>
                <span className="font-medium">BIC:</span> KOMASK2X
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-chnk-dark/20 pt-6">
        <h2 className="text-xl font-display font-bold text-chnk-dark mb-4">Licencia obsahu</h2>
        <p className="text-chnk-dark font-body">
          &copy; Our Daily Bread Ministries, Grand Rapids, MI, USA
        </p>
      </div>

      <div className="border-t border-chnk-dark/20 pt-6">
        <h2 className="text-xl font-display font-bold text-chnk-dark mb-4">Slovenské vydanie</h2>
        <div className="space-y-2 text-chnk-dark font-body">
          <p className="font-medium">IN Network Slovakia, n.o.</p>
          <p>Sokolská 12, 984 01 Lučenec</p>
          <p>
            <span className="font-medium">Tel. / WhatsApp:</span>{' '}
            <a
              href="tel:+421907169875"
              className="text-chnk-dark underline hover:text-chnk-dark/70 smooth-transition"
            >
              +421 907 169 875
            </a>
          </p>
          <p>
            <span className="font-medium">E-mail:</span>{' '}
            <a
              href="mailto:innetwork.sk@gmail.com"
              className="text-chnk-dark underline hover:text-chnk-dark/70 smooth-transition"
            >
              innetwork.sk@gmail.com
            </a>
          </p>
          <p>
            <span className="font-medium">Web:</span>{' '}
            <a
              href="https://innetwork.sk/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-chnk-dark underline hover:text-chnk-dark/70 smooth-transition"
            >
              innetwork.sk
            </a>
          </p>
          <p>Publikáciu si môžete objednať písomne, telefonicky alebo emailom.</p>
        </div>
      </div>
    </InfoPage>
  )
}

export default Contact
