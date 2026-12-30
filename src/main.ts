import './styles.css';
import { startGate } from './gate';

void startGate(window, () => import('./office'));
