# Any Drum

![Any Drum](preview.jpg)

Draw a closed shape in the browser and play it as a drum. The page works out how a skin stretched over that exact outline would vibrate, and makes the sound from the answer.

## Run it

```
npm install
npm run build
npm test
```

`site/` is the whole thing: plain files with relative paths and local fonts, no network calls. Serve it with any static server (web workers do not start from `file://`), or copy the folder into another site.

## How it works

1. `src/shape.js` cleans the drawn line, rejects open, crossing, tiny and thin ones, and packs a drum into the page address.
2. `src/mesh.js` fills the outline with triangles, much finer near inward corners.
3. `src/solve.js` solves `-laplace(u) = lambda u` with a fixed edge: quadratic finite elements, sparse Cholesky, block Lanczos on the inverse. It returns the 64 lowest tones and runs in a web worker.
4. `src/sound.js` turns them into sound. Each tone is a decaying sine. Its strength is the value of its shape where the stick lands, softened by the width of the stick.
5. `src/view.js` draws the skin from the same 64 shapes. The lines on it are contour lines of its real height. Sand moves where the skin shakes and stops where it does not.

"Twin one" and "Twin two" are the pair Gordon, Webb and Wolpert found in 1992: different shapes with exactly the same tones. The solver is not told this. Each gets its own irregular mesh, so the match on screen is a real result.

## How accurate

Largest error over all 64 tones unless it says otherwise. `npm test` prints these.

| Shape | Compared with | Error in frequency |
| --- | --- | --- |
| Circle | Bessel zeros | 0.033 % (0.034 % with 400 corners instead of 96) |
| Square | exact formula | 0.033 % |
| 2 by 1 rectangle | exact formula | 0.036 % |
| 1.7 by 0.6 rectangle | exact formula | 0.037 % |
| L shape, lowest tone only | eigenvalue 9.63972 | 9.64014, which is 0.0043 % in the eigenvalue |
| Twin one against twin two | each other | 0.0028 % |
| Twin one, first five tones | reference values quoted from memory, source not yet confirmed | 0.0023 % |

A person hears a difference in pitch from about 0.3 %. The rendered sound of a hit has its spectrum peaks where the solver says, to the 0.1 Hz steps of the test, for all 28 tones that stand far enough apart to check.

## Keys

`A S D F G H J K` hit eight spots. With the skin focused, the arrow keys move the stick and Enter or space hits. `1` to `4` play the drums in the beat. The arrow keys on the tone strip step through pure tones; Escape goes back to all of them.

## Limits

- An ideal skin: no air inside or outside, no stiffness, no shell. Real drums shift their lowest tones because of the air.
- Every drawing is scaled to the same area. Use the size slider, not a bigger drawing, for a lower drum.
- Only 64 tones, so a hard stick on a big drum sounds rounder than it would in a room. The loss per skin material and the level of each tone in air are plausible settings, not measurements.
- The twins share their tones, not the strength of each tone, which depends on where each is hit.
- The motion is slowed until the lowest tone swings once in two seconds, and it fades on its own scale.
- A drawing is kept as at most 96 corners.
- A link holds one drum and its settings, not the beat.
