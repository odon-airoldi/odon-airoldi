import { Link, useLocation } from "react-router-dom"
import { useState, useEffect, useRef } from "react"
import { gsap } from "gsap"
import { useGSAP } from "@gsap/react"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { ScrollToPlugin } from "gsap/ScrollToPlugin"
import { useAppContext } from "../contexts/AppContext"

gsap.registerPlugin(useGSAP, ScrollTrigger, ScrollToPlugin)

export default function AppHeader() {

    const { pathname } = useLocation();

    // posizioni iniziali e sticky sono tutte in CSS (variabili --geo-* in App.css):
    // qui solo lo schiacciamento delle geometrie e il testo della voce About me
    const geoRef = useRef(null)
    const navRef = useRef(null)

    // spazio occupato in cima da geometrie e menu ancorati. Il blocco geometrie
    // resta alto come da aperte anche quando i box si schiacciano
    const stuckHeight = () => geoRef.current.offsetHeight + (navRef.current?.offsetHeight ?? 0)

    // schiacciamento legato allo scroll (scrub): --squash va da 0 (aperte) a 1
    // (box alti la metà). Parte quando il menu, in fondo al primo schermo, tocca le
    // geometrie, cioè dopo aver scrollato altezza schermo - geometrie - menu, e dura
    // quanto l'altezza delle geometrie: il menu le segue restando agganciato sotto
    // disattivato: niente schiacciamento allo scroll, --squash resta 0 (App.css)
    // useGSAP(() => {
    //     const start = () => window.innerHeight - stuckHeight()
    //     gsap.to(document.documentElement, {
    //         "--squash": 1,
    //         ease: "none",
    //         scrollTrigger: {
    //             start,
    //             end: () => start() + geoRef.current.offsetHeight,
    //             scrub: true,
    //             invalidateOnRefresh: true,
    //         },
    //     })
    // })

    // ingresso delle geometrie: il markup è la forma finale. Prima si portano i pezzi
    // nella posizione di partenza (gsap.set, subito, senza scatti), poi la timeline li
    // riporta lì uno dopo l'altro. Spostamenti su top, in % del box: 25% = una riga
    useGSAP(() => {
        // blocco 1: la parte sinistra parte una riga più in basso, allineata alla destra (un rettangolo)
        gsap.set(".geo-1-left", { top: "+=25%" })
        // blocco 2: i due pezzi centrali partono una riga più in basso (disattivato: logo senza animazione)
        // gsap.set(".geo-2-center", { top: "+=25%" })
        // blocco 3: i due pezzi centrali partono sulla riga degli altri orizzontali
        gsap.set(".geo-3-center", { top: "25%" })

        const tl = gsap.timeline({ delay: .2, defaults: { duration: .6, ease: "power3.inOut" } })
        tl.to(".geo-1-left", { top: "-=25%" })
        // tl.to(".geo-2-center", { top: "-=25%" }, "-=.4")
        // quello in alto sale (0%), quello in basso scende (50%)
        tl.to(".geo-3-center", { top: (i) => (i === 0 ? "0%" : "50%") }, "-=.4")
    }, { scope: geoRef })

    // true quando il testo di presentazione (#about) entra nello schermo dal basso,
    // e resta true anche quando si scrolla oltre
    const [aboutReached, setAboutReached] = useState(false)

    useEffect(() => {
        const check = () => {
            const about = document.getElementById("about")
            setAboutReached(!!about && about.getBoundingClientRect().top < window.innerHeight)
        }
        check()
        window.addEventListener("scroll", check)
        return () => window.removeEventListener("scroll", check)
    }, [])

    // ora corrente (ore:minuti:secondi), aggiornata ogni secondo
    const formatTime = () => new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    const [time, setTime] = useState(formatTime)

    useEffect(() => {
        const interval = setInterval(() => setTime(formatTime()), 1000)
        return () => clearInterval(interval)
    }, [])

    // meteo di Lecco, caricato nel context insieme agli altri dati
    const { dataWeather } = useAppContext()

    // la voce diventa Odon Airoldi quando il testo entra nello schermo (aboutReached), ma al
    // click cambia subito, come Email me: aboutForced vale durante lo scorrimento
    // (true verso il testo, false verso la cima), poi torna null e decide lo scroll
    const [aboutForced, setAboutForced] = useState(null)
    const aboutOpen = aboutForced ?? aboutReached

    // scorre fino al testo di presentazione (#about in IndexPage), fermandosi
    // sotto geometrie e menu ancorati in cima, che altrimenti lo coprirebbero
    const handleAboutMe = () => {
        setAboutForced(true)
        // lo smooth del browser ha una velocità fissa: con GSAP si sceglie la durata
        gsap.to(window, { scrollTo: { y: "#about", offsetY: stuckHeight() }, duration: 1.5, ease: "power2.inOut", onComplete: () => setAboutForced(null) })
    }

    // torna in cima alla pagina, con la stessa durata di handleAboutMe
    const handleBackToTop = () => {
        setAboutForced(false)
        gsap.to(window, { scrollTo: 0, duration: 1.5, ease: "power2.inOut", onComplete: () => setAboutForced(null) })
    }

    // apre il pdf in una nuova scheda, nel lettore pdf del browser. Il file
    // sta in public/ (indirizzo fisso): quando il cv cambia va riesportato lì
    const handleGetCv = () => {
        window.open("/odon-airoldi-full-stack-developer-cv.pdf", "_blank");
    };

    const [copied, setCopied] = useState(false)

    const handleCopyEmail = async () => {
        try {
            await navigator.clipboard.writeText('odon.airoldi@gmail.com')
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
        } catch { }
    }

    // box delle geometrie: alto --geo-box, fino alla metà man mano che --squash va
    // da 0 a 1. È un container (size): le barre verticali sono larghe 25cqh, 1/4
    // dell'altezza come le orizzontali (h-1/4), così lo spessore resta uguale in
    // tutte le direzioni anche da schiacciate
    // menu nascosto per ora: true per mostrarlo di nuovo
    const showMenu = false

    const geoBoxClass = "relative [container-type:size] h-[calc(var(--geo-box)*(1-var(--squash)/2))]"

    // le parole .word-reveal (dentro i genitori .alive) sono animate da AppLayout, insieme a quelle
    // della pagina, così partono tutte in un'unica successione
    return (

        // l'header contiene solo il titolo. Geometrie e menu stanno fuori, direttamente
        // nel layout (alto quanto la pagina): uno sticky dentro l'header, alto meno di
        // uno schermo, si sgancerebbe appena l'header esce dallo schermo
        <>

            {/* titolo: alto mezzo schermo meno metà geometrie, così le geometrie partono centrate */}
            <header className="p-2 h-[calc(50svh-var(--geo-height)/2)]">
                {/* nome in alto al centro (il ruolo è in basso al centro, sotto le geometrie) */}
                <div className="flex justify-center items-start text-[3vw] lg:text-[2vw] leading-[.8] font-[450] tracking-tighter uppercase">
                    <h1 className="alive overflow-hidden"><span className="word-reveal inline-block">Odon</span> <span className="word-reveal inline-block">Airoldi</span></h1>
                </div>
            </header>


            {/* geometrie: partono dal centro e si fermano in cima. Altezza fissa: quando i
                box si schiacciano il blocco non si accorcia e la pagina sotto non si sposta.
                Gradiente: pieno fino a metà, zinc-950 al 70% di opacità all'80% (dove finisce il
                menu agganciato), poi trasparente */}
            <div ref={geoRef} className="sticky top-0 z-10 h-(--geo-height)">
                <div className="grid grid-cols-3 gap-2 p-2">
                    {/* logo centrale, ridotto a metà con scale-50. id="logo": AppBackground ci centra la sfera dello sfondo */}
                    <div id="logo" className="relative col-start-2">
                        <div className={`${geoBoxClass} scale-50`}>
                            <div className="bg-zinc-200 absolute h-1/4 w-4/16 left-0 top-1/4"></div>
                            <div className="bg-zinc-200 absolute h-1/4 w-[25cqh] left-0 top-1/2"></div>
                            <div className="bg-zinc-200 absolute h-1/4 w-4/16 left-0 top-3/4"></div>
                            <div className="bg-zinc-200 absolute h-1/4 w-8/16 left-4/16 top-0 geo-2-center"></div>
                            <div className="bg-zinc-200 absolute h-1/4 w-8/16 left-4/16 top-1/2 geo-2-center"></div>
                            <div className="bg-zinc-200 absolute h-1/4 w-4/16 left-12/16 top-1/4"></div>
                            <div className="bg-zinc-200 absolute h-1/4 w-[25cqh] right-0 top-1/2"></div>
                            <div className="bg-zinc-200 absolute h-1/4 w-4/16 left-12/16 top-3/4"></div>
                        </div>
                    </div>
                    {/* <div className={geoBoxClass}>
                        <div className="bg-zinc-200 absolute h-1/4 w-8/16 left-4/16 top-0/4 geo-3-center"></div>
                        <div className="bg-zinc-200 absolute h-1/4 w-8/16 left-4/16 top-2/4 geo-3-center"></div>
                        <div className="bg-zinc-200 absolute h-2/4 w-[25cqh] left-0 top-2/4"></div>
                        <div className="bg-zinc-200 absolute h-1/4 w-4/16 left-0/16 top-1/4"></div>
                        <div className="bg-zinc-200 absolute h-2/4 w-[25cqh] right-0 top-2/4"></div>
                        <div className="bg-zinc-200 absolute h-1/4 w-4/16 left-12/16 top-1/4"></div>
                    </div> */}
                </div>
            </div>

            {/* spazio sotto le geometrie, alto quanto l'header: chiude il primo schermo
                (header + geometrie + questo blocco = un'altezza di schermo).
                Il ruolo sta in fondo, al centro, con lo stesso stile del nome */}
            <div className="h-[calc(50svh-var(--geo-height)/2)] p-2 flex justify-center items-end text-[3vw] lg:text-[2vw] leading-[.8] font-[450] tracking-tighter uppercase">
                <h2 className="alive overflow-hidden"><span className="word-reveal inline-block">Full stack</span> <span className="word-reveal inline-block">developer</span> <span className="word-reveal inline-block">UX/UI</span> <span className="word-reveal inline-block">oriented</span></h2>
            </div>

            {/* menu: mt lo porta in fondo al primo schermo (alto 1lh + pb-2); sale con lo
                scroll e si ferma sotto le geometrie, seguendole mentre si schiacciano.
                Mobile: 3 colonne uguali, voci a sinistra, al centro e a destra (justify-self),
                così non si spostano quando cambia il testo; da md la griglia a 12 colonne. Stile del testo qui, ereditato dalle voci. [&_button]:uppercase: il reset di
                Tailwind mette text-transform: none sui button, che quindi non lo ereditano.
                showMenu: false = menu nascosto per ora */}
            {showMenu && (
            <nav ref={navRef} className="sticky z-10 top-[calc(var(--geo-height)-var(--geo-box)*var(--squash)/2)] mt-[calc(50svh-var(--geo-height)/2-1lh-0.5rem)] px-2 pb-2 grid grid-cols-3 md:grid-cols-12 font-stretch-[125%] text-xs sm:text-sm lg:text-lg font-medium leading-none tracking-wide uppercase [&_button]:uppercase">

                <div className="md:col-span-4 max-md:hidden">
                    <div className="alive overflow-hidden">
                        <span className="word-reveal block">{time}</span>
                    </div>
                </div>

                <div className="md:col-span-3">
                    <button className="alive overflow-hidden cursor-pointer block w-full text-left hover:text-zinc-50" type="button" onClick={aboutOpen ? handleBackToTop : handleAboutMe}>
                        <span className="word-reveal block">
                            <span className="grid overflow-hidden">
                                <span className={`col-start-1 row-start-1 transition-transform duration-500 ease-out ${aboutOpen ? "-translate-y-full" : "translate-y-0"}`} aria-hidden={aboutOpen}>About me</span>
                                <span className={`col-start-1 row-start-1 transition-transform duration-500 ease-out ${aboutOpen ? "translate-y-0" : "translate-y-full"}`} aria-hidden={!aboutOpen}>Odon Airoldi</span>
                            </span>
                        </span>
                    </button>
                </div>

                <div className="md:col-span-2">
                    <button className="alive overflow-hidden cursor-pointer block w-full text-right md:text-left hover:text-zinc-50" type="button" onClick={handleCopyEmail}>
                        <span className="word-reveal block">
                            <span className="grid overflow-hidden">
                                <span className={`col-start-1 row-start-1 transition-transform duration-500 ease-out ${copied ? "-translate-y-full" : "translate-y-0"}`} aria-hidden={copied}>Email me</span>
                                <span className={`col-start-1 row-start-1 transition-transform duration-500 ease-out ${copied ? "translate-y-0" : "translate-y-full"}`} aria-hidden={!copied}>Copied</span>
                            </span>
                        </span>
                    </button>
                </div>

                <div className="md:col-span-2">
                    <button className="alive overflow-hidden cursor-pointer block w-full text-right md:text-left hover:text-zinc-50" type="button" onClick={handleGetCv}>
                        <span className="word-reveal block">Get CV</span>
                    </button>
                </div>

                <div className="md:col-span-1 max-md:hidden text-right">
                    <div className="alive overflow-hidden">
                        <span className="word-reveal block">LC {dataWeather.name && <span>{Math.round(dataWeather.main?.temp)}°C</span>}</span>
                    </div>
                </div>

            </nav>
            )}
        </>
    )
}
