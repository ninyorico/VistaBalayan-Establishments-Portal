import { useState, useEffect, useRef } from "react";
import { useDominantAxisTableScroll } from "../../../hooks/useDominantAxisTableScroll";
import { Plus, Search, Edit, Trash2, Building2, MapPin, Phone, UserCog, Mail, Shield, X, Loader2, FileImage } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../lib/supabase";
import { datestampedFilename, downloadCsv } from "../../../lib/exportCsv";
import { compressBusinessPermitImage, BusinessPermitAsset, getBusinessPermitAssets, setBusinessPermitAssetsInAmenities } from "../../../lib/businessPermitImages";
import { DEFAULT_ROOM_CONFIG, EstablishmentRoomConfig, getRoomConfigFromAmenities, setRoomConfigInAmenities } from "../../../lib/establishmentRoomConfig";
import { CONTACT_NUMBER_ERROR, isValidContactNumber, sanitizeContactNumber } from "../../../lib/contactNumber";
import { findPotentialEstablishmentDuplicates, formatPotentialDuplicateMessage } from "../../../lib/establishmentDuplicateDetection";
import { LoadingState } from "../../components/vista/PolishedShell";

type ReportingMode = "accommodation" | "visitor" | "both";

type DotClassification = "HTL" | "RES" | "APA" | "INN" | "PEN" | "MOT" | "ECO" | "HMS" | "CMP" | "OTH";

const DOT_ESTABLISHMENT_CLASSES: { code: DotClassification; label: "Hotel" | "Resort"; legacyType: "Hotel" | "Resort" }[] = [
  { code: "HTL", label: "Hotel", legacyType: "Hotel" },
  { code: "RES", label: "Resort", legacyType: "Resort" },
];
const dotClassForValue = (value?: string | null): DotClassification => {
  const normalized = String(value || "").trim().toLowerCase();
  return DOT_ESTABLISHMENT_CLASSES.find((item) =>
    item.code.toLowerCase() === normalized || item.label.toLowerCase() === normalized || item.legacyType.toLowerCase() === normalized
  )?.code || "OTH";
};

const canonicalEstablishmentType = (establishment: Pick<Establishment, "type" | "dot_classification">): "Hotel" | "Resort" => {
  const type = String(establishment.type || "").trim().toLowerCase();
  const dotClassification = String(establishment.dot_classification || "").trim().toUpperCase();
  if (type === "resort" || type.includes("resort") || dotClassification === "RES") return "Resort";
  return "Hotel";
};

interface Establishment {
  id: string;
  name: string;
  type: string;
  dot_classification?: DotClassification | null;
  address: string;
  reporting_mode?: "accommodation" | "visitor" | "both";
  ae_id?: string | null;
  attraction_code?: string | null;
  contact_number: string;
  total_rooms: number;
  status: string;
  business_permit_number?: string | null;
  staff_count?: number;
  business_permit_images?: string[];
  amenities?: string;
}

const normalizedEstablishmentName = (name: string) =>
  name.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim().toLocaleLowerCase("en-US");

const sortEstablishmentsAlphabetically = (items: Establishment[]) => [...items].sort((a, b) => {
  const left = normalizedEstablishmentName(a.name);
  const right = normalizedEstablishmentName(b.name);
  if (left < right) return -1;
  if (left > right) return 1;
  return a.id.localeCompare(b.id);
});

interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: string;
  establishment_id: string | null;
  status: string;
  created_at: string;
}

