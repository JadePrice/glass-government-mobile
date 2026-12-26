export interface MobileSnapshotSpec {
  kind: string;
  captured: string;
  source: string;
  /** The record's canonical page on the site. */
  page_url: string;
}

export interface MobileFileSpec {
  url: string;
  download_url: string;
  sha256: string;
  bytes: number;
  ext: string;
  mime: string;
  view_url?: string;
  view_sha256?: string;
  /** Archived web page (html or wacz); opened on the site, not in the app (D3). */
  snapshot?: MobileSnapshotSpec;
}

export interface RecordNotice {
  heading: string;
  body: string;
  /** The warning the website sets above the notice text. */
  lead?: string;
  report?: string;
}

export interface RecordDisplay {
  notes?: string;
  notice?: RecordNotice;
  gate?: boolean;
  no_file?: string;
  details?: Array<{ label: string; value: string; url?: string; code?: boolean; note?: string }>;
}

/** Citation text per style, as the website offers them. Any subset; absent on older feeds. */
export interface RecordCitations {
  mla?: string;
  chicago?: string;
  apa?: string;
}

export interface MobileCatalogDocument {
  slug: string;
  title: string;
  citation: string;
  citations?: RecordCitations;
  agency: string;
  date: string;
  summary: string;
  notes: string;
  verified: string;
  archive_url: string;
  group: string;
  facets: Record<string, string>;
  browse: Record<string, string[]>;
  badge: string;
  badge_kind: string;
  added: string;
  sort_title: string;
  display: RecordDisplay;
  file: MobileFileSpec | null;
  pages_url: string | null;
  thumb_url: string | null;
}

export interface ReadingRoomCollectionMeta {
  slug: string;
  title: string;
  blurb?: string;
  count?: string;
  /** The collection's period on the website ("1968–1971"); orders undated collections. */
  years?: string;
}

export interface MobileCatalog {
  schema_version: 1;
  pack_hash: string;
  site: {
    name: string;
    title: string;
    base_url: string;
    room_path: string;
    labels: Record<string, string>;
  };
  collections: ReadingRoomCollectionMeta[];
  entities: Array<Record<string, unknown>>;
  facets: Array<{ name: string; label: string; multi?: boolean }>;
  documents: MobileCatalogDocument[];
}

export interface MobileManifest {
  schema_version: 1;
  pack_hash: string;
  catalog_url: string;
  catalog_sha256: string;
  vocab_url: string | null;
  search_weights: Record<string, number>;
  redirects: Array<{ from: string; to: string }>;
  excluded_slugs: string[];
  /** Present only when the site publishes power maps (powermapkit mobile-feed). */
  power_maps_url?: string;
  power_maps_sha256?: string;
}

/** One quoted, verified record behind a power-map connection. */
export interface PowerMapEvidence {
  citation: string;
  url: string;
  locator: string;
  quote: string;
  claim: string;
  verified_at: string;
  /** Reading Room record this cites, when the room still serves it. */
  room_slug?: string;
}

export interface PowerMapActor {
  id: string;
  name: string;
  actor_type?: string;
  role?: string;
  description?: string;
  room_entity?: string;
}

export interface PowerMapEdge {
  from: string;
  to: string;
  relation: string;
  label: string;
  /** "active" | "inactive" | "disputed"; leads are never in the feed. */
  status: string;
  evidence: PowerMapEvidence[];
}

export interface PowerMap {
  slug: string;
  title: string;
  description: string;
  web_url: string;
  actors: PowerMapActor[];
  edges: PowerMapEdge[];
  open_questions: Array<{ question: string; status: string }>;
}

export interface PowerMapsFeed {
  schema_version: 1;
  site: string;
  maps: PowerMap[];
}

export interface SearchVocab {
  v: 1;
  terms: string[];
  freq: number[];
  civic: Record<string, string[]>;
}

export interface PageTextEntry {
  n: number;
  provenance: string;
  text: string;
  image_url?: string;
  cite?: Record<string, unknown>;
  /** OCR word or line boxes, as fractions of the page: [ymin, xmin, ymax, xmax]. */
  boxes?: OcrBox[];
}

export interface OcrBox {
  box: [number, number, number, number];
  text?: string;
  confidence?: number | null;
}

export interface PagesDocument {
  schema_version: string | number;
  slug: string;
  total: number;
  pages: PageTextEntry[];
  provenance?: Record<string, unknown>;
  lang?: string;
}

export type JurisdictionSlug = string;

export interface LegistarCatalogEntry {
  slug: string;
  name: string;
  state: string;
  beat: string;
  listType: "tracked" | "calendar";
  meetingCount: number | null;
  portalUrl: string;
  inAppSupported: boolean;
}

export interface JurisdictionMeta {
  slug: JurisdictionSlug | string;
  name: string;
  short_name: string;
  primary_body_id: number;
  primary_body_name: string;
  web_host: string;
  api_base: string;
  watch_url: string;
  attend_url: string | null;
  written_inbox: string | null;
  zip_codes: string[];
}

