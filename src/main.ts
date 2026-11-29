import './styles.css';
import { App } from './app';
import { Hud, loadSettings } from './ui/hud';

const loader = document.getElementById('loader')!;
const fill = loader.querySelector<HTMLElement>('.loader-fill')!;
const msg = loader.querySelector<HTMLElement>('.loader-msg')!;

function fail(e: unknown) {
  console.error(e);
  msg.textContent = 'This simulation needs WebGL 2. ' + (e instanceof Error ? e.message : '');
  loader.classList.add('error');
}

async function main() {
  const settings = loadSettings();
  const params = new URLSearchParams(location.search);
  const q = params.get('quality');
  if (q === 'low' || q === 'high' || q === 'ultra') settings.quality = q;
  else if (!localStorage.getItem('solarsystem.settings.v1')) {
    // sensible default: 8K on desktop GPUs, 4K on phones/tablets
    const mobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 800;
    settings.quality = mobile ? 'high' : 'ultra';
  }
  const app = new App(document.getElementById('stage')!, document.getElementById('labels')!, settings);
  (window as unknown as { solarsystem: App }).solarsystem = app;
  await app.init((p, m) => {
    fill.style.width = `${Math.round(p * 100)}%`;
    msg.textContent = m;
  });
  const hud = new Hud(app, document.getElementById('hud')!);
  app.labels.onClick = (id) => app.focus(id);
  app.controls.onClick = (x, y) => {
    const id = app.pick(x, y);
    if (id) app.focus(id);
  };
  if (!hud.readHash()) {
    // opening shot: Earth and Moon, lit from the side
    app.focus('earth', { instant: true, distance: 42000, az: 1.25, el: 0.32 });
    app.controls.update(0);
    setTimeout(() => app.focus('earth', { distance: 26000, duration: 3 }), 400);
    // on phones keep the opening view clear; the info card opens on the next selection
    if (innerWidth < 860) setTimeout(() => document.querySelector('.info')?.classList.remove('open'), 450);
  }
  app.start();
  document.body.classList.add('ready');
  setTimeout(() => loader.remove(), 1200);
}

main().catch(fail);
