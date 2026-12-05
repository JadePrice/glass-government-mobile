import React from "react";
import { Text, View } from "react-native";

export default function IndexScreen() {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const router = require("expo-router") as {
      Redirect?: React.ComponentType<{ href: string }>;
    };
    if (router?.Redirect) {
      const Redirect = router.Redirect;
      return <Redirect href="/(tabs)/meetings" />;
    }
  } catch {
    // Safe fallback outside Expo Router runtime (e.g. Jest unit tests)
  }

  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Text>Glass Government</Text>
    </View>
  );
}
