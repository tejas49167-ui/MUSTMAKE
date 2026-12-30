const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
const { OTP_EXPIRY_MINUTES } = require("./auth.service");
const { logFailure } = require("../utils/safe-log");
const { frontend_url } = require("../config/urls");

const APP_BASE_URL = process.env.APP_URL || frontend_url;
const DEFAULT_OTP_FROM = "MUSTMAKE <auth@mustmake.site>";
const FALLBACK_LOGO_URL = `${APP_BASE_URL}/assets/images/favicon.png`;
const LOCAL_LOGO_PATH = path.resolve(
    __dirname,
    "../../frontend/assets/images/favicon.png"
);

function getLogoConfig() {
    try {
        if (fs.existsSync(LOCAL_LOGO_PATH)) {
            const buffer = fs.readFileSync(LOCAL_LOGO_PATH);
            return {
                src: "cid:mustmake-logo",
                base64: buffer.toString("base64"),
                buffer
            };
        }
    } catch (_) {
        // Fallback to public URL if local file isn't readable
    }
    return {
        src: FALLBACK_LOGO_URL,
        base64: null,
        buffer: null
    };
}

function getEmailProvider() {
    const configuredProvider = process.env.EMAIL_PROVIDER?.trim().toLowerCase();
    if (
        configuredProvider &&
        !["resend", "gmail"].includes(configuredProvider)
    ) {
        throw new Error("EMAIL_PROVIDER must be either resend or gmail.");
    }

    return (
        configuredProvider || (process.env.RESEND_API_KEY ? "resend" : "gmail")
    );
}

function getResendConfig() {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!apiKey || !from) {
        throw new Error(
            "RESEND_API_KEY and EMAIL_FROM are required for Resend."
        );
    }
    return { apiKey, from };
}

function extractEmailDomain(address) {
    const trimmed = String(address || "").trim();
    const angleMatch = trimmed.match(/<([^<>]+)>/);
    const emailPart = (angleMatch ? angleMatch[1] : trimmed).trim();
    const atIndex = emailPart.lastIndexOf("@");
    return atIndex === -1 ? "" : emailPart.slice(atIndex + 1).toLowerCase();
}

function getOtpResendConfig() {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
        throw new Error("RESEND_API_KEY is required for Resend.");
    }

    const configuredFrom = process.env.EMAIL_FROM?.trim();
    const domain = extractEmailDomain(configuredFrom);
    const from =
        domain === "mustmake.site" || domain.endsWith(".mustmake.site")
            ? configuredFrom
            : DEFAULT_OTP_FROM;

    return { apiKey, from };
}

function sanitizeOtpCode(otp) {
    const raw = String(otp ?? "").trim();
    const digitsOnly = raw.replace(/[\s-]+/g, "");
    return /^\d+$/.test(digitsOnly) ? digitsOnly : raw;
}

function formatFriendlyDate(localDate) {
    const [year, month, day] = localDate.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dayNum = date.getDate();
    const monthName = date.toLocaleString("en-US", { month: "long" });

    const suffix =
        dayNum >= 11 && dayNum <= 13
            ? "th"
            : { 1: "st", 2: "nd", 3: "rd" }[dayNum % 10] || "th";

    if (date.getTime() === today.getTime()) {
        return `today, ${dayNum}${suffix} of ${monthName}`;
    }

    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.getTime() === yesterday.getTime()) {
        return `yesterday, ${dayNum}${suffix} of ${monthName}`;
    }

    return `${dayNum}${suffix} of ${monthName}`;
}

function escapeHtml(value) {
    return String(value).replace(
        /[&<>"']/g,
        character =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;"
            })[character]
    );
}

