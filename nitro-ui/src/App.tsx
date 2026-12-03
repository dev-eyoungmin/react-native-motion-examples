// Motion Examples on NitroUI: the list, and each example full screen on a native stack (Android's Back pops it).
import { useMemo } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { createStackNavigator, NavigationContainer, useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { EXAMPLES } from './examples'
import { device } from './shared/device'

type Routes = { List: undefined } & { [id: string]: undefined }
const Stack = createStackNavigator<Routes>()

function Row({ id, title, blurb }: { id: string; title: string; blurb: string }) {
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const tap = useMemo(() => {
    const t = new TapGestureRecognizer()
    t.onTap = () => navigation.navigate(id)
    return [t]
  }, [id, navigation])
  return (
    <View gestureRecognizers={tap} layout={{ paddingHorizontal: 24, paddingVertical: 16 }}>
      <Text fontSize={19} fontWeight="semibold">{title}</Text>
      <Text fontSize={15} color="#7A7A80" layout={{ marginTop: 4 }}>{blurb}</Text>
      <View layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 0.5 }} style={{ background: '#DDDDE2' }} />
    </View>
  )
}

function List() {
  const ins = useSafeAreaInsets()
  return (
    <ScrollView layout={{ flex: 1 }} style={{ background: '#FFFFFF' }}>
      <ScrollViewContent layout={{ paddingTop: ins.top + 24, paddingBottom: ins.bottom + 24 }}>
        <Text fontSize={34} fontWeight="bold" layout={{ marginHorizontal: 24 }}>Motion Examples</Text>
        <Text fontSize={15} color="#8A8A8E" layout={{ marginHorizontal: 24, marginTop: 4, marginBottom: 16 }}>NitroUI · TypeGPU · Skia</Text>
        {EXAMPLES.map((e) => <Row key={e.id} id={e.id} title={e.title} blurb={e.blurb} />)}
      </ScrollViewContent>
    </ScrollView>
  )
}

function Back() {
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const ins = useSafeAreaInsets()
  const tap = useMemo(() => { const t = new TapGestureRecognizer(); t.onTap = () => navigation.goBack(); return [t] }, [navigation])
  return (
    <View gestureRecognizers={tap} layout={{ position: 'absolute', top: ins.top + 4, left: 8, paddingHorizontal: 8, paddingVertical: 8 }}>
      <Text fontSize={17} color="#8A8A8E">‹ Back</Text>
    </View>
  )
}

export function App() {
  const width = device.screenWidth, height = device.screenHeight
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="List" screenOptions={{ headerShown: false }}>
        <Stack.Screen name="List" component={List} />
        {EXAMPLES.map(({ id, Component }) => (
          <Stack.Screen key={id} name={id}>
            {() => (
              <View layout={{ flex: 1 }}>
                <Component width={width} height={height} />
                <Back />
              </View>
            )}
          </Stack.Screen>
        ))}
      </Stack.Navigator>
    </NavigationContainer>
  )
}
