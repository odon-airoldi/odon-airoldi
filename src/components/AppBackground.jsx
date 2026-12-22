import { useEffect, useRef, useState } from "react"
import AppList from "./AppList"
import { revealIn } from "../utils/gsap"
import { useAppContext } from "../contexts/AppContext"
import { CHASE_RADIUS, CHASE_SCALE, CHASE_SPEED, MAGNET_RANGE, SMALL_COUNT, SMALL_LABELS, bigRadius, capturedSphere, chaseSpeedAt, hover, lightDir, smallSpheres } from "../utils/spheres"

// sfondo grigio con grana da pellicola e una grande sfera sfumata dietro al logo,
// disegnato in WebGL su un canvas fisso dietro alla pagina (ispirato a skylrk.com).
// La sfera segue il logo (#logo, in AppHeader) anche quando la pagina scorre.
// Intorno girano le sfere piccole, una per voce: passando sopra col puntatore
// compare la voce (le posizioni le calcola utils/spheres.js, qui in JS, così si sa
// dove sono; lo shader le riceve già pronte)
// Se WebGL non c'è, il canvas resta trasparente e si vede il bg-zinc-950 del layout

// colore di fondo: zinc-900 (#18181b) in valori da 0 a 1
const BG = [24 / 255, 24 / 255, 27 / 255]
// colore della sfera: zinc-700 (#3f3f46); il lato illuminato schiarisce, quello in ombra scurisce
const SPHERE = [63 / 255, 63 / 255, 70 / 255]
// velocità con cui la sfera catturata passa all'inseguimento e torna indietro
// (grandezza e distanza dal centro; più alto = più rapido)
const TINT_SPEED = 8
// clic su una sfera: durata del passaggio (secondi) in cui lei va al centro e diventa
// la sfera grande, come uno zoom: il resto cresce con lei e (mantenendo le distanze) esce dallo schermo
const SELECT_DURATION = 2.5

// vertex shader: due triangoli che coprono tutto lo schermo; passa al fragment
// shader la posizione da 0 a 1 (vUv)
const vertexShader = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
}`

// fragment shader: calcola il colore di ogni pixel
const fragmentShader = `
precision highp float;
#define SMALL_COUNT ${SMALL_COUNT}
uniform vec2 uRes;     // dimensioni del canvas in pixel reali
uniform float uFrame;  // fotogramma della grana in movimento
uniform vec3 uBg;      // colore di fondo
uniform vec3 uCore;    // colore della sfera (il lato in luce lo schiarisce)
uniform vec2 uCenter;  // centro della sfera, in pixel reali dal basso a sinistra
uniform float uRadius; // raggio della sfera in pixel reali
uniform vec3 uLight;   // direzione verso la luce (3D), uguale per tutte le sfere
// sfere piccole: x, y (pixel reali dal basso a sinistra), raggio, opacità
uniform vec4 uSmall[SMALL_COUNT];
uniform float uBigAmount; // presenza della sfera grande (si dissolve quando se ne sceglie una)
// sfera scelta col clic: x, y, raggio (pixel reali), avanzamento (0 = piccola, 1 = come la grande)
uniform vec4 uSel;
// sfera scelta: opacità di partenza
uniform float uSelFade;
// livello: 0 = fondo, sfera grande e sfere dietro al logo (opaco);
// 1 = sfere davanti al logo, su un canvas trasparente sopra l'header
uniform float uLayer;
// raggio della sfera grande a riposo (pixel reali): misura di riferimento per il
// contrasto, che cresce con la dimensione della sfera
uniform float uBigR;
// solo sul touch: alone viola intorno alle sfere selezionabili, grande quanto la
// loro area sensibile. uRing = 1 per mostrarlo
uniform float uRing;
uniform float uRingId; // id della sfera catturata col tocco (l'unica con l'alone), -1 = nessuna
uniform float uTime;   // secondi, per la pulsazione dell'alone
uniform vec3 uRingColor;
varying vec2 vUv;

// numero pseudo-casuale da 0 a 1, sempre uguale per lo stesso punto
float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

