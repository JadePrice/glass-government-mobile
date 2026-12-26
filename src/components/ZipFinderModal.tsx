import React, { useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { isAllowedExternalUrl } from "../data/allowlist";
import { getAppDb } from "../data/db";
import { lookupWiAddress } from "../data/legisSync";
import { resolveZip } from "../data/zipResolver";
import { minTouchTargetStyle, useTheme, useScaledStyles } from "../theme/ThemeContext";
import { useSheetTopInset } from "../theme/useSheetTopInset";
import type {
  JurisdictionSlug,
  MobileJurisdictionsFeed,
  ZipResolution,
} from "../types/contracts";
import { StatusText } from "./StatusText";

export const ZIP_CAVEAT_TEXT =
  "ZIP codes do not follow government lines, so your street address determines your exact local districts.";

export const ADDRESS_PRIVACY_PROMPT =
  "Your address goes to our server (legis.glassgovernment.org), which passes it to the U.S. Census Bureau's geocoder to find your districts. We do not store it.";

export interface ZipFinderModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectJurisdiction: (slug: JurisdictionSlug) => void;
  feed?: MobileJurisdictionsFeed;
  onLookupAddress?: (input: {
    street: string;
    city: string;
    zip?: string;
  }) => Promise<unknown>;
}

async function openOfficialLookup(url: string): Promise<void> {
  if (!isAllowedExternalUrl(url)) {
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const WebBrowser = require("expo-web-browser") as typeof import("expo-web-browser");
    if (typeof WebBrowser?.openBrowserAsync === "function") {
      await WebBrowser.openBrowserAsync(url);
      return;
    }
  } catch {
    // Fallback to Linking
  }
  await Linking.openURL(url);
}

function formatAddressLookupResult(res: unknown): Array<{ label: string; value: string }> {
  if (!res || typeof res !== "object") {
    return [];
  }
  const obj = res as Record<string, unknown>;
  const rows: Array<{ label: string; value: string }> = [];
  for (const [key, val] of Object.entries(obj)) {
    if (val === null || val === undefined || val === "") continue;
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      rows.push({ label: key, value: String(val) });
    } else if (typeof val === "object") {
      const nested = val as Record<string, unknown>;
      const summary =
        nested.name ?? nested.district ?? nested.label ?? JSON.stringify(nested);
      rows.push({ label: key, value: String(summary) });
    }
  }
  return rows;
}

