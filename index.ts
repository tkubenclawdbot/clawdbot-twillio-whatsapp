/**
 * Clawdbot Twilio WhatsApp Channel Plugin
 *
 * Provides WhatsApp messaging via Twilio Business API.
 */

import type { NormalizedInboundMessage, Logger, TwilioWhatsAppConfig } from "./src/types.js";
import { parseConfig, listAccountIds, resolveAccount, validateConfig } from "./src/config.js";
import { TwilioWhatsAppClient } from "./src/twilio-client.js";
import { TwilioWebhookServer } from "./src/webhook.js";

// Store runtime instances
let webhookServer: TwilioWebhookServer | null = null;
let clients: Map<string, TwilioWhatsAppClient> = new Map();
let pluginConfig: TwilioWhatsAppConfig | null = null;
let pluginLogger: Logger | null = null;
let inboxHandler: ((envelope: any) => Promise<void>) | null = null;

// Pairing codes for DM policy
const pairingCodes: Map<string, { code: string; accountId: string; timestamp: number }> = new Map();
const PAIRING_CODE_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes

/**
 * Generate a random pairing code
 */
function generatePairingCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Avoid confusing chars
  let code = "";
  for (let i = 0; i < 8; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

/**
 * Check if sender is allowed based on DM policy
 */
function checkDmPolicy(
  from: string,
  account: ReturnType<typeof resolveAccount>
): { allowed: boolean; reason?: string; pairingCode?: string } {
  if (!account) {
    return { allowed: false, reason: "Account not configured" };
  }

  switch (account.dmPolicy) {
    case "open":
      return { allowed: true };

    case "allowlist":
      if (account.allowFrom.includes(from) || account.allowFrom.includes("*")) {
        return { allowed: true };
      }
      return { allowed: false, reason: "Not in allowlist" };

    case "pairing":
      if (account.allowFrom.includes(from)) {
        return { allowed: true };
      }
      // Generate pairing code for unknown senders
      const code = generatePairingCode();
      pairingCodes.set(from, {
        code,
        accountId: account.accountId,
        timestamp: Date.now(),
      });
      return { allowed: false, reason: "Pairing required", pairingCode: code };

    default:
      return { allowed: false, reason: "Unknown DM policy" };
  }
}

/**
 * Handle incoming WhatsApp message
 */
async function handleInboundMessage(message: NormalizedInboundMessage, accountId: string): Promise<void> {
  if (!pluginConfig || !pluginLogger || !inboxHandler) {
    pluginLogger?.warn("[twilio-whatsapp] Plugin not fully initialized");
    return;
  }

  const account = resolveAccount(pluginConfig, accountId);
  if (!account || !account.enabled) {
    pluginLogger.warn(`[twilio-whatsapp] Account ${accountId} not enabled`);
    return;
  }

  const client = clients.get(accountId);
  if (!client) {
    pluginLogger.warn(`[twilio-whatsapp] No client for account ${accountId}`);
    return;
  }

  // Check DM policy
  const policyCheck = checkDmPolicy(message.from, account);

  if (!policyCheck.allowed) {
    pluginLogger.info(`[twilio-whatsapp] Message from ${message.from} blocked: ${policyCheck.reason}`);

    if (policyCheck.pairingCode) {
      // Send pairing code to user
      await client.sendMessage({
        to: message.from,
        body: `🤖 Clawdbot access not configured.\n\nYour pairing code is: ${policyCheck.pairingCode}\n\nShare this code with the bot owner to get access.`,
      });
    }
    return;
  }

  pluginLogger.info(`[twilio-whatsapp] Message from ${message.from}: ${message.text.slice(0, 50)}...`);

  // Build envelope for Clawdbot inbox
  const envelope = {
    channel: "twilio-whatsapp",
    accountId,
    messageId: message.id,
    senderId: message.from,
    senderName: message.profileName ?? message.from,
    text: message.text,
    timestamp: message.timestamp,
    peer: {
      kind: "dm" as const,
      id: message.from,
    },
    attachments: message.media.map((m) => ({
      type: m.contentType.startsWith("image/")
        ? "image"
        : m.contentType.startsWith("audio/")
          ? "audio"
          : m.contentType.startsWith("video/")
            ? "video"
            : "file",
      url: m.url,
      mimeType: m.contentType,
    })),
    location: message.location,
    button: message.button,
  };

  try {
    await inboxHandler(envelope);
  } catch (err) {
    pluginLogger.error(`[twilio-whatsapp] Inbox handler error: ${err}`);
  }
}

/**
 * Channel plugin definition
 */
const twilioWhatsAppChannel = {
  id: "twilio-whatsapp",

  meta: {
    id: "twilio-whatsapp",
    label: "Twilio WhatsApp",
    selectionLabel: "WhatsApp (Twilio Business API)",
    docsPath: "/channels/twilio-whatsapp",
    blurb: "WhatsApp messaging via Twilio Business API with webhooks.",
    aliases: ["twilio-wa", "twa"],
  },

  capabilities: {
    chatTypes: ["direct"],
    media: {
      send: ["image", "audio", "video", "document"],
      receive: ["image", "audio", "video", "document", "location"],
    },
    features: ["read-receipts"],
  },

  config: {
    listAccountIds: (cfg: any) => {
      const channelConfig = cfg.channels?.["twilio-whatsapp"];
      if (!channelConfig) return [];
      const parsed = parseConfig(channelConfig);
      return listAccountIds(parsed);
    },

    resolveAccount: (cfg: any, accountId?: string) => {
      const channelConfig = cfg.channels?.["twilio-whatsapp"];
      if (!channelConfig) return { accountId: accountId ?? "default" };
      const parsed = parseConfig(channelConfig);
      const account = resolveAccount(parsed, accountId);
      return account ?? { accountId: accountId ?? "default" };
    },
  },

  outbound: {
    deliveryMode: "direct" as const,

    async sendText(params: {
      text: string;
      target: string;
      accountId?: string;
      replyTo?: string;
      attachments?: Array<{ url: string; mimeType?: string }>;
    }): Promise<{ ok: boolean; messageId?: string; error?: string }> {
      const { text, target, accountId, attachments } = params;

      const client = clients.get(accountId ?? "default");
      if (!client) {
        return { ok: false, error: "Account not configured or not started" };
      }

      // Extract phone number from target (might be formatted as "dm:+1234567890")
      const phoneNumber = target.replace(/^dm:/, "");

      const mediaUrls = attachments?.map((a) => a.url).filter(Boolean);

      return client.sendMessage({
        to: phoneNumber,
        body: text,
        mediaUrl: mediaUrls,
        statusCallback: pluginConfig?.statusCallback,
      });
    },
  },

  security: {
    dmPolicy: (cfg: any) => {
      const channelConfig = cfg.channels?.["twilio-whatsapp"];
      if (!channelConfig) return "pairing";
      const parsed = parseConfig(channelConfig);
      return parsed.dmPolicy;
    },
  },

  gateway: {
    async start(ctx: { config: any; logger: Logger; inbox: (envelope: any) => Promise<void> }): Promise<void> {
      const channelConfig = ctx.config.channels?.["twilio-whatsapp"];
      if (!channelConfig) {
        ctx.logger.warn("[twilio-whatsapp] No channel config found");
        return;
      }

      pluginConfig = parseConfig(channelConfig);
      pluginLogger = ctx.logger;
      inboxHandler = ctx.inbox;

      if (!pluginConfig.enabled) {
        ctx.logger.info("[twilio-whatsapp] Channel disabled in config");
        return;
      }

      const validation = validateConfig(pluginConfig);
      if (!validation.valid) {
        ctx.logger.error(`[twilio-whatsapp] Config errors: ${validation.errors.join("; ")}`);
        return;
      }

      // Initialize clients for each account
      const accountIds = listAccountIds(pluginConfig);
      for (const accountId of accountIds) {
        const account = resolveAccount(pluginConfig, accountId);
        if (account && account.enabled) {
          clients.set(accountId, new TwilioWhatsAppClient(account, ctx.logger));
          ctx.logger.info(`[twilio-whatsapp] Initialized client for account: ${accountId}`);
        }
      }

      // Start webhook server
      webhookServer = new TwilioWebhookServer({
        config: pluginConfig,
        logger: ctx.logger,
        onMessage: handleInboundMessage,
        onStatus: (status, accountId) => {
          ctx.logger.debug(`[twilio-whatsapp] Status update for ${status.MessageSid}: ${status.MessageStatus}`);
        },
      });

      try {
        const localUrl = await webhookServer.start();
        const publicUrl = webhookServer.getPublicUrl();

        ctx.logger.info(`[twilio-whatsapp] Webhook server started`);
        ctx.logger.info(`[twilio-whatsapp] Local URL: ${localUrl}`);
        if (publicUrl) {
          ctx.logger.info(`[twilio-whatsapp] Public URL: ${publicUrl}`);
          ctx.logger.info(`[twilio-whatsapp] Configure this URL in your Twilio WhatsApp Sandbox or Sender settings`);
        } else {
          ctx.logger.warn(`[twilio-whatsapp] No public URL configured - set webhook.publicUrl for production`);
        }
      } catch (err) {
        ctx.logger.error(`[twilio-whatsapp] Failed to start webhook server: ${err}`);
      }
    },

    async stop(): Promise<void> {
      if (webhookServer) {
        await webhookServer.stop();
        webhookServer = null;
      }
      clients.clear();
      pluginConfig = null;
      pluginLogger = null;
      inboxHandler = null;
    },
  },
};

/**
 * Plugin registration
 */
export default function register(api: any) {
  // Register the channel
  api.registerChannel({ plugin: twilioWhatsAppChannel });

  // Register pairing approval command
  api.registerGatewayMethod("twilio-whatsapp.pairing.approve", ({ params, respond }: any) => {
    const { code, phoneNumber } = params ?? {};

    if (!code || typeof code !== "string") {
      respond(false, { error: "Pairing code required" });
      return;
    }

    // Find pairing by code
    for (const [from, pairing] of pairingCodes.entries()) {
      if (pairing.code === code.toUpperCase()) {
        // Check expiry
        if (Date.now() - pairing.timestamp > PAIRING_CODE_EXPIRY_MS) {
          pairingCodes.delete(from);
          respond(false, { error: "Pairing code expired" });
          return;
        }

        // Add to allowlist (in-memory; caller should persist to config)
        const account = pluginConfig ? resolveAccount(pluginConfig, pairing.accountId) : null;
        if (account) {
          account.allowFrom.push(from);
        }

        pairingCodes.delete(from);

        respond(true, {
          approved: true,
          phoneNumber: from,
          accountId: pairing.accountId,
        });

        pluginLogger?.info(`[twilio-whatsapp] Approved pairing for ${from}`);
        return;
      }
    }

    respond(false, { error: "Invalid pairing code" });
  });

  // Register CLI command for pairing
  api.registerCli?.(({ program }: any) => {
    const cmd = program
      .command("twilio-whatsapp")
      .description("Twilio WhatsApp channel commands");

    cmd
      .command("status")
      .description("Show Twilio WhatsApp channel status")
      .action(() => {
        console.log("Twilio WhatsApp Channel Status");
        console.log("==============================");
        console.log(`Webhook server: ${webhookServer ? "running" : "stopped"}`);
        console.log(`Accounts: ${clients.size}`);
        console.log(`Pending pairings: ${pairingCodes.size}`);
      });

    cmd
      .command("approve <code>")
      .description("Approve a pairing code")
      .action(async (code: string) => {
        // Find and approve pairing
        for (const [from, pairing] of pairingCodes.entries()) {
          if (pairing.code === code.toUpperCase()) {
            if (Date.now() - pairing.timestamp > PAIRING_CODE_EXPIRY_MS) {
              console.error("Pairing code expired");
              return;
            }

            const account = pluginConfig ? resolveAccount(pluginConfig, pairing.accountId) : null;
            if (account) {
              account.allowFrom.push(from);
            }

            pairingCodes.delete(from);
            console.log(`✓ Approved ${from} for account ${pairing.accountId}`);
            console.log(`  Add to config: channels.twilio-whatsapp.allowFrom: ["${from}"]`);
            return;
          }
        }

        console.error("Invalid pairing code");
      });
  }, { commands: ["twilio-whatsapp"] });

  api.logger.info("[twilio-whatsapp] Plugin registered");
}

// Export for direct access
export { parseConfig, validateConfig, TwilioWhatsAppClient, TwilioWebhookServer };
export type { TwilioWhatsAppConfig, NormalizedInboundMessage };
