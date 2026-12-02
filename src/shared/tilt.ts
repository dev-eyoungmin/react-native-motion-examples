import { Platform } from 'react-native';
import { Accelerometer } from 'expo-sensors';

// iOS reports which way gravity pulls (upright: y = -1), Android what holds the phone up (y = +1)
const SIGN = Platform.OS === 'android' ? -1 : 1;
/** gravity across the phone, in g: x to its right, y up it, z out of its screen. The same way round on both platforms */
export function onTilt(everyMs: number, f: (x: number, y: number, z: number) => void) {
  Accelerometer.setUpdateInterval(everyMs);
  return Accelerometer.addListener(({ x, y, z }) => f(SIGN * x, SIGN * y, SIGN * z));
}
