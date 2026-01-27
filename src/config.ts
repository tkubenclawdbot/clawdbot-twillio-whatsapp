/**
 * Configuration parsing and validation for Twilio WhatsApp plugin
 */

import type { TwilioWhatsAppConfig, TwilioWhatsAppAccountConfig, ResolvedAccount } from "./types.js";

const DEFAULT_CONFIG: TwilioWhatsAppConfig = {
  enabled: true,
  dmPolicy: "pairing",
  webhook: {
    port: 3000,
    path: "/webhook/twilio-whatsapp",
    bind: "0.0.0.0",
  },
  validateSignature: true,
  mediaMaxMb: 16,
};

/**
 * Parse and validate plugin configuration
 */
export function parseConfig(raw: unknown): TwilioWhatsAppConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return DEFAULT_CONFIG;
  }

  const input = raw as Record<string, unknown>;

  const webhook = input.webhook as Record<string, unknown> | undefined;

  return {
    enabled: typeof input.enabled === "boolean" ? input.enabled : DEFAULT_CONFIG.enabled,
    accountSid: typeof input.accountSid === "string" ? input.accountSid : process.env.TWILIO_ACCOUNT_SID,
    authToken: typeof input.authToken === "string" ? input.authToken : process.env.TWILIO_AUTH_TOKEN,
    phoneNumber: typeof input.phoneNumber === "string" ? input.phoneNumber : process.env.TWILIO_WHATSAPP_NUMBER,
    dmPolicy: parseDmPolicy(input.dmPolicy),
    allowFrom: parseStringArray(input.allowFrom),
    webhook: {
      port: typeof webhook?.port === "number" ? webhook.port : DEFAULT_CONFIG.webhook.port,
      path: typeof webhook?.path === "string" ? webhook.path : DEFAULT_CONFIG.webhook.path,
      publicUrl: typeof webhook?.publicUrl === "string" ? webhook.publicUrl : process.env.TWILIO_WEBHOOK_URL,
      bind: typeof webhook?.bind === "string" ? webhook.bind : DEFAULT_CONFIG.webhook.bind,
    },
    statusCallback: typeof input.statusCallback === "string" ? input.statusCallback : undefined,
    validateSignature: typeof input.validateSignature === "boolean" ? input.validateSignature : DEFAULT_CONFIG.validateSignature,
    mediaMaxMb: typeof input.mediaMaxMb === "number" ? input.mediaMaxMb : DEFAULT_CONFIG.mediaMaxMb,
    accounts: parseAccounts(input.accounts),
  };
}

function parseDmPolicy(value: unknown): "pairing" | "allowlist" | "open" {
  if (value === "pairing" || value === "allowlist" || value === "open") {
    return value;
  }
  return "pairing";
}

function parseStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((v): v is string => typeof v === "string");
}

function parseAccounts(value: unknown): TwilioWhatsAppConfig["accounts"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const result: Record<string, TwilioWhatsAppAccountConfig> = {};
  for (const [key, account] of Object.entries(value as Record<string, unknown>)) {
    if (account && typeof account === "object" && !Array.isArray(account)) {
      const acc = account as Record<string, unknown>;
      result[key] = {
        enabled: typeof acc.enabled === "boolean" ? acc.enabled : true,
        accountSid: typeof acc.accountSid === "string" ? acc.accountSid : undefined,
        authToken: typeof acc.authToken === "string" ? acc.authToken : undefined,
        phoneNumber: typeof acc.phoneNumber === "string" ? acc.phoneNumber : undefined,
        dmPolicy: parseDmPolicy(acc.dmPolicy),
        allowFrom: parseStringArray(acc.allowFrom),
      };
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * List all configured account IDs
 */
export function listAccountIds(config: TwilioWhatsAppConfig): string[] {
  if (config.accounts && Object.keys(config.accounts).length > 0) {
    return Object.keys(config.accounts);
  }
  // If no accounts configured, use "default" for the root config
  if (config.accountSid && config.authToken && config.phoneNumber) {
    return ["default"];
  }
  return [];
}

/**
 * Resolve account configuration by ID
 */
export function resolveAccount(
  config: TwilioWhatsAppConfig,
  accountId?: string
): ResolvedAccount | null {
  const id = accountId ?? "default";

  // Check multi-account config first
  if (config.accounts && config.accounts[id]) {
    const account = config.accounts[id] as Record<string, unknown>;
    const accountSid = (account.accountSid as string) ?? config.accountSid;
    const authToken = (account.authToken as string) ?? config.authToken;
    const phoneNumber = (account.phoneNumber as string) ?? config.phoneNumber;

    if (!accountSid || !authToken || !phoneNumber) {
      return null;
    }

    return {
      accountId: id,
      accountSid,
      authToken,
      phoneNumber,
      dmPolicy: (account.dmPolicy as "pairing" | "allowlist" | "open") ?? config.dmPolicy,
      allowFrom: (account.allowFrom as string[]) ?? config.allowFrom ?? [],
      enabled: (account.enabled as boolean) ?? true,
    };
  }

  // Fall back to root config for "default"
  if (id === "default" && config.accountSid && config.authToken && config.phoneNumber) {
    return {
      accountId: "default",
      accountSid: config.accountSid,
      authToken: config.authToken,
      phoneNumber: config.phoneNumber,
      dmPolicy: config.dmPolicy,
      allowFrom: config.allowFrom ?? [],
      enabled: config.enabled,
    };
  }

  return null;
}

/**
 * Validate that required configuration is present
 */
export function validateConfig(config: TwilioWhatsAppConfig): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  const accountIds = listAccountIds(config);
  if (accountIds.length === 0) {
    errors.push("No Twilio accounts configured. Set accountSid, authToken, and phoneNumber.");
  }

  for (const accountId of accountIds) {
    const account = resolveAccount(config, accountId);
    if (!account) {
      errors.push(`Account "${accountId}" is missing required credentials.`);
      continue;
    }

    if (!account.accountSid.match(/^AC[a-f0-9]{32}$/)) {
      errors.push(`Account "${accountId}": Invalid Account SID format.`);
    }

    if (!account.phoneNumber.match(/^\+[1-9]\d{1,14}$/)) {
      errors.push(`Account "${accountId}": Invalid phone number format (use E.164, e.g. +15551234567).`);
    }
  }

  return { valid: errors.length === 0, errors };
}
