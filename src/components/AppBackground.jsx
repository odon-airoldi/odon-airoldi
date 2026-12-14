import { useEffect, useRef } from "react"
import { CHASE_RADIUS, CHASE_SCALE, CHASE_SPEED, SMALL_LABELS, bigRadius, capturedSphere, hover, lightDir, smallSpheres } from "../utils/spheres"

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
// (colore, grandezza e distanza dal centro; più alto = più rapido)
const TINT_SPEED = 8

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
#define SMALL_COUNT ${SMALL_LABELS.length}
uniform vec2 uRes;     // dimensioni del canvas in pixel reali
uniform float uFrame;  // fotogramma della grana in movimento
uniform vec3 uBg;      // colore di fondo
uniform vec3 uCore;    // colore della sfera (il lato in luce lo schiarisce)
uniform vec2 uCenter;  // centro della sfera, in pixel reali dal basso a sinistra
uniform float uRadius; // raggio della sfera in pixel reali
uniform vec3 uLight;   // direzione verso la luce (3D), uguale per tutte le sfere
// sfere piccole: x, y (pixel reali dal basso a sinistra), raggio, opacità
uniform vec4 uSmall[SMALL_COUNT];
// quanto ogni sfera piccola è bianca (0 = grigia, 1 = bianca): quella catturata
uniform float uTint[SMALL_COUNT];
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

// sfera morbida: ombreggiata come una sfera vera da un punto luce, col bordo sfumato
// (nessun contorno netto); il lato in ombra si dissolve nel fondo o resta visibile (shade).
// c = centro e r = raggio in pixel reali, light = direzione verso la luce,
// core = colore della sfera, bright = quanto il lato in luce va verso il bianco,
// amount = presenza (0 = invisibile), soft = da dove parte la sfumatura del bordo
// (frazione del raggio: più basso = più sfumata), shade = quanto il lato in ombra
// resta visibile (0 = si scioglie nel fondo, 1 = colore della sfera scurito)
vec3 sphere(vec3 bg, vec2 p, vec2 c, float r, vec3 light, vec3 core, float bright, float amount, float soft, float shade) {
    vec2 d = (p - c) / r;   // 1 = bordo della sfera
    float n = length(d);

    // sfera vera: normale della superficie in questo punto (z = altezza della semisfera).
    // Luce morbida (half-lambert): 1 dove la superficie guarda la luce, 0 dalla parte
    // opposta, con un passaggio largo. Il lato in ombra si scioglie nel fondo
    float m = min(n, 1.0);
    vec3 N = vec3(d, sqrt(1.0 - m * m));
    float s = dot(N, light) * 0.5 + 0.5;
    vec3 lit = mix(core, vec3(1.0), bright);
    // contrasto: la metà poco illuminata (s < CONTRAST_FROM) resta tutta in ombra, il
    // passaggio verso la luce è più corto e la parte più vicina alla luce più chiara
    // ombra: con shade = 0 si scioglie nel fondo, con shade = 1 è il colore della sfera
    // scurito, così anche il lato in ombra si vede e la sfera tiene la sua forma
    vec3 dark = mix(bg, core * SHADOW_DARK, shade);
    vec3 body = mix(dark, lit, pow(smoothstep(CONTRAST_FROM, 1.0, s), 1.4));

    // bordo sfumato: il disco svanisce da soft fino al bordo
    float edge = smoothstep(1.0, soft, n);
    return mix(bg, body, edge * amount);
}

// sfumatura del bordo delle sfere piccole: più larga che sulla grande (0.7), perché
// su un raggio piccolo la stessa proporzione sarebbe di pochi pixel e sembrerebbe netta
#define SMALL_SOFT 0.2
// luminosità del lato in luce delle sfere piccole
#define SMALL_BRIGHT 0.7