export default function Establishments() {
  const { horizontalRef: establishmentsTableRef } = useDominantAxisTableScroll();
  const { horizontalRef: usersTableRef } = useDominantAxisTableScroll();
  const [activeTab, setActiveTab] = useState<"establishments" | "users">("establishments");
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterPermit, setFilterPermit] = useState("all");
  const [filterRole, setFilterRole] = useState("all");

  const [establishments, setEstablishments] = useState<Establishment[]>([]);
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);

  const [showEstablishmentModal, setShowEstablishmentModal] = useState(false);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [showUserModal, setShowUserModal] = useState(false);
  const [onboardingSaving, setOnboardingSaving] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState<"form" | "otp">("form");
  const [otpCode, setOtpCode] = useState("");
  const [pendingOnboarding, setPendingOnboarding] = useState<{ userId: string | null; email: string; fullName: string } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [editingEstablishment, setEditingEstablishment] = useState<Establishment | null>(null);
  const [permitDetailsEstablishment, setPermitDetailsEstablishment] = useState<Establishment | null>(null);
  const [permitPreviewAsset, setPermitPreviewAsset] = useState<BusinessPermitAsset | null>(null);
  const [permitDeleteAsset, setPermitDeleteAsset] = useState<BusinessPermitAsset | null>(null);
  const docxPreviewRef = useRef<HTMLDivElement | null>(null);
  const [permitUploading, setPermitUploading] = useState(false);
  const [onboardingPermitFiles, setOnboardingPermitFiles] = useState<BusinessPermitAsset[]>([]);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ type: "establishment" | "user"; id: string } | null>(null);

  const [establishmentForm, setEstablishmentForm] = useState({
    name: "",
    type: "Hotel",
    dot_classification: "HTL" as DotClassification,
    address: "",
    contact_number: "",
    total_rooms: 0,
    room_config: DEFAULT_ROOM_CONFIG,
    reporting_mode: "accommodation" as ReportingMode,
    status: "active",
    business_permit_number: "",
  });

  const [userForm, setUserForm] = useState({
    full_name: "",
    email: "",
    role: "establishment_staff",
    establishment_id: "",
    status: "active",
  });

  const [newAccountForm, setNewAccountForm] = useState({
    full_name: "",
    email: "",
    password: "",
    confirm_password: "",
  });

  const setEstablishmentClass = (code: DotClassification) => {
    const selected = DOT_ESTABLISHMENT_CLASSES.find((item) => item.code === code) || DOT_ESTABLISHMENT_CLASSES[DOT_ESTABLISHMENT_CLASSES.length - 1];
    setEstablishmentForm((current) => ({ ...current, type: selected.legacyType, dot_classification: selected.code }));
  };

  useEffect(() => {
    fetchEstablishments();
    fetchUsers();
  }, []);

  useEffect(() => {
    if (!permitPreviewAsset || !permitPreviewAsset.name.toLowerCase().endsWith(".docx") || !docxPreviewRef.current) return;
    let cancelled = false;
    const container = docxPreviewRef.current;
    container.innerHTML = "";
    (async () => {
      try {
        const [{ renderAsync }, response] = await Promise.all([
          import("docx-preview"),
          fetch(permitPreviewAsset.url),
        ]);
        if (!response.ok) throw new Error("Unable to load the DOCX file");
        const buffer = await response.arrayBuffer();
        if (!cancelled) await renderAsync(buffer, container);
      } catch (error) {
        if (!cancelled) container.innerHTML = `<p class="p-6 text-sm text-red-700">${error instanceof Error ? error.message : "Unable to render this DOCX file."}</p>`;
      }
    })();
    return () => {
      cancelled = true;
      container.innerHTML = "";
    };
  }, [permitPreviewAsset]);

  async function fetchEstablishments() {
    setLoading(true);
    const { data, error } = await supabase
      .from('establishments')
      .select('id,name,type,dot_classification,address,reporting_mode,ae_id,attraction_code,contact_number,total_rooms,status,business_permit_number,amenities')
      .order('name');
    
    if (error) {
      console.error("Error fetching establishments:", error);
      toast.error("Failed to load establishments");
    } else {
      setEstablishments(sortEstablishmentsAlphabetically(data || []));
    }
    setLoading(false);
  }

  async function fetchUsers() {
    const { data, error } = await supabase
      .from('profiles')
      .select('id,email,full_name,role,establishment_id,status,created_at')
      .order('full_name', { ascending: true });
    
    if (error) {
      console.error("Error fetching users:", error);
    } else {
      const alphabetizedUsers = [...(data || [])].sort((a, b) =>
        (a.full_name || a.email || "").localeCompare(
          b.full_name || b.email || "",
          undefined,
          { sensitivity: "base" }
        )
      );
      setUsers(alphabetizedUsers);
    }
  }

  const staffCountByEstablishment = users.reduce<Record<string, number>>((counts, user) => {
    if (user.role === "establishment_staff" && user.status === "active" && user.establishment_id) {
      counts[user.establishment_id] = (counts[user.establishment_id] || 0) + 1;
    }
    return counts;
  }, {});

  const filteredEstablishments = sortEstablishmentsAlphabetically(establishments.filter((est) => {
      const canonicalType = canonicalEstablishmentType(est);
      const matchesSearch = est.name.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesType = filterType === "all" || canonicalType === filterType;
      const matchesStatus = filterStatus === "all" || est.status === filterStatus;
      const hasPermit = Boolean(est.business_permit_number?.trim()) || getBusinessPermitAssets(est).length > 0;
      const matchesPermit = filterPermit === "all" || (filterPermit === "has_permit" ? hasPermit : !hasPermit);
      return matchesSearch && matchesType && matchesStatus && matchesPermit;
          }));

  const filteredUsers = users.filter((user) => {
    const matchesSearch =
      user.full_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.email?.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesRole = filterRole === "all" || user.role === filterRole;
    const matchesStatus = filterStatus === "all" || user.status === filterStatus;
    return matchesSearch && matchesRole && matchesStatus;
  });

  const handleAddEstablishment = () => {
    setEditingEstablishment(null);
    setEstablishmentForm({
      name: "",
      type: "Hotel",
      dot_classification: "HTL" as DotClassification,
      address: "",
      contact_number: "",
      total_rooms: 0,
      room_config: DEFAULT_ROOM_CONFIG,
      reporting_mode: "accommodation" as ReportingMode,
      status: "active",
      business_permit_number: "",
      });
    setShowEstablishmentModal(true);
  };

  const handleAddStaffEstablishment = () => {
    setEditingEstablishment(null);
    setEditingUser(null);
    setEstablishmentForm({
      name: "",
      type: "Hotel",
      dot_classification: "HTL" as DotClassification,
      address: "",
      contact_number: "",
      total_rooms: 0,
      room_config: DEFAULT_ROOM_CONFIG,
      reporting_mode: "accommodation" as ReportingMode,
      status: "active",
      business_permit_number: "",
      });
    setNewAccountForm({
      full_name: "",
      email: "",
      password: "",
      confirm_password: "",
    });
    setOnboardingStep("form");
    setOtpCode("");
    setPendingOnboarding(null);
    setOnboardingPermitFiles([]);
    setShowOnboardingModal(true);
  };

  const handleEditEstablishment = (id: string) => {
    const establishment = establishments.find((e) => e.id === id);
    if (establishment) {
      setEditingEstablishment(establishment);
      setEstablishmentForm({
        name: establishment.name,
        type: establishment.type,
        dot_classification: dotClassForValue(establishment.dot_classification || establishment.type),
        address: establishment.address,
        contact_number: establishment.contact_number,
        total_rooms: establishment.total_rooms,
        room_config: getRoomConfigFromAmenities(establishment.amenities),
        reporting_mode: establishment.reporting_mode || (establishment.total_rooms > 0 ? "accommodation" : "visitor"),
        status: establishment.status,
        business_permit_number: establishment.business_permit_number || "",
      });
      setShowEstablishmentModal(true);
    }
  };

  const openPermitDetails = (establishment: Establishment) => {
    setPermitDetailsEstablishment(establishment);
  };

  const updateRoomConfig = (index: number, field: keyof EstablishmentRoomConfig, value: string | number) => {
    setEstablishmentForm((current) => ({
      ...current,
      room_config: current.room_config.map((room, roomIndex) =>
        roomIndex === index
          ? {
              ...room,
              [field]: field === "count" ? Math.max(0, Number.parseInt(String(value), 10) || 0) : String(value),
            }
          : room
      ),
    }));
  };

  const addRoomConfigRow = () => {
    setEstablishmentForm((current) => ({
      ...current,
      room_config: [...current.room_config, { type: "", code: "", count: 0 }],
    }));
  };

  const removeRoomConfigRow = (index: number) => {
    setEstablishmentForm((current) => ({
      ...current,
      room_config: current.room_config.filter((_, roomIndex) => roomIndex !== index),
    }));
  };

  const handleOnboardingPermitSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length === 0) return;

    setPermitUploading(true);
    try {
      const nextAssets: BusinessPermitAsset[] = [];
      for (const file of files) {
        const allowed = file.type.startsWith("image/") || ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(file.type);
        if (!allowed) {
          toast.error(`${file.name}: upload an image, PDF, DOC, or DOCX file.`);
          continue;
        }
        if (file.size > 2_000_000) {
          toast.error(`${file.name}: maximum file size is 2 MB.`);
          continue;
        }
        const url = file.type.startsWith("image/")
          ? await compressBusinessPermitImage(file)
          : await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
              reader.onload = () => resolve(String(reader.result));
              reader.readAsDataURL(file);
            });
        if (file.type.startsWith("image/") && url.length > 900_000) {
          toast.error(`${file.name}: compressed image is still too large. Use a cropped photo.`);
          continue;
        }
        nextAssets.push({ url, name: file.name, type: file.type, kind: file.type.startsWith("image/") ? "image" : "file" });
      }
      setOnboardingPermitFiles((current) => [...current, ...nextAssets]);
    } catch (error) {
      toast.error(`Failed to prepare permit files: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setPermitUploading(false);
    }
  };

  const getNormalizedRoomConfig = () => {
    const normalizedRoomConfig = establishmentForm.room_config
      .map((room) => ({
        type: room.type.trim(),
        code: room.code.trim().toUpperCase(),
        count: Math.max(0, Number(room.count || 0)),
      }))
      .filter((room) => room.type && room.code);
    const roomTotal = normalizedRoomConfig.reduce((sum, room) => sum + room.count, 0);
    const totalRooms = roomTotal || establishmentForm.total_rooms;
    return { normalizedRoomConfig, totalRooms };
  };

  const getEstablishmentDuplicateMessage = (excludeId?: string | null) => {
    const duplicates = findPotentialEstablishmentDuplicates(establishments, {
      id: excludeId,
      name: establishmentForm.name,
      address: establishmentForm.address,
      reporting_mode: establishmentForm.reporting_mode,
      status: establishmentForm.status,
    });
    return formatPotentialDuplicateMessage(duplicates);
  };

  const handleSaveEstablishment = async () => {
    if (!establishmentForm.name || !establishmentForm.address || !establishmentForm.contact_number) {
      toast.error("Please fill in all required fields");
      return;
    }

    if (!isValidContactNumber(establishmentForm.contact_number)) {
      toast.error(CONTACT_NUMBER_ERROR);
      return;
    }

    const duplicateMessage = getEstablishmentDuplicateMessage(editingEstablishment?.id);
    if (duplicateMessage) {
      toast.error(duplicateMessage);
      return;
    }

    if (editingEstablishment) {
      const { error } = await supabase
        .from('establishments')
        .update({
          name: establishmentForm.name,
          type: establishmentForm.type,
          dot_classification: establishmentForm.dot_classification,
          address: establishmentForm.address,
          contact_number: establishmentForm.contact_number,
          reporting_mode: establishmentForm.reporting_mode,
          status: establishmentForm.status,
          business_permit_number: establishmentForm.business_permit_number.trim() || null,
        })
        .eq('id', editingEstablishment.id);
      
      if (error) {
        toast.error("Failed to update: " + error.message);
      } else {
        const statusChanged = editingEstablishment.status !== establishmentForm.status;
        let syncedStaffCount = 0;

        if (statusChanged && ["active", "inactive"].includes(establishmentForm.status)) {
          const { data: syncedStaffResult, error: staffSyncError } = await supabase.rpc('officer_sync_linked_staff_status', {
            p_establishment_id: editingEstablishment.id,
            p_status: establishmentForm.status,
          });

          if (staffSyncError) {
            toast.error("Establishment updated, but failed to sync linked staff status: " + staffSyncError.message);
            await Promise.all([fetchEstablishments(), fetchUsers()]);
            return;
          }

          syncedStaffCount = Number(syncedStaffResult || 0);
        }

        toast.success(
          statusChanged
            ? `Establishment updated successfully${syncedStaffCount ? ` and ${syncedStaffCount} linked staff user${syncedStaffCount === 1 ? "" : "s"} set to ${establishmentForm.status}` : ""}`
            : "Establishment updated successfully"
        );
        await Promise.all([fetchEstablishments(), fetchUsers()]);
        setShowEstablishmentModal(false);
      }
    } else {
      const { normalizedRoomConfig, totalRooms } = getNormalizedRoomConfig();
      const { error } = await supabase
        .from('establishments')
        .insert([{
          name: establishmentForm.name,
          type: establishmentForm.type,
          dot_classification: establishmentForm.dot_classification,
          address: establishmentForm.address,
          contact_number: establishmentForm.contact_number,
          total_rooms: totalRooms,
          reporting_mode: establishmentForm.reporting_mode,
          amenities: setRoomConfigInAmenities("", normalizedRoomConfig),
          status: establishmentForm.status,
          business_permit_number: establishmentForm.business_permit_number.trim() || null,
        }]);
      
      if (error) {
        toast.error("Failed to add: " + error.message);
      } else {
        toast.success("Establishment added successfully");
        fetchEstablishments();
        setShowEstablishmentModal(false);
      }
    }
  };

  const createOnboardingEstablishment = async (normalizedRoomConfig: EstablishmentRoomConfig[], totalRooms: number) => {
    const payload = {
      p_name: establishmentForm.name.trim(),
      p_type: establishmentForm.type,
      p_address: establishmentForm.address.trim(),
      p_contact_number: establishmentForm.contact_number.trim(),
      p_total_rooms: totalRooms,
      p_reporting_mode: establishmentForm.reporting_mode,
      p_amenities: setRoomConfigInAmenities("", normalizedRoomConfig),
      p_status: establishmentForm.status,
    };

    const { data: rpcId, error: rpcError } = await supabase.rpc('create_officer_onboarding_establishment', payload);

    if (!rpcError && rpcId) {
      const { error: classificationError } = await supabase
        .from("establishments")
        .update({
          dot_classification: establishmentForm.dot_classification,
          business_permit_number: establishmentForm.business_permit_number.trim() || null,
        })
        .eq("id", rpcId);
      if (classificationError) throw classificationError;
      return rpcId as string;
    }

    const { data: establishment, error: establishmentError } = await supabase
      .from('establishments')
      .insert([{
        name: payload.p_name,
        type: payload.p_type,
        dot_classification: establishmentForm.dot_classification,
        address: payload.p_address,
        contact_number: payload.p_contact_number,
        total_rooms: payload.p_total_rooms,
        reporting_mode: payload.p_reporting_mode,
        amenities: payload.p_amenities,
        status: payload.p_status,
        business_permit_number: establishmentForm.business_permit_number.trim() || null,
      }])
      .select('id')
      .single();

    if (establishmentError || !establishment?.id) {
      const detail = rpcError && rpcError.code !== 'PGRST202' ? ` RPC failed: ${rpcError.message}.` : "";
      throw new Error(`${establishmentError?.message || "Failed to create establishment"}.${detail}`);
    }

    return establishment.id as string;
  };

  const callOfficerOtpApi = async (path: string, body: Record<string, unknown>) => {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;

    if (sessionError || !accessToken) {
      throw new Error("Officer session expired. Please sign in again.");
    }

    const response = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(body),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(result.error || "OTP request failed");
    }

    return result;
  };

  const handleCreateStaffWithEstablishment = async () => {
    const email = newAccountForm.email.trim().toLowerCase();

    if (!establishmentForm.name || !establishmentForm.address || !establishmentForm.contact_number || !newAccountForm.full_name || !email || !newAccountForm.password) {
      toast.error("Please fill in all required establishment and account fields");
      return;
    }

    if (!establishmentForm.contact_number || !/^\d{11}$/.test(establishmentForm.contact_number)) {
      toast.error("Contact number must contain exactly 11 digits");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(email)) {
      toast.error("Please use a valid work email address");
      return;
    }

    if (newAccountForm.password.length < 8) {
      toast.error("Temporary password must be at least 8 characters");
      return;
    }

    if (newAccountForm.password !== newAccountForm.confirm_password) {
      toast.error("Passwords do not match");
      return;
    }

    const duplicateMessage = getEstablishmentDuplicateMessage();
    if (duplicateMessage) {
      toast.error(duplicateMessage);
      return;
    }

    setOnboardingSaving(true);

    try {
      const { data: existingProfile, error: existingProfileError } = await supabase
        .from('profiles')
        .select('id, status')
        .eq('email', email)
        .eq('status', 'active')
        .maybeSingle();

      if (existingProfileError) {
        throw new Error(existingProfileError.message);
      }

      if (existingProfile?.id) {
        throw new Error("An active VistaBalayan profile already exists for this work email address. Delete that user first or use another work email.");
      }

      const accountResult = await callOfficerOtpApi('/api/create-staff-account', {
        email: email,
        password: newAccountForm.password,
        fullName: newAccountForm.full_name.trim(),
        contactNumber: establishmentForm.contact_number,
      });

      const userId = accountResult.userId as string | undefined;
      if (!userId) {
        throw new Error("The server did not return a staff user ID");
      }

      const { normalizedRoomConfig, totalRooms } = getNormalizedRoomConfig();
      let createdEstablishmentId: string | null = null;

      try {
        createdEstablishmentId = await createOnboardingEstablishment(normalizedRoomConfig, totalRooms);

        if (onboardingPermitFiles.length > 0) {
          const { data: createdEstablishment, error: createdEstablishmentError } = await supabase
            .from("establishments")
            .select("amenities")
            .eq("id", createdEstablishmentId)
            .single();
          if (createdEstablishmentError) throw createdEstablishmentError;
          const { error: permitUpdateError } = await supabase
            .from("establishments")
            .update({ amenities: setBusinessPermitAssetsInAmenities(createdEstablishment?.amenities, onboardingPermitFiles), updated_at: new Date().toISOString() })
            .eq("id", createdEstablishmentId);
          if (permitUpdateError) throw permitUpdateError;
        }

        const { error: profileRpcError } = await supabase.rpc('complete_officer_onboarding_staff_profile', {
          p_user_id: userId,
          p_email: email,
          p_full_name: newAccountForm.full_name.trim(),
          p_establishment_id: createdEstablishmentId,
          p_status: 'active',
        });

        if (profileRpcError) {
          throw new Error(profileRpcError.message);
        }
      } catch (profileError) {
        if (createdEstablishmentId) {
          await supabase.from('establishments').delete().eq('id', createdEstablishmentId);
        }
        throw profileError;
      }

      toast.success("Staff account and establishment created. The staff can verify or update the work email address from their Profile page.");
      setShowOnboardingModal(false);
      setOnboardingStep("form");
      setOtpCode("");
      setPendingOnboarding(null);
      fetchEstablishments();
      fetchUsers();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      toast.error(`Failed to create account: ${message}`);
    } finally {
      setOnboardingSaving(false);
    }
  };

  const handleVerifyOnboardingOtp = async () => {
    toast.info("OTP is no longer required during account creation. Click Create Account instead.");
  };

  const handleDeleteEstablishment = (id: string) => {
    setDeleteTarget({ type: "establishment", id });
    setShowDeleteConfirm(true);
  };

  const handleAddUser = () => {
    setEditingUser(null);
    setUserForm({
      full_name: "",
      email: "",
      role: "establishment_staff",
      establishment_id: "",
      status: "active",
    });
    setShowUserModal(true);
  };

  const handleEditUser = (id: string) => {
    const user = users.find((u) => u.id === id);
    if (user) {
      setEditingUser(user);
      setUserForm({
        full_name: user.full_name || "",
        email: user.email,
        role: user.role,
        establishment_id: user.establishment_id || "",
        status: user.status || "active",
      });
      setShowUserModal(true);
    }
  };

  const handleSaveUser = async () => {
    if (!userForm.full_name || !userForm.email) {
      toast.error("Please fill in all required fields");
      return;
    }

    if (editingUser) {
      const { error } = await supabase.rpc('officer_update_user_profile', {
        p_user_id: editingUser.id,
        p_full_name: userForm.full_name.trim(),
        // Editing a user must not change the user's role. Role assignment is
        // controlled by the account/onboarding flow and database policy.
        p_role: editingUser.role,
        p_establishment_id: userForm.establishment_id || null,
        p_status: userForm.status,
      });
      
      if (error) {
        toast.error("Failed to update: " + error.message);
      } else {
        toast.success("User updated successfully");
        await Promise.all([fetchUsers(), fetchEstablishments()]);
        setShowUserModal(false);
      }
    } else {
      toast.info("To add new users, please use Supabase Authentication dashboard first, then assign them here.");
    }
  };

  const handleDeleteUser = (id: string) => {
    const user = users.find((profile) => profile.id === id);

    if (!user) {
      toast.error("Could not find this user. Please refresh and try again.");
      return;
    }

    if (user.role !== "establishment_staff") {
      toast.error("Only establishment staff users can be removed from this screen.");
      return;
    }

    setDeleteTarget({ type: "user", id });
    setShowDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;

    if (deleteTarget.type === "establishment") {
      let removeErrorMessage: string | null = null;
      let staffRemoved = 0;

      const { data: rpcResult, error: rpcError } = await supabase.rpc('delete_officer_establishment_with_staff', {
        p_establishment_id: deleteTarget.id,
      });

      if (rpcError) {
        const isMissingRpc = rpcError.code === '42883' || rpcError.code === 'PGRST202' || /delete_officer_establishment_with_staff/i.test(rpcError.message || '');

        if (isMissingRpc) {
          removeErrorMessage = "The verified hard-delete database function is not installed yet. Apply the Supabase admin migration, then try deleting again.";
        } else {
          removeErrorMessage = rpcError.message;
        }
      } else {
        const result = (Array.isArray(rpcResult) ? rpcResult[0] : rpcResult) as { establishment_deleted?: number; staff_profiles_deleted?: number } | null;
        if ((result?.establishment_deleted || 0) !== 1) {
          removeErrorMessage = "The database did not confirm that the establishment was deleted.";
        }
        staffRemoved = result?.staff_profiles_deleted || 0;
      }

      if (!removeErrorMessage) {
        const { data: stillExistingEstablishment, error: verifyError } = await supabase
          .from('establishments')
          .select('id, status')
          .eq('id', deleteTarget.id)
          .maybeSingle();

        if (verifyError) {
          removeErrorMessage = verifyError.message;
        } else if (stillExistingEstablishment) {
          removeErrorMessage = "The database still shows this establishment after delete. No success message was shown because the record was not actually removed.";
        }
      }

      if (removeErrorMessage) {
        toast.error("Failed to delete establishment: " + removeErrorMessage);
        await Promise.all([fetchEstablishments(), fetchUsers()]);
      } else {
        setEstablishments((current) => current.filter((establishment) => establishment.id !== deleteTarget.id));
        setUsers((current) => current.filter((user) => user.establishment_id !== deleteTarget.id));
        toast.success(`Establishment deleted successfully${staffRemoved ? ` with ${staffRemoved} linked staff user${staffRemoved === 1 ? "" : "s"}` : ""}`);
        await Promise.all([fetchEstablishments(), fetchUsers()]);
      }
    } else {
      const userToRemove = users.find((user) => user.id === deleteTarget.id);

      if (!userToRemove || userToRemove.role !== 'establishment_staff') {
        toast.error("Only establishment staff users can be removed from this screen.");
      } else {
        let removeErrorMessage: string | null = null;
        const linkedEstablishmentId = userToRemove.establishment_id;

        const { error: rpcError } = await supabase.rpc('remove_officer_user', {
          p_user_id: deleteTarget.id,
        });

        if (rpcError) {
          removeErrorMessage = /remove_officer_user/i.test(rpcError.message || '')
            ? "The verified user-and-establishment removal database function is not installed yet. Apply the Supabase migration, then try removing the user again."
            : rpcError.message;
        }

        if (!removeErrorMessage && linkedEstablishmentId) {
          const { data: stillExistingEstablishment, error: establishmentVerifyError } = await supabase
            .from('establishments')
            .select('id')
            .eq('id', linkedEstablishmentId)
            .maybeSingle();

          if (establishmentVerifyError) {
            removeErrorMessage = establishmentVerifyError.message;
          } else if (stillExistingEstablishment) {
            removeErrorMessage = "The database still shows the linked establishment after user removal. No success message was shown because the establishment was not actually deleted.";
          }
        }

        if (!removeErrorMessage) {
          const { data: stillActiveUser, error: verifyError } = await supabase
            .from('profiles')
            .select('id, status, establishment_id')
            .eq('id', deleteTarget.id)
            .eq('status', 'active')
            .maybeSingle();

          if (verifyError) {
            removeErrorMessage = verifyError.message;
          } else if (stillActiveUser) {
            removeErrorMessage = "The database still shows this user as active. The Supabase removal RPC/policies need to be applied.";
          }
        }

        if (removeErrorMessage) {
          toast.error("Failed to remove user: " + removeErrorMessage);
        } else {
          setUsers((current) => current.filter((user) => user.id !== deleteTarget.id && (!linkedEstablishmentId || user.establishment_id !== linkedEstablishmentId)));
          toast.success(linkedEstablishmentId ? "User and linked establishment removed successfully" : "User removed successfully");
          await Promise.all([fetchUsers(), fetchEstablishments()]);
        }
      }
    }
    setShowDeleteConfirm(false);
    setDeleteTarget(null);
  };

  const handleBusinessPermitUpload = async (event: React.ChangeEvent<HTMLInputElement>, targetEstablishment?: Establishment | null) => {
    const establishment = targetEstablishment || editingEstablishment;
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!establishment || files.length === 0) return;

    setPermitUploading(true);
    try {
      const assets = getBusinessPermitAssets(establishment);
      for (const file of files) {
        const allowed = file.type.startsWith("image/") || ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(file.type);
        if (!allowed) {
          toast.error(`${file.name}: upload an image, PDF, DOC, or DOCX file.`);
          continue;
        }
        if (file.size > 2_000_000) {
          toast.error(`${file.name}: maximum file size is 2 MB.`);
          continue;
        }

        const url = file.type.startsWith("image/")
          ? await compressBusinessPermitImage(file)
          : await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
              reader.onload = () => resolve(String(reader.result));
              reader.readAsDataURL(file);
            });
        if (file.type.startsWith("image/") && url.length > 900_000) {
          toast.error(`${file.name}: compressed image is still too large. Use a cropped photo.`);
          continue;
        }
        assets.push({ url, name: file.name, type: file.type, kind: file.type.startsWith("image/") ? "image" : "file" });
      }

      if (assets.length === getBusinessPermitAssets(establishment).length) return;
      const amenities = setBusinessPermitAssetsInAmenities(establishment.amenities, assets);
      const { error } = await supabase.from("establishments").update({ amenities, updated_at: new Date().toISOString() }).eq("id", establishment.id);
      if (error) throw error;

      const updated = { ...establishment, amenities };
      setEditingEstablishment(updated);
      setEstablishments((current) => current.map((item) => item.id === updated.id ? updated : item));
      toast.success(`${assets.length - getBusinessPermitAssets(establishment).length} permit file(s) uploaded.`);
    } catch (error) {
      toast.error(`Failed to upload permit files: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setPermitUploading(false);
    }
  };

  const requestDeleteBusinessPermitAsset = (asset: BusinessPermitAsset) => {
    setPermitDeleteAsset(asset);
  };

  const confirmDeleteBusinessPermitAsset = async () => {
    const asset = permitDeleteAsset;
    if (!editingEstablishment || !asset) return;
    const currentAssets = getBusinessPermitAssets(editingEstablishment);
    const nextAssets = currentAssets.filter((candidate) => !(candidate.name === asset.name && candidate.url === asset.url));
    const amenities = setBusinessPermitAssetsInAmenities(editingEstablishment.amenities, nextAssets);
    const { error } = await supabase.from("establishments").update({ amenities, updated_at: new Date().toISOString() }).eq("id", editingEstablishment.id);
    if (error) {
      toast.error(`Failed to delete permit file: ${error.message}`);
      return;
    }
    const updated = { ...editingEstablishment, amenities };
    setEditingEstablishment(updated);
    setEstablishments((current) => current.map((item) => item.id === updated.id ? updated : item));
    setPermitPreviewAsset(null);
    setPermitDeleteAsset(null);
    toast.success(`Deleted ${asset.name}`);
  };

  const handleExportEstablishments = () => {
    const exportableEstablishments = filteredEstablishments.filter((establishment) => Boolean(establishment.business_permit_number?.trim()));
    downloadCsv(
      datestampedFilename("establishments"),
      ["Name", "Type", "Address", "Contact", "Rooms", "Business Permit Number", "Staff", "Status"],
      exportableEstablishments.map((establishment) => [
        establishment.name,
        establishment.type,
        establishment.address,
        establishment.contact_number,
        establishment.total_rooms || 0,
        establishment.business_permit_number,
        staffCountByEstablishment[establishment.id] || 0,
        establishment.status,
      ])
    );
    toast.success(`Exported ${exportableEstablishments.length} establishment(s) with permits`);
  };

  const handleExportUsers = () => {
    downloadCsv(
      datestampedFilename("users"),
      ["Full Name", "Email", "Role", "Establishment", "Status", "Created At"],
      filteredUsers.map((user) => {
        const establishment = establishments.find((e) => e.id === user.establishment_id);
        return [
          user.full_name || "Unknown",
          user.email,
          user.role === "municipal_officer" ? "Municipal Tourism Officer" : "Establishment Staff",
          establishment?.name || "N/A",
          user.status,
          user.created_at,
        ];
      })
    );
    toast.success(`Exported ${filteredUsers.length} user(s)`);
  };

  if (loading) {
    return <LoadingState label="Loading establishments" />;
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="relative overflow-hidden rounded-[2rem] border border-white/20 tourism-panel-dark p-5 shadow-[0_28px_90px_rgba(7,59,76,0.22)] sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-100">Tourism network</p>
          <h1 className="mt-2 text-xl sm:text-3xl font-semibold text-white">Establishments</h1>
          <p className="text-slate-200 mt-1 text-sm sm:text-base">
            Manage tourism establishments, staff assignments, and public listing records
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row lg:items-end">
          <button
            onClick={activeTab === "establishments" ? handleExportEstablishments : handleExportUsers}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition font-medium text-sm sm:text-base whitespace-nowrap"
          >
            Export {activeTab === "establishments" ? "Establishments" : "Users"}
          </button>
          <button
            onClick={handleAddStaffEstablishment}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium text-sm sm:text-base whitespace-nowrap"
          >
            <span>Add User</span>
          </button>
        </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200">
        <div className="flex border-b border-gray-200 overflow-x-auto">
          <button
            onClick={() => setActiveTab("establishments")}
            className={`flex items-center gap-2 px-4 sm:px-6 py-3 sm:py-4 font-medium border-b-2 transition whitespace-nowrap ${
              activeTab === "establishments"
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-gray-600 hover:text-gray-900"
            }`}
          >
            <Building2 className="w-4 h-4 sm:w-5 sm:h-5" />
            <span className="text-sm sm:text-base">Establishments</span>
          </button>
          <button
            onClick={() => setActiveTab("users")}
            className={`flex items-center gap-2 px-4 sm:px-6 py-3 sm:py-4 font-medium border-b-2 transition whitespace-nowrap ${
              activeTab === "users"
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-gray-600 hover:text-gray-900"
            }`}
          >
            <UserCog className="w-4 h-4 sm:w-5 sm:h-5" />
            <span className="text-sm sm:text-base">Users</span>
          </button>
        </div>
      </div>

      {activeTab === "establishments" ? (
        <>
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 sm:p-6">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
              <div className="col-span-1 md:col-span-1">
                <label className="mb-2 block text-xs font-medium text-gray-700 sm:text-sm">Search</label>
                <div className="relative">
                  <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search establishments..."
                    className="w-full rounded-lg border border-gray-300 py-2 pl-10 pr-3 text-sm outline-none focus:border-transparent focus:ring-2 focus:ring-blue-500 sm:pr-4 sm:text-base"
                  />
                </div>
              </div>
              <div>
                <label className="mb-2 block truncate text-xs font-medium text-gray-700 sm:text-sm">Type</label>
                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-2 py-2.5 text-sm outline-none transition-all focus:border-[#1CA7C9] focus:ring-2 focus:ring-[#1CA7C9]/50 sm:px-4 sm:text-base"
                >
                  <option value="all">All Types</option>
                  {DOT_ESTABLISHMENT_CLASSES.map((item) => <option key={item.code} value={item.label}>{item.code} — {item.label}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-2 block truncate text-xs font-medium text-gray-700 sm:text-sm">Status</label>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-2 py-2.5 text-sm outline-none transition-all focus:border-[#1CA7C9] focus:ring-2 focus:ring-[#1CA7C9]/50 sm:px-4 sm:text-base"
                >
                  <option value="all">All Status</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="mb-2 block truncate text-xs font-medium text-gray-700 sm:text-sm">Business Permit</label>
                <select
                  value={filterPermit}
                  onChange={(e) => setFilterPermit(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-2 py-2.5 text-sm outline-none transition-all focus:border-[#1CA7C9] focus:ring-2 focus:ring-[#1CA7C9]/50 sm:px-4 sm:text-base"
                >
                  <option value="all">All Permit Status</option>
                  <option value="has_permit">Has Permit</option>
                  <option value="no_permit">No Permit</option>
                </select>
              </div>
            </div>
          </div>

          {/* Statistics */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4 md:gap-6">
            <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm sm:p-6">
              <div className="mb-2 flex items-center gap-2 sm:gap-3">
                <Building2 className="h-4 w-4 shrink-0 text-blue-600" />
                <p className="text-xs text-gray-600 sm:text-sm">Total Establishments</p>
              </div>
              <p className="text-2xl font-bold text-gray-900 sm:text-3xl">{filteredEstablishments.length}</p>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm sm:p-6">
              <div className="mb-2 flex items-center gap-2 sm:gap-3">
                <Building2 className="h-4 w-4 shrink-0 text-green-600" />
                <p className="text-xs text-gray-600 sm:text-sm">Active</p>
              </div>
              <p className="text-2xl font-bold text-gray-900 sm:text-3xl">{filteredEstablishments.filter((e) => e.status === "active").length}</p>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm sm:p-6">
              <div className="mb-2 flex items-center gap-2 sm:gap-3">
                <Building2 className="h-4 w-4 shrink-0 text-purple-600" />
                <p className="text-xs text-gray-600 sm:text-sm">With Rooms</p>
              </div>
              <p className="text-2xl font-bold text-gray-900 sm:text-3xl">{filteredEstablishments.filter((e) => e.total_rooms > 0).length}</p>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm sm:p-6">
              <div className="mb-2 flex items-center gap-2 sm:gap-3">
                <Building2 className="h-4 w-4 shrink-0 text-orange-600" />
                <p className="text-xs text-gray-600 sm:text-sm">Total Rooms</p>
              </div>
              <p className="text-2xl font-bold text-gray-900 sm:text-3xl">{filteredEstablishments.reduce((sum, e) => sum + (e.total_rooms || 0), 0)}</p>
            </div>
          </div>

          {/* Establishments Table */}
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
            <div ref={establishmentsTableRef} className="max-h-[26rem] overflow-auto overscroll-contain touch-none [-webkit-overflow-scrolling:touch]">
              <div className="min-w-full">
                <table className="w-full min-w-[1050px]">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="sticky left-0 top-0 z-30 w-[12rem] bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider shadow-[2px_0_4px_rgba(148,163,184,0.24)] sm:w-[16rem] sm:px-4 sm:py-3 sm:text-xs">Establishment</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Type</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Address</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Contact</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Rooms</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Permit</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Status</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {filteredEstablishments.length > 0 ? (
                    filteredEstablishments.map((establishment) => (
                      <tr key={establishment.id} className="group hover:bg-gray-50">
                        <td className="sticky left-0 z-10 max-w-[12rem] bg-white px-2 py-2 text-[10px] text-gray-900 shadow-[2px_0_4px_rgba(148,163,184,0.18)] group-hover:bg-gray-50 sm:max-w-[16rem] sm:px-4 sm:py-3 sm:text-sm" title={establishment.name}>
                          <span className="block truncate font-medium">{establishment.name}</span>
                        </td>
                        <td className="px-2 py-2 sm:px-4 sm:py-3 text-[10px] text-gray-600 sm:text-sm">{canonicalEstablishmentType(establishment)}</td>
                        <td className="px-2 py-2 sm:px-4 sm:py-3">
                          <div className="flex min-w-0 items-center gap-2 text-gray-600">
                            <MapPin className="w-4 h-4 shrink-0" />
                            <span className="block max-w-[14rem] truncate text-[10px] sm:text-xs" title={establishment.address}>{establishment.address}</span>
                          </div>
                        </td>
                        <td className="px-2 py-2 sm:px-4 sm:py-3">
                          <div className="flex items-center gap-2 text-gray-600">
                            <Phone className="w-4 h-4" />
                            <span className="text-[10px] sm:text-xs">{establishment.contact_number}</span>
                                                      </div>
                        </td>
                        <td className="px-2 py-2 sm:px-4 sm:py-3 text-[10px] text-gray-900 sm:text-sm">{establishment.total_rooms || "N/A"}</td>
                        <td className="px-2 py-2 sm:px-4 sm:py-3">
                          {Boolean(establishment.business_permit_number?.trim()) || getBusinessPermitAssets(establishment).length > 0 ? (
                            <button type="button" onClick={() => openPermitDetails(establishment)} className="inline-flex items-center rounded-full border border-[#B8D2C4] bg-[#E7F0EA] px-2.5 py-1 text-xs font-semibold text-[#4E765F] shadow-[inset_2px_2px_4px_rgba(163,177,198,0.22),inset_-2px_-2px_4px_rgba(255,255,255,0.6)] hover:bg-[#DCEBE1] focus:outline-none focus:ring-2 focus:ring-[#1CA7C9] focus:ring-offset-1">
                              Has permit
                            </button>
                          ) : (
                            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-500">
                              No permit
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 sm:px-4 sm:py-3">
                          <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${
                            establishment.status === "active" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-700"
                          }`}>
                            {establishment.status === "active" ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-2 py-2 sm:px-4 sm:py-3">
                          <div className="flex items-center gap-2">
                            <button onClick={() => handleEditEstablishment(establishment.id)} className="p-1 text-gray-600 hover:bg-gray-100 rounded transition">
                              <Edit className="w-4 h-4" />
                            </button>
                            <button onClick={() => handleDeleteEstablishment(establishment.id)} className="p-1 text-red-600 hover:bg-red-50 rounded transition">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-gray-500">
                        No establishments found. Click "Add Record" to get started.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Users Filters */}
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 sm:p-6">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
              <div className="col-span-2 md:col-span-1">
                <label className="mb-2 block text-xs font-medium text-gray-700 sm:text-sm">Search</label>
                <div className="relative">
                  <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search by name or email..."
                    className="w-full rounded-lg border border-gray-300 py-2 pl-10 pr-3 text-sm outline-none focus:border-transparent focus:ring-2 focus:ring-blue-500 sm:pr-4 sm:text-base"
                  />
                </div>
              </div>
              <div className="col-span-1 md:col-span-1">
                <label className="mb-2 block truncate text-xs font-medium text-gray-700 sm:text-sm">Role</label>
                <select
                  value={filterRole}
                  onChange={(e) => setFilterRole(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-2 py-2.5 text-sm outline-none transition-all focus:border-[#1CA7C9] focus:ring-2 focus:ring-[#1CA7C9]/50 sm:px-4 sm:text-base"
                >
                  <option value="all">All Roles</option>
                  <option value="municipal_officer">Municipal Tourism Officer</option>
                  <option value="establishment_staff">Establishment Staff</option>
                </select>
              </div>
              <div className="col-span-1 md:col-span-1">
                <label className="mb-2 block truncate text-xs font-medium text-gray-700 sm:text-sm">Status</label>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-2 py-2.5 text-sm outline-none transition-all focus:border-[#1CA7C9] focus:ring-2 focus:ring-[#1CA7C9]/50 sm:px-4 sm:text-base"
                >
                  <option value="all">All Status</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
          </div>

          {/* Users Statistics */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4 md:gap-6">
            <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm sm:p-6">
              <div className="mb-2 flex items-center gap-2 sm:gap-3">
                <UserCog className="h-4 w-4 shrink-0 text-blue-600" />
                <p className="text-xs text-gray-600 sm:text-sm">Total Users</p>
              </div>
              <p className="text-2xl font-bold text-gray-900 sm:text-3xl">{users.length}</p>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm sm:p-6">
              <div className="mb-2 flex items-center gap-2 sm:gap-3">
                <UserCog className="h-4 w-4 shrink-0 text-green-600" />
                <p className="text-xs text-gray-600 sm:text-sm">Active Users</p>
              </div>
              <p className="text-2xl font-bold text-gray-900 sm:text-3xl">{users.filter((u) => u.status === "active").length}</p>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm sm:p-6">
              <div className="mb-2 flex items-center gap-2 sm:gap-3">
                <Shield className="h-4 w-4 shrink-0 text-purple-600" />
                <p className="text-xs text-gray-600 sm:text-sm">Officers</p>
              </div>
              <p className="text-2xl font-bold text-gray-900 sm:text-3xl">{users.filter((u) => u.role === "municipal_officer").length}</p>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm sm:p-6">
              <div className="mb-2 flex items-center gap-2 sm:gap-3">
                <UserCog className="h-4 w-4 shrink-0 text-orange-600" />
                <p className="text-xs text-gray-600 sm:text-sm">Staff</p>
              </div>
              <p className="text-2xl font-bold text-gray-900 sm:text-3xl">{users.filter((u) => u.role === "establishment_staff").length}</p>
            </div>
          </div>

          {/* Users Table */}
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
            <div ref={usersTableRef} className="max-h-[26rem] overflow-auto overscroll-contain touch-none [-webkit-overflow-scrolling:touch]">
              <div className="min-w-full">
                <table className="w-full min-w-[800px] table-fixed">
                <colgroup>
                  <col className="w-[14rem] sm:w-[18rem]" />
                  <col className="w-[14rem] sm:w-[18rem]" />
                  <col className="w-[14rem] sm:w-[18rem]" />
                  <col className="w-[7rem] sm:w-[9rem]" />
                  <col className="w-[7rem] sm:w-[9rem]" />
                </colgroup>
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="sticky left-0 top-0 z-30 w-[14rem] bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-gray-700 shadow-[2px_0_4px_rgba(148,163,184,0.24)] sm:w-[18rem] sm:px-4 sm:py-3 sm:text-xs">User</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Role</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Establishment</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Status</th>
                    <th className="sticky top-0 z-20 bg-gray-50 px-2 py-2 text-left text-[10px] font-semibold text-gray-700 uppercase tracking-wider sm:px-4 sm:py-3 sm:text-xs">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {filteredUsers.length > 0 ? (
                    filteredUsers.map((user) => {
                      const establishment = establishments.find(e => e.id === user.establishment_id);
                      return (
                        <tr key={user.id} className="group hover:bg-gray-50">
                          <td className="sticky left-0 z-10 w-[14rem] bg-white px-2 py-2 shadow-[2px_0_4px_rgba(148,163,184,0.18)] group-hover:bg-gray-50 sm:w-[18rem] sm:px-4 sm:py-3">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[10px] leading-4 text-gray-900 sm:text-sm sm:leading-5" title={user.full_name || "Unknown"}>{user.full_name || "Unknown"}</p>
                              <div className="flex min-w-0 items-center gap-1 text-gray-500 text-sm">
                                <Mail className="w-3 h-3 shrink-0" />
                                <span className="min-w-0 truncate" title={user.email}>{user.email}</span>
                              </div>
                            </div>
                          </td>
                          <td className="px-2 py-2 sm:px-4 sm:py-3">
                            <div className="flex items-center gap-2">
                              <Shield className="w-4 h-4 text-purple-600" />
                              <span className="text-sm text-gray-700">{user.role === "municipal_officer" ? "Municipal Tourism Officer" : "Establishment Staff"}</span>
                            </div>
                          </td>
                          <td className="px-2 py-2 sm:px-4 sm:py-3 text-[10px] text-gray-600 sm:text-sm">{establishment?.name || "N/A"}</td>
                          <td className="px-2 py-2 sm:px-4 sm:py-3">
                            <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${
                              user.status === "active" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-700"
                            }`}>
                              {user.status === "active" ? "Active" : "Inactive"}
                            </span>
                          </td>
                          <td className="px-2 py-2 sm:px-4 sm:py-3">
                            <div className="flex items-center gap-2">
                              <button onClick={() => handleEditUser(user.id)} className="p-1 text-gray-600 hover:bg-gray-100 rounded transition">
                                <Edit className="w-4 h-4" />
                              </button>
                              <button onClick={() => handleDeleteUser(user.id)} className="p-1 text-red-600 hover:bg-red-50 rounded transition">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-gray-500">
                        No users found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        </>
      )}


      {/* Combined Staff + Establishment Modal */}
      {showOnboardingModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white rounded-t-2xl">
              <div>
                <h2 className="text-2xl font-bold text-gray-900">Add User</h2>
                <p className="mt-1 text-sm text-gray-500">Create the staff login and linked establishment now. The staff can verify the work email address later from their Profile page.</p>
              </div>
              <button onClick={() => setShowOnboardingModal(false)} className="p-2 hover:bg-gray-100 rounded-lg transition-colors" disabled={onboardingSaving}>
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <div className="p-6 space-y-6">
              {onboardingStep === "form" ? (
                <>
                  <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4">
                    <h3 className="font-semibold text-gray-900">Staff account</h3>
                    <p className="text-sm text-gray-600 mt-1">A valid work email address is required. No OTP is required to create the account; email verification is available after the staff signs in.</p>
                    <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div><label className="block text-sm font-medium text-gray-700 mb-2">Full Name *</label><input type="text" value={newAccountForm.full_name} onChange={(e) => setNewAccountForm({ ...newAccountForm, full_name: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="Staff full name" /></div>
                      <div><label className="block text-sm font-medium text-gray-700 mb-2">Work Email Address *</label><input type="email" value={newAccountForm.email} onChange={(e) => setNewAccountForm({ ...newAccountForm, email: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="staff@email.com" /></div>
                      <div><label className="block text-sm font-medium text-gray-700 mb-2">Temporary Password *</label><input type="password" value={newAccountForm.password} onChange={(e) => setNewAccountForm({ ...newAccountForm, password: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="Minimum 8 characters" /></div>
                      <div><label className="block text-sm font-medium text-gray-700 mb-2">Confirm Password *</label><input type="password" value={newAccountForm.confirm_password} onChange={(e) => setNewAccountForm({ ...newAccountForm, confirm_password: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="Re-type password" /></div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-gray-200 p-4">
                    <h3 className="font-semibold text-gray-900">Establishment details</h3>
                    <p className="text-sm text-gray-500 mt-1">This establishment will be created immediately with the staff account.</p>
                    <div className="mt-4 space-y-4">
                      <div><label className="block text-sm font-medium text-gray-700 mb-2">Establishment Name *</label><input type="text" value={establishmentForm.name} onChange={(e) => setEstablishmentForm({ ...establishmentForm, name: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="Enter establishment name" /></div>
                      <div><label className="block text-sm font-medium text-gray-700 mb-2">Establishment Class *</label><select value={establishmentForm.dot_classification} onChange={(e) => setEstablishmentClass(e.target.value as DotClassification)} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all">{DOT_ESTABLISHMENT_CLASSES.map((item) => <option key={item.code} value={item.code}>{item.code} — {item.label}</option>)}</select></div>
                      <div><label className="block text-sm font-medium text-gray-700 mb-2">Report Types *</label><select value={establishmentForm.reporting_mode} onChange={(e) => setEstablishmentForm({ ...establishmentForm, reporting_mode: e.target.value as ReportingMode })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all"><option value="accommodation">Accommodation reports</option><option value="visitor">Day-tour reports</option><option value="both">Day-tour and accommodation reports</option></select><p className="mt-1 text-xs text-gray-500">Choose both for day visitors and accommodation guests.</p></div>
                      <div><label className="block text-sm font-medium text-gray-700 mb-2">Address *</label><input type="text" value={establishmentForm.address} onChange={(e) => setEstablishmentForm({ ...establishmentForm, address: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="Enter address" /></div>
                      <div><label className="block text-sm font-medium text-gray-700 mb-2">Contact Number *</label><input type="text" inputMode="numeric" pattern="[0-9]{11}" maxLength={11} value={establishmentForm.contact_number} onChange={(e) => setEstablishmentForm({ ...establishmentForm, contact_number: e.target.value.replace(/\D/g, "").slice(0, 11) })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="09171234567" /><p className="mt-1 text-xs text-gray-500">Enter exactly 11 digits. Letters, symbols, and extra digits are not accepted.</p></div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">Business Permit Number</label>
                        <input type="text" value={establishmentForm.business_permit_number} onChange={(e) => setEstablishmentForm({ ...establishmentForm, business_permit_number: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="Enter only after officer verification" />
                        <p className="mt-1 text-xs text-gray-500">Only a municipal tourism officer can record or change this number.</p>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">Permit Files</label>
                        <div className="flex items-stretch gap-2">
                          <div className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-gray-50 px-4 py-2.5 text-sm text-gray-600">
                            {onboardingPermitFiles.length > 0 ? `${onboardingPermitFiles.length} file(s) selected` : "No permit file selected"}
                          </div>
                          <label className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0F4C75] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0E5A72]">
                            <FileImage className="h-4 w-4" />
                            Files / photos
                            <input type="file" accept="image/*,.pdf,.doc,.docx" multiple onChange={handleOnboardingPermitSelection} disabled={permitUploading} className="hidden" />
                          </label>
                        </div>
                        {onboardingPermitFiles.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {onboardingPermitFiles.map((file, index) => (
                              <div key={`${file.name}-${index}`} className="flex items-center justify-between gap-2 text-xs text-gray-600">
                                <span className="min-w-0 truncate">{file.name}</span>
                                <button type="button" onClick={() => setOnboardingPermitFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))} className="shrink-0 font-medium text-red-600 hover:underline">Remove</button>
                              </div>
                            ))}
                          </div>
                        )}
                        <p className="mt-1 text-xs text-gray-500">Upload clear permit photos or a PDF/DOC/DOCX file for municipal review.</p>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-5">
                  <h3 className="font-semibold text-gray-900">Confirm work email OTP</h3>
                  <p className="text-sm text-gray-600 mt-1">Enter the 6-digit OTP sent to <span className="font-medium">{pendingOnboarding?.email}</span>. The staff profile and establishment will be created only after this code is accepted.</p>
                  <p className="mt-2 text-xs text-gray-500">If Supabase says the email rate limit was exceeded, use the OTP you already received. If no OTP arrived, wait about 1 hour before sending another OTP.</p>
                  <div className="mt-4 max-w-xs">
                    <label className="block text-sm font-medium text-gray-700 mb-2">6-digit OTP *</label>
                    <input type="text" inputMode="numeric" maxLength={6} value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className="w-full px-4 py-3 border border-gray-300 rounded-lg text-center text-2xl tracking-[0.4em] font-semibold focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="000000" />
                  </div>
                  <button type="button" onClick={() => { setOnboardingStep("form"); setOtpCode(""); setPendingOnboarding(null); }} className="mt-4 text-sm font-medium text-[#1293B8] hover:underline" disabled={onboardingSaving}>Edit details / resend OTP</button>
                </div>
              )}
            </div>
            <div className="p-6 border-t border-gray-100 flex justify-end gap-3 sticky bottom-0 bg-white rounded-b-2xl">
              <button onClick={() => setShowOnboardingModal(false)} className="px-5 py-2.5 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors font-medium text-gray-700" disabled={onboardingSaving}>Cancel</button>
              <button onClick={onboardingStep === "form" ? handleCreateStaffWithEstablishment : handleVerifyOnboardingOtp} disabled={onboardingSaving} className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-[#0F4C75] to-[#0E5A72] text-white rounded-lg hover:shadow-lg hover:shadow-[#1CA7C9]/30 transition-all font-medium disabled:opacity-60 disabled:cursor-not-allowed">
                {onboardingSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                {onboardingStep === "form" ? "Create Account" : "Confirm OTP and Create Account"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Establishment Modal */}
      {showEstablishmentModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white rounded-t-2xl">
              <h2 className="text-2xl font-bold text-gray-900">
                {editingEstablishment ? "Edit Establishment" : "Add New Establishment"}
              </h2>
              <button onClick={() => setShowEstablishmentModal(false)} className="p-2 hover:bg-gray-100 rounded-lg transition-colors">
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Establishment Name *</label>
                <input type="text" value={establishmentForm.name} onChange={(e) => setEstablishmentForm({ ...establishmentForm, name: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="Enter establishment name" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Establishment Class *</label>
                <select value={establishmentForm.dot_classification} onChange={(e) => setEstablishmentClass(e.target.value as DotClassification)} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all">
                  {DOT_ESTABLISHMENT_CLASSES.map((item) => <option key={item.code} value={item.code}>{item.code} — {item.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Report Types *</label>
                <select value={establishmentForm.reporting_mode} onChange={(e) => setEstablishmentForm({ ...establishmentForm, reporting_mode: e.target.value as "accommodation" | "visitor" | "both" })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all">
                  <option value="accommodation">Accommodation reports</option>
                  <option value="visitor">Day-tour reports</option>
                  <option value="both">Day-tour and accommodation reports</option>
                </select>
                <p className="mt-1 text-xs text-gray-500">Choose both for day visitors and accommodation guests.</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Address *</label>
                <input type="text" value={establishmentForm.address} onChange={(e) => setEstablishmentForm({ ...establishmentForm, address: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="Enter address" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Contact Number *</label>
                <input type="text" inputMode="numeric" pattern="[0-9]{11}" maxLength={11} value={establishmentForm.contact_number} onChange={(e) => setEstablishmentForm({ ...establishmentForm, contact_number: sanitizeContactNumber(e.target.value) })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="09171234567" />
                <p className="mt-1 text-xs text-gray-500">Enter exactly 11 digits. Letters, symbols, and extra digits are not accepted.</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Business Permit Number</label>
                <input type="text" value={establishmentForm.business_permit_number} onChange={(e) => setEstablishmentForm({ ...establishmentForm, business_permit_number: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="Enter only after officer verification" />
                <p className="mt-1 text-xs text-gray-500">Only a municipal tourism officer can record or change this number.</p>
                {editingEstablishment && (
                  <div className="mt-3">
                    <label className="block text-sm font-medium text-gray-700 mb-2">Permit Files</label>
                    <div className="flex items-stretch gap-2">
                      <div className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-gray-50 px-4 py-2.5 text-sm text-gray-600" aria-live="polite">
                        {getBusinessPermitAssets(editingEstablishment).length > 0
                          ? `${getBusinessPermitAssets(editingEstablishment).length} permit file(s) saved`
                          : "No permit file uploaded"}
                      </div>
                      <label className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0F4C75] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0E5A72]">
                        <FileImage className="h-4 w-4" />
                        Files / photos
                        <input
                          type="file"
                          accept="image/*,.pdf,.doc,.docx"
                          multiple
                          onChange={(event) => handleBusinessPermitUpload(event, editingEstablishment)}
                          disabled={permitUploading}
                          className="hidden"
                        />
                      </label>
                    </div>
                    {getBusinessPermitAssets(editingEstablishment).length > 0 && (
                      <div className="mt-2 space-y-1 rounded-lg border border-emerald-100 bg-emerald-50/60 p-2">
                        <p className="text-xs font-semibold text-emerald-800">Saved permit files</p>
                        {getBusinessPermitAssets(editingEstablishment).map((asset, index) => (
                          <div key={`${asset.name}-${index}`} className="flex items-center gap-2 text-xs text-[#0F4C75]">
                            <button type="button" onClick={() => setPermitPreviewAsset(asset)} className="flex min-w-0 flex-1 items-center gap-2 text-left hover:underline">
                              {asset.kind === "image" ? <img src={asset.url} alt="" className="h-8 w-8 rounded object-cover" /> : <FileImage className="h-4 w-4 shrink-0" />}
                              <span className="min-w-0 truncate">{asset.name}</span>
                            </button>
                            <button type="button" onClick={() => requestDeleteBusinessPermitAsset(asset)} className="shrink-0 rounded px-1.5 py-1 font-medium text-red-600 hover:bg-red-50 hover:underline" aria-label={`Delete ${asset.name}`}>Delete</button>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="mt-1 text-xs text-gray-500">Upload clear permit photos or a PDF/DOC/DOCX file for municipal review.</p>
                  </div>
                )}
                {!editingEstablishment && (
                  <div data-establishment-room-fields="add-only">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">Number of Rooms *</label>
                    <input type="number" value={establishmentForm.total_rooms} onChange={(e) => setEstablishmentForm({ ...establishmentForm, total_rooms: parseInt(e.target.value) || 0 })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" min="0" />
                    <p className="mt-1 text-xs text-gray-500">This is updated automatically when room rows below have counts.</p>
                  </div>
                  <div className="mt-4 rounded-xl border border-gray-200 p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div>
                        <label className="block text-sm font-medium text-gray-700">Room Names</label>
                        <p className="text-xs text-gray-500">These room names/codes appear in the establishment staff overnight report form.</p>
                      </div>
                      <button type="button" onClick={addRoomConfigRow} className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-100">
                        <Plus className="h-4 w-4" /> Add Room
                      </button>
                    </div>
                    <div className="space-y-3">
                      {establishmentForm.room_config.map((room, index) => (
                        <div key={index} className="grid grid-cols-1 gap-2 rounded-lg bg-gray-50 p-3 sm:grid-cols-[1fr_120px_120px_auto]">
                          <input type="text" value={room.type} onChange={(e) => updateRoomConfig(index, "type", e.target.value)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm" placeholder="Room name e.g. Deluxe" />
                          <input type="text" value={room.code} onChange={(e) => updateRoomConfig(index, "code", e.target.value)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm uppercase" placeholder="Code" />
                          <input type="number" min="0" value={room.count} onChange={(e) => updateRoomConfig(index, "count", e.target.value)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm" placeholder="Rooms" />
                          <button type="button" onClick={() => removeRoomConfigRow(index)} className="inline-flex items-center justify-center rounded-lg px-3 py-2 text-red-600 hover:bg-red-50" aria-label="Remove room">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              </div>
              <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Status</label>
                <select value={establishmentForm.status} onChange={(e) => setEstablishmentForm({ ...establishmentForm, status: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all">
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div className="p-6 border-t border-gray-100 flex justify-end gap-3 sticky bottom-0 bg-white rounded-b-2xl">
              <button onClick={() => setShowEstablishmentModal(false)} className="px-5 py-2.5 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors font-medium text-gray-700">Cancel</button>
              <button onClick={handleSaveEstablishment} className="px-5 py-2.5 bg-gradient-to-r from-[#0F4C75] to-[#0E5A72] text-white rounded-lg hover:shadow-lg hover:shadow-[#1CA7C9]/30 transition-all font-medium">{editingEstablishment ? "Update" : "Add"} Establishment</button>
            </div>
          </div>
        </div>
      )}

      {permitDetailsEstablishment && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPermitDetailsEstablishment(null); }}>
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="permit-details-title">
            <div className="sticky top-0 flex items-start justify-between border-b border-gray-100 bg-white p-5">
              <div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0F4C75]">Business permit</p><h2 id="permit-details-title" className="mt-1 text-xl font-bold text-gray-900">{permitDetailsEstablishment.name}</h2></div>
              <button type="button" onClick={() => setPermitDetailsEstablishment(null)} className="rounded-lg p-2 hover:bg-gray-100" aria-label="Close permit details"><X className="h-5 w-5 text-gray-500" /></button>
            </div>
            <div className="space-y-5 p-5">
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Permit number</p><p className="mt-1 break-all text-base font-semibold text-gray-900">{permitDetailsEstablishment.business_permit_number?.trim() || "Not recorded"}</p></div>
              <div>
                <div className="mb-2 flex items-center justify-between gap-3"><p className="text-sm font-semibold text-gray-900">Available permit files</p><span className="text-xs text-gray-500">{getBusinessPermitAssets(permitDetailsEstablishment).length} file(s)</span></div>
                {getBusinessPermitAssets(permitDetailsEstablishment).length > 0 ? <div className="grid gap-3 sm:grid-cols-2">{getBusinessPermitAssets(permitDetailsEstablishment).map((asset, index) => <button type="button" key={`${asset.name}-${index}`} onClick={() => setPermitPreviewAsset(asset)} className="group rounded-xl border border-gray-200 bg-white p-3 text-left shadow-sm hover:border-[#1CA7C9]">{asset.kind === "image" ? <img src={asset.url} alt={`Permit ${index + 1}`} className="h-36 w-full rounded-lg bg-gray-100 object-contain" /> : <div className="flex h-36 items-center justify-center rounded-lg bg-gray-100"><FileImage className="h-10 w-10 text-[#0F4C75]" /></div>}<div className="mt-2 flex items-center gap-2 text-sm font-medium text-[#0F4C75]"><span className="min-w-0 truncate">{asset.name}</span><span className="ml-auto text-xs font-semibold">Preview</span></div></button>)}</div> : <p className="rounded-xl border border-dashed border-gray-300 p-5 text-sm text-gray-500">No permit photos or files have been uploaded.</p>}
              </div>
            </div>
          </div>
        </div>
      )}

      {permitPreviewAsset && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPermitPreviewAsset(null); }}>
          <div className="max-h-[92vh] w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="permit-preview-title">
            <div className="flex items-center justify-between border-b border-gray-100 bg-white px-5 py-4"><h2 id="permit-preview-title" className="min-w-0 truncate text-lg font-semibold text-gray-900">{permitPreviewAsset.name}</h2><button type="button" onClick={() => setPermitPreviewAsset(null)} className="rounded-lg p-2 hover:bg-gray-100" aria-label="Close permit preview"><X className="h-5 w-5 text-gray-500" /></button></div>
            <div className="flex max-h-[calc(92vh-4.5rem)] min-h-[18rem] items-center justify-center overflow-auto bg-slate-100 p-4">
              {permitPreviewAsset.kind === "image" ? <img src={permitPreviewAsset.url} alt={permitPreviewAsset.name} className="max-h-[calc(92vh-7rem)] max-w-full rounded-lg object-contain shadow-sm" /> : permitPreviewAsset.type === "application/pdf" ? <iframe title={`Preview of ${permitPreviewAsset.name}`} src={permitPreviewAsset.url} className="h-[70vh] w-full rounded-lg bg-white" /> : permitPreviewAsset.name.toLowerCase().endsWith(".docx") ? <div ref={docxPreviewRef} className="docx-preview max-h-[70vh] w-full overflow-auto rounded-lg bg-white p-4 text-left" aria-label={`Preview of ${permitPreviewAsset.name}`}><p className="p-6 text-sm text-gray-500">Loading DOCX preview…</p></div> : <div className="max-w-md rounded-xl bg-white p-8 text-center shadow-sm"><FileImage className="mx-auto h-12 w-12 text-[#0F4C75]" /><p className="mt-3 font-semibold text-gray-900">Preview is not available for this file type.</p><p className="mt-1 text-sm text-gray-500">Legacy DOC files cannot be rendered in the browser. This file remains safely stored in the portal.</p></div>}
            </div>
          </div>
        </div>
      )}

      {permitDeleteAsset && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#14213d]/45 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPermitDeleteAsset(null); }}>
          <div className="w-full max-w-md rounded-[1.5rem] bg-[#E0E5EC] p-6 shadow-[12px_12px_28px_rgba(15,76,117,0.24),-10px_-10px_24px_rgba(255,255,255,0.8)]" role="dialog" aria-modal="true" aria-labelledby="permit-delete-title">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#E0E5EC] text-red-600 shadow-[inset_3px_3px_7px_rgba(163,177,198,0.55),inset_-3px_-3px_7px_rgba(255,255,255,0.8)]"><FileImage className="h-5 w-5" /></div>
              <div className="min-w-0"><h2 id="permit-delete-title" className="text-lg font-bold text-[#26364A]">Delete permit file?</h2><p className="mt-1 break-words text-sm text-[#5C6B7A]">This will permanently remove <span className="font-semibold text-[#26364A]">{permitDeleteAsset.name}</span> from this establishment.</p></div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setPermitDeleteAsset(null)} className="rounded-xl bg-[#E0E5EC] px-4 py-2.5 text-sm font-semibold text-[#526173] shadow-[4px_4px_9px_rgba(163,177,198,0.55),-4px_-4px_9px_rgba(255,255,255,0.8)] transition hover:text-[#26364A] active:shadow-[inset_3px_3px_7px_rgba(163,177,198,0.55),inset_-3px_-3px_7px_rgba(255,255,255,0.8)]">Cancel</button>
              <button type="button" onClick={confirmDeleteBusinessPermitAsset} className="rounded-xl bg-[#B84C5A] px-4 py-2.5 text-sm font-semibold text-white shadow-[4px_4px_9px_rgba(163,177,198,0.55),-4px_-4px_9px_rgba(255,255,255,0.8)] transition hover:bg-[#A84250] active:shadow-[inset_3px_3px_7px_rgba(100,30,40,0.35),inset_-3px_-3px_7px_rgba(255,255,255,0.25)]">Delete file</button>
            </div>
          </div>
        </div>
      )}

      {/* User Modal */}
      {showUserModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white rounded-t-2xl">
              <h2 className="text-2xl font-bold text-gray-900">{editingUser ? "Edit User" : "Add New User"}</h2>
              <button onClick={() => setShowUserModal(false)} className="p-2 hover:bg-gray-100 rounded-lg transition-colors"><X className="w-5 h-5 text-gray-500" /></button>
            </div>
            <div className="p-6 space-y-4">
              <div><label className="block text-sm font-medium text-gray-700 mb-2">Full Name *</label><input type="text" value={userForm.full_name} onChange={(e) => setUserForm({ ...userForm, full_name: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" placeholder="Enter full name" /></div>
              <div><label className="block text-sm font-medium text-gray-700 mb-2">Email Address *</label><input type="email" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} disabled={Boolean(editingUser)} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all disabled:bg-gray-100 disabled:text-gray-500" placeholder="user@example.com" />{editingUser && <p className="mt-1 text-xs text-gray-500">Email changes require a separate verified account process.</p>}</div>
              {!editingUser && <div><label className="block text-sm font-medium text-gray-700 mb-2">Role *</label><select value={userForm.role} onChange={(e) => { const newRole = e.target.value; setUserForm({ ...userForm, role: newRole, establishment_id: newRole === "municipal_officer" ? "" : userForm.establishment_id }); }} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all"><option value="municipal_officer">Municipal Tourism Officer</option><option value="establishment_staff">Establishment Staff</option></select></div>}
              <div><label className="block text-sm font-medium text-gray-700 mb-2">Establishment</label><select value={userForm.establishment_id} onChange={(e) => setUserForm({ ...userForm, establishment_id: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all" disabled={userForm.role === "municipal_officer"}><option value="">Select an establishment</option>{establishments.map((est) => (<option key={est.id} value={est.id}>{est.name}</option>))}</select>{userForm.role === "establishment_staff" && <p className="text-xs text-gray-500 mt-1">Select the establishment this staff member belongs to</p>}</div>
              <div><label className="block text-sm font-medium text-gray-700 mb-2">Status</label><select value={userForm.status} onChange={(e) => setUserForm({ ...userForm, status: e.target.value })} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#1CA7C9]/50 focus:border-[#1CA7C9] outline-none transition-all"><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
            </div>
            <div className="p-6 border-t border-gray-100 flex justify-end gap-3 sticky bottom-0 bg-white rounded-b-2xl">
              <button onClick={() => setShowUserModal(false)} className="px-5 py-2.5 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors font-medium text-gray-700">Cancel</button>
              <button onClick={handleSaveUser} className="px-5 py-2.5 bg-gradient-to-r from-[#0F4C75] to-[#0E5A72] text-white rounded-lg hover:shadow-lg hover:shadow-[#1CA7C9]/30 transition-all font-medium">{editingUser ? "Update" : "Add"} User</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && deleteTarget && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full">
            <div className="p-6">
              <h2 className="text-xl font-bold text-gray-900 mb-2">Confirm Delete</h2>
              <p className="text-gray-600 mb-6">Are you sure you want to delete this {deleteTarget.type}? This action cannot be undone.</p>
              <div className="flex justify-end gap-3">
                <button onClick={() => { setShowDeleteConfirm(false); setDeleteTarget(null); }} className="px-5 py-2.5 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors font-medium text-gray-700">Cancel</button>
                <button onClick={confirmDelete} className="px-5 py-2.5 bg-red-600 text-white rounded-lg hover:bg-red-700 hover:shadow-lg hover:shadow-red-600/30 transition-all font-medium">Delete</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}