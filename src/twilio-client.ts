/**
 * Twilio WhatsApp API Client
 */

import type { ResolvedAccount, SendMessageOptions, Logger } from "./types.js";

interface TwilioMessageResponse {
  sid: string;
  status: string;
  dateCreated: string;
  to: string;
  from: string;
  body: string;
  numMedia: string;
  errorCode?: string;
  errorMessage?: string;
}

/**
 * Client for sending WhatsApp messages via Twilio API
 */
export class TwilioWhatsAppClient {
  private account: ResolvedAccount;
  private logger: Logger;
  private baseUrl: string;

  constructor(account: ResolvedAccount, logger: Logger) {
    this.account = account;
    this.logger = logger;
    this.baseUrl = `https://api.twilio.com/2010-04-01/Accounts/${account.accountSid}`;
  }

  /**
   * Format phone number for WhatsApp (add whatsapp: prefix)
   */
  private formatWhatsAppNumber(phoneNumber: string): string {
    // Remove any existing prefix
    const cleaned = phoneNumber.replace(/^whatsapp:/, "");
    return `whatsapp:${cleaned}`;
  }

  /**
   * Send a WhatsApp message
   */
  async sendMessage(options: SendMessageOptions): Promise<{ ok: boolean; messageId?: string; error?: string }> {
    const { to, body, mediaUrl, statusCallback } = options;

    if (!body && (!mediaUrl || mediaUrl.length === 0)) {
      return { ok: false, error: "Message must have body or media" };
    }

    try {
      const formData = new URLSearchParams();
      formData.append("From", this.formatWhatsAppNumber(this.account.phoneNumber));
      formData.append("To", this.formatWhatsAppNumber(to));

      if (body) {
        formData.append("Body", body);
      }

      if (mediaUrl && mediaUrl.length > 0) {
        // Twilio supports up to 10 media URLs
        for (const url of mediaUrl.slice(0, 10)) {
          formData.append("MediaUrl", url);
        }
      }

      if (statusCallback) {
        formData.append("StatusCallback", statusCallback);
      }

      const auth = Buffer.from(`${this.account.accountSid}:${this.account.authToken}`).toString("base64");

      const response = await fetch(`${this.baseUrl}/Messages.json`, {
        method: "POST",
        headers: {
          "Authorization": `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formData.toString(),
      });

      const data = await response.json() as TwilioMessageResponse;

      if (!response.ok) {
        const error = (data as any).message ?? (data as any).error_message ?? `HTTP ${response.status}`;
        this.logger.error(`[twilio-whatsapp] Send failed: ${error}`);
        return { ok: false, error };
      }

      this.logger.debug(`[twilio-whatsapp] Message sent: ${data.sid} to ${to}`);
      return { ok: true, messageId: data.sid };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.error(`[twilio-whatsapp] Send error: ${error}`);
      return { ok: false, error };
    }
  }

  /**
   * Download media from Twilio (authenticated)
   */
  async downloadMedia(mediaUrl: string): Promise<{ ok: boolean; buffer?: Buffer; contentType?: string; error?: string }> {
    try {
      const auth = Buffer.from(`${this.account.accountSid}:${this.account.authToken}`).toString("base64");

      const response = await fetch(mediaUrl, {
        headers: {
          "Authorization": `Basic ${auth}`,
        },
      });

      if (!response.ok) {
        return { ok: false, error: `HTTP ${response.status}` };
      }

      const contentType = response.headers.get("content-type") ?? "application/octet-stream";
      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      return { ok: true, buffer, contentType };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.error(`[twilio-whatsapp] Media download error: ${error}`);
      return { ok: false, error };
    }
  }

  /**
   * Validate Twilio request signature
   */
  static validateSignature(
    authToken: string,
    signature: string,
    url: string,
    params: Record<string, string>
  ): boolean {
    try {
      // Build the data string: URL + sorted params
      const sortedKeys = Object.keys(params).sort();
      let data = url;
      for (const key of sortedKeys) {
        data += key + params[key];
      }

      // HMAC-SHA1
      const crypto = require("crypto");
      const hmac = crypto.createHmac("sha1", authToken);
      hmac.update(data, "utf8");
      const computed = hmac.digest("base64");

      return computed === signature;
    } catch {
      return false;
    }
  }
}
