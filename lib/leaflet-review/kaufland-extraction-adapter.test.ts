import { describe, expect, it } from "vitest";
import { kauflandNameIsContaminated, sanitizeKauflandName } from "./kaufland-extraction-adapter";

describe("Kaufland name contamination guard", () => {
  it.each([
    "Veka AKCE AKCE AKCE AKCE AKCE AKCE - - tuková pouze krájená, balená",
    "PULTOVÝ PRODEJ",
    "Veka AKCE tuková",
    "POUZE POUZE Hermelín",
    "Hermelín - - AKCE",
    "NABÍDKA PLATÍ OD PONDĚLÍ",
  ])("quarantines contaminated OCR name: %s", (raw) => {
    expect(kauflandNameIsContaminated(raw)).toBe(true);
    expect(sanitizeKauflandName(raw)).toBeNull();
  });

  it.each([
    "Veka tuková krájená, balená",
    "Hermelín s bílou plísní na povrchu",
    "Mléko polotučné 1 l",
    "Máslo 250 g",
  ])("keeps legitimate product names: %s", (raw) => {
    expect(kauflandNameIsContaminated(raw)).toBe(false);
    expect(sanitizeKauflandName(raw)).toBe(raw);
  });
});
