import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { WebsiteLink } from "../src/components/WebsiteLink";
import { useScaledStyles, useTheme } from "../src/theme/ThemeContext";
import { useLayout } from "../src/theme/useLayout";

export default function PrivacyScreen() {
  const styles = useScaledStyles(baseStyles);
  const { colors, radii, fontFamilies } = useTheme();
  const layout = useLayout();

  const section = (title: string, bullets: string[]) => (
    <View
      key={title}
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
        accessibilityRole="header"
        style={[styles.heading, { color: colors.ink, fontFamily: fontFamilies.display }]}
      >
        {title}
      </Text>
      {bullets.map((line) => (
        <Text
          key={line}
          style={[styles.body, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}
        >
          • {line}
        </Text>
      ))}
    </View>
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors["page-bg"] }}
      contentContainerStyle={[
        styles.container,
        { maxWidth: layout.proseMaxWidth, width: "100%", alignSelf: "center" },
      ]}
    >
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: colors.ink, fontFamily: fontFamilies.display }]}
      >
        Privacy policy
      </Text>
      <Text style={[styles.body, { color: colors["ink-soft"], fontFamily: fontFamilies.body }]}>
        Glass Government is an independent civic transparency project. It is not a government app and does not represent any government agency. It has no accounts, no analytics, and no tracking.
      </Text>

      {section("No accounts, no tracking", [
        "There are no accounts and no sign-in.",
        "The app has no analytics, crash reporting, advertising, or push-notification servers.",
        "Like any website, our servers see the IP address of each request the app makes, and which page or file it asks for. Our web server keeps that log for about two weeks.",
        "Requests to our sites pass through Cloudflare, the network service we use, which also sees them.",
      ])}

      {section("Where the app connects", [
        "The app connects only over HTTPS, so what it sends is encrypted on the way.",
        "glassgovernment.org: Reading Room catalog and files, power maps, meeting feeds, and calendar feeds.",
        "legis.glassgovernment.org: live meeting, agenda, vote, and legislation data.",
        "Optional Direct Legistar fallback (Settings, off by default): when enabled, lets the app fetch public meeting schedules directly from webapi.legistar.com using your connection if Glass Government's proxy is held.",
        "Official external links (Legistar, city and county sites, archive.org, foiafriend.org) open in a browser window. Those sites see your visit.",
      ])}

      {section("Optional address lookup", [
        "Find Your Jurisdiction works offline from your 5-digit ZIP code.",
        "If you enter a street address instead, it is sent only when you ask to legis.glassgovernment.org/legiskit/wi-lookup and is never saved on your device.",
        "Our server passes that address to the U.S. Census Bureau's public geocoder to find your districts. The Census Bureau gets it from our server, not from your phone. We do not store it.",
      ])}

      {section("Problem reports", [
        "The app never sends error reports by itself. It keeps its last ten errors on this device.",
        "Settings -> Report a problem shows you the whole report first. You send it from your own email app, so we see your email address and what you wrote. You can leave the technical details out.",
      ])}

      {section("Permissions", [
        "Calendar: Add to calendar opens your phone's own new event form. The app does not read your calendar.",
        "Notifications: meeting reminders you turn on, new matches for watched searches if you turn that on, and a follow-up reminder when you email a records request. They are scheduled on your device.",
        "Background audio / media service: used only while Read Aloud is playing.",
        "The app never asks for your location, contacts, camera, microphone, or photos.",
      ])}

      {section("What stays on your device", [
        "Reading Room catalog, search index, and files you save offline.",
        "Saved dossiers, favorites, starred bodies, watched searches, meeting comment notes, and open records request drafts with any PDF you attach.",
        "Your settings, the ZIP code you enter at setup, and your last five Library searches. Searches run on your device.",
        "Open records requests are handed off to your own email app or share sheet; nothing is stored on our servers.",
        "Store builds have no developer bridge. Test builds can include one, off by default, that connects only to this device (127.0.0.1).",
        "Your phone's own backup or phone-to-phone transfer may copy this data, for example to iCloud. We never receive it.",
        "Settings -> Wipe all local data deletes the local database, saved files, reminders, and preferences. Meetings you added to your calendar and files you exported stay where you put them.",
      ])}

      {section("Questions", ["Email glassgovernment@proton.me."])}

      <View style={styles.linkWrap}>
        <WebsiteLink label="Visit glassgovernment.org" />
      </View>
    </ScrollView>
  );
}

const baseStyles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: "700" },
  card: { borderWidth: 1, padding: 14, gap: 8 },
  heading: { fontSize: 17, fontWeight: "700" },
  body: { fontSize: 15, lineHeight: 22 },
  linkWrap: { marginTop: 4, alignItems: "flex-start" },
});
