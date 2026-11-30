/**
 * The gateway's public service registry: `/public/v3/services`.
 *
 * Each registered service lists its paid listings (`skills`, with their
 * contracts), the wallet-authorized actions its owners can run on an asset
 * they bought (`ownerActions`), the free skills its provider serves on its
 * own A2A endpoint (`freeSkills`), and the provider's agent card URL. These
 * are public reads: no signer, no MCP session.
 *
 * Everything here is display and routing data. Nothing read here is ever
 * signed or allowed to widen what a command does: an asset action is still
 * authorized and checked by the gateway, and a free skill is free by
 * construction.
 *
 * A free skill may declare file inputs (`freeSkills[].fileInputs`): input
 * fields that take an HTTPS link to a file and also accept the file itself,
 * uploaded to the provider. The gateway publishes a declaration only when it
 * is valid; the CLI reads it by the same rules, so one it would not have
 * published is left out whole, and the skill is still listed.
 */
import { CliError } from "../cli/errors.js";

export type Fetch = typeof fetch;

const TIMEOUT_MS = 15_000;

export interface OwnerAction {
  actionId: string;
  name: string;
  description: string | null;
  assetType: string | null;
  destructive: boolean;
}

/** A skill input field that also takes the file itself, uploaded to the provider. */
export interface FileInput {
  /** The input field that takes an HTTPS link to the file. */
  field: string;
  /** Lowercase `type/subtype` values, without parameters. */
  mediaTypes: string[];
  maxBytes: number;
  /** https, on the agent card's own origin, without credentials or a fragment. */
  uploadUrl: string;
}

export interface FreeSkill {
  skillId: string;
  name: string;
  description: string | null;
  documentationUrl: string | null;
  /** Empty when the skill declares none, or its declaration is malformed. */
  fileInputs: FileInput[];
}

export interface ServiceSkill {
  skillId: string;
  assetType: string | null;
  paymentRequired: boolean;
  requiresAssetOwnership: boolean;
  name: string | null;
  description: string | null;
  documentationUrl: string | null;
}

export interface PublicService {
  providerAgentId: string;
  serviceId: string;
  slug: string;
  agentCardUrl: string | null;
  skills: ServiceSkill[];
  ownerActions: OwnerAction[];
  freeSkills: FreeSkill[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const text = (value: unknown): string | null => typeof value === "string" ? value : null;

const FILE_INPUT_KEYS = ["field", "mediaTypes", "maxBytes", "uploadUrl"] as const;
const FILE_FIELD = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/** An RFC 6838 `type/subtype` in lowercase, without parameters or wildcards. */
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;
const MAX_FILE_INPUTS = 4;
const MAX_MEDIA_TYPES = 16;
/** The largest file any declaration may accept: 100 MB. */
export const MAX_FILE_INPUT_BYTES = 104_857_600;
const MAX_UPLOAD_URL = 2_048;

/** The agent card's origin, when its URL is https. */
function httpsOrigin(url: string | null): string | null {
  if (url === null) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.origin : null;
  } catch {
    return null;
  }
}

/**
 * An upload address the CLI may send a file to: at most 2,048 characters
 * without control characters or "#", https on the card's origin, no
 * credentials. Returned in its normalized form (lowercase host, no default
 * port), as the gateway publishes it.
 */
function uploadAddress(value: unknown, cardOrigin: string): string | null {
  // "#" itself, not only a fragment: an empty one parses to no hash and would be kept.
  if (typeof value !== "string" || value.length < 1 || value.length > MAX_UPLOAD_URL ||
    /[\u0000-\u001f\u007f]/.test(value) || value.includes("#")) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.origin !== cardOrigin || url.username || url.password || url.hash) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * A free skill's `fileInputs`, by the gateway's rules: 1 to 4 closed entries
 * (exactly `field`, `mediaTypes`, `maxBytes` and `uploadUrl`) with distinct
 * fields, each valid. A declaration with any invalid part is left out whole:
 * the CLI never uploads under a declaration it could only read in part.
 */
export function parseFileInputs(value: unknown, agentCardUrl: string | null): FileInput[] {
  const cardOrigin = httpsOrigin(agentCardUrl);
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_FILE_INPUTS || cardOrigin === null) return [];
  const parsed: FileInput[] = [];
  for (const item of value) {
    if (!isRecord(item) || Object.keys(item).length !== FILE_INPUT_KEYS.length ||
      FILE_INPUT_KEYS.some((key) => !Object.hasOwn(item, key))) return [];
    const { field, mediaTypes, maxBytes } = item;
    if (typeof field !== "string" || !FILE_FIELD.test(field) || parsed.some((entry) => entry.field === field)) return [];
    if (!Array.isArray(mediaTypes) || mediaTypes.length < 1 || mediaTypes.length > MAX_MEDIA_TYPES ||
      !mediaTypes.every((type) => typeof type === "string" && MEDIA_TYPE.test(type))) return [];
    if (typeof maxBytes !== "number" || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_FILE_INPUT_BYTES) return [];
    const uploadUrl = uploadAddress(item.uploadUrl, cardOrigin);
    if (uploadUrl === null) return [];
    parsed.push({ field, mediaTypes: [...mediaTypes] as string[], maxBytes, uploadUrl });
  }
  return parsed;
}