export interface MobileJurisdictionsFeed {
  schema_version: 1;
  as_of: string;
  attribution: string;
  find_district_url: string;
  county_supervisors_url: string;
  zip_places: Record<string, string>;
  jurisdictions: JurisdictionMeta[];
}

export interface GapInfo {
  field: string;
  reason: string;
  jurisdiction?: string;
}

export interface StaticMeetingEvent {
  jurisdiction: JurisdictionSlug | string;
  event_id: string;
  body: string;
  date: string;
  time: string;
  agenda_status: string;
  minutes_status: string;
  agenda_url: string;
  minutes_url: string;
  source_url: string;
  as_of: string;
  scheduled_only: boolean;
}

export interface StaticMeetingItem {
  jurisdiction: JurisdictionSlug | string;
  event_id: string;
  item_id: string;
  sequence: number | null;
  matter_file: string;
  matter_type: string;
  title: string;
  action_taken: string;
  source_url: string;
  as_of: string;
}

export interface MobileMeetingsFeed {
  schema_version: 1;
  as_of: string;
  source_attribution: string;
  jurisdictions: string[];
  events: StaticMeetingEvent[];
  items: StaticMeetingItem[];
  gaps: GapInfo[];
}

export type SourceMode = "live" | "cached" | "stale" | "fallback" | "fixture" | "offline-export";

export interface RegistrationInfo {
  state: "open" | "closed" | "unavailable" | string;
  form_url?: string | null;
  city_label?: string | null;
  comment_inbox?: string | null;
  checked_at?: string | null;
  mode?: SourceMode;
}

export interface LiveMeetingDetail {
  id: number | string;
  body_name: string;
  date: string;
  time?: string | null;
  location?: string | null;
  agenda_status?: string | null;
  minutes_status?: string | null;
  agenda_url?: string | null;
  minutes_url?: string | null;
  official_url?: string | null;
  watch_url?: string | null;
  registration?: RegistrationInfo | null;
  items: Array<{
    id: number | string;
    sequence?: number | null;
    agenda_number?: string | null;
    matter_id?: number | null;
    matter_file?: string | null;
    matter_name?: string | null;
    matter_type?: string | null;
    matter_status?: string | null;
    title: string;
    action_taken?: string | null;
    tally?: string | null;
    roll_call_flag?: number | boolean | null;
    consent?: number | boolean | null;
  }> | null;
  items_gap?: string | null;
  source_mode?: SourceMode;
  retrieved_at?: string | null;
}

export interface RollCallVoteRow {
  person_name: string;
  value_name: string;
  sort?: number | null;
}

export interface LiveMatterDetail {
  id: number | string;
  file?: string | null;
  title: string;
  type_name?: string | null;
  status_name?: string | null;
  body_name?: string | null;
  intro_date?: string | null;
  passed_date?: string | null;
  official_url?: string | null;
  restricted_view?: boolean;
  sponsors: Array<{ name: string; sequence?: number | null }> | null;
  history: Array<{
    action_date?: string | null;
    action_name?: string | null;
    action_body_name?: string | null;
    tally?: string | null;
    roll_call_flag?: number | boolean | null;
  }> | null;
  attachments: Array<{
    name: string;
    hyperlink: string;
    is_supporting?: boolean;
  }> | null;
  gaps?: GapInfo[];
  source_mode?: SourceMode;
  retrieved_at?: string | null;
}

export type DownloadState = "none" | "downloading" | "verified" | "failed";

export interface StoredRecord extends MobileCatalogDocument {
  download_state: DownloadState;
  local_pdf_path: string | null;
  local_pdf_sha256: string | null;
  verified_at: string | null;
  last_read_page: number;
  /** Position in the catalog's document list (the website's list order); null until a sync records it. */
  catalog_n?: number | null;
}

export interface Dossier {
  id: string;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export type DossierItemKind = "record" | "meeting" | "matter";

export interface DossierItem {
  id: string;
  dossier_id: string;
  kind: DossierItemKind;
  target_key: string;
  jurisdiction?: string | null;
  title_snapshot: string;
  page_n?: number | null;
  tombstone?: string | null;
  created_at: string;
}

export interface DossierExportV1 {
  schema_version: 1;
  exported_at: string;
  app: "glass-government-mobile";
  dossiers: Array<Dossier & { items: DossierItem[] }>;
}

export interface ZipResolution {
  zip: string;
  valid: boolean;
  found?: boolean;
  place?: string;
  matches: Array<{
    slug: string;
    name: string;
    short_name: string;
    primary_body: string;
    certain: false;
  }>;
  recommended_slug?: string;
  check_address_url?: string;
  county_lookup_url?: string;
  message: string;
}

export interface SearchHit {
  kind: "record" | "meeting";
  key: string;
  jurisdiction?: string;
  title: string;
  subtitle: string;
  snippet: string;
  score: number;
  page_n?: number | null;
  loose?: boolean;
}
