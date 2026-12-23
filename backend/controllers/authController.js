
import crypto from 'node:crypto';
import bcrypt from '../lib/password.js';
import User from '../models/User.js';
import RegistrationRequest from '../models/RegistrationRequest.js';
import { signToken } from '../middleware/authMiddleware.js';
import RevokedToken from '../models/RevokedToken.js';
import { passwordProblem, normalizeMobile } from '../lib/validators.js';
import { newOtpState, otpMatches, otpUnusable, cooldownRemaining, OTP_MAX_ATTEMPTS, OTP_RESEND_COOLDOWN_MS } from '../lib/otp.js';
import { sendEmailOtp, emailReady } from '../services/otpDelivery.js';
import { sendEmail, renderEmail } from '../services/emailService.js';
import { audit } from '../lib/audit.js';
import { beginLogin, loginSucceeded, clearAccountThrottle } from '../lib/loginThrottle.js';
import { isDuplicateKey } from '../lib/duplicate.js';

/** Failed-login records keep only a masked form of what was typed. */
const maskIdentifier = value => (value.length <= 3 ? '***' : `${value.slice(0, 3)}***(${value.length})`);

/** Canonical form for email, username, roll number or mobile. */
const canonicalIdentifier = raw => {
  const v = String(raw ?? '').trim().toLowerCase();
  return normalizeMobile(v) || v;
};

/** Accounts are identified by email, roll number or username. */
const accountQuery = v => ({
  $or: [{ username: v }, { email: v }, { rollNumber: v }]
});

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

export function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    collegeId: user.collegeId,
    rollNumber: user.rollNumber,
    department: user.department,
    year: user.year,
    hostel: user.hostel,
    email: user.email,
    mobile: user.mobile,
    username: user.username,
    role: user.role,
    isFirstLogin: user.isFirstLogin,
    isActive: user.isActive
  };
}

export async function login(req, res) {
  const identifier = canonicalIdentifier(
    req.body.identifier ?? req.body.username
  );
  const { password } = req.body;

  const gate = await beginLogin(identifier, req.ip);

  if (!gate.allowed) {
    if (gate.newlyLocked) {
      await audit(
        req,
        'login_throttled',
        'User',
        '',
        {
          reason: gate.reason,
          retryAfterSec: gate.retryAfterSec
        },
        { name: maskIdentifier(identifier) }
      );
    }

    res.set('Retry-After', String(gate.retryAfterSec));

    return res.status(429).json({
      message: `Too many sign-in attempts. Try again in ${Math.ceil(gate.retryAfterSec / 60)} minute(s), or reset your password.`,
      retryAfterSeconds: gate.retryAfterSec
    });
  }

  const user = await User.findOne(accountQuery(identifier)).select('+password');

  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);

    const pending = await RegistrationRequest.findOne({
      $or: [{ email: identifier }, { rollNumber: identifier }]
    }).sort({ createdAt: -1 }).select('+passwordHash');

    if (pending && await bcrypt.compare(password, pending.passwordHash)) {
      if (pending.status === 'PENDING_VERIFICATION') {
        return res.status(403).json({
          code: 'REGISTRATION_UNVERIFIED',
          message: 'Finish verifying your email address to complete registration.'
        });
      }

      if (pending.status === 'REJECTED') {
        return res.status(403).json({
          code: 'REGISTRATION_REJECTED',
          message: `Your registration was rejected${pending.rejectionReason ? `: ${pending.rejectionReason}` : '.'}`
        });
      }
    }

    await audit(
      req,
      'login_failed',
      'User',
      '',
      { identifier: maskIdentifier(identifier) },
      { name: maskIdentifier(identifier) }
    );

    return res.status(401).json({ message: 'Invalid credentials' });
  }

  const valid = await bcrypt.compare(password, user.password);

  if (!valid || !user.isActive || user.deletedAt) {
    if (!valid) {
      await audit(req, 'login_failed', 'User', user._id, {}, user);
    }

    return res.status(401).json({ message: 'Invalid credentials' });
  }

  const wasKnown = gate.known;

  await loginSucceeded(identifier, req.ip);

  await audit(
    req,
    'login',
    'User',
    user._id,
    wasKnown ? {} : { newLocation: true },
    user
  );

  return res.json({
    token: signToken(user),
    user: publicUser(user)
  });
}

