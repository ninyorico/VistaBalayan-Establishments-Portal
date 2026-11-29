import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ReportPeriodFilter from "../app/components/ReportPeriodFilter";

const period = { type: "year" as const, year: 2026, month: 10, quarter: 4, week: 1 };
const onChange = () => {};
const compare = { enabled: false, year: 2025, onToggle: onChange, onYearChange: onChange, period: { ...period, year: 2025 }, onPeriodChange: onChange };

describe("report period comparison mode", () => {
  it("offers Compare with without displaying an extra comparison control until selected", () => {
    const html = renderToStaticMarkup(<ReportPeriodFilter value={period} availableYears={[2025, 2026]} onChange={onChange} comparison={compare} />);
    expect(html).toContain("Compare with");
    expect(html).not.toContain('aria-label="Select comparison year"');
    expect(html).toContain('aria-label="Select reporting year"');
  });

  it("reveals the comparison year only when comparison mode is selected", () => {
    const html = renderToStaticMarkup(<ReportPeriodFilter value={period} availableYears={[2025, 2026]} onChange={onChange} comparison={{ ...compare, enabled: true }} />);
    expect(html).toContain('aria-label="Select comparison period"');
    expect(html).toContain('aria-label="Select comparison year"');
    expect(html).toContain("Year 2026");
    expect(html).not.toContain('aria-label="Select reporting year"');
  });

  it("keeps the comparison period controls but avoids a duplicate year when the old year selector is outside", () => {
    const html = renderToStaticMarkup(<ReportPeriodFilter value={period} availableYears={[2025, 2026]} onChange={onChange} comparison={{ ...compare, enabled: true, yearExternallyControlled: true }} />);
    expect(html).toContain('aria-label="Select comparison period"');
    expect(html).not.toContain('aria-label="Select comparison year"');
  });
  it.each([
    ["month", "Select comparison month"],
    ["quarter", "Select comparison quarter"],
    ["week", "Select comparison week"],
  ] as const)("shows the matching %s detail control", (type, label) => {
    const html = renderToStaticMarkup(<ReportPeriodFilter value={period} availableYears={[2025, 2026]} onChange={onChange} comparison={{ ...compare, enabled: true, period: { ...period, type, year: 2025 } }} />);
    expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain('aria-label="Select comparison year"');
  });
});
