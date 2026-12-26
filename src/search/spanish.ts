import { fold } from "./fold";

/**
 * Spanish search words and the English words the records use for them.
 *
 * The records are in English, so a Spanish search finds little by itself. This
 * list only widens a search: it never translates a record, and the app shows
 * the English words it searched for. Keys carry no accents (see `fold`). Keep to
 * plain words with one clear meaning here, and leave out Spanish words that are
 * also English words with another meaning ("corporal" is only used in a phrase).
 */
const WORDS: Record<string, string> = {
  acuerdo: "agreement",
  acuerdos: "agreement",
  agencia: "agency",
  agencias: "agency",
  agua: "water",
  alguacil: "sheriff",
  arresto: "arrest",
  arrestos: "arrest",
  audiencia: "hearing",
  audiencias: "hearing",
  camara: "camera",
  camaras: "camera",
  carcel: "jail",
  carceles: "jail",
  ciudad: "city",
  comision: "commission",
  comite: "committee",
  concejo: "council",
  condado: "county",
  contrato: "contract",
  contratos: "contract",
  datos: "data",
  departamento: "department",
  deportacion: "deportation",
  deportaciones: "deportation",
  derechos: "rights",
  detencion: "detention",
  escuela: "school",
  escuelas: "school",
  factura: "invoice",
  facturas: "invoice",
  frontera: "border",
  gobierno: "government",
  informe: "report",
  informes: "report",
  inmigracion: "immigration",
  inmigrante: "immigrant",
  inmigrantes: "immigrant",
  lector: "reader",
  lectores: "reader",
  ley: "law",
  leyes: "law",
  matricula: "license plate",
  matriculas: "license plate",
  ordenanza: "ordinance",
  ordenanzas: "ordinance",
  patrulla: "patrol",
  patrullas: "patrol",
  placa: "license plate",
  placas: "license plate",
  policia: "police",
  policias: "police",
  presupuesto: "budget",
  privacidad: "privacy",
  protesta: "protest",
  protestas: "protest",
  queja: "complaint",
  quejas: "complaint",
  registro: "record",
  registros: "record",
  resolucion: "resolution",
  resoluciones: "resolution",
  reunion: "meeting",
  reuniones: "meeting",
  salud: "health",
  subvencion: "grant",
  subvenciones: "grant",
  vigilancia: "surveillance",
  vivienda: "housing",
  viviendas: "housing",
  zonificacion: "zoning",
};

/** Phrases whose words mean something else on their own. Checked before single words. */
const PHRASES: Array<[string[], string]> = [
  [["orden", "del", "dia"], "agenda"],
  [["camara", "corporal"], "body camera"],
  [["camaras", "corporales"], "body camera"],
  [["reconocimiento", "facial"], "facial recognition"],
  [["seguridad", "publica"], "public safety"],
  [["registro", "publico"], "public record"],
  [["registros", "publicos"], "public records"],
  [["audiencia", "publica"], "public hearing"],
  [["audiencias", "publicas"], "public hearing"],
  [["derechos", "civiles"], "civil rights"],
];

/** Spanish only when typed with its accent: "reunion" is also an English word. */
const NEEDS_ACCENT = new Set(["reunion"]);

const FILLER = new Set(
  "a al con de del el en la las los o para por que sobre un una y".split(" "),
);

/**
 * The English search for a query with Spanish words in it, or null when it has
 * none this list knows. Words it does not know (names, "Flock") are kept.
 */
export function spanishToEnglishQuery(query: string): string | null {
  const typed = (query ?? "").normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const words = typed.map(fold);
  const out: string[] = [];
  let known = false;
  for (let i = 0; i < words.length; i++) {
    const phrase = PHRASES.find(([es]) => es.every((w, k) => words[i + k] === w));
    if (phrase) {
      out.push(phrase[1]);
      known = true;
      i += phrase[0].length - 1;
      continue;
    }
    const w = words[i];
    const english =
      Object.prototype.hasOwnProperty.call(WORDS, w) && !(NEEDS_ACCENT.has(w) && typed[i] === w)
        ? WORDS[w]
        : null;
    if (english) {
      out.push(english);
      known = true;
    } else if (!FILLER.has(w)) {
      out.push(typed[i]);
    }
  }
  return known ? Array.from(new Set(out)).join(" ") : null;
}