// da dove comincia la luce sulle sfere (0 = dal lato opposto, più alto = più ombra e
// passaggio luce/ombra più netto)
#define CONTRAST_FROM 0.35
// colore del lato in ombra delle sfere piccole: il loro colore scurito (0 = nero, 1 = pieno)
#define SHADOW_DARK 0.7
// contrasto proporzionato alla dimensione: più la sfera è grande (fino al raggio
// della grande, uBigR), più la luce comincia tardi e l'ombra è scura.
// Valori alla dimensione della grande:
#define BIG_CONTRAST_FROM 0.5
#define BIG_SHADOW_DARK 0.45
// luminosità del lato in luce, proporzionata alla dimensione come il contrasto:
// da SMALL_BRIGHT (sfera minuscola) a BIG_BRIGHT (dimensione della grande)
#define SMALL_BRIGHT 0.7
#define BIG_BRIGHT 0.25
// bordo sfumato (da dove parte la sfumatura, frazione del raggio), proporzionato
// alla dimensione: più largo sulle piccole, perché su un raggio piccolo la stessa
// proporzione sarebbe di pochi pixel e sembrerebbe netta
#define SMALL_SOFT 0.4
#define BIG_SOFT 0.7
// alone intorno a una sfera piccola s (x, y, raggio, opacità), solo per le
// selezionabili (opacità >= 0.5): un invito al tap che pulsa. Parte grande come la
// sfera e si allarga in modo continuo fino all'area sensibile (raggio × (1 +
// MAGNET_RANGE)); arrivando lì svanisce e riparte. Ogni sfera ha la sua fase (seed).
// Contorno netto (1 pixel di antialias), verso l'interno sfuma subito e cala fino a
// 0 al centro della sfera, passandole sopra (a metà raggio vale l'1%: 0.5^6.64 = 0.01)
#define RING_PERIOD 1.8
// da che punto del ciclo (0..1) l'alone comincia a disfarsi in scintille
#define RING_BURST 0.55
float ring(vec2 p, vec4 s, float seed) {
    if (uRing < 0.5 || abs(seed - uRingId) > 0.5 || s.z <= 0.0 || s.w < 0.5) return 0.0;
    float t = fract(uTime / RING_PERIOD + seed * 0.37);
    // si allarga rallentando verso la fine (ease out)
    float grow = 1.0 - (1.0 - t) * (1.0 - t);
    // ultimo tratto: si disfa come un fuoco d'artificio (vedi sotto)
    float burst = smoothstep(RING_BURST, 1.0, t);
    // mentre si disfa si apre ancora un po', come scintille che si allontanano
    float outer = mix(s.z, s.z * ${(1 + MAGNET_RANGE).toFixed(2)}, grow) * (1.0 + burst * 0.15);
    float d = length(p - s.xy);
    // la sfumatura parte dal centro: l'alone sta sopra la sfera, così si vede già
    // quando è grande come lei
    float k = clamp(d / outer, 0.0, 1.0);
    float inner = pow(k, 6.64);
    float edge = 1.0 - smoothstep(outer - 1.0, outer, d);
    // fuoco d'artificio: arrivato quasi al massimo l'alone si spezza in scintille.
    // Ogni cella di 2x2 pixel ha un valore a caso che cambia 24 volte al secondo
    // (come la grana): restano accese solo le celle sopra la soglia, che sale con
    // burst, così sempre meno punti tremolanti fino a sparire. Le ultime scintille
    // calano anche di intensità
    float spark = hash(floor(p / 2.0) + seed * 17.0 + uFrame * 3.1);
    float alive = step(burst, spark) * (1.0 - burst * burst);
    // andando dietro scompare piano: piena con opacità 1, a 0 quando la sfera smette
    // di essere selezionabile (opacità 0.5)
    return inner * edge * alive * smoothstep(0.5, 1.0, s.w);
}
float softOf(float r) {
    return mix(SMALL_SOFT, BIG_SOFT, clamp(r / uBigR, 0.0, 1.0));
}

// sfera morbida: ombreggiata come una sfera vera da un punto luce, col bordo sfumato
// (nessun contorno netto); il lato in ombra si dissolve nel fondo o resta visibile (shade).
// c = centro e r = raggio in pixel reali, light = direzione verso la luce,
// core = colore della sfera,
// amount = presenza (0 = invisibile), shade = quanto il lato in ombra
// resta visibile (0 = si scioglie nel fondo, 1 = colore della sfera scurito)
vec3 sphere(vec3 bg, vec2 p, vec2 c, float r, vec3 light, vec3 core, float amount, float shade) {
    if (r <= 0.0) return bg;   // sfera assente (es. disegnata nell'altro livello)
    float contrast = clamp(r / uBigR, 0.0, 1.0);
    vec2 d = (p - c) / r;   // 1 = bordo della sfera
    float n = length(d);

    // sfera vera: normale della superficie in questo punto (z = altezza della semisfera).
    // Luce morbida (half-lambert): 1 dove la superficie guarda la luce, 0 dalla parte
    // opposta, con un passaggio largo. Il lato in ombra si scioglie nel fondo
    float m = min(n, 1.0);
    vec3 N = vec3(d, sqrt(1.0 - m * m));
    float s = dot(N, light) * 0.5 + 0.5;
    vec3 lit = mix(core, vec3(1.0), mix(SMALL_BRIGHT, BIG_BRIGHT, contrast));
    // contrasto: la metà poco illuminata (s < CONTRAST_FROM) resta tutta in ombra, il
    // passaggio verso la luce è più corto e la parte più vicina alla luce più chiara
    // ombra: con shade = 0 si scioglie nel fondo, con shade = 1 è il colore della sfera
    // scurito, così anche il lato in ombra si vede e la sfera tiene la sua forma
    vec3 dark = mix(bg, core * mix(SHADOW_DARK, BIG_SHADOW_DARK, contrast), shade);
    vec3 body = mix(dark, lit, pow(smoothstep(mix(CONTRAST_FROM, BIG_CONTRAST_FROM, contrast), 1.0, s), 1.4));

    // bordo sfumato: il disco svanisce da softOf(r) fino al bordo
    float edge = smoothstep(1.0, softOf(r), n);
    return mix(bg, body, edge * amount);
}


