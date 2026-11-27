// react-native-webgpu first, as a bare import: it installs navigator.gpu, and a Release bundle (inline requires) would
// otherwise only load it on first use, after the GPU is asked for
import 'react-native-webgpu';
import { registerRootComponent } from 'expo';
import App from './App';

registerRootComponent(App);
