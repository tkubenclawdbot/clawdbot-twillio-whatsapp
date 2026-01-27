/**
 * Webhook server for receiving Twilio WhatsApp messages
 */

import http from "node:http";
import { URL } from "node:url";
import type {
  TwilioWhatsAppConfig,
  TwilioInboundMessage,
  TwilioStatusCallback,
  TwilioMedia,
  NormalizedInboundMessage,
  Logger,
} from "./types.js";
import { resolveAccount } from "./config.js";
import { TwilioWhatsAppClient } from "./twilio-client.js";

export interface WebhookServerOptions {
  config: TwilioWhatsAppConfig;
  logger: Logger;
  onMessage: (message: NormalizedInboundMessage, accountId: string) => Promise<void>;
  onStatus?: (status: TwilioStatusCallback, accountId: string) => void;
}

/**
 * HTTP server that receives webhooks from Twilio
 */
export class TwilioWebhookServer {
  private server: http.Server | null = null;
  private config: TwilioWhatsAppConfig;
  private logger: Logger;
  private onMessage: WebhookServerOptions["onMessage"];
  private onStatus?: WebhookServerOptions["onStatus"];

  constructor(options: WebhookServerOptions) {
    this.config = options.config;
    this.logger = options.logger;
    this.onMessage = options.onMessage;
    this.onStatus = options.onStatus;
  }

  /**
   * Start the webhook server
   */
  async start(): Promise<string> {
    return new Promise((resolve, reject) => {
      const { port, path, bind } = this.config.webhook;

      this.server = http.createServer((req, res) => {
        this.handleRequest(req, res).catch((err) => {
          this.logger.error(`[twilio-whatsapp] Request error: ${err}`);
          res.writeHead(500);
          res.end("Internal Server Error");
        });
      });

      this.server.on("error", (err) => {
        this.logger.error(`[twilio-whatsapp] Server error: ${err.message}`);
        reject(err);
      });

      this.server.listen(port, bind, () => {
        const localUrl = `http://${bind === "0.0.0.0" ? "localhost" : bind}:${port}${path}`;
        this.logger.info(`[twilio-whatsapp] Webhook server listening on ${localUrl}`);
        resolve(localUrl);
      });
    });
  }

  /**
   * Stop the webhook server
   */
  async stop(): Promise<void> {
    if (this.server) {
      return new Promise((resolve) => {
        this.server!.close(() => {
          this.logger.info("[twilio-whatsapp] Webhook server stopped");
          this.server = null;
          resolve();
        });
      });
    }
  }

  /**
   * Handle incoming HTTP request
   */
  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const { path } = this.config.webhook;