void main() {
    vec2 p = vUv * uRes;

    // sfera grande dietro al logo
    vec3 col = sphere(uBg, p, uCenter, uRadius, uLight, uCore, 0.25, 1.0, 0.7, 0.0);

    // sfere piccole sugli anelli intorno alla sfera grande
    // quella catturata dal puntatore passa al bianco
    for (int i = 0; i < SMALL_COUNT; i++) {
        vec3 core = mix(uCore, vec3(1.0), uTint[i]);
        col = sphere(col, p, uSmall[i].xy, uSmall[i].z, uLight, core, SMALL_BRIGHT, uSmall[i].w, SMALL_SOFT, 1.0);
    }

    vec2 px = floor(vUv * uRes);   // il pixel
    vec2 cell = floor(px / 2.0);   // la cella 2x2 che lo contiene: grana più grossa

    // grana fissa: metà fine e metà grossa, centrata sullo 0 (non schiarisce il fondo)
    float still = (hash(px) + hash(cell + 17.0)) * 0.5 - 0.5;

    // grana in movimento: lo stesso calcolo spostato a ogni fotogramma
    float moving = (hash(px + uFrame) + hash(cell + uFrame * 1.7)) * 0.5 - 0.5;

    gl_FragColor = vec4(col + still * 0.08 + moving * 0.07, 1.0);
}`

// fotogrammi al secondo della grana: bassi come una pellicola, e meno lavoro per la GPU
const FPS = 24

export default function AppBackground() {

    const canvasRef = useRef(null)
    // voce della sfera sotto il puntatore
    const labelRef = useRef(null)

    useEffect(() => {
        const canvas = canvasRef.current
        const gl = canvas.getContext("webgl")
        if (!gl) return

        // compila i due shader e li unisce in un programma
        function compile(type, source) {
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
            return
        }
        gl.useProgram(program)

        // i 6 vertici dei due triangoli (coordinate da -1 a 1 = tutto il canvas)
        const buffer = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
        const aPos = gl.getAttribLocation(program, "aPos")
        gl.enableVertexAttribArray(aPos)
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

        const uRes = gl.getUniformLocation(program, "uRes")
        const uFrame = gl.getUniformLocation(program, "uFrame")
        const uCenter = gl.getUniformLocation(program, "uCenter")
        const uRadius = gl.getUniformLocation(program, "uRadius")
        const uLight = gl.getUniformLocation(program, "uLight")
        const uSmall = gl.getUniformLocation(program, "uSmall")
        const smallData = new Float32Array(SMALL_LABELS.length * 4)
        const uTint = gl.getUniformLocation(program, "uTint")
        // inseguimento di ogni sfera piccola, da 0 a 1: va verso 1 quando è catturata
        // e torna a 0 quando il puntatore la lascia. Regola insieme colore (bianco),
        // grandezza e distanza dal centro del cerchio
        const tints = new Float32Array(SMALL_LABELS.length)
        // angolo della sfera catturata sul cerchio dell'inseguimento
        let chaseAngle = 0
        let captured = null
        gl.uniform3f(gl.getUniformLocation(program, "uBg"), ...BG)
        gl.uniform3f(gl.getUniformLocation(program, "uCore"), ...SPHERE)

        let frame = 0
        let time = 0
        // orologio di ogni sfera piccola: avanza col tempo, ma si ferma finché il
        // puntatore è sopra quella sfera, così lei resta ferma e poi riparte da lì
        const sphereTimes = SMALL_LABELS.map(() => 0)

        // posizione del puntatore (pixel CSS), null quando è fuori dalla finestra
        let pointer = null
        const onPointerMove = (e) => { pointer = { x: e.clientX, y: e.clientY } }
        const onPointerLeave = () => { pointer = null }
        window.addEventListener("pointermove", onPointerMove)
        document.documentElement.addEventListener("pointerleave", onPointerLeave)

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

            gl.uniform2f(uCenter, cx * dpr, (h - cy) * dpr)
            gl.uniform1f(uRadius, R * dpr)
            gl.uniform3f(uLight, ...lightDir())

            // posizioni sulle orbite; la catturata in più si sposta sul cerchio
            // dell'inseguimento e si rimpicciolisce, in proporzione a tints
            const spheres = smallSpheres(sphereTimes, cx, cy, R)
            spheres.forEach((sphere, i) => {
                const t = tints[i]
                const x = sphere.x + Math.cos(chaseAngle) * sphere.r * CHASE_RADIUS * t
                const y = sphere.y + Math.sin(chaseAngle) * sphere.r * CHASE_RADIUS * t
                const r = sphere.r * (1 - (1 - CHASE_SCALE) * t)
                smallData.set([x * dpr, (h - y) * dpr, r * dpr, sphere.fade], i * 4)
            })
            gl.uniform4fv(uSmall, smallData)
            gl.uniform1fv(uTint, tints)

            gl.uniform1f(uFrame, frame)
            gl.drawArrays(gl.TRIANGLES, 0, 6)

            showLabel(spheres)
        }

        // voce: compare accanto alla sfera catturata dal puntatore (entro l'area della
        // calamita, vedi utils/spheres.js)
        function showLabel(spheres) {
            const label = labelRef.current
            const hit = pointer && capturedSphere(pointer, spheres)
            // appena catturata, la sfera parte dal lato opposto al puntatore, che arriva
            // dal suo lato: così l'inseguimento comincia senza scatti
            if (hit && hit.label !== captured) {
                chaseAngle = Math.atan2(hit.y - pointer.y, hit.x - pointer.x)
            }
            captured = hit ? hit.label : null
            // la condivide con AppCursor, che gira sullo stesso cerchio all'opposto
            hover.sphere = hit || null
            hover.angle = chaseAngle
            hover.radius = hit ? hit.r * CHASE_RADIUS : 0
            if (hit) {
                if (label.textContent !== hit.label) label.textContent = hit.label
                label.style.transform = `translate(${(hit.x + hit.r * 1.1).toFixed(1)}px, ${hit.y.toFixed(1)}px) translateY(-50%)`
                label.style.opacity = 1
            } else {
                label.style.opacity = 0
            }
        }

        // adatta il canvas alla finestra in pixel reali (max 2x sugli schermi retina)
        function resize() {
            const dpr = Math.min(window.devicePixelRatio || 1, 2)
            canvas.width = Math.floor(canvas.clientWidth * dpr)
            canvas.height = Math.floor(canvas.clientHeight * dpr)
            gl.viewport(0, 0, canvas.width, canvas.height)
            gl.uniform2f(uRes, canvas.width, canvas.height)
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
                // passaggio di colore: la stessa frazione al secondo a 60 o 120 fps
                const k = 1 - Math.exp(-TINT_SPEED * Math.min(dt, 0.1))
                SMALL_LABELS.forEach((label, i) => {
                    const hovered = hover.sphere?.label === label
                    if (!hovered) sphereTimes[i] += dt
                    tints[i] += ((hovered ? 1 : 0) - tints[i]) * k
                })
                // il cerchio dell'inseguimento gira solo mentre una sfera è catturata
                if (hover.sphere) chaseAngle += dt * CHASE_SPEED * Math.PI * 2
                // secondi dal caricamento della pagina: lo stesso orologio di AppCursor,
                // così la luce sulle sfere e sul puntatore è la stessa
                time = now / 1000
                frame = Math.floor(time * FPS) % 1000
            }
            if (reduceMotion) {
                SMALL_LABELS.forEach((label, i) => { tints[i] = hover.sphere?.label === label ? 1 : 0 })
            }
            draw()
        }
        let rafId = requestAnimationFrame(loop)

        // pulizia allo smontaggio: ferma il ciclo e libera le risorse della GPU
        return () => {
            cancelAnimationFrame(rafId)
            window.removeEventListener("resize", resize)
            window.removeEventListener("pointermove", onPointerMove)
            document.documentElement.removeEventListener("pointerleave", onPointerLeave)
            gl.deleteBuffer(buffer)
            gl.deleteProgram(program)
            gl.deleteShader(vs)
            gl.deleteShader(fs)
        }
    }, [])

    return (
        <>
            <canvas
                ref={canvasRef}
                aria-hidden="true"
                className="fixed inset-0 -z-10 w-full h-full pointer-events-none"
            />
            {/* voce della sfera sotto il puntatore: posizione e testo da draw() */}
            <div
                ref={labelRef}
                aria-hidden="true"
                className="fixed left-0 top-0 z-20 pointer-events-none opacity-0 transition-opacity duration-300 whitespace-nowrap text-xs md:text-sm xl:text-base font-stretch-[125%] font-extralight leading-none tracking-wide uppercase"
            />
        </>
    )
}
