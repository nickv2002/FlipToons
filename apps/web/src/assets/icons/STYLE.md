# FlipToons animal icons — style guide

One look for every card: a chunky die-cut toon sticker. Flat colour, plum outline, thin white edge (which is what keeps the dark animals visible in dark mode).

Icons are drawn small, on cards especially, so the animal must be recognisable at 18px. `fox`, `bee`, `goldfish` and `eagle` are the four that set the look; start a new icon by looking at them. `cardIcons.test.ts` checks the template and the palette against this file.

## File template (exact; the test checks it)

`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" stroke-linejoin="round" stroke-linecap="round"><use href="#a" stroke="#fff" stroke-width="9"/><use href="#a" stroke="#2d1746" stroke-width="5"/><g id="a">` ...shapes... `</g></svg>`

How it works: the group is drawn three times. The two `<use>` copies put a white edge and a plum outline around everything in the group that has NO stroke attribute of its own. So:

- Filled shapes with no `stroke`: get the outline and white edge automatically, on the outside only. Never draw the outer contour yourself.
- Two such shapes that touch merge into one silhouette. Where one part must read as in front of another (a head over a body), give the front shape `stroke="#2d1746" stroke-width="2.5"`. If that front shape is also part of the outer contour, put an identical copy with no stroke just before it, or the outline and white edge will miss it.
- Thin limbs (antennae, insect legs, bird legs): `<path fill="none" d="..."/>` with no stroke attributes. It comes out as a plum line 5 wide with a white edge.
- Inner detail lines (mouth, wing veins): `fill="none" stroke="#2d1746" stroke-width="2.5"`. Few of them.
- Markings (belly, stripes, shade) sit inside the shape they mark. They can run right up to its edge but not past it: anything that pokes out grows its own outline. Give markings `stroke="none"` if they sit exactly on the edge.

## Drawing rules

- Keep shapes inside 5..59 on both axes, and fill it: the longest side should run nearly edge to edge.
- One pose per kind. Mammals: head only, facing front, symmetrical about x=32. Birds: head and chest, facing right. Insects, fish, reptiles and anything else whose head alone says nothing: whole body, facing right. Leave this rule when the body is what identifies the animal (a camel's hump, a peacock's tail), not otherwise.
- Exaggerate the ONE feature that names the animal; drop the rest. About 8 to 16 shapes. Nothing smaller than 2.5 units.
- Eyes: `<ellipse rx="3.4" ry="4.2" fill="#2d1746"/>` plus a white `<circle r="1.3" fill="#fff"/>` at up-left (-1.1,-1.5). Two for a front view, 9 to 12 either side of x=32 as the head allows; one for a side view. On dark fur put the eye on a lighter patch, or on a `#ffc83d` or `#fff` ellipse about 1.5 larger.
- Shading: flat only. One shade shape per main part, using that colour's shade from the palette, on the lower right (or lower edge for a front view).
- Friendly and calm: small smile or none. No eyebrows, tongues, teeth, props, text or scenery, unless that is how you tell the animal.
- No gradients, filters, opacity, classes, text, or embedded images. One decimal place at most. Aim for under 2000 bytes, since the build inlines every icon into the JavaScript bundle.

## Palette (only these)

| colour                            | base    | shade   |
| --------------------------------- | ------- | ------- |
| ink (outline, eyes, noses)        | #2d1746 |         |
| white                             | #ffffff | #dfe3f0 |
| cream                             | #fff1d6 | #f0d3a8 |
| yellow                            | #ffc83d | #eb9a1c |
| orange                            | #ff8a2b | #e0601a |
| red                               | #f04e4e | #c22f45 |
| pink                              | #ffa3b8 | #e8718f |
| purple                            | #a077e8 | #7048c8 |
| blue                              | #4da6ff | #2b74d6 |
| pale blue (insect wings)          | #cdeaff | #9ccbf2 |
| teal                              | #3ecfc0 | #1f9c99 |
| green                             | #7ccf4a | #469c3a |
| tan                               | #dca26a | #b87845 |
| brown                             | #a8683c | #7a4527 |
| grey                              | #aab1c8 | #7d84a0 |
| charcoal (black fur and feathers) | #5d5579 | #453d60 |

Use the colour people expect of the animal, at its most saturated. Lookalikes must differ in silhouette AND colour.
