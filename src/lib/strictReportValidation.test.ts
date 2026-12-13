import { describe, expect, it } from "vitest";
import { parseStrictNonNegativeInteger, isValidReportDate } from "./strictReportValidation";

describe("strict report validation", () => {
  it("rejects malformed, decimal, negative, and empty count values distinctly", () => {
    expect(parseStrictNonNegativeInteger("12")).toBe(12);
    expect(parseStrictNonNegativeInteger("0")).toBe(0);
    expect(parseStrictNonNegativeInteger("")).toBe(null);
    expect(parseStrictNonNegativeInteger("12abc")).toBe(null);
    expect(parseStrictNonNegativeInteger("1.5")).toBe(null);
    expect(parseStrictNonNegativeInteger("-1")).toBe(null);
  });

  it("rejects impossible calendar dates instead of JavaScript-normalizing them", () => {
    expect(isValidReportDate("2026-12-01")).toBe(true);
    expect(isValidReportDate("2026-02-30")).toBe(false);
    expect(isValidReportDate("2026-2-1")).toBe(false);
    expect(isValidReportDate("not-a-date")).toBe(false);
  });
});