    // Health check endpoint
    if (url.pathname === `${path}/health` || url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, channel: "twilio-whatsapp" }));
      return;
    }

    // Only handle POST to the webhook path
    if (req.method !== "POST") {
      res.writeHead(405);
      res.end("Method Not Allowed");
      return;
    }

    // Check path (support both exact and with /status suffix)
    const isMainWebhook = url.pathname === path;
    const isStatusWebhook = url.pathname === `${path}/status`;

    if (!isMainWebhook && !isStatusWebhook) {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }

    // Parse form body
    const body = await this.parseBody(req);
    if (!body) {
      res.writeHead(400);
      res.end("Bad Request");
      return;
    }

    // Find account by To number
    const toNumber = this.extractPhoneNumber(body.To ?? "");
    const accountId = this.findAccountByPhoneNumber(toNumber);

    if (!accountId) {
      this.logger.warn(`[twilio-whatsapp] No account found for number: ${toNumber}`);
      res.writeHead(404);
      res.end("Account not found");
      return;
    }

    const account = resolveAccount(this.config, accountId);
    if (!account) {
      res.writeHead(500);
      res.end("Account configuration error");
      return;
    }

    // Validate signature if enabled
    if (this.config.validateSignature) {
      const signature = req.headers["x-twilio-signature"] as string;
      const webhookUrl = this.config.webhook.publicUrl
        ? `${this.config.webhook.publicUrl}${url.pathname}`
        : `http://${req.headers.host}${url.pathname}`;

      if (!signature || !TwilioWhatsAppClient.validateSignature(account.authToken, signature, webhookUrl, body)) {
        this.logger.warn("[twilio-whatsapp] Invalid signature");
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
    }

    // Handle status callback
    if (isStatusWebhook) {
      if (this.onStatus) {
        this.onStatus(body as unknown as TwilioStatusCallback, accountId);
      }
      res.writeHead(200);
      res.end();
      return;
    }

    // Handle inbound message
    try {
      const message = this.normalizeMessage(body as TwilioInboundMessage);
      await this.onMessage(message, accountId);

      // Respond with empty TwiML (acknowledgment)
      res.writeHead(200, { "Content-Type": "text/xml" });
      res.end("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response></Response>");
    } catch (err) {
      this.logger.error(`[twilio-whatsapp] Message handler error: ${err}`);
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  }

  /**
   * Parse URL-encoded form body
   */
  private parseBody(req: http.IncomingMessage): Promise<Record<string, string> | null> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];

      req.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
      });

      req.on("end", () => {
        try {
          const bodyStr = Buffer.concat(chunks).toString("utf8");
          const params = new URLSearchParams(bodyStr);
          const result: Record<string, string> = {};
          for (const [key, value] of params) {
            result[key] = value;
          }
          resolve(result);
        } catch {
          resolve(null);
        }
      });

      req.on("error", () => resolve(null));
    });
  }

  /**
   * Extract phone number from whatsapp:+1234567890 format
   */
  private extractPhoneNumber(input: string): string {
    return input.replace(/^whatsapp:/, "");
  }

  /**
   * Find account ID by phone number
   */
  private findAccountByPhoneNumber(phoneNumber: string): string | null {
    // Check multi-account config
    if (this.config.accounts) {
      for (const [id, account] of Object.entries(this.config.accounts)) {
        const acc = account as Record<string, unknown>;
        if (acc.phoneNumber === phoneNumber) {
          return id;
        }
      }
    }

    // Check root config
    if (this.config.phoneNumber === phoneNumber) {
      return "default";
    }

    // Fallback to default if only one account
    if (this.config.phoneNumber) {
      return "default";
    }

    return null;
  }

  /**
   * Extract media attachments from Twilio message
   */
  private extractMedia(msg: TwilioInboundMessage): TwilioMedia[] {
    const numMedia = parseInt(msg.NumMedia ?? "0", 10);
    const media: TwilioMedia[] = [];

    for (let i = 0; i < numMedia; i++) {
      const url = msg[`MediaUrl${i}`];
      const contentType = msg[`MediaContentType${i}`];
      if (url && contentType) {
        media.push({ url, contentType, index: i });
      }
    }

    return media;
  }

  /**
   * Normalize Twilio message to internal format
   */
  private normalizeMessage(msg: TwilioInboundMessage): NormalizedInboundMessage {
    const from = this.extractPhoneNumber(msg.From);
    const to = this.extractPhoneNumber(msg.To);

    let location: NormalizedInboundMessage["location"];
    if (msg.Latitude && msg.Longitude) {
      location = {
        latitude: parseFloat(msg.Latitude),
        longitude: parseFloat(msg.Longitude),
        address: msg.Address,
        label: msg.Label,
      };
    }

    let button: NormalizedInboundMessage["button"];
    if (msg.ButtonText && msg.ButtonPayload) {
      button = {
        text: msg.ButtonText,
        payload: msg.ButtonPayload,
      };
    }

    return {
      id: msg.MessageSid,
      from,
      to,
      text: msg.Body ?? "",
      profileName: msg.ProfileName,
      media: this.extractMedia(msg),
      location,
      button,
      isForwarded: msg.Forwarded === "true",
      isFrequentlyForwarded: msg.FrequentlyForwarded === "true",
      timestamp: Date.now(),
      raw: msg,
    };
  }

  /**
   * Get the public webhook URL
   */
  getPublicUrl(): string | null {
    return this.config.webhook.publicUrl ?? null;
  }
}
