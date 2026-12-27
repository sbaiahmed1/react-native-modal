import { Stack } from 'expo-router';

// A link that opens the navigation page directly still has the page of the
// demos under it to go back to.
export const unstable_settings = {
  anchor: 'index',
};

// The page of the demos has no header of its own, and the page with
// navigation has a stack of its own inside this one.
export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
