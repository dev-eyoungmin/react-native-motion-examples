// The list of examples, and one example at a time, full screen, with a way back.
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { EXAMPLES, type Example } from './src/examples';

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
  return open ? <Host example={open} onBack={() => setOpen(null)} /> : <List onOpen={setOpen} />;
}

function List({ onOpen }: { onOpen: (e: Example) => void }) {
  const ins = useSafeAreaInsets();
  return (
    <View style={styles.list}>
      <StatusBar style="dark" hidden={false} />
      <ScrollView contentContainerStyle={{ paddingTop: ins.top + 24, paddingBottom: ins.bottom + 24 }}>
        <Text style={styles.heading}>Motion Examples</Text>
        <Text style={styles.sub}>React Native · TypeGPU · Skia</Text>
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
  const { Screen } = example;
  return (
    <View style={{ flex: 1 }}>
      <Screen />
      <Pressable onPress={onBack} hitSlop={12} style={[styles.back, { top: Math.max(ins.top, 12) }]}>
        <Text style={[styles.backText, example.dark && styles.backLight]}>‹ Back</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: '#FFFFFF' },
  heading: { marginHorizontal: 20, fontSize: 30, fontWeight: '700', color: '#111' },
  sub: { marginHorizontal: 20, marginTop: 4, marginBottom: 20, fontSize: 15, color: '#8A8A8E' },
  row: { paddingHorizontal: 20, paddingVertical: 14 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#D8D8DC' },
  pressed: { backgroundColor: '#F2F2F5' },
  title: { fontSize: 17, fontWeight: '600', color: '#111' },
  blurb: { marginTop: 3, fontSize: 14, lineHeight: 19, color: '#6E6E73' },
  back: { position: 'absolute', left: 14, paddingVertical: 6, paddingHorizontal: 4 },
  backText: { fontSize: 16, color: '#8E8E93' },               // reads on light and on dark screens
  backLight: { color: 'rgba(255,255,255,0.7)' },
});
