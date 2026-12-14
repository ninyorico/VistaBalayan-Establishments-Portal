import { describe, expect, it } from "vitest";
import { getVisitorResidenceLabel, getVisitorResidenceLocation, isZeroVisitorReport } from "./reporting";

describe("zero visitor report residence display", () => {
  it("recognizes a submitted zero report as valid evidence without a residence", () => {
    const report = {
      total_male: 0,
      total_female: 0,
      total_guests: 0,
      residence_category: "THIS_PROVINCE",
      municipality: "Balayan",
      province: "Batangas",
    };

    expect(isZeroVisitorReport(report)).toBe(true);
    expect(getVisitorResidenceLabel(report)).toBe("—");
    expect(getVisitorResidenceLocation(report)).toBe("—");
  });

  it("keeps residence and location for a positive visitor report", () => {
    const report = {
      total_male: 1,
      total_female: 0,
      total_guests: 1,
      residence_category: "THIS_PROVINCE",
      province: "Batangas",
    };

    expect(isZeroVisitorReport(report)).toBe(false);
    expect(getVisitorResidenceLabel(report)).toBe("Batangas Province");
    expect(getVisitorResidenceLocation(report)).toBe("(B) Batangas Province");
  });
});