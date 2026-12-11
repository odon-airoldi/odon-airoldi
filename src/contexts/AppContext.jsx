// importa le due funzioni di React per creare e leggere un context
import { createContext, useContext, useEffect, useState } from "react";
// istanza di axios con l'indirizzo dell'API (src/utils/api.js)
import api from "../utils/api";


// crea il context
const AppContext = createContext();

// componente Provider, riceve children (i componenti che avvolgerà)
function AppProvider({ children }) {

    // liste prese dall'API: null finché la risposta non arriva
    const [works, setWorks] = useState(null);
    const [stack, setStack] = useState(null);
    const [experience, setExperience] = useState(null);
    const [education, setEducation] = useState(null);

    // chiede le quattro liste all'API in parallelo e le salva nello stato.
    // Promise.all aspetta tutte le risposte: le liste arrivano insieme, in un solo render
    // (AppLayout riavvia le animazioni quando cambia works, così copre anche le altre).
    // axios converte già il JSON (res.data) e manda nel catch anche le risposte 404/500
    async function getData() {
        try {
            const [worksRes, stackRes, experienceRes, educationRes] = await Promise.all([
                api.get("/api/works"),
                api.get("/api/stack"),
                api.get("/api/experience"),
                api.get("/api/education")
            ]);
            setWorks(worksRes.data);
            setStack(stackRes.data);
            setExperience(experienceRes.data);
            setEducation(educationRes.data);
        } catch (error) {
            console.error(error);
        }
    }

    // meteo di Lecco da openweathermap (temperatura nel menu): {} finché non arriva
    const [dataWeather, setDataWeather] = useState({});

    function getWeather() {
        const apiKey = import.meta.env.VITE_API_KEY_OWM;
        fetch(`https://api.openweathermap.org/data/2.5/weather?q=Lecco&appid=${apiKey}&units=metric`)
            .then(res => res.json())
            .then(data => setDataWeather(data))
            .catch(error => console.error(error));
    }

    // [] = eseguito una sola volta, al primo render.
    // In sviluppo StrictMode lo esegue due volte (due richieste nella scheda Network): online una sola
    useEffect(() => {
        getData();
        getWeather();
    }, []);

    return (
        // .Provider è il componente che distribuisce il value ai discendenti
        <AppContext.Provider
            value={{
                // qui vanno i dati/funzioni condivisi
                // liste dall'API, lette dalle pagine con useAppContext()
                works,
                stack,
                experience,
                education,
                // meteo, letto dal menu nell'header
                dataWeather
            }}
        >
            {
                // renderizza i componenti figli passati ad AppProvider
                children
            }
        </AppContext.Provider>
    )

}

// hook custom per leggere il context
function useAppContext() {
    // legge il value del Provider più vicino nell'albero
    const context = useContext(AppContext)
    return context // restituisce quel value
}

// esporta Provider e hook
export { AppProvider, useAppContext }