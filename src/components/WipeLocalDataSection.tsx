import React, { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { getAppDb } from "../data/db";
import { wipeAllLocalData } from "../data/dossiers";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";
import { StatusText } from "./StatusText";

/**
 * "Wipe all local data" with its confirmation. Lives in Settings, away from
 * the everyday actions in the Saved tab. Other tabs re-read their data when
 * they come back into focus.
 */
export function WipeLocalDataSection() {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies } = useTheme();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const wipe = async () => {
    setBusy(true);
    try {
      const db = await getAppDb();
      await wipeAllLocalData(db);
      setFeedback("All local dossiers, bookmarks, favorites and offline downloads have been wiped.");
    } catch {
      setFeedback("Could not wipe everything. Try again.");
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  };

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.rule, borderRadius: radii.radius },
      ]}
    >
      <Text
        accessibilityRole="header"
        style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}
      >
        Data on this device
      </Text>
      <Text style={[styles.body, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        Removes dossiers, bookmarks, favorites, starred bodies and offline files. The catalog downloads again next time
        you open Library.
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Wipe all local data"
        accessibilityHint="Opens a confirmation dialog to remove all saved dossiers, bookmarks, and offline files."
        onPress={() => setConfirmOpen(true)}
        style={[
          styles.button,
          minTouchTargetStyle,
          { borderColor: status["bad-border"], backgroundColor: status["bad-bg"], borderRadius: radii.radius },
        ]}
      >
        <Text style={[styles.buttonText, { color: status["bad-ink"], fontFamily: fontFamilies.display }]}>
          Wipe all local data
        </Text>
      </Pressable>
      {feedback ? (
        <StatusText
          style={[styles.body, { color: colors.ink, fontFamily: fontFamilies.display }]}
        >
          {feedback}
        </StatusText>
      ) : null}

      <Modal visible={confirmOpen} transparent animationType="fade" onRequestClose={() => setConfirmOpen(false)}>
        <View style={styles.backdrop}>
          <View
            accessibilityViewIsModal
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.rule, borderRadius: radii.radius },
            ]}
          >
            <Text
              accessibilityRole="header"
              style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}
            >
              Wipe all local data?
            </Text>
            <Text style={[styles.body, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
              This permanently removes all dossiers, bookmarks, favorites, starred bodies, and offline PDF files from
              this device. Export your dossiers JSON first if you want a backup.
            </Text>
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel wipe"
                accessibilityHint="Closes the dialog without deleting any local data."
                onPress={() => setConfirmOpen(false)}
                style={[
                  styles.button,
                  minTouchTargetStyle,
                  { borderColor: colors.rule, backgroundColor: colors["surface-sunk"], borderRadius: radii.radius },
                ]}
              >
                <Text style={[styles.buttonText, { color: colors.ink, fontFamily: fontFamilies.display }]}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Wipe everything on this device"
                accessibilityHint="Permanently deletes all local dossiers, bookmarks, favorites, and offline files."
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={() => {
                  void wipe();
                }}
                style={[
                  styles.button,
                  minTouchTargetStyle,
                  { borderColor: status["bad-border"], backgroundColor: status["bad-bg"], borderRadius: radii.radius },
                ]}
              >
                <Text style={[styles.buttonText, { color: status["bad-ink"], fontFamily: fontFamilies.display }]}>
                  Wipe everything
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  card: { borderWidth: 1, padding: 14, gap: 10 },
  heading: { fontSize: 16, fontWeight: "700" },
  body: { fontSize: 14, lineHeight: 20 },
  button: { borderWidth: 1, paddingHorizontal: 14, justifyContent: "center", alignItems: "center", alignSelf: "flex-start" },
  buttonText: { fontSize: 15, fontWeight: "700" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 24 },
  modalCard: { borderWidth: 1, padding: 18, gap: 12 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "flex-end" },
});
