import { useEffect, useRef } from "react"
import { CHASE_SCALE, SMALL_SIZE, bigRadius, hover, lightDir } from "../utils/spheres"

// puntatore a forma di sfera, come le sfere piccole dello sfondo ma violet-600:
// stessa grandezza, stesso bordo sfumato, ombreggiata dalla stessa luce
// e la stessa grana. È un piccolo canvas WebGL sopra la pagina che insegue il mouse.
// Funziona come una calamita: entrando nell'area intorno a una sfera piccola
// (MAGNET_RANGE in utils/spheres.js) il puntatore la cattura. Lei diventa bianca
// (in AppBackground), entrambe si rimpiccioliscono e si inseguono girando sullo
// stesso cerchio, una all'opposto dell'altra; il puntatore resta viola.
// Solo con un mouse (pointer: fine): sul touch non c'è un puntatore da inseguire.
// Il cursore del sistema resta visibile

// violet-600 (#7c3aed)
const VIOLET = [124 / 255, 58 / 255, 237 / 255]
// luminosità del lato in luce (le sfere piccole usano 0.7; qui meno, per tenere il viola)
const BRIGHT = 0.3
// sfumatura del bordo, come le sfere piccole
const SOFT = 0.4
const FPS = 24
// ritardo: quanto in fretta la sfera raggiunge il mouse (più alto = più vicina)
const FOLLOW = 8
// velocità con cui si rimpicciolisce e torna grande, come la sfera catturata
const TINT_SPEED = 8
// calamita: quanto più veloce del normale inseguimento raggiunge il cerchio
const MAGNET_BOOST = 2.5

