# Israel Geography

Part 2 of Old Testament Geography for **Old Testament Literature** at Cedarville University. Part 1, the Fertile Crescent, lives at [ane-geography](https://millerc-ot.github.io/ane-geography/). This part is the land itself: Dan to Beersheba, the five strips, the regions, the roads, two elevation cutaways, and a 3D terrain.

Students open it in a browser. Nothing is collected. Quiz progress and badges stay in `localStorage` on that device.

The required core is short and is what the quiz covers. **Go deeper** (journeys, history, Jerusalem, photographs) is labeled optional and is never quizzed.

## Edit the lesson

Wording, places, quiz blurbs, and journey notes live in [`src/data/content.js`](src/data/content.js). The comment at the top explains how to add a place.

Photographs are Chris Miller's. A caption is that photo's description. Only the one core photo for a site opens from a map pin. The rest load when a student opens Go deeper → Photos.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`. The Vite base is `/israel-geography/`, which is where GitHub Pages serves it. `npm run verify` checks that quiz places exist and that Jerusalem sits in the Judah region.

## GitHub Pages

https://millerc-ot.github.io/israel-geography/

`.github/workflows/pages.yml` builds `dist/` and deploys it on every push to `main`. Pages should use GitHub Actions as the source.

## Map data

Relief, the elevation grid, and the cross sections come from [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Terrarium encoding): a composite of NASA SRTM, GMTED2010, and ETOPO1. `scripts/build_terrain.py` downloads those tiles and writes `public/basemap/` plus `src/data/waters.js`, `profiles.js`, and `frame.js`. The site build does not need to rerun that script. Lake shores and the Jordan are smoothed teaching shapes traced on that terrain.

Miles and feet in the cutaway and the story journeys are measured on that model. Where a lecture slide uses a round number, the lesson text keeps the round number.
