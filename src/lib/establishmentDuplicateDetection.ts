export type EstablishmentIdentityCandidate = {
  id?: string | null;
  name?: string | null;
  address?: string | null;
  reporting_mode?: "visitor" | "accommodation" | "both" | string | null;
  status?: string | null;
};

const NON_PARTICIPATING_STATUSES = new Set(["archived", "deleted"]);

export const normalizeEstablishmentIdentityPart = (value: string | null | undefined) =>
  String(value || "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en-US");

export const establishmentIdentityKey = (name: string | null | undefined, address: string | null | undefined) =>
  `${normalizeEstablishmentIdentityPart(name)}::${normalizeEstablishmentIdentityPart(address)}`;

export const isParticipatingEstablishment = (status: string | null | undefined) =>
  !NON_PARTICIPATING_STATUSES.has(normalizeEstablishmentIdentityPart(status));

export const findPotentialEstablishmentDuplicates = <T extends EstablishmentIdentityCandidate>(
  establishments: T[],
  candidate: EstablishmentIdentityCandidate,
) => {
  const candidateName = normalizeEstablishmentIdentityPart(candidate.name);
  const candidateAddress = normalizeEstablishmentIdentityPart(candidate.address);
  const candidateKey = establishmentIdentityKey(candidate.name, candidate.address);
  if (candidateName && candidateAddress) {
    return establishments.filter((establishment) => (
      establishment.id !== candidate.id
      && isParticipatingEstablishment(establishment.status)
      && establishmentIdentityKey(establishment.name, establishment.address) === candidateKey
    ));
  }
  return [];
};

export const formatPotentialDuplicateMessage = (duplicates: EstablishmentIdentityCandidate[]) => {
  if (duplicates.length === 0) return "";
  const names = duplicates.map((duplicate) => duplicate.name?.trim() || "Unnamed establishment");
  return `A participating establishment with the same normalized name and address already exists: ${names.join(", ")}. Preserve the existing establishment identity instead of creating another record.`;
};
