# Mars Mission Control

![The rover at sunset in Jezero Crater](docs/images/sunset.jpg)

**You don't drive. You plan.** You are mission control for a rover in Jezero Crater. You plan its commands, send them, wait out the delay, and find out whether the rover made it.

Real terrain from HiRISE (NASA/JPL/University of Arizona), real physics, nuclear power (MMRTG) and batteries, and the cycle of the Martian day. It all runs in the browser.

The game is playable from this repository; a public link is coming soon.

| | |
| --- | --- |
| ![Planning a sol: the route, the hazards and the battery forecast](docs/images/plan.jpg) | ![The dust storm behind the rover](docs/images/storm.jpg) |
| ![The rover from above](docs/images/rover.jpg) | ![Wheels, suspension and tracks](docs/images/wheels.jpg) |

A panorama taken by the rover during a mission:

![360 degree panorama made of 30 pictures](docs/images/panorama.jpg)

## Getting started

You need [Node.js](https://nodejs.org) 20.19 or later (22.12 or later on version 22).

```bash
npm install
npm run dev
```

Then open the address shown in the terminal.

Play on a computer, in a browser with WebGPU (a recent Chrome, Edge or Safari); otherwise WebGL2 is used automatically.

## The game

- **Terrain.** 2x2 km of Jezero at 1 m resolution. Inside the HiRISE strip (about 8x21 km) the relief is measured; outside it, the crater, its rim and the
  mountains on the horizon come from the 20 m CTX elevation model by the USGS. The ground is made up only beyond the coverage of that model
  (more than 29 km to the west and 46 km to the south).
- **Rover.** Six wheels on a rocker-bogie suspension, slipping and sinking in dark sand, rolling over beyond about 30° of side slope, leaving tracks and dust.
- **A sol.** Click on the ground to prepare the plan; a see-through rover shows what should happen. Send the commands before the radio window closes: the rover
  carries them out on its own, and the report compares the forecast with what really happened.
- **Power.** Battery and nuclear generator, motors to heat in the morning, photos to send during the two orbiter passes. If the battery is
  below 25% at 17:00, the rover enters safe mode and a sol is lost.
- **Rover vision.** Navcam, Hazcam and Mastcam-Z panorama pictures are taken from where the rover really stands. Their depth makes the hazard map (M), which suggests a
  safe route. Where the rover has taken no photos, rocks and soft sand stay unknown: tall rocks stop the rover, sharp ones wear down its wheels.
- **Missions.** First sol, The ridge, Before the storm, and an endless Exploration.

Three ways to play, chosen in the menu. The missions, the rules and the simulation are the same:

- **Live view:** you watch the rover carry out the plan, and you can try driving it yourself.
- **At the wheel:** no plan and no delay. You drive the rover to the target yourself, dodge rocks and sand, and give the other orders along the way.
- **Real operations:** you only give orders. The rover works out of sight, and you learn how it went when its data reaches Earth.

## Controls

Click marks a point, drag moves the view, the right button rotates, the wheel zooms, WASD moves, Shift is faster, Q/E rotate, H shows the overview, M the hazard map,
`+` and `-` change the speed of time (up to x600 in Real operations), C switches between cinematic and chase camera, N mutes the sound,
Esc pauses the mission and leads back to the main menu.
At the wheel: WASD drives the rover, G switches between rover and camera, C is the chase camera, M shows the hazards on the ground.
Free driving (live view only): G to start and drive with WASD, G again to switch to the camera, R sets the rover upright, Esc goes back to the mission.

Development: `?shot=hero`, `?shot=dusk`, `?shot=day` and `?shot=orbit` are fixed views; `?dtm=0` uses procedural terrain. Screenshots are in `docs/screenshots/`.

## How it is made

- **Three.js on WebGPU**, with WebGL2 as a fallback. Terrain, sky, storm and tracks are custom shaders written in TSL.
- **One height function.** Drawing, physics, rocks and camera all read the same ground, so the wheels touch what you see.
- **Terrain.** Three nested maps (1 m, 8 m and 64 m per sample) drawn in a single call by a quadtree with morphing. Heights are packed without loss to half their size (`tools/relief.py`).
- **Physics.** Rapier moves the body; wheels, suspension, soil and rocks are solved separately at a fixed step, so the result is the same at x1 and at x600.
- **Forecast.** A quick approximate model of the same rover and soil, limited to what the rover has seen. That gap is the game.
- **Vision.** The rover's photos are real renders from its cameras; their depth becomes the hazard map.
- **Storm.** A volume of dust, marched through for every pixel.
- **Sound.** Generated in the browser with Web Audio: no audio files.
- **Languages.** English, Spanish, Italian, German and French, from the button in the top right corner.

`npm run build` writes the static site to `dist/` (about 33 MB to download the first time).

Built with [Claude Code](https://claude.com/claude-code). The working notes, `CLAUDE.md` and `docs/`, are in Italian.

## Credits

- Rover 3D model: NASA/JPL-Caltech (nasa3d.arc.nasa.gov)
- HiRISE DTM and orthoimages: NASA/JPL-Caltech/University of Arizona
- Crater and horizon: Mars 2020 Science Investigation CTX DEM Mosaic, USGS Astrogeology (CTX images: NASA/JPL-Caltech/MSSS)
- Scanned rocks and soil materials: Poly Haven (CC0)
- Draco decoder: Google (Apache License 2.0)

This is an independent project. It is not affiliated with, sponsored or endorsed by NASA or JPL.

## License

The code is released under the [MIT License](LICENSE). The license does not cover the rover model, the terrain data, the scanned materials and the Draco decoder:
they belong to their authors, listed above, and keep their own terms.
