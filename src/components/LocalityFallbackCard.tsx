import React from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import type { FoiaAgencyTemplate } from "../data/foiaRequests";
import { minTouchTargetStyle, useScaledStyles, useTheme } from "../theme/ThemeContext";

export interface LocalityFallbackCardProps {
  jurisdiction: string;
  template: FoiaAgencyTemplate;
  portalUrl?: string | null;
  onDraftRequest: () => void;
  onOpenPortal?: (url: string) => void;
}

export function LocalityFallbackCard({
  jurisdiction,
  template,
  portalUrl,
  onDraftRequest,
  onOpenPortal,
}: LocalityFallbackCardProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies, activeButtonStyle } = useTheme();

  const trimmedPortalUrl = portalUrl?.trim() ? portalUrl.trim() : null;
  const custodianEmail = template.custodian_email?.trim()
    ? template.custodian_email.trim()
    : null;
  const responseUnit = template.response_business_days === 1 ? "business day" : "business days";
  const responseWindow = `${template.response_business_days} ${responseUnit}`;

  const handleOpenPortal = () => {
    if (!trimmedPortalUrl) return;
    if (onOpenPortal) {
      onOpenPortal(trimmedPortalUrl);
      return;
    }
    void Linking.openURL(trimmedPortalUrl);
  };

  return (
    <View
      testID="locality-fallback-card"
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.rule,
          borderRadius: radii.radius,
        },
      ]}
    >
      <View style={styles.header}>
        <Text
          style={[
            styles.eyebrow,
            { color: colors["ink-soft"], fontFamily: fontFamilies.mono },
          ]}
        >
          {jurisdiction.toUpperCase()} · PUBLIC RECORDS FALLBACK
        </Text>
        <Text
          accessibilityRole="header"
          style={[
            styles.agencyName,
            { color: colors.ink, fontFamily: fontFamilies.display },
          ]}
        >
          {template.agency_name}
        </Text>
        <Text
          style={[
            styles.description,
            { color: colors["ink-soft"], fontFamily: fontFamilies.body },
          ]}
        >
          Live meetings are unavailable for this locality. You can request records directly from the
          custodian below.
        </Text>
      </View>

      <View
        style={[
          styles.metaBox,
          {
            backgroundColor: colors["surface-sunk"],
            borderColor: colors.rule,
            borderRadius: radii.radius,
          },
        ]}
      >
        <View style={styles.metaRow}>
          <Text
            style={[
              styles.metaLabel,
              { color: colors["ink-soft"], fontFamily: fontFamilies.body },
            ]}
          >
            Statute
          </Text>
          <Text
            style={[
              styles.metaValue,
              { color: colors.ink, fontFamily: fontFamilies.mono },
            ]}
          >
            {template.statute_cite}
          </Text>
        </View>

        <View style={styles.metaRow}>
          <Text
            style={[
              styles.metaLabel,
              { color: colors["ink-soft"], fontFamily: fontFamilies.body },
            ]}
          >
            Typical response
          </Text>
          <Text
            style={[
              styles.metaValue,
              { color: colors.ink, fontFamily: fontFamilies.body },
            ]}
          >
            {responseWindow}
          </Text>
        </View>

        {custodianEmail ? (
          <View style={styles.metaRow}>
            <Text
              style={[
                styles.metaLabel,
                { color: colors["ink-soft"], fontFamily: fontFamilies.body },
              ]}
            >
              Custodian email
            </Text>
            <Text
              selectable
              style={[
                styles.metaValue,
                { color: colors.ink, fontFamily: fontFamilies.mono },
              ]}
            >
              {custodianEmail}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Draft records request"
          accessibilityHint={`Starts a public records request to ${template.agency_name}.`}
          onPress={onDraftRequest}
          style={[
            styles.primaryBtn,
            minTouchTargetStyle,
            activeButtonStyle.container,
            { borderRadius: radii.radius },
          ]}
        >
          <Text
            style={[
              styles.primaryBtnText,
              activeButtonStyle.text,
              { fontFamily: fontFamilies.display },
            ]}
          >
            Draft records request
          </Text>
        </Pressable>

        {trimmedPortalUrl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Official Portal"
            accessibilityHint={`Opens the official portal for ${template.agency_name}.`}
            onPress={handleOpenPortal}
            style={[
              styles.secondaryBtn,
              minTouchTargetStyle,
              {
                backgroundColor: colors.surface,
                borderColor: colors.rule,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.secondaryBtnText,
                { color: colors.link, fontFamily: fontFamilies.display },
              ]}
            >
              Official Portal
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  header: {
    gap: 6,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  agencyName: {
    fontSize: 18,
    fontWeight: "700",
    lineHeight: 24,
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
  },
  metaBox: {
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: 8,
  },
  metaLabel: {
    fontSize: 13,
  },
  metaValue: {
    fontSize: 13,
    fontWeight: "600",
    flexShrink: 1,
    textAlign: "right",
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  primaryBtn: {
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
    flexGrow: 1,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: "700",
  },
  secondaryBtn: {
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: "700",
  },
});
