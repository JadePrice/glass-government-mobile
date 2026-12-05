import React from "react";
import { Pressable, Text, View } from "react-native";
import { render, screen, fireEvent } from "@testing-library/react-native";

it("@testing-library/react-native works with the react-native mock (role, label, press)", async () => {
  const onPress = jest.fn();
  await render(
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel="Next page" onPress={onPress}>
        <Text>Next</Text>
      </Pressable>
    </View>,
  );
  await fireEvent.press(screen.getByRole("button", { name: "Next page" }));
  expect(onPress).toHaveBeenCalled();
  expect(screen.getByText("Next")).toBeTruthy();
});