const vertexShader = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
}`

const fragmentShader = `
precision highp float;
uniform float uFrame;  // fotogramma della grana in movimento
uniform vec3 uViolet;
uniform vec3 uLight;   // direzione verso la luce (3D), come sullo sfondo
varying vec2 vUv;

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
    vec2 d = vUv * 2.0 - 1.0;   // da -1 a 1: 1 = bordo della sfera
    float n = length(d);

    // sfera vera, come sullo sfondo: chiara sul lato in luce, scura su quello opposto
    float m = min(n, 1.0);
    vec3 N = vec3(d, sqrt(1.0 - m * m));
    // stesso contrasto delle sfere dello sfondo (CONTRAST_FROM 0.35)
    float g = pow(smoothstep(0.35, 1.0, dot(N, uLight) * 0.5 + 0.5), 1.4);
    // la sfera è piena anche in ombra (come le sfere piccole): il lato in ombra è il
    // viola scurito, così si vede tutta la forma
    float alpha = smoothstep(1.0, ${SOFT.toFixed(2)}, n);
    vec3 lit = mix(uViolet, vec3(1.0), ${BRIGHT.toFixed(2)});
    vec3 col = mix(uViolet * 0.5, lit, g);

    // grana come sullo sfondo
    vec2 px = floor(gl_FragCoord.xy);
    vec2 cell = floor(px / 2.0);
    float still = (hash(px) + hash(cell + 17.0)) * 0.5 - 0.5;
    float moving = (hash(px + uFrame) + hash(cell + uFrame * 1.7)) * 0.5 - 0.5;
    col += still * 0.08 + moving * 0.07;

    // il canvas lavora con alpha premoltiplicata
    gl_FragColor = vec4(col * alpha, alpha);
}`

export default function AppCursor() {

    const canvasRef = useRef(null)

    useEffect(() => {
        if (!window.matchMedia("(pointer: fine)").matches) return

        const canvas = canvasRef.current
        const gl = canvas.getContext("webgl", { premultipliedAlpha: true })
        if (!gl) return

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

        const buffer = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
        const aPos = gl.getAttribLocation(program, "aPos")
        gl.enableVertexAttribArray(aPos)
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

        const uFrame = gl.getUniformLocation(program, "uFrame")
        const uLight = gl.getUniformLocation(program, "uLight")
        gl.uniform3f(gl.getUniformLocation(program, "uViolet"), ...VIOLET)
        gl.clearColor(0, 0, 0, 0)

        // grande come una sfera piccola davanti (raggio pieno, vedi utils/spheres.js)
        let size = 0
        function resize() {
            size = Math.round(bigRadius() * SMALL_SIZE * 2)
            const dpr = Math.min(window.devicePixelRatio || 1, 2)
            canvas.style.width = canvas.style.height = `${size}px`
            canvas.width = canvas.height = Math.round(size * dpr)
            gl.viewport(0, 0, canvas.width, canvas.height)
        }
        resize()
        window.addEventListener("resize", resize)

        // pointer: dove si trova il mouse; pos: dove sta la sfera, che lo insegue
        let pointer = null
        let pos = null
        const onMove = (e) => {
            pointer = { x: e.clientX, y: e.clientY }
            // la prima volta la sfera compare subito sul puntatore
            if (!pos) pos = { ...pointer }
            canvas.style.opacity = 1
        }
        const onLeave = () => {
            pointer = null
            canvas.style.opacity = 0
        }
        window.addEventListener("pointermove", onMove)
        document.documentElement.addEventListener("pointerleave", onLeave)

        // con "riduci movimento": niente ritardo, cambio di colore immediato, luce e grana ferme
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches

        let scale = 1
        // durante l'inseguimento: distanza dal punto esatto sul cerchio, che si
        // riduce a zero (così ad alta velocità la sfera non taglia verso l'interno)
        let offset = null
        let frame = 0
        let last = performance.now()

        let rafId = requestAnimationFrame(function loop(now) {
            rafId = requestAnimationFrame(loop)
            if (!pos) return

            // la frazione recuperata dipende dal tempo passato,
            // così la velocità è la stessa a 60 o 120 fotogrammi al secondo
            const dt = Math.min((now - last) / 1000, 0.1)
            last = now
            const tint = reduceMotion ? 1 : 1 - Math.exp(-TINT_SPEED * dt)

            const hit = hover.sphere
            let target = pointer
            let speed = FOLLOW

            if (hit) {
                // sfera catturata: il puntatore va sul cerchio dell'inseguimento,
                // all'opposto della sfera (angolo + mezzo giro), e la insegue
                const angle = hover.angle + Math.PI
                target = { x: hit.x + Math.cos(angle) * hover.radius, y: hit.y + Math.sin(angle) * hover.radius }
                speed = FOLLOW * MAGNET_BOOST
            }

            const k = reduceMotion ? 1 : 1 - Math.exp(-speed * dt)
            if (hit) {
                // inseguimento: la sfera sta sul cerchio, nello stesso punto calcolato
                // per la bianca; all'inizio parte da dove si trovava e lo raggiunge
                // riducendo la distanza, non inseguendo un punto che gira (che con la
                // rotazione veloce la terrebbe su un cerchio più stretto)
                if (!offset) offset = { x: pos.x - target.x, y: pos.y - target.y }
                offset.x -= offset.x * k
                offset.y -= offset.y * k
                pos.x = target.x + offset.x
                pos.y = target.y + offset.y
            } else if (target) {
                offset = null
                pos.x += (target.x - pos.x) * k
                pos.y += (target.y - pos.y) * k
            } else {
                offset = null
            }
            // catturato: grande uguale alla sfera bianca (il suo raggio, che con la
            // prospettiva cambia con la profondità, ridotto come lei di CHASE_SCALE)
            const chaseScale = hit ? hit.r * CHASE_SCALE / (size / 2) : 1
            scale += (chaseScale - scale) * tint
            canvas.style.transform = `translate(${(pos.x - size / 2).toFixed(1)}px, ${(pos.y - size / 2).toFixed(1)}px) scale(${scale.toFixed(3)})`

            // secondi dal caricamento della pagina, come AppBackground; la grana
            // cambia 24 volte al secondo
            const time = reduceMotion ? 0 : now / 1000
            if (!reduceMotion) frame = Math.floor(time * FPS) % 1000
            gl.uniform3f(uLight, ...lightDir())
            gl.uniform1f(uFrame, frame)
            gl.clear(gl.COLOR_BUFFER_BIT)
            gl.drawArrays(gl.TRIANGLES, 0, 6)
        })

        return () => {
            cancelAnimationFrame(rafId)
            window.removeEventListener("resize", resize)
            window.removeEventListener("pointermove", onMove)
            document.documentElement.removeEventListener("pointerleave", onLeave)
            gl.deleteBuffer(buffer)
            gl.deleteProgram(program)
            gl.deleteShader(vs)
            gl.deleteShader(fs)
        }
    }, [])

    return (
        // sopra alla pagina, non riceve il puntatore; invisibile finché il mouse non si muove
        <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="fixed left-0 top-0 z-[100] pointer-events-none opacity-0"
        />
    )
}
