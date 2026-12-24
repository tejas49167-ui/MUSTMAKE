const express = require("express");
const auth = require("../middleware/auth");
const {
    uploadSignatureRateLimit,
    profileUpdateRateLimit,
    privacyUpdateRateLimit,
    accountDeletionOtpRateLimit,
    accountDeletionConfirmRateLimit,
    accountDeletionRateLimit
} = require("../middleware/rate-limit");
const profileController = require("../controllers/profile.controller");

const router = express.Router();

router.get("/api/profile", auth, profileController.getProfile);
router.post(
    "/api/profile/upload-signature",
    auth,
    uploadSignatureRateLimit,
    profileController.getUploadSignature
);
router.put(
    "/api/profile/first-details",
    auth,
    profileUpdateRateLimit,
    profileController.completeFirstDetails
);
router.put(
    "/api/profile",
    auth,
    profileUpdateRateLimit,
    profileController.updateProfile
);
router.put(
    "/api/settings/privacy",
    auth,
    privacyUpdateRateLimit,
    profileController.updatePrivacy
);
router.get(
    "/api/account/delete-challenge",
    auth,
    profileController.getDeleteChallenge
);
router.post(
    "/api/account/delete-otp",
    auth,
    accountDeletionOtpRateLimit,
    profileController.sendDeleteAccountOtp
);
router.post(
    "/api/account/delete-confirmation",
    auth,
    accountDeletionConfirmRateLimit,
    profileController.confirmAccountDeletion
);
router.delete(
    "/api/account",
    auth,
    accountDeletionRateLimit,
    profileController.deleteAccount
);

module.exports = router;
