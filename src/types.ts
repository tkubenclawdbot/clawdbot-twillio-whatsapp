/**
 * Twilio WhatsApp Plugin Types
 */

export interface TwilioWhatsAppConfig {
  enabled: boolean;
  accountSid?: string;
  authToken?: string;
  phoneNumber?: string;
  dmPolicy: "pairing" | "allowlist" | "open";
  allowFrom?: string[];
  webhook: {
    port: number;
    path: string;
    publicUrl?: string;
    bind: string;
  };
  statusCallback?: string;
  validateSignature: boolean;
  mediaMaxMb: number;
  accounts?: Record<string, TwilioWhatsAppAccountConfig>;
}

export interface TwilioWhatsAppAccountConfig {
  enabled?: boolean;
  accountSid?: string;
  authToken?: string;
  phoneNumber?: string;
  dmPolicy?: "pairing" | "allowlist" | "open";
  allowFrom?: string[];
}

export interface ResolvedAccount {
  accountId: string;
  accountSid: string;
  authToken: string;
  phoneNumber: string;
  dmPolicy: "pairing" | "allowlist" | "open";
  allowFrom: string[];
  enabled: boolean;
}

/**
 * Twilio webhook payload for incoming WhatsApp messages
 */
export interface TwilioInboundMessage {
  MessageSid: string;
  AccountSid: string;
  From: string; // whatsapp:+1234567890
  To: string; // whatsapp:+0987654321
  Body: string;
  NumMedia: string;
  NumSegments: string;
  SmsStatus: string;
  ApiVersion: string;
  ProfileName?: string;
  WaId?: string; // WhatsApp ID (phone number without +)
  Forwarded?: string;
  FrequentlyForwarded?: string;
  ButtonText?: string;
  ButtonPayload?: string;
  Latitude?: string;
  Longitude?: string;
  Address?: string;
  Label?: string;
  // Media fields (MediaUrl0, MediaContentType0, etc.)
  [key: string]: string | undefined;
}

/**
 * Twilio status callback payload
 */
export interface TwilioStatusCallback {
  MessageSid: string;
  MessageStatus: "queued" | "sent" | "delivered" | "read" | "failed" | "undelivered";
  AccountSid: string;
  From: string;
  To: string;
  ErrorCode?: string;
  ErrorMessage?: string;
}

/**
 * Parsed media attachment from Twilio
 */
export interface TwilioMedia {
  url: string;
  contentType: string;
  index: number;
}

/**
 * Normalized inbound message for Clawdbot
 */
export interface NormalizedInboundMessage {
  id: string;
  from: string; // Cleaned phone number (no whatsapp: prefix)
  to: string;
  text: string;
  profileName?: string;
  media: TwilioMedia[];
  location?: {
    latitude: number;
    longitude: number;
    address?: string;
    label?: string;
  };
  button?: {
    text: string;
    payload: string;
  };
  isForwarded: boolean;
  isFrequentlyForwarded: boolean;
  timestamp: number;
  raw: TwilioInboundMessage;
}

/**
 * Outbound message options
 */
export interface SendMessageOptions {
  to: string;
  body?: string;
  mediaUrl?: string[];
  statusCallback?: string;
}

/**
 * Logger interface (matches Clawdbot plugin logger)
 */
export interface Logger {
  info: (message: string, ...args: unknown[]) => void;
  warn: (message: string, ...args: unknown[]) => void;
  error: (message: string, ...args: unknown[]) => void;
  debug: (message: string, ...args: unknown[]) => void;
}
