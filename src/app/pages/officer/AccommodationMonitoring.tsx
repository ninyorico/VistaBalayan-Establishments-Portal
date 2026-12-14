import { createPortal } from "react-dom";
import { Fragment, useState, useEffect, useMemo, useRef } from "react";
import { ChevronDown, ChevronRight, Download, Search, TrendingUp, X } from "lucide-react";
import { toast } from "sonner";
import DataState from "../../components/DataState";
import { supabase } from "../../../lib/supabase";
import { downloadReportMonitoringWorkbook } from "../../../lib/reportMonitoringExport";
import { calculateAccommodationPeriodOccupancy, calculateAverageAccommodationOccupancy, calculateWeightedAccommodationOccupancy } from "../../../lib/reportMetrics";
import { useDialogFocus } from "../../../hooks/useDialogFocus";
import { useDominantAxisTableScroll } from "../../../hooks/useDominantAxisTableScroll";
import ReportPeriodFilter from "../../components/ReportPeriodFilter";
import { periodMatchesDate, periodToMonthValue, getReportPeriodRange, getReportWeekRange, getReportWeekLabel, type ReportPeriodSelection } from "../../../lib/reportPeriod";

interface AccommodationRecord {
  id: string;
  establishmentId: string;
  establishment: string;
  month: string;
  date: string;
  totalRooms: number;
  avgOccupancy: number;
  totalGuests: number;
  guestNights: number;
  // Additional fields for calculations
  occupiedRooms: number;
  daysInMonth: number;
  shortStayCheckIns: number;
  roomUsageCount: number;
}