export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  const problem = passwordProblem(newPassword);

  if (problem) {
    return res.status(400).json({ message: problem });
  }

  const user = await User.findById(req.user._id).select('+password');

  if (
    !user.isFirstLogin &&
    !(currentPassword && await bcrypt.compare(currentPassword, user.password))
  ) {
    return res.status(400).json({
      message: 'Current password is incorrect'
    });
  }

  user.password = await bcrypt.hash(newPassword, 12);
  user.isFirstLogin = false;
  user.passwordChangedAt = new Date();
  user.tokenVersion = (user.tokenVersion || 0) + 1;

  await user.save();

  await audit(req, 'password_changed', 'User', user._id);

  res.json({
    token: signToken(user),
    user: publicUser(user)
  });
}

export async function logout(req, res) {
  if (req.tokenId) {
    try {
      await RevokedToken.create({
        jti: req.tokenId,
        expiresAt: new Date(req.tokenExp * 1000)
      });
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
    }
  }

  await audit(req, 'logout', 'User', req.user._id);

  res.json({ message: 'Signed out' });
}

export function me(req, res) {
  res.json({ user: publicUser(req.user) });
}

export async function updateProfile(req, res) {
  const update = {};

  if (req.body.name !== undefined) {
    update.name = req.body.name;
  }

  if (req.body.hostel !== undefined) {
    update.hostel = req.body.hostel;
  }

  if (req.body.mobile !== undefined) {
    const mobile = normalizeMobile(req.body.mobile);

    if (!mobile) {
      return res.status(400).json({
        message: 'Enter a valid 10-digit mobile number'
      });
    }

    update.mobile = mobile;
  }

  try {
    await User.updateOne(
      { _id: req.user._id },
      update,
      { runValidators: true }
    );
  } catch (error) {
    if (isDuplicateKey(error)) {
      return res.status(409).json({
        message: 'That mobile number is already registered to another account'
      });
    }

    throw error;
  }

  const user = await User.findById(req.user._id);

  await audit(
    req,
    'profile_updated',
    'User',
    user._id,
    { fields: Object.keys(update) }
  );

  res.json({ user: publicUser(user) });
}

/* ── Forgot / reset password ── */

const maskEmail = email => {
  const [local = '', domain = ''] = String(email).split('@');

  return `${local.slice(0, 2)}${'*'.repeat(
    Math.max(1, Math.min(local.length - 2, 6))
  )}@${domain}`;
};

/**
 * Forgot password:
 * - Find account by email, username or roll number.
 * - Return 404 if account does not exist.
 * - Send OTP to registered email.
 * - Release cooldown if email sending fails.
 */
export async function forgotPassword(req, res) {
  const identifier = canonicalIdentifier(req.body.identifier);

  const user = await User.findOne(accountQuery(identifier))
    .select('+passwordReset');

  if (!user) {
    return res.status(404).json({
      code: 'ACCOUNT_NOT_FOUND',
      message: 'No account was found with this email, roll number or username. Check it, or register a new account.'
    });
  }

  if (!user.isActive || user.deletedAt) {
    return res.status(403).json({
      code: 'ACCOUNT_INACTIVE',
      message: 'This account is deactivated. Please contact the administrator.'
    });
  }

  if (!emailReady()) {
    return res.status(503).json({
      code: 'EMAIL_UNAVAILABLE',
      message: 'Email sending is not available right now. Please try again later or contact the administrator.'
    });
  }

  const wait = cooldownRemaining(user.passwordReset);

  if (wait > 0) {
    return res.status(429).json({
      code: 'OTP_COOLDOWN',
      retryAfterSeconds: wait,
      message: `A code was sent a moment ago to ${maskEmail(user.email)}. Check your inbox and spam folder, or request a new one in ${wait} seconds.`
    });
  }

  // Atomically claim the resend slot.
  const claimed = (
    await User.updateOne(
      {
        _id: user._id,
        $or: [
          { 'passwordReset.lastSentAt': null },
          {
            'passwordReset.lastSentAt': {
              $lte: new Date(Date.now() - OTP_RESEND_COOLDOWN_MS)
            }
          }
        ]
      },
      {
        $set: {
          'passwordReset.lastSentAt': new Date()
        }
      }
    )
  ).modifiedCount === 1;

  if (!claimed) {
    return res.status(429).json({
      code: 'OTP_COOLDOWN',
      retryAfterSeconds: Math.ceil(OTP_RESEND_COOLDOWN_MS / 1000),
      message: `A code was just sent to ${maskEmail(user.email)}. Check your inbox and spam folder.`
    });
  }

  const { otp, state } = await newOtpState(`reset:${user._id}`);

  user.passwordReset = state;

  await user.save();

  let result;

  try {
    result = await sendEmailOtp(
      user.email,
      otp,
      'password reset'
    );
  } catch {
    result = { sent: false };
  }

  if (!result?.sent) {
    // Release cooldown when email sending fails.
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          'passwordReset.lastSentAt': null,
          'passwordReset.hash': null
        }
      }
    );

    return res.status(502).json({
      code: 'EMAIL_SEND_FAILED',
      message: 'We could not send the code to your email. Please try again in a moment.'
    });
  }

  await audit(
    req,
    'password_reset_requested',
    'User',
    user._id,
    {},
    user
  );

  res.json({
    message: `A 6-digit code has been sent to ${maskEmail(user.email)}. It expires in 10 minutes. Check your spam folder if you do not see it.`,
    email: maskEmail(user.email)
  });
}

