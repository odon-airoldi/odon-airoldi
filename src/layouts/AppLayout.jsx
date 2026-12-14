import { useRef } from "react"
import { Outlet, useLocation } from "react-router-dom"
import { gsap } from "gsap"
import { useGSAP } from "@gsap/react"
import { useAppContext } from "../contexts/AppContext"
import { setReveal, toReveal } from "../utils/gsap"

import AppHeader from "../components/AppHeader";
import AppFooter from "../components/AppFooter";
import AppBackground from "../components/AppBackground";
import AppCursor from "../components/AppCursor";

gsap.registerPlugin(useGSAP);

export default function AppLayout() {

    const { works } = useAppContext();
    const { pathname } = useLocation();
    const layoutRef = useRef(null);

    // le animazioni di ingresso di tutte le pagine partono da qui, non dai
    // singoli componenti: il layout contiene header, pagina e footer, quindi
    // toReveal trova tutti i genitori .alive in ordine di documento e li fa
    // partire uno dopo l'altro anche se stanno in componenti diversi, e ogni
    // pagina non deve ripetere lo stesso useGSAP.
    // useGSAP gira in un layout effect, che React esegue dopo quelli dei
    // figli: la pagina appena montata è già nel DOM quando qui si cercano gli
    // elementi. pathname fa ripartire tutto a ogni cambio pagina (il layout
    // non si rismonta), e useGSAP annulla prima le animazioni della pagina
    // precedente. works la fa ripartire quando arrivano i lavori dall'API
    useGSAP(() => {
        setReveal();

        // toReveal ritorna la funzione che scollega il suo IntersectionObserver:
        // ritornata qui, useGSAP la chiama al cambio pagina insieme al revert
        return toReveal();
    }, { scope: layoutRef, dependencies: [pathname, works] });

    return (
        // isolate: il canvas con -z-10 resta dentro il layout, sopra al suo bg-zinc-950
        // (che fa da riserva se WebGL non è disponibile) e sotto al contenuto
        <div ref={layoutRef} className="bg-zinc-950 text-zinc-200 font-zalando font-stretch-[117.5%] relative isolate min-h-svh">

            <AppBackground />
            <AppCursor />
            <AppHeader />
            <div className="overflow-hidden px-2">
                <Outlet />
            </div>
            <AppFooter />

        </div>
    )

}