export function ZipFinderModal({
  visible,
  onClose,
  onSelectJurisdiction,
  feed,
  onLookupAddress,
}: ZipFinderModalProps) {
  const styles = useScaledStyles(baseStyles);
  const { colors, status, radii, fontFamilies, activeButtonStyle, reduceMotion } = useTheme();
  const topInset = useSheetTopInset("pageSheet");
  const [zipInput, setZipInput] = useState("");
  const [resolution, setResolution] = useState<ZipResolution | null>(null);

  const [addressOptIn, setAddressOptIn] = useState(false);
  const [street, setStreet] = useState("");
  const [city, setCity] = useState("Madison");
  const [addressBusy, setAddressBusy] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [addressResult, setAddressResult] = useState<unknown>(null);

  const handleCheckZip = () => {
    const res = resolveZip(zipInput, feed);
    setResolution(res);
  };

  const handleAddressLookup = async () => {
    if (!street.trim() || !city.trim()) {
      setAddressError("Enter both a street address and city.");
      return;
    }
    setAddressBusy(true);
    setAddressError(null);
    try {
      const input = {
        street: street.trim(),
        city: city.trim(),
        zip: zipInput.trim() || undefined,
      };
      if (onLookupAddress) {
        const result = await onLookupAddress(input);
        setAddressResult(result);
      } else {
        const res = await lookupWiAddress(await getAppDb(), input);
        if (!res.data) {
          setAddressError(res.error || "Could not complete address lookup.");
          setAddressResult(null);
        } else {
          setAddressResult(res.data);
        }
      }
    } catch (err) {
      setAddressError(
        err instanceof Error ? err.message : "Could not complete address lookup.",
      );
    } finally {
      setAddressBusy(false);
    }
  };

  const addressRows = formatAddressLookupResult(addressResult);

  return (
    <Modal
      visible={visible}
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.screen, { backgroundColor: colors["page-bg"], paddingTop: topInset }]}>
        <View style={[styles.header, { borderBottomColor: colors.rule }]}>
          <Text
            style={[
              styles.headerTitle,
              { color: colors.ink, fontFamily: fontFamilies.display },
            ]}
          >
            Find Your Jurisdiction
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close ZIP finder"
            onPress={onClose}
            style={[
              styles.closeBtn,
              minTouchTargetStyle,
              {
                borderColor: colors.rule,
                backgroundColor: colors.surface,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.closeText,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Close
            </Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          <View
            style={[
              styles.caveatBanner,
              {
                backgroundColor: status["warn-bg"],
                borderColor: status["warn-border"],
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.caveatText,
                { color: status["warn-ink"], fontFamily: fontFamilies.body },
              ]}
            >
              {ZIP_CAVEAT_TEXT}
            </Text>
          </View>

          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.rule,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.sectionLabel,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              5-digit ZIP code
            </Text>
            <View style={styles.inputRow}>
              <TextInput
                value={zipInput}
                onChangeText={setZipInput}
                placeholder="e.g. 53703"
                placeholderTextColor={colors["ink-soft"]}
                keyboardType="number-pad"
                returnKeyType="search"
                onSubmitEditing={handleCheckZip}
                maxLength={5}
                accessibilityLabel="5-digit ZIP code"
                style={[
                  styles.input,
                  minTouchTargetStyle,
                  {
                    color: colors.ink,
                    borderColor: colors.rule,
                    backgroundColor: colors["surface-sunk"],
                    borderRadius: radii.radius,
                    fontFamily: fontFamilies.mono,
                  },
                ]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Check ZIP code"
                onPress={handleCheckZip}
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
                  Check ZIP
                </Text>
              </Pressable>
            </View>

            {resolution ? (
              <View style={styles.resultBox}>
                {resolution.place ? (
                  <Text
                    style={[
                      styles.placeText,
                      { color: colors.ink, fontFamily: fontFamilies.display },
                    ]}
                  >
                    Area: {resolution.place}
                  </Text>
                ) : null}
                <Text
                  style={[
                    styles.messageText,
                    { color: colors["ink-soft"], fontFamily: fontFamilies.body },
                  ]}
                >
                  {resolution.message}
                </Text>

                {resolution.matches.map((match) => (
                  <View
                    key={match.slug}
                    style={[
                      styles.matchRow,
                      {
                        borderColor: colors.rule,
                        backgroundColor: colors["surface-sunk"],
                        borderRadius: radii.radius,
                      },
                    ]}
                  >
                    <View style={styles.matchInfo}>
                      <Text
                        style={[
                          styles.matchName,
                          { color: colors.ink, fontFamily: fontFamilies.display },
                        ]}
                      >
                        {match.name}
                      </Text>
                      <Text
                        style={[
                          styles.matchCaveat,
                          { color: status["warn-ink"], fontFamily: fontFamilies.display },
                        ]}
                      >
                        {match.certain === false
                          ? "Approximate match (certain: false). ZIP codes do not follow government lines."
                          : "Verify district by street address"}
                      </Text>
                    </View>
                    {(match.slug === "madison" || match.slug === "dane") ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Switch to ${match.name}`}
                        onPress={() => {
                          onSelectJurisdiction(match.slug as JurisdictionSlug);
                          onClose();
                        }}
                        style={[
                          styles.switchBtn,
                          minTouchTargetStyle,
                          activeButtonStyle.container,
                          { borderRadius: radii.radius },
                        ]}
                      >
                        <Text
                          style={[
                            styles.switchBtnText,
                            activeButtonStyle.text,
                            { fontFamily: fontFamilies.display },
                          ]}
                        >
                          Switch
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ))}

                <View style={styles.officialLinks}>
                  {resolution.check_address_url &&
                  isAllowedExternalUrl(resolution.check_address_url) ? (
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel="City of Madison address lookup"
                      onPress={() => {
                        void openOfficialLookup(resolution.check_address_url!);
                      }}
                      style={[
                        styles.linkBtn,
                        minTouchTargetStyle,
                        {
                          borderColor: colors.rule,
                          backgroundColor: colors["surface-sunk"],
                          borderRadius: radii.radius,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.linkBtnText,
                          { color: colors.link, fontFamily: fontFamilies.display },
                        ]}
                      >
                        City of Madison address lookup
                      </Text>
                    </Pressable>
                  ) : null}

                  {resolution.county_lookup_url &&
                  isAllowedExternalUrl(resolution.county_lookup_url) ? (
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel="Dane County supervisor lookup"
                      onPress={() => {
                        void openOfficialLookup(resolution.county_lookup_url!);
                      }}
                      style={[
                        styles.linkBtn,
                        minTouchTargetStyle,
                        {
                          borderColor: colors.rule,
                          backgroundColor: colors["surface-sunk"],
                          borderRadius: radii.radius,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.linkBtnText,
                          { color: colors.link, fontFamily: fontFamilies.display },
                        ]}
                      >
                        Dane County supervisor lookup
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
          </View>

          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.rule,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.sectionLabel,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Switch jurisdiction directly
            </Text>
            <View style={styles.quickSwitchRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Switch to City of Madison"
                onPress={() => {
                  onSelectJurisdiction("madison");
                  onClose();
                }}
                style={[
                  styles.quickBtn,
                  minTouchTargetStyle,
                  {
                    borderColor: colors.rule,
                    backgroundColor: colors["surface-sunk"],
                    borderRadius: radii.radius,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.quickBtnText,
                    { color: colors.ink, fontFamily: fontFamilies.display },
                  ]}
                >
                  City of Madison
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Switch to Dane County"
                onPress={() => {
                  onSelectJurisdiction("dane");
                  onClose();
                }}
                style={[
                  styles.quickBtn,
                  minTouchTargetStyle,
                  {
                    borderColor: colors.rule,
                    backgroundColor: colors["surface-sunk"],
                    borderRadius: radii.radius,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.quickBtnText,
                    { color: colors.ink, fontFamily: fontFamilies.display },
                  ]}
                >
                  Dane County
                </Text>
              </Pressable>
            </View>
          </View>

          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.rule,
                borderRadius: radii.radius,
              },
            ]}
          >
            <Text
              style={[
                styles.sectionLabel,
                { color: colors.ink, fontFamily: fontFamilies.display },
              ]}
            >
              Optional Wisconsin District Lookup
            </Text>
            <Text
              style={[
                styles.privacyNote,
                { color: colors["ink-soft"], fontFamily: fontFamilies.body },
              ]}
            >
              {ADDRESS_PRIVACY_PROMPT}
            </Text>

            {!addressOptIn ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Look up districts by street address"
                onPress={() => setAddressOptIn(true)}
                style={[
                  styles.linkBtn,
                  minTouchTargetStyle,
                  {
                    borderColor: colors.rule,
                    backgroundColor: colors["surface-sunk"],
                    borderRadius: radii.radius,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.quickBtnText,
                    { color: colors.ink, fontFamily: fontFamilies.display },
                  ]}
                >
                  Look up districts by street address
                </Text>
              </Pressable>
            ) : (
              <View style={styles.addressForm}>
                <TextInput
                  value={street}
                  onChangeText={setStreet}
                  placeholder="Street address (e.g. 210 Martin Luther King Jr Blvd)"
                  placeholderTextColor={colors["ink-soft"]}
                  accessibilityLabel="Street address"
                  style={[
                    styles.inputFull,
                    minTouchTargetStyle,
                    {
                      color: colors.ink,
                      borderColor: colors.rule,
                      backgroundColor: colors["surface-sunk"],
                      borderRadius: radii.radius,
                      fontFamily: fontFamilies.display,
                    },
                  ]}
                />
                <TextInput
                  value={city}
                  onChangeText={setCity}
                  placeholder="City (e.g. Madison)"
                  placeholderTextColor={colors["ink-soft"]}
                  accessibilityLabel="City"
                  style={[
                    styles.inputFull,
                    minTouchTargetStyle,
                    {
                      color: colors.ink,
                      borderColor: colors.rule,
                      backgroundColor: colors["surface-sunk"],
                      borderRadius: radii.radius,
                      fontFamily: fontFamilies.display,
                    },
                  ]}
                />

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Look up districts for this street address"
                  disabled={addressBusy}
                  onPress={() => {
                    void handleAddressLookup();
                  }}
                  style={[
                    styles.primaryBtn,
                    minTouchTargetStyle,
                    activeButtonStyle.container,
                    { borderRadius: radii.radius },
                  ]}
                >
                  {addressBusy ? (
                    <ActivityIndicator color={activeButtonStyle.text.color} />
                  ) : (
                    <Text
                      style={[
                        styles.primaryBtnText,
                        activeButtonStyle.text,
                        { fontFamily: fontFamilies.display },
                      ]}
                    >
                      Look up districts
                    </Text>
                  )}
                </Pressable>

                {addressError ? (
                  <StatusText
                    style={[
                      styles.errorText,
                      { color: status["bad-ink"], fontFamily: fontFamilies.display },
                    ]}
                  >
                    {addressError}
                  </StatusText>
                ) : null}

                {addressRows.length > 0 ? (
                  <View
                    style={[
                      styles.addressResultBox,
                      {
                        borderColor: colors.rule,
                        backgroundColor: colors["surface-sunk"],
                        borderRadius: radii.radius,
                      },
                    ]}
                  >
                    {addressRows.map((row) => (
                      <Text
                        key={row.label}
                        style={[
                          styles.addressRowText,
                          { color: colors.ink, fontFamily: fontFamilies.display },
                        ]}
                      >
                        {row.label}: {row.value}
                      </Text>
                    ))}
                  </View>
                ) : null}
              </View>
            )}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const baseStyles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "700",
  },
  closeBtn: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: "center",
  },
  closeText: {
    fontSize: 14,
    fontWeight: "600",
  },
  content: {
    padding: 16,
    gap: 14,
  },
  caveatBanner: {
    borderWidth: 1,
    padding: 12,
  },
  caveatText: {
    fontSize: 14,
    lineHeight: 20,
  },
  card: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  sectionLabel: {
    fontSize: 15,
    fontWeight: "700",
  },
  inputRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  input: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  inputFull: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  primaryBtn: {
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: "700",
  },
  resultBox: {
    gap: 10,
    marginTop: 6,
  },
  placeText: {
    fontSize: 14,
    fontWeight: "700",
  },
  messageText: {
    fontSize: 14,
    lineHeight: 20,
  },
  matchRow: {
    borderWidth: 1,
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  matchInfo: {
    flex: 1,
    gap: 3,
  },
  matchName: {
    fontSize: 15,
    fontWeight: "700",
  },
  matchCaveat: {
    fontSize: 12,
    lineHeight: 17,
  },
  switchBtn: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: "center",
  },
  switchBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  officialLinks: {
    gap: 8,
  },
  linkBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: "center",
  },
  linkBtnText: {
    fontSize: 14,
    fontWeight: "600",
    textDecorationLine: "underline",
  },
  quickSwitchRow: {
    flexDirection: "row",
    gap: 10,
  },
  quickBtn: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  quickBtnText: {
    fontSize: 14,
    fontWeight: "600",
  },
  privacyNote: {
    fontSize: 13,
    lineHeight: 19,
  },
  addressForm: {
    gap: 10,
  },
  errorText: {
    fontSize: 13,
    fontWeight: "600",
  },
  addressResultBox: {
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  addressRowText: {
    fontSize: 13,
    lineHeight: 19,
  },
});