async function sendOTPEmail(email, otp, purpose) {
    const action =
        purpose === "signup"
            ? "create your MUSTMAKE account"
            : purpose === "delete_account"
              ? "confirm deletion of your MUSTMAKE account"
              : "sign in to your MUSTMAKE account";

    const cleanOtp = sanitizeOtpCode(otp);
    const safeOtp = escapeHtml(cleanOtp);
    const expiryMinutes = Number(OTP_EXPIRY_MINUTES) || 5;
    const expiryLabel = `${expiryMinutes} ${expiryMinutes === 1 ? "minute" : "minutes"}`;
    const safeExpiryLabel = escapeHtml(expiryLabel);
    const logo = getLogoConfig();
    const subject = `MUSTMAKE verification code: ${cleanOtp}`;
    const text = [
        `Your one-time verification code for MUSTMAKE is: ${cleanOtp}`,
        "",
        `Use this code to ${action}.`,
        `This code expires in ${expiryLabel}.`,
        "",
        "If you did not request this code, you can safely ignore this email."
    ].join("\n");

    const html = `<!doctype html>
<html lang="en" style="color-scheme:dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>MUSTMAKE verification code</title>
</head>
<body style="margin:0;padding:0;background-color:#000000;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#ffffff;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:#000000;">
    <tr>
      <td align="center" style="padding:32px 16px;background-color:#000000;">
        <table role="presentation" width="440" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:440px;background-color:#000000;">
          <tr>
            <td style="padding:32px 24px;background-color:#000000;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px;">
                <tr>
                  <td style="vertical-align:middle;">
                    <span style="display:block;color:#ffffff;font-size:15px;font-weight:700;letter-spacing:3px;line-height:1;text-transform:uppercase;">MUSTMAKE</span>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#a3a3a3;">
                Use the code below to ${action}.
              </p>

              <p style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#ffffff;font-weight:500;">
                Your one-time verification code:
              </p>

              <div style="margin:0 0 24px;padding:18px 16px;background-color:#000000;border:1px solid #262626;text-align:center;">
                <span style="display:inline-block;padding-left:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;line-height:1.2;color:#ffffff;">${safeOtp}</span>
              </div>

              <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#a3a3a3;">
                This code expires in <strong style="color:#ffffff;font-weight:600;">${safeExpiryLabel}</strong>.
              </p>

              <p style="margin:0 0 28px;font-size:12px;line-height:1.6;color:#737373;">
                If you did not request this code, you can safely ignore this email.
              </p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0;">
                <tr>
                  <td align="center" style="text-align:center;">
                    <img src="${logo.src}" alt="MUSTMAKE" width="112" height="112" style="display:block;width:112px;height:112px;margin:0 auto;border:0;border-radius:24px;object-fit:contain;">
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const provider = getEmailProvider();
    if (provider === "resend") {
        const { apiKey, from } = getOtpResendConfig();

        const payload = {
            from,
            to: email,
            subject,
            text,
            html
        };

        if (logo.base64) {
            payload.attachments = [
                {
                    filename: "favicon.png",
                    content: logo.base64,
                    content_id: "mustmake-logo"
                }
            ];
        }

        let response;
        try {
            response = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(payload)
            });
        } catch (error) {
            logFailure("[email] Resend request failed.", error);
            throw new Error("Resend email delivery failed.");
        }

        if (!response.ok) {
            console.error("[email] Resend rejected the email.", {
                status: Number.isInteger(response.status)
                    ? response.status
                    : "unknown"
            });
            throw new Error(
                `Resend email delivery failed (HTTP ${response.status}).`
            );
        }
        return;
    }

    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
        throw new Error(
            "GMAIL_USER and GMAIL_APP_PASSWORD are required for Gmail."
        );
    }

    const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
            user: process.env.GMAIL_USER,
            pass: process.env.GMAIL_APP_PASSWORD
        }
    });

    const mailOptions = {
        from: process.env.GMAIL_USER,
        to: email,
        subject,
        text,
        html
    };

    if (logo.buffer) {
        mailOptions.attachments = [
            {
                filename: "favicon.png",
                content: logo.buffer,
                cid: "mustmake-logo"
            }
        ];
    }

    try {
        await transporter.sendMail(mailOptions);
    } catch (error) {
        logFailure("[email] Gmail delivery failed.", error);
        throw new Error("Gmail email delivery failed.");
    }
}

async function sendExerciseReminderEmail(
    email,
    name,
    localDate,
    streak,
    idempotencyKey
) {
    if (getEmailProvider() !== "resend") {
        throw new Error(
            "Exercise reminders require the Resend email provider."
        );
    }

    const { apiKey, from } = getResendConfig();

    const greeting = name ? `Hello ${escapeHtml(name)},` : "Hi there,";
    const todayUrl = APP_BASE_URL;
    const streakMessage =
        streak > 0
            ? `You're on a ${streak}-day streak. Keep it alive by logging today's workout.`
            : "A new streak starts with one workout. You can still get today's session in.";
    const logo = getLogoConfig();

    const payload = {
        from,
        to: email,
        subject: "Your MUSTMAKE streak is waiting",
        html: `<!doctype html>
<html lang="en" style="color-scheme:dark;">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
</head>
<body style="margin:0;padding:0;background-color:#000000;background-image:linear-gradient(#000000,#000000);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#ffffff;-webkit-font-smoothing:antialiased;">
  <div style="max-width:420px;margin:0 auto;padding:36px 24px;background-color:#000000;background-image:linear-gradient(#000000,#000000);">
    
    <!-- Text-Only Brand Header at Top -->
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 32px;">
      <tr>
        <td style="vertical-align:middle;">
          <span style="display:block;color:#ffffff;font-size:18px;font-weight:800;letter-spacing:3.5px;line-height:1;text-transform:uppercase;">MUSTMAKE</span>
        </td>
      </tr>
    </table>

    <h1 style="margin:0 0 10px;font-size:32px;font-weight:800;letter-spacing:-0.6px;line-height:1.2;color:#D4AF37;">${greeting}</h1>

    <h2 style="margin:0 0 14px;font-size:20px;font-weight:600;letter-spacing:-0.3px;line-height:1.25;color:#ffffff;">Don't give up on today.</h2>
    
    <p style="margin:0 0 22px;font-size:15px;line-height:1.55;color:#a1a1aa;">
      You haven't logged a workout for <strong style="color:#ffffff;font-weight:600;">${escapeHtml(formatFriendlyDate(localDate))}</strong> yet.
    </p>

    <div style="margin:0 0 24px;padding:16px 18px;background-color:#141417;background-image:linear-gradient(#141417,#141417);border-radius:10px;">
      <p style="margin:0;font-size:15px;line-height:1.5;font-weight:600;color:#ffffff;">${escapeHtml(streakMessage)}</p>
    </div>

    <!-- Image Logo Above Button at Bottom -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 38px;">
      <tr>
        <td align="center" style="text-align:center;padding:0 0 16px;">
          <img src="${logo.src}" alt="MUSTMAKE" width="112" height="112" style="display:block;width:112px;height:112px;margin:0 auto;border:0;border-radius:24px;object-fit:contain;">
        </td>
      </tr>
    </table>

    <a href="${todayUrl}" style="display:inline-block;padding:13px 26px;border-radius:10px;background-color:#ffffff;background-image:linear-gradient(#ffffff,#ffffff);color:#000000 !important;font-size:14px;font-weight:700;letter-spacing:0.2px;text-decoration:none;">Log Workout &rarr;</a>
  </div>
</body>
</html>`
    };

    if (logo.base64) {
        payload.attachments = [
            {
                filename: "favicon.png",
                content: logo.base64,
                content_id: "mustmake-logo"
            }
        ];
    }

    let response;
    try {
        response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Idempotency-Key": idempotencyKey,
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });
    } catch (error) {
        logFailure("[email] Resend reminder request failed.", error);
        throw new Error("Resend email delivery failed.");
    }

    if (!response.ok) {
        console.error("[email] Resend rejected the reminder.", {
            status: Number.isInteger(response.status)
                ? response.status
                : "unknown"
        });
        throw new Error(
            `Resend email delivery failed (HTTP ${response.status}).`
        );
    }

    const result = await response.json();
    if (typeof result?.id !== "string" || !result.id) {
        throw new Error("Resend did not return a reminder message ID.");
    }
    return { messageId: result.id };
}

module.exports = {
    sendOTPEmail,
    sendExerciseReminderEmail,
    getEmailProvider
};
