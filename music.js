// Background music: loops the local track in data/music.
export async function startMusic($) {
  const r = await fetch('data/music/tracks.json').catch(() => null);
  if (!r || !r.ok) return null;                 // no local tracks: leave the controls hidden
  const tracks = await r.json();
  if (!tracks.length) return null;
  const audio = new Audio();
  audio.loop = tracks.length === 1; $('next').hidden = audio.loop;
  let i = 0, on = true, failed = 0;
  const show = () => {
    $('music').textContent = on ? 'Mute' : 'Music';
    $('track').textContent = on ? (audio.paused ? 'click to start music' : tracks[i].name) : 'music off';
  };
  const load = n => { i = (n + tracks.length) % tracks.length; audio.src = 'data/music/' + tracks[i].file; };
  // browsers refuse sound until the page is clicked or a key is pressed, so a refused start is retried then
  const play = () => { if (on) audio.play().then(() => { failed = 0; }, () => {}).finally(show); };
  const next = () => { load(i + 1); play(); };
  const toggle = () => { on = !on; if (on) play(); else audio.pause(); show(); };
  const volume = v => { audio.volume = v * v; };   // squared so the slider feels even to the ear
  audio.addEventListener('ended', next);
  audio.addEventListener('playing', show);
  audio.addEventListener('error', () => { if (++failed < tracks.length) next(); else { on = false; show(); } });
  $('music').addEventListener('click', e => { toggle(); e.target.blur(); });
  $('next').addEventListener('click', e => { on = true; next(); e.target.blur(); });
  $('volume').addEventListener('input', e => volume(+e.target.value));
  $('volume').addEventListener('change', e => e.target.blur());
  const wake = e => { if (audio.paused && !e.target.closest?.('#sound')) play(); };
  addEventListener('pointerdown', wake); addEventListener('click', wake); addEventListener('touchend', wake); addEventListener('keydown', wake);
  volume(+$('volume').value); load(0); $('sound').hidden = false; show(); play();
  return { audio, toggle, next, tracks };
}
