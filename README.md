# Rust Island

Walk around the old Rust Legacy map in your browser.

## ▶ Play: https://nuffyofc.github.io/rustlegacymaponline/

No download and no account. Works on computers, phones and tablets. The first load is about 44 MB.

It is only the map: no loot and no other players in the world.

## Controls

| Key | Play | Free cam |
| --- | --- | --- |
| WASD | Walk | Move |
| Shift | Run | Faster |
| Space | Jump | Up |
| E | | Up |
| Q / C | | Down |
| Mouse wheel | | Change speed |
| 1-5 | | Jump to buildings |
| 6 | | High view |
| F | Fly | |

In both modes: `[` `]` change the time of day, `T` runs time, `M` music, `V` shows visitor numbers, `H` hides everything, `Esc` opens the menu.

### Phones and tablets

- **Left thumb:** drag to move, push to the edge to run
- **Right thumb:** drag to look around
- **Buttons:** Jump, Fly / Walk, Up, Down, and Next place (in Free cam)
- **Hide:** hides everything for screenshots; double-tap to bring it back
- **Eye icon:** shows visitor numbers
- **☰:** pause, time of day and music

## Run it locally

Opening `index.html` directly does not work, because the browser blocks the map files. Start a local server in this folder instead:

```
python -m http.server 8000
```

Then open http://localhost:8000

## Credits

Unofficial fan project, not affiliated with Facepunch Studios. The map, textures and music come from the original game and belong to their owners. Built with [three.js](https://threejs.org).