void main() {
    vec2 p = vUv * uRes;

    vec2 px = floor(vUv * uRes);   // il pixel
    vec2 cell = floor(px / 2.0);   // la cella 2x2 che lo contiene: grana più grossa

    // grana fissa: metà fine e metà grossa, centrata sullo 0 (non schiarisce il fondo)
    float still = (hash(px) + hash(cell + 17.0)) * 0.5 - 0.5;

    // grana in movimento: lo stesso calcolo spostato a ogni fotogramma
    float moving = (hash(px + uFrame) + hash(cell + uFrame * 1.7)) * 0.5 - 0.5;
    float grain = still * 0.08 + moving * 0.07;

    // livello davanti: le sfere piccole davanti al logo (e la scelta, se è davanti),
    // su fondo trasparente. Colore premoltiplicato
    // (partendo dal nero, sphere() dà già colore × copertura) e copertura accumulata
    if (uLayer > 0.5) {
        vec3 acc = vec3(0.0);
        float alpha = 0.0;
        for (int i = 0; i < SMALL_COUNT; i++) {
            acc = sphere(acc, p, uSmall[i].xy, uSmall[i].z, uLight, uCore, uSmall[i].w, 1.0);
            float a = uSmall[i].z > 0.0 ? smoothstep(1.0, softOf(uSmall[i].z), length(p - uSmall[i].xy) / uSmall[i].z) * uSmall[i].w : 0.0;
            alpha = alpha * (1.0 - a) + a;
            float rc = ring(p, uSmall[i], float(i));
            acc = mix(acc, uRingColor, rc);
            alpha = alpha * (1.0 - rc) + rc;
        }
        // sfera scelta, come nel livello dietro (vedi sotto)
        if (uSel.z > 0.0) {
            float t = uSel.w;
            float amount = mix(uSelFade, 1.0, t);
            acc = sphere(acc, p, uSel.xy, uSel.z, uLight, uCore, amount, 1.0);
            float a = smoothstep(1.0, softOf(uSel.z), length(p - uSel.xy) / uSel.z) * amount;
            alpha = alpha * (1.0 - a) + a;
        }
        gl_FragColor = vec4(acc + grain * alpha, alpha);
        return;
    }

    // sfera grande dietro al logo: stesso aspetto della sfera scelta a fine zoom
    // (lato in ombra visibile, shade 1)
    vec3 col = sphere(uBg, p, uCenter, uRadius, uLight, uCore, uBigAmount, 1.0);

    // sfere piccole sugli anelli intorno alla sfera grande
    for (int i = 0; i < SMALL_COUNT; i++) {
        col = sphere(col, p, uSmall[i].xy, uSmall[i].z, uLight, uCore, uSmall[i].w, 1.0);
        col = mix(col, uRingColor, ring(p, uSmall[i], float(i)));
    }

    // sfera scelta col clic, davanti a tutte: passa dall'aspetto delle piccole a
    // quello della grande (colore, luce, sfumatura del bordo). Il lato in ombra resta
    // visibile come sulle piccole (shade 1), così non si perde nella sfera grande dietro
    if (uSel.z > 0.0) {
        float t = uSel.w;
        col = sphere(col, p, uSel.xy, uSel.z, uLight, uCore, mix(uSelFade, 1.0, t), 1.0);
    }

    gl_FragColor = vec4(col + grain, 1.0);
}`

// contatti mostrati dalla sfera Contact (gli stessi di header e footer)
const CONTACTS = [
    { label: "Email", text: "odon.airoldi@gmail.com", url: "mailto:odon.airoldi@gmail.com" },
    { label: "GitHub", text: "odon-airoldi", url: "https://github.com/odon-airoldi" },
    { label: "LinkedIn", text: "odon-airoldi", url: "https://www.linkedin.com/in/odon-airoldi/" },
]

// ritardo della voce che segue il puntatore: più basso = più in ritardo
const LABEL_FOLLOW = 4
// touch: distanza (px) della voce sotto l'area sensibile della sfera
const LABEL_GAP = 4

// rotazione trascinando: radianti per pixel e inclinazione massima in più o in meno
const DRAG_SPEED = 0.006
const DRAG_PITCH = 1.2
// inerzia: quanto in fretta rallenta dopo aver lasciato il mouse (più alto = si ferma prima)
const DRAG_FRICTION = 2

// alone intorno alle sfere selezionabili sul touch: viola come il puntatore su
// desktop (violet-600, AppCursor)
const RING_COLOR = [124 / 255, 58 / 255, 237 / 255]

// fotogrammi al secondo della grana: bassi come una pellicola, e meno lavoro per la GPU
const FPS = 24

export default function AppBackground() {

    const canvasRef = useRef(null)
    // canvas trasparente sopra al logo, per le sfere nella metà davanti dell'orbita
    const frontRef = useRef(null)
    // voce della sfera sotto il puntatore
    const labelRef = useRef(null)
    // voce della sfera scelta col clic, con la sua lista, al centro della sfera
    const panelRef = useRef(null)
    // indice della voce mostrata (null = nessuna): compare a passaggio finito
    const [openIndex, setOpenIndex] = useState(null)
    const { stack, works, education, experience } = useAppContext()
    // liste nell'ordine di SMALL_LABELS, raggruppate come in IndexPage
    const lists = [
        { list: stack, groupBy: "type" },
        { list: works, groupBy: "type" },
        { list: education, groupBy: "organization" },
        { list: experience, groupBy: "organization" },
        // Contact: non è una lista dell'API, vedi CONTACTS
        null,
    ]

    // titolo e lista compaiono con le stesse animazioni della pagina (revealIn in utils/gsap)
    useEffect(() => {
        if (openIndex === null) return
        const tl = revealIn(panelRef.current)
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) tl.progress(1)
        return () => tl.kill()
    }, [openIndex])

    useEffect(() => {
        const canvas = canvasRef.current

        // prepara un canvas: compila gli shader, crea il programma e i due triangoli.
        // Lo stesso shader disegna i due livelli (uLayer). Ritorna null senza WebGL
        function createLayer(target, layer) {
            const gl = target.getContext("webgl")
            if (!gl) return null
            const compile = (type, source) => {
                const shader = gl.createShader(type)
                gl.shaderSource(shader, source)
                gl.compileShader(shader)
                return shader
            }
            const vs = compile(gl.VERTEX_SHADER, vertexShader)
            const fs = compile(gl.FRAGMENT_SHADER, fragmentShader)
            const program = gl.createProgram()
            gl.attachShader(program, vs)
            gl.attachShader(program, fs)
            gl.linkProgram(program)
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
                console.error(gl.getProgramInfoLog(program))
                return null
            }
            gl.useProgram(program)

            // i 6 vertici dei due triangoli (coordinate da -1 a 1 = tutto il canvas)
            const buffer = gl.createBuffer()
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
            const aPos = gl.getAttribLocation(program, "aPos")
            gl.enableVertexAttribArray(aPos)
            gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

            // posizioni delle uniform, lette una volta e tenute per nome
            const locs = {}
            const u = (name) => locs[name] ??= gl.getUniformLocation(program, name)
            gl.uniform1f(u("uLayer"), layer)
            gl.uniform3f(u("uBg"), ...BG)
            gl.uniform3f(u("uCore"), ...SPHERE)
            gl.uniform3f(u("uRingColor"), ...RING_COLOR)

            const dispose = () => {
                gl.deleteBuffer(buffer)
                gl.deleteProgram(program)
                gl.deleteShader(vs)
                gl.deleteShader(fs)
            }
            return { gl, canvas: target, u, layer, dispose }
        }

        const back = createLayer(canvas, 0)
        if (!back) return
        // il livello davanti è facoltativo: senza, tutte le sfere restano dietro al logo
        const front = createLayer(frontRef.current, 1)
        const layers = front ? [back, front] : [back]
        // touch: niente mouse (stesso controllo di AppCursor)
        const touch = !window.matchMedia("(pointer: fine)").matches
        // posizioni delle sfere dell'ultimo disegno: servono a trovare quella toccata
        let lastOrbit = null
        // stessa uniform su tutti e due i livelli
        const setAll = (method, name, ...args) => layers.forEach(({ gl, u }) => gl[method](u(name), ...args))


        // dati delle sfere piccole per ogni livello: una sfera sta in uno solo dei due
        // (nell'altro ha raggio 0)
        const smallBack = new Float32Array(SMALL_COUNT * 4)
        const smallFront = new Float32Array(SMALL_COUNT * 4)
        // sfera scelta col clic ({ id, index }) e avanzamento del passaggio da 0 a 1;
        // con un nuovo clic (o Esc) il passaggio torna indietro e poi selected si azzera
        let selected = null
        // indice della voce mostrata, per aggiornare lo stato di React solo quando cambia
        let shown = null
        let selectTarget = 0
        let progress = 0
        // inseguimento di ogni sfera piccola, da 0 a 1: va verso 1 quando è catturata
        // e torna a 0 quando il puntatore la lascia. Regola insieme
        // grandezza e distanza dal centro del cerchio
        const tints = new Float32Array(SMALL_COUNT)
        // angolo della sfera catturata sul cerchio dell'inseguimento
        let chaseAngle = 0
        // velocità dell'inseguimento (giri al secondo) e secondi dalla cattura:
        // ripartono da zero a ogni cattura
        let chaseSpeed = CHASE_SPEED
        let chaseTime = 0
        let captured = null

        let frame = 0
        let time = 0
        // orologio di ogni sfera piccola: avanza col tempo, ma si ferma finché il
        // puntatore è sopra quella sfera, così lei resta ferma e poi riparte da lì
        const sphereTimes = SMALL_LABELS.map(() => 0)

        // posizione del puntatore (pixel CSS), null quando è fuori dalla finestra
        let pointer = null
        // solo il mouse: col dito non c'è un "sopra", la sfera si sceglie toccandola
        // (vedi onClick); altrimenti dopo un tocco resterebbe catturata
        const onPointerMove = (e) => { if (e.pointerType === "mouse") pointer = { x: e.clientX, y: e.clientY } }
        // solo il mouse: col dito pointerleave arriva a ogni tocco appena si alza il
        // dito, prima del click, e rilascerebbe la sfera catturata col tocco precedente
        const onPointerLeave = (e) => { if (e.pointerType === "mouse") pointer = null }
        window.addEventListener("pointermove", onPointerMove)
        document.documentElement.addEventListener("pointerleave", onPointerLeave)

        // trascinando col mouse fuori dalle aree delle sfere (e senza una sfera scelta)
        // si ruota tutto il sistema di sfere: in orizzontale intorno all'asse verticale,
        // in verticale cambia l'inclinazione (limitata, per non capovolgerlo)
        const rotation = { yaw: 0, pitch: 0 }
        // velocità della rotazione (radianti al secondo): misurata mentre si trascina,
        // quando si lascia il mouse il sistema continua a girare e rallenta (inerzia)
        const spin = { yaw: 0, pitch: 0 }
        const clampPitch = (pitch) => Math.min(Math.max(pitch, -DRAG_PITCH), DRAG_PITCH)
        let drag = null
        const onPointerDown = (e) => {
            if (e.button !== 0 || selected || hover.sphere) return
            if (panelRef.current?.contains(e.target)) return
            drag = { x: e.clientX, y: e.clientY, t: e.timeStamp }
            spin.yaw = spin.pitch = 0
            document.documentElement.style.userSelect = "none"
            document.documentElement.style.cursor = "grabbing"
        }
        const onDragMove = (e) => {
            if (!drag) return
            const dYaw = -(e.clientX - drag.x) * DRAG_SPEED
            const dPitch = (e.clientY - drag.y) * DRAG_SPEED
            rotation.yaw += dYaw
            rotation.pitch = clampPitch(rotation.pitch + dPitch)
            // velocità di questo movimento, mediata con la precedente (meno scatti)
            const dt = Math.max((e.timeStamp - drag.t) / 1000, 0.001)
            spin.yaw += (dYaw / dt - spin.yaw) * 0.5
            spin.pitch += (dPitch / dt - spin.pitch) * 0.5
            drag = { x: e.clientX, y: e.clientY, t: e.timeStamp }
        }
        const onPointerUp = () => {
            if (!drag) return
            drag = null
            document.documentElement.style.userSelect = ""
            document.documentElement.style.cursor = ""
        }
        window.addEventListener("pointerdown", onPointerDown)
        window.addEventListener("pointermove", onDragMove)
        window.addEventListener("pointerup", onPointerUp)
        window.addEventListener("pointercancel", onPointerUp)

        // clic su una sfera catturata: la sceglie; clic ovunque (o Esc) con una sfera
        // scelta: torna indietro
        const onClick = (e) => {
            // i clic dentro la lista (es. aprire un lavoro) non chiudono la sfera
            if (panelRef.current?.contains(e.target)) return
            if (selected && selectTarget === 1) selectTarget = 0
            else if (!selected && touch) {
                // touch: il primo tocco su una sfera la cattura (si ferma, alone viola e
                // voce), come il passaggio del mouse: il punto toccato fa da puntatore.
                // Un secondo tocco su di lei (nella sua area sensibile) la sceglie;
                // un tocco fuori la rilascia
                const tap = { x: e.clientX, y: e.clientY }
                const tapped = lastOrbit && capturedSphere(tap, lastOrbit, captured)
                if (tapped && tapped.id === captured) {
                    selected = { id: tapped.id, index: tapped.index }
                    selectTarget = 1
                    pointer = null
                } else {
                    pointer = tapped ? tap : null
                }
            }
            else if (!selected && hover.sphere) {
                selected = { id: hover.sphere.id, index: hover.sphere.index }
                selectTarget = 1
            }
        }
        const onKeyDown = (e) => { if (e.key === "Escape" && selected) selectTarget = 0 }
        window.addEventListener("click", onClick)
        window.addEventListener("keydown", onKeyDown)

        function draw() {
            // centro della sfera = centro del logo, letto a ogni disegno perché il logo
            // si sposta con lo scroll. Calcoli in pixel CSS (y verso il basso);
            // lo shader conta i pixel reali dal basso
            const dpr = canvas.width / canvas.clientWidth
            const h = canvas.clientHeight
            const logo = document.getElementById("logo")
            const rect = logo?.getBoundingClientRect()
            const cx = rect ? rect.left + rect.width / 2 : canvas.clientWidth / 2
            const cy = rect ? rect.top + rect.height / 2 : h / 2
            const R = bigRadius()
            // passaggio della sfera scelta, rallentato all'inizio e alla fine
            const e = progress * progress * (3 - 2 * progress)
            const { gl } = back
            const u = back.u
            setAll("uniform3f", "uLight", ...lightDir())

            // posizioni sulle orbite; la catturata in più si sposta sul cerchio
            // dell'inseguimento e si rimpicciolisce, in proporzione a tints
            // orbit = posizioni sulle orbite, senza inseguimento: servono alla cattura e
            // ad AppCursor, che gira intorno al punto in cui la sfera si è fermata
            const orbit = smallSpheres(sphereTimes, cx, cy, R, rotation)
            lastOrbit = orbit
            const spheres = orbit.map((sphere, i) => {
                const t = tints[i]
                return {
                    ...sphere,
                    x: sphere.x + Math.cos(chaseAngle) * sphere.r * CHASE_RADIUS * t,
                    y: sphere.y + Math.sin(chaseAngle) * sphere.r * CHASE_RADIUS * t,
                    r: sphere.r * (1 - (1 - CHASE_SCALE) * t),
                }
            })

            // sfera scelta: dal suo posto va al centro e cresce fino al raggio della grande.
            // Come uno zoom della camera su di lei: tutta la scena cresce nella stessa
            // proporzione (grow) intorno alla scelta, mantenendo le distanze, così sfera
            // grande e altre piccole escono dallo schermo e resta in primo piano solo lei
            const sel = selected && spheres[selected.id]
            const selR = sel ? sel.r + (R - sel.r) * e : 0
            const grow = sel ? selR / sel.r : 1
            // dove va la scelta (dal suo posto al centro) e dove finisce ogni altro punto
            const fx = sel ? sel.x + (cx - sel.x) * e : cx
            const fy = sel ? sel.y + (cy - sel.y) * e : cy
            const zoomX = (x) => sel ? fx + (x - sel.x) * grow : x
            const zoomY = (y) => sel ? fy + (y - sel.y) * grow : y

            gl.uniform2f(u("uCenter"), zoomX(cx) * dpr, (h - zoomY(cy)) * dpr)
            gl.uniform1f(u("uRadius"), R * grow * dpr)
            setAll("uniform1f", "uBigR", R * dpr)
            // cerchi solo sul touch (niente puntatore preciso) e non durante lo zoom
            setAll("uniform1f", "uRing", touch && !selected ? 1 : 0)
            setAll("uniform1f", "uRingId", captured ?? -1)
            gl.uniform1f(u("uBigAmount"), 1)

            // sfera scelta: sempre nel livello davanti, così il logo (fermo al centro)
            // finisce sotto di lei e viene nascosto
            setAll("uniform4f", "uSel", 0, 0, 0, 0)
            if (sel) {
                const layer = front ?? back
                layer.gl.uniform4f(layer.u("uSel"), fx * dpr, (h - fy) * dpr, selR * dpr, e)
                layer.gl.uniform1f(layer.u("uSelFade"), sel.fade)
            }
            smallBack.fill(0)
            smallFront.fill(0)
            spheres.forEach((sphere, i) => {
                if (selected?.id === i) return
                // metà davanti dell'orbita: sopra al logo, anche durante lo zoom;
                // metà dietro: sotto al logo
                const inFront = front && sphere.z >= 0
                ;(inFront ? smallFront : smallBack).set([zoomX(sphere.x) * dpr, (h - zoomY(sphere.y)) * dpr, sphere.r * grow * dpr, sphere.fade], i * 4)
            })
            gl.uniform4fv(u("uSmall"), smallBack)
            if (front) front.gl.uniform4fv(front.u("uSmall"), smallFront)



            // lista della voce scelta: il bordo sinistro al centro della sfera, centrata in verticale
            const panel = panelRef.current
            if (panel) {
                panel.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px) translateY(-50%)`
                panel.style.width = `${(R * 1.1).toFixed(0)}px`
            }

            setAll("uniform1f", "uFrame", frame)
            setAll("uniform1f", "uTime", time)
            layers.forEach(({ gl }) => gl.drawArrays(gl.TRIANGLES, 0, 6))

            showLabel(orbit)
        }

        // posizione della voce (in ritardo sul punto da seguire) e ultimo aggiornamento
        let labelPos = null
        let labelTime = 0

        // voce: compare accanto alla sfera catturata dal puntatore (entro l'area della
        // calamita, vedi utils/spheres.js)
        function showLabel(spheres) {
            const label = labelRef.current
            // con una sfera scelta niente cattura: il puntatore torna libero
            const hit = !selected && !drag && pointer && capturedSphere(pointer, spheres, captured)
            // appena catturata, la sfera parte dal lato opposto al puntatore, che arriva
            // dal suo lato: così l'inseguimento comincia senza scatti
            if (hit && hit.id !== captured) {
                chaseAngle = Math.atan2(hit.y - pointer.y, hit.x - pointer.x)
                chaseSpeed = CHASE_SPEED
                chaseTime = 0
            }
            captured = hit ? hit.id : null
            // la condivide con AppCursor, che gira sullo stesso cerchio all'opposto
            hover.sphere = hit || null
            hover.angle = chaseAngle
            hover.radius = hit ? hit.r * CHASE_RADIUS : 0
            // sfera catturata = cliccabile: cursore a manina
            if (!drag) document.documentElement.style.cursor = hit ? "pointer" : ""
            // il contenitore sta all'opposto del puntatore; il testo dentro compare dal buio
            // (da trasparente e scuro a pieno) e se ne va solo sfumando, senza scurirsi.
            // Compare solo quando le due sfere hanno finito di rimpicciolirsi
            const text = label.firstElementChild
            const visible = hit && (touch || tints[hit.id] > 0.95)
            if (visible) {
                // testo e posizione cambiano solo qui: finché non deve ricomparire, la
                // scritta precedente finisce di sfumare dove si trovava
                if (!labelPos) {
                    text.textContent = hit.label
                    // riparte dal buio: scura e trasparente senza passaggio, poi si
                    // legge lo stile così il cambio sotto diventa un'animazione
                    text.style.transition = "none"
                    text.style.opacity = 0
                    text.style.filter = ""
                    void text.offsetWidth
                    text.style.transition = ""
                }
                // segue il puntatore dalla parte opposta: il suo riflesso rispetto al centro
                // della sfera, dentro l'area della calamita. Centrata su quel punto.
                // Ci arriva in ritardo: recupera una parte della distanza a ogni fotogramma
                // (la stessa al secondo a 60 o 120 fps); appena comparsa parte già lì
                // Sul touch invece sta ferma, centrata sotto la sfera, appena fuori
                // dall'area sensibile (dove arriva l'alone viola)
                const lx = touch ? hit.x : 2 * hit.x - pointer.x
                const ly = touch ? hit.y + hit.r * (1 + MAGNET_RANGE) + LABEL_GAP : 2 * hit.y - pointer.y
                const now = performance.now()
                if (!labelPos) labelPos = { x: lx, y: ly }
                const k = 1 - Math.exp(-LABEL_FOLLOW * Math.min((now - labelTime) / 1000, 0.1))
                labelPos.x += (lx - labelPos.x) * k
                labelPos.y += (ly - labelPos.y) * k
                labelTime = now
                label.style.transform = `translate(${labelPos.x.toFixed(1)}px, ${labelPos.y.toFixed(1)}px) translate(-50%, ${touch ? "0" : "-50%"})`
                text.style.opacity = 1
                text.style.filter = "brightness(1)"
            } else {
                // esce solo con l'opacità: la luminosità resta piena
                text.style.opacity = 0
                labelPos = null
            }
        }

        // adatta il canvas alla finestra in pixel reali (max 2x sugli schermi retina)
        function resize() {
            const dpr = Math.min(window.devicePixelRatio || 1, 2)
            layers.forEach(({ gl, canvas: c, u }) => {
                c.width = Math.floor(c.clientWidth * dpr)
                c.height = Math.floor(c.clientHeight * dpr)
                gl.viewport(0, 0, c.width, c.height)
                gl.uniform2f(u("uRes"), c.width, c.height)
            })
            draw()
        }
        resize()
        window.addEventListener("resize", resize)

        // si ridisegna a ogni fotogramma, così la sfera segue il logo senza scatti
        // mentre la pagina scorre; la grana invece cambia solo 24 volte al secondo.
        // Con "riduci movimento" grana e luce restano ferme, la sfera segue comunque il logo
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches

        function loop(now) {
            rafId = requestAnimationFrame(loop)
            if (!reduceMotion) {
                // avanzano tutte le sfere tranne quella sotto il puntatore (dal fotogramma prima)
                const dt = now / 1000 - time
                // passaggio all'inseguimento: la stessa frazione al secondo a 60 o 120 fps
                const k = 1 - Math.exp(-TINT_SPEED * Math.min(dt, 0.1))
                // orologio per voce: se una gemella è catturata si fermano entrambe,
                // così restano opposte; l'inseguimento invece solo la catturata
                SMALL_LABELS.forEach((label, i) => {
                    if (hover.sphere?.index !== i && selected?.index !== i) sphereTimes[i] += dt
                })
                tints.forEach((tint, id) => {
                    // sul touch niente inseguimento: la sfera catturata resta ferma e intera
                    tints[id] += ((!touch && hover.sphere?.id === id ? 1 : 0) - tint) * k
                })
                // il cerchio dell'inseguimento gira solo mentre una sfera è catturata,
                // sempre più veloce (fino a CHASE_MAX_SPEED, vedi chaseSpeedAt)
                if (hover.sphere) {
                    chaseTime += Math.min(dt, 0.1)
                    chaseSpeed = chaseSpeedAt(chaseTime)
                    chaseAngle += dt * chaseSpeed * Math.PI * 2
                }
                // inerzia: lasciato il mouse il sistema continua a girare e rallenta;
                // mentre si trascina fermo la velocità si spegne in fretta, così
                // fermarsi prima di lasciare non dà la spinta
                const friction = Math.exp(-(drag ? 12 : DRAG_FRICTION) * Math.min(dt, 0.1))
                spin.yaw *= friction
                spin.pitch *= friction
                if (!drag) {
                    rotation.yaw += spin.yaw * Math.min(dt, 0.1)
                    rotation.pitch = clampPitch(rotation.pitch + spin.pitch * Math.min(dt, 0.1))
                }
                // passaggio della sfera scelta verso il centro (o di ritorno)
                const step = Math.min(dt, 0.1) / SELECT_DURATION
                progress = selectTarget ? Math.min(progress + step, 1) : Math.max(progress - step, 0)
                // secondi dal caricamento della pagina: lo stesso orologio di AppCursor,
                // così la luce sulle sfere e sul puntatore è la stessa
                time = now / 1000
                frame = Math.floor(time * FPS) % 1000
            }
            if (reduceMotion) {
                tints.forEach((tint, id) => { tints[id] = !touch && hover.sphere?.id === id ? 1 : 0 })
                progress = selectTarget
            }
            // tornata indietro del tutto: la sfera torna nella sua orbita
            if (selected && !selectTarget && progress === 0) selected = null
            // la lista compare quando la sfera è arrivata al centro e sparisce appena torna indietro
            const show = selected && selectTarget && progress === 1 ? selected.index : null
            if (show !== shown) {
                shown = show
                setOpenIndex(show)
            }
            draw()
        }
        let rafId = requestAnimationFrame(loop)

        // pulizia allo smontaggio: ferma il ciclo e libera le risorse della GPU
        return () => {
            cancelAnimationFrame(rafId)
            document.documentElement.style.cursor = ""
            window.removeEventListener("resize", resize)
            window.removeEventListener("pointermove", onPointerMove)
            document.documentElement.removeEventListener("pointerleave", onPointerLeave)
            window.removeEventListener("click", onClick)
            window.removeEventListener("pointerdown", onPointerDown)
            window.removeEventListener("pointermove", onDragMove)
            window.removeEventListener("pointerup", onPointerUp)
            window.removeEventListener("pointercancel", onPointerUp)
            document.documentElement.style.userSelect = ""
            window.removeEventListener("keydown", onKeyDown)
            layers.forEach(({ dispose }) => dispose())
        }
    }, [])

    return (
        <>
            <canvas
                ref={canvasRef}
                aria-hidden="true"
                className="fixed inset-0 -z-10 w-full h-full pointer-events-none"
            />
            {/* sfere davanti al logo: sopra l'header (z-10), sotto voce e lista (z-20) */}
            <canvas
                ref={frontRef}
                aria-hidden="true"
                className="fixed inset-0 z-[15] w-full h-full pointer-events-none"
            />
            {/* voce della sfera sotto il puntatore: posizione e testo da draw() */}
            <div
                ref={labelRef}
                aria-hidden="true"
                className="fixed left-0 top-0 z-20 pointer-events-none whitespace-nowrap text-[10px] md:text-xs xl:text-sm font-extralight leading-none tracking-wide uppercase"
            >
                <span className="block opacity-0 brightness-0 font-stretch-[125%] transition-[opacity,filter] duration-700 ease-out" />
            </div>
            {/* voce della sfera scelta con la sua lista: posizione e grandezza da draw().
                Come nella pagina, i nomi dei gruppi (.reveal-shift) finiscono a sinistra della
                lista con l'animazione (x: -100%) */}
            <div
                ref={panelRef}
                className={`fixed left-0 top-0 z-20 transition-opacity duration-500 ${openIndex === null ? "opacity-0 pointer-events-none" : "opacity-100"}`}
            >
                {openIndex !== null && (
                    <>
                        <div className="text-xs md:text-sm xl:text-base font-stretch-[125%] font-extralight leading-none tracking-wide uppercase overflow-hidden mb-4 alive">
                            <span className="word-reveal block">{SMALL_LABELS[openIndex]}</span>
                        </div>
                        {lists[openIndex] ? (
                            <AppList list={lists[openIndex].list} groupBy={lists[openIndex].groupBy} />
                        ) : (
                            // stessa struttura di AppList: nome del gruppo a sinistra, voce nella lista
                            <ul className="text-[.625rem] lg:text-xs tracking-widest grid grid-rows-1 gap-y-[1vw]">
                                {CONTACTS.map(({ label, text, url }) => (
                                    <li key={label} className="alive font-extralight leading-[1.5]">
                                        <span className="inline-block reveal-shift capitalize max-sm:text-right">{label}</span>
                                        <ul className="ul">
                                            <li>
                                                <a href={url} target={url.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" className="hover:text-zinc-50">{text}</a>
                                            </li>
                                        </ul>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </>
                )}
            </div>
        </>
    )
}