export default function AccommodationMonitoring({ embedded = false }: { embedded?: boolean }) {
  const [accommodationRecords, setAccommodationRecords] = useState<AccommodationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const now = new Date();
  const [period, setPeriod] = useState<ReportPeriodSelection>({ type: "month", year: now.getFullYear(), month: now.getMonth(), quarter: Math.floor(now.getMonth() / 3) + 1, week: 1 });
  const [establishmentTotalRooms, setEstablishmentTotalRooms] = useState(0);
  const [expandedEstablishments, setExpandedEstablishments] = useState<Set<string>>(new Set());
  const [selectedAccommodationGroupKey, setSelectedAccommodationGroupKey] = useState<string | null>(null);
  const accommodationDialogRef = useRef<HTMLDivElement>(null);
  const { horizontalRef: summaryTableRef } = useDominantAxisTableScroll();
  const { horizontalRef: modalTableScrollRef } = useDominantAxisTableScroll();

  // Summary statistics
  const [summaryStats, setSummaryStats] = useState({
    totalRooms: 0,
    totalGuests: 0,
    totalGuestNights: 0,
    avgGuestNight: 0,
    avgOccupancyRate: 0,
    avgGuestsPerRoom: 0,
    totalOccupiedRooms: 0,
    totalAvailableRoomDays: 0,
  });

  useEffect(() => {
    fetchAccommodationRecords();
  }, []);

  const fetchAccommodationRecords = async () => {
    setLoading(true);
    setLoadError(null);
    
    try {
      // Match the Establishments page total rooms exactly: sum establishments.total_rooms from the canonical establishments table.
      // Report rows repeat room inventory, so the summary card must not depend on report rows being present.
      const { data: establishments, error: establishmentsError } = await supabase
        .from("establishments")
        .select("total_rooms");

      if (establishmentsError) {
        console.error("Error fetching establishment room totals:", establishmentsError);
        setLoadError("Accommodation monitoring service returned an error. Please retry.");
        toast.error("Failed to load establishment room totals");
        setLoading(false);
        return;
      }

      const canonicalTotalRooms = (establishments || []).reduce(
        (sum: number, establishment: any) => sum + Number(establishment.total_rooms || 0),
        0
      );
      setEstablishmentTotalRooms(canonicalTotalRooms);

      // Fetch all accommodation reports with establishment names. Supabase REST
      // returns at most 1,000 rows per request unless an explicit range is used.
      const pageSize = 1000;
      const reports: any[] = [];
      let page = 0;
      while (true) {
        const { data, error } = await supabase
          .from("accommodation_reports")
          .select(`
            id,
            report_date,
            total_rooms,
            total_occupied_rooms,
            total_check_ins,
            total_guest_nights,
            short_stay_check_ins,
            room_usage_count,
            status,
            establishment_id,
            establishments!accommodation_reports_establishment_id_fkey (
              name,
              total_rooms
            )
          `)
          .in("status", ["pending", "submitted", "validated", "approved"])
          .order("report_date", { ascending: false })
          .range(page * pageSize, page * pageSize + pageSize - 1);

        if (error) {
          console.error("Error fetching accommodation reports:", error);
          setLoadError("Accommodation monitoring service returned an error. Please retry.");
          toast.error("Failed to load accommodation data");
          setLoading(false);
          return;
        }

        reports.push(...(data || []));
        if (!data || data.length < pageSize) break;
        page += 1;
      }

      console.log("Accommodation reports:", reports);

      if (!reports || reports.length === 0) {
        console.log("No accommodation reports found");
        setAccommodationRecords([]);
        setLoading(false);
        return;
      }

      // Helpers to read establishment metadata from Supabase joins.
      const getEstablishment = (item: any) => {
        if (Array.isArray(item.establishments)) {
          return item.establishments[0] || null;
        }
        return item.establishments || null;
      };

      const getEstablishmentName = (item: any) => getEstablishment(item)?.name || "Unknown";

      const getConfiguredRoomCount = (item: any) => {
        const configuredRooms = Number(getEstablishment(item)?.total_rooms || 0);
        return configuredRooms > 0 ? configuredRooms : Number(item.total_rooms || 0);
      };

      // Format records with proper calculations
      const formattedRecords: AccommodationRecord[] = reports.map((item: any) => {
        const reportDate = new Date(item.report_date);
        const monthName = reportDate.toLocaleString('default', { month: 'long', year: 'numeric' });
        
        // Get days in month for accurate occupancy calculation
        const daysInMonth = new Date(
          reportDate.getFullYear(), 
          reportDate.getMonth() + 1, 
          0
        ).getDate();
        
        const configuredRooms = getConfiguredRoomCount(item);
        const avgOccupancy = calculateAccommodationPeriodOccupancy(
          item.total_occupied_rooms,
          configuredRooms,
          daysInMonth
        );

        return {
          id: item.id,
          establishmentId: item.establishment_id,
          establishment: getEstablishmentName(item),
          month: monthName,
          date: item.report_date,
          totalRooms: configuredRooms,
          avgOccupancy: avgOccupancy,
          totalGuests: item.total_check_ins || 0,
          guestNights: item.total_guest_nights || 0,
          occupiedRooms: item.total_occupied_rooms || 0,
          daysInMonth: daysInMonth,
          shortStayCheckIns: Number(item.short_stay_check_ins || 0),
          roomUsageCount: Number(item.room_usage_count || item.total_check_ins || 0),
        };
      });

      console.log("Formatted records:", formattedRecords);
      setAccommodationRecords(formattedRecords);

      // Calculate summary statistics
      calculateSummaryStats(formattedRecords);

    } catch (err) {
      console.error("Unexpected error:", err);
      setLoadError("Accommodation monitoring service returned an error. Please retry.");
      toast.error("Failed to load accommodation data");
    } finally {
      setLoading(false);
    }
  };

  const calculateSummaryStats = (records: AccommodationRecord[]) => {
    if (records.length === 0) {
      setSummaryStats({
        totalRooms: 0,
        totalGuests: 0,
        totalGuestNights: 0,
        avgGuestNight: 0,
        avgOccupancyRate: 0,
        avgGuestsPerRoom: 0,
        totalOccupiedRooms: 0,
        totalAvailableRoomDays: 0,
      });
      return;
    }

    // Total rooms are configured establishment capacity, counted once per establishment.
    // Do not sum every report's total_rooms because daily/monthly reports repeat the same room inventory.
    const totalRoomsByEstablishment = new Map<string, number>();
    records.forEach((record) => {
      totalRoomsByEstablishment.set(record.establishmentId, Math.max(totalRoomsByEstablishment.get(record.establishmentId) || 0, record.totalRooms));
    });
    const totalRooms = Array.from(totalRoomsByEstablishment.values()).reduce((sum, rooms) => sum + rooms, 0);
    const totalGuests = records.reduce((sum, r) => sum + r.totalGuests, 0);
    const totalGuestNights = records.reduce((sum, r) => sum + r.guestNights, 0);
    const totalOccupiedRooms = records.reduce((sum, r) => sum + r.occupiedRooms, 0);
    
    // Calculate total available room days (total_rooms × days_in_month for each record)
    const totalAvailableRoomDays = records.reduce((sum, r) => sum + (r.totalRooms * r.daysInMonth), 0);

    // 1) Average Guest-Night = Total Guest Nights / Total Check-ins
    const avgGuestNight = totalGuests > 0 ? totalGuestNights / totalGuests : 0;

    const avgOccupancyRate = calculateAverageAccommodationOccupancy(
      records.map((record) => ({
        id: record.id,
        report_date: record.date,
        total_rooms: record.totalRooms,
        total_occupied_rooms: record.occupiedRooms,
      }))
    );

    // 3) Average Guests per Room = Total Guest Nights / Total Room Nights Occupied
    const avgGuestsPerRoom = totalOccupiedRooms > 0 ? totalGuestNights / totalOccupiedRooms : 0;

    setSummaryStats({
      totalRooms,
      totalGuests,
      totalGuestNights,
      avgGuestNight,
      avgOccupancyRate,
      avgGuestsPerRoom,
      totalOccupiedRooms,
      totalAvailableRoomDays,
    });
  };

  // Filter records based on search and date/month
  const filteredRecords = accommodationRecords.filter((record) => {
    const matchesSearch = record.establishment.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesSearch && periodMatchesDate(record.date, period);
  });
  const selectedPeriodDays = (() => {
    const range = getReportPeriodRange(period);
    const start = Date.parse(`${range.startDate}T00:00:00Z`);
    const end = Date.parse(`${range.endDate}T00:00:00Z`);
    return Number.isFinite(start) && Number.isFinite(end) && end >= start
      ? Math.floor((end - start) / 86_400_000) + 1
      : 0;
  })();

  const groupedRecords = useMemo(() => {
    const groups = new Map<string, {
      key: string;
      establishment: string;
      records: AccommodationRecord[];
      totalRooms: number;
      totalGuests: number;
      guestNights: number;
      occupiedRooms: number;
      capacityIssue: boolean;
      monthNames: Set<string>;
    }>();

    filteredRecords.forEach((record) => {
      const key = record.establishmentId || record.establishment;
      const current = groups.get(key) || {
        key,
        establishment: record.establishment,
        records: [],
        totalRooms: 0,
        totalGuests: 0,
        guestNights: 0,
        occupiedRooms: 0,
        capacityIssue: false,
        monthNames: new Set<string>(),
      };

      current.records.push(record);
      current.totalRooms = Math.max(current.totalRooms, record.totalRooms);
      current.totalGuests += record.totalGuests;
      current.guestNights += record.guestNights;
      current.occupiedRooms += record.occupiedRooms;
      current.capacityIssue = current.occupiedRooms > current.totalRooms * selectedPeriodDays;
      current.monthNames.add(record.month);
      groups.set(key, current);
    });

    return Array.from(groups.values())
      .map((group) => ({
        ...group,
        records: [...group.records].sort((a, b) => b.date.localeCompare(a.date)),
        avgOccupancy: calculateWeightedAccommodationOccupancy(
          group.records.map((record) => ({
            establishmentId: group.key,
            totalRooms: record.totalRooms,
            roomNightsOccupied: record.occupiedRooms,
          })),
          selectedPeriodDays,
        ),
        avgGuestsPerRoom: group.occupiedRooms > 0 ? group.guestNights / group.occupiedRooms : 0,
      }))
      .sort((a, b) => {
        const left = a.establishment.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim().toLocaleLowerCase("en-US");
        const right = b.establishment.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim().toLocaleLowerCase("en-US");
        return left < right ? -1 : left > right ? 1 : 0;
      });
  }, [filteredRecords, selectedPeriodDays]);

  const toggleEstablishment = (key: string) => {
    setExpandedEstablishments((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const selectedAccommodationGroup = useMemo(
    () => groupedRecords.find((group) => group.key === selectedAccommodationGroupKey) || null,
    [groupedRecords, selectedAccommodationGroupKey]
  );

  useDialogFocus(Boolean(selectedAccommodationGroup), accommodationDialogRef, () => setSelectedAccommodationGroupKey(null));

  useEffect(() => {
    if (!selectedAccommodationGroup) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [selectedAccommodationGroup]);

  const availableYears = useMemo(() => Array.from(new Set(accommodationRecords.map((record) => Number(record.date.slice(0, 4))).filter((year) => Number.isFinite(year)))).sort((a, b) => b - a), [accommodationRecords]);
  const monthLabel = period.type === "month"
    ? new Date(`${periodToMonthValue(period)}-01T00:00:00`).toLocaleString("default", { month: "long", year: "numeric" })
    : period.type === "quarter" ? `Q${period.quarter} ${period.year}` : `${period.type === "week" ? "Weeks" : "Year"} ${period.year}`;

  // Recalculate stats for filtered records
  const filteredStats = {
    totalRooms: searchTerm || period.type !== "year"
      ? Array.from(
          filteredRecords.reduce((roomsByEstablishment, record) => {
            roomsByEstablishment.set(
              record.establishmentId,
              Math.max(roomsByEstablishment.get(record.establishmentId) || 0, record.totalRooms)
            );
            return roomsByEstablishment;
          }, new Map<string, number>()).values()
        ).reduce((sum, rooms) => sum + rooms, 0)
      : establishmentTotalRooms,
    totalGuests: filteredRecords.reduce((sum, r) => sum + r.totalGuests, 0),
    totalGuestNights: filteredRecords.reduce((sum, r) => sum + r.guestNights, 0),
    avgGuestNight: filteredRecords.reduce((sum, r) => sum + r.totalGuests, 0) > 0 
      ? filteredRecords.reduce((sum, r) => sum + r.guestNights, 0) / filteredRecords.reduce((sum, r) => sum + r.totalGuests, 0)
      : 0,
    avgOccupancyRate: calculateWeightedAccommodationOccupancy(
      filteredRecords.map((record) => ({
        establishmentId: record.establishmentId,
        totalRooms: record.totalRooms,
        roomNightsOccupied: record.occupiedRooms,
      })),
      selectedPeriodDays,
    ),
    avgGuestsPerRoom: filteredRecords.reduce((sum, r) => sum + r.occupiedRooms, 0) > 0
      ? filteredRecords.reduce((sum, r) => sum + r.guestNights, 0) / filteredRecords.reduce((sum, r) => sum + r.occupiedRooms, 0)
      : 0,
  };

  const handleExport = () => {
    const establishmentNames = searchTerm.trim()
      ? [...new Set(accommodationRecords
          .filter((record) => record.establishment.toLowerCase().includes(searchTerm.trim().toLowerCase()))
          .map((record) => record.establishment))]
      : undefined;
    const selectedMonths = period.type === "month"
      ? [period.month + 1]
      : period.type === "quarter"
        ? [period.quarter * 3 - 2, period.quarter * 3 - 1, period.quarter * 3]
        : undefined;
    const weekRange = period.type === "week" ? getReportWeekRange(period.year, period.week) : undefined;
    void downloadReportMonitoringWorkbook({ section: "overnight", year: period.year, selectedMonths, weeklyLabel: period.type === "week" ? getReportWeekLabel(period.year, period.week) : undefined, weeklyStartDate: weekRange?.startDate, weeklyEndDate: weekRange?.endDate, establishmentNames })
      .then(() => toast.success("Exported Accommodation arrivals workbook"))
      .catch((error) => {
        console.error("Accommodation arrivals export error:", error);
        toast.error(error instanceof Error ? error.message : "Failed to export accommodation arrivals workbook");
      });
  };

  if (loading) {
    return <DataState state="loading" message="Loading accommodation data…" />;
  }

  if (loadError) {
    return <DataState state="error" message={loadError} onRetry={fetchAccommodationRecords} />;
  }

  if (accommodationRecords.length === 0) {
    return <DataState state="empty" message="No accommodation records have been submitted yet." />;
  }

  return (
    <div className="space-y-6">
      {!embedded && (
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Accommodation Monitoring</h1>
          <p className="text-gray-600 mt-1">Monitor accommodation room occupancy and guest accommodation data</p>
        </div>
      )}

      {/* Statistics Cards */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3 lg:gap-4">
        <div className="flex min-w-0 flex-col rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
          <p className="mb-1 break-words text-[11px] leading-tight text-gray-600 sm:text-sm">Total Rooms</p>
          <p className="mt-auto text-2xl font-bold text-gray-900 sm:text-3xl">{filteredStats.totalRooms}</p>
        </div>
        <div className="flex min-w-0 flex-col rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
          <p className="mb-1 break-words text-[11px] leading-tight text-gray-600 sm:text-sm">Check-ins</p>
          <p className="mt-auto text-2xl font-bold text-gray-900 sm:text-3xl">{filteredStats.totalGuests}</p>
        </div>
        <div className="flex min-w-0 flex-col rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
          <p className="mb-1 break-words text-[11px] leading-tight text-gray-600 sm:text-sm">Total Guest Nights</p>
          <p className="mt-auto text-2xl font-bold text-gray-900 sm:text-3xl">{filteredStats.totalGuestNights}</p>
        </div>
        <div className="flex min-w-0 flex-col rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
          <p className="mb-1 break-words text-[11px] leading-tight text-gray-600 sm:text-sm">Avg Guest-Night</p>
          <p className="mt-auto text-2xl font-bold text-gray-900 sm:text-3xl">{filteredStats.avgGuestNight.toFixed(2)}</p>
        </div>
        <div className="flex min-w-0 flex-col rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
          <div className="mb-1 flex items-start gap-1 sm:items-center sm:gap-2">
            <p className="break-words text-[11px] leading-tight text-gray-600 sm:text-sm">Avg Room Occupancy Rate</p>
            <TrendingUp className="w-4 h-4 text-gray-900" />
          </div>
          <p className="mt-auto text-2xl font-bold text-gray-900 sm:text-3xl">{filteredStats.avgOccupancyRate.toFixed(1)}%</p>
        </div>
        <div className="flex min-w-0 flex-col rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
          <p className="mb-1 break-words text-[11px] leading-tight text-gray-600 sm:text-sm">Avg Guests per Room</p>
          <p className="mt-auto text-2xl font-bold text-gray-900 sm:text-3xl">{filteredStats.avgGuestsPerRoom.toFixed(2)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center gap-3 sm:gap-4 lg:grid lg:grid-cols-[minmax(220px,1fr)_minmax(304px,auto)_auto] lg:items-center lg:gap-4">
                  <div className="min-w-0 basis-full sm:flex-1 sm:min-w-64 lg:min-w-0">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by establishment..."
                className="w-full rounded-lg border border-gray-300 py-2 pl-10 pr-4 outline-none focus:border-transparent focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <div className="flex w-full min-w-0 flex-col gap-3 sm:w-auto sm:flex-row sm:items-center sm:gap-4 lg:w-auto lg:min-w-0">
            <ReportPeriodFilter value={period} availableYears={availableYears} onChange={setPeriod} className="w-full lg:min-w-0" />
            <button
              type="button"
              className="flex w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-white transition hover:bg-blue-700 sm:w-auto sm:px-4"
              onClick={handleExport}
            >
              <Download className="h-4 w-4" /> <span>Export</span>
            </button>
          </div>
        </div>
      </div>

      {/* Accommodation Records by Establishment */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
        <div className="border-b border-gray-200 bg-gray-50 px-6 py-4">
          <h2 className="font-semibold text-gray-900">Accommodation records by establishment</h2>
          <p className="mt-1 text-sm text-gray-600">Click an establishment to open the full {monthLabel} record in a modal table.</p>
        </div>
        <div
          ref={summaryTableRef}
          className="max-h-[26rem] overflow-auto overscroll-contain touch-none [-webkit-overflow-scrolling:touch]"
        >
          <table className="w-full min-w-[640px]">
            <thead className="sticky top-0 z-10 border-b border-gray-200 bg-gray-50">
              <tr>
                <th className="sticky left-0 z-20 bg-gray-50 px-2 py-1.5 text-left text-[9px] font-semibold uppercase tracking-wider text-gray-700 shadow-[2px_0_4px_rgba(148,163,184,0.24)] lg:px-4 lg:py-3 lg:text-xs">Establishment</th>
                <th className="px-2 py-1.5 text-left text-[9px] font-semibold uppercase tracking-wider text-gray-700 lg:px-4 lg:py-3 lg:text-xs">Records</th>
                <th className="px-2 py-1.5 text-left text-[9px] font-semibold uppercase tracking-wider text-gray-700 lg:px-4 lg:py-3 lg:text-xs">Rooms</th>
                <th className="px-2 py-1.5 text-left text-[9px] font-semibold uppercase tracking-wider text-gray-700 lg:px-4 lg:py-3 lg:text-xs">Occupancy</th>
                <th className="px-2 py-1.5 text-left text-[9px] font-semibold uppercase tracking-wider text-gray-700 lg:px-4 lg:py-3 lg:text-xs">Check-ins</th>
                <th className="px-2 py-1.5 text-left text-[9px] font-semibold uppercase tracking-wider text-gray-700 lg:px-4 lg:py-3 lg:text-xs">Guest Nights</th>
                <th className="px-2 py-1.5 text-left text-[9px] font-semibold uppercase tracking-wider text-gray-700 lg:px-4 lg:py-3 lg:text-xs">Avg Guest/Room</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {groupedRecords.length > 0 ? (
                groupedRecords.map((group) => (
                  <tr
                    key={group.key}
                    className="group cursor-pointer hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
                    role="button"
                    tabIndex={0}
                    aria-label={`Open ${group.establishment} accommodation records`}
                    onClick={() => setSelectedAccommodationGroupKey(group.key)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedAccommodationGroupKey(group.key);
                      }
                    }}
                  >
                    <td className="sticky left-0 z-10 bg-white px-2 py-1.5 text-[10px] font-medium text-gray-900 shadow-[2px_0_4px_rgba(148,163,184,0.18)] group-hover:bg-gray-50 lg:px-4 lg:py-2.5 lg:text-sm">
                      <div className="flex items-center gap-1.5">
                        {group.establishment}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-[10px] text-gray-600 lg:px-4 lg:py-2.5 lg:text-sm">{group.records.length}</td>
                    <td className="px-2 py-1.5 text-[10px] text-gray-900 lg:px-4 lg:py-2.5 lg:text-sm">{group.totalRooms}</td>
                    <td className="px-2 py-1.5 text-[10px] font-medium text-green-700 lg:px-4 lg:py-2.5 lg:text-sm">
                      <span>{group.avgOccupancy.toFixed(1)}%</span>
                      {group.capacityIssue && <span className="ml-1 inline-block rounded bg-amber-100 px-1 py-0.5 text-[8px] font-semibold text-amber-800" title="Room nights occupied exceed selected-period capacity; verify short-stay or hourly usage">Needs review</span>}
                    </td>
                    <td className="px-2 py-1.5 text-[10px] font-medium text-blue-600 lg:px-4 lg:py-2.5 lg:text-sm">{group.totalGuests}</td>
                    <td className="px-2 py-1.5 text-[10px] text-gray-900 lg:px-4 lg:py-2.5 lg:text-sm">{group.guestNights}</td>
                    <td className="px-2 py-1.5 text-[10px] font-medium text-teal-600 lg:px-4 lg:py-2.5 lg:text-sm">{group.avgGuestsPerRoom.toFixed(2)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-xs text-gray-500 lg:text-sm">
                    No accommodation records found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="hidden">
          <table className="w-full min-w-[920px]">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Establishment</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Records</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Month(s)</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Total Rooms</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Avg Occupancy</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Check-ins</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Guest Nights</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Avg Guest/Room</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Performance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {groupedRecords.length > 0 ? (
                groupedRecords.map((group) => {
                  const isExpanded = expandedEstablishments.has(group.key);
                  return (
                    <Fragment key={group.key}>
                      <tr
                        className="cursor-pointer hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
                        role="button"
                        tabIndex={0}
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? "Collapse" : "Expand"} ${group.establishment} accommodation records`}
                        onClick={() => toggleEstablishment(group.key)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            toggleEstablishment(group.key);
                          }
                        }}
                      >
                        <td className="px-6 py-4 font-medium text-gray-900">
                          <div className="flex items-center gap-2">
                            {isExpanded ? <ChevronDown className="h-4 w-4 text-gray-500" /> : <ChevronRight className="h-4 w-4 text-gray-500" />}
                            {group.establishment}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-gray-600">{group.records.length}</td>
                        <td className="px-6 py-4 text-gray-600">{Array.from(group.monthNames).join(", ")}</td>
                        <td className="px-6 py-4 text-gray-900">{group.totalRooms}</td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 bg-gray-200 rounded-full h-2 w-24">
                              <div
                                className={`h-2 rounded-full ${
                                  group.avgOccupancy >= 90 ? "bg-[#5E8A75]" :
                                  group.avgOccupancy >= 70 ? "bg-[#5E8A75]" :
                                  group.avgOccupancy >= 50 ? "bg-[#B28B52]" : "bg-[#B86B78]"
                                }`}
                                style={{ width: `${Math.min(group.avgOccupancy, 100)}%` }}
                              />
                            </div>
                            <span className="text-sm font-medium text-gray-900">{group.avgOccupancy.toFixed(1)}%</span>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-blue-600 font-medium">{group.totalGuests}</td>
                        <td className="px-6 py-4 text-gray-900">{group.guestNights}</td>
                        <td className="px-6 py-4 text-teal-600 font-medium">{group.avgGuestsPerRoom.toFixed(2)}</td>
                        <td className="px-6 py-4">
                          <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${
                            group.avgOccupancy >= 90 ? "bg-green-100 text-green-700" :
                            group.avgOccupancy >= 70 ? "bg-blue-100 text-blue-700" : "bg-yellow-100 text-yellow-700"
                          }`}>
                            {group.avgOccupancy >= 90 ? "Excellent" : group.avgOccupancy >= 70 ? "Good" : "Fair"}
                          </span>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr key={`${group.key}-details`} className="bg-slate-50/80">
                          <td colSpan={9} className="px-6 py-4">
                            <div className="max-h-80 overflow-auto overscroll-contain rounded-lg border border-gray-200 bg-white">
                              <table className="w-full min-w-[760px]">
                                <thead className="sticky top-0 z-10 bg-white border-b border-gray-200">
                                  <tr>
                                    <th className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">Date</th>

                                    <th className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">Total Rooms</th>
                                    <th className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">Room Nights Occupied</th>
                                    <th className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">Avg Occupancy</th>
                                    <th className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">Check-ins</th>
                                    <th className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">Guest Nights</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                  {group.records.map((record) => (
                                    <tr key={record.id}>
                                      <td className="px-4 py-3 text-sm text-gray-600">{record.date}</td>

                                      <td className="px-4 py-3 text-sm text-gray-900">{record.totalRooms}</td>
                                      <td className="px-4 py-3 text-sm font-medium text-gray-900">{record.occupiedRooms}</td>
                                      <td className="px-4 py-3 text-sm font-medium text-green-700">{record.avgOccupancy.toFixed(1)}%</td>
                                      <td className="px-4 py-3 text-sm font-medium text-blue-600">{record.totalGuests}</td>
                                      <td className="px-4 py-3 text-sm text-gray-900">{record.guestNights}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} className="px-6 py-8 text-center text-gray-500">
                    No accommodation records found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedAccommodationGroup && typeof document !== "undefined" && createPortal(
        <div ref={accommodationDialogRef} className="fixed inset-0 z-[100] flex items-end justify-center overscroll-contain bg-slate-950/60 p-0 backdrop-blur-sm touch-none sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="accommodation-records-dialog-title" tabIndex={-1} onClick={() => setSelectedAccommodationGroupKey(null)}>
          <div className="max-h-[90dvh] w-full touch-auto overflow-hidden overscroll-contain rounded-t-2xl border border-[#D2D8E0] bg-[#E0E5EC] shadow-[12px_12px_28px_rgba(15,23,42,0.2),-8px_-8px_20px_rgba(255,255,255,0.2)] sm:max-w-5xl sm:rounded-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-[#D2D8E0] bg-[#E0E5EC] px-4 py-4 sm:px-6">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">Accommodation records</p>
                <h3 id="accommodation-records-dialog-title" className="mt-1 truncate text-lg font-semibold text-gray-900 sm:text-xl">{selectedAccommodationGroup.establishment}</h3>
                <p className="mt-1 text-xs text-gray-600 sm:text-sm">{selectedAccommodationGroup.records.length} record(s) for {monthLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAccommodationGroupKey(null)}
                className="rounded-full p-2 text-gray-500 transition hover:bg-gray-200 hover:text-gray-900"
                aria-label="Close accommodation records modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1 border-b border-[#D2D8E0] px-2 py-2 text-center sm:gap-2 sm:px-6 sm:py-3">
                          <div className="min-w-0 rounded-xl bg-[#E0E5EC] px-1 py-2 shadow-[inset_3px_3px_6px_rgba(163,177,198,.35),inset_-3px_-3px_6px_rgba(255,255,255,.45)] sm:rounded-2xl sm:px-3 sm:py-3">
                            <p className="break-words text-[8px] font-medium uppercase leading-tight tracking-wide text-[#6474A5] sm:text-[10px] sm:text-xs">Room Nights Occupied</p>
                            <p className="text-base font-bold text-[#3D4852] sm:text-lg sm:text-2xl">{selectedAccommodationGroup.occupiedRooms}</p>
                          </div>
                          <div className="min-w-0 rounded-xl bg-[#E0E5EC] px-1 py-2 shadow-[inset_3px_3px_6px_rgba(163,177,198,.35),inset_-3px_-3px_6px_rgba(255,255,255,.45)] sm:rounded-2xl sm:px-3 sm:py-3">
                            <p className="break-words text-[8px] font-medium uppercase leading-tight tracking-wide text-[#6474A5] sm:text-[10px] sm:text-xs">Avg Occupancy</p>
                            <p className="text-base font-bold text-[#3D4852] sm:text-lg sm:text-2xl">{selectedAccommodationGroup.avgOccupancy.toFixed(1)}%</p>
                          </div>
                          <div className="min-w-0 rounded-xl bg-[#E0E5EC] px-1 py-2 shadow-[inset_3px_3px_6px_rgba(163,177,198,.35),inset_-3px_-3px_6px_rgba(255,255,255,.45)] sm:rounded-2xl sm:px-3 sm:py-3">
                            <p className="break-words text-[8px] font-medium uppercase leading-tight tracking-wide text-[#6474A5] sm:text-[10px] sm:text-xs">Check-ins</p>
                            <p className="text-base font-bold text-[#3D4852] sm:text-lg sm:text-2xl">{selectedAccommodationGroup.totalGuests}</p>
                          </div>
                          <div className="min-w-0 rounded-xl bg-[#E0E5EC] px-1 py-2 shadow-[inset_3px_3px_6px_rgba(163,177,198,.35),inset_-3px_-3px_6px_rgba(255,255,255,.45)] sm:rounded-2xl sm:px-3 sm:py-3">
                            <p className="break-words text-[8px] font-medium uppercase leading-tight tracking-wide text-[#6474A5] sm:text-[10px] sm:text-xs">Guest Nights</p>
                            <p className="text-base font-bold text-[#3D4852] sm:text-lg sm:text-2xl">{selectedAccommodationGroup.guestNights}</p>
                          </div>
                        </div>

            <div className="px-0 pb-[calc(env(safe-area-inset-bottom)+1rem)] sm:px-6 sm:py-6">
              <div className="px-4 py-2 text-[11px] font-medium text-gray-500 sm:hidden">
                Swipe sideways to see all table columns.
              </div>
              <div
                ref={modalTableScrollRef}
                className="max-h-[48dvh] overflow-auto overscroll-contain touch-none [-webkit-overflow-scrolling:touch] sm:max-h-[54vh]"
              >
                <div className="min-w-[41rem]">
                  <div className="sticky top-0 z-20 grid grid-cols-[6rem_7rem_7rem_7rem_7rem_7rem] border-b border-[#D2D8E0] bg-[#E0E5EC] shadow-[0_1px_0_rgba(148,163,184,0.35)] sm:grid-cols-[15%_17%_17%_17%_17%_17%]" data-accommodation-records-table-modal="phone-fixed-header">
                    <div className="sticky left-0 z-20 flex min-h-10 items-center justify-center bg-[#E0E5EC] px-1.5 py-1.5 text-center text-[9px] font-semibold uppercase leading-tight tracking-wider text-gray-600 shadow-[2px_0_4px_rgba(148,163,184,0.24)] sm:min-h-0 sm:px-4 sm:py-2 sm:text-xs">Date</div>

                    <div className="flex min-h-10 items-center justify-center px-1.5 py-1.5 text-center text-[9px] font-semibold uppercase leading-tight tracking-wider text-gray-600 sm:min-h-0 sm:px-4 sm:py-2 sm:text-xs">Total Rooms</div>
                    <div className="flex min-h-10 items-center justify-center px-1.5 py-1.5 text-center text-[9px] font-semibold uppercase leading-tight tracking-wider text-gray-600 sm:min-h-0 sm:px-4 sm:py-2 sm:text-xs">Room Nights Occupied</div>
                    <div className="flex min-h-10 items-center justify-center px-1.5 py-1.5 text-center text-[9px] font-semibold uppercase leading-tight tracking-wider text-gray-600 sm:min-h-0 sm:px-4 sm:py-2 sm:text-xs">Avg Occupancy</div>
                    <div className="flex min-h-10 items-center justify-center px-1.5 py-1.5 text-center text-[9px] font-semibold uppercase leading-tight tracking-wider text-gray-600 sm:min-h-0 sm:px-4 sm:py-2 sm:text-xs">Guests</div>
                    <div className="flex min-h-10 items-center justify-center px-1.5 py-1.5 text-center text-[9px] font-semibold uppercase leading-tight tracking-wider text-gray-600 sm:min-h-0 sm:px-4 sm:py-2 sm:text-xs">Guest Nights</div>
                  </div>
                  <div className="divide-y divide-gray-100">
                    {selectedAccommodationGroup.records.map((record) => (
                      <div key={record.id} className="grid grid-cols-[6rem_7rem_7rem_7rem_7rem_7rem] align-top sm:grid-cols-[15%_17%_17%_17%_17%_17%]">
                        <div className="sticky left-0 z-10 break-words bg-[#E0E5EC] px-1.5 py-1.5 text-[10px] text-gray-600 shadow-[2px_0_4px_rgba(148,163,184,0.18)] sm:px-4 sm:py-3 sm:text-sm">{record.date}</div>

                        <div className="px-1.5 py-1.5 text-[10px] text-gray-900 sm:px-4 sm:py-3 sm:text-sm">{record.totalRooms}</div>
                        <div className="px-1.5 py-1.5 text-[10px] font-medium text-gray-900 sm:px-4 sm:py-3 sm:text-sm">{record.occupiedRooms}</div>
                        <div className="px-1.5 py-1.5 text-[10px] font-medium text-green-700 sm:px-4 sm:py-3 sm:text-sm">{record.avgOccupancy.toFixed(1)}%</div>
                        <div className="px-1.5 py-1.5 text-[10px] font-medium text-gray-900 sm:px-4 sm:py-3 sm:text-sm">{record.totalGuests}</div>
                        <div className="px-1.5 py-1.5 text-[10px] text-gray-900 sm:px-4 sm:py-3 sm:text-sm">{record.guestNights}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>, document.body)}
    </div>
  );
}