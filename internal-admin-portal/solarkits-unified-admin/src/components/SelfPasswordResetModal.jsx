import React, { useState } from "react";
import axios from "axios";
import { HiMail, HiPhone, HiX, HiLockClosed, HiCheckCircle } from "react-icons/hi";

/**
 * SelfPasswordResetModal
 * Allows any logged-in CMS staff user to reset ONLY their own password
 * via Email OTP or Phone SMS OTP using the existing cms-auth endpoints.
 */
export default function SelfPasswordResetModal({ open, onClose, user }) {
  const [channel, setChannel] = useState(user?.email ? "email" : "phone");
  const [step, setStep] = useState("request"); // request -> verify -> reset -> done
  const [verificationToken, setVerificationToken] = useState("");
  const [otp, setOtp] = useState("");
  const [passcodeToken, setPasscodeToken] = useState("");
  const [passcode, setPasscode] = useState("");
  const [confirmPasscode, setConfirmPasscode] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState({ type: "", text: "" });

  if (!open) return null;

  const authBase = import.meta.env.VITE_AUTH_API_URL || import.meta.env.VITE_API_URL || "http://localhost:5000/api";
  const userEmail = user?.email || "";
  const userPhone = user?.phone || "";
  const userPhoneCode = user?.phone_code || "+91";

  const resetAndClose = () => {
    setStep("request");
    setOtp("");
    setPasscode("");
    setConfirmPasscode("");
    setVerificationToken("");
    setPasscodeToken("");
    setMessage({ type: "", text: "" });
    onClose();
  };

  const handleSendOtp = async () => {
    if (channel === "email" && !userEmail) {
      return setMessage({ type: "error", text: "No registered email found on your account." });
    }
    if (channel === "phone" && !userPhone) {
      return setMessage({ type: "error", text: "No registered mobile number found on your account." });
    }
    setLoading(true);
    setMessage({ type: "", text: "" });
    try {
      const res = await axios.post(
        `${authBase}/request-forgot-password-otp`,
        {
          verification_type: channel,
          email: channel === "email" ? userEmail : undefined,
          phone: channel === "phone" ? userPhone : undefined,
          phone_code: userPhoneCode,
        },
        { timeout: 20000 }
      );
      setVerificationToken(res.data?.token || "");
      setStep("verify");
      setMessage({
        type: "success",
        text: res.data?.message || `OTP sent to your registered ${channel === "email" ? "email" : "mobile number"}.`,
      });
    } catch (err) {
      setMessage({
        type: "error",
        text: err.response?.data?.message || err.message || "Failed to send OTP.",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (otp.trim().length !== 6) {
      return setMessage({ type: "error", text: "Please enter the 6-digit OTP." });
    }
    setLoading(true);
    setMessage({ type: "", text: "" });
    try {
      const res = await axios.post(`${authBase}/verify-otp`, {
        token: verificationToken,
        otp: otp.trim(),
      });
      setPasscodeToken(res.data?.token || "");
      setStep("reset");
      setMessage({ type: "success", text: res.data?.message || "OTP verified. Enter your new password." });
    } catch (err) {
      setMessage({
        type: "error",
        text: err.response?.data?.message || "Invalid or expired OTP.",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSetPasscode = async (e) => {
    e.preventDefault();
    if (!passcode || passcode.length < 4) {
      return setMessage({ type: "error", text: "Password / passcode must be at least 4 characters." });
    }
    if (passcode !== confirmPasscode) {
      return setMessage({ type: "error", text: "Passwords do not match." });
    }
    setLoading(true);
    setMessage({ type: "", text: "" });
    try {
      const res = await axios.post(`${authBase}/set-passcode`, {
        token: passcodeToken,
        passcode,
        confirm_passcode: confirmPasscode,
      });
      setStep("done");
      setMessage({ type: "success", text: res.data?.message || "Password updated successfully!" });
    } catch (err) {
      setMessage({
        type: "error",
        text: err.response?.data?.message || "Failed to update password.",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden text-slate-900">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50">
          <div className="flex items-center gap-2">
            <HiLockClosed className="text-blue-600 w-5 h-5" />
            <h3 className="text-sm font-bold">Reset My Password (OTP Verification)</h3>
          </div>
          <button type="button" onClick={resetAndClose} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
            <HiX size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {message.text && (
            <div
              className={`p-3 rounded-xl border font-semibold ${
                message.type === "error"
                  ? "bg-rose-50 border-rose-200 text-rose-700"
                  : "bg-emerald-50 border-emerald-200 text-emerald-700"
              }`}
            >
              {message.text}
            </div>
          )}

          {step === "request" && (
            <div className="space-y-4">
              <p className="text-slate-600">
                Choose where to receive your 6-digit OTP to reset your own password:
              </p>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!userEmail}
                  onClick={() => setChannel("email")}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer disabled:opacity-40 ${
                    channel === "email" ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <HiMail className="w-5 h-5 mb-1" />
                  <div className="font-bold">Email OTP</div>
                  <div className="text-[11px] text-slate-500 truncate">{userEmail || "Not configured"}</div>
                </button>
                <button
                  type="button"
                  disabled={!userPhone}
                  onClick={() => setChannel("phone")}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer disabled:opacity-40 ${
                    channel === "phone" ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <HiPhone className="w-5 h-5 mb-1" />
                  <div className="font-bold">SMS OTP</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {userPhone ? `${userPhoneCode} ${userPhone}` : "Not configured"}
                  </div>
                </button>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleSendOtp}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer"
              >
                {loading ? "Sending OTP..." : `Send OTP via ${channel === "email" ? "Email" : "SMS"}`}
              </button>
            </div>
          )}

          {step === "verify" && (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              <div>
                <label className="font-bold block mb-1">Enter 6-Digit OTP</label>
                <input
                  type="text"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  placeholder="6-digit OTP"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-mono text-center text-base tracking-widest"
                  required
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStep("request")}
                  className="px-4 py-2 rounded-xl border border-slate-300 font-semibold text-slate-700 cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer"
                >
                  {loading ? "Verifying..." : "Verify OTP"}
                </button>
              </div>
            </form>
          )}

          {step === "reset" && (
            <form onSubmit={handleSetPasscode} className="space-y-3">
              <div>
                <label className="font-bold block mb-1">New Password / Passcode</label>
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  required
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Confirm New Password / Passcode</label>
                <input
                  type="password"
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-50 cursor-pointer"
              >
                {loading ? "Updating..." : "Save New Password"}
              </button>
            </form>
          )}

          {step === "done" && (
            <div className="text-center py-4 space-y-3">
              <HiCheckCircle className="w-12 h-12 text-emerald-600 mx-auto" />
              <p className="font-bold text-slate-800 text-sm">Your password has been updated.</p>
              <button
                type="button"
                onClick={resetAndClose}
                className="px-5 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
