export type CorrectionRecord<T> = {
  logicalReportId: string;
  reportType: "daytour" | "accommodation";
  establishmentId: string;
  reportDate: string;
  oldValue: T;
  newValue: T;
  actorId: string;
  correctedAt: string;
  correctionReason: string;
};

export const correctionDelta = (oldValue: number, newValue: number) => newValue - oldValue;

export const buildCorrectionRecord = <T>(input: Omit<CorrectionRecord<T>, "correctedAt"> & { correctedAt?: string }): CorrectionRecord<T> => ({
  ...input,
  correctedAt: input.correctedAt || new Date().toISOString(),
});
