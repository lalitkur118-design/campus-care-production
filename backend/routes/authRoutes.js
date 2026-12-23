import { Router } from 'express';
import { login, logout, changePassword, me, updateProfile, forgotPassword, resetPassword } from '../controllers/authController.js';
import { register, verifyOtp, resendOtp } from '../controllers/registrationController.js';
import { protect } from '../middleware/authMiddleware.js';
import { body, validate } from '../lib/http.js';
import { isStudentEmail, isFacultyEmail, isValidFacultyId, isValidRollNumber, normalizeMobile, passwordProblem } from '../lib/validators.js';
import { loginLimiter, otpVerifyLimiter, otpSendLimiter, registerLimiter, resetLimiter } from '../lib/limiters.js';

const router = Router();
const otpField = body('otp').isString().matches(/^\d{6}$/).withMessage('Enter the 6-digit code');
const identifier = body('identifier').isString().trim().isLength({ min: 3, max: 120 }).withMessage('Enter your email, roll number or mobile number');
const strongPassword = field => body(field).isString().custom(value => { const p = passwordProblem(value); if (p) throw new Error(p); return true; });

router.post('/login', loginLimiter(), validate(
  body('identifier').optional().isString().trim().isLength({ min: 3, max: 120 }),
  body('username').optional().isString().trim().isLength({ min: 3, max: 120 }),
  body().custom(b => Boolean(b.identifier || b.username)).withMessage('Enter your email, roll number or mobile number'),
  body('password').isString().isLength({ min: 1, max: 128 }).withMessage('Password is required')
), login);

router.post('/register', registerLimiter(), validate(
  body('fullName').isString().trim().isLength({ min: 2, max: 120 }).withMessage('Enter your full name'),
  body('role').optional({ values: 'falsy' }).isIn(['student', 'faculty']).withMessage('Choose student or faculty'),
  body('email').isString().custom((v, { req }) => req.body.role === 'faculty' ? isFacultyEmail(v) : isStudentEmail(v)).withMessage((v, { req }) => req.body.role === 'faculty' ? 'Use your college email address on the college domain, e.g. firstname.lastname@recb.ac.in (student-style addresses are for students only)' : 'Use your college email in the form name.branch.number@recb.ac.in (branch: it, ee or ce), e.g. lalit.it.23034@recb.ac.in'),
  body('rollNumber').if((v, { req }) => req.body.role !== 'faculty').isString().custom(isValidRollNumber).withMessage('Roll number must be 13 digits: 2-digit year, college code 0735, then 7 digits (e.g. 2307350130034)'),
  body('facultyId').if((v, { req }) => req.body.role === 'faculty').custom(isValidFacultyId).withMessage('Enter your faculty ID (3-20 letters, digits, / _ or -)'),
  body('mobile').isString().custom(v => Boolean(normalizeMobile(v))).withMessage('Enter a valid 10-digit mobile number'),
  body('branch').optional({ values: 'falsy' }).isString().trim().isLength({ max: 120 }),
  body('academicYear').optional({ values: 'falsy' }).isString().trim().isLength({ max: 40 }),
  strongPassword('password'),
  body('confirmPassword').custom((v, { req }) => typeof v === 'string' && v === req.body.password).withMessage('Passwords do not match')
), register);
router.post('/register/verify', otpVerifyLimiter(), validate(body('requestId').isMongoId(), otpField), verifyOtp);
router.post('/register/resend', otpSendLimiter(), validate(body('requestId').isMongoId()), resendOtp);

router.post('/forgot-password', resetLimiter(), validate(identifier), forgotPassword);
router.post('/reset-password', resetLimiter(), validate(identifier, otpField, strongPassword('newPassword')), resetPassword);

router.post('/change-password', protect, validate(body('currentPassword').optional().isString().isLength({ max: 128 }), strongPassword('newPassword')), changePassword);
router.get('/me', protect, me);
router.post('/logout', protect, logout);
router.put('/profile', protect, validate(body('name').optional().isString().trim().isLength({ min: 2, max: 120 }), body('hostel').optional().isString().trim().isLength({ max: 120 }), body('mobile').optional().isString()), updateProfile);
export default router;
