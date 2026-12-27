import { Stack } from 'expo-router';

// The page of the demos has no header of its own, and the page with
// navigation has a stack of its own inside this one.
export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
