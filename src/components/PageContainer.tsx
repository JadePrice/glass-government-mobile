import React from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { useLayout } from "../theme/useLayout";

export interface PageContainerProps {
  children: React.ReactNode;
  /** Use narrow readable prose width (760dp) instead of wide content width (1120dp). */
  prose?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Centered responsive container that bounds prose or grid content on medium/wide
 * viewports while filling compact screens edge-to-edge.
 */
export function PageContainer({ children, prose = false, style }: PageContainerProps) {
  const layout = useLayout();
  return (
    <View
      style={[
        {
          width: "100%",
          maxWidth: prose ? layout.proseMaxWidth : layout.contentMaxWidth,
          alignSelf: "center",
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
