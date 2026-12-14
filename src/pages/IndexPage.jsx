import { Link } from "react-router-dom"

export default function IndexPage() {

    return (

        <div className="py-[10vw]">

            <div className="grid grid-cols-12 gap-y-[10vw]">

                <div id="about" className="col-span-12">
                    <div className="grid grid-cols-12">
                        <div className="col-span-12 md:col-span-4 md:pe-8">
                            <p className="alive text-xs md:text-sm xl:text-base font-extralight uppercase leading-[1.25]">
                                <span className="overflow-hidden">
                                    <span className="word-reveal block">
                                        Web developer con esperienza nel front-end, competenze consolidate attraverso un percorso formativo full-stack.
                                    </span>
                                </span>
                            </p>
                        </div>
                        <div className="col-span-12 md:col-span-4 md:pe-8">
                            <p className="alive text-xs md:text-sm xl:text-base font-extralight uppercase leading-[1.25]">
                                <span className="overflow-hidden">
                                    <span className="word-reveal block">
                                        Progetto e sviluppo applicazioni web, trasformando requisiti e design in interfacce concrete e funzionali.
                                    </span>
                                </span>
                            </p>
                        </div>
                        <div className="col-span-12 md:col-span-4 md:pe-8">
                            <p className="alive text-xs md:text-sm xl:text-base font-extralight uppercase leading-[1.25]">
                                <span className="overflow-hidden">
                                    <span className="word-reveal block">
                                        Il mio background nel design orienta l’approccio allo sviluppo, integrando la cura della UX/UI nel progetto.
                                    </span>
                                </span>
                            </p>
                        </div>
                    </div>
                </div>

            </div>
        </div >
    )
}