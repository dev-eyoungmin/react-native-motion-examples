import { AppState } from 'react-native';

/** whether the app is in front. Away from it a frame loop should do nothing: iOS does not let it use the GPU (a frame
 *  submitted then loses the device), and Android has taken the canvas's surface away */
export function watchActive(onChange?: (active: boolean) => void) {
  // (not 'inactive': on iOS that is a banner or Control Center over the app, which still shows it, moving)
  const front = (s: string | null | undefined) => s !== 'background';
  const w = { active: front(AppState.currentState), stop: () => sub.remove() };
  const sub = AppState.addEventListener('change', (s) => { const a = front(s); if (a !== w.active) { w.active = a; onChange?.(a); } });
  return w;
}
