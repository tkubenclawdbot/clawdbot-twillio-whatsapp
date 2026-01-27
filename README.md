# @clawdbot/twilio-whatsapp

Twilio WhatsApp Business API channel plugin for [Clawdbot](https://github.com/clawdbot/clawdbot).

## Features

- 📱 Send and receive WhatsApp messages via Twilio
- 🖼️ Media support (images, audio, video, documents)
- 📍 Location sharing
- 🔐 Secure webhook signature validation
- 👥 Multi-account support
- 🔑 Pairing codes for access control

## Installation

```bash
clawdbot plugins install @clawdbot/twilio-whatsapp
```

Or install from GitHub:

```bash
clawdbot plugins install https://github.com/kit-clawdbot/clawdbot-twilio-whatsapp
```

## Configuration

Add to your `~/.clawdbot/clawdbot.json`:

```json
{
  "channels": {
    "twilio-whatsapp": {
      "enabled": true,
      "accountSid": "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
      "authToken": "your-auth-token",
      "phoneNumber": "+14155238886",
      "dmPolicy": "pairing",
      "webhook": {
        "port": 3000,
        "path": "/webhook/twilio-whatsapp",
        "publicUrl": "https://your-domain.com"
      }
    }
  }
}
```

### Environment Variables

You can also use environment variables:

- `TWILIO_ACCOUNT_SID` - Twilio Account SID
- `TWILIO_AUTH_TOKEN` - Twilio Auth Token
- `TWILIO_WHATSAPP_NUMBER` - Your Twilio WhatsApp number
- `TWILIO_WEBHOOK_URL` - Public webhook URL

### Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `enabled` | boolean | `true` | Enable/disable the channel |
| `accountSid` | string | - | Twilio Account SID |
| `authToken` | string | - | Twilio Auth Token |
| `phoneNumber` | string | - | Twilio WhatsApp number (E.164 format) |
| `dmPolicy` | string | `"pairing"` | Access control: `"pairing"`, `"allowlist"`, or `"open"` |
| `allowFrom` | string[] | `[]` | Allowed phone numbers (for allowlist policy) |
| `webhook.port` | number | `3000` | Local webhook server port |
| `webhook.path` | string | `"/webhook/twilio-whatsapp"` | Webhook URL path |
| `webhook.publicUrl` | string | - | Public URL for Twilio callbacks |
| `webhook.bind` | string | `"0.0.0.0"` | Network interface to bind |
| `validateSignature` | boolean | `true` | Validate Twilio webhook signatures |
| `mediaMaxMb` | number | `16` | Max media file size in MB |
| `statusCallback` | string | - | URL for delivery status updates |

## Twilio Setup

### 1. Create a Twilio Account

Sign up at [twilio.com](https://www.twilio.com/) and get your Account SID and Auth Token from the console.

### 2. Set Up WhatsApp

**For Development (Sandbox):**
1. Go to Messaging → Try it out → Send a WhatsApp message
2. Follow the instructions to join your sandbox
3. Note the sandbox number (e.g., +14155238886)

**For Production:**
1. Apply for a WhatsApp Business Account
2. Register your phone number with Twilio
3. Complete Meta's business verification

### 3. Configure Webhooks

In your Twilio Console:

1. Go to Messaging → Settings → WhatsApp Sandbox Settings (or your sender settings)
2. Set "When a message comes in" to your public webhook URL:
   ```
   https://your-domain.com/webhook/twilio-whatsapp
   ```
3. Set "Status callback URL" (optional):
   ```
   https://your-domain.com/webhook/twilio-whatsapp/status
   ```

### Exposing Your Webhook

For development, you can use:

- **ngrok**: `ngrok http 3000`
- **Tailscale Funnel**: `tailscale funnel 3000`
- **Cloudflare Tunnel**

For production, use a proper domain with HTTPS.

## DM Policies

### Pairing Mode (default)

Unknown senders receive a pairing code. Approve codes with:

```bash
clawdbot twilio-whatsapp approve <CODE>
```

Or add to config:

```json
{
  "channels": {
    "twilio-whatsapp": {
      "allowFrom": ["+15551234567"]
    }
  }
}
```

### Allowlist Mode

Only pre-configured numbers can message:

```json
{
  "dmPolicy": "allowlist",
  "allowFrom": ["+15551234567", "+15559876543"]
}
```

### Open Mode

Anyone can message (use with caution):

```json
{
  "dmPolicy": "open"
}
```

## Multi-Account Setup

For multiple Twilio numbers:

```json
{
  "channels": {
    "twilio-whatsapp": {
      "accounts": {
        "support": {
          "accountSid": "ACxxxxx",
          "authToken": "token1",
          "phoneNumber": "+15551111111",
          "dmPolicy": "allowlist",
          "allowFrom": ["+15550001111"]
        },
        "sales": {
          "accountSid": "ACyyyyy",
          "authToken": "token2",
          "phoneNumber": "+15552222222",
          "dmPolicy": "pairing"
        }
      }
    }
  }
}
```

## CLI Commands

```bash
# Show channel status
clawdbot twilio-whatsapp status

# Approve a pairing code
clawdbot twilio-whatsapp approve ABC12345
```

## Troubleshooting

### "No account found for number"

- Ensure your `phoneNumber` matches exactly what Twilio sends (E.164 format with +)
- Check that the webhook URL is correctly configured in Twilio

### "Invalid signature"

- Ensure `authToken` is correct
- Make sure `webhook.publicUrl` matches exactly what Twilio calls
- For development, you can set `validateSignature: false` (not recommended for production)

### Messages not received

1. Check Clawdbot logs: `clawdbot gateway logs`
2. Verify webhook is reachable: `curl https://your-url/webhook/twilio-whatsapp/health`
3. Check Twilio debugger for delivery errors

## License

MIT

## Author

TJ Kuben / Kit

## Links

- [Clawdbot Documentation](https://docs.clawd.bot)
- [Twilio WhatsApp API](https://www.twilio.com/docs/whatsapp)
- [Report Issues](https://github.com/kit-clawdbot/clawdbot-twilio-whatsapp/issues)
