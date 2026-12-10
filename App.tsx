// The list of examples, and one example at a time, full screen, with a way back.
import { useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { EXAMPLES, type Example } from './src/examples';
import { FrameMeter, installMeter } from './src/shared/FrameMeter';

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <Root />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Root() {
  const [open, setOpen] = useState<Example | null>(null);
  const [meter, setMeter] = useState(false);
  const toggle = () => { installMeter(); setMeter((m) => !m); };
  return (
    <>
      {open ? <Host example={open} onBack={() => setOpen(null)} /> : <List onOpen={setOpen} meter={meter} onMeter={toggle} />}
      {meter && open && <FrameMeter name={open.id} />}
    </>
  );
}

function List({ onOpen, meter, onMeter }: { onOpen: (e: Example) => void; meter: boolean; onMeter: () => void }) {
  const ins = useSafeAreaInsets();
  return (
    <View style={styles.list}>
      <StatusBar style="dark" hidden={false} />
      <ScrollView contentContainerStyle={{ paddingTop: ins.top + 24, paddingBottom: ins.bottom + 24 }}>
        <Text style={styles.heading}>Motion Examples</Text>
        <View style={styles.bar}>
          <Text style={styles.sub}>React Native · TypeGPU · Skia</Text>
          <Pressable onPress={onMeter} hitSlop={10} accessibilityRole="switch" accessibilityState={{ checked: meter }} style={[styles.meter, meter && styles.meterOn]}>
            <Text style={[styles.meterText, meter && styles.meterTextOn]}>Frames</Text>
          </Pressable>
        </View>
        {EXAMPLES.map((e, i) => (
          <Pressable key={e.id} onPress={() => onOpen(e)} style={({ pressed }) => [styles.row, i > 0 && styles.sep, pressed && styles.pressed]}>
            <Text style={styles.title}>{e.title}</Text>
            <Text style={styles.blurb}>{e.blurb}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

function Host({ example, onBack }: { example: Example; onBack: () => void }) {
  const ins = useSafeAreaInsets();
  // Android's own back: to the list, and only from there out of the app
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; }); return () => sub.remove(); }, [onBack]);
  const { Screen } = example;
  return (
    <View style={{ flex: 1 }}>
      <Screen onBack={onBack} />
      {!example.ownBack && (
        <Pressable onPress={onBack} hitSlop={12} style={[styles.back, { top: Math.max(ins.top, 12) }]}>
          <Text style={[styles.backText, example.dark && styles.backLight]}>‹ Back</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: '#FFFFFF' },
  heading: { marginHorizontal: 20, fontSize: 30, fontWeight: '700', color: '#111' },
  bar: { marginHorizontal: 20, marginTop: 4, marginBottom: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sub: { fontSize: 15, color: '#8A8A8E' },
  meter: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, borderWidth: 1, borderColor: '#D8D8DC' },
  meterOn: { backgroundColor: '#111', borderColor: '#111' },
  meterText: { fontSize: 13, fontWeight: '600', color: '#6E6E73' },
  meterTextOn: { color: '#fff' },
  row: { paddingHorizontal: 20, paddingVertical: 14 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#D8D8DC' },
  pressed: { backgroundColor: '#F2F2F5' },
  title: { fontSize: 17, fontWeight: '600', color: '#111' },
  blurb: { marginTop: 3, fontSize: 14, lineHeight: 19, color: '#6E6E73' },
  back: { position: 'absolute', left: 14, zIndex: 10, paddingVertical: 6, paddingHorizontal: 4 },
  backText: { fontSize: 16, color: '#8E8E93' },               // reads on light and on dark screens
  backLight: { color: 'rgba(255,255,255,0.7)' },
});
