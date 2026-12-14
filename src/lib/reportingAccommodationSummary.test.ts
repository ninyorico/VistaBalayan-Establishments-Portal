import { describe, expect, it } from "vitest";
import { summarizeAccommodation } from "./reporting";

describe("accommodation monitoring/export summary parity", () => {
  it("uses canonical establishment rooms and the submitted source scope", () => {
    const summary = summarizeAccommodation(
      {
        id: "alvez-id",
        name: "Alvez Lodge",
        total_rooms: 12,
        ae_id: "ALVEZ",
        reporting_mode: "accommodation",
      },
      [
        {
          id: "submitted-row",
          establishment_id: "alvez-id",
          report_date: "2025-10-31",
          total_rooms: 20,
          total_check_ins: 1000,
          total_guest_nights: 1000,
          total_occupied_rooms: 506,
          status: "submitted",
        },
        {
          id: "pending-row",
          establishment_id: "alvez-id",
          report_date: "2025-10-30",
          total_rooms: 20,
          total_check_ins: 9999,
          total_guest_nights: 9999,
          total_occupied_rooms: 9999,
          status: "pending",
        },
      ],
      2025,
      10,
    );

    expect(summary.totalRooms).toBe(12);
    expect(summary.guestCheckIns).toBe(1000);
    expect(summary.guestNights).toBe(1000);
    expect(summary.roomsOccupied).toBe(506);
    expect(summary.availableRoomNights).toBe(12 * 31);
    expect(summary.occupancyRate).toBeCloseTo((506 / (12 * 31)) * 100, 8);
  });
});
