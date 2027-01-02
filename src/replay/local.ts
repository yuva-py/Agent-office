// The replay on its own, for `npm run replay`. The deployed office has no such page.
import '../styles.css';
import recording from './demo.json';
import { mountReplay } from './replay';

const motionButton = document.getElementById('motion-toggle') as HTMLButtonElement;
const query = window.matchMedia('(prefers-reduced-motion: reduce)');
let reduced = query.matches;

const replay = mountReplay(document.getElementById('replay') as HTMLElement, recording, {
  reducedMotion: reduced,
});

function setMotion(value: boolean): void {
  reduced = value;
  motionButton.textContent = reduced ? 'Play room motion' : 'Pause room motion';
  document.documentElement.dataset.motion = reduced ? 'reduced' : 'active';
  replay.setReducedMotion(reduced);
}

motionButton.addEventListener('click', () => setMotion(!reduced));
query.addEventListener('change', () => setMotion(query.matches));
setMotion(reduced);
