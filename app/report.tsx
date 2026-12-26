import React, { useEffect, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { appVersionLabel } from "../src/appInfo";
import { getAppDb } from "../src/data/db";
import { recentErrors, type LoggedError } from "../src/diagnostics/errorLog";
import { buildReport, reportMailto } from "../src/diagnostics/report";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../src/theme/ThemeContext";
import { useLayout } from "../src/theme/useLayout";
import { StatusText } from "../src/components/StatusText";

/** Settings, Report a problem. Shows the whole report; only the person sends it. */
export default function ReportScreen() {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies, activeButtonStyle } = useTheme();
  const layout = useLayout();
  const [what, setWhat] = useState("");
  const [includeDetails, setIncludeDetails] = useState(true);
  const [errors, setErrors] = useState<LoggedError[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAppDb()
      .then(recentErrors)
      .then((list) => {
        if (active) setErrors(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const report = buildReport({
    what,
    details: includeDetails
      ? { app: appVersionLabel(), os: `${Platform.OS} ${String(Platform.Version)}`, errors }
      : null,
  });

  const email = async () => {
    setNotice(null);
    try {
      await Linking.openURL(reportMailto(report));
    } catch {
      setNotice("No email app could be opened. Use Share to send the report another way.");
    }
  };

  const share = async () => {
    setNotice(null);
    try {
      await Share.share({ message: report });
    } catch {
      setNotice("The report could not be shared.");
    }
  };

  const heading = [styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }];
  const note = [styles.note, { color: colors["ink-soft"], fontFamily: fontFamilies.body }];
  const button = [
    styles.button,
    minTouchTargetStyle,
    { borderColor: colors.rule, backgroundColor: colors.surface, borderRadius: radii.radius },
  ];
  const buttonText = [styles.buttonText, { color: colors.ink, fontFamily: fontFamilies.display }];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors["page-bg"] }}
      contentContainerStyle={[
        styles.container,
        { maxWidth: layout.proseMaxWidth, width: "100%", alignSelf: "center" },
      ]}
      // Keep the buttons reachable while the keyboard is open.
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
    >
      <Text accessibilityRole="header" style={heading}>
        What went wrong?
      </Text>
      <Text style={note}>
        Say what you were doing and what happened. Leave out anything private. The app sends nothing by itself: you send
        the report from your own email app.
      </Text>
      <TextInput
        multiline
        value={what}
        onChangeText={setWhat}
        accessibilityLabel="What went wrong"
        style={[
          styles.input,
          {
            color: colors.ink,
            borderColor: colors.rule,
            backgroundColor: colors.surface,
            borderRadius: radii.radius,
            fontFamily: fontFamilies.body,
          },
        ]}
      />

      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Include technical details"
        accessibilityHint="Adds the app version, system version and recent app errors."
        accessibilityState={{ checked: includeDetails }}
        onPress={() => setIncludeDetails((v) => !v)}
        style={[button, includeDetails ? activeButtonStyle.container : null]}
      >
        <Text style={[buttonText, includeDetails ? activeButtonStyle.text : null]}>
          {includeDetails ? "Technical details: On" : "Technical details: Off"}
        </Text>
      </Pressable>

      <Text accessibilityRole="header" style={heading}>
        What will be sent
      </Text>
      <View style={[styles.preview, { borderColor: colors.rule, backgroundColor: colors["surface-sunk"], borderRadius: radii.radius }]}>
        <Text selectable style={[styles.previewText, { color: colors.ink, fontFamily: fontFamilies.mono }]}>
          {report}
        </Text>
      </View>

      <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel="Email report" onPress={() => void email()} style={button}>
          <Text style={buttonText}>Email report</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Share the report" onPress={() => void share()} style={button}>
          <Text style={buttonText}>Share</Text>
        </Pressable>
      </View>
      {notice ? (
        <StatusText style={note}>
          {notice}
        </StatusText>
      ) : null}
    </ScrollView>
  );
}

const baseStyles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  heading: { fontSize: 17, fontWeight: "700" },
  note: { fontSize: 14, lineHeight: 20 },
  input: { borderWidth: 1, padding: 12, fontSize: 16, minHeight: 120, textAlignVertical: "top" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  button: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10, justifyContent: "center", alignSelf: "flex-start" },
  buttonText: { fontSize: 14, fontWeight: "700" },
  preview: { borderWidth: 1, padding: 12 },
  previewText: { fontSize: 13, lineHeight: 19 },
});