export async function resetPassword(req, res) {
  const identifier = canonicalIdentifier(req.body.identifier);
  const { otp, newPassword } = req.body;

  const problem = passwordProblem(newPassword);

  if (problem) {
    return res.status(400).json({ message: problem });
  }

  const user = await User.findOne(accountQuery(identifier))
    .select('+password +passwordReset');

  const fail = { message: 'Invalid or expired code' };

  if (!user || !user.isActive) {
    return res.status(400).json(fail);
  }

  if (!user.passwordReset?.hash) {
    return res.status(400).json(fail);
  }

  const scope = `reset:${user._id}`;

  // Spend an attempt atomically before comparing.
  const spentRes = await User.updateOne(
    {
      _id: user._id,
      'passwordReset.attempts': { $lt: OTP_MAX_ATTEMPTS }
    },
    {
      $inc: { 'passwordReset.attempts': 1 }
    }
  );

  const spent = spentRes.modifiedCount === 1
    ? await User.findById(user._id).select('+passwordReset')
    : null;

  if (!spent) {
    return res.status(400).json({
      message: 'Too many incorrect attempts. Request a new code.'
    });
  }

  const unusable = otpUnusable(spent.passwordReset);

  if (unusable) {
    return res.status(400).json({ message: unusable });
  }

  if (!(await otpMatches(spent.passwordReset.hash, otp, scope))) {
    return res.status(400).json({ message: 'Incorrect code.' });
  }

  // Claim the code once, even under concurrent requests.
  const claim = crypto.randomUUID();

  const claimRes = await User.updateOne(
    {
      _id: user._id,
      'passwordReset.hash': spent.passwordReset.hash
    },
    {
      $set: {
        'passwordReset.hash': null,
        resetClaim: claim
      }
    }
  );

  const owner = claimRes.modifiedCount === 1
    ? await User.findById(user._id).select('+resetClaim')
    : null;

  if (!owner || owner.resetClaim !== claim) {
    return res.status(400).json({
      message: 'Invalid or expired code'
    });
  }

  const hashed = await bcrypt.hash(newPassword, 12);

  await User.updateOne(
    {
      _id: user._id,
      resetClaim: claim
    },
    {
      $set: {
        password: hashed,
        passwordReset: {
          hash: null,
          expiresAt: null,
          attempts: 0,
          lastSentAt: null
        },
        resetClaim: null,
        isFirstLogin: false,
        passwordChangedAt: new Date()
      },
      $inc: { tokenVersion: 1 }
    }
  );

  await clearAccountThrottle([
    user.email,
    user.username,
    user.rollNumber
  ]);

  await audit(
    req,
    'password_reset',
    'User',
    user._id,
    {},
    user
  );

  await sendEmail({
    to: user.email,
    subject: 'Your Campus Care password was changed',
    text: 'Your password was just reset. If this was not you, contact the administrator immediately.',
    html: renderEmail({
      heading: 'Password changed',
      message: 'Your password was just reset. If this was not you, contact the administrator immediately.'
    })
  });

  res.json({
    message: 'Password updated. You can now sign in.'
  });
}
