import { useEffect, useRef } from "react"

// sfondo grigio con grana da pellicola, disegnato in WebGL su un canvas fisso
// dietro alla pagina (ispirato a skylrk.com, senza la sfera al centro).
// Se WebGL non c'è, il canvas resta trasparente e si vede il bg-zinc-950 del layout

// colore di fondo: zinc-900 (#18181b) in valori da 0 a 1
const BG = [24 / 255, 24 / 255, 27 / 255]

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
uniform vec2 uRes;     // dimensioni del canvas in pixel reali
uniform float uFrame;  // fotogramma della grana in movimento
uniform vec3 uBg;      // colore di fondo
varying vec2 vUv;

// numero pseudo-casuale da 0 a 1, sempre uguale per lo stesso punto
float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
    vec2 px = floor(vUv * uRes);   // il pixel
    vec2 cell = floor(px / 2.0);   // la cella 2x2 che lo contiene: grana più grossa

    // grana fissa: metà fine e metà grossa, centrata sullo 0 (non schiarisce il fondo)
    float still = (hash(px) + hash(cell + 17.0)) * 0.5 - 0.5;

    // grana in movimento: lo stesso calcolo spostato a ogni fotogramma
    float moving = (hash(px + uFrame) + hash(cell + uFrame * 1.7)) * 0.5 - 0.5;

    gl_FragColor = vec4(uBg + still * 0.08 + moving * 0.07, 1.0);
}`

// fotogrammi al secondo della grana: bassi come una pellicola, e meno lavoro per la GPU
const FPS = 24

export default function AppBackground() {

    const canvasRef = useRef(null)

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
        gl.uniform3f(gl.getUniformLocation(program, "uBg"), ...BG)

        let frame = 0

        function draw() {
            gl.uniform1f(uFrame, frame)
            gl.drawArrays(gl.TRIANGLES, 0, 6)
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

        // con "riduci movimento" attivo la grana resta ferma: nessun ciclo di animazione
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        let rafId = null
        const start = performance.now()

        function loop(now) {
            rafId = requestAnimationFrame(loop)
            // ridisegna solo quando cambia il fotogramma (24 al secondo, non 60)
            const next = Math.floor((now - start) / 1000 * FPS) % 1000
            if (next !== frame) {
                frame = next
                draw()
            }
        }
        if (!reduceMotion) rafId = requestAnimationFrame(loop)

        // pulizia allo smontaggio: ferma il ciclo e libera le risorse della GPU
        return () => {
            cancelAnimationFrame(rafId)
            window.removeEventListener("resize", resize)
            gl.deleteBuffer(buffer)
            gl.deleteProgram(program)
            gl.deleteShader(vs)
            gl.deleteShader(fs)
        }
    }, [])

    return (
        <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="fixed inset-0 -z-10 w-full h-full pointer-events-none"
        />
    )
}
