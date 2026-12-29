# Offhour

A walk-in 3D clothing store that runs in the browser. Four rooms, seventeen pieces: walk through the doors, turn each piece around, zoom in to the fabric, change the colour and add it to a bag.

**Live:** https://sandyhedrick.github.io/offhour/

Built with [three.js](https://threejs.org) and [Vite](https://vite.dev), with no UI framework.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev       # development server
npm run build     # static site in dist/
npm run preview   # serve the build locally
```

Every push to `main` builds the site and publishes it to GitHub Pages (`.github/workflows/deploy.yml`).

## Where things are

| Path | What it holds |
| --- | --- |
| `src/catalog.js` | Brand name, rooms, products, prices, colours, checkout link. Start here. |
| `src/rooms.js` | Room layouts, figures (`CAST`), lights and camera stops |
| `src/gallery.js` | Renderer, walking, door transitions, turn and zoom |
| `src/main.js`, `src/style.css` | Interface: product panel, bag, piece list |
| `src/materials.js`, `src/relight.js` | Fabric shading, and light that stays correct while a piece turns |
| `src/post.js` | Lens effects: chromatic aberration, bloom, depth of field |
| `src/models.js`, `src/unpack.js` | Loading and unpacking of models and light data |
| `src/dev.js` | Development helpers, left out of the production build |
| `public/` | Finished models, baked light, textures and product images |
| `tools/`, `blender/` | Scripts that make everything in `public/` |

`CHECKOUT_URL` in `src/catalog.js` is empty, so the bag works but payment is not connected.

## Changing the store

Prices, text and links need no extra step. The rest is generated and committed, so these commands are only needed after a change:

| Change | Then run |
| --- | --- |
| A colour | `await dev.thumbs()` in the browser console of the dev server |
| A room, light or figure position | `npm run make:light`, then `dev.thumbs()` |
| A garment pattern in `blender/patterns.py` | `npm run make:garments`, then `make:light` and `dev.thumbs()` |
| Figures, heads, shoes or rail garments | `npm run make:figures`, then `make:light` |

### How the clothes are made

1. `blender/patterns.py` holds flat sewing patterns in real measurements, and the weight and stiffness of each fabric.
2. `tools/drape.mjs` sews the pieces together around the figure and lets the cloth fall until it rests.
3. `blender/finish.py` adds thickness, hems, collars and seams, and writes the model.

This part needs Blender 5.3 in its default Windows folder, Git Bash, and the source files in `blender/assets` (not in this repository):

```bash
node tools/polyhaven.mjs   # scanned furniture, plants, stone and fabric
for n in mannequin mannequin_f head_m head_f head_w shoes; do
  node tools/bin2obj.mjs $n blender/assets/$n.obj
done
```

## Credits

Furniture, plants, stone and surface scans: [Poly Haven](https://polyhaven.com) (CC0). Typefaces: Bodoni Moda and Hanken Grotesk (SIL Open Font License).
