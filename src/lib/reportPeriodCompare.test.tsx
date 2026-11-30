import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ReportPeriodFilter from "../app/components/ReportPeriodFilter";
import filterSource from "../app/components/ReportPeriodFilter.tsx?raw";

const period = { type: "year" as const, year: 2026, month: 10, quarter: 4, week: 1 };
const onChange = () => {};
describe("report period selection", () => {
  it("offers only reporting periods and keeps the selected reporting year visible", () => {
    const html = renderToStaticMarkup(<ReportPeriodFilter value={period} availableYears={[2025, 2026]} onChange={onChange} />);
    expect(html).not.toContain('<option value="compare"');
    expect(html).toContain('aria-label="Select reporting year"');
    expect(html).toContain('<option value="year" selected="">Year</option>');
    expect(filterSource).not.toContain('value="compare"');
  });
});
