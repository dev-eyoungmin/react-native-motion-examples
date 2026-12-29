import type { ComponentType } from 'react';
import BrassPlayer from './brass-player';
import BubbleMachine from './bubble-machine';
import { CalendarBrush, CalendarHolds, CalendarLasso, CalendarLens } from './calendar-ink';
import Crumple from './crumple';
import Dandelion from './dandelion';
import DiveLog from './dive-log';
import FlakeTree from './flake-tree';
import FogGlass from './fog-glass';
import Groove from './groove';
import HoneyPull from './honey-pull';
import InkBrush from './ink-brush';
import JellyKeys from './jelly-keys';
import JellyPad from './jelly-pad';
import JellyPress from './jelly-press';
import KeyPoints from './key-points';
import LightsOn from './lights-on';
import ParcelReplay from './parcel-replay';
import ParticleMorph from './particle-morph';
import SleighCard from './sleigh-card';
import SoapFilm from './soap-film';
import TreeRefresh from './tree-refresh';
import WallClimber from './wall-climber';

export type Example = {
  id: string;
  title: string;
  /** one line: what the finger does and what happens */
  blurb: string;
  /** the example is dark: the back control is drawn light */
  dark?: boolean;
  /** the screen has a back button of its own, so the list's is not drawn over it */
  ownBack?: boolean;
  Screen: ComponentType<{ onBack: () => void }>;
};

export const EXAMPLES: Example[] = [
  { id: 'bubble-machine', title: 'Bubble Machine', blurb: 'Press the button: the machine blows soap bubbles that drift up. Touch one to burst it.', dark: true, Screen: BubbleMachine },
  { id: 'particle-morph', title: 'Particle Morph', blurb: 'A painting breaks into 230,400 particles that gather into the Eiffel Tower, Pisa or Big Ben.', dark: true, Screen: ParticleMorph },
  { id: 'flake-tree', title: 'Flake Tree', blurb: 'From above, falling snow draws a snowflake. Then the view swings down: it is a Christmas tree of toy bricks. Pinch to look closer, tap to shake the snow off.', dark: true, Screen: FlakeTree },
  { id: 'ink-brush', title: 'Ink Brush', blurb: 'A brush paints in ink on wet paper: an ensō, bamboo, an orchid, a landscape. Paint with your finger too.', Screen: InkBrush },
  { id: 'fog-glass', title: 'Fog Glass', blurb: 'A fogged-up bus window on a rainy night. Drag to squeegee it clear, shake off the water.', dark: true, Screen: FogGlass },
  { id: 'crumple', title: 'Crumple', blurb: 'Hold a row and it crumples into a paper ball. Flick it into the bin to delete.', Screen: Crumple },
  { id: 'groove', title: 'Groove', blurb: 'Tap a track: the list bends, closes into rings and becomes the record. Turn it by hand, tap a band, pull in the next playlist.', Screen: Groove },
  { id: 'brass-player', title: 'Brass Player', blurb: 'A music player built as a music box. Press Play, turn the cylinder by hand, tilt the phone.', Screen: BrassPlayer },
  { id: 'soap-film', title: 'Soap Film', blurb: 'An undo toast that is a soap film: it drains as time runs out and bursts. Tilt or stir it.', dark: true, Screen: SoapFilm },
  { id: 'jelly-press', title: 'Jelly Press', blurb: 'A Send button made of jelly: quick taps bounce off, a slow press sinks through and sends.', Screen: JellyPress },
  { id: 'honey-pull', title: 'Honey Pull', blurb: 'Pull to refresh with a honey bridge that stretches, snaps and drips.', Screen: HoneyPull },
  { id: 'jelly-pad', title: 'Jelly Pad', blurb: 'A number pad whose digits fly out as jelly and stick together into one amount.', Screen: JellyPad },
  { id: 'jelly-keys', title: 'Jelly Keys', blurb: 'A keyboard whose letters fly out as jelly, join into the word and set when you hit space.', Screen: JellyKeys },
  { id: 'wall-climber', title: 'Wall Climber', blurb: 'Throw a sticky jelly man at the wall, then peel him off like a sticker.', Screen: WallClimber },
  { id: 'lights-on', title: 'Lights On', blurb: 'Pull the brass cord to light up a Christmas tree and its room. Pull again to switch it off.', dark: true, Screen: LightsOn },
  { id: 'tree-refresh', title: 'Tree Refresh', blurb: 'Pull down the inbox to light the Christmas tree. It turns while new mail arrives.', dark: true, Screen: TreeRefresh },
  { id: 'dandelion', title: 'Dandelion', blurb: 'A dandelion clock against the low sun, at 1/25 speed. Drag to blow: the seeds let go one by one, downwind first. Fog folds the parachutes.', dark: true, Screen: Dandelion },
  { id: 'parcel-replay', title: 'Parcel Replay', blurb: 'A store’s tracking page. Tap Replay trip: the parcel runs its trip again on the map at one steady clock, and where it waited, it stands still while the hours count up.', ownBack: true, Screen: ParcelReplay },
  { id: 'key-points', title: 'Key Points', blurb: 'A news story. Tap Key points: three phrases are highlighted and lift out of the story as its summary. Tap a line and it flies back to where it was said.', ownBack: true, Screen: KeyPoints },
  { id: 'calendar-lasso', title: 'Calendar Lasso', blurb: 'A week calendar. Draw a rough loop over the days you mean: the ink shrinks into the free times inside it, ready to share.', ownBack: true, Screen: CalendarLasso },
  { id: 'calendar-holds', title: 'Calendar Holds', blurb: 'The times offered to Mina sit on the week as wet ink. Her pick comes in: tap Book and it sets into a meeting while the other holds dry off.', ownBack: true, Screen: CalendarHolds },
  { id: 'calendar-brush', title: 'Calendar Brush', blurb: 'Pick a routine at the bottom and brush it across the week: it slides off the events in its way and settles into a block on every free day.', ownBack: true, Screen: CalendarBrush },
  { id: 'calendar-lens', title: 'Calendar Lens', blurb: 'Drag an event and hold still: the time under your finger stretches threefold, so you can drop it to the 5 minutes.', ownBack: true, Screen: CalendarLens },
  { id: 'dive-log', title: 'Dive Log', blurb: 'A dive’s log page. A pixel diver jumps off the boat, splashes in and swims the logged depth profile while the time, depth and tank pressure follow. Tap the sea to dive again.', ownBack: true, Screen: DiveLog },
  { id: 'sleigh-card', title: 'Sleigh Card', blurb: 'A holiday card. Type your name and tap done: a pen letters it in gold ink, the gold fills the reindeer pressed into the card, and the team gallops off past the moon and lands home again.', dark: true, Screen: SleighCard },
];