function parseService(value: unknown): PublicService | undefined {
  if (!isRecord(value) || typeof value.providerAgentId !== "string" || typeof value.serviceId !== "string") {
    return undefined;
  }
  const service = isRecord(value.service) ? value.service : {};
  const agentCardUrl = text(value.agentCardUrl);
  const skills = (Array.isArray(value.skills) ? value.skills : []).flatMap((item): ServiceSkill[] => {
    if (!isRecord(item) || typeof item.skillId !== "string") return [];
    const contract = isRecord(item.contract) ? item.contract : {};
    const presentation = isRecord(item.presentation) ? item.presentation : {};
    return [{
      skillId: item.skillId,
      assetType: text(contract.assetType),
      paymentRequired: contract.paymentRequired !== false,
      requiresAssetOwnership: contract.requiresAssetOwnership === true,
      name: text(presentation.name),
      description: text(presentation.description),
      documentationUrl: text(presentation.documentationUrl),
    }];
  });
  const ownerActions = (Array.isArray(value.ownerActions) ? value.ownerActions : []).flatMap((item): OwnerAction[] => {
    if (!isRecord(item) || typeof item.actionId !== "string") return [];
    return [{
      actionId: item.actionId,
      name: text(item.name) ?? item.actionId,
      description: text(item.description),
      assetType: text(item.assetType),
      // Anything not explicitly non-destructive is treated as destructive.
      destructive: item.destructive !== false,
    }];
  });
  const freeSkills = (Array.isArray(value.freeSkills) ? value.freeSkills : []).flatMap((item): FreeSkill[] => {
    if (!isRecord(item) || typeof item.skillId !== "string") return [];
    return [{
      skillId: item.skillId,
      name: text(item.name) ?? item.skillId,
      description: text(item.description),
      documentationUrl: text(item.documentationUrl),
      fileInputs: parseFileInputs(item.fileInputs, agentCardUrl),
    }];
  });
  return {
    providerAgentId: value.providerAgentId,
    serviceId: value.serviceId.toLowerCase(),
    slug: text(service.slug) ?? value.serviceId,
    agentCardUrl,
    skills,
    ownerActions,
    freeSkills,
  };
}

/** Plain HTTP reads of the gateway's public service registry. */
export class ServiceDirectory {
  readonly #gatewayUrl: string;
  readonly #fetch: Fetch;

  constructor(gatewayUrl: string, fetchImpl: Fetch = fetch) {
    this.#gatewayUrl = gatewayUrl.replace(/\/$/, "");
    this.#fetch = fetchImpl;
  }

  /** Every visible service a provider registered with this gateway. */
  async forProvider(providerAgentId: string): Promise<PublicService[]> {
    const url = `${this.#gatewayUrl}/public/v3/services?providerAgentId=${encodeURIComponent(providerAgentId)}&limit=100`;
    const body = await this.#read(url);
    const services = Array.isArray(body.services) ? body.services : [];
    return services.flatMap((item) => {
      const parsed = parseService(item);
      return parsed && parsed.providerAgentId === providerAgentId ? [parsed] : [];
    });
  }

  async #read(url: string): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.#fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new CliError({
        code: "DASKI_SERVICE_REGISTRY_UNREACHABLE",
        message: `Could not read ${url}: ${(error as Error).message}`,
        remediation: "Check network access and the profile's gatewayUrl, then run: daski doctor --json",
      });
    }
    if (!response.ok) {
      throw new CliError({
        code: response.status === 404 ? "DASKI_SERVICE_NOT_FOUND" : "DASKI_SERVICE_REGISTRY_UNREACHABLE",
        message: `${url} answered HTTP ${response.status}.`,
        remediation: response.status === 404
          ? "Check the provider and service ids with the gateway's daski_list_outcomes tool."
          : "Retry in a moment; run daski doctor --json if it persists.",
      });
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      throw unreadable(url, (error as Error).message);
    }
    if (!isRecord(body)) throw unreadable(url, "the answer is not a JSON object");
    return body;
  }
}

function unreadable(url: string, reason: string): CliError {
  return new CliError({
    code: "DASKI_SERVICE_REGISTRY_UNREADABLE",
    message: `${url} answered with something this CLI cannot read: ${reason}.`,
    remediation: "Upgrade to the @daski/pay version the gateway pins, then run daski doctor --json.",
  });
}
