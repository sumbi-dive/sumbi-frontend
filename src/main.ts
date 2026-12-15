import { Application } from 'pixi.js';
import { Game } from './dive/game';
import './style.css';

async function boot() {
  const app = new Application();
  await app.init({
    resizeTo: window,
    background: 0x58c4d8,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio, 2),
  });
  document.getElementById('sea')!.appendChild(app.canvas);
  new Game(app, document.getElementById('ui')!);
}

void boot();
