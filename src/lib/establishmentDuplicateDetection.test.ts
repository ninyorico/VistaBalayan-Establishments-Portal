import { describe, expect, it } from "vitest";
import {
  establishmentIdentityKey,
  findPotentialEstablishmentDuplicates,
  formatPotentialDuplicateMessage,
  normalizeEstablishmentIdentityPart,
} from "./establishmentDuplicateDetection";

const records = [
  { id: "existing-1", name: "  Palm  Bay Resort ", address: "Brgy. Calan, Balayan, Batangas", reporting_mode: "both", status: "active" },
  { id: "existing-2", name: "Palm Bay Resort", address: "Different Barangay, Balayan, Batangas", reporting_mode: "visitor", status: "active" },
  { id: "archived-1", name: "Palm Bay Resort", address: "Brgy. Calan, Balayan, Batangas", reporting_mode: "both", status: "archived" },
];

describe("establishment duplicate detection", () => {
  it("normalizes capitalization, repeated whitespace, and zero-width characters", () => {
    expect(normalizeEstablishmentIdentityPart("  PALM\u200B   BAY Resort  ")).toBe("palm bay resort");
  });

  it("uses normalized name plus address as the stable identity key", () => {
    expect(establishmentIdentityKey("Palm Bay Resort", "Brgy. Calan, Balayan, Batangas"))
      .toBe(establishmentIdentityKey(" palm  bay  resort ", "BRGY. CALAN,   BALAYAN, BATANGAS "));
  });

  it("detects a duplicate despite case and spacing differences", () => {
    const duplicates = findPotentialEstablishmentDuplicates(records, {
      id: "new-record",
      name: "PALM BAY  RESORT",
      address: "BRGY. CALAN, BALAYAN, BATANGAS",
      reporting_mode: "visitor",
      status: "active",
    });
    expect(duplicates.map((item) => item.id)).toEqual(["existing-1"]);
    expect(formatPotentialDuplicateMessage(duplicates)).toMatch(/same normalized name and address/);
  });

  it("does not treat different addresses as duplicates", () => {
    expect(findPotentialEstablishmentDuplicates(records, {
      id: "new-record",
      name: "Palm Bay Resort",
      address: "Different Barangay, Balayan, Batangas",
      reporting_mode: "accommodation",
      status: "active",
    })).toHaveLength(1);
  });

  it("does not create a second identity for a both-service establishment", () => {
    const duplicates = findPotentialEstablishmentDuplicates(records, {
      id: "new-record",
      name: "Palm Bay Resort",
      address: "Brgy. Calan, Balayan, Batangas",
      reporting_mode: "accommodation",
      status: "active",
    });
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0].reporting_mode).toBe("both");
  });

  it("allows the current record to be edited and ignores archived records", () => {
    expect(findPotentialEstablishmentDuplicates(records, {
      id: "existing-1",
      name: "Palm Bay Resort",
      address: "Brgy. Calan, Balayan, Batangas",
      status: "active",
    })).toHaveLength(0);
    expect(findPotentialEstablishmentDuplicates(records, {
      id: "new-record",
      name: "Palm Bay Resort",
      address: "Brgy. Calan, Balayan, Batangas",
      status: "active",
    })).toHaveLength(1);
  });
});
