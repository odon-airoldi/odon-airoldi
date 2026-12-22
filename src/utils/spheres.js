// sfere dello sfondo: misure, luce e orbite delle sfere piccole.
// Le usano AppBackground (per disegnarle e capire quando il puntatore ci passa sopra)
// e AppCursor (il puntatore è una sfera grande come le piccole, con la stessa luce)

// raggio della sfera grande rispetto al lato più corto della finestra
export const SPHERE_RADIUS = 0.42

// sfere piccole: una per voce, raggio rispetto alla sfera grande, secondi per un giro
// (ognuna ha poi la sua velocità, un po' diversa)
export const SMALL_LABELS = ["Core stack", "Selected works", "Education", "Experience", "Contact"]
export const SMALL_SIZE = 0.13
// due sfere gemelle per voce, sullo stesso anello in posizioni opposte: quando una è
// dietro (e non si può catturare), l'altra è davanti
export const SMALL_COUNT = SMALL_LABELS.length * 2
const SMALL_PERIOD = 60
// inclinazione della vista: la sfera grande si guarda un po' dall'alto (radianti),
// così gli anelli orizzontali si vedono come ellissi e non come linee piatte
const VIEW = 0.3
// distanza tra gli anelli (radianti di latitudine)
const RING_GAP = 0.35
// prospettiva: distanza dell'occhio dal centro della sfera grande, in raggi della sfera.
// Ogni punto a profondità z si vede in scala D / (D - z): più vicino = più grande e più
// lontano dal centro. Più basso = prospettiva più forte
const PERSPECTIVE = 4

// stato condiviso tra AppBackground (lo scrive a ogni fotogramma) e AppCursor (lo legge):
// sphere = sfera piccola catturata dal puntatore (o null), vedi capturedSphere;
// angle = dove si trova lei sul cerchio dell'inseguimento (il puntatore sta all'opposto);
// radius = raggio di quel cerchio in pixel CSS
export const hover = { sphere: null, angle: 0, radius: 0 }

// inseguimento: quando il puntatore cattura una sfera, la sfera (che diventa bianca) e il
// puntatore (che resta viola) si rimpiccioliscono e girano sullo stesso cerchio, centrato
// dove la sfera si è fermata, uno all'opposto dell'altra.
// Grandezza durante l'inseguimento (1 = normale), raggio del cerchio rispetto al raggio
// della sfera e giri al secondo
export const CHASE_SCALE = 0.5
export const CHASE_RADIUS = 0.5
export const CHASE_SPEED = 0.4
// finché la sfera resta catturata la rotazione accelera fino a una velocità massima
// in CHASE_RAMP secondi, non in modo lineare: parte piano, accelera e rallenta
// l'aumento vicino al massimo (ease in-out cubica)
export const CHASE_RAMP = 5
export const CHASE_MAX_SPEED = 1.2
export function chaseSpeedAt(seconds) {
    const k = Math.min(seconds / CHASE_RAMP, 1)
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
    return CHASE_SPEED + (CHASE_MAX_SPEED - CHASE_SPEED) * e
}

// calamita: quando il puntatore arriva a questa distanza dal bordo di una sfera
// piccola (in raggi della sfera), la sfera lo "cattura": il puntatore viola la
// raggiunge e le gira intorno, lei diventa viola, si ferma e mostra la sua voce
export const MAGNET_RANGE = 1

// sfera catturata dal puntatore (x, y in pixel CSS): la più vicina tra quelle nella
// metà davanti (dietro sono quasi trasparenti) entro MAGNET_RANGE, altrimenti null
// current = id della sfera già catturata: finché il puntatore resta nella sua area
// resta lei, anche se passa vicino o sopra un'altra (niente salti avanti e indietro)
export function capturedSphere(pointer, spheres, current = null) {
    const held = current !== null && spheres[current]
    if (held && Math.hypot(pointer.x - held.x, pointer.y - held.y) - held.r < held.r * MAGNET_RANGE) return held
    let best = null
    let bestDistance = Infinity
    spheres.forEach((sphere) => {
        if (sphere.fade < 0.5) return
        const d = Math.hypot(pointer.x - sphere.x, pointer.y - sphere.y)
        if (d - sphere.r < sphere.r * MAGNET_RANGE && d < bestDistance) {
            best = sphere
            bestDistance = d
        }
    })
    return best
}

