import { describe, expect, it } from "vitest";

import { validateAccommodationRecord } from "./reporting";

describe("accommodation report validation", () => {
  it("rejects overnight check-ins with zero guest nights", () => {
    expect(validateAccommodationRecord({
      id: "my-place",
      establishment_id: "my-place",
      report_date: "2025-12-31",
      total_rooms: 12,
      total_check_ins: 50,
      total_guest_nights: 0,
      total_occupied_rooms: 1,
      status: "submitted",
    }, 12)).toContain("Guest nights must be at least the overnight check-in count unless all check-ins are short-stay");
  });

  it("allows zero guest nights when all check-ins are explicitly short-stay", () => {
    expect(validateAccommodationRecord({
      id: "alvez",
      establishment_id: "alvez",
      report_date: "2025-12-31",
      total_rooms: 12,
      total_check_ins: 50,
      total_guest_nights: 0,
      total_occupied_rooms: 0,
      short_stay_check_ins: 50,
      room_usage_count: 50,
      status: "submitted",
    }, 12)).not.toContain("Guest nights must be at least the overnight check-in count unless all check-ins are short-stay");
  });

  it("flags room nights above period capacity as a short-stay or data-quality issue", () => {
    expect(validateAccommodationRecord({
      id: "alvez-capacity",
      establishment_id: "alvez",
      report_date: "2025-12-31",
      total_rooms: 12,
      total_check_ins: 1182,
      total_guest_nights: 1182,
      total_occupied_rooms: 1182,
      room_usage_count: 1182,
      status: "submitted",
    }, 12, 31)).toContain("Room nights occupied exceed available room nights for the selected period; verify short-stay or hourly usage");
  });
});
