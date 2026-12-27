import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Stack } from 'expo-router';

import { SettingsProvider, exitButton, stackOptions } from '../../Integrations';

// A link that opens one of the other screens directly still has the first
// screen of this stack under it.
export const unstable_settings = {
  anchor: 'index',
};

// The native stack of the page "Navigation and gestures": a screen that is
// pushed, a native modal screen and a native form sheet.
export default function NavigationLayout() {
  return (
    <SettingsProvider>
      <GestureHandlerRootView style={styles.root}>
        <Stack screenOptions={stackOptions}>
          <Stack.Screen
            name="index"
            options={{
              title: 'Navigation and gestures',
              headerLeft: exitButton,
            }}
          />
          <Stack.Screen name="pushed" options={{ title: 'Pushed screen' }} />
          <Stack.Screen
            name="modal-screen"
            options={{ title: 'Modal screen', presentation: 'modal' }}
          />
          <Stack.Screen
            name="form-sheet"
            // A form sheet takes its height from its content, and Android
            // shows no header in one: the screen says what it is itself.
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: 'fitToContents',
              headerShown: false,
            }}
          />
        </Stack>
      </GestureHandlerRootView>
    </SettingsProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