// raggio della sfera grande in pixel CSS
export function bigRadius() {
    return Math.min(window.innerWidth, window.innerHeight) * SPHERE_RADIUS
}

// luce, uguale per tutte le sfere: un punto luce fermo a sinistra, a 60° dal davanti
// (più verso il lato che verso il davanti): illumina il lato sinistro e lascia in ombra il destro.
// Posizione: angolo dal davanti (radianti: 0 = davanti, -π/2 = di lato a sinistra)
// e quanto in alto
const LIGHT_SIDE = -Math.PI / 3
const LIGHT_HEIGHT = 0.2

// direzione verso la luce [x, y, z]: x verso destra, y verso l'alto, z verso chi guarda
export function lightDir() {
    const x = Math.sin(LIGHT_SIDE)
    const z = Math.cos(LIGHT_SIDE)
    const length = Math.hypot(x, LIGHT_HEIGHT, z)
    return [x / length, LIGHT_HEIGHT / length, z / length]
}

// opacità secondo la profondità: piena per tutta la metà davanti, cala man mano che
// si va oltre la metà posteriore (z < 0), fino al 10% dietro
function depthFade(z) {
    const k = Math.min(Math.max((z + 0.7) / 0.7, 0), 1)
    const s = k * k * (3 - 2 * k) // smoothstep
    return 0.1 + (1 - 0.1) * s
}

// posizione delle sfere piccole intorno al centro (cx, cy) in pixel CSS.
// times: i secondi di orbita di ogni sfera (uno per sfera: ognuna ha il suo orologio,
// che si ferma quando il puntatore ci passa sopra)
// (y verso il basso, come nella pagina). Ognuna gira da sinistra a destra su un anello
// orizzontale alla sua latitudine, come i paralleli di un globo, sulla superficie della
// sfera grande di raggio R. Restituisce x, y, raggio r, profondità z (1 davanti, -1
// dietro) e opacità fade.
// Per ogni voce le due gemelle: stesso anello e stesso orologio (times ha un valore
// per voce), mezzo giro di distanza. id = posizione nella lista (voce * 2 + gemella),
// index = numero della voce.
// rotation = rotazione data trascinando col mouse: yaw intorno all'asse verticale,
// pitch che si aggiunge all'inclinazione della vista (radianti)
export function smallSpheres(times, cx, cy, R, rotation = { yaw: 0, pitch: 0 }) {
    const view = VIEW + rotation.pitch
    const count = SMALL_LABELS.length
    return SMALL_LABELS.flatMap((label, i) => [0, 1].map((twin) => {
        const speed = 1 + i * 0.17
        const a = times[i] / SMALL_PERIOD * Math.PI * 2 * speed + i * 2.4 + twin * Math.PI
        const lat = (i - (count - 1) / 2) * RING_GAP
        // punto sull'anello (y verso l'alto), girato intorno all'asse verticale (yaw),
        // poi la vista dall'alto (inclinazione + pitch)
        const rx = Math.cos(lat) * Math.cos(a)
        const vy = Math.sin(lat)
        const rz = Math.cos(lat) * Math.sin(a)
        const vx = rx * Math.cos(rotation.yaw) - rz * Math.sin(rotation.yaw)
        const vz = rx * Math.sin(rotation.yaw) + rz * Math.cos(rotation.yaw)
        const y = vy * Math.cos(view) - vz * Math.sin(view)
        const z = vy * Math.sin(view) + vz * Math.cos(view)
        // prospettiva vera: posizione e grandezza divise per la distanza dall'occhio.
        // La posizione è normalizzata su z = 0 (ai lati le sfere toccano il bordo della
        // grande), il raggio su z = 1 (davanti grandi come SMALL_SIZE)
        const scale = PERSPECTIVE / (PERSPECTIVE - z)
        return {
            label,
            index: i,
            id: i * 2 + twin,
            x: cx + vx * R * scale,
            y: cy - y * R * scale, // nella pagina la y va verso il basso
            r: R * SMALL_SIZE * scale * (PERSPECTIVE - 1) / PERSPECTIVE,
            z,
            fade: depthFade(z),
        }
    }))
}
