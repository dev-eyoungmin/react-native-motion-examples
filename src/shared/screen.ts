import { Dimensions, PixelRatio, Platform } from 'react-native';

const MOST = 2.7e6;                                    // pixels of a 1080 x 2400 screen, and a little
/** how many pixels a point of a full-screen canvas is drawn at: the screen's own, but on Android, where a screen may have
 *  nearly twice as many as its GPU can fill in time, no more than a 1080 x 2400 one has. The compositor scales it up */
export function pixelScale(): number {
  const pr = PixelRatio.get();
  if (Platform.OS !== 'android') return pr;
  const { width, height } = Dimensions.get('window');
  return Math.min(pr, Math.sqrt(MOST / (width * height)));
}
