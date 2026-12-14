export type ReportingService = "visitor" | "accommodation";
export type ReportingCoverage = {
  eligibleEstablishmentCount: number;
  eligibleEstablishmentIds: string[];
  expectedReports: number;
  submittedReports: number;
  missingReports: number;
  coveragePercent: number | null;
};
export function normalizeReportingMode(establishment: any): "visitor" | "accommodation" | "both" | null;
export function supportsReportingService(establishment: any, service: ReportingService): boolean;
export function isEligibleEstablishment(establishment: any, service: ReportingService): boolean;
export function countDueDays(startDate: string, endDate: string, asOfDate?: string | null): number;
export function calculateExpectedReportCount(eligibleEstablishmentCount: number, startDate: string, endDate: string, asOfDate?: string | null): number;
export function calculateCoverage(input: { establishments?: any[]; reports?: any[]; startDate: string; endDate: string; service: ReportingService; asOfDate?: string | null }): ReportingCoverage;
export function buildDateRange(startDate: string, endDate: string, asOfDate?: string | null): string[];
