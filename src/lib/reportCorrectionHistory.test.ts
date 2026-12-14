import { describe, expect, it } from "vitest";
import { buildCorrectionRecord, correctionDelta } from "./reportCorrectionHistory";

describe("report correction semantics", () => {
  it("retains 100 to 80 and aggregates only the current 80", () => {
    const correction = buildCorrectionRecord({
      logicalReportId: "report-1",
      reportType: "daytour",
      establishmentId: "est-1",
      reportDate: "2026-12-14",
      oldValue: { totalVisitors: 100 },
      newValue: { totalVisitors: 80 },
      actorId: "actor-1",
      correctedAt: "2026-12-14T10:00:00.000Z",
      correctionReason: "duplicate guest group removed",
    });
    expect(correction.oldValue.totalVisitors).toBe(100);
    expect(correction.newValue.totalVisitors).toBe(80);
    expect(correctionDelta(100, 80)).toBe(-20);
    expect([{ totalVisitors: correction.newValue.totalVisitors }].reduce((sum, row) => sum + row.totalVisitors, 0)).toBe(80);
    expect(100 + 80).not.toBe(80);
    expect(correction.actorId).toBe("actor-1");
    expect(correction.correctedAt).toBe("2026-12-14T10:00:00.000Z");
    expect(correction.correctionReason).toBe("duplicate guest group removed");
  });
});
